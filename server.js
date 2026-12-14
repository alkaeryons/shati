'use strict';
/*
 * Own Chat Server — منصة شات مركزية مستقلة.
 * مالك المنصة واحد فقط (OWNER_USERNAME / OWNER_PASSWORD) وهو مشرف عام
 * فوق كل الغرف، حتى التي ينشئها غيره. لا CDN ولا خدمات سحابية خارجية:
 * الشات على هذا الخادم. الصوت/الفيديو عبر LiveKit SFU ذاتي الاستضافة
 * عند ضبط متغيراته (انظر docker-compose.yml)، أو WebRTC mesh لمجموعات
 * صغيرة بإشارات WebSocket على هذا الخادم عند غيابها (وضع Render).
 * الغرف محفوظة على السيرفر وتبقى حتى لو خرج منشئها أو المالك.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const OWNER_USERNAME = (process.env.OWNER_USERNAME || 'Yons').trim();
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || '';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'state.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const ALLOW_REGISTRATION = process.env.ALLOW_REGISTRATION !== '0';
const ALLOW_GUESTS = process.env.ALLOW_GUESTS !== '0';
/* دفع حقيقي اختياري: مفاتيح Stripe من البيئة فقط، لا أسرار في الحزمة.
 * بلا مفاتيح تصير الطلبات طلبات تفعيل يدوي يراجعها المالك. */
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || '';
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
const paymentConfigured = () => Boolean(STRIPE_SECRET_KEY && STRIPE_WEBHOOK_SECRET);
/* LiveKit SFU ذاتي الاستضافة: المفاتيح من البيئة فقط، لا أسرار في الكود. */
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || '';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || '';
const LIVEKIT_INTERNAL_URL = (process.env.LIVEKIT_INTERNAL_URL || 'http://livekit:7880').replace(/\/$/, '');
const LIVEKIT_PUBLIC_URL = process.env.LIVEKIT_PUBLIC_URL || ''; // مثال: wss://chat.example.com/livekit
const LIVEKIT_TOKEN_TTL_SEC = Math.min(6 * 3600, Math.max(300, Number(process.env.LIVEKIT_TOKEN_TTL_SEC || 3600)));
const sfuConfigured = () => Boolean(LIVEKIT_API_KEY && LIVEKIT_API_SECRET);
const mediaMode = () => (sfuConfigured() ? 'sfu' : 'mesh');
/* خوادم ICE لوضع mesh فقط (Render): STUN لاكتشاف العنوان العام، وTURN
 * اختياري إن وفّره صاحب الشات. الإشارات نفسها عبر WebSocket هنا،
 * والوسائط مباشرة بين الأجهزة. بلا STUN قد يفشل الاتصال عبر NAT. */
const splitUrls = (v) => String(v || '').split(',').map((u) => u.trim()).filter(Boolean);
function iceServers() {
  const servers = [];
  const stun = splitUrls(process.env.STUN_URLS);
  if (stun.length) servers.push({ urls: stun });
  const turn = splitUrls(process.env.TURN_URLS);
  if (turn.length) {
    servers.push({
      urls: turn,
      username: process.env.TURN_USERNAME || '',
      credential: process.env.TURN_CREDENTIAL || '',
    });
  }
  return servers;
}
const MESH_VOICE_LIMIT = 30;
const MAX_MESSAGE_CHARS = 1000;
const MAX_WS_PAYLOAD = 3000 * 1024;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

if (!OWNER_PASSWORD) console.warn('[تنبيه] OWNER_PASSWORD غير مضبوطة: دخول مالك المنصة معطّل حتى تضبطها.');
else if (OWNER_PASSWORD.length < 10) console.warn('[تحذير] OWNER_PASSWORD قصيرة. استخدم كلمة سر طويلة وقوية.');

/* ---------------- الحالة المحفوظة ---------------- */
const lowerEarly = (s) => String(s || '').trim().toLowerCase();
const newId = () => crypto.randomUUID();
const DEFAULT_CATEGORIES = [
  { id: 'general', label: 'عام' },
  { id: 'countries', label: 'دول' },
  { id: 'regions', label: 'مناطق' },
];
const CATEGORY_IDS = new Set(DEFAULT_CATEGORIES.map((c) => c.id));
const cleanCategory = (v) => (CATEGORY_IDS.has(String(v || '')) ? String(v) : 'general');
const cleanCapacity = (v, fallback = 200) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(1000, Math.max(2, n)) : fallback;
};
function makeRoom({ name, ownerUsername, category = 'general', topic = '', capacity = 200,
  featured = false, passwordHash = null, premiumUntil = 0, promotedUntil = 0, vipOnly = false, permanent = false }) {
  return {
    id: newId(), name, ownerUsername, createdAt: Date.now(),
    category: cleanCategory(category), topic: String(topic || '').slice(0, 160),
    capacity: cleanCapacity(capacity), featured: Boolean(featured), passwordHash,
    premiumUntil: Number(premiumUntil) || 0, promotedUntil: Number(promotedUntil) || 0,
    vipOnly: Boolean(vipOnly), safeMode: false, privateEnabled: false,
    expiresAt: permanent ? 0 : Date.now() + 30 * 24 * 60 * 60 * 1000, events: [], poll: null, quiz: null,
    nowPlaying: null, quizScores: {},
    stats: { joins: 0, messages: 0, peak: 0, visitors: {}, gifts: 0, tipsCoins: 0 },
    locked: false, pinned: null, mods: {}, modRanks: {}, bans: {}, mutedUsers: {},
    channels: [{ id: newId(), name: 'عام', messages: [] }],
    voiceRooms: [{ id: newId(), name: 'المجلس الصوتي' }],
  };
}
const SEED_ROOMS = [
  { name: 'المجلس العام', category: 'general', topic: 'ملتقى عام للدردشة الصوتية والكتابة', featured: true, capacity: 300 },
  { name: 'سهرة عربية', category: 'general', topic: 'سهرة وسوالف عربية', featured: true, capacity: 200 },
  { name: 'العراق', category: 'countries', topic: 'غرفة أهل العراق', capacity: 200 },
  { name: 'سوريا', category: 'countries', topic: 'غرفة أهل سوريا', capacity: 200 },
  { name: 'مصر', category: 'countries', topic: 'غرفة أهل مصر', capacity: 200 },
  { name: 'السعودية', category: 'countries', topic: 'غرفة أهل السعودية', capacity: 200 },
  { name: 'الخليج', category: 'regions', topic: 'غرفة أهل الخليج', capacity: 200 },
  { name: 'المغرب العربي', category: 'regions', topic: 'غرفة أهل المغرب العربي', capacity: 200 },
  { name: 'بلاد الشام', category: 'regions', topic: 'غرفة أهل الشام', capacity: 200 },
];
/* 🖼️ إطارات بروفايل للشراء بالعملات (العملات تنشرى PayPal عند المالك) */
const FRAME_CATALOG = [
  { id: 'pink', name: 'وردي', icon: '🌸', cost: 50 },
  { id: 'blue', name: 'أزرق', icon: '💙', cost: 50 },
  { id: 'neon', name: 'نيون', icon: '⚡', cost: 100 },
  { id: 'gold', name: 'ذهبي', icon: '👑', cost: 200 },
  { id: 'royal', name: 'ملكي', icon: '💜', cost: 300 },
  { id: 'diamond', name: 'ماسي', icon: '💎', cost: 500 },
];
const FRAME_IDS = new Set(FRAME_CATALOG.map((f) => f.id));
function defaultCommerce() {
  return {
    settings: {
      currency: 'EUR',
      plans: {
        vip30: { id: 'vip30', type: 'vip', label: 'VIP شهر', priceCents: 0, days: 30, coins: 500 },
        vip90: { id: 'vip90', type: 'vip', label: 'VIP ٣ أشهر', priceCents: 0, days: 90, coins: 1800 },
        room30: { id: 'room30', type: 'premiumRoom', label: 'غرفة مميزة شهر', priceCents: 0, days: 30, capacity: 500 },
        promotion7: { id: 'promotion7', type: 'promotion', label: 'ترويج غرفة أسبوع', priceCents: 0, days: 7 },
        coins100: { id: 'coins100', type: 'coins', label: '١٠٠ عملة', priceCents: 199, coins: 100 },
        coins550: { id: 'coins550', type: 'coins', label: '٥٥٠ عملة', priceCents: 799, coins: 550 },
        coins1200: { id: 'coins1200', type: 'coins', label: '١٢٠٠ عملة', priceCents: 1499, coins: 1200 },
      },
      frames: FRAME_CATALOG.map((f) => ({ ...f })),
      gifts: [
        { id: 'rose', name: 'وردة', icon: '🌹', cost: 10 },
        { id: 'coffee', name: 'قهوة', icon: '☕', cost: 20 },
        { id: 'star', name: 'نجمة', icon: '⭐', cost: 50 },
        { id: 'crown', name: 'تاج', icon: '👑', cost: 100 },
        { id: 'rocket', name: 'صاروخ', icon: '🚀', cost: 200 },
      ],
      ads: [], creatorSharePercent: 70,
      paypalEmail: 'alkaeryons@gmail.com',
      terms: 'كل شيء مجاني: الغرف والمجتمعات والقروبات. الهدايا وإطارات البروفايل بس بعملات مدفوعة: اشتري باقة عملات، ادفع عبر PayPal للمالك، وهو يفعّل طلبك يدويًا بعد وصول الدفع.',
      refund: 'العملات والهدايا والإطارات المستعملة لا تُسترد. أي مشكلة بالدفع راجع المالك.',
    },
    orders: {}, transactions: [], audit: [], payoutRequests: {},
  };
}
function normalizeCommerce(input) {
  const base = defaultCommerce();
  if (!input || typeof input !== 'object') return base;
  const settings = { ...base.settings, ...(input.settings || {}) };
  settings.plans = { ...base.settings.plans, ...((input.settings && input.settings.plans) || {}) };
  if (!Array.isArray(settings.gifts) || !settings.gifts.length) settings.gifts = base.settings.gifts;
  if (!Array.isArray(settings.ads)) settings.ads = [];
  // كل شيء مجاني إلا باقات العملات والهدايا (قرار المالك 2026-12-14)
  for (const plan of Object.values(settings.plans)) {
    if (plan.type === 'coins') { if (!(plan.priceCents > 0)) plan.priceCents = (base.settings.plans[plan.id] || {}).priceCents || 199; }
    else plan.priceCents = 0;
  }
  for (const g of settings.gifts) { if (!(g.cost > 0)) g.cost = (base.settings.gifts.find((x) => x.id === g.id) || {}).cost || 10; }
  settings.frames = FRAME_CATALOG.map((f) => ({ ...f })); // أسعار الإطارات ثابتة بالعملات
  if (!settings.paypalEmail) settings.paypalEmail = base.settings.paypalEmail;
  // شروط/استرداد/نسبة المبدع المضبوطة من المالك تبقى كما هي، لا تُصفَّر عند التحميل
  if (typeof settings.terms !== 'string' || !settings.terms) settings.terms = base.settings.terms;
  if (typeof settings.refund !== 'string' || !settings.refund) settings.refund = base.settings.refund;
  settings.creatorSharePercent = Number.isFinite(Number(settings.creatorSharePercent))
    ? Math.min(100, Math.max(0, Number(settings.creatorSharePercent))) : 70;
  return {
    settings,
    orders: input.orders || {},
    transactions: Array.isArray(input.transactions) ? input.transactions : [],
    audit: Array.isArray(input.audit) ? input.audit : [],
    payoutRequests: input.payoutRequests || {},
  };
}
const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
function validAvatar(v) { return typeof v === 'string' && v.length <= 140000 && AVATAR_RE.test(v); }
/* 🖼️ صورة واجهة (غلاف) المجتمع/القروب: مضغوطة بالجهاز قبل الرفع.
 * GIF متحركة مسموحة للواجهة بس (مو للبروفايل)، وحدّها أكبر شوي لأن ضغطها
 * بالكانفس يقتل الحركة، فتنرفع كما هي بحد ~590KB حتى تضل خفيفة على الكل. */
const COVER_RE = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
function validCover(v) {
  return typeof v === 'string' &&
    v.length <= (v.startsWith('data:image/gif;') ? 800000 : 300000) && COVER_RE.test(v);
}
function cleanCover(v) { return validCover(v) ? v : ''; }
function normalizeAvatars(input) {
  const out = {};
  if (input && typeof input === 'object') {
    for (const [k, v] of Object.entries(input).slice(-10000)) {
      const key = String(k || '').trim().toLowerCase();
      if (/^[\p{L}\p{N}_.:-]{2,80}$/u.test(key) && validAvatar(v)) out[key] = v;
    }
  }
  return out;
}
function avatarOf(key) {
  if (!state.avatars || typeof state.avatars !== 'object') state.avatars = {};
  const k = String(key || '').trim().toLowerCase();
  const v = Object.prototype.hasOwnProperty.call(state.avatars, k) ? state.avatars[k] : '';
  return typeof v === 'string' ? v : '';
}
function ownedFramesOf(key) {
  const k = String(key || '').trim().toLowerCase();
  if (k === String(OWNER_USERNAME).toLowerCase()) return FRAME_CATALOG.map((f) => f.id);
  const user = userRecord(k);
  if (!user) return [];
  ensureUserFields(user);
  return [...user.ownedFrames];
}
function frameOf(key) {
  const k = String(key || '').trim().toLowerCase();
  if (!k) return 'none';
  if (k === String(OWNER_USERNAME).toLowerCase()) return 'diamond';
  const user = userRecord(k);
  if (!user) return 'none';
  ensureUserFields(user);
  return FRAME_IDS.has(user.frame) && user.ownedFrames.includes(user.frame) ? user.frame : 'none';
}
function defaultState() {
  const rooms = {};
  for (const seed of SEED_ROOMS) {
    const room = makeRoom({ ...seed, ownerUsername: OWNER_USERNAME, permanent: true });
    rooms[room.id] = room;
  }
  return {
    users: {},        // usernameLower -> {username, passHash, createdAt}
    globalBans: {},   // usernameLower -> {username, displayName, at}
    sessions: {},     // tokenHash -> {username, displayName, role, expires}
    categories: DEFAULT_CATEGORIES,
    commerce: defaultCommerce(),
    safety: { blockedWords: [] },
    reports: [], moderationLog: [],
    analytics: { joins: 0, messages: 0, peakOnline: 0, days: {} },
    posts: [], stories: [], videos: {}, pendingRooms: [], market: [],
    avatars: {}, // key (usernameLower | guest:<id> | guest-xxxx) -> data URL صورة بروفايل مضغوطة
    community: defaultCommunity(),
    rooms,
  };
}
function normalizeRoom(room) {
  room.category = cleanCategory(room.category);
  room.topic = typeof room.topic === 'string' ? room.topic.slice(0, 160) : '';
  room.capacity = cleanCapacity(room.capacity);
  room.featured = Boolean(room.featured);
  room.premiumUntil = Number(room.premiumUntil) || 0;
  room.promotedUntil = Number(room.promotedUntil) || 0;
  if (!('expiresAt' in room)) {
    const isSeed = SEED_ROOMS.some((seed) => lowerEarly(seed.name) === lowerEarly(room.name));
    room.expiresAt = isSeed ? 0 : (Number(room.createdAt) || Date.now()) + 30 * 24 * 60 * 60 * 1000;
  }
  room.vipOnly = Boolean(room.vipOnly);
  room.safeMode = Boolean(room.safeMode);
  if (!Array.isArray(room.events)) room.events = [];
  if (!('poll' in room)) room.poll = null;
  if (!('quiz' in room)) room.quiz = null;
  if (!('nowPlaying' in room)) room.nowPlaying = null;
  room.quizScores = room.quizScores || {};
  room.stats = room.stats || { joins: 0, messages: 0, peak: 0, visitors: {}, gifts: 0, tipsCoins: 0 };
  room.stats.visitors = room.stats.visitors || {};
  if (!('passwordHash' in room)) room.passwordHash = null;
  room.locked = Boolean(room.locked);
  room.pinned = room.pinned || null;
  room.mods = room.mods || {};
  room.modRanks = room.modRanks || {};
  room.bans = room.bans || {};
  room.mutedUsers = room.mutedUsers && typeof room.mutedUsers === 'object' ? room.mutedUsers : {};
  if (!Array.isArray(room.channels) || !room.channels.length) {
    room.channels = [{ id: newId(), name: 'عام', messages: [] }];
  }
  if (!Array.isArray(room.voiceRooms) || !room.voiceRooms.length) {
    room.voiceRooms = [{ id: newId(), name: 'المجلس الصوتي' }];
  }
  return room;
}
let state = defaultState();
try {
  if (fs.existsSync(DATA_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (parsed && parsed.users && parsed.rooms) {
      state = {
        users: parsed.users || {}, globalBans: parsed.globalBans || {},
        sessions: parsed.sessions || {}, rooms: parsed.rooms || {},
        categories: Array.isArray(parsed.categories) && parsed.categories.length
          ? parsed.categories.filter((c) => c && CATEGORY_IDS.has(c.id))
          : DEFAULT_CATEGORIES,
        commerce: normalizeCommerce(parsed.commerce),
        safety: parsed.safety && Array.isArray(parsed.safety.blockedWords) ? parsed.safety : { blockedWords: [] },
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        moderationLog: Array.isArray(parsed.moderationLog) ? parsed.moderationLog : [],
        analytics: parsed.analytics || { joins: 0, messages: 0, peakOnline: 0, days: {} },
        posts: Array.isArray(parsed.posts) ? parsed.posts.slice(-200) : [],
        stories: Array.isArray(parsed.stories) ? parsed.stories.slice(-200) : [],
        videos: parsed.videos && typeof parsed.videos === 'object' ? parsed.videos : {},
        pendingRooms: Array.isArray(parsed.pendingRooms) ? parsed.pendingRooms.slice(-100) : [],
        market: Array.isArray(parsed.market) ? parsed.market.slice(0, 100) : [],
        community: normalizeCommunity(parsed.community),
        avatars: normalizeAvatars(parsed.avatars),
      };
      if (!state.categories.length) state.categories = DEFAULT_CATEGORIES;
      for (const room of Object.values(state.rooms)) normalizeRoom(room);
      // غرف عربية أولية إن غابت (ترقية من نسخة أقدم)، بلا تكرار بالاسم
      const names = new Set(Object.values(state.rooms).map((r) => lowerEarly(r.name)));
      for (const seed of SEED_ROOMS) {
        if (!names.has(lowerEarly(seed.name))) {
          const room = makeRoom({ ...seed, ownerUsername: OWNER_USERNAME, permanent: true });
          state.rooms[room.id] = room;
        }
      }
    }
  }
} catch (err) {
  console.error('تعذّرت قراءة ملف البيانات، سيبدأ الخادم بحالة جديدة:', err.message);
}
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
let dbStatus = DATABASE_URL ? 'configured' : 'not-configured';
/* حارس أمان: إذا فشل تحميل Neon لا نحفظ فوقها أبدًا، حتى لا نمسح
 * البيانات الحقيقية بحالة محلية فارغة/قديمة. يبقى الحفظ المحلي فقط. */
let dbLoadFailed = false;
async function neonQuery(query, params = []) {
  const host = new URL(DATABASE_URL).hostname;
  const apiHost = host.replace('-pooler.', '.');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`https://${apiHost}/sql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': DATABASE_URL },
      body: JSON.stringify({ query, params }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Neon ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}
let remoteSaveTimer = null;
function saveRemoteState() {
  if (!DATABASE_URL || dbLoadFailed) return;
  clearTimeout(remoteSaveTimer);
  remoteSaveTimer = setTimeout(() => {
    if (dbLoadFailed) return;
    neonQuery('INSERT INTO shati_state (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data',
      [JSON.stringify(state)]).then(() => { dbStatus = 'saved'; }).catch((err) => { dbStatus = 'save-error: ' + err.message; console.error('تعذّر الحفظ بقاعدة البيانات:', err.message); });
  }, 1000);
}
async function loadRemoteState() {
  if (!DATABASE_URL) return;
  try {
  await neonQuery('CREATE TABLE IF NOT EXISTS shati_state (id int PRIMARY KEY, data jsonb NOT NULL)');
  const result = await neonQuery('SELECT data FROM shati_state WHERE id = 1');
  const parsed = result.rows && result.rows[0] && result.rows[0].data;
  if (!parsed) { saveRemoteState(); return; } // قاعدة جديدة فارغة: أول حفظ مشروع
  if (!parsed.users || !parsed.rooms) throw new Error('بيانات Neon موجودة لكن غير صالحة الشكل');
  state.users = parsed.users || {};
  state.globalBans = parsed.globalBans || {};
  state.sessions = parsed.sessions || {};
  state.rooms = parsed.rooms || {};
  state.commerce = normalizeCommerce(parsed.commerce);
  state.posts = Array.isArray(parsed.posts) ? parsed.posts.slice(-200) : [];
  state.stories = Array.isArray(parsed.stories) ? parsed.stories.slice(-200) : [];
  state.videos = parsed.videos && typeof parsed.videos === 'object' ? parsed.videos : {};
  state.pendingRooms = Array.isArray(parsed.pendingRooms) ? parsed.pendingRooms.slice(-100) : [];
  state.market = Array.isArray(parsed.market) ? parsed.market.slice(0, 100) : [];
  state.community = normalizeCommunity(parsed.community);
  state.avatars = normalizeAvatars(parsed.avatars);
  state.reports = Array.isArray(parsed.reports) ? parsed.reports : [];
  state.moderationLog = Array.isArray(parsed.moderationLog) ? parsed.moderationLog : [];
  state.analytics = parsed.analytics || state.analytics;
  state.safety = parsed.safety && Array.isArray(parsed.safety.blockedWords) ? parsed.safety : { blockedWords: [] };
  state.categories = Array.isArray(parsed.categories) && parsed.categories.length
    ? parsed.categories.filter((c) => c && CATEGORY_IDS.has(c.id)) : DEFAULT_CATEGORIES;
  if (!state.categories.length) state.categories = DEFAULT_CATEGORIES;
  for (const room of Object.values(state.rooms)) normalizeRoom(room);
  const names = new Set(Object.values(state.rooms).map((r) => lowerEarly(r.name)));
  for (const seed of SEED_ROOMS) {
    if (!names.has(lowerEarly(seed.name))) {
      const room = makeRoom({ ...seed, ownerUsername: OWNER_USERNAME, permanent: true });
      state.rooms[room.id] = room;
    }
  }
  dbStatus = 'loaded';
  console.log('حُمّلت البيانات الدائمة من قاعدة البيانات.');
  } catch (err) { dbLoadFailed = true; throw err; }
}
let saveTimer = null;
/* عند إيقاف السيرفر (Render يرسل SIGTERM) نفرّغ الحفظ فورًا بدل انتظار
 * مؤقّتات التأجيل، حتى لا تضيع آخر تغييرات. لا نكتب فوق Neon إن فشل تحميلها. */
let shuttingDown = false;
async function flushStateAndExit() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearTimeout(saveTimer); clearTimeout(remoteSaveTimer);
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) { console.error('تعذّر الحفظ المحلي عند الإيقاف:', err.message); }
  if (DATABASE_URL && !dbLoadFailed) {
    try {
      await neonQuery('INSERT INTO shati_state (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data',
        [JSON.stringify(state)]);
    } catch (err) { console.error('تعذّر الحفظ بقاعدة البيانات عند الإيقاف:', err.message); }
  }
  process.exit(0);
}
process.on('SIGTERM', flushStateAndExit);
process.on('SIGINT', flushStateAndExit);
function saveState() {
  saveRemoteState();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
      const tmp = DATA_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, DATA_FILE);
    } catch (err) { console.error('تعذّر حفظ البيانات:', err.message); }
  }, 200);
}

/* ---------------- أدوات ---------------- */
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const lower = (s) => String(s || '').trim().toLowerCase();
function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').trim().slice(0, max);
}
function timingSafeEqualStr(a, b) {
  return crypto.timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const hash = crypto.scryptSync(password, parts[1], 64);
  const expected = Buffer.from(parts[2], 'hex');
  return hash.length === expected.length && crypto.timingSafeEqual(hash, expected);
}
function validUsername(name) {
  return /^[\p{L}\p{N}_.-]{3,24}$/u.test(name);
}
/* ---------------- LiveKit SFU: رموز وAPI إدارة ----------------
 * رمز الدخول JWT موقّع HS256 بسرّ LiveKit، يولّده هذا السيرفر فقط بعد
 * التحقق من جلسة المستخدم وعضويته وصلاحياته في الغرفة. رموز الإدارة
 * (roomAdmin/roomCreate) لا تصل إلى المتصفح أبدًا؛ تُستخدم هنا فقط
 * لاستدعاء RoomService API على شبكة Docker الداخلية. */
const b64url = (input) => Buffer.from(input).toString('base64url');
function livekitToken({ identity, name, ttlSec, video, metadata }) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: LIVEKIT_API_KEY, sub: identity, name: name || identity,
    iat: now, nbf: now, exp: now + ttlSec, jti: newId(), video,
  };
  if (metadata) payload.metadata = metadata;
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = crypto.createHmac('sha256', LIVEKIT_API_SECRET).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}
function sfuRoomName(roomId, voiceRoomId) {
  return `chat:${roomId}:voice:${voiceRoomId}`;
}
async function livekitApi(method, body, videoGrant) {
  if (!sfuConfigured()) return null;
  const token = livekitToken({
    identity: 'chat-server', name: 'chat-server', ttlSec: 300, video: videoGrant,
  });
  const res = await fetch(`${LIVEKIT_INTERNAL_URL}/twirp/livekit.RoomService/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : {}; } catch { /* ignore */ }
  if (!res.ok) throw new Error(`LiveKit ${method} HTTP ${res.status}: ${text.slice(0, 200)}`);
  return json;
}
function sfuBestEffort(label, promise) {
  Promise.resolve(promise).catch((err) => console.error(`[LiveKit] ${label}:`, err.message));
}
/* كتم/فك كتم مايك مشارك في كل غرف الصوت التابعة لغرفة الشات، من جهة SFU. */
async function sfuSetMuted(room, username, muted) {
  if (!sfuConfigured()) return;
  for (const voice of room.voiceRooms) {
    const sfuRoom = sfuRoomName(room.id, voice.id);
    let participants = [];
    try {
      const listed = await livekitApi('ListParticipants', { room: sfuRoom },
        { roomAdmin: true, room: sfuRoom });
      participants = (listed && listed.participants) || [];
    } catch { continue; } // الغرفة الصوتية فارغة/غير منشأة بعد في SFU
    const participant = participants.find((p) => lower(p.identity) === lower(username));
    if (!participant) continue;
    for (const track of participant.tracks || []) {
      const isAudio = track.type === 0 || track.type === 'AUDIO' || track.source === 2 || track.source === 'MICROPHONE';
      if (!isAudio || !track.sid) continue;
      await livekitApi('MutePublishedTrack',
        { room: sfuRoom, identity: participant.identity, track_sid: track.sid, muted },
        { roomAdmin: true, room: sfuRoom });
    }
  }
}
async function sfuSetPublish(room, username, canPublish) {
  if (!sfuConfigured()) return;
  for (const voice of room.voiceRooms) {
    const sfuRoom = sfuRoomName(room.id, voice.id);
    try {
      await livekitApi('UpdateParticipant', {
        room: sfuRoom, identity: username,
        permission: {
          canSubscribe: true, canPublish: Boolean(canPublish), canPublishData: false,
          canPublishSources: canPublish ? ['microphone', 'camera'] : [],
        },
      }, { roomAdmin: true, room: sfuRoom });
    } catch { /* غير حاضر في SFU بعد؛ رمز الدخول التالي يعكس الصلاحية */ }
  }
}
async function sfuRemoveFromRoom(room, username) {
  if (!sfuConfigured()) return;
  for (const voice of room.voiceRooms) {
    const sfuRoom = sfuRoomName(room.id, voice.id);
    try {
      await livekitApi('RemoveParticipant', { room: sfuRoom, identity: username },
        { roomAdmin: true, room: sfuRoom });
    } catch { /* غير حاضر في هذه الغرفة الصوتية */ }
  }
}
async function sfuRemoveEverywhere(username) {
  if (!sfuConfigured()) return;
  for (const room of Object.values(state.rooms)) await sfuRemoveFromRoom(room, username);
}
async function sfuDeleteVoiceRoom(room, voiceRoomId) {
  if (!sfuConfigured()) return;
  const sfuRoom = sfuRoomName(room.id, voiceRoomId);
  try {
    await livekitApi('DeleteRoom', { room: sfuRoom }, { roomCreate: true });
  } catch { /* غير موجودة في SFU بعد */ }
}
async function sfuDeleteChatRoom(room) {
  for (const voice of room.voiceRooms) await sfuDeleteVoiceRoom(room, voice.id);
}

/* ---------------- الجلسات ---------------- */
function createSession(username, role, displayName) {
  const token = crypto.randomBytes(32).toString('hex');
  const ttl = role === 'guest' ? 24 * 60 * 60 * 1000 : SESSION_MS;
  state.sessions[sha256(token)] = {
    username, displayName: displayName || username, role, expires: Date.now() + ttl,
  };
  saveState();
  return token;
}
function sessionFromRequest(req) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/(?:^|;\s*)session=([a-f0-9]{64})/);
  if (!match) return null;
  const sess = state.sessions[sha256(match[1])];
  if (!sess || sess.expires < Date.now()) {
    if (sess) { delete state.sessions[sha256(match[1])]; saveState(); }
    return null;
  }
  if (sess.role !== 'owner' && state.globalBans[lower(sess.username)]) return null;
  return sess;
}
function isSecureRequest(req) {
  return Boolean(req.socket.encrypted) ||
    (TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');
}
function sessionCookie(req, token) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`;
}

/* ---------------- ملفات وأمان وتحليلات ---------------- */
function ensureUserFields(user) {
  if (!user || typeof user !== 'object') return null;
  user.coins = Math.max(0, Math.floor(user.coins || 0));
  user.vipUntil = user.vipUntil || 0;
  user.bio = user.bio || '';
  user.frame = FRAME_IDS.has(user.frame) ? user.frame : 'none';
  if (!Array.isArray(user.ownedFrames)) user.ownedFrames = [];
  user.ownedFrames = [...new Set(user.ownedFrames.filter((f) => FRAME_IDS.has(f)))];
  // اللي كان لابس إطار من قبل (مجاني قديمًا) يضل عنده، ما ينخصم منه شي
  if (user.frame !== 'none' && !user.ownedFrames.includes(user.frame)) user.ownedFrames.push(user.frame);
  user.points = Math.max(0, Math.floor(user.points || 0));
  user.earningsCoins = Math.max(0, Math.floor(user.earningsCoins || 0));
  for (const key of ['followers', 'following', 'friends', 'friendRequests', 'notifications']) {
    if (!Array.isArray(user[key])) user[key] = [];
  }
  user.stats = user.stats || { messages: 0, giftsSent: 0, giftsReceived: 0, quizCorrect: 0, tipsReceived: 0 };
  return user;
}
function notifyUser(username, text, kind = 'info') {
  const user = ensureUserFields(userRecord(username));
  if (!user) return;
  user.notifications.push({ id: newId(), text: cleanText(text, 300), kind, at: Date.now(), read: false });
  if (user.notifications.length > 100) user.notifications = user.notifications.slice(-100);
  saveState();
  for (const c of connsOfUsername(username)) {
    c.send({ type: 'notification', notification: user.notifications[user.notifications.length - 1] });
  }
}
function achievementsOf(user) {
  if (!user) return [];
  ensureUserFields(user);
  const out = [];
  if (user.vipUntil > Date.now()) out.push('💎 VIP');
  if (user.points >= 100) out.push('🏆 نجم المسابقات');
  if (user.stats.giftsSent >= 10) out.push('🎁 كريم الهدايا');
  if (user.stats.messages >= 100) out.push('💬 صوت المجلس');
  if (user.followers.length >= 10) out.push('🌟 مضيف محبوب');
  return out;
}
function levelOf(user) {
  if (!user) return 1;
  ensureUserFields(user);
  return Math.min(50, 1 + Math.floor((user.points + user.stats.messages + user.stats.giftsSent * 5) / 100));
}
function publicProfile(username) {
  const user = ensureUserFields(userRecord(username));
  if (!user) {
    if (lower(username) === lower(OWNER_USERNAME)) {
      return { username: OWNER_USERNAME, avatar: avatarOf(lower(OWNER_USERNAME)),
        bio: '👑 مالك المنصة', frame: 'diamond', ownedFrames: FRAME_CATALOG.map((f) => f.id), vip: true, vipUntil: 0, level: 50, points: 9999,
        followers: 0, following: 0, friends: 0, followerNames: [], followingNames: [],
        achievements: ['👑 مالك المنصة'], stats: { messages: 0, giftsSent: 0, giftsReceived: 0, quizCorrect: 0, tipsReceived: 0 } };
    }
    return null;
  }
  return {
    username: user.username, avatar: avatarOf(lower(user.username)), bio: user.bio, frame: frameOf(lower(user.username)), ownedFrames: ownedFramesOf(lower(user.username)), vip: user.vipUntil > Date.now(),
    vipUntil: user.vipUntil, level: levelOf(user), points: user.points,
    followers: user.followers.length, following: user.following.length, friends: user.friends.length, followerNames: user.followers.slice(-30), followingNames: user.following.slice(-30),
    achievements: achievementsOf(user), stats: user.stats,
  };
}
function moderationLog(actor, action, details) {
  state.moderationLog.push({ id: newId(), at: Date.now(), actor, action, details: details || {} });
  if (state.moderationLog.length > 1000) state.moderationLog = state.moderationLog.slice(-1000);
}
function filterBlockedWords(text) {
  let out = text;
  for (const word of state.safety.blockedWords || []) {
    if (!word) continue;
    out = out.split(word).join('***');
  }
  return out;
}
function analyticsDay() {
  const day = new Date().toISOString().slice(0, 10);
  state.analytics.days = state.analytics.days || {};
  if (!state.analytics.days[day]) state.analytics.days[day] = { joins: 0, messages: 0, users: {} };
  return state.analytics.days[day];
}

/* ---------------- التجارة والربح ---------------- */
/* أسماء محجوزة تمنع تلوث البروتوتايب: لا تُسجَّل حسابات جديدة بها،
 * والبحث بـ hasOwn حتى لا يرجع Object.prototype/constructor الموروثة
 * كأنها مستخدم، وحتى يبقى أي حساب حقيقي قديم بهذا الاسم شغالًا. */
const RESERVED_USER_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function userRecord(username) {
  const k = lower(username);
  return Object.prototype.hasOwnProperty.call(state.users, k) ? state.users[k] : null;
}
function refreshExpiries() {
  const now = Date.now();
  let changed = false;
  for (const user of Object.values(state.users)) {
    if (user.vipUntil && user.vipUntil <= now) { user.vipUntil = 0; changed = true; }
    if (!Number.isFinite(user.coins)) user.coins = 0;
  }
  for (const room of Object.values(state.rooms)) {
    if (room.expiresAt && room.expiresAt <= now) {
      const members = roomMembers(room.id);
      const liveActive = Boolean(room.live && members.some((c) => c.id === room.live.hostId));
      if (members.length || liveActive) {
        room.expiresAt = now + 60 * 60 * 1000; // مشغولة/فيها لايف: مهلة ساعة ولا تُحذف تحت أهلها
        changed = true;
      } else {
        delete state.rooms[room.id];
        changed = true;
        continue;
      }
    }
    if (room.premiumUntil && room.premiumUntil <= now) {
      room.premiumUntil = 0;
      if (!room.promotedUntil || room.promotedUntil <= now) room.featured = false;
      if (room.capacity > 200) room.capacity = 200;
      changed = true;
    }
    if (room.promotedUntil && room.promotedUntil <= now) {
      room.promotedUntil = 0;
      if (!room.premiumUntil || room.premiumUntil <= now) room.featured = false;
      changed = true;
    }
  }
  if (changed) saveState();
}
const isVip = (username) => {
  const user = userRecord(username);
  return Boolean(user && user.vipUntil && user.vipUntil > Date.now());
};
function audit(actor, action, details) {
  state.commerce.audit.push({ id: newId(), at: Date.now(), actor, action, details: details || {} });
  if (state.commerce.audit.length > 1000) state.commerce.audit = state.commerce.audit.slice(-1000);
}
function addTransaction(entry) {
  state.commerce.transactions.push({ id: newId(), at: Date.now(), ...entry });
  if (state.commerce.transactions.length > 5000) {
    state.commerce.transactions = state.commerce.transactions.slice(-5000);
  }
}
function publicOrder(order) {
  if (!order) return null;
  const { roomPasswordHash, ...rest } = order;
  return rest;
}
function commercePublic(username) {
  refreshExpiries();
  const user = username ? userRecord(username) : null;
  return {
    settings: state.commerce.settings, market: state.market || [],
    paymentConfigured: paymentConfigured(),
    paymentProvider: paymentConfigured() ? 'stripe' : null,
    balance: user ? Math.max(0, Math.floor(user.coins || 0)) : 0,
    frames: FRAME_CATALOG,
    myFrame: username ? frameOf(lower(username)) : 'none',
    myFrames: username ? ownedFramesOf(lower(username)) : [],
    vipUntil: user ? user.vipUntil || 0 : 0,
    vip: username ? isVip(username) : false,
    earningsCoins: user ? ensureUserFields(user).earningsCoins : 0,
    payoutRequests: username ? Object.values(state.commerce.payoutRequests || {})
      .filter((r) => lower(r.username) === lower(username)).slice(-20).reverse() : [],
    orders: username ? Object.values(state.commerce.orders)
      .filter((o) => lower(o.username) === lower(username))
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, 30).map(publicOrder) : [],
    transactions: username ? state.commerce.transactions
      .filter((t) => lower(t.username || '') === lower(username)).slice(-30).reverse() : [],
  };
}
function buyFrameFor(username, frameId, isOwnerFlag) {
  const frame = FRAME_CATALOG.find((f) => f.id === String(frameId || ''));
  if (!frame) return { status: 400, error: 'الإطار غير موجود.' };
  if (isOwnerFlag || lower(username) === lower(OWNER_USERNAME)) {
    return { ok: true, charged: 0, balance: 0, frame: frame.id,
      ownedFrames: FRAME_CATALOG.map((f) => f.id),
      message: `🖼️ لبست إطار ${frame.icon} ${frame.name} — للمالك كل الإطارات مجانية 👑` };
  }
  const user = ensureUserFields(userRecord(username));
  if (!user) return { status: 401, error: 'الإطارات تحتاج حسابًا مسجلًا وعملات 🖼️ سجّل مجانًا أولًا.' };
  if (user.ownedFrames.includes(frame.id)) {
    user.frame = frame.id; saveState();
    return { ok: true, charged: 0, balance: user.coins, frame: frame.id,
      ownedFrames: [...user.ownedFrames],
      message: `🖼️ إطار ${frame.icon} ${frame.name} عندك أصلًا، لبسته هسه.` };
  }
  const cost = Math.max(0, Math.floor(frame.cost || 0));
  if (Math.floor(user.coins || 0) < cost) {
    return { status: 402, error: `رصيدك غير كافٍ: إطار ${frame.icon} ${frame.name} ${cost} عملة ورصيدك ${Math.floor(user.coins || 0)}. اشتري عملات من ملفك 🎁` };
  }
  user.coins = Math.floor(user.coins) - cost;
  user.ownedFrames.push(frame.id);
  user.frame = frame.id;
  addTransaction({ type: 'frame_purchase', username: user.username, frameId: frame.id,
    coins: -cost, balance: user.coins });
  audit(user.username, 'frame.purchased', { frameId: frame.id, cost });
  saveState();
  return { ok: true, charged: cost, balance: user.coins, frame: frame.id,
    ownedFrames: [...user.ownedFrames],
    message: `🖼️ مبروك! اشتريت ولبست إطار ${frame.icon} ${frame.name} بـ${cost} عملة. رصيدك ${user.coins}.` };
}
function equipFrameFor(username, frameId, isOwnerFlag) {
  const id = String(frameId || 'none');
  if (id !== 'none' && !FRAME_IDS.has(id)) return { status: 400, error: 'إطار غير معروف.' };
  if (isOwnerFlag || lower(username) === lower(OWNER_USERNAME)) {
    return { ok: true, charged: 0, balance: 0, frame: id === 'none' ? 'diamond' : id,
      ownedFrames: FRAME_CATALOG.map((f) => f.id), message: '🖼️ انلبس الإطار.' };
  }
  const user = ensureUserFields(userRecord(username));
  if (!user) return { status: 401, error: 'الإطارات تحتاج حسابًا مسجلًا 🖼️' };
  if (id !== 'none' && !user.ownedFrames.includes(id)) {
    const frame = FRAME_CATALOG.find((f) => f.id === id);
    return { status: 403, error: `إطار ${frame.icon} ${frame.name} مو عندك بعد، اشتريه بـ${frame.cost} عملة 🖼️` };
  }
  user.frame = id; saveState();
  return { ok: true, charged: 0, balance: user.coins, frame: id,
    ownedFrames: [...user.ownedFrames],
    message: id === 'none' ? '🖼️ شلت الإطار.' : '🖼️ انلبس الإطار.' };
}
function activateOrder(order, actor, provider) {
  if (!order || order.status === 'activated') return order;
  if (!['pending_manual', 'pending_payment', 'paid'].includes(order.status)) {
    throw new Error('الطلب غير قابل للتفعيل.');
  }
  const plan = state.commerce.settings.plans[order.planId] || order.planSnapshot;
  if (!plan) throw new Error('الباقة غير موجودة.');
  const user = userRecord(order.username);
  if (!user) throw new Error('حساب المشتري غير موجود.');
  const now = Date.now();
  const daysMs = Number(plan.days || 0) * 24 * 60 * 60 * 1000;
  let result = {};
  if (plan.type === 'vip') {
    user.vipUntil = Math.max(now, user.vipUntil || 0) + daysMs;
    user.coins = Math.max(0, Math.floor(user.coins || 0)) + Math.floor(plan.coins || 0);
    result = { vipUntil: user.vipUntil, coinsGranted: Math.floor(plan.coins || 0) };
  } else if (plan.type === 'coins') {
    user.coins = Math.max(0, Math.floor(user.coins || 0)) + Math.floor(plan.coins || 0);
    result = { coinsGranted: Math.floor(plan.coins || 0), balance: user.coins };
  } else if (plan.type === 'premiumRoom') {
    let room = order.roomId ? state.rooms[order.roomId] : null;
    if (!room && order.newRoom) {
      room = makeRoom({
        name: order.newRoom.name, ownerUsername: order.username,
        category: order.newRoom.category, topic: order.newRoom.topic,
        capacity: plan.capacity || order.newRoom.capacity || 500,
        passwordHash: order.roomPasswordHash || null, vipOnly: Boolean(order.newRoom.vipOnly),
      });
      state.rooms[room.id] = room;
      order.roomId = room.id;
    }
    if (!room) throw new Error('الغرفة غير موجودة.');
    room.premiumUntil = Math.max(now, room.premiumUntil || 0) + daysMs;
    room.expiresAt = Math.max(room.expiresAt || 0, room.premiumUntil);
    room.featured = true;
    room.capacity = Math.max(room.capacity, cleanCapacity(plan.capacity || 500));
    result = { roomId: room.id, premiumUntil: room.premiumUntil, capacity: room.capacity };
  } else if (plan.type === 'promotion') {
    const room = state.rooms[order.roomId];
    if (!room) throw new Error('الغرفة غير موجودة.');
    room.promotedUntil = Math.max(now, room.promotedUntil || 0) + daysMs;
    result = { roomId: room.id, promotedUntil: room.promotedUntil };
  } else throw new Error('نوع باقة غير معروف.');
  order.status = 'activated';
  order.activatedAt = now;
  order.activatedBy = actor;
  order.provider = provider || order.provider || 'manual';
  order.result = result;
  addTransaction({
    type: 'purchase', username: order.username, orderId: order.id, planId: order.planId,
    amountCents: order.amountCents, currency: order.currency, provider: order.provider,
  });
  audit(actor, 'order.activated', { orderId: order.id, username: order.username, planId: order.planId, provider: order.provider });
  saveState();
  broadcastPresence();
  return order;
}
function commerceDashboard() {
  refreshExpiries();
  const orders = Object.values(state.commerce.orders).sort((a, b) => b.createdAt - a.createdAt);
  const purchases = state.commerce.transactions.filter((t) => t.type === 'purchase');
  const now = Date.now();
  const soon = now + 7 * 24 * 60 * 60 * 1000;
  return {
    settings: state.commerce.settings,
    paymentConfigured: paymentConfigured(),
    orders: orders.slice(0, 100).map(publicOrder),
    pendingOrders: orders.filter((o) => o.status.startsWith('pending')).length,
    revenueCents: purchases.reduce((n, t) => n + (t.amountCents || 0), 0),
    revenueByCurrency: purchases.reduce((acc, t) => {
      acc[t.currency] = (acc[t.currency] || 0) + (t.amountCents || 0); return acc;
    }, {}),
    vipUsers: Object.values(state.users).filter((u) => u.vipUntil > now)
      .map((u) => ({ username: u.username, vipUntil: u.vipUntil, coins: u.coins || 0 })),
    expiringVip: Object.values(state.users).filter((u) => u.vipUntil > now && u.vipUntil <= soon)
      .map((u) => ({ username: u.username, vipUntil: u.vipUntil })),
    paidRooms: Object.values(state.rooms).filter((r) => r.premiumUntil > now || r.promotedUntil > now)
      .map((r) => ({ id: r.id, name: r.name, ownerUsername: r.ownerUsername,
        premiumUntil: r.premiumUntil, promotedUntil: r.promotedUntil })),
    expiringRooms: Object.values(state.rooms)
      .filter((r) => (r.premiumUntil > now && r.premiumUntil <= soon) ||
        (r.promotedUntil > now && r.promotedUntil <= soon))
      .map((r) => ({ id: r.id, name: r.name, premiumUntil: r.premiumUntil, promotedUntil: r.promotedUntil })),
    transactions: state.commerce.transactions.slice(-100).reverse(),
    audit: state.commerce.audit.slice(-100).reverse(),
    payoutRequests: Object.values(state.commerce.payoutRequests || {})
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
  };
}
async function createStripeCheckout(req, order) {
  const base = PUBLIC_BASE_URL || `${isSecureRequest(req) ? 'https' : 'http'}://${req.headers.host}`;
  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('success_url', `${base}/?payment=success&order=${encodeURIComponent(order.id)}`);
  form.set('cancel_url', `${base}/?payment=cancelled&order=${encodeURIComponent(order.id)}`);
  form.set('client_reference_id', order.id);
  form.set('metadata[orderId]', order.id);
  form.set('metadata[username]', order.username);
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', order.currency.toLowerCase());
  form.set('line_items[0][price_data][unit_amount]', String(order.amountCents));
  form.set('line_items[0][price_data][product_data][name]', order.planSnapshot.label);
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(), signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) throw new Error('تعذّر إنشاء جلسة الدفع عند المزود.');
  order.providerSessionId = data.id;
  return data.url;
}
function readRawBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new Error('too-large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}


/* ---------------- مجتمعي: برنامج مجتمعات منفصل على نفس السيرفر ----------------
 * هوية أصلية «مجتمعي» مالكها صاحب المنصة نفسه (Yons). الحسابات هي
 * حسابات الشات نفسها (نفس الاسم وكلمة السر والجلسة). البيانات داخل
 * state.community فتُحفظ مع بقية الحالة في Neon/الملف المحلي.
 * كل شيء مجاني: إنشاء مجتمع وانضمام ونشر ودردشة بلا عملات. */
function communitySeeds() { return [
  { id: 'games', icon: '🎮', name: 'الألعاب', desc: 'أخبار الألعاب وتحديات وسهرات لعب', color: '#7c3aed' },
  { id: 'anime', icon: '🎬', name: 'الأنمي', desc: 'أنمي ومانغا ونقاشات الحلقات', color: '#db2777' },
  { id: 'music', icon: '🎵', name: 'الموسيقى', desc: 'أغاني وطرب ومشاركة ذوقك', color: '#0891b2' },
  { id: 'sport', icon: '⚽', name: 'الرياضة', desc: 'كرة قدم ورياضة وتوقعات المباريات', color: '#16a34a' },
  { id: 'arab', icon: '🌙', name: 'سوالف عربية', desc: 'سوالف وضحك وأجواء عربية', color: '#d97706' },
  { id: 'tech', icon: '📱', name: 'تقنية', desc: 'هواتف وتطبيقات وأخبار التقنية', color: '#2563eb' },
  // 🌍 مجتمعات بداية بلغات ثانية حتى ينتشر البرنامج لكل مكان مو بس عرب
  { id: 'global-en', icon: '🌍', name: 'Global Friends', desc: 'Chat, voice and meet people from everywhere — free, join as guest', color: '#0891b2' },
  { id: 'deutschland', icon: '🇩🇪', name: 'Deutschland', desc: 'Treffe Leute, chatte und sprich Deutsch — kostenlos, als Gast dabei', color: '#d97706' },
  { id: 'turkce', icon: '🇹🇷', name: 'Türkçe Sohbet', desc: 'Sohbet, sesli oda ve kamera — ücretsiz, misafir olarak katıl', color: '#db2777' },
  { id: 'espanol', icon: '🌎', name: 'Español', desc: 'Comunidades, chat de voz y cámara — gratis, entra como invitado', color: '#16a34a' },
]; }
function defaultCommunity() {
  return {
    communities: communitySeeds().map((c) => ({
      ...c, owner: OWNER_USERNAME, ownerKey: lowerEarly(OWNER_USERNAME), members: [lowerEarly(OWNER_USERNAME)],
      leaders: [], mods: [], wiki: '', createdAt: Date.now(), seed: true,
    })),
    posts: [],   // {id, commId, author, title, body, image, likes:[lower], comments:[], pinned, at}
    chats: {},   // commId -> [{id, author, text, at}]
    follows: {}, // targetLower -> [followerLower]
    polls: [],   // {id, commId, author, question, options:[{text, votes:[lower]}], at}
    guests: {},  // 'guest:<id>' -> اسم العرض (فتح مجتمعات بلا حساب)
    xp: {},      // key -> {name, points, streak, lastDay, checkins}
    reports: [], // بلاغات للمالك
    watch: {},   // roomId (مجتمع أو قروب داخله) -> {videoId, hostKey, hostName, playing, position, updatedAt}
    groups: [],  // قروبات داخل المجتمعات {id, commId, name, icon, owner, ownerKey, createdAt}
    stories: [], // قصص اليوم ٢٤ ساعة {id, author, authorKey, text, icon, image, likes:[], at}
    notifs: {},  // key -> [{id, icon, text, at, read}]
    challenges: {}, // key -> {day, count, done} تحدي اليوم
  };
}
function normalizeCommunity(input) {
  const base = defaultCommunity();
  if (!input || typeof input !== 'object') return base;
  const communities = Array.isArray(input.communities)
    ? input.communities.filter((c) => c && c.id && c.name).slice(0, 200) : [];
  for (const c of communities) {
    c.icon = cleanText(c.icon, 8) || '🌟';
    c.name = cleanText(c.name, 40);
    c.desc = cleanText(c.desc, 200);
    c.color = /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#7c3aed';
    c.owner = cleanText(c.owner, 24) || OWNER_USERNAME;
    c.members = Array.isArray(c.members) ? [...new Set(c.members.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 5000) : [];
    c.ownerKey = lowerEarly(c.ownerKey || c.owner);
    // الملكية بالمعرّف مو بالاسم: القائد المالك عضو بمعرّفه الحقيقي،
    // ولا نضيف اسم العرض كعضو وهمي (كان يخلق «لولو» ثانية بلا هوية).
    if (c.ownerKey.startsWith('guest:')) {
      const phantom = lowerEarly(c.owner);
      if (phantom && phantom !== c.ownerKey && !userRecord(phantom) &&
          phantom !== lowerEarly(OWNER_USERNAME)) {
        c.members = c.members.filter((m) => m !== phantom);
      }
    }
    if (!c.members.includes(c.ownerKey)) c.members.unshift(c.ownerKey);
    c.leaders = Array.isArray(c.leaders) ? [...new Set(c.leaders.map((m) => lowerEarly(m)).filter((m) => m && m !== c.ownerKey && m !== lowerEarly(OWNER_USERNAME)))].slice(0, 20) : [];
    // المشرفون القدامى يصيرون منسقين بنفس ترتيبهم: منسق ١، منسق ٢…
    c.mods = Array.isArray(c.mods) ? [...new Set(c.mods.map((m) => lowerEarly(m)).filter((m) => m && m !== c.ownerKey && m !== lowerEarly(OWNER_USERNAME) && !c.leaders.includes(m)))].slice(0, 50) : [];
    c.wiki = cleanText(c.wiki, 4000);
    c.cover = cleanCover(c.cover);
    c.welcome = cleanText(c.welcome, 300);
    c.bans = Array.isArray(c.bans) ? [...new Set(c.bans.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 1000) : [];
    c.createdAt = Number(c.createdAt) || Date.now();
  }
  const ids = new Set(communities.map((c) => c.id));
  for (const seed of base.communities) if (!ids.has(seed.id)) communities.push(seed);
  for (const seed of base.communities) ids.add(seed.id);
  const groups = Array.isArray(input.groups)
    ? input.groups.filter((g) => g && g.id && ids.has(g.commId) && g.name).slice(-1000) : [];
  for (const g of groups) {
    g.icon = cleanText(g.icon, 8) || '💬';
    g.name = cleanText(g.name, 40);
    g.owner = cleanText(g.owner, 24) || OWNER_USERNAME;
    g.ownerKey = lowerEarly(g.ownerKey || g.owner);
    // مضيفون إضافيون يعيّنهم صاحب القروب: صلاحيات المضيف بقروبهم بس
    g.hosts = Array.isArray(g.hosts) ? [...new Set(g.hosts.map((m) => lowerEarly(m))
      .filter((m) => m && m !== g.ownerKey && m !== lowerEarly(OWNER_USERNAME)))].slice(0, 20) : [];
    g.bans = Array.isArray(g.bans) ? [...new Set(g.bans.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 1000) : [];
    g.cover = cleanCover(g.cover);
    g.createdAt = Number(g.createdAt) || Date.now();
  }
  const roomIds = new Set([...ids, ...groups.map((g) => g.id)]);
  const posts = Array.isArray(input.posts)
    ? input.posts.filter((p) => p && p.id && ids.has(p.commId)).slice(-300) : [];
  for (const p of posts) {
    p.likes = Array.isArray(p.likes) ? [...new Set(p.likes.map((m) => lowerEarly(m)).filter(Boolean))] : [];
    p.comments = Array.isArray(p.comments) ? p.comments.slice(-200) : [];
    p.pinned = Boolean(p.pinned);
  }
  const chats = {};
  if (input.chats && typeof input.chats === 'object') {
    for (const [id, list] of Object.entries(input.chats)) {
      if (roomIds.has(id) && Array.isArray(list)) chats[id] = list.slice(-200);
    }
  }
  const follows = {};
  if (input.follows && typeof input.follows === 'object') {
    for (const [k, v] of Object.entries(input.follows)) {
      if (Array.isArray(v)) follows[lowerEarly(k)] = [...new Set(v.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 5000);
    }
  }
  const polls = Array.isArray(input.polls)
    ? input.polls.filter((p) => p && p.id && ids.has(p.commId) && Array.isArray(p.options)).slice(-200) : [];
  for (const p of polls) {
    p.question = cleanText(p.question, 200);
    p.options = p.options.slice(0, 6).map((o) => ({
      text: cleanText(o && o.text, 80),
      votes: Array.isArray(o && o.votes) ? [...new Set(o.votes.map((m) => lowerEarly(m)).filter(Boolean))] : [],
    })).filter((o) => o.text);
  }
  const guests = {};
  if (input.guests && typeof input.guests === 'object') {
    for (const [k, v] of Object.entries(input.guests).slice(-5000)) {
      if (/^guest:[a-z0-9-]{8,64}$/.test(k)) guests[k] = cleanText(v, 24) || 'زائر';
    }
  }
  const nearby = {};
  if (input.nearby && typeof input.nearby === 'object') {
    for (const [k, v] of Object.entries(input.nearby).slice(-5000)) {
      if (v && Number.isFinite(v.lat) && Number.isFinite(v.lng)) {
        nearby[lowerEarly(k)] = { lat: Math.round(v.lat * 20) / 20,
          lng: Math.round(v.lng * 20) / 20, at: Number(v.at) || 0,
          username: cleanText(v.username, 24), isGuest: Boolean(v.isGuest) };
      }
    }
  }
  const xp = {};
  if (input.xp && typeof input.xp === 'object') {
    for (const [k, v] of Object.entries(input.xp).slice(-10000)) {
      if (v && typeof v === 'object') xp[lowerEarly(k)] = {
        name: cleanText(v.name, 24), points: Math.max(0, Math.floor(Number(v.points) || 0)),
        streak: Math.max(0, Math.floor(Number(v.streak) || 0)),
        lastDay: cleanText(v.lastDay, 10), checkins: Math.max(0, Math.floor(Number(v.checkins) || 0)) };
    }
  }
  const reports = Array.isArray(input.reports)
    ? input.reports.filter((r) => r && r.id).slice(-200) : [];
  const watch = {};
  if (input.watch && typeof input.watch === 'object') {
    for (const [id, w] of Object.entries(input.watch)) {
      if (roomIds.has(id) && w && /^[A-Za-z0-9_-]{11}$/.test(String(w.videoId || ''))) {
        watch[id] = { videoId: w.videoId, hostKey: lowerEarly(w.hostKey),
          hostName: cleanText(w.hostName, 24) || 'زائر', playing: Boolean(w.playing),
          position: Math.max(0, Math.min(86400, Number(w.position) || 0)),
          updatedAt: Number(w.updatedAt) || Date.now() };
      }
    }
  }
  const dms = {};
  if (input.dms && typeof input.dms === 'object') {
    for (const [id, t] of Object.entries(input.dms).slice(-2000)) {
      if (t && t.a && t.b && Array.isArray(t.messages)) dms[id] = {
        id, a: lowerEarly(t.a), b: lowerEarly(t.b),
        messages: t.messages.slice(-200).map((m) => ({ id: String(m.id || ''), fromKey: lowerEarly(m.fromKey),
          author: cleanText(m.author, 24), text: cleanText(m.text, 500), at: Number(m.at) || 0 })),
        read: (t.read && typeof t.read === 'object') ? t.read : {},
        updatedAt: Number(t.updatedAt) || 0 };
    }
  }
  const stories = Array.isArray(input.stories)
    ? input.stories.filter((x) => x && x.id && Date.now() - (Number(x.at)||0) < 864e5).slice(-200) : [];
  for (const x of stories) {
    x.author = cleanText(x.author, 24) || 'زائر';
    x.authorKey = lowerEarly(x.authorKey || x.author);
    x.text = cleanText(x.text, 120);
    x.icon = cleanText(x.icon, 8) || '🌟';
    x.image = (typeof x.image === 'string' && x.image.length <= 300000 &&
      /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(x.image)) ? x.image : '';
    x.likes = Array.isArray(x.likes) ? [...new Set(x.likes.map((m) => lowerEarly(m)).filter(Boolean))] : [];
    x.at = Number(x.at) || Date.now();
  }
  const notifs = {};
  if (input.notifs && typeof input.notifs === 'object') {
    for (const [k, v] of Object.entries(input.notifs).slice(-5000)) {
      if (Array.isArray(v)) notifs[lowerEarly(k)] = v.filter((n) => n && n.id).slice(-50)
        .map((n) => ({ id: String(n.id), icon: cleanText(n.icon, 8) || '🔔',
          text: cleanText(n.text, 200), at: Number(n.at) || 0, read: Boolean(n.read) }));
    }
  }
  const challenges = {};
  if (input.challenges && typeof input.challenges === 'object') {
    for (const [k, v] of Object.entries(input.challenges).slice(-10000)) {
      if (v && typeof v === 'object') challenges[lowerEarly(k)] = {
        day: cleanText(v.day, 10), count: Math.max(0, Math.floor(Number(v.count) || 0)),
        done: Boolean(v.done) };
    }
  }
  const dmBlocks = {};
  if (input.dmBlocks && typeof input.dmBlocks === 'object') {
    for (const [k, v] of Object.entries(input.dmBlocks).slice(-5000)) {
      if (Array.isArray(v)) dmBlocks[lowerEarly(k)] = [...new Set(v.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 500);
    }
  }
  return { communities, posts, chats, follows, guests, nearby, xp, reports, watch, groups, dms, dmBlocks,
    stories, notifs, challenges,
    polls: polls.filter((p) => p.question && p.options.length >= 2) };
}
function ensureCommunity() {
  if (!state.community || !Array.isArray(state.community.communities)) {
    state.community = normalizeCommunity(state.community);
  }
  const comm = state.community;
  if (!Array.isArray(comm.polls)) comm.polls = [];
  if (!comm.chats || typeof comm.chats !== 'object') comm.chats = {};
  if (!comm.follows || typeof comm.follows !== 'object') comm.follows = {};
  if (!comm.guests || typeof comm.guests !== 'object') comm.guests = {};
  if (!comm.nearby || typeof comm.nearby !== 'object') comm.nearby = {};
  if (!comm.xp || typeof comm.xp !== 'object') comm.xp = {};
  if (!Array.isArray(comm.reports)) comm.reports = [];
  if (!comm.watch || typeof comm.watch !== 'object') comm.watch = {};
  if (!Array.isArray(comm.groups)) comm.groups = [];
  if (!comm.dms || typeof comm.dms !== 'object') comm.dms = {};
  if (!comm.dmBlocks || typeof comm.dmBlocks !== 'object') comm.dmBlocks = {};
  if (!Array.isArray(comm.stories)) comm.stories = [];
  if (!comm.notifs || typeof comm.notifs !== 'object') comm.notifs = {};
  if (!comm.challenges || typeof comm.challenges !== 'object') comm.challenges = {};
  for (const c of comm.communities) {
    if (!Array.isArray(c.leaders)) c.leaders = [];
    if (!Array.isArray(c.mods)) c.mods = [];
    // الرتب ما تنمسح إذا ترك العضو المجتمع مؤقتًا: تضل محفوظة وترجع بس يرجع.
    // الطرد/الحظر وحدهما يشيلان الرتبة. والقائد المالك يضل عضوًا بمعرّفه.
    if (!c.ownerKey) c.ownerKey = lower(c.owner);
    if (String(c.ownerKey).startsWith('guest:')) {
      const phantom = lower(c.owner);
      if (phantom && phantom !== c.ownerKey && !userRecord(phantom) &&
          phantom !== lower(OWNER_USERNAME)) {
        c.members = c.members.filter((m) => m !== phantom);
      }
    }
    if (!c.members.includes(c.ownerKey)) c.members.unshift(c.ownerKey);
    c.leaders = [...new Set(c.leaders.filter((m) => m !== (c.ownerKey || lower(c.owner)) && m !== lower(OWNER_USERNAME)))].slice(0, 20);
    c.mods = [...new Set(c.mods.filter((m) => m !== (c.ownerKey || lower(c.owner)) && m !== lower(OWNER_USERNAME) && !c.leaders.includes(m)))].slice(0, 50);
    if (typeof c.wiki !== 'string') c.wiki = '';
    if (typeof c.welcome !== 'string') c.welcome = '';
    if (!Array.isArray(c.bans)) c.bans = [];
    if (c.cover && !validCover(c.cover)) c.cover = '';
  }
  for (const g of comm.groups) {
    if (g.cover && !validCover(g.cover)) g.cover = '';
    const parent = comm.communities.find((x) => x.id === g.commId);
    g.hosts = Array.isArray(g.hosts) ? [...new Set(g.hosts
      .filter((m) => m && m !== g.ownerKey && m !== lower(OWNER_USERNAME)))].slice(0, 20) : [];
    if (!Array.isArray(g.bans)) g.bans = [];
  }
  return comm;
}
const commRate = new Map();
function commRateLimited(username, kind, max, windowMs) {
  const key = lower(username) + ':' + kind;
  const now = Date.now();
  const list = (commRate.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) { commRate.set(key, list); return true; }
  list.push(now); commRate.set(key, list);
  return false;
}
/* 🤖 مساعد مجتمعي: غرفة تشرح للجدد عن البرنامج وتساعدهم.
 * بصراحة: مو ربط حي مع زين داخل السيرفر، هو مساعد البرنامج يرد بقواعد ذكية جاهزة
 * عن فتح مجتمع/قروب والمايك والهدايا والصداقة والتثبيت وغيرها. */
function commAiNormalize(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
}
const COMM_AI_SUGGESTIONS = [
  'شلون أفتح مجتمع؟', 'شلون أفتح قروب؟', 'شلون أطلب مايك؟',
  'شلون أبعت هدية؟', 'شلون أصير صديق حدا؟', 'شلون أثبّت البرنامج؟',
];
function commAiReply(rawText, me) {
  const t = commAiNormalize(rawText);
  const has = (...words) => words.some((w) => t.includes(commAiNormalize(w)));
  const name = me && me.username && me.username !== 'زائر' ? ' ' + me.username : '';
  const R = (topic, reply) => ({ topic, reply });
  if (has('زين', 'مربوط', 'انت مين', 'من انت', 'مين انت', 'شو انت', 'ذكاء اصطناعي', 'روبوت')) {
    return R('about', 'أنا مساعد مجتمعي الذكي 🤖 موجود داخل البرنامج حتى أشرح للجدد وأساعدهم. بصراحة: أنا مو ربط حي مع زين، أجاوبك بقواعد جاهزة عن البرنامج. اسألني عن فتح مجتمع أو قروب، المايك، الهدايا، الصداقة، أو التثبيت 🌟');
  }
  if (has('مرحبا', 'هلا', 'اهلا', 'سلام', 'صباح', 'مسا', 'هاي', 'hello', 'hi')) {
    return R('greeting', 'أهلًا وسهلًا بيك' + name + ' في مجتمعي 🌟 أنا مساعد البرنامج، أشرحلك كل شي خطوة خطوة. تقدر تدخل باسمك بس كزائر مجانًا، تفتح مجتمعك وقروبك، وتسولف صوت وكاميرا. شو بدك تعرف أول شي؟');
  }
  if (has('قروب', 'مجموعه', 'مجموعة')) {
    return R('group', 'فتح قروب مجاني 👥: ادخل أي مجتمع، كبس تبويب «👥 قروبات»، بعدين «➕ افتح قروب»، حط اسم القروب وأيقونة وصورة واجهة إذا بدك، وكبس إنشاء. أي عضو يقدر يفتح قروب، حتى الزائر باسمه، وإنت تصير «🎤 مضيف» قروبك: تعطي مايك وتكتم وتطرد وتحظر من قروبك. وكل قروب فيه دردشة وصوت وكاميرا ومشاهدة يوتيوب مع بعض 🎬');
  }
  if (has('مجتمع', 'منتدى', 'افتح', 'انشاء', 'إنشاء', 'اسوي', 'أعمل', 'اعمل')) {
    return R('community', 'فتح مجتمع مجاني 🌟: روح لتبويب «🧭 اكتشف»، انزل لآخر الصفحة عند «➕ سوّي مجتمعك مجانًا»، حط اسم المجتمع ووصفه وأيقونة وصورة واجهة إذا بدك، وكبس «إنشاء المجتمع». حتى الزائر باسمه يقدر يفتح مجتمع، وإنت تصير «👑 قائد مالك» مجتمعك، وتقدر تعيّن قادة ومنسقين يساعدوك. وبقلب مجتمعك أي عضو يقدر يفتح قروب 👥');
  }
  if (has('مايك', 'ميكروفون', 'صوت', 'كاميرا', 'كامره', 'مكالمه', 'مكالمة', 'اتكلم', 'احكي', 'اسولف')) {
    return R('mic', 'المايك بإذن صاحب القروب 🎙️: ادخل القروب وكبس زر 🎙️ جنب خانة الكتابة، بتدخل طالب مايك ✋ ومكتوم، وبس يقبلك المضيف أو المشرف بيطلع صوتك. زر 📷 يدخّلك صوت وكاميرا مع بعض بإذن واحد من تلفونك. المضيف والقادة والمنسقون مايكهم مباشر، وهم يقدرون يعطون مايك ويكتمون ويطردون. إذا ما اشتغل الصوت: تأكد إنك عطيت إذن المايك للمتصفح، وجرّب تطلع وترجع تدخل.');
  }
  if (has('اطار', 'إطار', 'اطارات', 'إطارات')) {
    return R('frames', 'إطارات البروفايل 🖼️ حلقة ملونة حول صورتك تبين بكل مكان. تلاقيها بـ«👤 ملفي» تحت «إطارات البروفايل»: تشتري الإطار مرة وحدة بالعملات ويضل إلك على طول، وتبديله أو شيله مجاني. العملات تنشرى من ملفك عبر PayPal والمالك يفعّل الطلب، وتحتاج حساب مسجل مو زائر.');
  }
  if (has('هديه', 'هدية', 'هدايا', 'عملات', 'عمله', 'عملة', 'اشتري', 'شراء', 'ادفع', 'باي بال', 'paypal', 'فلوس', 'سعر', 'مجاني')) {
    return R('gifts', 'كل شي بمجتمعي مجاني إلا الهدايا والإطارات 🎁: الهدايا تنشرى بعملات (وردة 🌹 ١٠، قهوة ☕ ٢٠، نجمة ⭐ ٥٠، تاج 👑 ١٠٠، صاروخ 🚀 ٢٠٠). لتشتري عملات: روح «👤 ملفي» واختار باقة عملات، ادفع PayPal وحط رقم الطلب بملاحظة الدفع، والمالك يفعّل طلبك فتوصل عملاتك. بعدين بالقروب كبس 🎁 جنب الكتابة، اختر الشخص والهدية وابعتها. ملاحظة: شراء العملات يحتاج حساب مسجل، مو زائر.');
  }
  if (has('صديق', 'صداقه', 'صداقة', 'اصدقاء', 'أصدقاء', 'خاص', 'مراسله', 'مراسلة', 'راسل')) {
    return R('friends', 'الصداقة والمراسلة الخاصة 🤝: ادخل ملف الشخص (كبس اسمه أو دوّر عليه ببحث الأشخاص باكتشف) وكبس «🤝 اطلب صداقة». بس يقبل طلبك وتصيرون أصدقاء، بيطلع زر «💬 راسله خاص» وتقدرون تتراسلون خاص، والمحادثة تبين بقسم «💬 دردشات». المراسلة الخاصة بس بين الأصدقاء، حتى ما حدا يزعجك. وتقدر تحظر أي شخص من داخل المحادثة 🚫');
  }
  if (has('تثبيت', 'اثبت', 'أثبت', 'ايفون', 'آيفون', 'اندرويد', 'أندرويد', 'تطبيق', 'شاشه رئيسيه', 'شاشة رئيسية')) {
    return R('install', 'تثبيت مجتمعي مع تطبيقاتك 📲: كبس زر «📲 تثبيت البرنامج مع التطبيقات» فوق الصفحة. آيفون: افتح الرابط بـSafari، كبس زر المشاركة ⬆️ تحت، اختار «إضافة إلى الشاشة الرئيسية»، بعدين «إضافة» — بيصير أيقونة مع تطبيقاتك. أندرويد: زر التثبيت بيشتغل بكبسة وحدة، وإذا ما طلع: قائمة ⋮ ← «تثبيت التطبيق».');
  }
  if (has('زائر', 'دخول', 'ادخل', 'حساب', 'تسجيل', 'كلمه سر', 'كلمة سر', 'باسورد', 'اسم')) {
    return R('guest', 'الدخول سهل ومجاني 🚪: حط اسمك فوق وكبس «🚪 ادخل»، بلا كلمة سر وبلا حساب، وتقدر تفتح مجتمعات وقروبات وتنشر وتسولف. إذا بدك تشتري عملات وهدايا وإطارات أو تحفظ حسابك على طول، سوّي حساب مجاني من «عندي حساب» ← «حساب جديد مجانًا» باسم وكلمة سر من عندك.');
  }
  if (has('منشور', 'انشر', 'نشر', 'قصه', 'قصة', 'قصص', 'ستوري', 'صوره', 'صورة')) {
    return R('post', 'النشر 📝: كبس تبويب «➕ انشر» تحت، اختر المجتمع، اكتب منشورك وحط صورة إذا بدك، وانشره — بيبين لأعضاء المجتمع وباكتشف. والقصص ⏳ من شريط «قصص اليوم» باكتشف: حط قصة نص أو صورة بتضل ٢٤ ساعة وبتروح لحالها، وتاخذ نقاط عليها. وصورة بروفايلك من «👤 ملفي» 📷');
  }
  if (has('يوتيوب', 'مشاهده', 'مشاهدة', 'فيديو')) {
    return R('watch', 'مشاهدة يوتيوب مع بعض 🎬: بقلب القروب، القادة والمنسقون ومضيف القروب يقدرون يبدون المشاهدة: يكبسون 🎬 جنب خانة الكتابة ويحطون رابط يوتيوب، والفيديو يشتغل عند الكل بنفس الوقت وهم يتحكمون بالتشغيل والإيقاف. باقي الأعضاء يتفرجون ويسولفون بالدردشة تحت الفيديو. إذا فيديو ما اشتغل، صاحبه مانع تشغيله برا يوتيوب، جرّب رابط ثاني.');
  }
  if (has('مشرف', 'قائد', 'منسق', 'مضيف', 'صلاحيات', 'طرد', 'حظر', 'كتم', 'اشراف', 'إشراف')) {
    return R('ranks', 'رتب الإشراف بكل مجتمع 🏅: 👑 قائد مالك (صاحب المجتمع) فوق الكل بمجتمعه، بعده ⭐ قائد ٢ وقائد ٣…، بعده 🛡️ منسق ١ ومنسق ٢…، وصاحب القروب 🎤 مضيف بقروبه بس. القائد يقدر يعيّن قادة ثانين ومنسقين، والقادة يعطون منسقين، والمنسق يعيّن منسقين بعده. التعيين من تبويب «👥 الأعضاء» بالمجتمع، وصاحب القروب يقدر يعيّن مضيف ثاني بقروبه من نفس التبويب وهو داخل القروب ويشيله متى ما بده. القادة والمنسقون والمضيف عندهم صلاحيات: إعطاء مايك وكتم وطرد وحظر.');
  }
  if (has('نقاط', 'مستوى', 'لفل', 'تحدي', 'حضور', 'لوحه', 'لوحة')) {
    return R('points', 'النقاط والمستويات ⭐: كل ما تستخدم البرنامج تاخذ نقاط ويعلا مستواك: نشر منشور وقصة وتعليق ودردشة وتصويت وصداقة. سجّل حضورك كل يوم من زر «🎁 تسجيل حضور اليوم» باكتشف وخذ نقاط وسلسلة أيام 🔥، وخلّص «🏆 تحدي اليوم» لآخره وخذ ١٥ نقطة زيادة. الأكثر نشاطًا يبينون بلوحة 🏆 باكتشف.');
  }
  if (has('قريب', 'بالقرب', 'موقع', 'اصدقاء بالقرب')) {
    return R('nearby', 'أصدقاء بالقرب 📍 اختياري وبإذنك بس: من قسم «📍 أصدقاء بالقرب» باكتشف فعّل الميزة وعطي إذن الموقع، وبيبين لك ناس قريبين بمسافة تقريبية بس (مثل ٥–١٥ كم). موقعك الدقيق ما بيبين لحدا أبدًا، وتقدر توقف الميزة وتحذف موقعك أي وقت من نفس القسم.');
  }
  if (has('دعوه', 'دعوة', 'رابط', 'شارك', 'ادعو', 'ادعُ', 'اصحابي', 'أصحابي')) {
    return R('invite', 'دعوة أصحابك 📤: من واجهة أي مجتمع أو قروب كبس 📤 للمشاركة أو 🔗 لنسخ الرابط المباشر، وابعته لأصحابك واتساب أو تيك توك. بس يفتحون الرابط بيدخلون على نفس المجتمع أو القروب فورًا، ويقدرون يدخلون باسمهم بس بلا حساب 🌟');
  }
  if (has('مشكله', 'مشكلة', 'مايشتغل', 'ما يشتغل', 'خطا', 'خطأ', 'عطل', 'علق', 'بطيء', 'مايفتح', 'ما يفتح')) {
    return R('problem', 'إذا شي ما اشتغل 🔧 جرّب بالترتيب: ١) حدّث الصفحة وافتح أحدث رابط. ٢) الصوت/الكاميرا: تأكد إنك عطيت إذن المايك والكاميرا للمتصفح، واطلع من الصوت وارجع ادخل. ٣) المايك ما يطلع؟ لأنه بإذن المضيف، اطلب مايك وانتظر يقبلك ✋. ٤) الفيديو ما اشتغل؟ صاحبه مانع تشغيله برا يوتيوب، جرّب رابط ثاني. وإذا ضلت المشكلة، قول لصاحب المجتمع أو المالك شو صار بالضبط.');
  }
  if (has('شكرا', 'شكرًا', 'يسلمو', 'تمام', 'فهمت', 'زين', 'حلو')) {
    return R('thanks', 'العفو' + name + ' 🌟 أنا موجود هنا أي وقت تحتاج شرح. جرّب تفتح مجتمعك أو ادخل قروب وسولف مع العالم، وإذا وقفت عند شي اسألني.');
  }
  if (has('شو هاذا', 'شو هذا', 'شنو', 'ايش', 'شو البرنامج', 'عن البرنامج', 'اشرح', 'علمني', 'جديد')) {
    return R('intro', 'مجتمعي 🌟 برنامج مجتمعات عربية: كل مجتمع بقلبه قروبات، وكل قروب فيه دردشة كتابية وصوت وكاميرا ومشاهدة يوتيوب مع بعض. فيه منشورات وقصص اليوم وتحدي يومي ونقاط ومستويات وصداقة ومراسلة خاصة بين الأصدقاء وأصدقاء بالقرب. كل شي مجاني إلا الهدايا والإطارات، وتدخل باسمك بس بلا حساب. ابدأ من «🧭 اكتشف»: ادخل مجتمع يعجبك أو افتح مجتمعك بنفسك.');
  }
  return R('fallback', 'أنا مساعد مجتمعي 🤖 أقدر أشرحلك عن البرنامج: فتح مجتمع أو قروب، طلب المايك، الهدايا والعملات، الصداقة والمراسلة الخاصة، التثبيت مع التطبيقات، الرتب والصلاحيات، النقاط والتحدي. جرّب تسألني مثل: «شلون أفتح قروب؟» أو كبس سؤال جاهز تحت 👇');
}
function commIsLeader(c, actorKey) {
  // القائد المالك: صاحب المجتمع نفسه
  return Boolean(actorKey) && (c.ownerKey || lower(c.owner)) === actorKey;
}
/* رتب مجتمعي مثل ما طلب يونس:
 * 👑 قائد مالك (صاحب المجتمع) > ⭐ قائد ٢، قائد ٣… > 🛡️ منسق ١، منسق ٢… > 🎤 مضيف (صاحب القروب) > عضو.
 * القائد يعيّن قادة ثانين ومنسقين، والمنسق يعيّن منسقين بعده، والمضيف صلاحياته بقروبه بس.
 * مالك المنصة فوق الكل. الرقم الأصغر أقدم وأعلى داخل نفس الرتبة. */
function commRankInfo(c, group, key) {
  if (!c || !key) return { tier: 'member', score: 0, number: 0, label: '' };
  if (key === lower(OWNER_USERNAME)) {
    return commIsLeader(c, key)
      ? { tier: 'leaderOwner', score: 600, number: 1, label: '👑 قائد مالك' }
      : { tier: 'platformOwner', score: 600, number: 0, label: '👑 مالك المنصة' };
  }
  if (commIsLeader(c, key)) return { tier: 'leaderOwner', score: 500, number: 1, label: '👑 قائد مالك' };
  // رتبة محفوظة بعد ترك المجتمع: ما تعطي صلاحية إلا بس يرجع عضوًا، وبعدها ترجع فورًا.
  const isMember = (c.members || []).includes(key);
  const li = isMember ? (c.leaders || []).indexOf(key) : -1;
  if (li >= 0) return { tier: 'leader', score: 400 - li, number: li + 2, label: '⭐ قائد ' + (li + 2) };
  const ci = isMember ? (c.mods || []).indexOf(key) : -1;
  if (ci >= 0) return { tier: 'coordinator', score: 300 - ci, number: ci + 1, label: '🛡️ منسق ' + (ci + 1) };
  // صاحب القروب مضيفه الأول، والمضيفون اللي يعيّنهم تحته بشوي وبنفس صلاحيات المضيف بقروبهم
  if (group && group.ownerKey === key) return { tier: 'host', score: 210, number: 0, label: '🎤 مضيف' };
  if (group && isMember && Array.isArray(group.hosts) && group.hosts.includes(key)) {
    return { tier: 'host', score: 200, number: 0, label: '🎤 مضيف' };
  }
  return { tier: 'member', score: 100, number: 0, label: '' };
}
function commIsAnyLeader(c, key) {
  return commIsLeader(c, key) ||
    ((c.members || []).includes(key) && (c.leaders || []).includes(key));
}
function commIsCoordinator(c, key) {
  return (c.members || []).includes(key) && (c.mods || []).includes(key);
}
function commStripRanks(c, key) {
  c.leaders = (c.leaders || []).filter((m) => m !== key);
  c.mods = (c.mods || []).filter((m) => m !== key);
}
function commIsGroupOwner(group, key) { return Boolean(group && key && group.ownerKey === key); }
function commIsGroupHost(group, key) {
  return commIsGroupOwner(group, key) ||
    Boolean(group && key && Array.isArray(group.hosts) && group.hosts.includes(key));
}
function commStripGroupHosts(c, key) {
  for (const g of ensureCommunity().groups || []) {
    if (g.commId === c.id && Array.isArray(g.hosts)) g.hosts = g.hosts.filter((m) => m !== key);
  }
}
function commLevel(points) { return Math.min(50, 1 + Math.floor(Math.sqrt(Math.max(0, points || 0) / 10))); }
function commAward(key, name, points) {
  if (!key || key === lower(OWNER_USERNAME)) return null;
  const comm = ensureCommunity();
  const rec = comm.xp[key] || { name: name || '', points: 0, streak: 0, lastDay: '', checkins: 0 };
  rec.name = name || rec.name; rec.points += points; comm.xp[key] = rec;
  return rec;
}
function commXpPublic(key, name) {
  const rec = ensureCommunity().xp[key];
  const points = key === lower(OWNER_USERNAME) ? 9999 : (rec ? rec.points : 0);
  return { points, level: key === lower(OWNER_USERNAME) ? 50 : commLevel(points),
    streak: rec ? rec.streak : 0, checkedInToday: Boolean(rec && rec.lastDay === new Date().toISOString().slice(0, 10)) };
}
/* 🔔 إشعارات مجتمعي + 🏆 تحدي اليوم + ⏳ قصص اليوم */
function commNotify(key, icon, text) {
  if (!key) return;
  const comm = ensureCommunity();
  if (!Array.isArray(comm.notifs[key])) comm.notifs[key] = [];
  comm.notifs[key].push({ id: newId(), icon: icon || '🔔', text: cleanText(text, 200), at: Date.now(), read: false });
  comm.notifs[key] = comm.notifs[key].slice(-50);
}
const COMM_CHALLENGES = [
  { kind: 'post', goal: 1, icon: '📰', label: 'انشر منشور واحد بأي مجتمع' },
  { kind: 'comment', goal: 2, icon: '💬', label: 'علّق على منشورين' },
  { kind: 'chat', goal: 3, icon: '🗣️', label: 'اكتب ٣ رسائل بدردشة أي قروب' },
  { kind: 'story', goal: 1, icon: '⏳', label: 'حط قصة اليوم' },
  { kind: 'pollVote', goal: 1, icon: '📊', label: 'صوّت باستطلاع واحد' },
  { kind: 'follow', goal: 1, icon: '🤝', label: 'اطلب صداقة شخص جديد' },
  { kind: 'checkin', goal: 1, icon: '🎁', label: 'سجّل حضورك اليوم' },
];
function commToday() { return new Date().toISOString().slice(0, 10); }
function commChallengeToday() {
  const dayNum = Math.floor(Date.parse(commToday() + 'T00:00:00Z') / 864e5);
  return COMM_CHALLENGES[((dayNum % COMM_CHALLENGES.length) + COMM_CHALLENGES.length) % COMM_CHALLENGES.length];
}
function commChallengePublic(key) {
  const ch = commChallengeToday();
  const rec = key ? ensureCommunity().challenges[key] : null;
  const mine = rec && rec.day === commToday() ? rec : null;
  return { icon: ch.icon, label: ch.label, goal: ch.goal, reward: 15,
    progress: mine ? Math.min(ch.goal, mine.count) : 0, done: Boolean(mine && mine.done) };
}
function commChallengeBump(key, name, kind) {
  if (!key || key === lower(OWNER_USERNAME)) return;
  const ch = commChallengeToday();
  if (ch.kind !== kind) return;
  const comm = ensureCommunity();
  let rec = comm.challenges[key];
  if (!rec || rec.day !== commToday()) rec = { day: commToday(), count: 0, done: false };
  if (!rec.done) {
    rec.count += 1;
    if (rec.count >= ch.goal) {
      rec.done = true;
      commAward(key, name, 15);
      commNotify(key, '🏆', 'خلّصت تحدي اليوم وأخذت +15 نقطة 🎉');
    }
  }
  comm.challenges[key] = rec;
}
function commStoriesPublic(meLower) {
  const comm = ensureCommunity();
  comm.stories = comm.stories.filter((x) => Date.now() - x.at < 864e5);
  return [...comm.stories].sort((a, b) => b.at - a.at).slice(0, 60).map((x) => ({
    id: x.id, author: x.author, authorAvatar: avatarOf(x.authorKey), authorFrame: frameOf(x.authorKey),
    text: x.text, icon: x.icon, image: x.image || '', at: x.at,
    likes: x.likes.length, likedByMe: meLower ? x.likes.includes(meLower) : false,
    mine: meLower === x.authorKey,
  }));
}
const commMemberRefs = new Map(); // ref مؤقت -> memberKey (بلا تسريب معرّف الزائر السري)
function commMemberRef(key) {
  const ref = crypto.randomBytes(12).toString('hex');
  commMemberRefs.set(ref, { key, expires: Date.now() + 30 * 60 * 1000 });
  for (const [r, v] of commMemberRefs) if (v.expires < Date.now()) commMemberRefs.delete(r);
  return ref;
}
function commResolveMember(c, body) {
  const ref = commMemberRefs.get(String((body && body.memberRef) || ''));
  if (ref && ref.expires > Date.now() && c.members.includes(ref.key)) return ref.key;
  const target = lower(cleanText(body && body.username, 24));
  if (c.members.includes(target)) return target;
  // زائر باسمه: نلقاه من أعضاء المجتمع إذا الاسم وحيد بينهم
  const comm = ensureCommunity();
  const byName = c.members.filter((m) => String(m).startsWith('guest:') &&
    lower(comm.guests[m] || '') === target);
  return byName.length === 1 ? byName[0] : '';
}
function commBanned(c, key) { return key !== lower(OWNER_USERNAME) && (c.bans || []).includes(key); }
/* 💬 مراسلة خاصة: بس بين أصدقاء (متابعة متبادلة)، والحظر يمنع */
function commNameOf(key) {
  const comm = ensureCommunity();
  if (key === lower(OWNER_USERNAME)) return OWNER_USERNAME;
  if (String(key).startsWith('guest:')) return comm.guests[key] || 'زائر';
  const acc = userRecord(key);
  return acc ? acc.username : key;
}
function commAreFriends(a, b) {
  const comm = ensureCommunity();
  return Boolean(a && b && a !== b &&
    (comm.follows[a] || []).includes(b) && (comm.follows[b] || []).includes(a));
}
function commDmBlocked(a, b) {
  const comm = ensureCommunity();
  return (comm.dmBlocks[a] || []).includes(b) || (comm.dmBlocks[b] || []).includes(a);
}
function commDmThreadId(a, b) {
  return crypto.createHash('sha256').update([a, b].sort().join('|')).digest('hex').slice(0, 24);
}
function commDmGet(a, b, create) {
  const comm = ensureCommunity();
  const id = commDmThreadId(a, b);
  if (!comm.dms[id] && create) {
    comm.dms[id] = { id, a, b, messages: [], read: {}, updatedAt: Date.now() };
  }
  return comm.dms[id] || null;
}
function commDmUnreadFor(key) {
  const comm = ensureCommunity();
  let n = 0;
  for (const t of Object.values(comm.dms)) {
    if (t.a !== key && t.b !== key) continue;
    const since = (t.read && t.read[key]) || 0;
    n += t.messages.filter((m) => m.fromKey !== key && m.at > since).length;
  }
  return n;
}
function commDmPublic(t, meLower) {
  const comm = ensureCommunity();
  const otherKey = t.a === meLower ? t.b : t.a;
  const last = t.messages[t.messages.length - 1] || null;
  const since = (t.read && t.read[meLower]) || 0;
  return { id: t.id, updatedAt: t.updatedAt || (last ? last.at : 0),
    other: { username: commNameOf(otherKey), avatar: avatarOf(otherKey), frame: frameOf(otherKey),
      isOwner: otherKey === lower(OWNER_USERNAME), isGuest: String(otherKey).startsWith('guest:'),
      dmRef: commMemberRef(otherKey) },
    last: last ? { author: last.author, text: last.text, at: last.at, mine: last.fromKey === meLower } : null,
    unread: t.messages.filter((m) => m.fromKey !== meLower && m.at > since).length,
    isFriend: commAreFriends(meLower, otherKey),
    blockedByMe: (comm.dmBlocks[meLower] || []).includes(otherKey) };
}
function commResolvePerson(ref, username) {
  const comm = ensureCommunity();
  const r = commMemberRefs.get(String(ref || ''));
  if (r && r.expires > Date.now()) return r.key;
  const key = lower(cleanText(username, 24));
  if (!key) return '';
  if (key === lower(OWNER_USERNAME) || userRecord(key)) return key;
  const gk = Object.keys(comm.guests).find((k) => lower(comm.guests[k]) === key);
  return gk || '';
}
function commAutoJoin(c, me, meLower) {
  if (commBanned(c, meLower)) return false;
  if (!c.members.includes(meLower)) c.members.push(meLower);
  return true;
}
/* محادثة صوتية داخل كل مجتمع: حضور وإشارات WebRTC mesh بالذاكرة فقط */
const COMM_VOICE_LIMIT = 12;
const commVoiceRooms = new Map(); // commId -> Map(peerId -> peer)
const commVoiceTokens = new Map(); // token -> {commId, username, role, key, isGuest, expires}
function commVoicePeers(commId) {
  return [...(commVoiceRooms.get(commId) || new Map()).values()];
}
function commVoicePublic(peer) {
  const roomInfo = peer.commId ? commVoiceRoomOf(peer.commId) : null;
  const rank = roomInfo ? commRankInfo(roomInfo.c, roomInfo.group, peer.key) : { label: '', tier: 'member', score: 10 };
  return { id: peer.id, username: peer.username, avatar: avatarOf(peer.key), frame: frameOf(peer.key), role: peer.role,
    rankLabel: rank.label, rankTier: rank.tier, rankScore: rank.score,
    isGuest: Boolean(peer.isGuest), isOwner: peer.role === 'owner',
    muted: Boolean(peer.muted), camera: Boolean(peer.camera), joinedAt: peer.joinedAt,
    canMic: Boolean(peer.canMic), micRequested: Boolean(peer.micRequested),
    // الاعتماد يتحسب لحظيًا: المضيف المعيّن جديد يبين فورًا، والمشال تروح أزراره فورًا
    approver: Boolean(roomInfo && commCanWatch(roomInfo.c, roomInfo.group, peer.key)),
    modMuted: Boolean(peer.modMuted) };
}
function commVoiceBroadcast(commId) {
  const peers = commVoicePeers(commId).map(commVoicePublic);
  for (const peer of commVoicePeers(commId)) {
    peer.conn.send({ type: 'voicePresence', commId, peers });
  }
}

/* 🎬 مشاهدة معًا: يوتيوب فوق الدردشة، المضيف يتحكم والكل يتزامن بالاستطلاع */
const commWatchViewers = new Map(); // commId -> Map(key -> lastSeen)
function commWatchPosition(w) {
  if (!w) return 0;
  const pos = Number(w.position) || 0;
  return Math.max(0, pos + (w.playing ? (Date.now() - (w.updatedAt || Date.now())) / 1000 : 0));
}
function commCanWatch(c, group, key) {
  // التحكم بالمشاهدة والمايك: قائد مالك/قائد/منسق/مضيف القروب بس، الأعضاء يشاهدون
  return commRankInfo(c, group, key).score >= 200;
}
/* المايك بإذن المضيف/المنسقين/القادة بس — نفس صلاحية التحكم بالمشاهدة */
function commVoiceRoomOf(roomId) {
  const comm = ensureCommunity();
  const group = (comm.groups || []).find((g) => g.id === roomId) || null;
  const c = comm.communities.find((x) => x.id === (group ? group.commId : roomId)) || null;
  return c ? { c, group } : null;
}
function commCanApproveMic(roomId, key) {
  const room = commVoiceRoomOf(roomId);
  return Boolean(room && commCanWatch(room.c, room.group, key));
}
/* صلاحيات كاملة حسب الرتبة والرقم: الأعلى يقدر على اللي تحته بس */
function commRank(c, group, key) { return commRankInfo(c, group, key).score; }
function commGroupBanned(group, key) {
  return Boolean(group) && key !== lower(OWNER_USERNAME) &&
    Array.isArray(group.bans) && group.bans.includes(key);
}
const COMM_WATCH_MAX_MS = 6 * 60 * 60 * 1000;
function commWatchFresh(rid) {
  const comm = ensureCommunity();
  const w = comm.watch[rid] || null;
  if (w && Date.now() - (Number(w.updatedAt) || 0) > COMM_WATCH_MAX_MS) {
    // مشاهدة عالقة من زمان (بدأها حدا وراح): تنغلق لحالها حتى ما تضل طالعة
    delete comm.watch[rid];
    saveState();
    return null;
  }
  return w;
}
function commWatchPublic(c, meLower, roomId, group) {
  const rid = roomId || c.id;
  const w = commWatchFresh(rid);
  const canControl = commCanWatch(c, group || null, meLower);
  const viewersMap = commWatchViewers.get(rid) || new Map();
  for (const [k, t] of viewersMap) if (Date.now() - t > 12000) viewersMap.delete(k);
  if (!w) return { active: false, viewers: 0, canControl };
  return { active: true, videoId: w.videoId, hostName: w.hostName,
    canControl, isHost: canControl,
    playing: Boolean(w.playing), position: Math.round(commWatchPosition(w) * 10) / 10,
    updatedAt: w.updatedAt, viewers: viewersMap.size };
}
function commYoutubeId(input) {
  const str = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(str)) return str;
  const m = str.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}
function commGroupPublic(g, meLower) {
  const comm = ensureCommunity();
  const parent = comm.communities.find((x) => x.id === g.commId);
  const chatList = comm.chats[g.id] || [];
  const last = chatList[chatList.length - 1] || null;
  const hostNames = (Array.isArray(g.hosts) ? g.hosts : [])
    .map((m) => commNameOf(m));
  return {
    id: g.id, commId: g.commId, name: g.name, icon: g.icon, owner: g.owner,
    host: g.owner, hostLabel: '🎤 مضيف',
    hosts: hostNames.map((username) => ({ username, label: '🎤 مضيف' })),
    cover: g.cover || '',
    canCover: Boolean(meLower) && (meLower === lower(OWNER_USERNAME) || commIsGroupHost(g, meLower)),
    createdAt: g.createdAt,
    isMine: Boolean(meLower) && g.ownerKey === meLower,
    isHost: Boolean(meLower) && commIsGroupHost(g, meLower),
    canAppointHost: Boolean(meLower) &&
      (meLower === lower(OWNER_USERNAME) || g.ownerKey === meLower),
    canDelete: Boolean(meLower) && (meLower === lower(OWNER_USERNAME) ||
      g.ownerKey === meLower || (parent && commRankInfo(parent, null, meLower).score >= 250)),
    voiceCount: commVoicePeers(g.id).length,
    voiceSpeakers: commVoicePeers(g.id).filter((p) => p.canMic && !p.muted).map((p) => p.username),
    watchActive: Boolean(comm.watch[g.id]),
    lastChat: last ? { author: last.author, text: last.text, at: last.at } : null,
  };
}
function commPublic(c, meLower) {
  const comm = ensureCommunity();
  const chatList = comm.chats[c.id] || [];
  const last = chatList[chatList.length - 1] || null;
  return {
    id: c.id, icon: c.icon, name: c.name, desc: c.desc, color: c.color,
    cover: c.cover || '',
    canCover: Boolean(meLower) && (meLower === lower(OWNER_USERNAME) || commIsAnyLeader(c, meLower)),
    owner: c.owner, createdAt: c.createdAt, seed: Boolean(c.seed),
    memberCount: c.members.length,
    members: c.members.slice(-50).map((m) => commMemberPublic(c, m).username),
    leaders: (c.leaders || []).map((m, i) => ({ username: commMemberPublic(c, m).username, number: i + 2, label: '⭐ قائد ' + (i + 2) })),
    coordinators: (c.mods || []).map((m, i) => ({ username: commMemberPublic(c, m).username, number: i + 1, label: '🛡️ منسق ' + (i + 1) })),
    mods: (c.mods || []).map((m) => commMemberPublic(c, m).username),
    wiki: c.wiki || '', welcome: c.welcome || '',
    banned: meLower ? commBanned(c, meLower) : false,
    lastActivity: Math.max(c.createdAt || 0, last ? last.at : 0,
      ...comm.posts.filter((p) => p.commId === c.id).map((p) => p.at)),
    activityScore: commVoicePeers(c.id).length * 20 +
      comm.posts.filter((p) => p.commId === c.id && Date.now() - p.at < 864e5).length * 5 +
      chatList.filter((m) => Date.now() - m.at < 864e5).length,
    joined: meLower ? c.members.includes(meLower) : false,
    isLeader: commIsLeader(c, meLower),
    isAnyLeader: commIsAnyLeader(c, meLower),
    isCoordinator: meLower ? commIsCoordinator(c, meLower) : false,
    isMod: meLower ? commIsCoordinator(c, meLower) : false,
    myRank: commRankInfo(c, null, meLower),
    postsCount: comm.posts.filter((p) => p.commId === c.id).length,
    pollsCount: comm.polls.filter((p) => p.commId === c.id).length,
    voiceCount: commVoicePeers(c.id).length,
    voiceSpeakers: commVoicePeers(c.id).filter((p) => p.canMic && !p.muted).map((p) => p.username),
    lastChat: last ? { author: last.author, text: last.text, at: last.at } : null,
    watch: commWatchPublic(c, meLower),
    groups: ensureCommunity().groups.filter((g) => g.commId === c.id)
      .slice(-100).map((g) => commGroupPublic(g, meLower)),
  };
}
function commPollPublic(p, meLower) {
  const total = p.options.reduce((n, o) => n + o.votes.length, 0);
  return {
    id: p.id, commId: p.commId, author: p.author, authorAvatar: avatarOf(p.authorKey || lower(p.author)), authorFrame: frameOf(p.authorKey || lower(p.author)), question: p.question, at: p.at,
    total, options: p.options.map((o) => ({
      text: o.text, votes: o.votes.length,
      pct: total ? Math.round((o.votes.length / total) * 100) : 0,
      votedByMe: meLower ? o.votes.includes(meLower) : false,
    })),
  };
}
function commMemberPublic(c, memberLower) {
  const comm = ensureCommunity();
  const isGuest = String(memberLower).startsWith('guest:');
  const isOwner = memberLower === lower(OWNER_USERNAME);
  const account = isGuest ? null : userRecord(memberLower);
  const name = isOwner ? OWNER_USERNAME
    : isGuest ? (comm.guests[memberLower] || 'زائر')
    : (account ? account.username : memberLower);
  const prof = (isOwner || isGuest) ? null : publicProfile(name);
  const rank = commRankInfo(c, null, memberLower);
  return {
    username: name, avatar: avatarOf(memberLower), frame: frameOf(memberLower), isOwner, isGuest,
    isLeader: commIsLeader(c, memberLower),
    isAnyLeader: commIsAnyLeader(c, memberLower),
    isCoordinator: commIsCoordinator(c, memberLower),
    isMod: commIsCoordinator(c, memberLower),
    rankTier: rank.tier, rankScore: rank.score, rankNumber: rank.number, rankLabel: rank.label,
    level: isOwner ? 50 : Math.max(prof ? prof.level : 1, commXpPublic(memberLower, name).level),
    points: commXpPublic(memberLower, name).points,
  };
}
function commPostPublic(p, meLower) {
  return {
    id: p.id, commId: p.commId, author: p.author, authorAvatar: avatarOf(p.authorKey || lower(p.author)), authorFrame: frameOf(p.authorKey || lower(p.author)), title: p.title, body: p.body,
    image: p.image || '', at: p.at, pinned: Boolean(p.pinned),
    likes: p.likes.length, likedByMe: meLower ? p.likes.includes(meLower) : false,
    comments: p.comments.map((cm) => ({ id: cm.id, author: cm.author, authorAvatar: avatarOf(cm.authorKey || lower(cm.author)), authorFrame: frameOf(cm.authorKey || lower(cm.author)), text: cm.text, at: cm.at })),
  };
}
function commProfile(username, meLower) {
  const comm = ensureCommunity();
  const key = lower(username);
  const isOwner = key === lower(OWNER_USERNAME);
  const account = userRecord(key);
  if (!isOwner && !account) {
    const comm0 = ensureCommunity();
    const known = comm0.posts.some((pp) => lower(pp.author) === key) ||
      comm0.communities.some((cc) => lower(cc.owner) === key) ||
      Object.values(comm0.guests).some((g) => lower(g) === key);
    if (!known) return null;
    return {
      username: cleanText(username, 24), isOwner: false, isGuest: true,
      avatar: avatarOf(Object.keys(comm0.guests).find((k) => lower(comm0.guests[k]) === key) || ''), frame: 'none',
      bio: 'زائر في مجتمعي 🌟', level: 1,
      joined: comm0.communities.filter((cc) => cc.members.some((m) =>
        commMemberPublic(cc, m).username.toLowerCase() === key)).map((cc) => cc.id),
      posts: comm0.posts.filter((pp) => lower(pp.author) === key)
        .sort((a, b) => b.at - a.at).slice(0, 50).map((pp) => commPostPublic(pp, meLower)),
      followers: 0, following: 0, followedByMe: false,
      dmRef: commMemberRef(Object.keys(comm0.guests).find((k) => lower(comm0.guests[k]) === key) || ''),
      isFriend: commAreFriends(meLower, Object.keys(comm0.guests).find((k) => lower(comm0.guests[k]) === key) || ''),
      iFollow: Boolean(meLower && (comm0.follows[Object.keys(comm0.guests).find((k) => lower(comm0.guests[k]) === key)] || []).includes(meLower)),
      followsMe: Boolean(meLower && (comm0.follows[meLower] || []).includes(Object.keys(comm0.guests).find((k) => lower(comm0.guests[k]) === key))),
      xp: { points: 0, level: 1, streak: 0, checkedInToday: false },
    };
  }
  const name = isOwner ? OWNER_USERNAME : account.username;
  const chatProfile = isOwner ? null : publicProfile(name);
  return {
    username: name, avatar: avatarOf(key), frame: frameOf(key), ownedFrames: ownedFramesOf(key), isOwner,
    bio: chatProfile ? chatProfile.bio : '👑 مالك مجتمعي وشاتي',
    level: chatProfile ? chatProfile.level : 50,
    joined: comm.communities.filter((c) => c.members.includes(key)).map((c) => c.id),
    posts: comm.posts.filter((p) => lower(p.author) === key)
      .sort((a, b) => b.at - a.at).slice(0, 50).map((p) => commPostPublic(p, meLower)),
    followers: (comm.follows[key] || []).length,
    following: Object.entries(comm.follows).filter(([, v]) => v.includes(key)).length,
    followedByMe: meLower ? (comm.follows[key] || []).includes(meLower) : false,
    dmRef: commMemberRef(key),
    isFriend: commAreFriends(meLower, key),
    iFollow: meLower ? (comm.follows[key] || []).includes(meLower) : false,
    followsMe: meLower ? (comm.follows[meLower] || []).includes(key) : false,
    xp: commXpPublic(key, name),
  };
}
async function handleCommunityApi(req, res, url) {
  const comm = ensureCommunity();
  const sess = sessionFromRequest(req);
  let me = sess && sess.role !== 'guest'
    ? { username: sess.username, role: sess.role, key: lower(sess.username), isGuest: false }
    : null; // الحساب المسجل أو المالك
  if (!me) {
    // زائر بلا حساب: هوية محفوظة بجهازه (معرّف سري + اسم اختياري)
    const gid = String(req.headers['x-guest-id'] || '').trim().toLowerCase();
    if (/^[a-z0-9-]{8,64}$/.test(gid)) {
      let gname = cleanText(decodeURIComponent(String(req.headers['x-guest-name'] || '')), 24);
      if (!gname || /^زائر [A-Z0-9]{4}$/.test(gname) ||
          lower(gname) === lower(OWNER_USERNAME) || userRecord(gname)) {
        gname = 'زائر';
      }
      const key = 'guest:' + gid;
      if (comm.guests[key] !== gname) {
        comm.guests[key] = gname;
        // تغيير اسم الزائر يبين بكل مكان: منشورات وتعليقات ودردشة واستطلاعات ونقاط
        for (const post of comm.posts) {
          if (post.authorKey === key) post.author = gname;
          for (const cm of post.comments || []) if (cm.authorKey === key) cm.author = gname;
        }
        for (const list of Object.values(comm.chats || {})) {
          for (const m of list) if (m.authorKey === key) m.author = gname;
        }
        for (const poll of comm.polls || []) if (poll.authorKey === key) poll.author = gname;
        for (const st of comm.stories || []) if (st.authorKey === key) st.author = gname;
        for (const c of comm.communities || []) if (c.ownerKey === key) c.owner = gname;
        for (const g of comm.groups || []) if (g.ownerKey === key) g.owner = gname;
        for (const t of Object.values(comm.dms || {})) {
          for (const m of t.messages || []) if (m.fromKey === key) m.author = gname;
        }
        if (comm.xp[key]) comm.xp[key].name = gname;
        saveState();
      }
      me = { username: gname, role: 'guest', key, isGuest: true };
    }
  }
  const meLower = me ? me.key : '';
  const isOwner = Boolean(me && me.role === 'owner');
  const needLogin = () => sendJson(res, 401, { error: 'سجّل دخولك بنفس حساب الشات، أو ادخل كزائر مجانًا.' });
  const findComm = (id) => comm.communities.find((c) => c.id === String(id || ''));
  // الغرفة: مجتمع نفسه أو قروب داخله — الدردشة والصوت والمشاهدة بنفس المفتاح
  const resolveRoom = (id) => {
    const rid = String(id || '');
    const direct = findComm(rid);
    if (direct) return { c: direct, roomId: direct.id, group: null };
    const group = comm.groups.find((g) => g.id === rid);
    if (!group) return null;
    const parent = findComm(group.commId);
    return parent ? { c: parent, roomId: group.id, group } : null;
  };

  if (url.pathname === '/api/community' && req.method === 'GET') {
    const commId = url.searchParams.get('comm') || '';
    let posts = [...comm.posts].sort((a, b) =>
      (Number(b.pinned) - Number(a.pinned)) || (b.at - a.at));
    if (commId) posts = posts.filter((p) => p.commId === commId);
    return sendJson(res, 200, {
      ok: true, owner: OWNER_USERNAME, free: true,
      me: me ? { username: me.username, avatar: avatarOf(meLower), frame: frameOf(meLower),
        myFrames: ownedFramesOf(meLower), role: me.role, isOwner, isGuest: Boolean(me.isGuest),
        xp: commXpPublic(meLower, me.username),
        followers: (comm.follows[meLower] || []).length,
        following: Object.entries(comm.follows).filter(([, v]) => v.includes(meLower)).length,
        nearbyEnabled: Boolean(comm.nearby[meLower]) } : null,
      leaderboard: Object.entries(comm.xp)
        .map(([k, v]) => ({ username: v.name || k, avatar: avatarOf(k), frame: frameOf(k), points: v.points,
          level: commLevel(v.points), streak: v.streak || 0, isGuest: k.startsWith('guest:') }))
        .sort((a, b) => b.points - a.points).slice(0, 10),
      reports: isOwner ? comm.reports.slice(-50).reverse() : [],
      gifts: state.commerce.settings.gifts, frames: FRAME_CATALOG,
      coinPlans: Object.values(state.commerce.settings.plans).filter((pl) => pl.type === 'coins'),
      currency: state.commerce.settings.currency || 'EUR',
      paypalEmail: state.commerce.settings.paypalEmail,
      balance: me && !me.isGuest && userRecord(me.username) ? Math.floor(userRecord(me.username).coins || 0) : 0,
      myOrders: me && !me.isGuest ? Object.values(state.commerce.orders)
        .filter((o) => lower(o.username) === lower(me.username))
        .sort((a, b) => b.createdAt - a.createdAt).slice(0, 10).map(publicOrder) : [],
      ownerOrders: isOwner ? Object.values(state.commerce.orders)
        .sort((a, b) => (b.status.startsWith('pending') - a.status.startsWith('pending')) || (b.createdAt - a.createdAt))
        .slice(0, 30).map(publicOrder) : [],
      dmUnread: meLower ? commDmUnreadFor(meLower) : 0,
      stories: commStoriesPublic(meLower),
      challenge: commChallengePublic(meLower),
      notifs: meLower ? (comm.notifs[meLower] || []).slice(-30).reverse() : [],
      notifUnread: meLower ? (comm.notifs[meLower] || []).filter((n) => !n.read).length : 0,
      communities: comm.communities.map((c) => commPublic(c, meLower)),
      posts: posts.slice(0, commId ? 60 : 40).map((p) => commPostPublic(p, meLower)),
      polls: comm.polls.filter((p) => !commId || p.commId === commId)
        .sort((a, b) => b.at - a.at).slice(0, 50)
        .map((p) => commPollPublic(p, meLower)),
    });
  }
  if (url.pathname === '/api/community/chat' && req.method === 'GET') {
    const room = resolveRoom(url.searchParams.get('comm'));
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    return sendJson(res, 200, { ok: true, messages: (comm.chats[room.roomId] || []).slice(-100)
      .map((m) => ({ id: m.id, author: m.author, authorAvatar: avatarOf(m.authorKey || lower(m.author)), authorFrame: frameOf(m.authorKey || lower(m.author)), text: m.text, at: m.at,
        authorRef: commMemberRef(m.authorKey || lower(m.author)),
        authorRankLabel: commRankInfo(room.c, room.group, m.authorKey || lower(m.author)).label,
        isFriend: commAreFriends(meLower, m.authorKey || lower(m.author)),
        likes: Array.isArray(m.likes) ? m.likes.length : 0,
        likedByMe: meLower && Array.isArray(m.likes) ? m.likes.includes(meLower) : false })) });
  }
  if (url.pathname === '/api/community/watch' && req.method === 'GET') {
    const room = resolveRoom(url.searchParams.get('comm'));
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (meLower) {
      if (!commWatchViewers.has(room.roomId)) commWatchViewers.set(room.roomId, new Map());
      commWatchViewers.get(room.roomId).set(meLower, Date.now());
    }
    return sendJson(res, 200, { ok: true, watch: commWatchPublic(room.c, meLower, room.roomId, room.group), serverNow: Date.now() });
  }
  if (url.pathname === '/api/community/members' && req.method === 'GET') {
    const c = findComm(url.searchParams.get('comm'));
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const grp = comm.groups.find((g) => g.id === String(url.searchParams.get('group') || '') &&
      g.commId === c.id) || null;
    const members = c.members.slice(0, 200).map((m) => ({ ...commMemberPublic(c, m), isMe: m === meLower, memberRef: commMemberRef(m),
      isFriend: commAreFriends(meLower, m),
      iFollow: meLower ? (comm.follows[m] || []).includes(meLower) : false,
      followsMe: meLower ? (comm.follows[meLower] || []).includes(m) : false,
      isGroupOwner: commIsGroupOwner(grp, m),
      isGroupHost: Boolean(grp && Array.isArray(grp.hosts) && grp.hosts.includes(m)),
      groupRankLabel: grp ? commRankInfo(c, grp, m).label : '' }))
      .sort((a, b) => (b.rankScore - a.rankScore) || (b.level - a.level));
    return sendJson(res, 200, { ok: true, members,
      group: grp ? commGroupPublic(grp, meLower) : null });
  }
  if (url.pathname === '/api/community/profile' && req.method === 'GET') {
    const target = url.searchParams.get('u') || (me ? me.username : '');
    if (!target) return needLogin();
    const profile = commProfile(target, meLower);
    if (!profile) return sendJson(res, 404, { error: 'الملف غير موجود.' });
    return sendJson(res, 200, { ok: true, profile });
  }
  if (url.pathname === '/api/community/people' && req.method === 'GET') {
    const q = lower(cleanText(url.searchParams.get('q'), 24));
    const people = [];
    const seen = new Set();
    const pushPerson = (key, name, isGuest) => {
      if (!key || seen.has(key) || (q && !lower(name).includes(q))) return;
      seen.add(key);
      people.push({ username: name, avatar: avatarOf(key), frame: frameOf(key),
        isOwner: key === lower(OWNER_USERNAME), isGuest: Boolean(isGuest),
        level: commXpPublic(key, name).level, points: commXpPublic(key, name).points,
        isFriend: commAreFriends(meLower, key), ref: commMemberRef(key) });
    };
    pushPerson(lower(OWNER_USERNAME), OWNER_USERNAME, false);
    for (const acc of Object.values(state.users)) pushPerson(lower(acc.username), acc.username, false);
    for (const [k, v] of Object.entries(comm.guests)) if (v && v !== 'زائر') pushPerson(k, v, true);
    people.sort((a, b) => (Number(b.isOwner) - Number(a.isOwner)) || (b.points - a.points));
    return sendJson(res, 200, { ok: true, people: people.slice(0, 30) });
  }
  if (url.pathname === '/api/community/dms' && req.method === 'GET') {
    if (!me) return needLogin();
    const threads = Object.values(comm.dms)
      .filter((t) => (t.a === meLower || t.b === meLower) && t.messages.length)
      .map((t) => commDmPublic(t, meLower))
      .sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 100);
    return sendJson(res, 200, { ok: true, threads, dmUnread: commDmUnreadFor(meLower) });
  }
  if (url.pathname === '/api/community/dm' && req.method === 'GET') {
    if (!me) return needLogin();
    let thread = null;
    const tid = String(url.searchParams.get('thread') || '');
    if (tid && comm.dms[tid] && (comm.dms[tid].a === meLower || comm.dms[tid].b === meLower)) {
      thread = comm.dms[tid];
    } else {
      const targetKey = commResolvePerson(url.searchParams.get('ref'), url.searchParams.get('u'));
      if (!targetKey) return sendJson(res, 404, { error: 'الشخص غير موجود.' });
      if (targetKey === meLower) return sendJson(res, 400, { error: 'ما تقدر تراسل نفسك.' });
      if (!commAreFriends(meLower, targetKey)) {
        return sendJson(res, 403, { error: 'المراسلة الخاصة بس بين الأصدقاء 🤝 اطلب صداقته أولًا، وبس يقبل تقدرون تتراسلون خاص.',
          notFriend: true, username: commNameOf(targetKey) });
      }
      if (commDmBlocked(meLower, targetKey)) {
        return sendJson(res, 403, { error: '🚫 المراسلة محظورة بينكم.' });
      }
      thread = commDmGet(meLower, targetKey, true);
    }
    thread.read = thread.read || {};
    thread.read[meLower] = Date.now();
    saveState();
    return sendJson(res, 200, { ok: true, thread: commDmPublic(thread, meLower),
      messages: thread.messages.slice(-100).map((m) => ({ id: m.id, author: m.author,
        authorAvatar: avatarOf(m.fromKey), authorFrame: frameOf(m.fromKey),
        text: m.text, at: m.at, mine: m.fromKey === meLower })),
      dmUnread: commDmUnreadFor(meLower) });
  }
  if (req.method !== 'POST') return sendJson(res, 404, { error: 'غير موجود.' });
  if (!me) return needLogin();
  const body = await readJsonBody(req, 900 * 1024); // يكفي GIF واجهة متحركة بحدّها (800 ألف حرف) مع بقية الطلب

  if (url.pathname === '/api/community/watch/start') {
    const room = resolveRoom(body.commId || body.id);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const c = room.c;
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    if (commGroupBanned(room.group, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالقروب 🚫' });
    if (!commCanWatch(c, room.group, meLower)) {
      return sendJson(res, 403, { error: 'المشاهدة يبداها القادة والمنسقون ومضيف القروب بس 🎬' });
    }
    const videoId = commYoutubeId(body.url || body.videoId);
    if (!videoId) return sendJson(res, 400, { error: 'حط رابط يوتيوب صحيح 🎬' });
    if (commRateLimited(meLower, 'watch', 10, 60 * 1000)) {
      return sendJson(res, 429, { error: 'مشاهدات كثيرة بسرعة، انتظر شوي.' });
    }
    comm.watch[room.roomId] = { videoId, hostKey: meLower, hostName: me.username,
      playing: true, position: 0, updatedAt: Date.now() };
    if (!commWatchViewers.has(room.roomId)) commWatchViewers.set(room.roomId, new Map());
    commWatchViewers.get(room.roomId).set(meLower, Date.now());
    commAward(meLower, me.username, 3);
    saveState();
    return sendJson(res, 200, { ok: true, watch: commWatchPublic(c, meLower, room.roomId, room.group) });
  }
  if (url.pathname === '/api/community/watch/control') {
    const room = resolveRoom(body.commId || body.id);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const c = room.c;
    const w = commWatchFresh(room.roomId);
    if (!w) return sendJson(res, 404, { error: 'ما في مشاهدة شغالة.' });
    if (commBanned(c, meLower) || commGroupBanned(room.group, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع/القروب 🚫' });
    }
    if (!commCanWatch(c, room.group, meLower)) {
      return sendJson(res, 403, { error: 'التحكم بالمشاهدة للقادة والمنسقين ومضيف القروب بس 🎬' });
    }
    const action = String(body.action || '');
    const curPos = commWatchPosition(w);
    if (action === 'play') { w.playing = true; w.position = curPos; }
    else if (action === 'pause') { w.playing = false; w.position = curPos; }
    else if (action === 'seek') {
      const delta = Math.max(-3600, Math.min(3600, Number(body.delta) || 0));
      const target = Number.isFinite(Number(body.position)) && body.position !== undefined
        ? Number(body.position) : curPos + delta;
      w.position = Math.max(0, Math.min(86400, target));
    } else return sendJson(res, 400, { error: 'أمر غير معروف.' });
    w.updatedAt = Date.now();
    saveState();
    return sendJson(res, 200, { ok: true, watch: commWatchPublic(c, meLower, room.roomId, room.group) });
  }
  if (url.pathname === '/api/community/watch/stop') {
    const room = resolveRoom(body.commId || body.id);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const c = room.c;
    const w = commWatchFresh(room.roomId);
    if (!w) return sendJson(res, 200, { ok: true, watch: { active: false, viewers: 0 } });
    if (commBanned(c, meLower) || commGroupBanned(room.group, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع/القروب 🚫' });
    }
    if (!commCanWatch(c, room.group, meLower)) {
      return sendJson(res, 403, { error: 'إغلاق المشاهدة للقادة والمنسقين ومضيف القروب بس 🎬' });
    }
    delete comm.watch[room.roomId];
    saveState();
    return sendJson(res, 200, { ok: true, watch: { active: false, viewers: 0 } });
  }
  if (url.pathname === '/api/community/voice-token') {
    const room = resolveRoom(body.commId || body.id);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const c = room.c;
    if (commVoicePeers(room.roomId).length >= COMM_VOICE_LIMIT) {
      return sendJson(res, 409, { error: 'المحادثة الصوتية ممتلئة هسه (الحد ' + COMM_VOICE_LIMIT + ' متكلم). جرّب بعد شوي.' });
    }
    if (commBanned(c, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    if (commGroupBanned(room.group, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالقروب 🚫' });
    if (!c.members.includes(meLower)) { c.members.push(meLower); saveState(); }
    const token = crypto.randomBytes(24).toString('hex');
    const micDirect = commCanWatch(c, room.group, meLower);
    commVoiceTokens.set(token, {
      commId: room.roomId, username: me.username, role: me.role, key: meLower,
      isGuest: Boolean(me.isGuest), micDirect, expires: Date.now() + 60 * 1000,
    });
    for (const [t, v] of commVoiceTokens) if (v.expires < Date.now()) commVoiceTokens.delete(t);
    return sendJson(res, 200, { ok: true, token, commId: room.roomId, limit: COMM_VOICE_LIMIT,
      micDirect });
  }
  if (url.pathname === '/api/community/join') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commBanned(c, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    if (!c.members.includes(meLower)) { c.members.push(meLower); commAward(meLower, me.username, 2); }
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/leave') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commIsLeader(c, meLower)) return sendJson(res, 400, { error: 'القائد المالك ما يقدر يترك مجتمعه.' });
    // الخروج المؤقت ما يمسح الملكية ولا الرتب: القائد/المنسق/المضيف ترجع رتبته
    // فورًا بس يرجع وينضم. الطرد والحظر وحدهما يشيلان الرتبة.
    c.members = c.members.filter((m) => m !== meLower);
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/create') {
    const name = cleanText(body.name, 40);
    if (name.length < 3) return sendJson(res, 400, { error: 'اسم المجتمع ٣ أحرف على الأقل.' });
    if (comm.communities.some((c) => lower(c.name) === lower(name))) {
      return sendJson(res, 409, { error: 'في مجتمع بنفس الاسم.' });
    }
    const mine = comm.communities.filter((c) => commIsLeader(c, meLower)).length;
    const createLimit = me.isGuest ? 2 : 5;
    if (!isOwner && mine >= createLimit) {
      return sendJson(res, 400, { error: me.isGuest
        ? 'وصلت حد مجتمعات الزائر (٢). سوّي حساب مجانًا حتى تفتح أكثر.'
        : 'وصلت حد إنشاء المجتمعات (٥).' });
    }
    const ip = clientIp(req);
    if (me.isGuest && commRateLimited('ip:' + ip, 'guest-create', 4, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'مجتمعات كثيرة من هالجهاز، جرّب بعد ساعة أو سوّي حساب.' });
    }
    if (commRateLimited(meLower, 'create', 5, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'على مهلك، جرّب بعد شوي.' });
    }
    if (body.cover && !validCover(body.cover)) {
      return sendJson(res, 400, { error: 'صورة الواجهة كبيرة أو غير مدعومة.' });
    }
    const icons = ['🌟', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗'];
    const colors = ['#7c3aed', '#db2777', '#0891b2', '#16a34a', '#d97706', '#2563eb'];
    const c = {
      id: 'c-' + crypto.randomBytes(6).toString('hex'),
      icon: icons.includes(body.icon) ? body.icon : '🌟',
      name, desc: cleanText(body.desc, 200),
      color: colors[comm.communities.length % colors.length],
      owner: me.username, ownerKey: meLower, members: [meLower], leaders: [], mods: [], wiki: '', welcome: '', bans: [], cover: cleanCover(body.cover),
      createdAt: Date.now(), seed: false,
    };
    if (!c.members.includes(lower(OWNER_USERNAME))) c.members.push(lower(OWNER_USERNAME));
    comm.communities.push(c); commAward(meLower, me.username, 10);
    saveState();
    return sendJson(res, 201, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/delete') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!isOwner && !commIsLeader(c, meLower)) return sendJson(res, 403, { error: 'حذف المجتمع للقائد المالك أو مالك المنصة بس.' });
    if (c.seed && !isOwner) return sendJson(res, 403, { error: 'المجتمعات الأساسية يحذفها المالك بس.' });
    for (const g of comm.groups.filter((x) => x.commId === c.id)) {
      delete comm.chats[g.id]; delete comm.watch[g.id];
      for (const peer of commVoicePeers(g.id)) { try { peer.conn.close(1000, 'community-deleted'); } catch (e) {} }
      commVoiceRooms.delete(g.id);
    }
    comm.groups = comm.groups.filter((x) => x.commId !== c.id);
    delete comm.watch[c.id];
    comm.communities = comm.communities.filter((x) => x.id !== c.id);
    comm.posts = comm.posts.filter((p) => p.commId !== c.id);
    comm.polls = comm.polls.filter((p) => p.commId !== c.id);
    delete comm.chats[c.id];
    for (const peer of commVoicePeers(c.id)) { try { peer.conn.close(1000, 'community-deleted'); } catch (e) {} }
    commVoiceRooms.delete(c.id);
    saveState();
    return sendJson(res, 200, { ok: true });
  }
  if (url.pathname === '/api/community/post') {
    const c = findComm(body.commId);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    const title = cleanText(body.title, 120);
    const text = cleanText(body.body, 2000);
    if (!title && !text) return sendJson(res, 400, { error: 'اكتب عنوان أو نص المنشور.' });
    let image = '';
    if (body.image) {
      if (typeof body.image !== 'string' || body.image.length > 500000 ||
          !/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(body.image)) {
        return sendJson(res, 400, { error: 'الصورة كبيرة أو غير مدعومة.' });
      }
      image = body.image;
    }
    if (commRateLimited(meLower, 'post', 10, 10 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'منشورات كثيرة بسرعة، انتظر شوي.' });
    }
    const post = {
      id: newId(), commId: c.id, author: me.username, authorKey: meLower,
      title: title || 'منشور جديد', body: text, image,
      likes: [], comments: [], pinned: false, at: Date.now(),
    };
    comm.posts.push(post); commAward(meLower, me.username, 5); commChallengeBump(meLower, me.username, 'post');
    if (comm.posts.length > 300) comm.posts = comm.posts.slice(-300);
    saveState();
    return sendJson(res, 201, { ok: true, post: commPostPublic(post, meLower) });
  }
  if (url.pathname === '/api/community/like') {
    const post = comm.posts.find((p) => p.id === String(body.postId || ''));
    if (!post) return sendJson(res, 404, { error: 'المنشور غير موجود.' });
    const pc = findComm(post.commId);
    if (pc && commBanned(pc, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    if (post.likes.includes(meLower)) post.likes = post.likes.filter((m) => m !== meLower);
    else { post.likes.push(meLower);
      if (post.authorKey && post.authorKey !== meLower) {
        commAward(post.authorKey, post.author, 1);
        commNotify(post.authorKey, '❤️', me.username + ' عجبه منشورك «' + post.title + '»');
      } }
    saveState();
    return sendJson(res, 200, { ok: true, post: commPostPublic(post, meLower) });
  }
  if (url.pathname === '/api/community/comment') {
    const post = comm.posts.find((p) => p.id === String(body.postId || ''));
    if (!post) return sendJson(res, 404, { error: 'المنشور غير موجود.' });
    const text = cleanText(body.text, 500);
    if (!text) return sendJson(res, 400, { error: 'اكتب تعليقك.' });
    if (commRateLimited(meLower, 'comment', 30, 10 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'تعليقات كثيرة بسرعة، انتظر شوي.' });
    }
    const cc = findComm(post.commId);
    if (cc && !commAutoJoin(cc, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    post.comments.push({ id: newId(), author: me.username, authorKey: meLower, text, at: Date.now() });
    commAward(meLower, me.username, 2); commChallengeBump(meLower, me.username, 'comment');
    if (post.authorKey && post.authorKey !== meLower) {
      commNotify(post.authorKey, '💬', me.username + ' علّق على منشورك «' + post.title + '»');
    }
    if (post.comments.length > 200) post.comments = post.comments.slice(-200);
    saveState();
    return sendJson(res, 201, { ok: true, post: commPostPublic(post, meLower) });
  }
  if (url.pathname === '/api/community/delete-post') {
    const post = comm.posts.find((p) => p.id === String(body.postId || ''));
    if (!post) return sendJson(res, 404, { error: 'المنشور غير موجود.' });
    const c = findComm(post.commId);
    if (!isOwner && (post.authorKey ? post.authorKey !== meLower : lower(post.author) !== lower(me.username)) && !(c && commRankInfo(c, null, meLower).score >= 250)) {
      return sendJson(res, 403, { error: 'الحذف لصاحب المنشور أو القادة والمنسقين.' });
    }
    comm.posts = comm.posts.filter((p) => p.id !== post.id);
    saveState();
    return sendJson(res, 200, { ok: true });
  }
  if (url.pathname === '/api/community/pin-post') {
    const post = comm.posts.find((p) => p.id === String(body.postId || ''));
    if (!post) return sendJson(res, 404, { error: 'المنشور غير موجود.' });
    const c = findComm(post.commId);
    if (!isOwner && !(c && commIsAnyLeader(c, meLower))) {
      return sendJson(res, 403, { error: 'التثبيت للقادة بس 📌' });
    }
    post.pinned = !post.pinned;
    saveState();
    return sendJson(res, 200, { ok: true, post: commPostPublic(post, meLower) });
  }
  if (url.pathname === '/api/community/chat') {
    const room = resolveRoom(body.commId);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const c = room.c;
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    if (commGroupBanned(room.group, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالقروب 🚫' });
    const text = cleanText(body.text, 500);
    if (!text) return sendJson(res, 400, { error: 'اكتب رسالتك.' });
    if (commRateLimited(meLower, 'chat', 40, 60 * 1000)) {
      return sendJson(res, 429, { error: 'رسائل كثيرة بسرعة، انتظر شوي.' });
    }
    if (!Array.isArray(comm.chats[room.roomId])) comm.chats[room.roomId] = [];
    const msg = { id: newId(), author: me.username, authorKey: meLower, text, at: Date.now(), likes: [] };
    commAward(meLower, me.username, 1); commChallengeBump(meLower, me.username, 'chat');
    comm.chats[room.roomId].push(msg);
    if (comm.chats[room.roomId].length > 200) comm.chats[room.roomId] = comm.chats[room.roomId].slice(-200);
    saveState();
    return sendJson(res, 201, { ok: true, message: msg });
  }
  if (url.pathname === '/api/community/mod') {
    // تعيين الرتب: القائد يعيّن قادة ثانين ومنسقين، والمنسق يعيّن منسقين بعده.
    // body.rank = 'leader' | 'coordinator' (الافتراضي منسق للتوافق)، والتكرار على نفس الرتبة يزيلها.
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const want = body.rank === 'owner' ? 'owner' : body.rank === 'leader' ? 'leader' : 'coordinator';
    if (want === 'owner' && !isOwner) {
      return sendJson(res, 403, { error: 'نقل قيادة المجتمع لمالك المنصة بس 👑' });
    }
    const myInfo = commRankInfo(c, null, meLower);
    const iAmLeaderTier = isOwner || myInfo.tier === 'leaderOwner' || myInfo.tier === 'leader';
    const iAmCoordinator = myInfo.tier === 'coordinator';
    if (want === 'leader' && !iAmLeaderTier) {
      return sendJson(res, 403, { error: 'تعيين القادة للقائد المالك والقادة بس ⭐' });
    }
    if (want === 'coordinator' && !iAmLeaderTier && !iAmCoordinator) {
      return sendJson(res, 403, { error: 'تعيين المنسقين للقادة والمنسقين بس 🛡️' });
    }
    const target = commResolveMember(c, body);
    if (!target) return sendJson(res, 400, { error: 'لازم يكون عضو بالمجتمع أولًا.' });
    if (target === lower(OWNER_USERNAME)) {
      return sendJson(res, 400, { error: 'مالك المنصة فوق الرتب أصلًا 👑' });
    }
    if (!Array.isArray(c.leaders)) c.leaders = [];
    if (!Array.isArray(c.mods)) c.mods = [];
    if (want === 'owner') {
      // استرجاع آمن: مالك المنصة بس ينقل القيادة لصاحبها الحقيقي، مو بالاسم لحاله.
      if (target === (c.ownerKey || lower(c.owner))) {
        return sendJson(res, 400, { error: 'هاد هو القائد المالك أصلًا 👑' });
      }
      commStripRanks(c, target);
      c.ownerKey = target;
      c.owner = commMemberPublic(c, target).username;
      commNotify(target, '👑', 'صرت 👑 قائد مالك في «' + c.name + '»');
      saveState();
      return sendJson(res, 200, { ok: true, removed: false, transferred: true,
        rankLabel: '👑 قائد مالك', community: commPublic(c, meLower) });
    }
    if (target === (c.ownerKey || lower(c.owner))) {
      return sendJson(res, 400, { error: 'القائد المالك فوق الرتب أصلًا 👑' });
    }
    const targetInfo = commRankInfo(c, null, target);
    const removing = (want === 'leader' && c.leaders.includes(target)) ||
      (want === 'coordinator' && c.mods.includes(target));
    if (removing) {
      // الإزالة للي أعلى منك بالرقم، أو استقالة من رتبتك بنفسك
      if (!isOwner && target !== meLower && targetInfo.score >= myInfo.score) {
        return sendJson(res, 403, { error: 'ما تقدر تشيل رتبة أعلى منك أو بنفس رقمك.' });
      }
      commStripRanks(c, target);
    } else {
      if (want === 'leader') {
        if (c.leaders.length >= 20) return sendJson(res, 400, { error: 'وصلت حد القادة (٢٠).' });
        c.mods = c.mods.filter((m) => m !== target);
        c.leaders.push(target);
      } else {
        if (c.leaders.includes(target)) {
          return sendJson(res, 400, { error: 'هاد قائد أصلًا، أعلى من المنسق ⭐' });
        }
        if (c.mods.length >= 50) return sendJson(res, 400, { error: 'وصلت حد المنسقين (٥٠).' });
        c.mods.push(target);
      }
    }
    const newInfo = commRankInfo(c, null, target);
    if (target !== meLower) {
      commNotify(target, removing ? 'ℹ️' : '🎉', removing
        ? 'انشالت رتبتك في «' + c.name + '»'
        : 'صرت ' + newInfo.label + ' في «' + c.name + '» 🎉');
    }
    saveState();
    return sendJson(res, 200, { ok: true, removed: removing,
      rankLabel: newInfo.label, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/wiki') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commRankInfo(c, null, meLower).score < 250) {
      return sendJson(res, 403, { error: 'تعديل الويكي للقادة والمنسقين بس 📚' });
    }
    c.wiki = cleanText(body.text, 4000);
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/poll') {
    const c = findComm(body.commId);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    const question = cleanText(body.question, 200);
    const options = (Array.isArray(body.options) ? body.options : [])
      .map((o) => cleanText(o, 80)).filter(Boolean).slice(0, 6);
    if (!question || options.length < 2) {
      return sendJson(res, 400, { error: 'اكتب سؤال وخيارين على الأقل.' });
    }
    if (commRateLimited(meLower, 'poll', 10, 10 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'استطلاعات كثيرة بسرعة، انتظر شوي.' });
    }
    const poll = {
      id: newId(), commId: c.id, author: me.username, authorKey: meLower, question,
      options: options.map((text) => ({ text, votes: [] })), at: Date.now(),
    };
    comm.polls.push(poll); commAward(meLower, me.username, 3);
    if (comm.polls.length > 200) comm.polls = comm.polls.slice(-200);
    saveState();
    return sendJson(res, 201, { ok: true, poll: commPollPublic(poll, meLower) });
  }
  if (url.pathname === '/api/community/poll-vote') {
    const poll = comm.polls.find((p) => p.id === String(body.pollId || ''));
    if (!poll) return sendJson(res, 404, { error: 'الاستطلاع غير موجود.' });
    const vc = findComm(poll.commId);
    if (vc && !commAutoJoin(vc, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    const idx = Number(body.option);
    if (!Number.isInteger(idx) || !poll.options[idx]) {
      return sendJson(res, 400, { error: 'اختر خيار صحيح.' });
    }
    const alreadyVoted = poll.options.some((o) => o.votes.includes(meLower));
    for (const o of poll.options) o.votes = o.votes.filter((m) => m !== meLower);
    poll.options[idx].votes.push(meLower);
    if (!alreadyVoted) commChallengeBump(meLower, me.username, 'pollVote');
    saveState();
    return sendJson(res, 200, { ok: true, poll: commPollPublic(poll, meLower) });
  }

  if (url.pathname === '/api/community/checkin') {
    const today = new Date().toISOString().slice(0, 10);
    const yday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    let rec = comm.xp[meLower] || { name: me.username, points: 0, streak: 0, lastDay: '', checkins: 0 };
    if (rec.lastDay === today) return sendJson(res, 200, { ok: true, already: true, xp: commXpPublic(meLower, me.username) });
    rec.streak = rec.lastDay === yday ? (rec.streak || 0) + 1 : 1;
    rec.lastDay = today; rec.checkins = (rec.checkins || 0) + 1;
    rec.name = me.username; rec.points += 10 + Math.min(20, rec.streak * 2);
    comm.xp[meLower] = rec; commChallengeBump(meLower, me.username, 'checkin'); saveState();
    return sendJson(res, 200, { ok: true, already: false, xp: commXpPublic(meLower, me.username) });
  }
  if (url.pathname === '/api/community/edit') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!isOwner && !commIsAnyLeader(c, meLower)) return sendJson(res, 403, { error: 'تعديل المجتمع للقادة بس ✏️' });
    const name = cleanText(body.name, 40);
    if (name.length >= 3) {
      if (comm.communities.some((x) => x.id !== c.id && lower(x.name) === lower(name))) {
        return sendJson(res, 409, { error: 'في مجتمع بنفس الاسم.' });
      }
      c.name = name;
    }
    c.desc = cleanText(body.desc, 200);
    c.welcome = cleanText(body.welcome, 300);
    const icons = ['🌟', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗'];
    if (icons.includes(body.icon)) c.icon = body.icon;
    if ('cover' in body) {
      if (body.cover && !validCover(body.cover)) {
        return sendJson(res, 400, { error: 'صورة الواجهة كبيرة أو غير مدعومة.' });
      }
      c.cover = cleanCover(body.cover);
    }
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/kick' || url.pathname === '/api/community/ban') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const grp = body.groupId ? comm.groups.find((g) => g.id === String(body.groupId) && g.commId === c.id) : null;
    const iAmGroupOwner = commIsGroupHost(grp, meLower);
    const myScore = commRankInfo(c, grp, meLower).score;
    const iAmCommunityStaff = commRankInfo(c, null, meLower).score >= 250;
    if (myScore < 200) {
      return sendJson(res, 403, { error: 'الطرد والحظر للقادة والمنسقين ومضيف القروب بس.' });
    }
    const target = commResolveMember(c, body);
    if (!target) return sendJson(res, 400, { error: 'العضو غير موجود بالمجتمع.' });
    if (target === lower(OWNER_USERNAME) || target === (c.ownerKey || lower(c.owner))) {
      return sendJson(res, 400, { error: 'ما تقدر تطرد القائد المالك 👑' });
    }
    if (commRankInfo(c, grp, target).score >= myScore) {
      return sendJson(res, 403, { error: 'ما تقدر تطرد رتبة أعلى منك أو بنفس رقمك.' });
    }
    if (iAmGroupOwner && !iAmCommunityStaff) {
      // المضيف صلاحياته كاملة بقروبه: طرد من صوت القروب، وحظر من القروب
      if (url.pathname.endsWith('/ban')) {
        if (!Array.isArray(grp.bans)) grp.bans = [];
        if (!grp.bans.includes(target)) grp.bans.push(target);
        if (Array.isArray(grp.hosts)) grp.hosts = grp.hosts.filter((m) => m !== target);
      }
      for (const peer of commVoicePeers(grp.id)) {
        if (peer.key === target) { try { peer.conn.close(1000, 'kicked'); } catch (e) {} }
      }
      saveState();
      return sendJson(res, 200, { ok: true, scope: 'group', community: commPublic(c, meLower) });
    }
    c.members = c.members.filter((m) => m !== target);
    commStripRanks(c, target);
    commStripGroupHosts(c, target);
    if (url.pathname.endsWith('/ban')) {
      if (!Array.isArray(c.bans)) c.bans = [];
      if (!c.bans.includes(target)) c.bans.push(target);
    }
    const voiceRoomsToClear = [c.id, ...comm.groups.filter((g) => g.commId === c.id).map((g) => g.id)];
    for (const rid of voiceRoomsToClear) {
      for (const peer of commVoicePeers(rid)) {
        if (peer.key === target) { try { peer.conn.close(1000, 'kicked'); } catch (e) {} }
      }
    }
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/group-create') {
    const c = findComm(body.commId || body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    const name = cleanText(body.name, 40);
    if (name.length < 2) return sendJson(res, 400, { error: 'اسم القروب حرفين على الأقل.' });
    if (comm.groups.some((g) => g.commId === c.id && lower(g.name) === lower(name))) {
      return sendJson(res, 409, { error: 'في قروب بنفس الاسم بهالمجتمع.' });
    }
    const mineHere = comm.groups.filter((g) => g.commId === c.id && g.ownerKey === meLower).length;
    if (!isOwner && mineHere >= (me.isGuest ? 3 : 10)) {
      return sendJson(res, 400, { error: me.isGuest
        ? 'وصلت حد قروبات الزائر بهالمجتمع (٣). سوّي حساب مجانًا حتى تفتح أكثر.'
        : 'وصلت حد القروبات بهالمجتمع (١٠).' });
    }
    if (comm.groups.filter((g) => g.commId === c.id).length >= 100) {
      return sendJson(res, 400, { error: 'هالمجتمع وصل حد القروبات (١٠٠).' });
    }
    if (commRateLimited(meLower, 'group-create', 10, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'قروبات كثيرة بسرعة، جرّب بعد شوي.' });
    }
    if (body.cover && !validCover(body.cover)) {
      return sendJson(res, 400, { error: 'صورة الواجهة كبيرة أو غير مدعومة.' });
    }
    const icons = ['💬', '🎙️', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗', '🌟'];
    const g = {
      id: 'g-' + crypto.randomBytes(6).toString('hex'),
      commId: c.id, name,
      icon: icons.includes(body.icon) ? body.icon : '💬',
      owner: me.username, ownerKey: meLower, hosts: [], cover: cleanCover(body.cover), bans: [], createdAt: Date.now(),
    };
    comm.groups.push(g);
    commAward(meLower, me.username, 5);
    saveState();
    return sendJson(res, 201, { ok: true, group: commGroupPublic(g, meLower),
      community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/cover') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commBanned(c, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    if (!isOwner && !commIsAnyLeader(c, meLower)) {
      return sendJson(res, 403, { error: 'صورة واجهة المجتمع للقادة بس 🖼️' });
    }
    if (body.cover && !validCover(body.cover)) {
      return sendJson(res, 400, { error: 'صورة الواجهة كبيرة أو غير مدعومة.' });
    }
    if (commRateLimited(meLower, 'cover', 20, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'غيّرت الصورة كثير، جرّب بعد شوي.' });
    }
    c.cover = cleanCover(body.cover);
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/group-host') {
    // صاحب القروب يعيّن مضيف ثاني بقروبه ويشيله؛ المضيف الجديد صلاحياته صلاحيات المضيف بقروبه بس.
    // مالك المنصة يقدر كمان، والمضيف يقدر يشيل نفسه. التكرار على نفس الشخص يزيله.
    const g = comm.groups.find((x) => x.id === String(body.id || body.groupId || ''));
    if (!g) return sendJson(res, 404, { error: 'القروب غير موجود.' });
    const c = findComm(g.commId);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if ((commBanned(c, meLower)) || commGroupBanned(g, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع/القروب 🚫' });
    }
    const target = commResolveMember(c, body);
    if (!target) return sendJson(res, 400, { error: 'لازم يكون عضو بالمجتمع أولًا.' });
    if (target === lower(OWNER_USERNAME)) {
      return sendJson(res, 400, { error: 'مالك المنصة فوق الكل أصلًا 👑' });
    }
    if (target === g.ownerKey) {
      return sendJson(res, 400, { error: 'هاد صاحب القروب والمضيف الأول أصلًا 🎤' });
    }
    if (!Array.isArray(g.hosts)) g.hosts = [];
    const removing = g.hosts.includes(target);
    const canAppoint = isOwner || g.ownerKey === meLower;
    if (!canAppoint && !(removing && target === meLower)) {
      return sendJson(res, 403, { error: 'تعيين مضيف القروب لصاحب القروب بس 🎤' });
    }
    if (removing) {
      g.hosts = g.hosts.filter((m) => m !== target);
    } else {
      if (commBanned(c, target) || commGroupBanned(g, target)) {
        return sendJson(res, 400, { error: 'هالعضو محظور، فك حظره أولًا.' });
      }
      if (g.hosts.length >= 20) return sendJson(res, 400, { error: 'وصلت حد مضيفين القروب (٢٠).' });
      g.hosts.push(target);
    }
    // إذا المضيف موجود بالصوت هسه: صلاحيته تتحدث فورًا بلا ما يطلع ويرجع
    for (const peer of commVoicePeers(g.id)) {
      if (peer.key !== target) continue;
      if (!removing) {
        peer.canMic = true; peer.approver = true; peer.micRequested = false;
      } else if (commRankInfo(c, g, target).score < 200) {
        peer.canMic = false; peer.approver = false; peer.micRequested = false; peer.muted = true;
      }
    }
    if (target !== meLower) {
      commNotify(target, removing ? 'ℹ️' : '🎉', removing
        ? 'انشالت مضيفيتك من قروب «' + g.name + '»'
        : 'صرت 🎤 مضيف في قروب «' + g.name + '» 🎉');
    }
    saveState();
    commVoiceBroadcast(g.id);
    return sendJson(res, 200, { ok: true, removed: removing,
      rankLabel: removing ? '' : '🎤 مضيف',
      group: commGroupPublic(g, meLower), community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/group-transfer') {
    // استرجاع ملكية قروب: مالك المنصة بس ينقلها لصاحبها الحقيقي، مو بالاسم لحاله.
    if (!isOwner) return sendJson(res, 403, { error: 'نقل ملكية القروب لمالك المنصة بس 👑' });
    const g = comm.groups.find((x) => x.id === String(body.id || body.groupId || ''));
    if (!g) return sendJson(res, 404, { error: 'القروب غير موجود.' });
    const c = findComm(g.commId);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const target = commResolveMember(c, body);
    if (!target) return sendJson(res, 400, { error: 'لازم يكون عضو بالمجتمع أولًا.' });
    if (target === lower(OWNER_USERNAME)) {
      return sendJson(res, 400, { error: 'مالك المنصة فوق الكل أصلًا 👑' });
    }
    if (target === g.ownerKey) {
      return sendJson(res, 400, { error: 'هاد صاحب القروب أصلًا 🎤' });
    }
    g.hosts = (g.hosts || []).filter((m) => m !== target);
    g.ownerKey = target;
    g.owner = commMemberPublic(c, target).username;
    if (!c.members.includes(target)) c.members.push(target);
    commNotify(target, '🎤', 'صرت صاحب قروب «' + g.name + '» ومضيفه 🎉');
    saveState();
    return sendJson(res, 200, { ok: true, transferred: true,
      group: commGroupPublic(g, meLower), community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/group-cover') {
    const g = comm.groups.find((x) => x.id === String(body.id || ''));
    if (!g) return sendJson(res, 404, { error: 'القروب غير موجود.' });
    const gc = findComm(g.commId);
    if ((gc && commBanned(gc, meLower)) || commGroupBanned(g, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع/القروب 🚫' });
    }
    if (!isOwner && !commIsGroupHost(g, meLower)) {
      return sendJson(res, 403, { error: 'صورة واجهة القروب للمضيف أو مالك المنصة بس 🖼️' });
    }
    if (body.cover && !validCover(body.cover)) {
      return sendJson(res, 400, { error: 'صورة الواجهة كبيرة أو غير مدعومة.' });
    }
    if (commRateLimited(meLower, 'cover', 20, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'غيّرت الصورة كثير، جرّب بعد شوي.' });
    }
    g.cover = cleanCover(body.cover);
    saveState();
    const c = findComm(g.commId);
    return sendJson(res, 200, { ok: true, group: commGroupPublic(g, meLower),
      community: c ? commPublic(c, meLower) : null });
  }
  if (url.pathname === '/api/community/group-delete') {
    const g = comm.groups.find((x) => x.id === String(body.id || ''));
    if (!g) return sendJson(res, 404, { error: 'القروب غير موجود.' });
    const c = findComm(g.commId);
    if ((c && commBanned(c, meLower)) || commGroupBanned(g, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع/القروب 🚫' });
    }
    const allowed = isOwner || g.ownerKey === meLower ||
      (c && commRankInfo(c, null, meLower).score >= 250);
    if (!allowed) return sendJson(res, 403, { error: 'حذف القروب للمضيف أو القادة والمنسقين بس.' });
    comm.groups = comm.groups.filter((x) => x.id !== g.id);
    delete comm.chats[g.id]; delete comm.watch[g.id];
    for (const peer of commVoicePeers(g.id)) { try { peer.conn.close(1000, 'group-deleted'); } catch (e) {} }
    commVoiceRooms.delete(g.id);
    saveState();
    return sendJson(res, 200, { ok: true, community: c ? commPublic(c, meLower) : null });
  }
  if (url.pathname === '/api/community/frame') {
    if (me.isGuest) return sendJson(res, 401, { error: 'إطارات البروفايل تحتاج حسابًا مسجلًا وعملات 🖼️ سجّل مجانًا من فوق.' });
    const result = body.action === 'equip'
      ? equipFrameFor(me.username, body.frameId, isOwner)
      : buyFrameFor(me.username, body.frameId, isOwner);
    if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
    return sendJson(res, 200, result);
  }
  if (url.pathname === '/api/community/gift') {
    if (me.isGuest) return sendJson(res, 401, { error: 'الهدايا تحتاج حسابًا مسجلًا وعملات 🎁 سجّل مجانًا من فوق.' });
    const room = resolveRoom(body.commId);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!commAutoJoin(room.c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع.' });
    if (commGroupBanned(room.group, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هالقروب 🚫' });
    const gift = state.commerce.settings.gifts.find((g) => g.id === String(body.giftId || ''));
    if (!gift) return sendJson(res, 400, { error: 'الهدية غير موجودة.' });
    const toName = cleanText(body.toUsername, 64);
    if (!toName || lower(toName) === lower(me.username)) return sendJson(res, 400, { error: 'اختر شخصًا غيرك تهديه.' });
    const recipient = userRecord(toName);
    if (!recipient && lower(toName) !== lower(OWNER_USERNAME)) {
      return sendJson(res, 404, { error: 'هالشخص ما عنده حساب مسجل، الهدايا للحسابات المسجلة بس.' });
    }
    const sender = userRecord(me.username);
    const cost = isOwner ? 0 : Math.max(0, Math.floor(gift.cost || 0));
    if ((!sender && cost > 0) || (sender && Math.floor(sender.coins || 0) < cost)) {
      return sendJson(res, 402, { error: `رصيدك غير كافٍ: الهدية ${cost} عملة ورصيدك ${sender ? Math.floor(sender.coins || 0) : 0}. اشتري عملات من ملفك 🎁` });
    }
    if (sender) { sender.coins = Math.floor(sender.coins) - cost; ensureUserFields(sender).stats.giftsSent += 1; }
    const recipientCoins = recipient ? Math.floor(cost / 2) : 0;
    if (recipient) {
      ensureUserFields(recipient).stats.giftsReceived += 1;
      recipient.coins = Math.max(0, Math.floor(recipient.coins || 0)) + recipientCoins;
    }
    if (!comm.chats[room.roomId]) comm.chats[room.roomId] = [];
    comm.chats[room.roomId].push({ id: newId(), author: me.username, authorKey: meLower,
      text: `🎁 ${me.username} أهدى ${gift.icon} ${gift.name} إلى ${toName}`, at: Date.now(), likes: [] });
    if (comm.chats[room.roomId].length > 300) comm.chats[room.roomId] = comm.chats[room.roomId].slice(-300);
    addTransaction({ type: 'gift_sent', username: me.username, toUsername: toName,
      giftId: gift.id, coins: -cost, balance: sender ? sender.coins : 0, where: 'community' });
    commNotify(lower(toName), '🎁', me.username + ' أهداك ' + gift.icon + ' ' + gift.name);
    if (recipient) addTransaction({ type: 'gift_received', username: recipient.username,
      fromUsername: me.username, giftId: gift.id, coins: recipientCoins, balance: recipient.coins, where: 'community' });
    audit(me.username, 'gift.sent', { giftId: gift.id, to: toName, cost, where: 'community' });
    saveState();
    return sendJson(res, 200, { ok: true, balance: sender ? sender.coins : 0,
      message: `🎁 وصلت ${gift.icon} ${gift.name} إلى ${toName}` });
  }
  if (url.pathname === '/api/community/order-action') {
    if (!isOwner) return sendJson(res, 403, { error: 'تفعيل الطلبات للمالك بس 👑' });
    const order = state.commerce.orders[String(body.orderId || '')];
    if (!order) return sendJson(res, 404, { error: 'الطلب غير موجود.' });
    try {
      if (body.action === 'approve') activateOrder(order, me.username, 'paypal-manual');
      else if (body.action === 'reject') {
        if (order.status === 'activated') return sendJson(res, 400, { error: 'الطلب مفعّل أصلًا.' });
        order.status = 'rejected'; order.rejectedAt = Date.now();
        audit(me.username, 'order.rejected', { orderId: order.id }); saveState();
      } else return sendJson(res, 400, { error: 'إجراء غير معروف.' });
    } catch (err) { return sendJson(res, 400, { error: err.message }); }
    return sendJson(res, 200, { ok: true, order: publicOrder(order) });
  }
  if (url.pathname === '/api/community/ai') {
    // 🤖 مساعد مجتمعي: يرد بقواعد جاهزة عن البرنامج، بلا ربط حي خارجي
    const text = cleanText(body.text, 300);
    if (!text) return sendJson(res, 400, { error: 'اكتب سؤالك للمساعد 🤖' });
    if (commRateLimited(meLower, 'ai', 30, 60 * 1000)) {
      return sendJson(res, 429, { error: 'أسئلة كثيرة بسرعة، انتظر شوي 🤖' });
    }
    const r = commAiReply(text, me);
    return sendJson(res, 200, { ok: true, reply: r.reply, topic: r.topic,
      suggestions: COMM_AI_SUGGESTIONS });
  }
  if (url.pathname === '/api/community/chat-react') {
    const room = resolveRoom(body.commId);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commBanned(room.c, meLower) || commGroupBanned(room.group, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هالمجتمع/القروب 🚫' });
    }
    const msg = (comm.chats[room.roomId] || []).find((m) => m.id === String(body.messageId || ''));
    if (!msg) return sendJson(res, 404, { error: 'الرسالة غير موجودة.' });
    if (!Array.isArray(msg.likes)) msg.likes = [];
    if (msg.likes.includes(meLower)) msg.likes = msg.likes.filter((m) => m !== meLower);
    else msg.likes.push(meLower);
    saveState();
    return sendJson(res, 200, { ok: true, likes: msg.likes.length, likedByMe: msg.likes.includes(meLower) });
  }
  if (url.pathname === '/api/community/report') {
    if (commRateLimited(meLower, 'report', 10, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'بلاغات كثيرة، انتظر شوي.' });
    }
    const c = findComm(body.commId);
    comm.reports.push({ id: newId(), at: Date.now(), by: me.username,
      commId: c ? c.id : '', commName: c ? c.name : '',
      kind: cleanText(body.kind, 20) || 'post',
      targetId: cleanText(body.targetId, 80), text: cleanText(body.text, 300) });
    if (comm.reports.length > 200) comm.reports = comm.reports.slice(-200);
    saveState();
    return sendJson(res, 201, { ok: true });
  }
  if (url.pathname === '/api/community/nearby') {
    // أصدقاء بالقرب: اختياري وبإذن الموقع فقط. نخزّن منطقة تقريبية (~5كم)
    // ونرجّع نطاق مسافة فقط، بلا موقع دقيق وبلا إحداثيات لأي حدا.
    if (body.enabled === false) {
      delete comm.nearby[meLower];
      saveState();
      return sendJson(res, 200, { ok: true, enabled: false, people: [] });
    }
    const lat = Number(body.lat), lng = Number(body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return sendJson(res, 400, { error: 'ما وصلنا موقع تقريبي صحيح.' });
    }
    if (commRateLimited(meLower, 'nearby', 30, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'على مهلك، جرّب بعد شوي.' });
    }
    const coarse = (n) => Math.round(n * 20) / 20; // شبكة ~5كم
    comm.nearby[meLower] = { lat: coarse(lat), lng: coarse(lng), at: Date.now(),
      username: me.username, isGuest: Boolean(me.isGuest) };
    const rad = (d) => d * Math.PI / 180;
    const distKm = (a, b) => {
      const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
      const h = Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
      return 6371 * 2 * Math.asin(Math.sqrt(h));
    };
    const band = (km) => km < 5 ? 'قريب جدًا (أقل من ٥ كم)'
      : km < 15 ? 'قريب (٥–١٥ كم)' : km < 30 ? 'حوالي ١٥–٣٠ كم' : 'حوالي ٣٠–٥٠ كم';
    const now = Date.now();
    for (const [k, v] of Object.entries(comm.nearby)) {
      if (!v || now - (v.at || 0) > 7 * 24 * 60 * 60 * 1000) delete comm.nearby[k];
    }
    saveState();
    const mine = comm.nearby[meLower];
    const people = Object.entries(comm.nearby)
      .filter(([k]) => k !== meLower)
      .map(([k, v]) => ({ k, v, km: distKm(mine, v) }))
      .filter((x) => x.km <= 50)
      .sort((a, b) => a.km - b.km).slice(0, 50)
      .map(({ k, v, km }) => ({
        username: v.username || k, avatar: avatarOf(k), frame: frameOf(k), isGuest: Boolean(v.isGuest),
        isOwner: k === lower(OWNER_USERNAME), band: band(km),
        followedByMe: (comm.follows[k] || []).includes(meLower),
        canFollow: !me.isGuest && !v.isGuest,
      }));
    return sendJson(res, 200, { ok: true, enabled: true, people });
  }
  if (url.pathname === '/api/community/dm') {
    const text = cleanText(body.text, 500);
    if (!text) return sendJson(res, 400, { error: 'اكتب رسالتك.' });
    let thread = null; let targetKey = '';
    if (body.threadId && comm.dms[String(body.threadId)]) {
      thread = comm.dms[String(body.threadId)];
      if (thread.a !== meLower && thread.b !== meLower) {
        return sendJson(res, 403, { error: 'هالمحادثة مو إلك.' });
      }
      targetKey = thread.a === meLower ? thread.b : thread.a;
    } else {
      targetKey = commResolvePerson(body.ref, body.username);
      if (!targetKey) return sendJson(res, 404, { error: 'الشخص غير موجود.' });
      if (targetKey === meLower) return sendJson(res, 400, { error: 'ما تقدر تراسل نفسك.' });
    }
    if (!commAreFriends(meLower, targetKey)) {
      return sendJson(res, 403, { error: 'المراسلة الخاصة بس بين الأصدقاء 🤝 اطلب صداقته أولًا، وبس يقبل تقدرون تتراسلون خاص.', notFriend: true });
    }
    if (commDmBlocked(meLower, targetKey)) {
      return sendJson(res, 403, { error: '🚫 المراسلة محظورة بينكم.' });
    }
    if (commRateLimited(meLower, 'dm', 30, 60000)) {
      return sendJson(res, 429, { error: 'رسائل كثيرة بسرعة، استنى شوي.' });
    }
    if (!thread) thread = commDmGet(meLower, targetKey, true);
    const msg = { id: crypto.randomBytes(8).toString('hex'), fromKey: meLower,
      author: me.username, text, at: Date.now() };
    thread.messages.push(msg);
    thread.messages = thread.messages.slice(-200);
    commNotify(targetKey, '💬', me.username + ' بعتلك رسالة خاصة');
    thread.updatedAt = msg.at;
    thread.read = thread.read || {}; thread.read[meLower] = msg.at;
    saveState();
    return sendJson(res, 200, { ok: true, thread: commDmPublic(thread, meLower),
      message: { id: msg.id, author: msg.author, text: msg.text, at: msg.at, mine: true } });
  }
  if (url.pathname === '/api/community/dm-block') {
    let targetKey = '';
    if (body.threadId && comm.dms[String(body.threadId)]) {
      const t = comm.dms[String(body.threadId)];
      if (t.a !== meLower && t.b !== meLower) return sendJson(res, 403, { error: 'هالمحادثة مو إلك.' });
      targetKey = t.a === meLower ? t.b : t.a;
    } else targetKey = commResolvePerson(body.ref, body.username);
    if (!targetKey || targetKey === meLower) return sendJson(res, 400, { error: 'الشخص غير موجود.' });
    if (!Array.isArray(comm.dmBlocks[meLower])) comm.dmBlocks[meLower] = [];
    if (body.block) {
      if (!comm.dmBlocks[meLower].includes(targetKey)) comm.dmBlocks[meLower].push(targetKey);
    } else comm.dmBlocks[meLower] = comm.dmBlocks[meLower].filter((k) => k !== targetKey);
    saveState();
    return sendJson(res, 200, { ok: true, blocked: Boolean(body.block),
      message: body.block ? '🚫 انحظر، ما عاد يقدر يراسلك خاص.' : '✅ انفك الحظر.' });
  }
  if (url.pathname === '/api/community/follow') {
    const key = commResolvePerson(body.ref, body.username);
    const target = key ? commNameOf(key) : cleanText(body.username, 24);
    if (!key || key === meLower) return sendJson(res, 400, { error: 'ما تقدر تطلب صداقة نفسك.' });
    if (commDmBlocked(meLower, key)) return sendJson(res, 403, { error: '🚫 في حظر بينكم.' });
    if (!Array.isArray(comm.follows[key])) comm.follows[key] = [];
    let followedNow = false;
    if (comm.follows[key].includes(meLower)) {
      comm.follows[key] = comm.follows[key].filter((m) => m !== meLower);
    } else { comm.follows[key].push(meLower); followedNow = true; }
    if (followedNow) {
      commChallengeBump(meLower, me.username, 'follow');
      commNotify(key, '🤝', commAreFriends(meLower, key)
        ? me.username + ' قبل صداقتك، صرتوا أصدقاء 🤝'
        : me.username + ' طلب صداقتك، اقبل من ملفه 🤝');
    }
    saveState();
    const nowFriends = commAreFriends(meLower, key);
    return sendJson(res, 200, { ok: true, isFriend: nowFriends,
      message: nowFriends ? '🤝 صرتوا أصدقاء، تقدرون تتراسلون خاص هسه 💬'
        : (comm.follows[key] || []).includes(meLower)
          ? '📩 انبعت طلب الصداقة، بس يقبل تقدرون تتراسلون خاص.'
          : 'انلغت المتابعة.',
      profile: commProfile(target, meLower) });
  }
  if (url.pathname === '/api/community/story') {
    const text = cleanText(body.text, 120);
    let image = '';
    if (body.image) {
      if (typeof body.image !== 'string' || body.image.length > 300000 ||
          !/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(body.image)) {
        return sendJson(res, 400, { error: 'الصورة كبيرة أو غير مدعومة.' });
      }
      image = body.image;
    }
    if (!text && !image) return sendJson(res, 400, { error: 'اكتب شي بقصتك أو حط صورة ⏳' });
    if (commRateLimited(meLower, 'story', 5, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'قصص كثيرة بسرعة، انتظر شوي.' });
    }
    comm.stories = comm.stories.filter((x) => Date.now() - x.at < 864e5);
    comm.stories.push({ id: newId(), author: me.username, authorKey: meLower, text,
      icon: cleanText(body.icon, 8) || '🌟', image, likes: [], at: Date.now() });
    comm.stories = comm.stories.slice(-200);
    commAward(meLower, me.username, 3); commChallengeBump(meLower, me.username, 'story');
    saveState();
    return sendJson(res, 201, { ok: true, stories: commStoriesPublic(meLower) });
  }
  if (url.pathname === '/api/community/story-like') {
    const st = comm.stories.find((x) => x.id === String(body.storyId || ''));
    if (!st || Date.now() - st.at >= 864e5) return sendJson(res, 404, { error: 'القصة خلص وقتها ⏳' });
    if (st.likes.includes(meLower)) st.likes = st.likes.filter((m) => m !== meLower);
    else {
      st.likes.push(meLower);
      if (st.authorKey !== meLower) commNotify(st.authorKey, '❤️', me.username + ' عجبته قصتك');
    }
    saveState();
    return sendJson(res, 200, { ok: true, stories: commStoriesPublic(meLower) });
  }
  if (url.pathname === '/api/community/story-delete') {
    const st = comm.stories.find((x) => x.id === String(body.storyId || ''));
    if (!st) return sendJson(res, 404, { error: 'القصة غير موجودة.' });
    if (!isOwner && st.authorKey !== meLower) {
      return sendJson(res, 403, { error: 'حذف القصة لصاحبها بس.' });
    }
    comm.stories = comm.stories.filter((x) => x.id !== st.id);
    saveState();
    return sendJson(res, 200, { ok: true, stories: commStoriesPublic(meLower) });
  }
  if (url.pathname === '/api/community/notifs-read') {
    for (const n of comm.notifs[meLower] || []) n.read = true;
    saveState();
    return sendJson(res, 200, { ok: true, notifUnread: 0 });
  }
  return sendJson(res, 404, { error: 'غير موجود.' });
}

const EMBEDDED_ICONS = {
  '/icon-192.png': 'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAIAAADdvvtQAAADrUlEQVR4nO3cMW4UMRiG4Q1Kl4aOFomCnhKJi3ADTsQNuAgSJT0FB+AA9BQgEEIk2fnG9v/PPE+deEb2u17Dbubm7unzC2z1ZPUN0JuAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICI3K668LOPn1dd+qi+vXk1/6I3k59Ur5sJZpY0LyDpTDYno0lnIPXMN2fOZwSknlUmzPzwgNSz1uj5HxuQeioYugoDA1JPHePWYlRA6qlm0Ir4n2giQwKy/dQ0Yl3sQEQERGT/gLx/Vbb76tiBiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIyLLnRO/i3weR7vWnux1HXmL/x/zOmY77n2Gb3EPHkXe8jWu1fAt7cAo2z1HHkdfqF9AjJ3rDenQceblmAV01xYf/4Qo6BVTqpb985CI6BURBbQIqeHpdOHIdbQKiJgERERARAREREJE2AW3+qOjBX+w4ch1tAqKmTgFteF0+8lc6jlxEp4AuV07u4X+4gmYBXQq89EuNvFy/gC4HPRd3rOfS9xuJP3X84unyr7Tu+0Fb74DYwFdaKURARAREREBEBEREQEQERERARAREREBEBEREQEQERERARAREREBEBEREQEQERERARAREREBEBEREQEQERERARPYPqNEzjk9o99WxAxEREJEhAXkXq2nEutiBiIwKyCZUzaAVGbgDaaiOcWsx9i1MQxUMXYXhZyANrTV6/mccojW0yoSZn/SvMA3NN2fO939K6/08w3WCmS/X2QH99viSPn24G3on//P67fcl191syTa/LKDH+/ruy/yLvnj/cv5FO7pdfQPlSOcqPsr4i3quJaA/1LOBgH5RzzbOQNKJnH0HUk/o1AGpJ3fegNSzizOegaSzo9PtQOrZ17kCUs/uThSQekY4xRlIOuMcfwdSz1AHD0g9ox05IPVMcMwzkHSmOeAOpJ6ZjhaQeiY7VEDqme8gZyDprHKEHUg9C7UPSD1r9Q5IPct1PQNJp4iWO5B66ugXkHpKaRaQeqppcwaSTk09diD1lNXg8S5U1mMHoiwBEREQEQERERARAREREBEBEREQEQERERARAREREBEBEREQEQERERARAREREJEfNsbhNwXbhX8AAAAASUVORK5CYII=',
  '/icon-512.png': 'iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAALrklEQVR4nO3dPW5byxmAYSpwp0adWwEp0rsM4I1kB1nR3UE2YiCl+xRZgBeQPoUv7jUoiSKp8zNn3uepDXGGPOd7NTyw/fD49HwCoOcvey8AgH0IAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAER92nsB8/j87fveS4CKH1+/7L2EGTw8Pj3vvYajMvFhEHpwHwG4mbkPw1KCmwjAtcx9OBAluIYAvM/oh4OSgcsE4BKjHyYgA28RgNcZ/TAZGXjJ3wN4hekP83FfvyQA51wlMCt39xlfAf3JxQERvg76yQngd6Y/dLjffxKA08nVAD3u+pMAnFwHUOXerwfAFQBl8QmQDkD8swdO7TnQDUD5Uwd+lZ0G0QBkP2/gVc2ZUAxA85MGLgtOhmIAADgFAxCMPHCl2nxoBaD26QK3Sk2JUABSnytwt86sCAUAgF9VAtBJOvBxkYlRCQAAZxIBiMQcWFBhbiQCAMBL8wegkHFgDdNPj/kDAMCrBAAgavIATH+CA1Y19wyZPAAAvEUAAKJmDsDcZzdgGxNPkpkDAMAFAgAQJQAAUQIAEDVtACZ+bgNsbNZ5Mm0AALhMAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACDq094LYGc/vn65/Ac+f/u+zUq2Yb9nJtsvN3l4fHreew2rcFlf9u5ceOnQb6n9vuvQ+93AHW/p+ASgZZGL+EDvrf3e4UD73ZIAHImL+Mzil+/g77D9ftDg+93elAHwEDhhjWt35PvBfsf8mYxGAOa33p085oyw3/F/MoPwFdDMNruBB3m37Xclg+x3X1Pm0AlgWlteryPcG/Y7x2uxJQGY0/Z37L4zwn7ne0U2IAAT2ute9bpel2MRAIAoAZiNrybmfvXaflmVAExlhPuz9nDSfjkuAZjHOHfmNiux372MsxI+SAAAogRgEqP9Urb2eux3X6Oth/sIAECUAABECcAMxjyP1/6RMvvlcAQAIEoAAKIE4PBGPonX/qMS++VYBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIE4PA+f/u+9xLetMba7HccI6+NawgAQJQAAEQJwAzGPImvtyr7HcGYq+ImAgAQJQAAUQIwidHO42uvx373Ndp6uI8AAEQJwDzG+aVsm5XY717GWQkfJABTGeHO3HIN9ru9EdbAUgRgNvven9u/uv12Xp3FCQBAlABMaK9f07yu1+VYBGBOvpqY7xX3fXXTf0oCMC0PJ+d4rRHWMMJ+WcPD49Pz3mtYhUv2Dz++flnvhw/4Ptvvggbc715WfZ/34gQwP/9I2fg/+SNq+2VBApDgPyoZ82cupbZfluIroJZFjrEHem/t9w4H2u+WpvwKSACi7riaD/2W2u+7Dr3fDQjAkbiar/TuZT3ZO2m/Zybb73oE4Ehc1sCCpgyAh8AAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUQIAECUAAFECABAlAABRAgAQJQAAUdMG4MfXL3svAZjErPNk2gAAcJkAAEQJAECUAABEzRyAWZ/bAFuaeJLMHAAALhAAgKjJAzDx2Q3YwNwzZPIAAPAWAQCImj8Ac5/ggPVMPz3mDwAAr0oEYPqMA4srzI1EAAB4qRKAQsyBpUQmRiUAAJwJBSCSdOCDOrMiFIBT6XMF7pOaEq0AnGKfLnCT2nzIBQCAn4oBqEUeuEZwMhQDcEp+0sAFzZkQDcCp+nkDL2WnQTcAp/CnDvyhPAfSATi1P3sgPgHqATjlrwDIcu8LwOnkOoAed/1JAP7gaoAO9/tPD49Pz3uvYSyfv33fewnAWoz+XzkBnHN9wKzc3WcE4BWuEpiP+/olXwFd4usgmIDR/xYBeJ8MwEEZ/ZcJwLVkAA7E6L+GANxMCWBY5v5NBOB+SgCDMPfvIwCL2bIH//7X42avNZm//+N/ey+BBZj4ixCAQ/rvP/+z9xIO6a+//W3vJcBA/D0AKkx/OPNp7wXA6ox+eJUTAJMz/eEtAsDMTH+4QACYlukPl3kGwISMfriGEwCzMf3hSgLAVEx/uJ4AMA/TH27iGQAzMPrhDk4AHJ7pD/cRAI7N9Ie7CQAHZvrDR3gGwCEZ/fBxTgAcj+kPixAADsb0h6UIAEdi+sOCPAPgGIx+WJwTAAdg+sMaBIDRmf6wEgFgaKY/rEcAGJfpD6vyEJgRGf2wAScAhmP6wzYEgLGY/rAZAWAgpj9syTMAhmD0w/acANif6Q+7EAB2ZvrDXgSAPZn+sCPPANiH0Q+7cwJgB6Y/jEAA2JrpD4MQADZl+sM4PANgI0Y/jMYJgC2Y/jAgAWB1pj+MSQBYl+kPw/IMgLUY/TA4JwBWYfrD+ASA5Zn+cAgCwMJMfzgKAWBJpj8ciIfALMPoh8NxAmABpj8ckQDwUaY/HJQA8CGmPxyXZwDcyeiHo3MC4B6mP0xAALiZ6Q9zEABuY/rDNDwD4FpGP0zGCYCrmP4wHwHgfaY/TEkAeIfpD7PyDIA3Gf0wNycAXmf6w/QEgFeY/lAgAJwz/SHCMwD+ZPRDihMAvzP9oUYAOJ1Mf0gSAEx/iBKAOtMfsjwE7jL6Ic4JIMr0BwSgyPQHTgIQZPoDP3kGEGL0A79yAqgw/YEzApBg+gMvCcD8TH/gVZ4BzMzoBy5wApiW6Q9cJgBzMv2BdwnAhEx/4BqeAUzF6Aeu5wQwD9MfuIkATML0B24lADMw/YE7eAZwbEY/cDcngAMz/YGPEICjMv2BD3p4fHreew0A7MAJACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAov4PEsgqIkUnvbwAAAAASUVORK5CYII=',
};
/* ---------------- HTTP ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon',
};
function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), display-capture=(self)');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; " +
    "media-src 'self' blob: data: https:; connect-src 'self' ws: wss:; worker-src 'self'; manifest-src 'self'; " +
    "frame-src https://www.youtube-nocookie.com; " +
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
}
function sendJson(res, status, obj, extraHeaders) {
  securityHeaders(res);
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), ...(extraHeaders || {}) });
  res.end(body);
}
function readJsonBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new Error('too-large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('bad-json')); }
    });
    req.on('error', reject);
  });
}
/* آخر قيمة X-Forwarded-For هي التي يضيفها بروكسي Render نفسه،
 * والأولى يقدر العميل يزوّرها لتجاوز حد المحاولات. */
function clientIp(req) {
  const parts = String(req.headers['x-forwarded-for'] || '')
    .split(',').map((x) => x.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : (req.socket.remoteAddress || 'unknown');
}
const authAttempts = new Map();
function authRateLimited(ip) {
  const now = Date.now();
  const list = (authAttempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  authAttempts.set(ip, list);
  return list.length >= 20;
}
function noteAuthFailure(ip) {
  const list = authAttempts.get(ip) || [];
  list.push(Date.now());
  authAttempts.set(ip, list);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/healthz') {
      return sendJson(res, 200, {
        ok: true, rooms: Object.keys(state.rooms).length,
        users: Object.keys(state.users).length, ownerConfigured: Boolean(OWNER_PASSWORD),
        sfuConfigured: sfuConfigured(), mediaMode: mediaMode(), dbStatus,
      });
    }
    if (url.pathname === '/api/me') {
      const sess = sessionFromRequest(req);
      return sendJson(res, 200, {
        user: sess ? { username: sess.username, displayName: sess.displayName || sess.username, role: sess.role } : null,
        ownerConfigured: Boolean(OWNER_PASSWORD), registrationOpen: ALLOW_REGISTRATION,
        guestsOpen: ALLOW_GUESTS, categories: state.categories,
        mediaMode: mediaMode(),
      });
    }
    if (url.pathname === '/api/post-video' && req.method === 'POST') {
      const sess = sessionFromRequest(req);
      if (!sess || sess.role === 'guest') return sendJson(res, 403, { error: 'الفيديو يحتاج حسابًا مسجلًا.' });
      const mime = String(req.headers['content-type'] || '').split(';')[0].trim();
      if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(mime)) {
        return sendJson(res, 400, { error: 'صيغة الفيديو غير مدعومة. استخدم MP4.' });
      }
      const chunks = []; let size = 0;
      req.on('data', (chunk) => { size += chunk.length; if (size > 8 * 1024 * 1024) req.destroy(); else chunks.push(chunk); });
      req.on('end', () => {
        if (!chunks.length) return sendJson(res, 400, { error: 'الفيديو فارغ أو كبير. الحد ٨ ميغا.' });
        const id = newId();
        state.videos[id] = { mime, data: Buffer.concat(chunks).toString('base64'), at: Date.now() };
        const ids = Object.keys(state.videos).sort((a, b) => state.videos[a].at - state.videos[b].at);
        while (ids.length > 10) delete state.videos[ids.shift()];
        saveState();
        return sendJson(res, 201, { ok: true, videoId: id });
      });
      return;
    }
    if (url.pathname.startsWith('/api/video/') && req.method === 'GET') {
      const video = state.videos[url.pathname.slice('/api/video/'.length)];
      if (!video) { res.writeHead(404); return res.end(); }
      const buf = Buffer.from(video.data, 'base64');
      res.writeHead(200, { 'Content-Type': video.mime, 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=86400' });
      return res.end(buf);
    }
    if (url.pathname === '/api/avatar' && req.method === 'POST') {
      // صورة البروفايل: مسجل/مالك/زائر شات بالجلسة، أو زائر مجتمعي بهوية جهازه
      const sess = sessionFromRequest(req);
      let key = '';
      if (sess && sess.role !== 'guest') key = lower(sess.username);
      else if (sess && sess.role === 'guest') key = lower(sess.username);
      else {
        const gid = String(req.headers['x-guest-id'] || '').trim().toLowerCase();
        if (/^[a-z0-9-]{8,64}$/.test(gid)) key = 'guest:' + gid;
      }
      if (!key) return sendJson(res, 401, { error: 'ادخل أولًا حتى تحط صورة بروفايل.' });
      const body = await readJsonBody(req, 220 * 1024);
      if (!state.avatars || typeof state.avatars !== 'object') state.avatars = {};
      if (body.avatar === '' || body.avatar === null) {
        delete state.avatars[key];
      } else if (validAvatar(body.avatar)) {
        state.avatars[key] = body.avatar;
      } else {
        return sendJson(res, 400, { error: 'الصورة كبيرة أو غير مدعومة، جرّب صورة ثانية.' });
      }
      saveState();
      // حدّث الشات المفتوح فورًا: الحاضرون والمنشورات والملف
      try {
        for (const conn of connections) {
          if (lower(conn.account.username) === key) {
            conn.send({ type: 'avatar', avatar: avatarOf(key),
              profile: publicProfile(conn.account.username) });
          }
          if (conn.roomId && state.rooms[conn.roomId]) {
            conn.send({ type: 'room', room: roomSnapshot(conn, state.rooms[conn.roomId]) });
          }
        }
        broadcastPosts(); broadcastStories();
      } catch (e) { /* التحديث الفوري اختياري، الصورة محفوظة */ }
      return sendJson(res, 200, { ok: true, avatar: avatarOf(key) });
    }
    if (url.pathname === '/api/guest' && req.method === 'POST') {
      if (!ALLOW_GUESTS) return sendJson(res, 403, { error: 'دخول الزوار مغلق حاليًا من صاحب الشات.' });
      const ip = clientIp(req);
      if (authRateLimited(ip)) return sendJson(res, 429, { error: 'محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.' });
      const body = await readJsonBody(req);
      const displayName = cleanText(body.username || body.displayName, 24);
      if (!/^[\p{L}\p{N}_ .-]{2,24}$/u.test(displayName)) {
        return sendJson(res, 400, { error: 'اكتب اسمًا مستعارًا من حرفين إلى ٢٤ حرفًا.' });
      }
      if (lower(displayName) === lower(OWNER_USERNAME) || userRecord(displayName)) {
        return sendJson(res, 409, { error: 'هذا الاسم محجوز لحساب مسجل. اختر اسمًا آخر أو سجّل دخولك.' });
      }
      if (state.globalBans[lower(displayName)]) return sendJson(res, 403, { error: 'هذا الاسم محظور من المنصة.' });
      const username = `guest-${crypto.randomBytes(6).toString('hex')}`;
      const token = createSession(username, 'guest', displayName);
      return sendJson(res, 201, { ok: true, user: { username, displayName, role: 'guest' } },
        { 'Set-Cookie': sessionCookie(req, token) });
    }
    if ((url.pathname === '/api/register' || url.pathname === '/api/login') && req.method === 'POST') {
      const ip = clientIp(req);
      if (authRateLimited(ip)) return sendJson(res, 429, { error: 'محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.' });
      const body = await readJsonBody(req);
      const username = cleanText(body.username, 24);
      const password = typeof body.password === 'string' ? body.password : '';
      if (!validUsername(username)) return sendJson(res, 400, { error: 'اسم المستخدم من ٣ إلى ٢٤ حرفًا أو رقمًا، بدون مسافات.' });
      const key = lower(username);

      if (url.pathname === '/api/register') {
        if (!ALLOW_REGISTRATION) return sendJson(res, 403, { error: 'التسجيل مغلق حاليًا من صاحب الشات.' });
        if (key === lower(OWNER_USERNAME)) return sendJson(res, 403, { error: 'هذا الاسم محجوز لصاحب الشات.' });
        if (RESERVED_USER_KEYS.has(key)) return sendJson(res, 403, { error: 'هذا الاسم محجوز، اختر اسمًا آخر.' });
        if (password.length < 8) return sendJson(res, 400, { error: 'كلمة السر ٨ أحرف على الأقل.' });
        if (userRecord(key)) return sendJson(res, 409, { error: 'اسم المستخدم مستخدم من قبل.' });
        if (state.globalBans[key]) return sendJson(res, 403, { error: 'هذا الاسم محظور من المنصة.' });
        state.users[key] = ensureUserFields({ username, passHash: hashPassword(password), createdAt: Date.now(), coins: 0, vipUntil: 0 });
        noteAuthFailure(ip); // التسجيل الناجح ينحسب ضمن الحد، منعًا لسبام الحسابات
        saveState();
        const token = createSession(username, 'user');
        return sendJson(res, 201, { ok: true, user: { username, role: 'user' } }, { 'Set-Cookie': sessionCookie(req, token) });
      }

      // تسجيل الدخول: المالك أولًا، ثم المستخدمون
      if (key === lower(OWNER_USERNAME)) {
        if (!OWNER_PASSWORD) return sendJson(res, 503, { error: 'دخول مالك المنصة غير مضبوط على السيرفر بعد (OWNER_PASSWORD).' });
        if (!timingSafeEqualStr(password, OWNER_PASSWORD)) {
          noteAuthFailure(ip);
          return sendJson(res, 401, { error: 'اسم المستخدم أو كلمة السر غير صحيحة.' });
        }
        const token = createSession(OWNER_USERNAME, 'owner');
        return sendJson(res, 200, { ok: true, user: { username: OWNER_USERNAME, role: 'owner' } }, { 'Set-Cookie': sessionCookie(req, token) });
      }
      const account = userRecord(key);
      if (!account || !verifyPassword(password, account.passHash)) {
        noteAuthFailure(ip);
        return sendJson(res, 401, { error: 'اسم المستخدم أو كلمة السر غير صحيحة.' });
      }
      if (state.globalBans[key]) return sendJson(res, 403, { error: 'حسابك محظور من المنصة من صاحب الشات.' });
      const token = createSession(account.username, 'user');
      return sendJson(res, 200, { ok: true, user: { username: account.username, role: 'user' } }, { 'Set-Cookie': sessionCookie(req, token) });
    }
    if (url.pathname === '/api/commerce' && req.method === 'GET') {
      const sess = sessionFromRequest(req);
      return sendJson(res, 200, commercePublic(sess && sess.role !== 'guest' ? sess.username : null));
    }
    if (url.pathname === '/api/orders' && req.method === 'POST') {
      const sess = sessionFromRequest(req);
      if (!sess || sess.role === 'guest') return sendJson(res, 401, { error: 'الشراء يحتاج حسابًا مسجلًا، لا زائر.' });
      const body = await readJsonBody(req);
      const plan = state.commerce.settings.plans[String(body.planId || '')];
      if (!plan) return sendJson(res, 400, { error: 'الباقة غير موجودة.' });
      if (plan.type !== 'coins') return sendJson(res, 400, { error: 'كل شيء مجاني إلا باقات العملات للهدايا 🎁' });
      const order = {
        id: newId(), username: sess.username, planId: plan.id,
        planSnapshot: { ...plan }, amountCents: Math.max(0, Math.floor(plan.priceCents || 0)),
        currency: state.commerce.settings.currency || 'EUR',
        status: paymentConfigured() ? 'pending_payment' : 'pending_manual',
        provider: paymentConfigured() ? 'stripe' : 'manual', createdAt: Date.now(),
      };
      if (plan.type === 'premiumRoom' || plan.type === 'promotion') {
        if (body.roomId) {
          const room = state.rooms[String(body.roomId)];
          if (!room) return sendJson(res, 404, { error: 'الغرفة غير موجودة.' });
          if (sess.role !== 'owner' && lower(room.ownerUsername) !== lower(sess.username)) {
            return sendJson(res, 403, { error: 'تقدر ترقّي أو تروّج غرفتك فقط.' });
          }
          order.roomId = room.id;
        } else if (plan.type === 'premiumRoom' && body.newRoom) {
          const name = cleanText(body.newRoom.name, 48);
          if (!name) return sendJson(res, 400, { error: 'اكتب اسم الغرفة المميزة.' });
          const pw = typeof body.newRoom.password === 'string' ? body.newRoom.password : '';
          if (pw && pw.length < 4) return sendJson(res, 400, { error: 'كلمة سر الغرفة ٤ أحرف على الأقل.' });
          order.newRoom = {
            name, category: cleanCategory(body.newRoom.category),
            topic: cleanText(body.newRoom.topic, 160),
            capacity: cleanCapacity(body.newRoom.capacity, plan.capacity || 500),
            vipOnly: Boolean(body.newRoom.vipOnly),
          };
          order.roomPasswordHash = pw ? hashPassword(pw) : null;
        } else return sendJson(res, 400, { error: 'اختر غرفة أو اكتب بيانات غرفة مميزة جديدة.' });
      }
      state.commerce.orders[order.id] = order;
      audit(sess.username, 'order.created', { orderId: order.id, planId: order.planId, provider: order.provider });
      saveState();
      broadcastPresence();
      let checkoutUrl = null;
      if (paymentConfigured()) {
        try { checkoutUrl = await createStripeCheckout(req, order); saveState(); }
        catch (err) {
          return sendJson(res, 502, { error: err.message, order: publicOrder(order) });
        }
      }
      return sendJson(res, 201, {
        ok: true, order: publicOrder(order), checkoutUrl,
        manual: !paymentConfigured(),
        message: paymentConfigured() ? 'أكمل الدفع عند المزود، ويُفعَّل الطلب بعد تأكيد Webhook.'
          : `طلبك وصل للمالك ✅ ادفع ${(order.amountCents / 100).toFixed(2)} ${order.currency} عبر PayPal إلى ${state.commerce.settings.paypalEmail} واكتب برقم الطلب ${order.id} بملاحظة الدفع، والمالك يفعّل عملاتك يدويًا بعد وصول الدفع.`, 
      });
    }
    if (url.pathname === '/api/payments/stripe/webhook' && req.method === 'POST') {
      if (!STRIPE_WEBHOOK_SECRET) return sendJson(res, 503, { error: 'Webhook غير مضبوط.' });
      const raw = await readRawBody(req);
      const header = String(req.headers['stripe-signature'] || '');
      const parts = Object.fromEntries(header.split(',').map((part) => {
        const i = part.indexOf('='); return [part.slice(0, i), part.slice(i + 1)];
      }));
      const timestamp = Number(parts.t);
      if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300 || !parts.v1) {
        return sendJson(res, 400, { error: 'توقيع Webhook غير صالح.' });
      }
      const expected = crypto.createHmac('sha256', STRIPE_WEBHOOK_SECRET)
        .update(`${parts.t}.${raw.toString('utf8')}`).digest('hex');
      const given = Buffer.from(parts.v1, 'hex');
      const exp = Buffer.from(expected, 'hex');
      if (given.length !== exp.length || !crypto.timingSafeEqual(given, exp)) {
        return sendJson(res, 400, { error: 'توقيع Webhook غير صالح.' });
      }
      let event;
      try { event = JSON.parse(raw.toString('utf8')); } catch { return sendJson(res, 400, { error: 'حدث غير صالح.' }); }
      if (event.type === 'checkout.session.completed') {
        const session = event.data && event.data.object;
        const order = session && session.metadata && state.commerce.orders[session.metadata.orderId];
        if (!order) return sendJson(res, 404, { error: 'الطلب غير موجود.' });
        if (session.payment_status !== 'paid' || session.amount_total !== order.amountCents ||
            String(session.currency || '').toUpperCase() !== order.currency) {
          audit('stripe-webhook', 'order.payment_mismatch', { orderId: order.id });
          saveState();
          return sendJson(res, 400, { error: 'بيانات الدفع لا تطابق الطلب.' });
        }
        if (order.status !== 'activated') {
          order.status = 'paid';
          activateOrder(order, 'stripe-webhook', 'stripe');
        }
      }
      return sendJson(res, 200, { received: true });
    }
    if (url.pathname === '/api/livekit/token' && req.method === 'POST') {
      const sess = sessionFromRequest(req);
      if (!sess) return sendJson(res, 401, { error: 'سجّل دخولك أولًا.' });
      if (!sfuConfigured()) {
        return sendJson(res, 409, { error: 'وضع mesh مفعّل: الصوت/الفيديو بإشارات WebSocket على هذا السيرفر، ولا حاجة لرمز LiveKit.' });
      }
      const body = await readJsonBody(req);
      const room = state.rooms[String(body.roomId || '')];
      if (!room) return sendJson(res, 404, { error: 'الغرفة غير موجودة.' });
      const voice = room.voiceRooms.find((v) => v.id === String(body.voiceRoomId || ''));
      if (!voice) return sendJson(res, 404, { error: 'الغرفة الصوتية غير موجودة.' });
      const account = { username: sess.username, displayName: sess.displayName || sess.username, role: sess.role };
      const role = roomRole({ account }, room);
      if (room.bans[lower(sess.username)] && role !== 'owner') {
        return sendJson(res, 403, { error: 'أنت محظور من هذه الغرفة.' });
      }
      if (room.locked && !['owner', 'roomOwner', 'mod'].includes(role)) {
        return sendJson(res, 403, { error: 'الغرفة مقفلة حاليًا.' });
      }
      const myConns = [...connections].filter((c) =>
        lower(c.account.username) === lower(sess.username) && c.roomId === room.id);
      if (!myConns.length && role !== 'owner') {
        return sendJson(res, 403, { error: 'ادخل الغرفة أولًا ثم ادخل الصوت.' });
      }
      const muted = myConns.some((c) => c.mutedByAdmin);
      const micGranted = ['owner', 'roomOwner', 'mod'].includes(role) ||
        myConns.some((c) => c.voiceRoomId === voice.id && c.micGranted && !c.mutedByAdmin);
      const sfuRoom = sfuRoomName(room.id, voice.id);
      const token = livekitToken({
        identity: sess.username, name: sess.displayName || sess.username, ttlSec: LIVEKIT_TOKEN_TTL_SEC,
        metadata: JSON.stringify({ chatRoomId: room.id, voiceRoomId: voice.id, role }),
        video: {
          roomJoin: true, room: sfuRoom,
          canPublish: micGranted && !muted, canPublishData: false, canSubscribe: true,
          canPublishSources: micGranted && !muted ? ['microphone', 'camera'] : [],
          // لا roomAdmin ولا roomCreate في رمز المتصفح أبدًا
        },
      });
      const proto = isSecureRequest(req) ? 'wss' : 'ws';
      const publicUrl = LIVEKIT_PUBLIC_URL || `${proto}://${req.headers.host}/livekit`;
      return sendJson(res, 200, { ok: true, url: publicUrl, token, room: sfuRoom, identity: sess.username, muted, micGranted });
    }
    if (url.pathname === '/api/logout' && req.method === 'POST') {
      const cookie = req.headers.cookie || '';
      const match = cookie.match(/(?:^|;\s*)session=([a-f0-9]{64})/);
      if (match) { delete state.sessions[sha256(match[1])]; saveState(); }
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
    }
    if (url.pathname.startsWith('/api/community')) {
      return await handleCommunityApi(req, res, url);
    }
    if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'غير موجود.' });

    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    if (EMBEDDED_ICONS[rel]) {
      securityHeaders(res);
      const buf = Buffer.from(EMBEDDED_ICONS[rel], 'base64');
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400' });
      return res.end(buf);
    }
    const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!filePath.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      securityHeaders(res);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('غير موجود');
    }
    securityHeaders(res);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': (ext === '.html' || rel.startsWith('/videos.'))
        ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    if (!res.headersSent) sendJson(res, 400, { error: 'طلب غير صالح.' });
  }
});

/* ---------------- WebSocket (تنفيذ مدمج، بلا مكتبات) ---------------- */
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function encodeFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
  let header;
  if (data.length < 126) { header = Buffer.alloc(2); header[1] = data.length; }
  else if (data.length < 65536) { header = Buffer.alloc(4); header[1] = 126; header.writeUInt16BE(data.length, 2); }
  else { header = Buffer.alloc(10); header[1] = 127; header.writeBigUInt64BE(BigInt(data.length), 2); }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, data]);
}
class WsConnection {
  constructor(socket, account) {
    this.socket = socket;
    this.account = account; // {username, displayName, role: 'owner'|'user'|'guest'}
    this.id = newId();
    this.roomId = null;
    this.isOwner = account.role === 'owner';
    this.voiceRoomId = null;
    this.mic = false; this.cam = false; this.mutedByAdmin = false;
    this.handRaised = false; this.handRaisedAt = 0; this.micGranted = false;
    this.nearby = null; // موقع تقريبي بالذاكرة فقط عند تفعيل أصدقاء بالقرب
    this.msgTimes = [];
    this.signalTimes = [];
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.alive = true;
    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('close', () => this.onClose());
    socket.on('error', () => this.onClose());
  }
  send(obj) {
    if (this.socket.destroyed) return;
    try { this.socket.write(encodeFrame(0x1, JSON.stringify(obj))); } catch { /* ignore */ }
  }
  ping() {
    if (this.socket.destroyed) return;
    try { this.socket.write(encodeFrame(0x9, '')); } catch { /* ignore */ }
  }
  close(code = 1000, reason = '') {
    if (this.socket.destroyed) return;
    const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
    payload.writeUInt16BE(code, 0);
    payload.write(reason, 2);
    try { this.socket.write(encodeFrame(0x8, payload)); } catch { /* ignore */ }
    this.socket.end();
    this.onClose();
  }
  onClose() {
    if (this.closed) return;
    this.closed = true;
    if (this.kind === 'community') handleCommunityVoiceDisconnect(this);
    else handleDisconnect(this);
  }
  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      if (this.buffer.length < 2) return;
      const b0 = this.buffer[0]; const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let length = b1 & 0x7f; let offset = 2;
      if (length === 126) {
        if (this.buffer.length < offset + 2) return;
        length = this.buffer.readUInt16BE(offset); offset += 2;
      } else if (length === 127) {
        if (this.buffer.length < offset + 8) return;
        const big = this.buffer.readBigUInt64BE(offset);
        if (big > BigInt(MAX_WS_PAYLOAD)) return this.close(1009, 'too large');
        length = Number(big); offset += 8;
      }
      if (length > MAX_WS_PAYLOAD) return this.close(1009, 'too large');
      let maskKey = null;
      if (masked) {
        if (this.buffer.length < offset + 4) return;
        maskKey = this.buffer.subarray(offset, offset + 4); offset += 4;
      }
      if (this.buffer.length < offset + length) return;
      let payload = this.buffer.subarray(offset, offset + length);
      this.buffer = this.buffer.subarray(offset + length);
      if (masked) {
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
      }
      this.alive = true;
      if (opcode === 0x8) return this.close(1000);
      if (opcode === 0x9) { try { this.socket.write(encodeFrame(0xA, payload)); } catch { /* ignore */ } continue; }
      if (opcode === 0xA) continue;
      if (opcode === 0x1 || opcode === 0x0) {
        this.fragments.push(payload);
        if (this.fragments.reduce((n, f) => n + f.length, 0) > MAX_WS_PAYLOAD) return this.close(1009, 'too large');
        if (!fin) continue;
        const text = Buffer.concat(this.fragments).toString('utf8');
        this.fragments = [];
        let msg;
        try { msg = JSON.parse(text); } catch { this.send({ type: 'error', error: 'رسالة غير صالحة.' }); continue; }
        try {
          if (this.kind === 'community') handleCommunityVoiceMessage(this, msg);
          else handleMessage(this, msg);
        }
        catch (err) { console.error('خطأ في معالجة رسالة:', err); this.send({ type: 'error', error: 'حدث خطأ في السيرفر.' }); }
      }
    }
  }
}

const connections = new Set();
const randomCallQueue = [];
const randomVoiceQueue = [];
const pendingNearbyCalls = new Map();
const NEARBY_CALL_COST = 20;
const nearbyCostFor = (username) => (isVip(username) ? 10 : NEARBY_CALL_COST);
function handleCommunityVoiceDisconnect(conn) {
  const room = commVoiceRooms.get(conn.commId);
  if (room && room.get(conn.id) && room.get(conn.id).conn === conn) {
    room.delete(conn.id);
    if (!room.size) commVoiceRooms.delete(conn.commId);
    else commVoiceBroadcast(conn.commId);
  }
}
function handleCommunityVoiceMessage(conn, msg) {
  if (!msg || typeof msg.type !== 'string') return;
  const room = commVoiceRooms.get(conn.commId);
  const me = room && room.get(conn.id);
  if (!me) return;
  if (msg.type === 'voiceMute') {
    // بلا قبول ما يفتح المايك مهما بعت العميل
    me.muted = (me.canMic && !me.modMuted) ? Boolean(msg.muted) : true;
    commVoiceBroadcast(conn.commId);
    return;
  }
  if (msg.type === 'voiceMicRequest') {
    if (!me.canMic && !me.micRequested) {
      me.micRequested = true;
      me.muted = true;
      commVoiceBroadcast(conn.commId);
    }
    return;
  }
  if (msg.type === 'voiceMicCancel') {
    if (me.micRequested) { me.micRequested = false; commVoiceBroadcast(conn.commId); }
    return;
  }
  if (['voiceMicApprove', 'voiceMicReject', 'voiceMicRevoke'].includes(msg.type)) {
    // القبول والرفض وسحب المايك للمضيف والمنسقين والقادة بس
    if (!commCanApproveMic(conn.commId, me.key)) return;
    const target = room.get(String(msg.peerId || ''));
    if (!target || target.id === me.id) return;
    if (msg.type === 'voiceMicApprove') {
      // إعطاء المايك حتى لو ما طلب — بس ما يفك كتم مشرف لمن رتبته أعلى منه أو تساويه
      if (target.modMuted) {
        const roomInfo = commVoiceRoomOf(conn.commId);
        if (roomInfo && commRank(roomInfo.c, roomInfo.group, target.key) >=
            commRank(roomInfo.c, roomInfo.group, me.key)) return;
      }
      target.canMic = true; target.micRequested = false; target.muted = false; target.modMuted = false;
      target.conn.send({ type: 'voiceMicApproved', commId: conn.commId, by: me.username });
    } else if (msg.type === 'voiceMicReject') {
      if (!target.micRequested) return;
      target.micRequested = false; target.muted = true;
      target.conn.send({ type: 'voiceMicRejected', commId: conn.commId, by: me.username });
    } else {
      if (!target.canMic || target.approver) return;
      target.canMic = false; target.micRequested = false; target.muted = true;
      target.conn.send({ type: 'voiceMicRevoked', commId: conn.commId, by: me.username });
    }
    commVoiceBroadcast(conn.commId);
    return;
  }
  if (['voiceModMute', 'voiceModUnmute', 'voiceModKick', 'voiceModBan'].includes(msg.type)) {
    // كتم وطرد وحظر: المضيف والمنسقون والقادة، حسب الرتبة والرقم
    const roomInfo = commVoiceRoomOf(conn.commId);
    if (!roomInfo) return;
    const myRank = commRank(roomInfo.c, roomInfo.group, me.key);
    if (myRank < 200) return;
    const target = room.get(String(msg.peerId || ''));
    if (!target || target.id === me.id) return;
    if (commRank(roomInfo.c, roomInfo.group, target.key) >= myRank) return;
    const comm = ensureCommunity();
    if (msg.type === 'voiceModMute') {
      target.modMuted = true; target.muted = true;
      target.conn.send({ type: 'voiceMutedByMod', commId: conn.commId, by: me.username });
      commVoiceBroadcast(conn.commId);
    } else if (msg.type === 'voiceModUnmute') {
      target.modMuted = false;
      if (target.canMic) target.muted = false;
      target.conn.send({ type: 'voiceUnmutedByMod', commId: conn.commId, by: me.username });
      commVoiceBroadcast(conn.commId);
    } else if (msg.type === 'voiceModKick') {
      target.conn.send({ type: 'voiceKicked', commId: conn.commId, by: me.username });
      try { target.conn.close(1000, 'kicked'); } catch (e) {}
    } else {
      // الحظر: المنسق/القائد يحظر من المجتمع كله، والمضيف من قروبه بس
      if (myRank >= 250) {
        const c = roomInfo.c;
        if (!Array.isArray(c.bans)) c.bans = [];
        if (!c.bans.includes(target.key)) c.bans.push(target.key);
        c.members = c.members.filter((m) => m !== target.key);
        commStripRanks(c, target.key);
        commStripGroupHosts(c, target.key);
        target.conn.send({ type: 'voiceBanned', commId: conn.commId, by: me.username, scope: 'community' });
        for (const rid of [c.id, ...comm.groups.filter((g) => g.commId === c.id).map((g) => g.id)]) {
          for (const peer of commVoicePeers(rid)) {
            if (peer.key === target.key) { try { peer.conn.close(1000, 'banned'); } catch (e) {} }
          }
        }
      } else if (roomInfo.group) {
        const g = roomInfo.group;
        if (!Array.isArray(g.bans)) g.bans = [];
        if (!g.bans.includes(target.key)) g.bans.push(target.key);
        if (Array.isArray(g.hosts)) g.hosts = g.hosts.filter((m) => m !== target.key);
        target.conn.send({ type: 'voiceBanned', commId: conn.commId, by: me.username, scope: 'group' });
        try { target.conn.close(1000, 'banned'); } catch (e) {}
      }
      saveState();
    }
    return;
  }
  if (msg.type === 'voiceCamera') {
    me.camera = Boolean(msg.camera);
    commVoiceBroadcast(conn.commId);
    return;
  }
  if (msg.type === 'voiceLeave') { conn.close(1000, 'voice-leave'); return; }
  if (msg.type === 'voiceSignal') {
    const target = room.get(String(msg.to || ''));
    const signal = msg.signal;
    if (!target || target.conn === conn || !signal || typeof signal !== 'object' ||
        !['offer', 'answer', 'ice'].includes(signal.kind)) return;
    if ((signal.kind === 'offer' || signal.kind === 'answer') &&
        (typeof signal.sdp !== 'string' || signal.sdp.length > 65536)) return;
    if (signal.kind === 'ice' && signal.candidate != null &&
        (typeof signal.candidate !== 'object' ||
         JSON.stringify(signal.candidate).length > 4096)) return;
    const now = Date.now();
    conn.signalTimes = conn.signalTimes.filter((t) => now - t < 10000);
    if (conn.signalTimes.length >= 240) return;
    conn.signalTimes.push(now);
    target.conn.send({
      type: 'voiceSignal', commId: conn.commId, from: conn.id,
      fromUsername: me.username,
      signal: { kind: signal.kind, sdp: signal.sdp, candidate: signal.candidate },
    });
  }
}
server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/ws-community') {
    const token = url.searchParams.get('token') || '';
    const grant = commVoiceTokens.get(token);
    commVoiceTokens.delete(token);
    if (!grant || grant.expires < Date.now()) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return;
    }
    const comm = ensureCommunity();
    // grant.commId قد يكون مجتمعًا أو قروبًا بقلبه — الصوت يعمل بالاثنين
    const grp = (comm.groups || []).find((g) => g.id === grant.commId);
    const c = comm.communities.find((x) => x.id === (grp ? grp.commId : grant.commId));
    if (!c) { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); socket.destroy(); return; }
    const voiceRoomId = grp ? grp.id : c.id;
    if (commBanned(c, grant.key) || commGroupBanned(grp, grant.key)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return;
    }
    if (commVoicePeers(voiceRoomId).length >= COMM_VOICE_LIMIT) {
      socket.write('HTTP/1.1 409 Conflict\r\n\r\n'); socket.destroy(); return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const conn = new WsConnection(socket, {
      username: grant.username, displayName: grant.username, role: grant.role,
    });
    conn.kind = 'community';
    conn.commId = voiceRoomId;
    if (!commVoiceRooms.has(voiceRoomId)) commVoiceRooms.set(voiceRoomId, new Map());
    const existing = commVoicePeers(voiceRoomId).map(commVoicePublic);
    const micDirect = commCanWatch(c, grp || null, grant.key);
    commVoiceRooms.get(voiceRoomId).set(conn.id, {
      id: conn.id, username: grant.username, role: grant.role,
      isGuest: grant.isGuest, key: grant.key,
      // المضيف والمنسقون والقادة مايكهم مباشر، والعضو يدخل طالب مايك ومكتوم
      canMic: micDirect, approver: micDirect, micRequested: !micDirect,
      muted: !micDirect, camera: false, joinedAt: Date.now(), conn, commId: voiceRoomId,
    });
    const ice = iceServers();
    conn.send({
      type: 'voiceHello', commId: voiceRoomId, selfId: conn.id,
      username: grant.username, role: grant.role, isGuest: grant.isGuest,
      peers: existing, limit: COMM_VOICE_LIMIT,
      canMic: micDirect, approver: micDirect, micRequested: !micDirect,
      iceServers: ice.length ? ice : [{ urls: ['stun:stun.l.google.com:19302'] }],
    });
    commVoiceBroadcast(voiceRoomId);
    return;
  }
  if (url.pathname !== '/ws') { socket.destroy(); return; }
  const sess = sessionFromRequest(req);
  if (!sess) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const conn = new WsConnection(socket, { username: sess.username, displayName: sess.displayName || sess.username, role: sess.role });
  connections.add(conn);
  state.analytics.peakOnline = Math.max(state.analytics.peakOnline || 0, connections.size);
  conn.send({
    type: 'hello',
    self: { id: conn.id, username: conn.account.username, displayName: conn.account.displayName, role: conn.account.role, avatar: avatarOf(lower(conn.account.username)), frame: frameOf(lower(conn.account.username)) },
    rooms: roomSummaries(), categories: state.categories, posts: publicPosts(), stories: publicStories(),
    commerce: commercePublic(conn.account.role === 'guest' ? null : conn.account.username),
    profile: publicProfile(conn.account.username),
    notifications: (ensureUserFields(userRecord(conn.account.username)) || { notifications: [] }).notifications.slice(-30),
    sfuConfigured: sfuConfigured(),
    mediaMode: mediaMode(),
    iceServers: mediaMode() === 'mesh' ? iceServers() : [],
    meshVoiceLimit: MESH_VOICE_LIMIT,
  });
  if (conn.account.role === 'owner') conn.send(dashboardMessage());
  broadcastPresence();
});
setInterval(() => {
  for (const conn of [...connections]) {
    if (!conn.alive) { conn.close(1001, 'timeout'); continue; }
    conn.alive = false;
    conn.ping();
  }
}, 30000).unref();

/* ---------------- منطق المنصة والغرف ----------------
 * مالك المنصة (role=owner) مشرف عام فوق كل الغرف.
 * منشئ الغرفة مشرف غرفته فقط، والمشرف المعيّن تابع لهما. */
function isPlatformOwner(conn) { return conn.account.role === 'owner'; }
function roomRole(conn, room) {
  if (isPlatformOwner(conn)) return 'owner';
  if (lower(room.ownerUsername) === lower(conn.account.username)) return 'roomOwner';
  if (room.mods[lower(conn.account.username)]) return 'mod';
  return conn.account.role === 'guest' ? 'guest' : 'member';
}
const displayNameOf = (conn) => conn.account.displayName || conn.account.username;
function canModerate(conn, room) { return ['owner', 'roomOwner', 'mod'].includes(roomRole(conn, room)); }
function canAdminRoom(conn, room) { return ['owner', 'roomOwner'].includes(roomRole(conn, room)); }

function roomMembers(roomId) {
  return [...connections].filter((c) => c.roomId === roomId);
}
function micQueueOf(roomId, voiceRoomId) {
  return roomMembers(roomId)
    .filter((c) => c.handRaised && (!voiceRoomId || c.voiceRoomId === voiceRoomId))
    .sort((a, b) => Number(isVip(b.account.username)) - Number(isVip(a.account.username)) ||
      a.handRaisedAt - b.handRaisedAt);
}
function publicMember(conn, room) {
  const queue = conn.handRaised ? micQueueOf(room.id, conn.voiceRoomId) : [];
  return {
    id: conn.id, username: conn.account.username, displayName: displayNameOf(conn), avatar: avatarOf(lower(conn.account.username)), frame: frameOf(lower(conn.account.username)),
    role: roomRole(conn, room), modRank: room.modRanks[lower(conn.account.username)] || '', platformRole: conn.account.role, vip: isVip(conn.account.username),
    level: levelOf(userRecord(conn.account.username)),
    frame: frameOf(lower(conn.account.username)),
    achievements: achievementsOf(userRecord(conn.account.username)),
    voiceRoomId: conn.voiceRoomId, mic: conn.mic, cam: conn.cam,
    mutedByAdmin: conn.mutedByAdmin, micGranted: conn.micGranted,
    handRaised: conn.handRaised,
    queuePosition: conn.handRaised ? queue.findIndex((c) => c.id === conn.id) + 1 : 0,
  };
}
function roomSummary(room) {
  refreshExpiries();
  const members = roomMembers(room.id);
  const speakers = members.filter((c) => c.voiceRoomId && c.micGranted);
  return {
    id: room.id, name: room.name, ownerUsername: room.ownerUsername, locked: room.locked,
    category: room.category, topic: room.topic, featured: room.featured,
    premium: room.premiumUntil > Date.now(), premiumUntil: room.premiumUntil || 0, expiresAt: room.expiresAt || 0,
    promoted: room.promotedUntil > Date.now(), promotedUntil: room.promotedUntil || 0,
    vipOnly: Boolean(room.vipOnly),
    hasPassword: Boolean(room.passwordHash), capacity: room.capacity,
    memberCount: members.length, speakerCount: speakers.length,
    listenerCount: members.filter((c) => c.voiceRoomId && !c.micGranted).length,
    queueCount: members.filter((c) => c.handRaised).length,
    status: room.locked ? 'locked' : members.length >= room.capacity ? 'full' : 'open',
    channelCount: room.channels.length, voiceCount: room.voiceRooms.length, live: room.live && room.live.hostName ? { hostName: room.live.hostName, hearts: room.live.hearts || 0 } : null,
    createdAt: room.createdAt,
  };
}
function roomSummaries() {
  refreshExpiries(); // قبل التجميع حتى لا تظهر غرفة منتهية حُذفت أثناء الـ map
  return Object.values(state.rooms)
    .sort((a, b) => Number(b.promotedUntil > Date.now()) - Number(a.promotedUntil > Date.now()) ||
      Number(b.featured) - Number(a.featured) ||
      roomMembers(b.id).length - roomMembers(a.id).length || a.createdAt - b.createdAt)
    .map(roomSummary);
}
function roomSnapshot(conn, room) {
  const snap = {
    id: room.id, name: room.name, ownerUsername: room.ownerUsername, locked: room.locked,
    category: room.category, topic: room.topic, featured: room.featured,
    premium: room.premiumUntil > Date.now(), premiumUntil: room.premiumUntil || 0, expiresAt: room.expiresAt || 0,
    promoted: room.promotedUntil > Date.now(), promotedUntil: room.promotedUntil || 0,
    vipOnly: Boolean(room.vipOnly),
    hasPassword: Boolean(room.passwordHash), capacity: room.capacity,
    selfRole: roomRole(conn, room),
    channels: room.channels.map((c) => ({ id: c.id, name: c.name, messages: c.messages.slice(-100).map((m) => ({ ...m, authorAvatar: avatarOf(lower(m.authorId || m.authorUsername)), authorFrame: frameOf(lower(m.authorId || m.authorUsername)) })) })),
    voiceRooms: room.voiceRooms,
    pinned: room.pinned,
    users: roomMembers(room.id).map((c) => publicMember(c, room)),
    micQueue: micQueueOf(room.id).map((c) => ({
      id: c.id, username: c.account.username, displayName: displayNameOf(c),
      voiceRoomId: c.voiceRoomId, at: c.handRaisedAt,
    })),
    speakers: roomMembers(room.id).filter((c) => c.voiceRoomId && c.micGranted)
      .map((c) => publicMember(c, room)),
    listeners: roomMembers(room.id).filter((c) => c.voiceRoomId && !c.micGranted)
      .map((c) => publicMember(c, room)),
    safeMode: Boolean(room.safeMode), privateEnabled: Boolean(room.privateEnabled), events: room.events || [],
    poll: room.poll ? {
      id: room.poll.id, question: room.poll.question, options: room.poll.options,
      counts: room.poll.options.map((_, i) =>
        Object.values(room.poll.votes || {}).filter((v) => v === i).length),
      myVote: room.poll.votes ? room.poll.votes[lower(conn.account.username)] : undefined,
      closed: Boolean(room.poll.closed), createdBy: room.poll.createdBy,
    } : null,
    quiz: room.quiz ? {
      id: room.quiz.id, question: room.quiz.question, options: room.quiz.options,
      closed: Boolean(room.quiz.closed),
      correctIndex: room.quiz.closed ? room.quiz.correctIndex : undefined,
      answered: Boolean(room.quiz.answers && room.quiz.answers[lower(conn.account.username)] !== undefined),
      createdBy: room.quiz.createdBy,
    } : null,
    quizLeaderboard: Object.entries(room.quizScores || {})
      .map(([username, points]) => ({ username, points }))
      .sort((a, b) => b.points - a.points).slice(0, 20),
    nowPlaying: room.nowPlaying || null, live: room.live || null,
  };
  if (canModerate(conn, room)) {
    snap.analytics = {
      joins: room.stats.joins, messages: room.stats.messages, peak: room.stats.peak,
      uniqueVisitors: Object.keys(room.stats.visitors || {}).length,
      gifts: room.stats.gifts, tipsCoins: room.stats.tipsCoins,
    };
    snap.reports = state.reports.filter((r) => r.roomId === room.id && r.status === 'open').slice(-50);
  }
  if (canModerate(conn, room)) {
    snap.mods = Object.values(room.mods);
    snap.bans = Object.values(room.bans);
  }
  return snap;
}
function dashboardMessage() {
  return {
    type: 'dashboard',
    rooms: roomSummaries(),
    online: [...connections].map((c) => ({
      id: c.id, username: c.account.username, displayName: displayNameOf(c), platformRole: c.account.role,
      roomId: c.roomId, roomName: c.roomId && state.rooms[c.roomId] ? state.rooms[c.roomId].name : null,
    })),
    globalBans: Object.values(state.globalBans),
    pendingRooms: state.pendingRooms.map(({ passwordHash, ...r }) => r),
    registeredUsers: Object.values(state.users).map((u) => u.username),
    commerce: commerceDashboard(),
    analytics: {
      joins: state.analytics.joins, messages: state.analytics.messages,
      peakOnline: state.analytics.peakOnline,
      days: Object.entries(state.analytics.days || {}).slice(-14)
        .map(([day, d]) => ({ day, joins: d.joins, messages: d.messages, users: Object.keys(d.users || {}).length })),
      topRooms: Object.values(state.rooms).map((r) => ({
        id: r.id, name: r.name, ownerUsername: r.ownerUsername, joins: r.stats.joins,
        messages: r.stats.messages, peak: r.stats.peak, gifts: r.stats.gifts, tipsCoins: r.stats.tipsCoins,
      })).sort((a, b) => b.joins - a.joins).slice(0, 10),
      topHosts: Object.values(state.users).map((u) => {
        ensureUserFields(u);
        return { username: u.username, followers: u.followers.length, points: u.points,
          earningsCoins: u.earningsCoins, tipsReceived: u.stats.tipsReceived };
      }).sort((a, b) => b.earningsCoins - a.earningsCoins).slice(0, 10),
    },
    safety: state.safety,
    reports: state.reports.filter((r) => r.status === 'open').slice(-100),
    moderationLog: state.moderationLog.slice(-100).reverse(),
  };
}
function broadcastRooms() {
  const msg = { type: 'rooms', rooms: roomSummaries(), categories: state.categories, settings: state.commerce.settings, market: state.market || [], topUsers: Object.values(state.users).sort((x,y)=>(y.points||0)-(x.points||0)).slice(0,10).map((u)=>({name:u.displayName||u.username, avatar:avatarOf(lower(u.username)), frame:frameOf(lower(u.username)), level:levelOf(u), points:u.points||0})) };
  for (const conn of connections) conn.send(msg);
}
function publicPosts() {
  return state.posts.slice(-50).reverse().map((post) => ({
    ...post, authorAvatar: avatarOf(lower(post.authorUsername)), authorFrame: frameOf(lower(post.authorUsername)),
    comments: (post.comments || []).map((cm) => ({
      ...cm, authorAvatar: avatarOf(lower(cm.authorUsername || cm.authorDisplayName)),
      authorFrame: frameOf(lower(cm.authorUsername || cm.authorDisplayName)) })),
  }));
}
function publicStories() {
  pruneStories();
  return state.stories.slice(-50).reverse().map((story) => ({
    ...story, authorAvatar: avatarOf(lower(story.authorUsername)), authorFrame: frameOf(lower(story.authorUsername)) }));
}
function broadcastPosts() {
  const msg = { type: 'posts', posts: publicPosts() };
  for (const conn of connections) conn.send(msg);
}
const STORY_TTL = 24 * 60 * 60 * 1000;
function pruneStories() {
  const now = Date.now();
  const before = (state.stories || []).length;
  state.stories = (state.stories || []).filter((x) => x && now - (Number(x.at) || 0) < STORY_TTL).slice(-200);
  return state.stories.length !== before;
}
function broadcastStories() {
  const msg = { type: 'stories', stories: publicStories() };
  for (const conn of connections) conn.send(msg);
}
function broadcastPresence() {
  broadcastRooms();
  for (const conn of connections) {
    if (isPlatformOwner(conn)) conn.send(dashboardMessage());
  }
}
function broadcastRoom(room) {
  for (const conn of roomMembers(room.id)) conn.send({ type: 'room', room: roomSnapshot(conn, room) });
  broadcastPresence();
}
function fail(conn, error) { conn.send({ type: 'error', error }); }
const sendError = fail; // اسم مستخدم في setWelcome/marketCreate
function connsOfUsername(username) {
  return [...connections].filter((c) => lower(c.account.username) === lower(username));
}
function leaveCurrentRoom(conn, notify = true) {
  const room = conn.roomId ? state.rooms[conn.roomId] : null;
  conn.roomId = null; conn.voiceRoomId = null; conn.mic = false; conn.cam = false;
  conn.handRaised = false; conn.handRaisedAt = 0; conn.micGranted = false;
  if (room && notify) broadcastRoom(room);
  return room;
}
function handleDisconnect(conn) {
  for (const q of [randomCallQueue, randomVoiceQueue]) { const qi = q.indexOf(conn); if (qi >= 0) q.splice(qi, 1); }
  const room = conn.roomId ? state.rooms[conn.roomId] : null;
  connections.delete(conn);
  if (room) broadcastRoom(room); else broadcastPresence();
}
function joinRoom(conn, room) {
  leaveCurrentRoom(conn, false);
  room.stats.joins += 1;
  room.stats.visitors[lower(conn.account.username)] = Date.now();
  state.analytics.joins += 1;
  const day = analyticsDay(); day.joins += 1; day.users[lower(conn.account.username)] = true;
  saveState();
  conn.roomId = room.id;
  conn.voiceRoomId = null; conn.mic = false; conn.cam = false;
  // كتم المشرف يبقى بعد الخروج والرجوع لنفس الغرفة، ما يتصفّر بالدخول
  conn.mutedByAdmin = Boolean(room.mutedUsers && room.mutedUsers[lower(conn.account.username)]);
  conn.handRaised = false; conn.handRaisedAt = 0; conn.micGranted = false;
  room.stats.peak = Math.max(room.stats.peak, roomMembers(room.id).length + 1);
  conn.send({ type: 'joined', room: roomSnapshot(conn, room) });
  broadcastRoom(room);
}

function handleAdmin(conn, msg) {
  const action = msg.action;
  // إجراءات عالمية لمالك المنصة فقط، حتى لو لم يكن داخل الغرفة
  if (action === 'globalBan' || action === 'globalUnban') {
    if (!isPlatformOwner(conn)) return fail(conn, 'الحظر العام لمالك المنصة فقط.');
    const targetConn = msg.targetId
      ? [...connections].find((c) => c.id === String(msg.targetId)) : null;
    const targetName = targetConn ? targetConn.account.username : cleanText(msg.targetUsername, 64);
    if (!targetName || RESERVED_USER_KEYS.has(lower(targetName))) return fail(conn, 'اختر مستخدمًا صحيحًا.');
    if (lower(targetName) === lower(OWNER_USERNAME)) return fail(conn, 'لا يمكن حظر مالك المنصة.');
    if (action === 'globalBan') {
      state.globalBans[lower(targetName)] = {
        username: targetName,
        displayName: targetConn ? displayNameOf(targetConn) : targetName, at: Date.now(),
      };
      for (const key of Object.keys(state.sessions)) {
        if (lower(state.sessions[key].username) === lower(targetName)) delete state.sessions[key];
      }
      saveState();
      sfuBestEffort('global-ban remove', sfuRemoveEverywhere(targetName));
      for (const target of connsOfUsername(targetName)) {
        target.send({ type: 'kicked', global: true, reason: 'حظرك صاحب الشات من المنصة كلها.' });
        target.close(1000, 'global-ban');
      }
    } else {
      delete state.globalBans[lower(targetName)];
      saveState();
    }
    broadcastPresence();
    return;
  }

  const room = state.rooms[msg.roomId || conn.roomId];
  if (!room) return fail(conn, 'الغرفة غير موجودة.');
  const role = roomRole(conn, room);
  const adminOnly = ['deleteRoom', 'lock', 'unlock', 'unban',
    'createChannel', 'deleteChannel', 'createVoice', 'deleteVoice', 'updateRoom'];
  if (['feature', 'unfeature'].includes(action) && !isPlatformOwner(conn)) {
    return fail(conn, 'تمييز الغرف لمالك المنصة فقط.');
  }
  if (adminOnly.includes(action) && !canAdminRoom(conn, room)) {
    return fail(conn, 'هذه الصلاحية لمالك المنصة أو صاحب الغرفة فقط.');
  }
  if (!adminOnly.includes(action) && !canModerate(conn, room)) {
    return fail(conn, 'ليست لديك صلاحية المشرف في هذه الغرفة.');
  }

  const targetById = msg.targetId
    ? [...connections].find((c) => c.id === String(msg.targetId) && c.roomId === room.id) : null;
  const targetName = targetById ? targetById.account.username : cleanText(msg.targetUsername, 64);
  const targetConns = targetName
    ? connsOfUsername(targetName).filter((c) => c.roomId === room.id) : [];
  const targetRole = targetName
    ? (lower(targetName) === lower(OWNER_USERNAME) ? 'owner'
      : lower(targetName) === lower(room.ownerUsername) ? 'roomOwner'
      : room.mods[lower(targetName)] ? 'mod'
      : targetConns.some((c) => c.account.role === 'guest') ? 'guest' : 'member')
    : null;
  if (targetName && RESERVED_USER_KEYS.has(lower(targetName))) return fail(conn, 'اختر مستخدمًا صحيحًا.');
  /* رتب المشرفين: صاحب الغرفة والمالك فوق الكل، والمشرف ما يرقّي فوق رتبته
   * ولا يعزل من رتبته أعلى منه أو تساويه، وصاحب الغرفة محمي مطلقًا من المشرفين. */
  const MOD_RANK_SCORE = { green: 1, blue: 2, purple: 3, gold: 4 };
  const actorRank = role === 'mod'
    ? (MOD_RANK_SCORE[room.modRanks[lower(conn.account.username)]] || 1) : Infinity;
  const targetRank = targetRole === 'mod'
    ? (MOD_RANK_SCORE[room.modRanks[lower(targetName)]] || 1) : 0;

  switch (action) {
    case 'deleteRoom': {
      sfuBestEffort('delete room', sfuDeleteChatRoom(room));
      for (const member of roomMembers(room.id)) {
        member.send({ type: 'roomClosed', roomId: room.id, reason: 'أغلق صاحب الشات هذه الغرفة.' });
        member.roomId = null; member.voiceRoomId = null; member.mic = false; member.cam = false;
        member.handRaised = false; member.micGranted = false;
      }
      delete state.rooms[room.id];
      saveState();
      broadcastPresence();
      return;
    }
    case 'lock': room.locked = true; break;
    case 'unlock': room.locked = false; break;
    case 'promote': {
      if (!targetName || targetRole === 'owner' || targetRole === 'roomOwner') return fail(conn, 'اختر مستخدمًا صحيحًا.');
      if (targetRole === 'guest' || !userRecord(targetName)) {
        return fail(conn, 'المشرف لازم يكون عنده حساب مسجل، لا زائر.');
      }
      const newRank = ['green', 'blue', 'purple', 'gold'].includes(msg.rank) ? msg.rank : 'green';
      if (role === 'mod' && !(actorRank > targetRank && actorRank > MOD_RANK_SCORE[newRank])) {
        return fail(conn, 'المشرف يقدر يرقّي بس من هو تحته ولرتبة تحت رتبته، والترقية الأعلى لصاحب الغرفة والمالك.');
      }
      room.mods[lower(targetName)] = targetName;
      room.modRanks[lower(targetName)] = newRank;
      break;
    }
    case 'demote':
      if (!targetName || targetRole === 'owner' || targetRole === 'roomOwner') return fail(conn, 'اختر مستخدمًا صحيحًا.');
      if (role === 'mod' && actorRank <= targetRank) {
        return fail(conn, 'المشرف ما يعزل من رتبته أعلى منه أو تساويه، العزل لصاحب الغرفة والمالك.');
      }
      delete room.mods[lower(targetName)];
      delete room.modRanks[lower(targetName)];
      break;
    case 'kick':
    case 'ban': {
      if (!targetName) return fail(conn, 'اختر مستخدمًا صحيحًا.');
      if (targetRole === 'owner') return fail(conn, 'لا يمكن طرد مالك المنصة.');
      if (targetRole === 'roomOwner' && role !== 'owner') return fail(conn, 'صاحب الغرفة لا يطرده إلا مالك المنصة.');
      if (targetRole === 'mod' && role === 'mod') return fail(conn, 'المشرف لا يطرد مشرفًا آخر.');
      if (action === 'ban') {
        room.bans[lower(targetName)] = targetName;
        delete room.mods[lower(targetName)];
      }
      sfuBestEffort('kick/ban remove', sfuRemoveFromRoom(room, targetName));
      for (const target of targetConns) {
        target.send({ type: 'kicked', roomId: room.id, banned: action === 'ban',
          reason: action === 'ban' ? 'حُظرت من هذه الغرفة.' : 'طُردت من هذه الغرفة.' });
        target.roomId = null; target.voiceRoomId = null; target.mic = false; target.cam = false;
        target.handRaised = false; target.micGranted = false;
      }
      break;
    }
    case 'unban':
      if (targetName) delete room.bans[lower(targetName)];
      break;
    case 'mute':
    case 'unmute': {
      if (!targetName) return fail(conn, 'اختر مستخدمًا صحيحًا.');
      if (targetRole === 'owner' && role !== 'owner') return fail(conn, 'لا يمكن كتم مالك المنصة.');
      if (targetRole === 'roomOwner' && role !== 'owner') return fail(conn, 'صاحب الغرفة ما يكتمه إلا مالك المنصة.');
      room.mutedUsers = room.mutedUsers || {};
      if (action === 'mute') room.mutedUsers[lower(targetName)] = true;
      else delete room.mutedUsers[lower(targetName)];
      sfuBestEffort('mute', sfuSetMuted(room, targetName, action === 'mute'));
      for (const target of targetConns) {
        target.mutedByAdmin = action === 'mute';
        if (target.mutedByAdmin) target.mic = false;
        target.send({ type: 'forceMute', muted: target.mutedByAdmin });
      }
      sfuBestEffort('mute publish', sfuSetPublish(room, targetName,
        action === 'unmute' && targetConns.some((c) => c.micGranted)));
      break;
    }
    case 'createChannel': {
      const name = cleanText(msg.name, 40);
      if (!name) return fail(conn, 'اكتب اسم القناة.');
      if (room.channels.length >= 30) return fail(conn, 'وصلت للحد الأقصى للقنوات.');
      room.channels.push({ id: newId(), name, messages: [] });
      break;
    }
    case 'deleteChannel':
      if (room.channels.length <= 1) return fail(conn, 'لازم تبقى قناة واحدة على الأقل.');
      room.channels = room.channels.filter((c) => c.id !== msg.channelId);
      break;
    case 'createVoice': {
      const name = cleanText(msg.name, 40);
      if (!name) return fail(conn, 'اكتب اسم الغرفة الصوتية.');
      if (room.voiceRooms.length >= 20) return fail(conn, 'وصلت للحد الأقصى للغرف الصوتية.');
      room.voiceRooms.push({ id: newId(), name });
      break;
    }
    case 'deleteVoice':
      if (room.voiceRooms.length <= 1) return fail(conn, 'لازم تبقى غرفة صوتية واحدة على الأقل.');
      sfuBestEffort('delete voice room', sfuDeleteVoiceRoom(room, msg.voiceRoomId));
      room.voiceRooms = room.voiceRooms.filter((v) => v.id !== msg.voiceRoomId);
      for (const member of roomMembers(room.id)) {
        if (member.voiceRoomId === msg.voiceRoomId) {
          member.voiceRoomId = null; member.mic = false; member.cam = false;
          member.handRaised = false; member.micGranted = false;
        }
      }
      break;
    case 'grantMic':
    case 'revokeMic': {
      if (!targetName || !targetConns.length) return fail(conn, 'اختر حاضرًا في الغرفة.');
      if (targetRole === 'owner' && role !== 'owner') return fail(conn, 'لا يمكن سحب مايك مالك المنصة.');
      if (action === 'revokeMic' && targetRole === 'roomOwner' && role !== 'owner') {
        return fail(conn, 'مايك صاحب الغرفة ما يسحبه إلا مالك المنصة.');
      }
      const grant = action === 'grantMic';
      for (const target of targetConns) {
        target.micGranted = grant;
        if (grant) { target.handRaised = false; target.handRaisedAt = 0; }
        if (!grant) target.mic = false;
        target.send({ type: 'micPermission', granted: grant, roomId: room.id,
          voiceRoomId: target.voiceRoomId });
      }
      sfuBestEffort('mic publish', sfuSetPublish(room, targetName,
        grant && !targetConns.some((c) => c.mutedByAdmin)));
      if (!grant) sfuBestEffort('mic revoke mute', sfuSetMuted(room, targetName, true));
      break;
    }
    case 'clearMicQueue':
      for (const member of roomMembers(room.id)) {
        member.handRaised = false; member.handRaisedAt = 0;
      }
      break;
    case 'feature': room.featured = true; break;
    case 'unfeature': room.featured = false; break;
    case 'updateRoom': {
      if (typeof msg.name === 'string' && cleanText(msg.name, 48)) room.name = cleanText(msg.name, 48);
      if (msg.category !== undefined) room.category = cleanCategory(msg.category);
      if (msg.topic !== undefined) room.topic = cleanText(msg.topic, 160);
      if (msg.capacity !== undefined) {
        const capLimit = isPlatformOwner(conn) || room.premiumUntil > Date.now() ? 1000
          : isVip(conn.account.username) ? 500 : 200;
        room.capacity = Math.min(cleanCapacity(msg.capacity, room.capacity), capLimit);
      }
      if (msg.vipOnly !== undefined) {
        if (msg.vipOnly && !isPlatformOwner(conn) && !isVip(conn.account.username) &&
            !(room.premiumUntil > Date.now())) {
          return fail(conn, 'الغرفة الخاصة بـ VIP ميزة VIP أو غرفة مميزة.');
        }
        room.vipOnly = Boolean(msg.vipOnly);
      }
      if (msg.password !== undefined) {
        const pw = typeof msg.password === 'string' ? msg.password : '';
        if (pw && pw.length < 4) return fail(conn, 'كلمة سر الغرفة ٤ أحرف على الأقل، أو اتركها فارغة للإلغاء.');
        room.passwordHash = pw ? hashPassword(pw) : null;
      }
      break;
    }
    case 'announce': {
      const text = cleanText(msg.text, MAX_MESSAGE_CHARS);
      if (!text) return fail(conn, 'اكتب نص الإعلان.');
      room.pinned = { id: newId(), text, authorName: conn.account.username, at: Date.now(), announcement: true };
      break;
    }
    default:
      return fail(conn, 'إجراء غير معروف.');
  }
  saveState();
  broadcastRoom(room);
}

function handleMessage(conn, msg) {
  if (!msg || typeof msg.type !== 'string') return;
  if (state.globalBans[lower(conn.account.username)] && !isPlatformOwner(conn)) {
    conn.send({ type: 'kicked', global: true, reason: 'حظرك صاحب الشات من المنصة كلها.' });
    return conn.close(1000, 'global-ban');
  }
  switch (msg.type) {
    case 'createRoom': {
      if (conn.account.role === 'guest') {
        return fail(conn, 'الزائر يقدر يدخل الغرف ويتكلم، بس إنشاء غرفة يحتاج حسابًا مسجلًا.');
      }
      const name = cleanText(msg.name, 48);
      if (!name) return fail(conn, 'اكتب اسم الغرفة.');
      const password = typeof msg.password === 'string' ? msg.password : '';
      if (password && password.length < 4) return fail(conn, 'كلمة سر الغرفة ٤ أحرف على الأقل.');
      const owned = Object.values(state.rooms)
        .filter((r) => lower(r.ownerUsername) === lower(conn.account.username)).length;
      const roomLimit = isPlatformOwner(conn) ? 100 : isVip(conn.account.username) ? 25 : 10;
      if (owned >= roomLimit) return fail(conn, `وصلت للحد الأقصى لغرفك (${roomLimit}).`);
      const spec = {
        name, ownerUsername: conn.account.username,
        category: msg.category, topic: cleanText(msg.topic, 160),
        capacity: Math.min(cleanCapacity(msg.capacity),
          isPlatformOwner(conn) ? 1000 : isVip(conn.account.username) ? 500 : 200),
        featured: isPlatformOwner(conn) && Boolean(msg.featured),
        vipOnly: Boolean(msg.vipOnly) && (isPlatformOwner(conn) || isVip(conn.account.username)),
        passwordHash: password ? hashPassword(password) : null,
      };
      const room = makeRoom(spec);
      state.rooms[room.id] = room;
      saveState();
      joinRoom(conn, room);
      return;
    }
    case 'roomApprove':
    case 'roomReject': {
      if (!isPlatformOwner(conn)) return fail(conn, 'موافقة فتح الغرف لمالك المنصة فقط.');
      const idx = state.pendingRooms.findIndex((r) => r.id === String(msg.requestId || ''));
      if (idx < 0) return fail(conn, 'طلب الغرفة غير موجود.');
      const [request] = state.pendingRooms.splice(idx, 1);
      if (msg.type === 'roomReject') {
        saveState(); broadcastPresence();
        notifyUser(request.ownerUsername, `رفض مالك المنصة طلب غرفتك «${request.name}».`, 'room');
        return;
      }
      const room = makeRoom(request);
      state.rooms[room.id] = room;
      saveState(); broadcastPresence();
      notifyUser(request.ownerUsername, `وافق مالك المنصة على غرفتك «${room.name}» وصارت مفتوحة.`, 'room');
      return;
    }
    case 'joinRoom': {
      const room = state.rooms[msg.roomId];
      if (!room) return fail(conn, 'الغرفة غير موجودة.');
      const role = roomRole(conn, room);
      if (room.bans[lower(conn.account.username)] && role !== 'owner') {
        return fail(conn, 'أنت محظور من هذه الغرفة.');
      }
      if (room.locked && !canModerate(conn, room)) return fail(conn, 'الغرفة مقفلة حاليًا.');
      if (room.vipOnly && !canModerate(conn, room) && !isVip(conn.account.username)) {
        return fail(conn, 'هذه غرفة خاصة بأعضاء VIP والمشرفين.');
      }
      if (room.passwordHash && !canModerate(conn, room)) {
        const pw = typeof msg.password === 'string' ? msg.password : '';
        if (!pw || !verifyPassword(pw, room.passwordHash)) {
          conn.send({ type: 'roomPasswordRequired', roomId: room.id, roomName: room.name });
          return fail(conn, 'هذه الغرفة محمية بكلمة سر.');
        }
      }
      if (conn.roomId !== room.id && role !== 'owner' &&
          roomMembers(room.id).length >= room.capacity) {
        return fail(conn, 'الغرفة ممتلئة حاليًا.');
      }
      joinRoom(conn, room);
      return;
    }
    case 'randomCall': {
      const queue = msg.mode === 'voice' ? randomVoiceQueue : randomCallQueue;
      const qi = queue.indexOf(conn);
      if (qi >= 0) { queue.splice(qi, 1); conn.send({ type: 'randomWaiting', waiting: false, mode: msg.mode || 'video' }); return; }
      conn.priorityRandom = Boolean(msg.priority);
      const partner = queue.find((c) => c !== conn && lower(c.account.username) !== lower(conn.account.username));
      if (!partner) {
        if (conn.priorityRandom) queue.unshift(conn); else queue.push(conn);
        conn.send({ type: 'randomWaiting', waiting: true, mode: msg.mode || 'video' });
        return;
      }
      queue.splice(queue.indexOf(partner), 1);
      for (const c of [partner, conn]) c.priorityRandom = false; // الأولوية مجانية
      const room = makeRoom({ name: msg.mode === 'voice' ? '🎙️ مكالمة صوت عشوائية' : '📹 مكالمة عشوائية', ownerUsername: OWNER_USERNAME, topic: msg.mode === 'voice' ? 'مكالمة صوت عشوائية بين شخصين' : 'مكالمة فيديو عشوائية بين شخصين', capacity: 2 });
      room.expiresAt = Date.now() + 60 * 60 * 1000;
      room.privateEnabled = true;
      room.mods[lower(partner.account.username)] = partner.account.username;
      room.mods[lower(conn.account.username)] = conn.account.username;
      state.rooms[room.id] = room;
      saveState(); broadcastPresence();
      for (const c of [partner, conn]) {
        joinRoom(c, room);
        c.send({ type: 'randomMatched', roomId: room.id, voiceRoomId: room.voiceRooms[0].id, mode: msg.mode || 'video' });
      }
      return;
    }
    case 'leaveRoom': {
      leaveCurrentRoom(conn);
      conn.send({ type: 'leftRoom' });
      broadcastPresence();
      return;
    }
    case 'admin': return handleAdmin(conn, msg);
    case 'chat': {
      const room = state.rooms[conn.roomId];
      if (!room) return fail(conn, 'ادخل غرفة أولًا.');
      const channel = room.channels.find((c) => c.id === msg.channelId);
      if (!channel) return fail(conn, 'القناة غير موجودة.');
      let text = cleanText(msg.text, MAX_MESSAGE_CHARS);
      const image = typeof msg.image === 'string' ? msg.image : '';
      if (image) {
        if (image.length > 450000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
          return fail(conn, 'الصورة كبيرة أو صيغتها غير مدعومة.');
        }
      }
      const audio = typeof msg.audio === 'string' ? msg.audio : '';
      if (audio && (audio.length > 2500000 || !/^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(audio))) return fail(conn, 'التسجيل كبير أو غير مدعوم.');
      if (!text && !image && !audio) return;
      if (room.safeMode && conn.account.role === 'guest' && !canModerate(conn, room)) {
        return fail(conn, 'الوضع الآمن مفعّل: الزوار يستمعون فقط في هذه الغرفة.');
      }
      if ((room.safeMode || conn.account.role === 'guest') && /https?:\/\//i.test(text) && !canModerate(conn, room)) {
        return fail(conn, 'الروابط ممنوعة للزوار وفي الوضع الآمن.');
      }
      text = filterBlockedWords(text);
      const now = Date.now();
      if (!image && !audio && conn.lastChatText === text && now - (conn.lastChatAt || 0) < 5000) {
        return fail(conn, 'لا تكرر الرسالة نفسها بسرعة.');
      }
      conn.lastChatText = text; conn.lastChatAt = now;
      const account = ensureUserFields(userRecord(conn.account.username));
      const isNew = account && now - (account.createdAt || now) < 10 * 60 * 1000;
      const limit = isNew ? 5 : 10;
      conn.msgTimes = conn.msgTimes.filter((t) => now - t < 10000);
      if (conn.msgTimes.length >= limit) return fail(conn, 'أرسلت رسائل كثيرة بسرعة. انتظر قليلًا.');
      conn.msgTimes.push(now);
      room.stats.messages += 1;
      state.analytics.messages += 1;
      const day = analyticsDay(); day.messages += 1; day.users[lower(conn.account.username)] = true;
      if (account) { account.stats.messages += 1; account.points = (account.points || 0) + 1; }
      const message = {
        id: newId(), channelId: channel.id, text, image: image || undefined, audio: audio || undefined,
        authorUsername: displayNameOf(conn), authorId: conn.account.username,
        authorAvatar: avatarOf(lower(conn.account.username)),
        authorFrame: frameOf(lower(conn.account.username)),
        authorRole: roomRole(conn, room), at: now,
      };
      channel.messages.push(message);
      if (channel.messages.length > 200) channel.messages = channel.messages.slice(-200);
      let keptImages = 0;
      for (let i = channel.messages.length - 1; i >= 0; i -= 1) {
        if (!channel.messages[i].image) continue;
        keptImages += 1;
        if (keptImages > 30) { delete channel.messages[i].image; channel.messages[i].text ||= '🖼️ صورة قديمة'; }
      }
      saveState();
      for (const member of roomMembers(room.id)) member.send({ type: 'message', roomId: room.id, message });
      return;
    }
    case 'postCreate': {
      if (conn.account.role === 'guest') return fail(conn, 'المنشورات تحتاج حسابًا مسجلًا.');
      const text = filterBlockedWords(cleanText(msg.text, 1000));
      const image = typeof msg.image === 'string' ? msg.image : '';
      if (image && (image.length > 450000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image))) {
        return fail(conn, 'الصورة كبيرة أو صيغتها غير مدعومة.');
      }
      const videoId = typeof msg.videoId === 'string' && state.videos[msg.videoId] ? msg.videoId : '';
      if (!text && !image && !videoId) return fail(conn, 'اكتب منشورًا أو أضف صورة أو فيديو.');
      state.posts.push({ id: newId(), authorUsername: conn.account.username, authorDisplayName: displayNameOf(conn),
        text, image: image || undefined, videoId: videoId || undefined, likes: [], comments: [], at: Date.now() });
      { const u = userRecord(conn.account.username); if (u) u.points = (u.points || 0) + 5; } if (state.posts.length > 200) state.posts = state.posts.slice(-200);
      let keptImages = 0;
      for (let i = state.posts.length - 1; i >= 0; i -= 1) {
        if (!state.posts[i].image) continue;
        keptImages += 1;
        if (keptImages > 30) delete state.posts[i].image;
      }
      saveState(); broadcastPosts();
      return;
    }
    case 'storyCreate': {
      if (conn.account.role === 'guest') return fail(conn, 'القصص تحتاج حسابًا مسجلًا.');
      const text = filterBlockedWords(cleanText(msg.text, 300));
      const image = typeof msg.image === 'string' ? msg.image : '';
      if (image && (image.length > 450000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image))) {
        return fail(conn, 'الصورة كبيرة أو صيغتها غير مدعومة.');
      }
      if (!text && !image) return fail(conn, 'اكتب قصة أو أضف صورة.');
      pruneStories();
      state.stories.push({ id: newId(), authorUsername: conn.account.username, authorDisplayName: displayNameOf(conn),
        text, image: image || undefined, at: Date.now() });
      state.stories = state.stories.slice(-200);
      let kept = 0;
      for (let i = state.stories.length - 1; i >= 0; i -= 1) {
        if (!state.stories[i].image) continue;
        kept += 1; if (kept > 30) delete state.stories[i].image;
      }
      saveState(); broadcastStories();
      return;
    }
    case 'storyDelete': {
      const idx = (state.stories || []).findIndex((x) => x.id === String(msg.storyId || ''));
      if (idx < 0) return fail(conn, 'القصة غير موجودة.');
      if (!isPlatformOwner(conn) && lower(state.stories[idx].authorUsername) !== lower(conn.account.username)) {
        return fail(conn, 'تقدر تحذف قصتك فقط، ومالك المنصة يقدر يحذف أي قصة.');
      }
      state.stories.splice(idx, 1);
      saveState(); broadcastStories();
      return;
    }
    case 'messageLike': {
      const room = state.rooms[conn.roomId]; if (!room) return;
      for (const ch of room.channels) { const m = ch.messages.find((x) => x.id === msg.messageId);
        if (m) { m.likes = m.likes || []; const i = m.likes.indexOf(conn.account.username);
          if (i >= 0) m.likes.splice(i, 1); else m.likes.push(conn.account.username);
          saveState(); for (const member of roomMembers(room.id)) member.send({ type: 'messageLikes', messageId: m.id, likes: m.likes.length }); } }
      return;
    }
    case 'setWelcome': {
      if (!isPlatformOwner(conn)) return sendError(conn, 'المالك فقط يغيّر رسالة الترحيب.');
      state.commerce.settings.welcomeText = cleanText(msg.text, 200) || 'أهلًا وسهلًا بكم في شاتي 🎙️';
      saveState(); broadcastRooms(); return;
    }
    case 'marketCreate': {
      const title = cleanText(msg.title, 80); if (!title) return sendError(conn, 'اكتب اسم المنتج.');
      state.market = state.market || [];
      state.market.unshift({ id: newId(), title, price: cleanText(msg.price, 30), desc: cleanText(msg.desc, 300), seller: displayNameOf(conn), sellerUsername: conn.account.username, at: Date.now() });
      state.market = state.market.slice(0, 100); saveState(); broadcastRooms(); return;
    }
    case 'marketDelete': {
      state.market = (state.market || []).filter((x) => x.id !== msg.id || !(isPlatformOwner(conn) || lower(x.sellerUsername) === lower(conn.account.username)));
      saveState(); broadcastRooms(); return;
    }
    case 'postLike': {
      if (conn.account.role === 'guest') return fail(conn, 'الإعجاب يحتاج حسابًا مسجلًا.');
      const post = state.posts.find((x) => x.id === String(msg.postId || ''));
      if (!post) return fail(conn, 'المنشور غير موجود.');
      post.likes = Array.isArray(post.likes) ? post.likes : [];
      const me = lower(conn.account.username);
      post.likes = post.likes.map(lower).includes(me) ? post.likes.filter((x) => lower(x) !== me) : [...post.likes, conn.account.username];
      saveState(); broadcastPosts();
      return;
    }
    case 'postComment': {
      if (conn.account.role === 'guest') return fail(conn, 'التعليق يحتاج حسابًا مسجلًا.');
      const post = state.posts.find((x) => x.id === String(msg.postId || ''));
      const text = filterBlockedWords(cleanText(msg.text, 300));
      if (!post || !text) return fail(conn, 'اكتب تعليقًا على منشور موجود.');
      post.comments = Array.isArray(post.comments) ? post.comments : [];
      post.comments.push({ id: newId(), authorUsername: conn.account.username, authorDisplayName: displayNameOf(conn), text, at: Date.now() });
      post.comments = post.comments.slice(-100);
      saveState(); broadcastPosts();
      return;
    }
    case 'postDelete': {
      const idx = state.posts.findIndex((x) => x.id === String(msg.postId || ''));
      if (idx < 0) return fail(conn, 'المنشور غير موجود.');
      if (!isPlatformOwner(conn) && lower(state.posts[idx].authorUsername) !== lower(conn.account.username)) {
        return fail(conn, 'تقدر تحذف منشورك فقط، ومالك المنصة يقدر يحذف أي منشور.');
      }
      state.posts.splice(idx, 1);
      saveState(); broadcastPosts();
      return;
    }
    case 'profile': {
      if (conn.account.role === 'guest') return fail(conn, 'الملف الشخصي يحتاج حسابًا مسجلًا.');
      const user = ensureUserFields(userRecord(conn.account.username));
      if (!user) { // المالك: ملفه بلا سجل مستخدم، الصورة عبر /api/avatar
        conn.send({ type: 'profile', profile: publicProfile(conn.account.username) });
        return;
      }
      if (msg.bio !== undefined) user.bio = cleanText(msg.bio, 240);
      if (msg.frame !== undefined) {
        const equipped = equipFrameFor(conn.account.username, msg.frame, isPlatformOwner(conn));
        if (!equipped.ok) return fail(conn, equipped.error);
      }
      saveState();
      conn.send({ type: 'profile', profile: publicProfile(conn.account.username) });
      if (conn.roomId && state.rooms[conn.roomId]) broadcastRoom(state.rooms[conn.roomId]);
      return;
    }
    case 'follow':
    case 'unfollow':
    case 'friendRequest':
    case 'friendAccept': {
      if (conn.account.role === 'guest') return fail(conn, 'هذه الميزة تحتاج حسابًا مسجلًا.');
      const targetName = cleanText(msg.targetUsername, 64);
      const me = ensureUserFields(userRecord(conn.account.username));
      if (!me) return fail(conn, 'هذه الميزة تحتاج حسابًا مسجلًا، ومالك المنصة بلا سجل متابعة.');
      const target = ensureUserFields(userRecord(targetName));
      if (!target || lower(target.username) === lower(me.username)) return fail(conn, 'اختر مستخدمًا مسجلًا صحيحًا.');
      const addUnique = (arr, v) => { if (!arr.map(lower).includes(lower(v))) arr.push(v); };
      const removeValue = (arr, v) => arr.filter((x) => lower(x) !== lower(v));
      if (msg.type === 'follow') {
        addUnique(me.following, target.username); addUnique(target.followers, me.username);
        notifyUser(target.username, `${displayNameOf(conn)} بدأ متابعتك.`, 'follow');
      } else if (msg.type === 'unfollow') {
        me.following = removeValue(me.following, target.username);
        target.followers = removeValue(target.followers, me.username);
      } else if (msg.type === 'friendRequest') {
        addUnique(target.friendRequests, me.username);
        notifyUser(target.username, `${displayNameOf(conn)} أرسل لك طلب صداقة.`, 'friend');
      } else {
        if (!me.friendRequests.map(lower).includes(lower(target.username))) {
          return fail(conn, 'لا يوجد طلب صداقة من هذا المستخدم.');
        }
        me.friendRequests = removeValue(me.friendRequests, target.username);
        addUnique(me.friends, target.username); addUnique(target.friends, me.username);
        notifyUser(target.username, `${displayNameOf(conn)} قبل طلب صداقتك.`, 'friend');
      }
      saveState();
      conn.send({ type: 'profile', profile: publicProfile(conn.account.username) });
      return;
    }
    case 'nearby': {
      if (conn.account.role === 'guest') return fail(conn, 'أصدقاء بالقرب تحتاج حسابًا مسجلًا.');
      if (msg.enabled === false) {
        conn.nearby = null;
        conn.send({ type: 'nearby', enabled: false, users: [] });
        return;
      }
      const lat = Number(msg.lat); const lng = Number(msg.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return fail(conn, 'تعذّر قراءة موقعك التقريبي.');
      }
      // نخزن إحداثيات مقربة بالذاكرة فقط، ولا نرسلها لأي مستخدم.
      conn.nearby = { lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100, at: Date.now() };
      const rad = (v) => v * Math.PI / 180;
      const distanceKm = (a, b) => {
        const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
        return 6371 * 2 * Math.asin(Math.sqrt(h));
      };
      const band = (km) => km < 1 ? 'أقل من 1 كم' : km < 5 ? '1–5 كم' : km < 10 ? '5–10 كم' : km < 25 ? '10–25 كم' : '25–50 كم';
      const seen = new Set();
      const users = [...connections]
        .filter((c) => c !== conn && c.account.role !== 'guest' && c.nearby && Date.now() - c.nearby.at < 15 * 60 * 1000)
        .filter((c) => { const k = lower(c.account.username); if (seen.has(k)) return false; seen.add(k); return true; })
        .map((c) => ({ username: c.account.username, displayName: displayNameOf(c), km: distanceKm(conn.nearby, c.nearby) }))
        .filter((u) => u.km <= 50)
        .sort((a, b) => a.km - b.km)
        .slice(0, 50)
        .map((u) => ({ username: u.username, displayName: u.displayName, distance: band(u.km) }));
      conn.send({ type: 'nearby', enabled: true, users });
      return;
    }
    case 'nearbyCall': {
      if (conn.account.role === 'guest') return fail(conn, 'استدعاء القريبين يحتاج حسابًا مسجلًا.');
      const target = [...connections].find((c) => lower(c.account.username) === lower(msg.targetUsername || '') && c.account.role !== 'guest');
      if (!target) return fail(conn, 'هذا العضو غير متصل هسه.');
      pendingNearbyCalls.set(lower(target.account.username), { from: conn.account.username, at: Date.now() });
      target.send({ type: 'nearbyInvite', fromUsername: conn.account.username, fromDisplayName: displayNameOf(conn) });
      conn.send({ type: 'notice', message: 'أُرسل الاستدعاء مجانًا 📹' });
      return;
    }
    case 'nearbyAccept': {
      const pending = pendingNearbyCalls.get(lower(conn.account.username));
      if (!pending || lower(pending.from) !== lower(msg.fromUsername || '') || Date.now() - pending.at > 2 * 60 * 1000) {
        return fail(conn, 'انتهى هذا الاستدعاء.');
      }
      pendingNearbyCalls.delete(lower(conn.account.username));
      const callerConn = [...connections].find((c) => lower(c.account.username) === lower(pending.from));
      if (!callerConn) return fail(conn, 'المتصل غير متصل هسه.');
      const room = makeRoom({ name: '📹 مكالمة قريبين', ownerUsername: OWNER_USERNAME, topic: 'مكالمة فيديو بين صديقين قريبين', capacity: 2 });
      room.expiresAt = Date.now() + 60 * 60 * 1000;
      room.privateEnabled = true;
      room.mods[lower(callerConn.account.username)] = callerConn.account.username;
      room.mods[lower(conn.account.username)] = conn.account.username;
      state.rooms[room.id] = room;
      saveState(); broadcastPresence();
      for (const c of [callerConn, conn]) {
        joinRoom(c, room);
        c.send({ type: 'randomMatched', roomId: room.id, voiceRoomId: room.voiceRooms[0].id });
      }
      return;
    }
    case 'dailyReward': {
      const user = userRecord(conn.account.username);
      if (!user) return fail(conn, 'هدية اليوم تحتاج حسابًا مسجلًا.');
      const today = new Date().toISOString().slice(0, 10);
      if (user.lastDailyReward === today) return fail(conn, 'أخذت هدية اليوم. ارجع بكرا لهدية جديدة 🎁');
      user.lastDailyReward = today;
      user.coins = Math.floor(user.coins || 0) + 20;
      addTransaction({ type: 'daily_reward', username: conn.account.username, coins: 20, balance: user.coins });
      saveState();
      conn.send({ type: 'notice', message: `🎁 مبروك! أخذت هدية اليوم 20 عملة. رصيدك ${user.coins}.` });
      return;
    }
    case 'paidMessage': {
      const room = state.rooms[conn.roomId];
      if (!room) return fail(conn, 'ادخل غرفة أولًا.');
      const text = filterBlockedWords(cleanText(msg.text, 300));
      if (!text) return fail(conn, 'اكتب الرسالة المميزة.');
      saveState();
      for (const member of roomMembers(room.id)) {
        member.send({ type: 'notice', message: `🌟 ${displayNameOf(conn)}: ${text}` });
      }
      return;
    }
    case 'roomBoost': {
      const room = state.rooms[conn.roomId];
      if (!room || !canModerate(conn, room)) return fail(conn, 'رفع الغرفة لصاحبها ومشرفيها.');
      room.featured = true;
      // سقف الترويج ٢٤ ساعة حتى ما يتراكم الرفع بلا حد
      room.promotedUntil = Math.min(Date.now() + 24 * 60 * 60 * 1000,
        Math.max(room.promotedUntil || 0, Date.now()) + 60 * 60 * 1000);
      saveState(); broadcastPresence(); broadcastRoom(room);
      conn.send({ type: 'notice', message: '📣 رُفعت غرفتك لأعلى القائمة ساعة.' });
      return;
    }
    case 'buyFrame':
    case 'equipFrame': {
      if (conn.account.role === 'guest') return fail(conn, 'إطارات البروفايل تحتاج حسابًا مسجلًا وعملات 🖼️');
      const result = msg.type === 'equipFrame'
        ? equipFrameFor(conn.account.username, msg.frame, isPlatformOwner(conn))
        : buyFrameFor(conn.account.username, msg.frame, isPlatformOwner(conn));
      if (!result.ok) return fail(conn, result.error);
      conn.send({ type: 'notice', message: result.message });
      conn.send({ type: 'profile', profile: publicProfile(conn.account.username) });
      conn.send({ type: 'commerce', commerce: commercePublic(conn.account.username) });
      broadcastPresence(); broadcastPosts(); broadcastStories();
      if (conn.roomId && state.rooms[conn.roomId]) broadcastRoom(state.rooms[conn.roomId]);
      return;
    }
    case 'notificationsRead': {
      const user = ensureUserFields(userRecord(conn.account.username));
      if (user) for (const n of user.notifications) n.read = true;
      saveState();
      return;
    }
    case 'eventCreate': {
      const room = state.rooms[conn.roomId];
      if (!room || !canModerate(conn, room)) return fail(conn, 'إنشاء الفعاليات للمشرفين ومالك المنصة.');
      const title = cleanText(msg.title, 100);
      const startsAt = Number(msg.startsAt) || Date.now();
      if (!title) return fail(conn, 'اكتب عنوان الفعالية.');
      room.events.push({ id: newId(), title, description: cleanText(msg.description, 300),
        startsAt, createdBy: displayNameOf(conn), createdAt: Date.now() });
      room.events = room.events.sort((a, b) => a.startsAt - b.startsAt).slice(-50);
      moderationLog(conn.account.username, 'event.created', { roomId: room.id, title });
      saveState(); broadcastRoom(room);
      return;
    }
    case 'pollCreate':
    case 'pollVote':
    case 'pollClose': {
      const room = state.rooms[conn.roomId];
      if (!room) return fail(conn, 'ادخل غرفة أولًا.');
      if (msg.type === 'pollCreate') {
        if (!canModerate(conn, room)) return fail(conn, 'إنشاء الاستطلاع للمشرفين.');
        const options = Array.isArray(msg.options) ? msg.options.map((o) => cleanText(o, 60)).filter(Boolean).slice(0, 6) : [];
        const question = cleanText(msg.question, 160);
        if (!question || options.length < 2) return fail(conn, 'اكتب سؤالًا وخيارين على الأقل.');
        room.poll = { id: newId(), question, options, votes: {}, closed: false, createdBy: displayNameOf(conn) };
      } else if (msg.type === 'pollVote') {
        if (!room.poll || room.poll.closed) return fail(conn, 'لا استطلاع مفتوح.');
        const idx = Math.floor(Number(msg.optionIndex));
        if (idx < 0 || idx >= room.poll.options.length) return fail(conn, 'خيار غير صحيح.');
        room.poll.votes[lower(conn.account.username)] = idx;
      } else {
        if (!canModerate(conn, room) || !room.poll) return fail(conn, 'إغلاق الاستطلاع للمشرفين.');
        room.poll.closed = true;
      }
      saveState(); broadcastRoom(room);
      return;
    }
    case 'quizCreate':
    case 'quizAnswer':
    case 'quizClose': {
      const room = state.rooms[conn.roomId];
      if (!room) return fail(conn, 'ادخل غرفة أولًا.');
      if (msg.type === 'quizCreate') {
        if (!canModerate(conn, room)) return fail(conn, 'إنشاء المسابقة للمشرفين.');
        const options = Array.isArray(msg.options) ? msg.options.map((o) => cleanText(o, 60)).filter(Boolean).slice(0, 6) : [];
        const question = cleanText(msg.question, 200);
        const correctIndex = Math.floor(Number(msg.correctIndex));
        if (!question || options.length < 2 || correctIndex < 0 || correctIndex >= options.length) {
          return fail(conn, 'اكتب سؤالًا وخيارات وحدد الإجابة الصحيحة.');
        }
        room.quiz = { id: newId(), question, options, correctIndex, answers: {}, closed: false,
          createdBy: displayNameOf(conn) };
      } else if (msg.type === 'quizAnswer') {
        if (!room.quiz || room.quiz.closed) return fail(conn, 'لا مسابقة مفتوحة.');
        const key = lower(conn.account.username);
        if (room.quiz.answers[key] !== undefined) return fail(conn, 'أجبت على هذه المسابقة أصلًا.');
        const idx = Math.floor(Number(msg.optionIndex));
        if (idx < 0 || idx >= room.quiz.options.length) return fail(conn, 'خيار غير صحيح.');
        room.quiz.answers[key] = idx;
        if (idx === room.quiz.correctIndex) {
          room.quizScores[conn.account.username] = (room.quizScores[conn.account.username] || 0) + 10;
          const user = ensureUserFields(userRecord(conn.account.username));
          if (user) { user.points += 10; user.stats.quizCorrect += 1; }
          conn.send({ type: 'quizResult', correct: true, points: 10 });
        } else conn.send({ type: 'quizResult', correct: false, points: 0 });
      } else {
        if (!canModerate(conn, room) || !room.quiz) return fail(conn, 'إغلاق المسابقة للمشرفين.');
        room.quiz.closed = true;
      }
      saveState(); broadcastRoom(room);
      return;
    }
    case 'nowPlaying': {
      const room = state.rooms[conn.roomId];
      if (!room || !canModerate(conn, room)) return fail(conn, 'الموسيقى/الكاريوكي يديرها المشرفون.');
      if (!msg.title && !msg.url) room.nowPlaying = null;
      else {
        const url = cleanText(msg.url, 500);
        if (url && !/^https:\/\//i.test(url)) return fail(conn, 'رابط الموسيقى لازم يبدأ بـ https://');
        room.nowPlaying = { title: cleanText(msg.title, 120) || 'موسيقى', url,
          startedBy: displayNameOf(conn), at: Date.now() };
      }
      saveState(); broadcastRoom(room);
      return;
    }
    case 'caption': {
      const room = state.rooms[conn.roomId];
      if (!room || !conn.voiceRoomId) return;
      const text = filterBlockedWords(cleanText(msg.text, 300));
      if (!text) return;
      for (const member of roomMembers(room.id)) {
        member.send({ type: 'caption', roomId: room.id, fromId: conn.id,
          fromDisplayName: displayNameOf(conn), text, lang: cleanText(msg.lang, 20) || 'ar', at: Date.now() });
      }
      return;
    }
    case 'report': {
      const room = state.rooms[conn.roomId];
      const target = msg.targetId ? [...connections].find((c) => c.id === String(msg.targetId)) : null;
      const reason = cleanText(msg.reason, 300);
      if (!reason) return fail(conn, 'اكتب سبب البلاغ.');
      const report = { id: newId(), roomId: room ? room.id : null,
        reporter: conn.account.username, reporterName: displayNameOf(conn),
        targetUsername: target ? target.account.username : cleanText(msg.targetUsername, 64),
        targetName: target ? displayNameOf(target) : cleanText(msg.targetUsername, 64),
        messageId: cleanText(msg.messageId, 80), reason, status: 'open', at: Date.now() };
      state.reports.push(report);
      moderationLog(conn.account.username, 'report.created', { reportId: report.id, roomId: report.roomId });
      saveState();
      conn.send({ type: 'reportReceived', reportId: report.id });
      broadcastPresence();
      if (room) broadcastRoom(room);
      return;
    }
    case 'reportResolve': {
      const report = state.reports.find((r) => r.id === String(msg.reportId || ''));
      if (!report) return fail(conn, 'البلاغ غير موجود.');
      const room = report.roomId ? state.rooms[report.roomId] : null;
      if (!isPlatformOwner(conn) && !(room && canModerate(conn, room))) {
        return fail(conn, 'معالجة البلاغات للمشرفين ومالك المنصة.');
      }
      report.status = 'resolved'; report.resolvedBy = conn.account.username; report.resolvedAt = Date.now();
      moderationLog(conn.account.username, 'report.resolved', { reportId: report.id });
      saveState(); broadcastPresence();
      if (room) broadcastRoom(room);
      return;
    }
    case 'safeMode': {
      const room = state.rooms[conn.roomId];
      if (!room || !canModerate(conn, room)) return fail(conn, 'الوضع الآمن للمشرفين ومالك المنصة.');
      room.safeMode = Boolean(msg.enabled);
      moderationLog(conn.account.username, 'room.safe_mode', { roomId: room.id, enabled: room.safeMode });
      saveState(); broadcastRoom(room);
      return;
    }
    case 'privateToggle': {
      const room = state.rooms[conn.roomId];
      if (!room || !canModerate(conn, room)) return fail(conn, 'فتح وقفل الخاص لصاحب الغرفة والمشرفين ومالك المنصة.');
      room.privateEnabled = Boolean(msg.enabled);
      saveState(); broadcastRoom(room);
      return;
    }
    case 'safetyAdmin': {
      if (!isPlatformOwner(conn)) return fail(conn, 'إعدادات الأمان لمالك المنصة فقط.');
      if (Array.isArray(msg.blockedWords)) {
        state.safety.blockedWords = msg.blockedWords.map((w) => cleanText(w, 40)).filter(Boolean).slice(0, 200);
      }
      if (msg.creatorSharePercent !== undefined) {
        state.commerce.settings.creatorSharePercent =
          Math.min(100, Math.max(0, Number(msg.creatorSharePercent) || 0));
      }
      moderationLog(conn.account.username, 'safety.updated', {});
      audit(conn.account.username, 'safety.updated', {});
      saveState(); broadcastPresence();
      return;
    }
    case 'tipHost': {
      if (conn.account.role === 'guest') return fail(conn, 'دعم المضيف يحتاج حسابًا مسجلًا وعملات.');
      const room = state.rooms[conn.roomId];
      const amount = Math.floor(Number(msg.amount));
      if (!room || !Number.isFinite(amount) || amount <= 0 || amount > 100000) {
        return fail(conn, 'اختر كمية عملات صحيحة داخل غرفة.');
      }
      const hostName = cleanText(msg.targetUsername, 64) || room.ownerUsername;
      const sender = ensureUserFields(userRecord(conn.account.username));
      if (!sender) return fail(conn, 'دعم المضيف يحتاج حسابًا مسجلًا بعملات، ومالك المنصة بلا سجل عملات.');
      const host = ensureUserFields(userRecord(hostName));
      if (!host || lower(host.username) === lower(sender.username)) return fail(conn, 'اختر مضيفًا مسجلًا غيرك.');
      if (sender.coins < amount) return fail(conn, 'رصيد عملاتك غير كافٍ.');
      const share = Math.floor(amount * (state.commerce.settings.creatorSharePercent || 0) / 100);
      sender.coins -= amount;
      host.earningsCoins += share;
      host.stats.tipsReceived += amount;
      room.stats.tipsCoins += amount;
      addTransaction({ type: 'tip_sent', username: sender.username, toUsername: host.username,
        coins: -amount, balance: sender.coins, roomId: room.id });
      addTransaction({ type: 'tip_earned', username: host.username, fromUsername: sender.username,
        coins: share, earningsCoins: host.earningsCoins, roomId: room.id });
      notifyUser(host.username, `${displayNameOf(conn)} دعمك بـ ${amount} عملة، حصتك ${share}.`, 'tip');
      saveState();
      for (const member of roomMembers(room.id)) {
        member.send({ type: 'tip', roomId: room.id, fromDisplayName: displayNameOf(conn),
          toUsername: host.username, amount, share });
      }
      conn.send({ type: 'commerce', commerce: commercePublic(conn.account.username) });
      broadcastPresence();
      return;
    }
    case 'payoutRequest': {
      if (conn.account.role === 'guest') return fail(conn, 'طلب السحب يحتاج حسابًا مسجلًا.');
      const user = ensureUserFields(userRecord(conn.account.username));
      if (!user) return fail(conn, 'طلب السحب يحتاج حسابًا مسجلًا بأرباح، ومالك المنصة بلا سجل أرباح.');
      const amount = Math.floor(Number(msg.amount));
      if (!Number.isFinite(amount) || amount <= 0 || amount > user.earningsCoins) {
        return fail(conn, 'كمية السحب أكبر من أرباحك المتاحة.');
      }
      const request = { id: newId(), username: user.username, amountCoins: amount,
        note: cleanText(msg.note, 300), status: 'pending_manual', createdAt: Date.now() };
      state.commerce.payoutRequests[request.id] = request;
      audit(user.username, 'payout.requested', { requestId: request.id, amountCoins: amount });
      saveState(); broadcastPresence();
      conn.send({ type: 'payoutRequested', request });
      return;
    }
    case 'gift': {
      if (conn.account.role === 'guest') return fail(conn, 'الهدايا تحتاج حسابًا مسجلًا وعملات.');
      const gift = state.commerce.settings.gifts.find((g) => g.id === String(msg.giftId || ''));
      if (!gift) return fail(conn, 'الهدية غير موجودة.');
      const target = msg.toId
        ? [...connections].find((c) => c.id === String(msg.toId))
        : connsOfUsername(cleanText(msg.targetUsername, 64))[0];
      if (!target || target.id === conn.id) return fail(conn, 'اختر مستخدمًا متصلًا غيرك.');
      const sender = userRecord(conn.account.username);
      const cost = isPlatformOwner(conn) ? 0 : Math.max(0, Math.floor(gift.cost || 0));
      if ((!sender && cost > 0) || (sender && Math.floor(sender.coins || 0) < cost)) {
        return fail(conn, `رصيدك غير كافٍ: الهدية ${cost} عملة ورصيدك ${sender ? Math.floor(sender.coins || 0) : 0}. اشتري عملات من ملفك 🎁`);
      }
      if (sender) { sender.coins = Math.floor(sender.coins) - cost; ensureUserFields(sender).stats.giftsSent += 1; }
      if (conn.roomId && state.rooms[conn.roomId]) state.rooms[conn.roomId].stats.gifts += 1;
      const recipient = userRecord(target.account.username);
      const recipientCoins = recipient ? Math.floor(cost / 2) : 0;
      if (recipient) {
        ensureUserFields(recipient).stats.giftsReceived += 1;
        recipient.coins = Math.max(0, Math.floor(recipient.coins || 0)) + recipientCoins;
      }
      const giftEvent = {
        id: newId(), gift: { id: gift.id, name: gift.name, icon: gift.icon, cost },
        fromId: conn.id, fromUsername: conn.account.username, fromDisplayName: displayNameOf(conn),
        toId: target.id, toUsername: target.account.username, toDisplayName: displayNameOf(target),
        roomId: conn.roomId && conn.roomId === target.roomId ? conn.roomId : null, at: Date.now(),
      };
      addTransaction({ type: 'gift_sent', username: conn.account.username,
        toUsername: target.account.username, giftId: gift.id, coins: -cost, balance: sender ? sender.coins : 0 });
      if (recipient) addTransaction({ type: 'gift_received', username: target.account.username,
        fromUsername: conn.account.username, giftId: gift.id, coins: recipientCoins, balance: recipient.coins });
      audit(conn.account.username, 'gift.sent', { giftId: gift.id, to: target.account.username, cost });
      saveState();
      if (giftEvent.roomId && state.rooms[giftEvent.roomId]) {
        for (const member of roomMembers(giftEvent.roomId)) member.send({ type: 'gift', gift: giftEvent });
      } else {
        target.send({ type: 'gift', gift: giftEvent });
        conn.send({ type: 'gift', gift: giftEvent });
      }
      conn.send({ type: 'commerce', commerce: commercePublic(conn.account.username) });
      if (recipient) target.send({ type: 'commerce', commerce: commercePublic(target.account.username) });
      broadcastPresence();
      return;
    }
    case 'commerceAdmin': {
      if (!isPlatformOwner(conn)) return fail(conn, 'لوحة الربح لمالك المنصة فقط.');
      const action = msg.action;
      try {
        if (action === 'approveOrder') {
          const order = state.commerce.orders[String(msg.orderId || '')];
          if (!order) return fail(conn, 'الطلب غير موجود.');
          activateOrder(order, conn.account.username, order.provider || 'manual');
        } else if (action === 'rejectOrder') {
          const order = state.commerce.orders[String(msg.orderId || '')];
          if (!order || order.status === 'activated') return fail(conn, 'الطلب غير قابل للرفض.');
          order.status = 'rejected'; order.rejectedAt = Date.now();
          audit(conn.account.username, 'order.rejected', { orderId: order.id });
          saveState();
        } else if (action === 'approvePayout' || action === 'rejectPayout') {
          const request = state.commerce.payoutRequests[String(msg.requestId || '')];
          if (!request || request.status !== 'pending_manual') return fail(conn, 'طلب السحب غير قابل للمعالجة.');
          if (action === 'approvePayout') {
            const user = ensureUserFields(userRecord(request.username));
            if (!user || user.earningsCoins < request.amountCoins) return fail(conn, 'أرباح المستخدم غير كافية الآن.');
            user.earningsCoins -= request.amountCoins;
            request.status = 'approved_manual';
            addTransaction({ type: 'payout_approved_manual', username: user.username,
              coins: -request.amountCoins, earningsCoins: user.earningsCoins });
            notifyUser(user.username, 'وافق المالك على طلب سحبك. التحويل الفعلي يتم خارج المنصة باتفاقكما.', 'payout');
          } else {
            request.status = 'rejected';
            notifyUser(request.username, 'رفض المالك طلب سحبك.', 'payout');
          }
          request.reviewedAt = Date.now(); request.reviewedBy = conn.account.username;
          audit(conn.account.username, `payout.${request.status}`, { requestId: request.id });
          saveState();
        } else if (action === 'cancelVip') {
          const user = userRecord(cleanText(msg.targetUsername, 64));
          if (!user) return fail(conn, 'المستخدم غير موجود.');
          user.vipUntil = 0;
          audit(conn.account.username, 'vip.cancelled', { username: user.username });
          saveState();
        } else if (action === 'grantCoins') {
          const user = userRecord(cleanText(msg.targetUsername, 64));
          const amount = Math.floor(Number(msg.amount));
          if (!user || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1000000) {
            return fail(conn, 'اختر مستخدمًا وكمية صحيحة.');
          }
          if (Math.floor(user.coins || 0) + amount < 0) return fail(conn, 'لا يمكن أن يصير الرصيد سالبًا.');
          user.coins = Math.floor(user.coins || 0) + amount;
          addTransaction({ type: 'owner_adjustment', username: user.username, coins: amount, balance: user.coins });
          audit(conn.account.username, 'coins.adjusted', { username: user.username, amount });
          saveState();
        } else if (action === 'updateSettings') {
          const incoming = msg.settings || {};
          const settings = state.commerce.settings;
          if (typeof incoming.currency === 'string' && /^[A-Za-z]{3}$/.test(incoming.currency)) {
            settings.currency = incoming.currency.toUpperCase();
          }
          if (incoming.plans && typeof incoming.plans === 'object') {
            for (const [id, plan] of Object.entries(incoming.plans)) {
              if (!settings.plans[id] || !plan || typeof plan !== 'object') continue;
              const current = settings.plans[id];
              if (typeof plan.label === 'string') current.label = cleanText(plan.label, 60) || current.label;
              if (plan.priceCents !== undefined) current.priceCents = Math.min(10000000, Math.max(0, Math.floor(Number(plan.priceCents) || 0)));
              if (plan.days !== undefined) current.days = Math.min(3650, Math.max(0, Number(plan.days) || 0));
              if (plan.coins !== undefined) current.coins = Math.min(1000000, Math.max(0, Math.floor(Number(plan.coins) || 0)));
              if (plan.capacity !== undefined) current.capacity = cleanCapacity(plan.capacity, current.capacity || 500);
            }
          }
          if (typeof incoming.paypalEmail === 'string') settings.paypalEmail = cleanText(incoming.paypalEmail, 200);
          if (typeof incoming.terms === 'string') settings.terms = cleanText(incoming.terms, 4000);
          if (typeof incoming.refund === 'string') settings.refund = cleanText(incoming.refund, 4000);
          audit(conn.account.username, 'commerce.settings_updated', {});
          saveState();
        } else if (action === 'upsertAd') {
          const ad = msg.ad || {};
          const title = cleanText(ad.title, 80);
          const text = cleanText(ad.text, 240);
          if (!title || !text) return fail(conn, 'اكتب عنوان الإعلان ونصه.');
          const url = cleanText(ad.url, 300);
          if (url && !/^https:\/\//i.test(url)) return fail(conn, 'رابط الإعلان لازم يبدأ بـ https://');
          const existing = state.commerce.settings.ads.find((a) => a.id === ad.id);
          if (existing) Object.assign(existing, { title, text, url, active: ad.active !== false });
          else state.commerce.settings.ads.push({ id: newId(), title, text, url, active: ad.active !== false });
          audit(conn.account.username, 'ad.upserted', { title });
          saveState();
        } else if (action === 'deleteAd') {
          state.commerce.settings.ads = state.commerce.settings.ads.filter((a) => a.id !== String(msg.adId || ''));
          audit(conn.account.username, 'ad.deleted', { adId: String(msg.adId || '') });
          saveState();
        } else return fail(conn, 'إجراء ربح غير معروف.');
      } catch (err) { return fail(conn, err.message); }
      broadcastPresence();
      for (const c of connections) {
        if (c.account.role !== 'guest') c.send({ type: 'commerce', commerce: commercePublic(c.account.username) });
      }
      return;
    }
    case 'privateMessage': {
      const text = cleanText(msg.text, MAX_MESSAGE_CHARS);
      if (!text) return;
      const target = msg.toId
        ? [...connections].find((c) => c.id === String(msg.toId))
        : connsOfUsername(cleanText(msg.targetUsername, 64))[0];
      if (!target || target.id === conn.id) return fail(conn, 'المستخدم غير متصل الآن.');
      const pmRoom = state.rooms[conn.roomId];
      const pmAllowed = isPlatformOwner(conn) || isPlatformOwner(target) ||
        (pmRoom && target.roomId === pmRoom.id && (pmRoom.privateEnabled || canModerate(conn, pmRoom)));
      if (!pmAllowed) return fail(conn, 'الرسائل الخاصة مقفلة. صاحب الغرفة يقدر يفتحها من إدارة الغرفة.');
      if (state.globalBans[lower(target.account.username)]) return fail(conn, 'المستخدم غير متاح.');
      const now = Date.now();
      conn.msgTimes = conn.msgTimes.filter((t) => now - t < 10000);
      if (conn.msgTimes.length >= 10) return fail(conn, 'أرسلت رسائل كثيرة بسرعة. انتظر قليلًا.');
      conn.msgTimes.push(now);
      const dm = {
        id: newId(), text, at: now,
        fromId: conn.id, fromUsername: conn.account.username, fromDisplayName: displayNameOf(conn),
        fromRole: conn.account.role,
        toId: target.id, toUsername: target.account.username, toDisplayName: displayNameOf(target),
      };
      target.send({ type: 'privateMessage', message: dm });
      conn.send({ type: 'privateMessage', message: dm });
      return;
    }
    case 'requestMic':
    case 'cancelMicRequest': {
      const room = state.rooms[conn.roomId];
      if (!room || !conn.voiceRoomId) return fail(conn, 'ادخل الغرفة الصوتية أولًا ثم اطلب المايك.');
      if (msg.type === 'requestMic') {
        if (conn.micGranted) return fail(conn, 'المايك معك أصلًا.');
        if (conn.mutedByAdmin) return fail(conn, 'المشرف كاتمك في هذه الغرفة.');
        if (!conn.handRaised) { conn.handRaised = true; conn.handRaisedAt = Date.now(); }
      } else {
        conn.handRaised = false; conn.handRaisedAt = 0;
      }
      broadcastRoom(room);
      return;
    }
    case 'deleteMessage': {
      const room = state.rooms[msg.roomId || conn.roomId];
      if (!room) return fail(conn, 'الغرفة غير موجودة.');
      if (!canModerate(conn, room)) return fail(conn, 'حذف الرسائل للمشرفين ومالك المنصة فقط.');
      const channel = room.channels.find((c) => c.id === msg.channelId);
      if (!channel) return;
      channel.messages = channel.messages.filter((m) => m.id !== msg.messageId);
      if (room.pinned && room.pinned.id === msg.messageId) room.pinned = null;
      saveState();
      for (const member of roomMembers(room.id)) {
        member.send({ type: 'messageDeleted', roomId: room.id, channelId: channel.id, messageId: msg.messageId });
      }
      broadcastRoom(room);
      return;
    }
    case 'pin':
    case 'unpin': {
      const room = state.rooms[msg.roomId || conn.roomId];
      if (!room) return fail(conn, 'الغرفة غير موجودة.');
      if (!canModerate(conn, room)) return fail(conn, 'التثبيت للمشرفين ومالك المنصة فقط.');
      if (msg.type === 'unpin') room.pinned = null;
      else {
        const channel = room.channels.find((c) => c.id === msg.channelId);
        const message = channel && channel.messages.find((m) => m.id === msg.messageId);
        if (!message) return fail(conn, 'الرسالة غير موجودة.');
        room.pinned = message;
      }
      saveState();
      broadcastRoom(room);
      return;
    }
    case 'joinVoice': {
      const room = state.rooms[conn.roomId];
      if (!room) return fail(conn, 'ادخل غرفة أولًا.');
      const voiceRoomId = msg.voiceRoomId || null;
      if (voiceRoomId && !room.voiceRooms.some((v) => v.id === voiceRoomId)) {
        return fail(conn, 'الغرفة الصوتية غير موجودة.');
      }
      if (voiceRoomId && mediaMode() === 'mesh' && conn.voiceRoomId !== voiceRoomId) {
        const occupants = roomMembers(room.id).filter((c) => c.voiceRoomId === voiceRoomId);
        if (occupants.length >= MESH_VOICE_LIMIT) {
          return fail(conn, `الغرفة الصوتية ممتلئة في وضع mesh (الحد ${MESH_VOICE_LIMIT} مشاركًا).`);
        }
      }
      const changedVoice = conn.voiceRoomId !== voiceRoomId;
      conn.voiceRoomId = voiceRoomId;
      if (!voiceRoomId) {
        conn.mic = false; conn.cam = false;
        conn.handRaised = false; conn.handRaisedAt = 0; conn.micGranted = false;
      } else if (changedVoice) {
        conn.handRaised = false; conn.handRaisedAt = 0;
        conn.micGranted = canModerate(conn, room) && !conn.mutedByAdmin;
        if (!conn.micGranted) conn.mic = false;
      }
      // SFU: الوسائط عبر LiveKit. Mesh: إشارات rtcSignal عبر هذا WebSocket.
      conn.send({ type: 'voiceJoined', roomId: room.id, voiceRoomId, mediaMode: mediaMode(), micGranted: conn.micGranted });
      broadcastRoom(room);
      return;
    }
    case 'rtcSignal': {
      // إشارات WebRTC mesh (عرض/جواب/ICE) بين حاضرين في الغرفة الصوتية نفسها.
      if (mediaMode() !== 'mesh') return fail(conn, 'إشارات mesh غير مفعّلة في وضع SFU.');
      const room = state.rooms[conn.roomId];
      if (!room || !conn.voiceRoomId) return fail(conn, 'ادخل غرفة صوتية أولًا.');
      const target = [...connections].find((c) => c.id === String(msg.to || ''));
      if (!target || target.id === conn.id || target.roomId !== room.id ||
          target.voiceRoomId !== conn.voiceRoomId) {
        return fail(conn, 'المشارك غير موجود في الغرفة الصوتية نفسها.');
      }
      const signal = msg.signal;
      if (!signal || typeof signal !== 'object' ||
          !['offer', 'answer', 'ice'].includes(signal.kind)) {
        return fail(conn, 'إشارة اتصال غير صالحة.');
      }
      if ((signal.kind === 'offer' || signal.kind === 'answer') &&
          (typeof signal.sdp !== 'string' || signal.sdp.length > 65536)) {
        return fail(conn, 'إشارة اتصال غير صالحة.');
      }
      if (signal.kind === 'ice' && signal.candidate != null &&
          (typeof signal.candidate !== 'object' ||
           JSON.stringify(signal.candidate).length > 4096)) {
        return fail(conn, 'إشارة اتصال غير صالحة.');
      }
      const now = Date.now();
      conn.signalTimes = conn.signalTimes.filter((t) => now - t < 10000);
      if (conn.signalTimes.length >= 240) return fail(conn, 'إشارات اتصال كثيرة بسرعة. انتظر قليلًا.');
      conn.signalTimes.push(now);
      target.send({
        type: 'rtcSignal', from: conn.id, fromUsername: conn.account.username,
        roomId: room.id, voiceRoomId: conn.voiceRoomId,
        signal: { kind: signal.kind, sdp: signal.sdp, candidate: signal.candidate },
      });
      return;
    }
    case 'mediaState': {
      conn.mic = Boolean(msg.mic) && conn.micGranted && !conn.mutedByAdmin;
      conn.cam = Boolean(msg.cam) && !conn.banned;
      const room = state.rooms[conn.roomId];
      if (room) broadcastRoom(room);
      return;
    }
    case 'liveStart': {
      const room = state.rooms[conn.roomId];
      if (!room) return fail(conn, 'ادخل غرفة أولًا.');
      if (room.live && room.live.hostId !== conn.id) {
        const hostConn = [...connections].find((c) => c.id === room.live.hostId && c.roomId === room.id);
        if (hostConn) return fail(conn, 'في لايف شغال بهالغرفة هسه، ما تقدر تسرقه. انتظر يخلص أو افتح لايف بغرفة ثانية 🔴');
      }
      // نقاط بدء اللايف مرة بالساعة كحد أقصى، منعًا لتكرار البدء والإيقاف
      const u = userRecord(conn.account.username);
      if (u && Date.now() - (u.lastLivePointsAt || 0) >= 60 * 60 * 1000) {
        u.points = (u.points || 0) + 10; u.lastLivePointsAt = Date.now();
      }
      room.live = { hostId: conn.id, hostUsername: conn.account.username, hostName: displayNameOf(conn), startedAt: Date.now(), hearts: 0, guests: [], battle: null };
      broadcastRoom(room); saveState(); return;
    }
    case 'liveStop': {
      const room = state.rooms[conn.roomId];
      if (room && room.live && (room.live.hostId === conn.id || conn.isOwner || isPlatformOwner(conn))) { room.live = null; broadcastRoom(room); saveState(); }
      return;
    }
    case 'liveInviteGuest': {
      const room = state.rooms[conn.roomId];
      if (!room || !room.live || room.live.hostId !== conn.id) return fail(conn, 'ابدأ اللايف أولًا.');
      const target = [...connections].find((c) => c.id === msg.targetId && c.roomId === room.id);
      if (!target) return fail(conn, 'المشاهد غير موجود.');
      target.liveGuestInvite = { roomId: room.id, hostId: conn.id, at: Date.now() };
      target.send({ type: 'liveGuestInvite', fromName: displayNameOf(conn), roomId: room.id });
      return;
    }
    case 'liveGuestAccept': {
      const room = state.rooms[conn.roomId];
      if (!room || !room.live) return;
      const invite = conn.liveGuestInvite;
      if (!invite || invite.roomId !== room.id || invite.hostId !== room.live.hostId ||
          Date.now() - invite.at > 5 * 60 * 1000) {
        return fail(conn, 'ما عندك دعوة صعود لهاللايف. اطلب من المضيف يدعيك أولًا 🎤');
      }
      if (conn.mutedByAdmin) return fail(conn, 'المشرف كاتمك في هذه الغرفة، ما تقدر تصعد بالمايك.');
      conn.liveGuestInvite = null;
      room.live.guests = room.live.guests || [];
      if (!room.live.guests.some((g) => g.id === conn.id)) room.live.guests.push({ id: conn.id, name: displayNameOf(conn) });
      conn.micGranted = true; conn.handRaised = false;
      conn.send({ type: 'micPermission', granted: true });
      broadcastRoom(room); saveState(); return;
    }
    case 'liveBattle': {
      const room = state.rooms[conn.roomId];
      if (!room || !room.live || room.live.hostId !== conn.id) return fail(conn, 'ابدأ اللايف أولًا.');
      const other = Object.values(state.rooms).find((r) => r.id !== room.id && r.live);
      if (!other) return fail(conn, 'ما في لايف ثاني هسه للتحدي. خلي شخص ثاني يفتح لايف بغرفة ثانية.');
      const endsAt = Date.now() + 5 * 60 * 1000;
      room.live.battle = { opponentName: other.live.hostName, opponentRoom: other.name, endsAt, myHearts: 0, theirHearts: 0 };
      other.live.battle = { opponentName: room.live.hostName, opponentRoom: room.name, endsAt, myHearts: 0, theirHearts: 0 };
      room.live.battleRoomId = other.id; other.live.battleRoomId = room.id;
      broadcastRoom(room); broadcastRoom(other); saveState(); return;
    }
    case 'liveHeart': {
      const room = state.rooms[conn.roomId];
      if (room && room.live) { room.live.hearts = (room.live.hearts || 0) + 1;
        if (room.live.battle && room.live.battleRoomId && state.rooms[room.live.battleRoomId]) {
          const other = state.rooms[room.live.battleRoomId];
          room.live.battle.myHearts = (room.live.battle.myHearts || 0) + 1;
          if (other.live && other.live.battle) { other.live.battle.theirHearts = (other.live.battle.theirHearts || 0) + 1; broadcastRoom(other); }
        }
        broadcastRoom(room); }
      return;
    }
    default:
      return fail(conn, 'نوع رسالة غير معروف.');
  }
}

loadRemoteState().catch((err) => { dbStatus = 'load-error: ' + err.message; console.error('تعذّر تحميل قاعدة البيانات:', err.message); }).finally(() => {
server.listen(PORT, HOST, () => {
  const addr = server.address();
  console.log(`شاتي يعمل على http://${HOST}:${addr.port}`);
  console.log(`مالك المنصة: ${OWNER_USERNAME} — فحص الصحة: http://localhost:${addr.port}/healthz`);
  console.log(mediaMode() === 'sfu'
    ? 'وضع الوسائط: LiveKit SFU ذاتي الاستضافة'
    : 'وضع الوسائط: WebRTC mesh لمجموعات صغيرة (Render)');
});
});
