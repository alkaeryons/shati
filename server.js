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
/* بصمة كلمة سر المالك الحالية: تُختم بها جلسة المالك، فإذا تغيّرت كلمة
 * السر (إعادة نشر بقيمة جديدة) تُبطَل كل جلسات المالك القديمة فورًا. */
const OWNER_PW_FINGERPRINT = OWNER_PASSWORD
  ? crypto.createHash('sha256').update('owner-session:' + OWNER_PASSWORD).digest('hex') : '';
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
  { name: 'سهرة عربية', category: 'general', topic: 'سهرة وأحاديث عربية', featured: true, capacity: 200 },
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
/* 💬 فقاعات دردشة مميزة للشراء بالعملات مثل الهدايا والإطارات:
 * شراء مرة وحدة ولبس دائم، وتبين بالدردشة العامة والخاصة.
 * المالك يجرّبها كلها مجانًا ويلبس أي وحدة فورًا (اختياره ينحفظ). */
const BUBBLE_CATALOG = [
  { id: 'sunset', name: 'غروب', icon: '🌅', cost: 50 },
  { id: 'ocean', name: 'محيط', icon: '🌊', cost: 50 },
  { id: 'neon', name: 'نيون', icon: '⚡', cost: 100 },
  { id: 'gold', name: 'ذهبي', icon: '👑', cost: 200 },
  { id: 'royal', name: 'ملكي', icon: '💜', cost: 300 },
  { id: 'diamond', name: 'ماسي', icon: '💎', cost: 500 },
];
const BUBBLE_IDS = new Set(BUBBLE_CATALOG.map((b) => b.id));
/* 🎨 ملصقات متحركة بمصاري: جاهزة تنشرى بالعملات وحدة وحدة،
 * وميزة «صناعة الملصقات» تنشرى مرة وحدة وبعدها العضو يصنع ملصقاته
 * الخاصة من صوره بلا دفع كل مرة. المالك عنده الكل مجانًا. */
const STICKER_CATALOG = [
  { id: 'heart', name: 'قلب نابض', icon: '❤️', anim: 'pulse', cost: 30 },
  { id: 'laugh', name: 'ضحكة', icon: '😂', anim: 'bounce', cost: 40 },
  { id: 'fire', name: 'نار', icon: '🔥', anim: 'flame', cost: 50 },
  { id: 'star', name: 'نجمة', icon: '⭐', anim: 'spin', cost: 60 },
  { id: 'rose', name: 'وردة', icon: '🌹', anim: 'sway', cost: 70 },
  { id: 'clap', name: 'تصفيق', icon: '👏', anim: 'clap', cost: 80 },
  { id: 'kiss', name: 'قبلة', icon: '💋', anim: 'pulse', cost: 90 },
  { id: 'bolt', name: 'برق', icon: '⚡', anim: 'flash', cost: 100 },
  { id: 'cat', name: 'قطة', icon: '🐱', anim: 'bounce', cost: 120 },
  { id: 'bear', name: 'دب', icon: '🐻', anim: 'sway', cost: 150 },
  { id: 'crown', name: 'تاج', icon: '👑', anim: 'float', cost: 200 },
  { id: 'rocket', name: 'صاروخ', icon: '🚀', anim: 'fly', cost: 300 },
];
const STICKER_IDS = new Set(STICKER_CATALOG.map((x) => x.id));
const STICKER_ANIMS = ['pulse', 'bounce', 'spin', 'shake', 'flame', 'sway', 'float', 'flash', 'fly', 'clap'];
const STICKER_MAKER_COST = 300;
const CUSTOM_STICKER_LIMIT = 20;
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
      bubbles: BUBBLE_CATALOG.map((b) => ({ ...b })),
      stickers: STICKER_CATALOG.map((x) => ({ ...x })),
      gifts: [
        { id: 'rose', name: 'وردة', icon: '🌹', cost: 10, animated: 'rose' },
        { id: 'envelope', name: 'ظرف', icon: '📨', cost: 50, animated: 'envelope' },
        { id: 'hibiscus', name: 'كركديه', icon: '🌺', cost: 60, animated: 'hibiscus' },
        { id: 'redrose', name: 'وردة حمراء', icon: '🌹', cost: 80, animated: 'redrose' },
        { id: 'cherry', name: 'كرز', icon: '🍒', cost: 90, animated: 'cherry' },
        { id: 'loveletter', name: 'رسالة حب', icon: '💌', cost: 100, animated: 'loveletter' },
        { id: 'beer', name: 'كأس بيرة', icon: '🍺', cost: 180, animated: 'beer' },
        { id: 'heartbreak', name: 'قلب مكسور', icon: '💔', cost: 200, animated: 'heartbreak' },
        { id: 'whiskey', name: 'كأس ويسكي', icon: '🥃', cost: 220, animated: 'whiskey' },
        { id: 'heartmend', name: 'قلب يتعافى', icon: '❤️‍🩹', cost: 250, animated: 'heartmend' },
        { id: 'heartfire', name: 'قلب ناري', icon: '❤️‍🔥', cost: 300, animated: 'heartfire' },
        { id: 'scooter', name: 'سكوتر', icon: '🛴', cost: 350, animated: 'scooter' },
        { id: 'heartgift', name: 'قلب هدية', icon: '💝', cost: 400, animated: 'heartgift' },
        { id: 'mouth', name: 'فم', icon: '👄', cost: 140, animated: 'mouth' },
        { id: 'lipbite', name: 'عضّة شفة', icon: '🫦', cost: 160, animated: 'lipbite' },
        { id: 'pinkkiss', name: 'قبلة وردية', icon: '💋', cost: 170, animated: 'pinkkiss' },
        { id: 'hearthands', name: 'قلب باليدين', icon: '🫶🏻', cost: 180, animated: 'hearthands' },
        { id: 'hug', name: 'حضن', icon: '🫂', cost: 260, animated: 'hug' },
        { id: 'bride', name: 'عروس', icon: '👰🏻', cost: 2800, animated: 'bride' },
        { id: 'groom', name: 'عريس', icon: '🤵‍♂️', cost: 2800, animated: 'groom' },
        { id: 'coffee', name: 'قهوة', icon: '☕', cost: 20, animated: 'coffee' },
        { id: 'star', name: 'نجمة', icon: '⭐', cost: 50, animated: 'star' },
        { id: 'crown', name: 'تاج', icon: '👑', cost: 100, animated: 'crown' },
        { id: 'rocket', name: 'صاروخ', icon: '🚀', cost: 200, animated: 'rocket' },
        { id: 'kiss', name: 'قبلة', icon: '💋', cost: 150, animated: 'kiss' },
        { id: 'butterfly', name: 'فراشة', icon: '🦋', cost: 250, animated: 'butterfly' },
        { id: 'coins', name: 'رش أموال ورقية', icon: '💵', cost: 300, animated: 'coins' },
        { id: 'bag', name: 'كيس أموال', icon: '💰', cost: 400, animated: 'bag' },
        { id: 'car', name: 'سيارة', icon: '🚗', cost: 500, animated: 'car' },
        { id: 'octopus', name: 'أخطبوط', icon: '🐙', cost: 700, animated: 'octopus' },
        { id: 'whale', name: 'حوت', icon: '🐋', cost: 1000, animated: 'whale' },
        { id: 'peacock', name: 'طاووس', icon: '🦚', cost: 1200, animated: 'peacock' },
        { id: 'tiger', name: 'نمر', icon: '🐅', cost: 1800, animated: 'tiger' },
        { id: 'lion', name: 'أسد', icon: '🦁', cost: 2000, animated: 'lion' },
        { id: 'eagle', name: 'نسر', icon: '🦅', cost: 2500, animated: 'eagle' },
        { id: 'ship', name: 'سفينة', icon: '🛳️', cost: 3000, animated: 'ship' },
        { id: 'dragon', name: 'تنين', icon: '🐉', cost: 4500, animated: 'dragon' },
        { id: 'yacht', name: 'يخت', icon: '🛥️', cost: 5000, animated: 'yacht' },
        { id: 'plane', name: 'طائرة', icon: '✈️', cost: 8000, animated: 'plane' },
      ],
      ads: [], creatorSharePercent: 70,
      paypalEmail: process.env.PAYPAL_EMAIL || '', // حساب الدفع خاص بالمالك، ما ينعرض عامًا أبدًا
      terms: 'كل شيء مجاني: الغرف والمجتمعات والمجموعات. الهدايا وإطارات الملف الشخصي وفقاعات الدردشة والملصقات بالعملات المدفوعة فقط: اختر باقة عملات فينشأ طلب برقم، ثم حدّث ليان على الخاص وهي تعطيك حساب الدفع بينك وبينها فقط. الدفع فقط للحساب الذي تعطيك إياه ليان داخل البرنامج، ولا أحد يطلب كلمة سرك أو أي رمز. ويفعّل صاحب المنصة طلبك بعد أن يتأكد أن المال وصل إلى حسابه فعلًا.',
      refund: 'العملات والهدايا والإطارات وفقاعات الدردشة المستعملة لا تُسترد. وعند أي مشكلة في الدفع راجع المالك.',
    },
    orders: {}, transactions: [], audit: [], payoutRequests: {},
  };
}
function normalizeCommerce(input) {
  const base = defaultCommerce();
  base.settings.gifts.sort((a, b) => (a.cost || 0) - (b.cost || 0));
  if (!input || typeof input !== 'object') return base;
  const settings = { ...base.settings, ...(input.settings || {}) };
  settings.plans = { ...base.settings.plans, ...((input.settings && input.settings.plans) || {}) };
  if (!Array.isArray(settings.gifts) || !settings.gifts.length) settings.gifts = base.settings.gifts;
  settings.gifts = settings.gifts.filter((g) => g && !['dragonface', 'daisy', 'blossom', 'bottle', 'cheetah'].includes(g.id)); // هدايا انشالت بقرار المالك، والتنين الكامل باقي
  if (!Array.isArray(settings.ads)) settings.ads = [];
  // كل شيء مجاني إلا باقات العملات والهدايا (قرار المالك 2026-12-14)
  for (const plan of Object.values(settings.plans)) {
    if (plan.type === 'coins') { if (!(plan.priceCents > 0)) plan.priceCents = (base.settings.plans[plan.id] || {}).priceCents || 199; }
    else plan.priceCents = 0;
  }
  for (const g of settings.gifts) { if (!(g.cost > 0)) g.cost = (base.settings.gifts.find((x) => x.id === g.id) || {}).cost || 10; }
  // هدايا كبيرة متحركة جديدة (رش فلوس ورقية/سيارة/حوت/أسد): تنضاف للبيانات القديمة المحفوظة كمان
  for (const bg of base.settings.gifts) {
    const existing = settings.gifts.find((g) => g.id === bg.id);
    if (!existing) settings.gifts.push({ ...bg });
    else { if (bg.animated && !existing.animated) existing.animated = bg.animated; if (bg.id === 'coins') { existing.name = bg.name; existing.icon = bg.icon; }
      // أسماء هدايا افتراضية قديمة بالعامية تُستبدل بأسماء الفصحى، وتخصيص المالك يبقى
      if (['بوسة', 'بوسة وردية', 'رش فلوس ورقية', 'كيس فلوس', 'طيارة'].includes(existing.name)) existing.name = bg.name; }
  }
  settings.gifts.sort((a, b) => (a.cost || 0) - (b.cost || 0)); // الهدايا مرتبة من الأرخص للأغلى
  settings.frames = FRAME_CATALOG.map((f) => ({ ...f })); // أسعار الإطارات ثابتة بالعملات
  settings.bubbles = BUBBLE_CATALOG.map((b) => ({ ...b })); // أسعار الفقاعات ثابتة بالعملات
  settings.stickers = STICKER_CATALOG.map((x) => ({ ...x })); // أسعار الملصقات ثابتة بالعملات
  if (typeof settings.terms === 'string' && settings.terms.includes('الهدايا وإطارات البروفايل بس')) {
    settings.terms = settings.terms.replace('الهدايا وإطارات البروفايل بس', 'الهدايا وإطارات البروفايل وفقاعات الدردشة بس');
  }
  if (typeof settings.refund === 'string' && settings.refund.includes('الهدايا والإطارات المستعملة')) {
    settings.refund = settings.refund.replace('الهدايا والإطارات المستعملة', 'الهدايا والإطارات وفقاعات الدردشة المستعملة');
  }
  if (typeof settings.paypalEmail !== 'string') settings.paypalEmail = base.settings.paypalEmail;
  if (typeof settings.terms === 'string' && settings.terms.includes('ادفع عبر PayPal للمالك')) {
    settings.terms = base.settings.terms; // شروط قديمة فيها حساب دفع عام، تتبدل بصيغة الشراء عبر ليان
  }
  if (typeof settings.terms === 'string' && settings.terms.includes('القروبات') &&
      settings.terms.includes('كلّم ليان خاص')) {
    settings.terms = base.settings.terms; // الشروط الافتراضية القديمة بالعامية تُستبدل بصيغة الفصحى
  }
  if (typeof settings.refund === 'string' && settings.refund.includes('أي مشكلة بالدفع راجع المالك')) {
    settings.refund = settings.refund.replace('أي مشكلة بالدفع راجع المالك', 'وعند أي مشكلة في الدفع راجع المالك');
  }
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
  if (k === String(OWNER_USERNAME).toLowerCase()) {
    return FRAME_IDS.has(state.ownerFrame) ? state.ownerFrame : 'none';
  }
  const user = userRecord(k);
  if (!user) return 'none';
  ensureUserFields(user);
  return FRAME_IDS.has(user.frame) && user.ownedFrames.includes(user.frame) ? user.frame : 'none';
}
function ownedBubblesOf(key) {
  const k = String(key || '').trim().toLowerCase();
  if (k === String(OWNER_USERNAME).toLowerCase()) return BUBBLE_CATALOG.map((b) => b.id);
  const user = userRecord(k);
  if (!user) return [];
  ensureUserFields(user);
  return [...user.ownedBubbles];
}
function bubbleOf(key) {
  const k = String(key || '').trim().toLowerCase();
  if (!k) return 'none';
  if (k === String(OWNER_USERNAME).toLowerCase()) {
    // اختيار المالك ينحفظ حتى يجرّب كل الفقاعات ويلبس أي وحدة فورًا
    return BUBBLE_IDS.has(state.ownerBubble) ? state.ownerBubble : 'none';
  }
  const user = userRecord(k);
  if (!user) return 'none';
  ensureUserFields(user);
  return BUBBLE_IDS.has(user.bubble) && user.ownedBubbles.includes(user.bubble) ? user.bubble : 'none';
}
function ownedStickersOf(key) {
  const k = String(key || '').trim().toLowerCase();
  if (k === String(OWNER_USERNAME).toLowerCase()) return STICKER_CATALOG.map((x) => x.id);
  const user = userRecord(k);
  if (!user) return [];
  ensureUserFields(user);
  return [...user.ownedStickers];
}
function stickerMakerOf(key) {
  const k = String(key || '').trim().toLowerCase();
  if (k === String(OWNER_USERNAME).toLowerCase()) return true;
  const user = userRecord(k);
  if (!user) return false;
  ensureUserFields(user);
  return Boolean(user.stickerMaker);
}
function customStickersOf(key) {
  const k = String(key || '').trim().toLowerCase();
  if (k === String(OWNER_USERNAME).toLowerCase()) {
    if (!Array.isArray(state.ownerStickers)) state.ownerStickers = [];
    return state.ownerStickers;
  }
  const user = userRecord(k);
  if (!user) return [];
  ensureUserFields(user);
  return user.customStickers;
}
function cleanCustomSticker(x) {
  if (!x || typeof x !== 'object') return null;
  if (!validCover(x.image)) return null;
  return { id: String(x.id || '').slice(0, 60), name: cleanText(x.name, 30) || 'ملصقي',
    image: x.image, anim: STICKER_ANIMS.includes(x.anim) ? x.anim : 'pulse',
    at: Number(x.at) || 0 };
}
/* سجل محذوفات الأساسيات: غرفة/مجتمع أساسي حذفه المالك ما يرجع بعد
 * إعادة التشغيل. الغرف تُعرَّف بالاسم (كما في منطق البذور)، والمجتمعات بالمعرّف. */
const cleanDeletedSeeds = (v) => (Array.isArray(v)
  ? [...new Set(v.map((x) => lowerEarly(x)).filter(Boolean))].slice(0, 100) : []);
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
    commerce: normalizeCommerce(null),
    safety: { blockedWords: [] },
    reports: [], moderationLog: [],
    analytics: { joins: 0, messages: 0, peakOnline: 0, days: {} },
    posts: [], stories: [], videos: {}, pendingRooms: [], market: [],
    ownerBubble: 'diamond', // فقاعة المالك الملبوسة (يجرّب الكل مجانًا)
    ownerFrame: 'diamond', // إطار المالك الملبوس (يجرّب الكل مجانًا ويقدر يشيله)
    ownerHandle: '', // نك نيم المالك @... (فريد، مثل التيك توك)
    ownerHideOnline: false, // وضع المخفي للمالك: لا يظهر متصلًا الآن للآخرين
    ownerStickers: [], // ملصقات المالك الخاصة المصنوعة
    avatars: {}, // key (usernameLower | guest:<id> | guest-xxxx) -> data URL صورة بروفايل مضغوطة
    community: defaultCommunity(),
    deletedSeedRooms: [], // أسماء غرف أساسية حذفها المالك نهائيًا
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
  room.banAliases = room.banAliases && typeof room.banAliases === 'object' ? room.banAliases : {};
  room.mutedUsers = room.mutedUsers && typeof room.mutedUsers === 'object' ? room.mutedUsers : {};
  if (!Array.isArray(room.channels) || !room.channels.length) {
    room.channels = [{ id: newId(), name: 'عام', messages: [] }];
  }
  if (!Array.isArray(room.voiceRooms) || !room.voiceRooms.length) {
    room.voiceRooms = [{ id: newId(), name: 'المجلس الصوتي' }];
  }
  // غرفة مكالمة خاصة (عشوائية/قريبين): مخفية ولا يدخلها ثالث.
  // الغرف القديمة قبل العلم تُكشف باسمها ومالكها وانتهائها القريب.
  room.callParticipants = Array.isArray(room.callParticipants)
    ? [...new Set(room.callParticipants.map((x) => lowerEarly(x)).filter(Boolean))].slice(0, 4) : [];
  if (!room.callRoom && lowerEarly(room.ownerUsername) === lowerEarly(OWNER_USERNAME) &&
      room.expiresAt && ['📹 مكالمة عشوائية', '🎙️ مكالمة صوت عشوائية', '📹 مكالمة قريبين', '📹 مكالمة القريبين'].includes(room.name)) {
    room.callRoom = true;
    if (!room.callParticipants.length) room.callParticipants = Object.keys(room.mods || {});
  }
  room.callRoom = Boolean(room.callRoom);
  if (room.name === 'سهرة عربية' && room.topic === 'سهرة وسوالف عربية') room.topic = 'سهرة وأحاديث عربية';
  if (room.callRoom) {
    // طرفا المكالمة مشاركان بس، مو مشرفين: ما يثبّتون/يقفلون الخاص/يحذفون
    room.mods = {}; room.modRanks = {}; room.privateEnabled = true; room.capacity = 2;
  }
  // لايف محفوظ بلا مضيف متصل بعد إعادة التشغيل = شبح، لا يبقى معلنًا
  room.live = null;
  // تقليم الرسائل الصوتية الكبيرة من الحالة مثل الصور: آخر ١٠ بكل قناة
  for (const ch of room.channels) {
    if (!Array.isArray(ch.messages)) { ch.messages = []; continue; }
    let keptAudio = 0;
    for (let i = ch.messages.length - 1; i >= 0; i -= 1) {
      if (!ch.messages[i] || !ch.messages[i].audio) continue;
      keptAudio += 1;
      if (keptAudio > 10) { delete ch.messages[i].audio; ch.messages[i].text ||= '🎤 رسالة صوتية قديمة'; }
    }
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
        reports: Array.isArray(parsed.reports) ? parsed.reports.slice(-500) : [],
        moderationLog: Array.isArray(parsed.moderationLog) ? parsed.moderationLog : [],
        analytics: parsed.analytics || { joins: 0, messages: 0, peakOnline: 0, days: {} },
        posts: Array.isArray(parsed.posts) ? parsed.posts.slice(-200) : [],
        stories: Array.isArray(parsed.stories) ? parsed.stories.slice(-200) : [],
        videos: parsed.videos && typeof parsed.videos === 'object' ? parsed.videos : {},
        pendingRooms: Array.isArray(parsed.pendingRooms) ? parsed.pendingRooms.slice(-100) : [],
        market: Array.isArray(parsed.market) ? parsed.market.slice(0, 100) : [],
        community: normalizeCommunity(parsed.community, parsed.users),
        avatars: normalizeAvatars(parsed.avatars),
        ownerBubble: BUBBLE_IDS.has(parsed.ownerBubble) || parsed.ownerBubble === 'none' ? parsed.ownerBubble : 'diamond',
        ownerFrame: FRAME_IDS.has(parsed.ownerFrame) || parsed.ownerFrame === 'none' ? parsed.ownerFrame : 'diamond',
        ownerHandle: typeof parsed.ownerHandle === 'string' ? parsed.ownerHandle : '',
        ownerHideOnline: Boolean(parsed.ownerHideOnline),
        ownerStickers: Array.isArray(parsed.ownerStickers) ? parsed.ownerStickers.map(cleanCustomSticker).filter(Boolean).slice(0, 20) : [],
        deletedSeedRooms: cleanDeletedSeeds(parsed.deletedSeedRooms),
      };
      if (!state.categories.length) state.categories = DEFAULT_CATEGORIES;
      for (const room of Object.values(state.rooms)) normalizeRoom(room);
      // غرف عربية أولية إن غابت (ترقية من نسخة أقدم)، بلا تكرار بالاسم
      // ولا إحياء لغرفة أساسية حذفها المالك قصدًا
      const names = new Set(Object.values(state.rooms).map((r) => lowerEarly(r.name)));
      for (const seed of SEED_ROOMS) {
        if (!names.has(lowerEarly(seed.name)) &&
            !state.deletedSeedRooms.includes(lowerEarly(seed.name))) {
          const room = makeRoom({ ...seed, ownerUsername: OWNER_USERNAME, permanent: true });
          state.rooms[room.id] = room;
        }
      }
    }
  }
} catch (err) {
  console.error('تعذّرت قراءة ملف البيانات، سيبدأ الخادم بحالة جديدة:', err.message);
  try {
    if (fs.existsSync(DATA_FILE)) {
      const backup = DATA_FILE + '.corrupt-' + Date.now();
      fs.renameSync(DATA_FILE, backup);
      console.error('حُفظت نسخة الملف التالف:', backup);
    }
  } catch (backupErr) { console.error('تعذّر حفظ نسخة الملف التالف:', backupErr.message); }
}
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
let dbStatus = DATABASE_URL ? 'configured' : 'not-configured';
/* حارس أمان: إذا فشل تحميل Neon لا نحفظ فوقها أبدًا، حتى لا نمسح
 * البيانات الحقيقية بحالة محلية فارغة/قديمة. يبقى الحفظ المحلي فقط. */
let dbLoadFailed = false;
let dbLoadComplete = !DATABASE_URL;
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
  } catch (err) {
    if (err && err.cause) err.message += ' (' + (err.cause.code || err.cause.message || 'cause') + ')';
    throw err;
  } finally { clearTimeout(timer); }
}
let remoteSaveTimer = null;
/* طابور وعود: كل حفظ Neon ينتظر اللي قبله، حتى ما يوصل حفظ قديم متأخر
 * ويكتب فوق حالة أحدث (سباق كان ممكنًا مع طلبات متوازية). */
let remoteSaveChain = Promise.resolve();
let remoteSaveRetryTimer = null;
function queueRemoteSave() {
  if (!DATABASE_URL || dbLoadFailed || !dbLoadComplete) return remoteSaveChain;
  const snapshot = JSON.stringify(state);
  remoteSaveChain = remoteSaveChain.then(() => {
    if (dbLoadFailed) return null;
    return neonQuery('INSERT INTO shati_state (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data',
      [snapshot]);
  }).then(() => {
      if (!dbLoadFailed) dbStatus = 'saved';
      if (remoteSaveRetryTimer) { clearTimeout(remoteSaveRetryTimer); remoteSaveRetryTimer = null; }
    })
    .catch((err) => {
      dbStatus = 'save-error: ' + err.message;
      console.error('تعذّر الحفظ بقاعدة البيانات:', err.message);
      // إعادة محاولة بأحدث حالة (مو اللقطة القديمة) حتى ما تضيع آخر تغييرات
      if (!dbLoadFailed && !remoteSaveRetryTimer) {
        remoteSaveRetryTimer = setTimeout(() => { remoteSaveRetryTimer = null; queueRemoteSave(); }, 10000);
        if (remoteSaveRetryTimer.unref) remoteSaveRetryTimer.unref();
      }
    });
  return remoteSaveChain;
}
function saveRemoteState() {
  if (!DATABASE_URL || dbLoadFailed || !dbLoadComplete) return;
  clearTimeout(remoteSaveTimer);
  remoteSaveTimer = setTimeout(() => { queueRemoteSave(); }, 1000);
}
async function loadRemoteState() {
  if (!DATABASE_URL) return;
  try {
  await neonQuery('CREATE TABLE IF NOT EXISTS shati_state (id int PRIMARY KEY, data jsonb NOT NULL)');
  const result = await neonQuery('SELECT data FROM shati_state WHERE id = 1');
  const parsed = result.rows && result.rows[0] && result.rows[0].data;
  if (!parsed) { dbLoadComplete = true; saveRemoteState(); return; } // قاعدة جديدة فارغة: أول حفظ مشروع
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
  state.community = normalizeCommunity(parsed.community, parsed.users);
  state.avatars = normalizeAvatars(parsed.avatars);
  state.ownerBubble = BUBBLE_IDS.has(parsed.ownerBubble) || parsed.ownerBubble === 'none' ? parsed.ownerBubble : 'diamond';
  state.ownerFrame = FRAME_IDS.has(parsed.ownerFrame) || parsed.ownerFrame === 'none' ? parsed.ownerFrame : 'diamond';
  state.ownerHandle = typeof parsed.ownerHandle === 'string' ? parsed.ownerHandle : '';
  state.ownerHideOnline = Boolean(parsed.ownerHideOnline);
  state.ownerStickers = Array.isArray(parsed.ownerStickers) ? parsed.ownerStickers.map(cleanCustomSticker).filter(Boolean).slice(0, 20) : [];
  state.reports = Array.isArray(parsed.reports) ? parsed.reports.slice(-500) : [];
  state.moderationLog = Array.isArray(parsed.moderationLog) ? parsed.moderationLog : [];
  state.analytics = parsed.analytics || state.analytics;
  state.safety = parsed.safety && Array.isArray(parsed.safety.blockedWords) ? parsed.safety : { blockedWords: [] };
  state.categories = Array.isArray(parsed.categories) && parsed.categories.length
    ? parsed.categories.filter((c) => c && CATEGORY_IDS.has(c.id)) : DEFAULT_CATEGORIES;
  if (!state.categories.length) state.categories = DEFAULT_CATEGORIES;
  state.deletedSeedRooms = cleanDeletedSeeds(parsed.deletedSeedRooms);
  for (const room of Object.values(state.rooms)) normalizeRoom(room);
  const names = new Set(Object.values(state.rooms).map((r) => lowerEarly(r.name)));
  for (const seed of SEED_ROOMS) {
    if (!names.has(lowerEarly(seed.name)) &&
        !state.deletedSeedRooms.includes(lowerEarly(seed.name))) {
      const room = makeRoom({ ...seed, ownerUsername: OWNER_USERNAME, permanent: true });
      state.rooms[room.id] = room;
    }
  }
  dbLoadComplete = true;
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
  clearTimeout(saveTimer); clearTimeout(remoteSaveTimer); clearTimeout(remoteSaveRetryTimer);
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) { console.error('تعذّر الحفظ المحلي عند الإيقاف:', err.message); }
  if (DATABASE_URL && !dbLoadFailed && dbLoadComplete) {
    // آخر لقطة تنضم لآخر الطابور وتنتظر أي حفظ جارٍ قبلها
    try { await queueRemoteSave(); }
    catch (err) { console.error('تعذّر الحفظ بقاعدة البيانات عند الإيقاف:', err.message); }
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
  const clean = value.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').trim();
  // قصّ بنقاط Unicode حتى ما ينكسر الإيموجي بنص زوج surrogate
  return Array.from(clean).slice(0, max).join('');
}
const textLen = (value) => Array.from(String(value || '')).length;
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
  const now = Date.now();
  const mine = [];
  for (const [hash, sess] of Object.entries(state.sessions)) {
    if (!sess || sess.expires < now) delete state.sessions[hash];
    else if (lower(sess.username) === lower(username)) mine.push([hash, sess.expires || 0]);
  }
  mine.sort((a, b) => b[1] - a[1]);
  for (const [hash] of mine.slice(19)) delete state.sessions[hash];
  const token = crypto.randomBytes(32).toString('hex');
  const ttl = role === 'guest' ? 24 * 60 * 60 * 1000 : SESSION_MS;
  state.sessions[sha256(token)] = {
    username, displayName: displayName || username, role, expires: Date.now() + ttl,
    ...(role === 'owner' ? { ownerPw: OWNER_PW_FINGERPRINT } : {}),
  };
  saveState();
  return token;
}
function sessionHashFromRequest(req) {
  const match = String(req.headers.cookie || '').match(/(?:^|;\s*)session=([a-f0-9]{64})/);
  return match ? sha256(match[1]) : '';
}
function sessionStillValid(hash) {
  if (!hash) return false;
  const sess = state.sessions[hash];
  if (!sess || sess.expires < Date.now()) return false;
  if (sess.role !== 'owner' && state.globalBans[lower(sess.username)]) return false;
  if (sess.role === 'owner' && sess.ownerPw !== OWNER_PW_FINGERPRINT) return false;
  return true;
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
  // جلسة مالك من قبل تغيير كلمة السر (أو بلا بصمة) ما عادت صالحة
  if (sess.role === 'owner' && sess.ownerPw !== OWNER_PW_FINGERPRINT) {
    delete state.sessions[sha256(match[1])]; saveState();
    return null;
  }
  return sess;
}
function isSecureRequest(req) {
  return Boolean(req.socket.encrypted) ||
    (TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');
}
function sessionCookie(req, token) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  const sess = state.sessions[sha256(token)];
  const ttl = sess && sess.role === 'guest' ? 24 * 60 * 60 : SESSION_MS / 1000;
  return `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${ttl}${secure}`;
}

/* ---------------- ملفات وأمان وتحليلات ---------------- */

/* نك نيم فريد مثل التيك توك @gjkl509: كل شخص واحد بس، ما يتكرر أبدًا.
 * ينحفظ عند المستخدم (user.handle) وعند المالك (state.ownerHandle)،
 * واللي ما عنده نك نيم ينولّد له واحد تلقائيًا من اسمه. */
const HANDLE_RE = /^[a-z0-9][a-z0-9_.]{2,23}$/;
const RESERVED_HANDLES = new Set(['admin','administrator','owner','support','system','mujtamaai','shati','moderator','mod','official','help','root','null','undefined','guest']);
function validHandle(h) {
  return typeof h === 'string' && HANDLE_RE.test(h) && !h.endsWith('.') && !h.includes('..');
}
function handleTaken(handle, exceptKey) {
  const h = lower(handle);
  if (exceptKey !== lower(OWNER_USERNAME) && lower(state.ownerHandle || '') === h) return true;
  if (exceptKey === lower(OWNER_USERNAME) && lower(state.ownerHandle || '') === h) return false;
  for (const [k, u] of Object.entries(state.users || {})) {
    if (k !== exceptKey && u && lower(u.handle || '') === h) return true;
  }
  return false;
}
function makeHandle(username, exceptKey) {
  let base = lower(username).replace(/[^a-z0-9_.]/g, '').replace(/\.{2,}/g, '.').replace(/^[_.]+/, '').replace(/[_.]+$/, '').slice(0, 20).replace(/[_.]+$/, '');
  if (base.length < 3) {
    let hash = 0;
    for (const ch of String(username || '')) hash = ((hash * 31) + ch.codePointAt(0)) >>> 0;
    base = 'user' + (100 + (hash % 9900));
  }
  if (RESERVED_HANDLES.has(base)) base = base + '1';
  let candidate = base;
  for (let i = 1; handleTaken(candidate, exceptKey) || RESERVED_HANDLES.has(candidate); i += 1) {
    candidate = (base.slice(0, 20) + i).slice(0, 24);
  }
  return candidate;
}
function handleOf(key) {
  const k = lower(key);
  if (!k || k.startsWith('guest:')) return '';
  if (k === lower(OWNER_USERNAME)) {
    if (!validHandle(state.ownerHandle) || handleTaken(state.ownerHandle, k)) {
      state.ownerHandle = makeHandle(OWNER_USERNAME, k); saveState();
    }
    return state.ownerHandle;
  }
  const user = userRecord(k);
  if (!user) return '';
  if (!validHandle(user.handle) || RESERVED_HANDLES.has(user.handle) || handleTaken(user.handle, k)) {
    user.handle = makeHandle(user.username || k, k); saveState();
  }
  return user.handle;
}
function ensureUserFields(user) {
  if (!user || typeof user !== 'object') return null;
  user.coins = Math.max(0, Math.floor(user.coins || 0));
  user.vipUntil = user.vipUntil || 0;
  user.bio = user.bio || '';
  user.hideOnline = Boolean(user.hideOnline); // وضع المخفي: إخفاء متصل الآن/آخر ظهور عن الآخرين
  if (user.username && lower(user.username) !== lower(OWNER_USERNAME)) handleOf(lower(user.username));
  user.frame = FRAME_IDS.has(user.frame) ? user.frame : 'none';
  if (!Array.isArray(user.ownedFrames)) user.ownedFrames = [];
  user.ownedFrames = [...new Set(user.ownedFrames.filter((f) => FRAME_IDS.has(f)))];
  // اللي كان لابس إطار من قبل (مجاني قديمًا) يضل عنده، ما ينخصم منه شي
  if (user.frame !== 'none' && !user.ownedFrames.includes(user.frame)) user.ownedFrames.push(user.frame);
  user.bubble = BUBBLE_IDS.has(user.bubble) ? user.bubble : 'none';
  if (!Array.isArray(user.ownedBubbles)) user.ownedBubbles = [];
  user.ownedBubbles = [...new Set(user.ownedBubbles.filter((b) => BUBBLE_IDS.has(b)))];
  if (user.bubble !== 'none' && !user.ownedBubbles.includes(user.bubble)) user.ownedBubbles.push(user.bubble);
  if (!Array.isArray(user.ownedStickers)) user.ownedStickers = [];
  user.ownedStickers = [...new Set(user.ownedStickers.filter((x) => STICKER_IDS.has(x)))];
  user.stickerMaker = Boolean(user.stickerMaker);
  if (!Array.isArray(user.customStickers)) user.customStickers = [];
  user.customStickers = user.customStickers.map(cleanCustomSticker).filter(Boolean)
    .slice(0, CUSTOM_STICKER_LIMIT);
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
      return { username: OWNER_USERNAME, handle: handleOf(lower(OWNER_USERNAME)), avatar: avatarOf(lower(OWNER_USERNAME)),
        bio: '👑 مالك المنصة', frame: 'diamond', ownedFrames: FRAME_CATALOG.map((f) => f.id),
        bubble: bubbleOf(lower(OWNER_USERNAME)), ownedBubbles: BUBBLE_CATALOG.map((b) => b.id),
        ownedStickers: STICKER_CATALOG.map((x) => x.id), stickerMaker: true, vip: true, vipUntil: 0, level: 50, points: 9999,
        followers: 0, following: 0, friends: 0, followerNames: [], followingNames: [],
        achievements: ['👑 مالك المنصة'], hideOnline: presenceHidden(lower(OWNER_USERNAME)), online: !presenceHidden(lower(OWNER_USERNAME)) && commIsOnlineKey(lower(OWNER_USERNAME)), stats: { messages: 0, giftsSent: 0, giftsReceived: 0, quizCorrect: 0, tipsReceived: 0 } };
    }
    return null;
  }
  return {
    username: user.username, handle: handleOf(lower(user.username)), avatar: avatarOf(lower(user.username)), bio: user.bio, frame: frameOf(lower(user.username)), ownedFrames: ownedFramesOf(lower(user.username)),
    bubble: bubbleOf(lower(user.username)), ownedBubbles: ownedBubblesOf(lower(user.username)),
    ownedStickers: ownedStickersOf(lower(user.username)), stickerMaker: stickerMakerOf(lower(user.username)), vip: user.vipUntil > Date.now(),
    vipUntil: user.vipUntil, level: levelOf(user), points: user.points,
    followers: user.followers.length, following: user.following.length, friends: user.friends.length, followerNames: user.followers.slice(-30), followingNames: user.following.slice(-30),
    achievements: achievementsOf(user), hideOnline: presenceHidden(lower(user.username)), online: !presenceHidden(lower(user.username)) && commIsOnlineKey(lower(user.username)), stats: user.stats,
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
/* وضع المخفي: إعداد محفوظ بالحساب (وللمالك بـstate.ownerHideOnline).
 * من فعّله لا يظهر «متصل الآن» ولا آخر ظهور للآخرين، ولا يدخل قوائم
 * المتصلين، مع بقاء وجوده الفعلي داخل غرفة/صوت كما هو (مو اختفاء كامل). */
function presenceHidden(key) {
  const k = lower(key);
  if (!k || k === LIYAN_KEY || k.startsWith('guest:')) return false;
  if (k === lower(OWNER_USERNAME)) return Boolean(state.ownerHideOnline);
  const u = userRecord(k);
  return Boolean(u && u.hideOnline);
}
function setPresenceHidden(key, hide) {
  const k = lower(key);
  if (k === lower(OWNER_USERNAME)) state.ownerHideOnline = Boolean(hide);
  else {
    const u = ensureUserFields(userRecord(k));
    if (!u) return false;
    u.hideOnline = Boolean(hide);
  }
  if (hide) { // امسح أي أثر حضور سابق فورًا
    commPresence.delete(k);
    for (const map of commRoomPresence.values()) map.delete(k);
  }
  saveState();
  return true;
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
function publicSettings(username) {
  // حساب الدفع ما يبين إلا لصاحب المنصة نفسه، ولا بأي واجهة عامة
  const s = { ...state.commerce.settings };
  if (!username || lower(username) !== lower(OWNER_USERNAME)) delete s.paypalEmail;
  return s;
}
function commercePublic(username) {
  refreshExpiries();
  const user = username ? userRecord(username) : null;
  return {
    settings: publicSettings(username), market: state.market || [],
    paymentConfigured: paymentConfigured(),
    paymentProvider: paymentConfigured() ? 'stripe' : null,
    balance: user ? Math.max(0, Math.floor(user.coins || 0)) : 0,
    frames: FRAME_CATALOG,
    myFrame: username ? frameOf(lower(username)) : 'none',
    myFrames: username ? ownedFramesOf(lower(username)) : [],
    bubbles: BUBBLE_CATALOG,
    myBubble: username ? bubbleOf(lower(username)) : 'none',
    myBubbles: username ? ownedBubblesOf(lower(username)) : [],
    stickers: STICKER_CATALOG,
    myStickers: username ? ownedStickersOf(lower(username)) : [],
    myCustomStickers: username ? customStickersOf(lower(username)) : [],
    stickerMaker: username ? stickerMakerOf(lower(username)) : false,
    stickerMakerCost: STICKER_MAKER_COST, customStickerLimit: CUSTOM_STICKER_LIMIT,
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
    state.ownerFrame = frame.id; saveState();
    return { ok: true, charged: 0, balance: 0, frame: frame.id,
      ownedFrames: FRAME_CATALOG.map((f) => f.id),
      message: `🖼️ ارتديت إطار ${frame.icon} ${frame.name} — للمالك كل الإطارات مجانية 👑` };
  }
  const user = ensureUserFields(userRecord(username));
  if (!user) return { status: 401, error: 'الإطارات تحتاج حسابًا مسجلًا وعملات 🖼️ سجّل مجانًا أولًا.' };
  if (user.ownedFrames.includes(frame.id)) {
    user.frame = frame.id; saveState();
    return { ok: true, charged: 0, balance: user.coins, frame: frame.id,
      ownedFrames: [...user.ownedFrames],
      message: `🖼️ إطار ${frame.icon} ${frame.name} عندك أصلًا، وقد ارتديته الآن.` };
  }
  const cost = Math.max(0, Math.floor(frame.cost || 0));
  if (Math.floor(user.coins || 0) < cost) {
    return { status: 402, error: `رصيدك غير كافٍ: إطار ${frame.icon} ${frame.name} ${cost} عملة ورصيدك ${Math.floor(user.coins || 0)}. اشترِ عملات من ملفك 🎁` };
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
    message: `🖼️ مبارك! اشتريت وارتديت إطار ${frame.icon} ${frame.name} بـ${cost} عملة. رصيدك ${user.coins}.` };
}
function equipFrameFor(username, frameId, isOwnerFlag) {
  const id = String(frameId || 'none');
  if (id !== 'none' && !FRAME_IDS.has(id)) return { status: 400, error: 'إطار غير معروف.' };
  if (isOwnerFlag || lower(username) === lower(OWNER_USERNAME)) {
    state.ownerFrame = id; saveState();
    return { ok: true, charged: 0, balance: 0, frame: id,
      ownedFrames: FRAME_CATALOG.map((f) => f.id),
      message: id === 'none' ? '🖼️ أزلت الإطار.' : '🖼️ أصبح الإطار ظاهرًا عليك.' };
  }
  const user = ensureUserFields(userRecord(username));
  if (!user) return { status: 401, error: 'الإطارات تحتاج حسابًا مسجلًا 🖼️' };
  if (id !== 'none' && !user.ownedFrames.includes(id)) {
    const frame = FRAME_CATALOG.find((f) => f.id === id);
    return { status: 403, error: `إطار ${frame.icon} ${frame.name} ليس عندك بعد، اشترِه بـ${frame.cost} عملة 🖼️` };
  }
  user.frame = id; saveState();
  return { ok: true, charged: 0, balance: user.coins, frame: id,
    ownedFrames: [...user.ownedFrames],
    message: id === 'none' ? '🖼️ أزلت الإطار.' : '🖼️ أصبح الإطار ظاهرًا عليك.' };
}
function buyBubbleFor(username, bubbleId, isOwnerFlag) {
  const bubble = BUBBLE_CATALOG.find((b) => b.id === String(bubbleId || ''));
  if (!bubble) return { status: 400, error: 'الفقاعة غير موجودة.' };
  if (isOwnerFlag || lower(username) === lower(OWNER_USERNAME)) {
    state.ownerBubble = bubble.id; saveState();
    return { ok: true, charged: 0, balance: 0, bubble: bubble.id,
      ownedBubbles: BUBBLE_CATALOG.map((b) => b.id),
      message: `💬 ارتديت فقاعة ${bubble.icon} ${bubble.name} — للمالك كل الفقاعات مجانية، جرّبها كلها 👑` };
  }
  const user = ensureUserFields(userRecord(username));
  if (!user) return { status: 401, error: 'فقاعات الدردشة تحتاج حسابًا مسجلًا وعملات 💬 سجّل مجانًا أولًا.' };
  if (user.ownedBubbles.includes(bubble.id)) {
    user.bubble = bubble.id; saveState();
    return { ok: true, charged: 0, balance: user.coins, bubble: bubble.id,
      ownedBubbles: [...user.ownedBubbles],
      message: `💬 فقاعة ${bubble.icon} ${bubble.name} عندك أصلًا، وقد ارتديتها الآن.` };
  }
  const cost = Math.max(0, Math.floor(bubble.cost || 0));
  if (Math.floor(user.coins || 0) < cost) {
    return { status: 402, error: `رصيدك غير كافٍ: فقاعة ${bubble.icon} ${bubble.name} ${cost} عملة ورصيدك ${Math.floor(user.coins || 0)}. اشترِ عملات من ملفك 🎁` };
  }
  user.coins = Math.floor(user.coins) - cost;
  user.ownedBubbles.push(bubble.id);
  user.bubble = bubble.id;
  addTransaction({ type: 'bubble_purchase', username: user.username, bubbleId: bubble.id,
    coins: -cost, balance: user.coins });
  audit(user.username, 'bubble.purchased', { bubbleId: bubble.id, cost });
  saveState();
  return { ok: true, charged: cost, balance: user.coins, bubble: bubble.id,
    ownedBubbles: [...user.ownedBubbles],
    message: `💬 مبارك! اشتريت وارتديت فقاعة ${bubble.icon} ${bubble.name} بـ${cost} عملة. رصيدك ${user.coins}.` };
}
function equipBubbleFor(username, bubbleId, isOwnerFlag) {
  const id = String(bubbleId || 'none');
  if (id !== 'none' && !BUBBLE_IDS.has(id)) return { status: 400, error: 'فقاعة غير معروفة.' };
  if (isOwnerFlag || lower(username) === lower(OWNER_USERNAME)) {
    state.ownerBubble = id; saveState();
    return { ok: true, charged: 0, balance: 0, bubble: id,
      ownedBubbles: BUBBLE_CATALOG.map((b) => b.id),
      message: id === 'none' ? '💬 أزلت الفقاعة.' : '💬 أصبحت الفقاعة ظاهرة عليك، وجرّب غيرها متى شئت 👑' };
  }
  const user = ensureUserFields(userRecord(username));
  if (!user) return { status: 401, error: 'فقاعات الدردشة تحتاج حسابًا مسجلًا 💬' };
  if (id !== 'none' && !user.ownedBubbles.includes(id)) {
    const bubble = BUBBLE_CATALOG.find((b) => b.id === id);
    return { status: 403, error: `فقاعة ${bubble.icon} ${bubble.name} ليست عندك بعد، اشترِها بـ${bubble.cost} عملة 💬` };
  }
  user.bubble = id; saveState();
  return { ok: true, charged: 0, balance: user.coins, bubble: id,
    ownedBubbles: [...user.ownedBubbles],
    message: id === 'none' ? '💬 أزلت الفقاعة.' : '💬 أصبحت الفقاعة ظاهرة عليك.' };
}
function buyStickerFor(username, stickerId, isOwnerFlag) {
  const sticker = STICKER_CATALOG.find((x) => x.id === String(stickerId || ''));
  if (!sticker) return { status: 400, error: 'الملصق غير موجود.' };
  if (isOwnerFlag || lower(username) === lower(OWNER_USERNAME)) {
    return { ok: true, charged: 0, balance: 0, sticker: sticker.id,
      ownedStickers: STICKER_CATALOG.map((x) => x.id),
      message: `🎨 ملصق ${sticker.icon} ${sticker.name} عندك — للمالك كل الملصقات مجانية 👑` };
  }
  const user = ensureUserFields(userRecord(username));
  if (!user) return { status: 401, error: 'الملصقات تحتاج حسابًا مسجلًا وعملات 🎨 سجّل مجانًا أولًا.' };
  if (user.ownedStickers.includes(sticker.id)) {
    return { ok: true, charged: 0, balance: user.coins, sticker: sticker.id,
      ownedStickers: [...user.ownedStickers],
      message: `🎨 ملصق ${sticker.icon} ${sticker.name} عندك أصلًا، أرسله من زر الملصقات في المحادثة.` };
  }
  const cost = Math.max(0, Math.floor(sticker.cost || 0));
  if (Math.floor(user.coins || 0) < cost) {
    return { status: 402, error: `رصيدك غير كافٍ: ملصق ${sticker.icon} ${sticker.name} ${cost} عملة ورصيدك ${Math.floor(user.coins || 0)}. اشترِ عملات من ملفك 🎁` };
  }
  user.coins = Math.floor(user.coins) - cost;
  user.ownedStickers.push(sticker.id);
  addTransaction({ type: 'sticker_purchase', username: user.username, stickerId: sticker.id,
    coins: -cost, balance: user.coins });
  audit(user.username, 'sticker.purchased', { stickerId: sticker.id, cost });
  saveState();
  return { ok: true, charged: cost, balance: user.coins, sticker: sticker.id,
    ownedStickers: [...user.ownedStickers],
    message: `🎨 مبارك! اشتريت ملصق ${sticker.icon} ${sticker.name} بـ${cost} عملة وسيبقى عندك دائمًا. رصيدك ${user.coins}.` };
}
function buyStickerMakerFor(username, isOwnerFlag) {
  if (isOwnerFlag || lower(username) === lower(OWNER_USERNAME)) {
    return { ok: true, charged: 0, balance: 0, stickerMaker: true,
      message: '🎨 ميزة صناعة الملصقات عندك مجانًا كمالك 👑 اصنع ملصقاتك من ملفك.' };
  }
  const user = ensureUserFields(userRecord(username));
  if (!user) return { status: 401, error: 'ميزة الملصقات تحتاج حسابًا مسجلًا وعملات 🎨 سجّل مجانًا أولًا.' };
  if (user.stickerMaker) {
    return { ok: true, charged: 0, balance: user.coins, stickerMaker: true,
      message: '🎨 ميزة صناعة الملصقات عندك أصلًا، اصنع ملصقاتك من ملفك بلا دفع.' };
  }
  if (Math.floor(user.coins || 0) < STICKER_MAKER_COST) {
    return { status: 402, error: `رصيدك غير كافٍ: ميزة صناعة الملصقات ${STICKER_MAKER_COST} عملة مرة واحدة ورصيدك ${Math.floor(user.coins || 0)}. اشترِ عملات من ملفك 🎁` };
  }
  user.coins = Math.floor(user.coins) - STICKER_MAKER_COST;
  user.stickerMaker = true;
  addTransaction({ type: 'sticker_maker_purchase', username: user.username,
    coins: -STICKER_MAKER_COST, balance: user.coins });
  audit(user.username, 'stickerMaker.purchased', { cost: STICKER_MAKER_COST });
  saveState();
  return { ok: true, charged: STICKER_MAKER_COST, balance: user.coins, stickerMaker: true,
    message: `🎨 مبارك! فتحت ميزة صناعة الملصقات بـ${STICKER_MAKER_COST} عملة مرة واحدة، والآن تصنع ملصقاتك الخاصة من ملفك من دون دفع في كل مرة. رصيدك ${user.coins}.` };
}
function createCustomStickerFor(username, body, isOwnerFlag) {
  const owner = isOwnerFlag || lower(username) === lower(OWNER_USERNAME);
  const user = owner ? null : ensureUserFields(userRecord(username));
  if (!owner && !user) return { status: 401, error: 'صناعة الملصقات تحتاج حسابًا مسجلًا 🎨' };
  if (!owner && !user.stickerMaker) {
    return { status: 403, error: `يجب أن تشتري ميزة صناعة الملصقات أولًا بـ${STICKER_MAKER_COST} عملة مرة واحدة من ملفك 🎨` };
  }
  const name = cleanText(body && body.name, 30);
  if (!name) return { status: 400, error: 'سمِّ ملصقك اسمًا 🎨' };
  const image = body && body.image;
  if (!validCover(image)) {
    return { status: 400, error: 'الصورة غير صالحة أو كبيرة: اختر صورة أو GIF أصغر من 600 كيلوبايت تقريبًا 🎨' };
  }
  const anim = STICKER_ANIMS.includes(body.anim) ? body.anim : 'pulse';
  const list = customStickersOf(lower(username));
  if (list.length >= CUSTOM_STICKER_LIMIT) {
    return { status: 400, error: `بلغت حد ملصقاتك الخاصة (${CUSTOM_STICKER_LIMIT}). احذف ملصقًا قديمًا من ملفك حتى تصنع جديدًا 🎨` };
  }
  const sticker = { id: 'custom-' + newId(), name, image, anim, at: Date.now() };
  list.push(sticker);
  if (owner) state.ownerStickers = list;
  audit(username, 'sticker.created', { stickerId: sticker.id, name });
  saveState();
  return { ok: true, charged: 0, balance: user ? user.coins : 0, sticker,
    myCustomStickers: list,
    message: `🎨 أصبح عندك ملصقك «${name}»! أرسله من زر الملصقات في المحادثات.` };
}
function deleteCustomStickerFor(username, stickerId, isOwnerFlag) {
  const owner = isOwnerFlag || lower(username) === lower(OWNER_USERNAME);
  const list = customStickersOf(lower(username));
  const idx = list.findIndex((x) => x.id === String(stickerId || ''));
  if (idx < 0) return { status: 404, error: 'هذا الملصق ليس عندك.' };
  const [removed] = list.splice(idx, 1);
  if (owner) state.ownerStickers = list;
  const comm = ensureCommunity();
  comm.stickerArchive[removed.id] = removed;
  const archiveIds = Object.keys(comm.stickerArchive);
  for (const oldId of archiveIds.slice(0, Math.max(0, archiveIds.length - 200))) {
    delete comm.stickerArchive[oldId];
  }
  saveState();
  return { ok: true, myCustomStickers: list,
    message: `🗑️ حُذف ملصقك «${removed.name}».` };
}
/* تحقق ملكية الملصق قبل الإرسال: جاهز مشترى، أو خاص صنعه بنفسه، والمالك الكل مجانًا */
function resolveStickerForSend(username, stickerId, isOwnerFlag) {
  const id = String(stickerId || '');
  const ready = STICKER_CATALOG.find((x) => x.id === id);
  if (ready) {
    if (isOwnerFlag || ownedStickersOf(lower(username)).includes(id)) {
      return { ok: true, sticker: { id: ready.id, name: ready.name, icon: ready.icon,
        image: '', anim: ready.anim, custom: false } };
    }
    return { status: 403, error: `ملصق ${ready.icon} ${ready.name} ليس عندك بعد، اشترِه بـ${ready.cost} عملة من لوحة الملصقات أو ملفك 🎨` };
  }
  const own = customStickersOf(lower(username)).find((x) => x.id === id);
  if (own) {
    return { ok: true, sticker: { id: own.id, name: own.name, icon: '',
      image: '', ownerKey: lower(username), anim: own.anim, custom: true } };
  }
  return { status: 403, error: 'هذا الملصق ليس عندك، فلا تستطيع إرساله 🎨' };
}
function stickerPublic(sticker) {
  if (!sticker || typeof sticker !== 'object') return null;
  if (!sticker.custom || sticker.image) return sticker;
  const own = customStickersOf(sticker.ownerKey).find((x) => x.id === sticker.id);
  const archived = ensureCommunity().stickerArchive[sticker.id];
  const found = own || archived;
  return found ? { ...sticker, image: found.image } : { ...sticker, image: '' };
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
  // ليان تخبر صاحب المنصة بكلام طبيعي بخاصه، مو بس إشعار جامد
  liyanReportToOwner('يونس، تفعّل طلب شراء ' + order.username + ' رقم ' + order.id +
    ' بقيمة ' + (order.amountCents / 100).toFixed(2) + ' ' + order.currency +
    ' ✅ أصبح عنده إثبات دفع مفعّل، فإن طلب هدية الشكر مني أعطيه إياها مرة واحدة عن هذا الطلب 🎁');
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
      if (size > limit) { chunks.length = 0; return; } // نكمّل تصريف الجسم ونرفض بنهايته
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
  { id: 'arab', icon: '🌙', name: 'أحاديث عربية', desc: 'أحاديث وضحك وأجواء عربية', color: '#d97706' },
  { id: 'tech', icon: '📱', name: 'تقنية', desc: 'هواتف وتطبيقات وأخبار التقنية', color: '#2563eb' },
  // 🌍 مجتمعات بداية بلغات ثانية حتى ينتشر البرنامج لكل مكان مو بس عرب
  { id: 'global-en', icon: '🌍', name: 'Global Friends', desc: 'Chat, voice and meet people from everywhere — free, create your free account', color: '#0891b2' },
  { id: 'deutschland', icon: '🇩🇪', name: 'Deutschland', desc: 'Treffe Leute, chatte und sprich Deutsch — kostenlos, mit kostenlosem Konto', color: '#d97706' },
  { id: 'turkce', icon: '🇹🇷', name: 'Türkçe Sohbet', desc: 'Sohbet, sesli oda ve kamera — ücretsiz, ücretsiz hesabınla katıl', color: '#db2777' },
  { id: 'espanol', icon: '🌎', name: 'Español', desc: 'Comunidades, chat de voz y cámara — gratis, entra con tu cuenta gratuita', color: '#16a34a' },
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
    guests: {},  // هويات زوار قدامى بس (الدخول كزائر انلغى): أسماؤهم وملكياتهم محفوظة للعرض والنقل
    xp: {},      // key -> {name, points, streak, lastDay, checkins}
    reports: [], // بلاغات للمالك
    complaints: [], // 🛟 شكاوي غرفة المساعدة (ليان) للمالك {id, by, byKey, text, at, status}
    liyanGifts: [], // 🎁 هدايا ليان للمشترين المثبتين {id, to, toKey, orderId, giftId, giftName, giftIcon, at} — مرة وحدة لكل طلب مفعّل
    liyanGiftsEnabled: true, // صاحب المنصة يقدر يوقف/يشغّل صلاحية ليان بإعطاء الهدايا
    liyanPerms: { enabled: true, gifts: true, visits: true, replies: true }, // ✨ صاحب المنصة يوقف/يرجع صلاحيات ليان بأي وقت
    liyanVisits: [], // تحركات ليان للقروبات/المجتمعات لحل المشاكل ورجوعها لغرفتها
    liyanStatus: { state: 'help', visitId: '', roomId: '', roomName: '', commName: '', by: '', since: 0 },
    liyanPending: null, // أمر خطير من المالك بانتظار تأكيده بـ«نعم»
    liyanWatch: { reported: {}, lastDaily: '' }, // مراقبة ليان الذاتية وتقاريرها من تلقاء نفسها
    watch: {},   // roomId (مجتمع أو قروب داخله) -> {videoId, hostKey, hostName, playing, position, updatedAt}
    groups: [],  // قروبات داخل المجتمعات {id, commId, name, icon, owner, ownerKey, createdAt}
    stories: [], // قصص اليوم ٢٤ ساعة {id, author, authorKey, text, icon, image, likes:[], at}
    notifs: {},  // key -> [{id, icon, text, at, read}]
    challenges: {}, // key -> {day, count, done} تحدي اليوم
    deletedSeeds: [], // معرّفات مجتمعات أساسية حذفها المالك نهائيًا
    globalMods: [], // 🌐 مشرفون عامون يعيّنهم مالك المنصة بس: صلاحياتهم بكل المجتمعات والقروبات
    referrals: {}, // 🔗 دعوة الأصدقاء: مفتاح المدعو -> {by: مفتاح الداعي, at, rewarded}
    stickerArchive: {}, // صور ملصقات خاصة محذوفة مرة وحدة حتى تضل الرسائل القديمة مبينة بلا نسخ الصورة بكل رسالة
    events: [], // 🌙 سهرات مجدولة {id, commId, groupId, title, startsAt, createdBy, reminders:[], reminded:[]}
    closed: [], // 🔒 مسكّرات: مجتمعات/قروبات سكّرها أصحابها أو المالك، محفوظة كاملة حتى يرجّعها المالك من ملفه
  };
}
function normalizeCommunity(input, users) {
  const base = defaultCommunity();
  if (!input || typeof input !== 'object') return base;
  const communities = Array.isArray(input.communities)
    ? input.communities.filter((c) => c && c.id && c.name).slice(0, 200) : [];
  for (const c of communities) {
    c.icon = cleanText(c.icon, 8) || '🌟';
    c.name = cleanText(c.name, 40);
    c.desc = cleanText(c.desc, 200);
    if (c.id === 'arab' && c.name === 'سوالف عربية') c.name = 'أحاديث عربية';
    if (c.id === 'arab' && c.desc === 'سوالف وضحك وأجواء عربية') c.desc = 'أحاديث وضحك وأجواء عربية';
    c.color = /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#7c3aed';
    c.owner = cleanText(c.owner, 24) || OWNER_USERNAME;
    c.members = Array.isArray(c.members) ? [...new Set(c.members.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 5000) : [];
    c.ownerKey = lowerEarly(c.ownerKey || c.owner);
    // الملكية بالمعرّف مو بالاسم: القائد المالك عضو بمعرّفه الحقيقي،
    // ولا نضيف اسم العرض كعضو وهمي (كان يخلق «لولو» ثانية بلا هوية).
    if (c.ownerKey.startsWith('guest:')) {
      const phantom = lowerEarly(c.owner);
      if (phantom && phantom !== c.ownerKey &&
          !(users && Object.prototype.hasOwnProperty.call(users, phantom)) &&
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
    c.joinRewarded = Array.isArray(c.joinRewarded) ? [...new Set(c.joinRewarded.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 5000) : [...c.members];
  }
  const deletedSeeds = cleanDeletedSeeds(input.deletedSeeds);
  const closed = Array.isArray(input.closed)
    ? input.closed.filter((x) => x && (x.kind === 'community' || x.kind === 'group') && x.id &&
        ((x.kind === 'community' && x.community && x.community.id === x.id) ||
         (x.kind === 'group' && x.group && x.group.id === x.id))).slice(-200) : [];
  for (const x of closed) {
    x.closedAt = Number(x.closedAt) || Date.now();
    x.closedBy = cleanText(x.closedBy, 24);
    x.commName = cleanText(x.commName, 40);
    if (x.kind === 'community') {
      x.groups = Array.isArray(x.groups) ? x.groups.filter((g) => g && g.id && g.commId === x.id).slice(-1000) : [];
      x.posts = Array.isArray(x.posts) ? x.posts.filter((pp) => pp && pp.id && pp.commId === x.id).slice(-300) : [];
      x.polls = Array.isArray(x.polls) ? x.polls.filter((pp) => pp && pp.id && pp.commId === x.id).slice(-200) : [];
      x.chats = (x.chats && typeof x.chats === 'object') ? x.chats : {};
      x.events = Array.isArray(x.events) ? x.events.filter((e) => e && e.id && e.commId === x.id).slice(-200) : [];
    } else {
      x.chat = Array.isArray(x.chat) ? x.chat.slice(-300) : [];
      x.events = Array.isArray(x.events) ? x.events.filter((e) => e && e.id && e.groupId === x.id).slice(-200) : [];
    }
  }
  const closedCommIds = new Set(closed.filter((x) => x.kind === 'community').map((x) => x.id));
  const ids = new Set(communities.map((c) => c.id));
  for (const seed of base.communities) {
    if (!ids.has(seed.id) && !closedCommIds.has(seed.id) &&
        !deletedSeeds.includes(lowerEarly(seed.id))) communities.push(seed);
  }
  for (const c of communities) ids.add(c.id);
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
    // مين أخذت إعجابته نقطة خلاص: منشورات قديمة نعتبر معجبيها الحاليين محسوبين
    p.likeAwarded = Array.isArray(p.likeAwarded)
      ? [...new Set(p.likeAwarded.map((m) => lowerEarly(m)).filter(Boolean))] : [...p.likes];
    p.comments = Array.isArray(p.comments) ? p.comments.slice(-200) : [];
    p.pinned = Boolean(p.pinned);
  }
  const chats = {};
  if (input.chats && typeof input.chats === 'object') {
    for (const [id, list] of Object.entries(input.chats)) {
      if (roomIds.has(id) && Array.isArray(list)) chats[id] = list.slice(-300).map((m) => {
        if (m && m.sticker && m.sticker.custom && (m.sticker.ownerKey || m.authorKey)) {
          return { ...m, sticker: { ...m.sticker, ownerKey: lowerEarly(m.sticker.ownerKey || m.authorKey), image: '' } };
        }
        return m;
      });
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
        maxStreak: Math.max(Math.max(0, Math.floor(Number(v.streak) || 0)),
          Math.max(0, Math.floor(Number(v.maxStreak) || 0))),
        lastDay: cleanText(v.lastDay, 10), checkins: Math.max(0, Math.floor(Number(v.checkins) || 0)) };
    }
  }
  const reports = Array.isArray(input.reports)
    ? input.reports.filter((r) => r && r.id).slice(-200) : [];
  const complaints = Array.isArray(input.complaints)
    ? input.complaints.filter((x) => x && x.id).slice(-200).map((x) => ({
        id: String(x.id), by: cleanText(x.by, 24), byKey: lowerEarly(x.byKey || x.by),
        text: cleanText(x.text, 500), at: Number(x.at) || 0,
        status: x.status === 'resolved' ? 'resolved' : 'open',
        resolvedAt: Number(x.resolvedAt) || 0 })) : [];
  const liyanGifts = Array.isArray(input.liyanGifts)
    ? input.liyanGifts.filter((x) => x && x.id && x.orderId).slice(-500).map((x) => ({
        id: String(x.id), to: cleanText(x.to, 24), toKey: lowerEarly(x.toKey || x.to),
        orderId: String(x.orderId), giftId: cleanText(x.giftId, 30),
        giftName: cleanText(x.giftName, 40), giftIcon: cleanText(x.giftIcon, 8),
        at: Number(x.at) || 0 })) : [];
  const liyanGiftsEnabled = input.liyanGiftsEnabled !== false;
  const rawPerms = (input.liyanPerms && typeof input.liyanPerms === 'object') ? input.liyanPerms : {};
  const liyanPerms = { enabled: rawPerms.enabled !== false,
    gifts: rawPerms.gifts !== undefined ? rawPerms.gifts !== false : liyanGiftsEnabled,
    visits: rawPerms.visits !== false, replies: rawPerms.replies !== false };
  const liyanVisits = Array.isArray(input.liyanVisits)
    ? input.liyanVisits.filter((x) => x && x.id).slice(-200).map((x) => ({
        id: String(x.id), by: cleanText(x.by, 24), byKey: lowerEarly(x.byKey || x.by),
        source: cleanText(x.source, 20), problem: cleanText(x.problem, 500),
        commId: String(x.commId || ''), groupId: String(x.groupId || ''), roomId: String(x.roomId || ''),
        roomName: cleanText(x.roomName, 40), commName: cleanText(x.commName, 40),
        status: ['queued', 'visiting', 'done', 'escalated', 'failed'].includes(x.status) ? x.status : 'done',
        startedAt: Number(x.startedAt) || 0, returnedAt: Number(x.returnedAt) || 0,
        outcome: cleanText(x.outcome, 1000), outcomeText: cleanText(x.outcomeText, 1000),
        messageId: String(x.messageId || ''), complaintId: String(x.complaintId || '') })) : [];
  const rawLiyanStatus = (input.liyanStatus && typeof input.liyanStatus === 'object') ? input.liyanStatus : {};
  const liyanStatus = rawLiyanStatus.state === 'visiting' && Number(rawLiyanStatus.since) > Date.now() - 120000
    ? { state: 'visiting', visitId: String(rawLiyanStatus.visitId || ''),
        roomId: String(rawLiyanStatus.roomId || ''), roomName: cleanText(rawLiyanStatus.roomName, 40),
        commName: cleanText(rawLiyanStatus.commName, 40), by: cleanText(rawLiyanStatus.by, 24),
        since: Number(rawLiyanStatus.since) || Date.now() }
    : { state: 'help', visitId: '', roomId: '', roomName: '', commName: '', by: '', since: 0 };
  const rawPending = (input.liyanPending && typeof input.liyanPending === 'object' &&
    input.liyanPending.action && typeof input.liyanPending.action === 'object' &&
    ['ban', 'close', 'transferGroup', 'transferCommunity'].includes(input.liyanPending.action.type) &&
    Number(input.liyanPending.expiresAt) > Date.now()) ? {
      action: { type: input.liyanPending.action.type,
        id: String(input.liyanPending.action.id || ''),
        kind: input.liyanPending.action.kind === 'community' ? 'community' : 'group',
        roomId: String(input.liyanPending.action.roomId || ''),
        targetKey: lowerEarly(input.liyanPending.action.targetKey) },
      summary: cleanText(input.liyanPending.summary, 300),
      at: Number(input.liyanPending.at) || 0,
      expiresAt: Number(input.liyanPending.expiresAt) || 0 } : null;
  const rawWatch = (input.liyanWatch && typeof input.liyanWatch === 'object') ? input.liyanWatch : {};
  const liyanWatch = { reported: {}, lastDaily: cleanText(rawWatch.lastDaily, 10) };
  if (rawWatch.reported && typeof rawWatch.reported === 'object') {
    for (const [k, v] of Object.entries(rawWatch.reported).slice(-500)) {
      if (/^(complaint|order):/.test(k)) liyanWatch.reported[k] = Number(v) || 0;
    }
  }
  const watch = {};
  if (input.watch && typeof input.watch === 'object') {
    for (const [id, w] of Object.entries(input.watch)) {
      if (roomIds.has(id) && w && /^[A-Za-z0-9_-]{11}$/.test(String(w.videoId || ''))) {
        watch[id] = { videoId: w.videoId, hostKey: lowerEarly(w.hostKey),
          hostName: cleanText(w.hostName, 24) || 'زائر',
          title: cleanText(w.title, 140), channel: cleanText(w.channel, 80),
          durationSec: Math.max(0, Math.min(86400, Math.floor(Number(w.durationSec) || 0))),
          playing: Boolean(w.playing),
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
          author: cleanText(m.author, 24), text: cleanText(m.text, 500), at: Number(m.at) || 0,
          sticker: (m.sticker && typeof m.sticker === 'object' && m.sticker.id)
            ? { id: String(m.sticker.id).slice(0, 60), name: cleanText(m.sticker.name, 30),
                icon: cleanText(m.sticker.icon, 8),
                image: (m.sticker.custom && (m.sticker.ownerKey || m.fromKey)) ? '' : (validCover(m.sticker.image) ? m.sticker.image : ''),
                ownerKey: lowerEarly(m.sticker.ownerKey || m.fromKey),
                anim: STICKER_ANIMS.includes(m.sticker.anim) ? m.sticker.anim : 'pulse',
                custom: Boolean(m.sticker.custom) } : null })),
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
  const globalMods = Array.isArray(input.globalMods)
    ? [...new Set(input.globalMods.map((m) => lowerEarly(m))
      .filter((m) => m && m !== lowerEarly(OWNER_USERNAME) && !m.startsWith('guest:')))].slice(0, 50) : [];
  const referrals = {};
  if (input.referrals && typeof input.referrals === 'object') {
    for (const [k, v] of Object.entries(input.referrals).slice(-10000)) {
      if (v && v.by && lowerEarly(v.by) !== lowerEarly(k)) {
        referrals[lowerEarly(k)] = { by: lowerEarly(v.by), at: Number(v.at) || 0, rewarded: Boolean(v.rewarded) };
      }
    }
  }
  const events = Array.isArray(input.events)
    ? input.events.filter((e) => e && e.id && ids.has(e.commId) && Number(e.startsAt) > Date.now() - 864e5)
        .slice(-200).map((e) => ({
          id: String(e.id), commId: e.commId,
          groupId: (e.groupId && groups.some((g) => g.id === e.groupId && g.commId === e.commId)) ? e.groupId : null,
          title: cleanText(e.title, 80) || 'سهرة',
          startsAt: Number(e.startsAt) || 0,
          createdBy: lowerEarly(e.createdBy), createdByName: cleanText(e.createdByName, 24),
          reminders: Array.isArray(e.reminders) ? [...new Set(e.reminders.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 5000) : [],
          reminded: Array.isArray(e.reminded) ? [...new Set(e.reminded.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 5000) : [],
          at: Number(e.at) || 0,
        })).filter((e) => e.startsAt > 0) : [];
  const dmBlocks = {};
  if (input.dmBlocks && typeof input.dmBlocks === 'object') {
    for (const [k, v] of Object.entries(input.dmBlocks).slice(-5000)) {
      if (Array.isArray(v)) dmBlocks[lowerEarly(k)] = [...new Set(v.map((m) => lowerEarly(m)).filter(Boolean))].slice(0, 500);
    }
  }
  const stickerArchive = {};
  if (input.stickerArchive && typeof input.stickerArchive === 'object') {
    for (const [id, sticker] of Object.entries(input.stickerArchive).slice(-200)) {
      const clean = cleanCustomSticker(sticker);
      if (clean && clean.id === id) stickerArchive[id] = clean;
    }
  }
  return { communities, posts, chats, follows, guests, nearby, xp, reports, complaints, liyanGifts,
    liyanGiftsEnabled: liyanPerms.gifts, liyanPerms, liyanVisits, liyanStatus,
    liyanPending: rawPending, liyanWatch, watch, groups, dms, dmBlocks,
    stories, notifs, challenges, deletedSeeds, globalMods, closed, referrals, events, stickerArchive,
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
  if (!Array.isArray(comm.complaints)) comm.complaints = [];
  if (!Array.isArray(comm.liyanGifts)) comm.liyanGifts = [];
  if (typeof comm.liyanGiftsEnabled !== 'boolean') comm.liyanGiftsEnabled = true;
  if (!comm.liyanPerms || typeof comm.liyanPerms !== 'object') {
    comm.liyanPerms = { enabled: true, gifts: comm.liyanGiftsEnabled, visits: true, replies: true };
  }
  for (const k of ['enabled', 'gifts', 'visits', 'replies']) {
    if (typeof comm.liyanPerms[k] !== 'boolean') comm.liyanPerms[k] = true;
  }
  comm.liyanGiftsEnabled = comm.liyanPerms.gifts;
  if (!Array.isArray(comm.liyanVisits)) comm.liyanVisits = [];
  if (!comm.liyanStatus || typeof comm.liyanStatus !== 'object') {
    comm.liyanStatus = { state: 'help', visitId: '', roomId: '', roomName: '', commName: '', by: '', since: 0 };
  }
  if (comm.liyanStatus.state === 'visiting' && Number(comm.liyanStatus.since) < Date.now() - 120000) {
    comm.liyanStatus = { state: 'help', visitId: '', roomId: '', roomName: '', commName: '', by: '', since: 0 };
  }
  if (!comm.liyanPending || typeof comm.liyanPending !== 'object' ||
      !comm.liyanPending.action) comm.liyanPending = null;
  if (!comm.liyanWatch || typeof comm.liyanWatch !== 'object') {
    comm.liyanWatch = { reported: {}, lastDaily: '' };
  }
  if (!comm.liyanWatch.reported || typeof comm.liyanWatch.reported !== 'object') {
    comm.liyanWatch.reported = {};
  }
  if (!comm.watch || typeof comm.watch !== 'object') comm.watch = {};
  if (!Array.isArray(comm.groups)) comm.groups = [];
  if (!comm.dms || typeof comm.dms !== 'object') comm.dms = {};
  if (!comm.dmBlocks || typeof comm.dmBlocks !== 'object') comm.dmBlocks = {};
  if (!Array.isArray(comm.stories)) comm.stories = [];
  if (!comm.notifs || typeof comm.notifs !== 'object') comm.notifs = {};
  if (!comm.challenges || typeof comm.challenges !== 'object') comm.challenges = {};
  if (!Array.isArray(comm.deletedSeeds)) comm.deletedSeeds = [];
  if (!Array.isArray(comm.closed)) comm.closed = [];
  if (!comm.referrals || typeof comm.referrals !== 'object') comm.referrals = {};
  if (!Array.isArray(comm.events)) comm.events = [];
  if (!comm.stickerArchive || typeof comm.stickerArchive !== 'object') comm.stickerArchive = {};
  comm.globalMods = Array.isArray(comm.globalMods)
    ? [...new Set(comm.globalMods.map((m) => lower(m))
      .filter((m) => m && m !== lower(OWNER_USERNAME) && !m.startsWith('guest:')))].slice(0, 50) : [];
  const OLD_SEED_DESC = {
    'global-en': ['Chat, voice and meet people from everywhere — free, join as guest',
      'Chat, voice and meet people from everywhere — free, create your free account'],
    deutschland: ['Treffe Leute, chatte und sprich Deutsch — kostenlos, als Gast dabei',
      'Treffe Leute, chatte und sprich Deutsch — kostenlos, mit kostenlosem Konto'],
    turkce: ['Sohbet, sesli oda ve kamera — ücretsiz, misafir olarak katıl',
      'Sohbet, sesli oda ve kamera — ücretsiz, ücretsiz hesabınla katıl'],
    espanol: ['Comunidades, chat de voz y cámara — gratis, entra como invitado',
      'Comunidades, chat de voz y cámara — gratis, entra con tu cuenta gratuita'],
  };
  for (const c of comm.communities) {
    if (OLD_SEED_DESC[c.id] && c.desc === OLD_SEED_DESC[c.id][0]) c.desc = OLD_SEED_DESC[c.id][1];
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
  if (commRate.size > 5000) {
    for (const [k, list] of commRate) {
      const fresh = list.filter((t) => now - t < 24 * 60 * 60 * 1000);
      if (fresh.length) commRate.set(k, fresh); else commRate.delete(k);
    }
  }
  const list = (commRate.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) { commRate.set(key, list); return true; }
  list.push(now); commRate.set(key, list);
  return false;
}
/* ليان: تتحدث بالعربية الفصحى الواضحة الدافئة (assistant.js)، وتفهم
 * كلام العضو بالعامية أو الفصحى، وهي تحت صاحب المنصة مباشرة.
 * بلا مفتاح خارجي تعمل بعقلها المحلي بلا إنترنت. إذا وضع المالك AI_API_KEY
 * (خدمة متوافقة مع OpenAI) يستخدمها الخادم، ويرجع إلى المحلي عند أي عطل. */
const { commAiReply, COMM_AI_SUGGESTIONS, COMM_AI_SYSTEM, aiNormalize } = require('./assistant');
const AI_API_KEY = process.env.AI_API_KEY || '';
const AI_API_URL = process.env.AI_API_URL || 'https://api.openai.com/v1/chat/completions';
const AI_MODEL = process.env.AI_MODEL || 'gpt-4o-mini';
async function commAiExternal(text, me, history) {
  const msgs = [{ role: 'system', content: COMM_AI_SYSTEM +
    (me && me.username ? ' اسم المستخدم: ' + me.username : '') }];
  for (const m of (Array.isArray(history) ? history.slice(-16) : [])) {
    if (m && typeof m.text === 'string') {
      msgs.push({ role: m.from === 'me' ? 'user' : 'assistant', content: m.text.slice(0, 600) });
    }
  }
  msgs.push({ role: 'user', content: text });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(AI_API_URL, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + AI_API_KEY },
      body: JSON.stringify({ model: AI_MODEL, messages: msgs, max_tokens: 500, temperature: 0.8 }),
    });
    if (!res.ok) throw new Error('ai http ' + res.status);
    const data = await res.json();
    const reply = data && data.choices && data.choices[0] && data.choices[0].message &&
      data.choices[0].message.content;
    if (!reply) throw new Error('ai empty');
    return { topic: 'ai', reply: String(reply).slice(0, 3000), suggestions: COMM_AI_SUGGESTIONS };
  } finally { clearTimeout(timer); }
}
/* 🌐 مشرف عام: مالك المنصة بس يعيّنه ويشيله، وصلاحياته إشراف كامل
 * بكل المجتمعات والقروبات، تحت مالك المنصة وفوق قائد مالك أي مجتمع.
 * ما يقدر ينقل ملكية مجتمع/قروب ولا يفعّل طلبات شراء ولا يبيع ولا يهدي مجانًا:
 * بس يقدر يهدي بعملاته مثل أي عضو أو مشرف (قائد/منسق/مضيف) بالقروبات والخاص.
 * هذي للمالك بس. ولازم حسابه مسجل، فحساب زائر قديم ما ياخذها. */
function commIsGlobalMod(key) {
  return Boolean(key) && key !== lower(OWNER_USERNAME) &&
    !String(key).startsWith('guest:') && Boolean(userRecord(key)) &&
    Boolean(state.community) && Array.isArray(state.community.globalMods) &&
    state.community.globalMods.includes(key);
}
function commIsLeader(c, actorKey) {
  // القائد المالك: صاحب المجتمع نفسه
  return Boolean(actorKey) && (c.ownerKey || lower(c.owner)) === actorKey;
}
/* رتب مجتمعي مثل ما طلب يونس:
 * 👑 القائد المالك (صاحب المجتمع) > ⭐ قائد ٢، قائد ٣… > 🛡️ منسق ١، منسق ٢… > 🎤 مضيف (صاحب القروب) > عضو.
 * القائد يعيّن قادة ثانين ومنسقين، والمنسق يعيّن منسقين بعده، والمضيف صلاحياته بقروبه بس.
 * مالك المنصة فوق الكل. الرقم الأصغر أقدم وأعلى داخل نفس الرتبة. */
function commRankInfo(c, group, key) {
  if (!c || !key) return { tier: 'member', score: 0, number: 0, label: '' };
  if (key === lower(OWNER_USERNAME)) {
    return commIsLeader(c, key)
      ? { tier: 'leaderOwner', score: 600, number: 1, label: '👑 القائد المالك' }
      : { tier: 'platformOwner', score: 600, number: 0, label: '👑 مالك المنصة' };
  }
  if (commIsGlobalMod(key)) return { tier: 'globalMod', score: 550, number: 0, label: '🌐 مشرف عام' };
  if (commIsLeader(c, key)) return { tier: 'leaderOwner', score: 500, number: 1, label: '👑 القائد المالك' };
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
  return commIsGlobalMod(key) || commIsLeader(c, key) ||
    ((c.members || []).includes(key) && (c.leaders || []).includes(key));
}
function commIsCoordinator(c, key) {
  return commIsGlobalMod(key) ||
    ((c.members || []).includes(key) && (c.mods || []).includes(key));
}
/* 🎤 نقل ملكية قروب: مالك المنصة وقائد المجتمع والقادة الثانين والمنسقين
 * يقدرون ياخذون القروب من صاحبه ويعطونه لمين ما بدهم.
 * المشرف العام لحاله لا (إشراف بس)، إلا إذا كان قائد/منسق بالمجتمع نفسه. */
function commCanTransferGroup(c, key) {
  if (!c || !key) return false;
  if (key === lower(OWNER_USERNAME)) return true;
  const isMember = (c.members || []).includes(key);
  return commIsLeader(c, key) ||
    (isMember && ((c.leaders || []).includes(key) || (c.mods || []).includes(key)));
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
/* 🎁 هدايا ليان: تقدر تعطي هدية بس إذا في إثبات العضو مشتري فعلًا —
 * طلب شراء مفعّل (order status=activated) بسجلات البرنامج، مرة وحدة
 * لكل طلب حتى ما تنزرع. ما تاخذ عملات من حدا وما تبيع شي، وصاحب
 * المنصة يقدر يوقف الصلاحية ويشوف السجل بملفه. */
const LIYAN_PAUSED_TEXT = '⏸️ أنا موقوفة من صاحب المنصة الآن، فلا أستطيع مساعدتك في هذه اللحظة. وحين يعيدني سأعود إليك فورًا 🌟';
function liyanPermsOf() {
  const comm = ensureCommunity();
  if (!comm.liyanPerms || typeof comm.liyanPerms !== 'object') {
    comm.liyanPerms = { enabled: true, gifts: comm.liyanGiftsEnabled !== false, visits: true, replies: true };
  }
  for (const k of ['enabled', 'gifts', 'visits', 'replies']) {
    if (typeof comm.liyanPerms[k] !== 'boolean') comm.liyanPerms[k] = true;
  }
  comm.liyanGiftsEnabled = comm.liyanPerms.gifts;
  return comm.liyanPerms;
}
function liyanCan(kind) { const p = liyanPermsOf(); return p.enabled && p[kind] !== false; }
function liyanPermsPublic() { const p = liyanPermsOf();
  return { enabled: p.enabled, gifts: p.gifts, visits: p.visits, replies: p.replies }; }
const LIYAN_GIFT_ID = 'loveletter'; // 💌 رسالة حب، هدية شكر متوسطة بلا إنشاء عملات
function liyanGiftClaim(username, opts) {
  const comm = ensureCommunity();
  const key = lower(username);
  const giftDef = (state.commerce.settings.gifts || []).find((g) => g.id === LIYAN_GIFT_ID) ||
    { id: LIYAN_GIFT_ID, name: 'رسالة حب', icon: '💌', animated: 'loveletter' };
  if (key === lower(OWNER_USERNAME)) {
    return { ok: false, status: 403,
      reply: 'أنت صاحب المنصة 👑، وهدايا الشكر مني للمشترين الذين فُعّلت طلباتهم فقط. وأنت أصلًا تستطيع أن تهدي من تشاء مجانًا بنفسك.' };
  }
  if (!liyanCan('gifts')) {
    return { ok: false, status: 403,
      reply: liyanPermsOf().enabled
        ? 'حاليًا أوقف صاحب المنصة هدايا الشكر مني 🎁 إن كانت عندك مشكلة في شراء أو عملات، فحدّثني وسأوصلها إليه وأواصل متابعتها معك.'
        : LIYAN_PAUSED_TEXT };
  }
  const activated = Object.values(state.commerce.orders || {})
    .filter((o) => o && lower(o.username) === key && o.status === 'activated')
    .sort((a, b) => (a.activatedAt || a.createdAt || 0) - (b.activatedAt || b.createdAt || 0));
  if (!activated.length) {
    return { ok: false, status: 403,
      reply: 'أودّ حقًا أن أهديك 🎁 لكنني لا أستطيع إلا إذا تأكدت أنك دفعت فعلًا وأن طلبك مفعّل، وقد بحثت ولم أجد عندك طلبًا مفعّلًا بعد. اختر باقة عملات من «👤 ملفي» فينشأ طلب برقم، ثم تعال وحدّثني هنا وسأعطيك حساب الدفع بيني وبينك فقط. وحين يتأكد صاحب المنصة أن المال وصل ويفعّل طلبك، تعال واطلب هديتك مني فورًا.' };
  }
  const used = new Set((comm.liyanGifts || []).map((x) => x.orderId));
  const order = activated.find((o) => !used.has(o.id));
  if (!order) {
    return { ok: false, status: 409,
      reply: 'هديتك عن هذا الطلب وصلتك مني من قبل يا ' + username + ' 🎁 فهي مرة واحدة لكل طلب شراء مفعّل، فإن اشتريت طلبًا جديدًا وفُعّل فتعال وخذ واحدة أخرى.' };
  }
  const entry = { id: newId(), to: username, toKey: key, orderId: order.id,
    giftId: giftDef.id, giftName: giftDef.name, giftIcon: giftDef.icon, at: Date.now() };
  comm.liyanGifts.push(entry);
  if (comm.liyanGifts.length > 500) comm.liyanGifts = comm.liyanGifts.slice(-500);
  commNotify(key, '🎁', 'ليان أهدتك ' + giftDef.icon + ' ' + giftDef.name + '، شكرًا لدعمك 🌟');
  commNotify(lower(OWNER_USERNAME), '🎁',
    'ليان أعطت ' + giftDef.icon + ' ' + giftDef.name + ' لـ' + username + ' عن طلب شراء مفعّل');
  if (!opts || !opts.noReport) {
    liyanReportToOwner('يونس، أعطيت ' + giftDef.icon + ' ' + giftDef.name + ' لـ' + username +
      ' 🎁 تأكدت أولًا أن طلبه رقم ' + order.id + ' مفعّل ومدفوع، وهي مرة واحدة عن هذا الطلب كما طلبت مني.');
  }
  audit('liyan', 'liyan.gift', { to: username, orderId: order.id, giftId: giftDef.id });
  saveState();
  return { ok: true, status: 200, gift: entry,
    reply: 'رأيت طلبك المفعّل، وأصبحت هديتك عندك يا ' + username + ' ' + giftDef.icon + ' ' + giftDef.name +
      ' 🎁 شكرًا لدعمك مجتمعي 🌟 ستجدها في ملفك في قسم «🎁 هدايا ليان إليك».' };
}
function isLiyanGiftRequest(text) {
  const norm = String(text || '').toLowerCase()
    .replace(/[إأآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ء/g, '');
  return ['اطلب هديه', 'بدي هديه', 'ابغى هديه', 'اعطيني هديه', 'عطيني هديه',
    'هديه من ليان', 'هديتي من ليان', 'وين هديتي', 'اطلب هديتي',
    'اريد هديه', 'اعطني هديه', 'اين هديتي', 'اطلب هديه من ليان']
    .some((w) => norm.includes(w));
}
function liyanComplaintCreate(username, text, opts) {
  const comm = ensureCommunity();
  const complaint = { id: newId(), by: username, byKey: lower(username),
    text: cleanText(text, 500), at: Date.now(), status: 'open', resolvedAt: 0 };
  comm.complaints.push(complaint);
  if (comm.complaints.length > 200) comm.complaints = comm.complaints.slice(-200);
  commNotify(lower(OWNER_USERNAME), '🛟',
    'شكوى جديدة من ' + username + ': ' + complaint.text.slice(0, 120));
  // ليان تكلم صاحب المنصة بخاصه بكلام طبيعي عن كل شكوى/تنبيه دفع جديد
  if ((!opts || !opts.noReport) && lower(username) !== lower(OWNER_USERNAME)) {
    if (complaint.text.startsWith('تنبيه دفع:')) {
      liyanReportToOwner('يونس، ' + username + ' قال إنه دفع وينتظر التفعيل 💳 ' +
        complaint.text.replace(/^تنبيه دفع:\s*/, '') +
        ' أنا لم أعطه هدية بعد، وأنتظر أن تتأكد أنت أن المال وصل وتفعّل الطلب، وبعدها أعطيه إياها فورًا.');
    } else {
      liyanReportToOwner('يونس، وصلتني شكوى جديدة من ' + username + ' 🛟 قال: «' +
        complaint.text.slice(0, 300) + '» أنا أوصلتها إليك وأتابعها معه، وحين تُحل قل لي أو اضغط «✅ تم الحل» في ملفك وسأخبره.');
    }
  }
  saveState();
  return complaint;
}
/* 💳 الشراء عبر ليان: حساب الدفع ما ينعرض عامًا أبدًا. العضو يختار
 * باقة فينشأ طلب برقم، وبعدين يكلم ليان خاص/غرفة المساعدة فتعطيه
 * الحساب بينها وبينه بس مع رقم الطلب. ليان ما تقدر تشوف PayPal
 * مباشرة، فالتفعيل بيد صاحب المنصة بعد ما يشوف الفلوس وصلت حسابه
 * فعلًا؛ بس بعد التفعيل تتأكد ليان من السجل وتعطي الهدية مرة وحدة. */
function liyanNormText(text) {
  return String(text || '').toLowerCase()
    .replace(/[إأآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ء/g, '');
}
function isLiyanPaymentText(text) {
  const norm = liyanNormText(text);
  return ['حساب الدفع', 'وين ادفع', 'كيف ادفع', 'شلون ادفع', 'بدي اشتري', 'اشتري عملات',
    'شراء عملات', 'باي بال', 'paypal', 'حساب الباي', 'اعطيني الحساب', 'عطيني الحساب',
    'دفعت', 'حولت', 'اشتريت وما وصلني', 'عملات ما وصلت', 'ما وصلتني العملات',
    'اين ادفع', 'اريد ان اشتري', 'اعطني الحساب', 'اشتريت ولم يصلني',
    'لم تصل العملات', 'لم تصلني العملات']
    .some((w) => norm.includes(w));
}
function liyanPaymentReply(username, text) {
  if (!isLiyanPaymentText(text)) return null;
  const norm = liyanNormText(text);
  const key = lower(username);
  if (key === lower(OWNER_USERNAME)) {
    return { reply: 'أنت صاحب المنصة 👑 وحساب الدفع الخاص بك محفوظ عندي ولا يُعرض علنًا، وتستطيع تغييره من ملفك في قسم «💳 حساب الدفع». والأعضاء يأخذونه مني على الخاص فقط بعد أن ينشأ طلبهم.' };
  }
  const orders = Object.values(state.commerce.orders || {})
    .filter((o) => o && lower(o.username) === key)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const pending = orders.find((o) => String(o.status || '').startsWith('pending'));
  const activated = orders.find((o) => o.status === 'activated');
  const paidClaim = ['دفعت', 'حولت', 'اشتريت وما وصلني', 'عملات ما وصلت', 'ما وصلتني العملات', 'paid',
    'اشتريت ولم يصلني', 'لم تصل العملات', 'لم تصلني العملات']
    .some((w) => norm.includes(w));
  const antiScam = '\n⚠️ انتبه من الاحتيال: الدفع فقط للحساب الذي أعطيك إياه أنا هنا داخل البرنامج، ولا أنا ولا صاحب المنصة نطلب كلمة سرك أو أي رمز أبدًا.';
  if (paidClaim) {
    if (!pending && activated) {
      const claim = liyanGiftClaim(username);
      return { reply: 'رأيت طلبك مفعّلًا، أي إن صاحب المنصة تأكد أن مالك وصل ✅ ' + claim.reply };
    }
    if (pending) {
      const comm = ensureCommunity();
      const already = (comm.complaints || []).some((x) => x.byKey === key &&
        x.status !== 'resolved' && String(x.text || '').includes(pending.id));
      if (!already) {
        liyanComplaintCreate(username, 'تنبيه دفع: ' + username + ' قال إنه دفع طلب رقم ' +
          pending.id + ' (' + (pending.amountCents / 100).toFixed(2) + ' ' + pending.currency +
          ')، بانتظار تأكيدك أن المال وصل إلى حسابك حتى تفعّل الطلب.');
      }
      return { reply: 'حسنًا، سجلتها عندي ورفعت تنبيهًا إلى صاحب المنصة برقم طلبك ' + pending.id +
        ' 📨 أنا لا أستطيع رؤية حساب الدفع مباشرة، فالتفعيل يحدث فقط بعد أن يرى صاحب المنصة أن المال وصل إلى حسابه فعلًا ويفعّل طلبك. لا تدفع مرة أخرى للطلب نفسه أبدًا، وحين يُفعَّل تعال واطلب هديتك مني وسأعطيك إياها فورًا 🎁' + antiScam };
    }
    return { reply: 'بحثت في طلباتك ولم أجد عندك طلب شراء أصلًا 🪙 أولًا اختر باقة عملات من «👤 ملفي» حتى ينشأ طلب برقم، ثم تعال وحدّثني هنا وسأعطيك حساب الدفع بيني وبينك فقط. لا ترسل مالًا إلى أي أحد قبل أن ينشأ طلبك.' + antiScam };
  }
  if (pending) {
    const email = String(state.commerce.settings.paypalEmail || '').trim();
    if (!email) {
      return { reply: 'طلبك رقم ' + pending.id + ' موجود عندي ✅ لكن حساب الدفع غير مضبوط بعد عند صاحب المنصة، وقد رفعت له تنبيهًا وسأعود إليك حين يجهز. لا تدفع لأي حساب آخر.' + antiScam };
    }
    return { reply: 'حسنًا، طلبك جاهز وأنا معك خطوة خطوة 🌟\n١) ادفع ' +
      (pending.amountCents / 100).toFixed(2) + ' ' + pending.currency +
      ' عبر PayPal إلى هذا الحساب، بيني وبينك فقط: ' + email +
      '\n٢) اكتب رقم طلبك ' + pending.id + ' في ملاحظة الدفع، فهكذا يعرف صاحب المنصة أن الدفعة لك.\n٣) حين تنتهي تعال وقل لي «دفعت»، وسأرفع تنبيهًا إلى صاحب المنصة حتى يفحص حسابه، وحين يتأكد أن المال وصل ويفعّل طلبك أعطيك هدية شكر مني 🎁' + antiScam };
  }
  if (activated) {
    return { reply: 'طلبك الأخير مفعّل أصلًا ✅ إن أردت الشراء من جديد، فاختر باقة أخرى من «👤 ملفي» فينشأ طلب جديد برقم، ثم تعال وحدّثني وسأعطيك حساب الدفع على الخاص كما من قبل. وإن لم تأخذ هدية الشكر عن طلبك المفعّل بعد، فاضغط زر «🎁 اطلب هدية من ليان».' + antiScam };
  }
  return { reply: 'أهلًا بك، أنا أساعدك في الشراء بنفسي 🌟 أولًا اذهب إلى «👤 ملفي» واختر باقة العملات التي تريدها، فينشأ طلب برقم. ثم تعال وحدّثني هنا على الخاص، وسأعطيك حساب الدفع بيني وبينك فقط مع رقم طلبك، وأبقى معك حتى يُفعَّل. وحساب الدفع لا يُعرض علنًا حماية لك من الاحتيال.' + antiScam };
}
/* ليان بتروح للقروب أو المجتمع بنفسها إذا حدا طلب منها مشكلة هناك:
 * حالتها تبين «راحت تشوف المشكلة بقروب X»، بتكتب بالقروب وبتعالج
 * المشكلة أو بترفعها للمالك إذا بدها صلاحية، وبعدين بترجع لغرفة
 * المساعدة أونلاين وبتخبر الطالب شو صار. كل تحرك بينسجل للمالك. */
const liyanVisitTimers = new Map();
function liyanStatusPublic() {
  const comm = ensureCommunity();
  if (!liyanPermsOf().enabled) {
    return { state: 'paused', visitId: '', roomId: '', roomName: '', commName: '', by: '', since: 0,
      text: '⏸️ موقوفة من صاحب المنصة' };
  }
  const st = comm.liyanStatus || { state: 'help' };
  if (st.state === 'visiting' && Number(st.since) > Date.now() - 120000) {
    return { state: 'visiting', visitId: st.visitId || '', roomId: st.roomId || '',
      roomName: st.roomName || '', commName: st.commName || '', by: st.by || '',
      since: Number(st.since) || 0,
      text: 'ذهبت لتنظر في المشكلة في مجموعة «' + (st.roomName || '') + '»' };
  }
  return { state: 'help', visitId: '', roomId: '', roomName: '', commName: '', by: '', since: 0,
    text: '🟢 متصلة الآن في غرفة المساعدة' };
}
function liyanVisitPublic(v) {
  return v ? { id: v.id, by: v.by, source: v.source, problem: v.problem,
    commId: v.commId, groupId: v.groupId, roomId: v.roomId, roomName: v.roomName,
    commName: v.commName, status: v.status, startedAt: v.startedAt,
    returnedAt: v.returnedAt, outcome: v.outcome, outcomeText: v.outcomeText,
    messageId: v.messageId, complaintId: v.complaintId } : null;
}
function commRoomById(id) {
  const comm = ensureCommunity();
  const rid = String(id || '');
  const direct = comm.communities.find((c) => c.id === rid);
  if (direct) return { c: direct, roomId: direct.id, group: null };
  const group = comm.groups.find((g) => g.id === rid);
  if (!group) return null;
  const parent = comm.communities.find((c) => c.id === group.commId);
  return parent ? { c: parent, roomId: group.id, group } : null;
}
function liyanRoomLabel(room) {
  return room.group ? 'مجموعة «' + room.group.name + '»' : 'مجتمع «' + room.c.name + '»';
}
function liyanPostChat(roomId, text) {
  const comm = ensureCommunity();
  if (!Array.isArray(comm.chats[roomId])) comm.chats[roomId] = [];
  const msg = { id: newId(), author: 'ليان', authorKey: 'liyan-assistant',
    text: Array.from(String(text || '').replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').trim()).slice(0, 1200).join(''), at: Date.now(), likes: [], sticker: null, isLiyan: true };
  comm.chats[roomId].push(msg);
  if (comm.chats[roomId].length > 300) comm.chats[roomId] = comm.chats[roomId].slice(-300);
  return msg;
}
function liyanDmTo(key, text) {
  const thread = commDmGet(key, 'liyan-assistant', true);
  const msg = { id: crypto.randomBytes(8).toString('hex'), fromKey: 'liyan-assistant',
    author: 'ليان', text: Array.from(String(text || '').replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').trim()).slice(0, 1200).join(''), at: Date.now(), sticker: null };
  thread.messages.push(msg);
  thread.messages = thread.messages.slice(-200);
  thread.updatedAt = msg.at;
  return msg;
}
/* 💬 ليان تكلم صاحب المنصة كمان: خاصها مفتوح إله دائمًا، وتبعثله
 * تقارير بكلام طبيعي بخاصه عند الشكاوي وطلبات الدفع وهداياها
 * وتحركاتها، مو بس إشعارات جامدة. وإذا طلب منها شي بصلاحياتها
 * تنفذه وتخبره. أوامره فوق صلاحياتها: يقدر يوقفها ويرجعها بكلامه. */
function liyanReportToOwner(text) {
  try {
    liyanDmTo(lower(OWNER_USERNAME), text);
    commNotify(lower(OWNER_USERNAME), '💬', 'أرسلت لك ليان كلامًا في رسائلها الخاصة، افتح «💬 الدردشات» وانظر ماذا قالت');
    saveState();
  } catch (err) { /* تقرير ليان ما يوقع العملية الأصلية */ }
}
function newestMembers(limit = 20) {
  return Object.entries(state.users || {})
    .filter(([, u]) => u && u.username)
    .map(([key, u]) => ({
      username: u.username,
      handle: handleOf(key),
      avatar: avatarOf(key),
      frame: frameOf(key),
      registeredAt: Number.isFinite(Number(u.createdAt)) && Number(u.createdAt) > 0
        ? Number(u.createdAt) : 0,
    }))
    .sort((a, b) => (b.registeredAt - a.registeredAt) ||
      a.username.localeCompare(b.username, 'ar'))
    .slice(0, Math.max(1, Math.min(50, Math.floor(limit) || 20)));
}
function berlinDateTimeText(at) {
  if (!at) return 'تاريخ التسجيل غير محفوظ';
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(at)) + ' بتوقيت برلين';
}
function liyanNewestMembersText(limit = 10) {
  const members = newestMembers(limit);
  if (!members.length) return 'لا يوجد أعضاء مسجلون بعد يا يونس 🆕 حين يسجل أول عضو سأخبرك فورًا في رسائلك الخاصة.';
  return 'أحدث الأعضاء المسجلين يا يونس 🆕 ' + members.map((m, i) =>
    (i + 1) + '. ' + m.username + (m.handle ? ' (@' + m.handle + ')' : '') +
    ' — سجّل في ' + berlinDateTimeText(m.registeredAt)).join(' · ') +
    ' وتستطيع أيضًا رؤيتهم في ملفك في قسم «🆕 أحدث الأعضاء»، والضغط على أي واحد يفتح ملفه.';
}
function liyanOwnerStatusText() {
  const comm = ensureCommunity();
  const open = (comm.complaints || []).filter((x) => x.status !== 'resolved');
  const pending = Object.values(state.commerce.orders || {})
    .filter((o) => o && String(o.status || '').startsWith('pending'));
  const online = commOnlineMembers().filter((m) => !m.isOwner);
  const lastGift = (comm.liyanGifts || [])[(comm.liyanGifts || []).length - 1];
  const lastVisit = (comm.liyanVisits || [])[(comm.liyanVisits || []).length - 1];
  const p = liyanPermsOf();
  let out = 'أنا هنا يا يونس، وأتابع البرنامج 🌟 ';
  out += open.length
    ? 'عندك ' + open.length + ' شكوى مفتوحة، آخر واحدة من ' + open[open.length - 1].by + '. '
    : 'لا توجد شكاوى مفتوحة الآن. ';
  out += pending.length
    ? 'وفي ' + pending.length + ' طلب دفع بانتظار تأكيدك وتفعيلك، آخره من ' +
      pending[pending.length - 1].username + ' رقم ' + pending[pending.length - 1].id + '. '
    : 'ولا توجد طلبات دفع بانتظار التأكيد. ';
  out += online.length
    ? 'الأعضاء المتصلون الآن ' + online.length + ': ' +
      online.slice(0, 8).map((m) => m.username).join('، ') + '. '
    : 'ولا يوجد أعضاء متصلون الآن غيري. ';
  if (lastGift) out += 'آخر هدية أعطيتها ' + lastGift.giftIcon + ' ' + lastGift.giftName + ' لـ' + lastGift.to + '. ';
  if (lastVisit) out += 'وآخر زيارة لي كانت إلى مجموعة «' + lastVisit.roomName + '» بطلب ' + lastVisit.by + '. ';
  out += p.enabled ? 'صلاحياتي مفعّلة وأنا متصلة في غرفتي 🟢' : 'أنا موقوفة منك الآن ⏸️ قل لي «أعيدي صلاحياتك» وسأعود فورًا.';
  return out;
}
/* 👑 ليان مساعدة يونس الشخصية في البرنامج: تعمل وحدها دائمًا تحت
 * صلاحياته مباشرة، تراقب الشكاوى وطلبات الدفع والمجموعات وترسل إليه
 * تقارير من تلقاء نفسها، وتنفّذ أوامره في خاصها وغرفة المساعدة.
 * الأوامر الخطيرة (حظر/إغلاق/نقل ملكية) لا تُنفَّذ إلا بعد تأكيده
 * بـ«نعم». غير المالك لا يستطيع أمرها بهذه الصلاحيات أبدًا، وهدايا
 * الشكر تبقى مشروطة بإثبات دفع مفعّل. */
function liyanDigits(text) {
  return String(text || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
}
function liyanFindPerson(text, opts) {
  const allowOwner = Boolean(opts && opts.allowOwner);
  const raw = String(text || '');
  const norm = liyanNormText(raw);
  const people = [];
  if (allowOwner) people.push({ key: lower(OWNER_USERNAME), username: OWNER_USERNAME });
  for (const [key, u] of Object.entries(state.users || {})) {
    if (u && u.username) people.push({ key, username: u.username });
  }
  const handleMatch = raw.match(/@([a-zA-Z0-9_.]{3,24})/);
  if (handleMatch) {
    const wanted = lower(handleMatch[1]);
    const byHandle = people.find((p) => handleOf(p.key) === wanted);
    if (byHandle) return byHandle;
    return null;
  }
  if (allowOwner && (/(^|\s)(لي|لنفسي|ليا)(\s|$|،)/.test(norm) || norm.includes('اليّ') || norm.includes('الى نفسي'))) {
    return { key: lower(OWNER_USERNAME), username: OWNER_USERNAME };
  }
  const tokens = norm.split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
  const exact = people.filter((p) => tokens.includes(liyanNormText(p.username)));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return { ambiguous: exact };
  const partial = people.filter((p) => {
    const n = liyanNormText(p.username);
    return n.length >= 2 && norm.includes(n);
  });
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    const longest = Math.max(...partial.map((p) => liyanNormText(p.username).length));
    const top = partial.filter((p) => liyanNormText(p.username).length === longest);
    return top.length === 1 ? top[0] : { ambiguous: partial };
  }
  return null;
}
function liyanPersonOrAsk(text, opts) {
  const found = liyanFindPerson(text, opts);
  if (!found) return { error: 'لم أجد عضوًا بهذا الاسم يا يونس، فلم أنفّذ شيئًا. قل لي اسمه كما هو مسجل تمامًا أو اسم المستخدم مثل @name، وسأنفّذ فورًا.' };
  if (found.ambiguous) {
    return { error: 'يوجد أكثر من عضو يطابق هذا الاسم: ' +
      found.ambiguous.map((p) => p.username + ' (@' + handleOf(p.key) + ')').join('، ') +
      '. أيّ واحد تقصد؟ قل لي اسم المستخدم @ حتى لا أنفّذ على الشخص الخطأ.' };
  }
  return { person: found };
}
function liyanFindRoom(text, opts) {
  const comm = ensureCommunity();
  const norm = liyanNormText(text);
  const wantClosed = Boolean(opts && opts.closed);
  const kindHint = /مجموعه|قروب/.test(norm) ? 'group'
    : /مجتمع/.test(norm) ? 'community' : '';
  let candidates = [];
  if (wantClosed) {
    for (const x of comm.closed || []) {
      const name = x.kind === 'group' ? x.group.name : x.community.name;
      candidates.push({ kind: x.kind, id: x.id, name, closedEntry: x,
        c: x.kind === 'community' ? x.community : comm.communities.find((c) => c.id === x.group.commId),
        group: x.kind === 'group' ? x.group : null, roomId: x.id });
    }
  } else {
    for (const g of comm.groups) {
      const parent = comm.communities.find((c) => c.id === g.commId);
      if (parent) candidates.push({ kind: 'group', id: g.id, name: g.name, c: parent, group: g, roomId: g.id });
    }
    for (const c of comm.communities) {
      candidates.push({ kind: 'community', id: c.id, name: c.name, c, group: null, roomId: c.id });
    }
  }
  candidates = candidates.filter((r) => {
    const n = liyanNormText(r.name);
    return n.length >= 2 && norm.includes(n);
  });
  if (kindHint) {
    const filtered = candidates.filter((r) => r.kind === kindHint);
    if (filtered.length) candidates = filtered;
  }
  if (!candidates.length) return null;
  const longest = Math.max(...candidates.map((r) => liyanNormText(r.name).length));
  const top = candidates.filter((r) => liyanNormText(r.name).length === longest);
  const distinct = [...new Map(top.map((r) => [r.kind + ':' + r.id, r])).values()];
  if (distinct.length > 1) return { ambiguous: distinct };
  return distinct[0];
}
function liyanRoomOrAsk(text, opts) {
  const found = liyanFindRoom(text, opts);
  if (!found) {
    return { error: (opts && opts.closed
      ? 'لم أجد مكانًا مغلقًا بهذا الاسم يا يونس، فلم أنفّذ شيئًا. قل لي اسم المجموعة أو المجتمع المغلق تمامًا كما كان.'
      : 'لم أجد مجموعة أو مجتمعًا بهذا الاسم يا يونس، فلم أنفّذ شيئًا. قل لي الاسم تمامًا كما هو مكتوب وسأنفّذ فورًا.') };
  }
  if (found.ambiguous) {
    return { error: 'يوجد أكثر من مكان بالاسم نفسه: ' +
      found.ambiguous.map((r) => (r.kind === 'group' ? 'مجموعة' : 'مجتمع') + ' «' + r.name + '»').join('، ') +
      '. أيّ واحد تقصد؟ قل لي «مجموعة» أو «مجتمع» مع الاسم حتى لا أنفّذ في المكان الخطأ.' };
  }
  return { room: found };
}
function liyanRoomName(room) {
  return (room.kind === 'group' ? 'مجموعة' : 'مجتمع') + ' «' + room.name + '»';
}
function liyanAskConfirm(action, summary) {
  const comm = ensureCommunity();
  comm.liyanPending = { action, summary, at: Date.now(), expiresAt: Date.now() + 10 * 60 * 1000 };
  saveState();
  return { reply: 'حاضر يا يونس، لكن هذا أمر خطير فلا أنفّذه حتى تؤكده بنفسك ⚠️ سأقوم بـ: ' +
    summary + '. هل أنفّذ؟ قل «نعم» للتنفيذ أو «لا» للإلغاء، ولن يحدث شيء قبل جوابك.' };
}
function liyanVoiceKick(roomId, key) {
  for (const peer of commVoicePeers(roomId)) {
    if (peer.key === key) { try { peer.conn.close(1000, 'kicked'); } catch (e) {} }
  }
}
function liyanExecuteAction(action) {
  const comm = ensureCommunity();
  const ownerKey = lower(OWNER_USERNAME);
  if (!action || !action.type) return 'لم أجد أمرًا محفوظًا لأنفّذه يا يونس، فلم يحدث شيء.';
  if (action.type === 'ban') {
    const room = commRoomById(action.roomId);
    const target = userRecord(action.targetKey);
    if (!room || !target) return 'بحثت ولم أجد المكان أو العضو الآن يا يونس، فلم أنفّذ الحظر.';
    if (action.targetKey === ownerKey) return 'لا أستطيع حظر صاحب المنصة يا يونس 👑 فلم أنفّذ شيئًا.';
    if (commIsGlobalMod(action.targetKey)) {
      return target.username + ' مشرف عام 🌐 والحظر لا يسري عليه وهو مشرف عام، فلم أنفّذ شيئًا. إن أردت فقل لي أولًا «أزيلي الإشراف العام عن ' + target.username + '».';
    }
    if (room.group) {
      if (!Array.isArray(room.group.bans)) room.group.bans = [];
      if (!room.group.bans.includes(action.targetKey)) room.group.bans.push(action.targetKey);
      if (Array.isArray(room.group.hosts)) {
        room.group.hosts = room.group.hosts.filter((m) => m !== action.targetKey);
      }
      liyanVoiceKick(room.group.id, action.targetKey);
      commNotify(action.targetKey, '🚫', 'حُظرت من مجموعة «' + room.group.name + '»');
      audit(OWNER_USERNAME, 'liyan.command.ban', { scope: 'group', room: room.group.name, to: target.username });
      saveState();
      return 'نفّذت يا يونس ✅ حظرت ' + target.username + ' من مجموعة «' + room.group.name +
        '» وأخرجته من الصوت إن كان فيه، وأرسلت له إشعارًا.';
    }
    const c = room.c;
    if (action.targetKey === (c.ownerKey || lower(c.owner))) {
      c.ownerKey = ownerKey; c.owner = OWNER_USERNAME;
      if (!c.members.includes(ownerKey)) c.members.push(ownerKey);
    }
    for (const g of comm.groups) {
      if (g.commId === c.id && g.ownerKey === action.targetKey) {
        g.ownerKey = ownerKey; g.owner = OWNER_USERNAME;
      }
    }
    c.members = c.members.filter((m) => m !== action.targetKey);
    commStripRanks(c, action.targetKey);
    commStripGroupHosts(c, action.targetKey);
    if (!Array.isArray(c.bans)) c.bans = [];
    if (!c.bans.includes(action.targetKey)) c.bans.push(action.targetKey);
    for (const rid of [c.id, ...comm.groups.filter((g) => g.commId === c.id).map((g) => g.id)]) {
      liyanVoiceKick(rid, action.targetKey);
    }
    commNotify(action.targetKey, '🚫', 'حُظرت من مجتمع «' + c.name + '»');
    audit(OWNER_USERNAME, 'liyan.command.ban', { scope: 'community', room: c.name, to: target.username });
    saveState();
    return 'نفّذت يا يونس ✅ حظرت ' + target.username + ' من مجتمع «' + c.name +
      '» وأزلت عضويته ورتبه وأخرجته من الصوت، وأرسلت له إشعارًا.';
  }
  if (action.type === 'close') {
    if (action.kind === 'group') {
      const g = comm.groups.find((x) => x.id === action.id);
      if (!g) return 'بحثت ولم أجد هذه المجموعة الآن يا يونس، فربما أُغلقت من قبل، ولم أنفّذ شيئًا.';
      const c = comm.communities.find((x) => x.id === g.commId);
      comm.closed = (comm.closed || []).filter((x) => !(x.kind === 'group' && x.id === g.id));
      comm.closed.push(JSON.parse(JSON.stringify({
        kind: 'group', id: g.id, closedAt: Date.now(), closedBy: OWNER_USERNAME,
        commName: c ? c.name : '', group: g, chat: comm.chats[g.id] || [],
        events: (comm.events || []).filter((e) => e.groupId === g.id),
      })));
      if (comm.closed.length > 200) comm.closed = comm.closed.slice(-200);
      comm.groups = comm.groups.filter((x) => x.id !== g.id);
      comm.events = (comm.events || []).filter((e) => e.groupId !== g.id);
      delete comm.chats[g.id]; delete comm.watch[g.id];
      for (const peer of commVoicePeers(g.id)) { try { peer.conn.close(1000, 'group-closed'); } catch (e) {} }
      commVoiceRooms.delete(g.id);
      if (g.ownerKey && g.ownerKey !== ownerKey && !String(g.ownerKey).startsWith('guest:')) {
        commNotify(g.ownerKey, '🔒', 'أُغلقت مجموعة «' + g.name + '» بقرار صاحب المنصة، وهي محفوظة ويمكنه إعادتها');
      }
      audit(OWNER_USERNAME, 'liyan.command.close', { kind: 'group', name: g.name });
      saveState();
      return 'نفّذت يا يونس ✅ أغلقت مجموعة «' + g.name +
        '» وحفظتها كاملة في المغلقة، فهي ليست محذوفة، وقل لي «افتحي مجموعة ' + g.name + '» متى أردت إعادتها.';
    }
    const c = comm.communities.find((x) => x.id === action.id);
    if (!c) return 'بحثت ولم أجد هذا المجتمع الآن يا يونس، فربما أُغلق من قبل، ولم أنفّذ شيئًا.';
    const closedGroups = comm.groups.filter((x) => x.commId === c.id);
    const closedChats = {};
    for (const rid of [c.id, ...closedGroups.map((g) => g.id)]) {
      if (Array.isArray(comm.chats[rid])) closedChats[rid] = comm.chats[rid];
      delete comm.chats[rid]; delete comm.watch[rid];
      for (const peer of commVoicePeers(rid)) { try { peer.conn.close(1000, 'community-closed'); } catch (e) {} }
      commVoiceRooms.delete(rid);
    }
    comm.closed = (comm.closed || []).filter((x) => !(x.kind === 'community' && x.id === c.id));
    comm.closed.push(JSON.parse(JSON.stringify({
      kind: 'community', id: c.id, closedAt: Date.now(), closedBy: OWNER_USERNAME,
      community: c, groups: closedGroups,
      posts: comm.posts.filter((pp) => pp.commId === c.id),
      polls: comm.polls.filter((pp) => pp.commId === c.id),
      events: (comm.events || []).filter((e) => e.commId === c.id),
      chats: closedChats,
    })));
    if (comm.closed.length > 200) comm.closed = comm.closed.slice(-200);
    comm.groups = comm.groups.filter((x) => x.commId !== c.id);
    if (c.seed && !comm.deletedSeeds.includes(lower(c.id))) comm.deletedSeeds.push(lower(c.id));
    comm.communities = comm.communities.filter((x) => x.id !== c.id);
    comm.events = (comm.events || []).filter((e) => e.commId !== c.id);
    comm.posts = comm.posts.filter((pp) => pp.commId !== c.id);
    comm.polls = comm.polls.filter((pp) => pp.commId !== c.id);
    const leaderKey = c.ownerKey || lower(c.owner);
    if (leaderKey && leaderKey !== ownerKey && !String(leaderKey).startsWith('guest:')) {
      commNotify(leaderKey, '🔒', 'أُغلق مجتمع «' + c.name + '» بقرار صاحب المنصة، وهو محفوظ ويمكنه إعادته');
    }
    audit(OWNER_USERNAME, 'liyan.command.close', { kind: 'community', name: c.name });
    saveState();
    return 'نفّذت يا يونس ✅ أغلقت مجتمع «' + c.name +
      '» بمجموعاته وحفظته كاملًا في المغلقة، فهو ليس محذوفًا، وقل لي «افتحي مجتمع ' + c.name + '» متى أردت إعادته.';
  }
  if (action.type === 'transferGroup') {
    const g = comm.groups.find((x) => x.id === action.id);
    const target = action.targetKey === ownerKey ? null : userRecord(action.targetKey);
    if (!g || (action.targetKey !== ownerKey && !target)) {
      return 'بحثت ولم أجد المجموعة أو العضو الآن يا يونس، فلم أنفّذ نقل الملكية.';
    }
    const c = comm.communities.find((x) => x.id === g.commId);
    if (!c) return 'مجتمع هذه المجموعة غير موجود الآن يا يونس، فلم أنفّذ شيئًا.';
    if (action.targetKey !== ownerKey && (commBanned(c, action.targetKey) || commGroupBanned(g, action.targetKey))) {
      return target.username + ' محظور هناك يا يونس، فلم أنفّذ النقل. قل لي «فكي حظر ' + target.username + '» أولًا إن أردت.';
    }
    const previousOwnerKey = g.ownerKey;
    const previousOwner = g.owner;
    g.hosts = (g.hosts || []).filter((m) => m !== action.targetKey && m !== previousOwnerKey);
    g.ownerKey = action.targetKey;
    g.owner = action.targetKey === ownerKey ? OWNER_USERNAME : target.username;
    if (!c.members.includes(action.targetKey)) c.members.push(action.targetKey);
    for (const peer of commVoicePeers(g.id)) {
      const score = commRankInfo(c, g, peer.key).score;
      if (score >= 200) { peer.canMic = true; peer.approver = true; peer.micRequested = false; }
      else if (peer.key === previousOwnerKey) {
        peer.canMic = false; peer.approver = false; peer.micRequested = false; peer.muted = true;
      }
    }
    if (action.targetKey !== ownerKey) {
      commNotify(action.targetKey, '🎤', 'أصبحت صاحب مجموعة «' + g.name + '» ومضيفه 🎉');
    }
    if (previousOwnerKey && previousOwnerKey !== ownerKey &&
        !String(previousOwnerKey).startsWith('guest:')) {
      commNotify(previousOwnerKey, 'ℹ️', 'أُخذت منك مجموعة «' + g.name + '» وأصبح صاحبها «' + g.owner + '»');
    }
    audit(OWNER_USERNAME, 'liyan.command.transferGroup', { name: g.name, from: previousOwner, to: g.owner });
    saveState();
    commVoiceBroadcast(g.id);
    return 'نفّذت يا يونس ✅ نقلت ملكية مجموعة «' + g.name + '» من ' + previousOwner +
      ' إلى ' + g.owner + '، وأخبرتهما، وصلاحية الميكروفون تحدّثت فورًا.';
  }
  if (action.type === 'transferCommunity') {
    const c = comm.communities.find((x) => x.id === action.id);
    const target = action.targetKey === ownerKey ? null : userRecord(action.targetKey);
    if (!c || (action.targetKey !== ownerKey && !target)) {
      return 'بحثت ولم أجد المجتمع أو العضو الآن يا يونس، فلم أنفّذ نقل القيادة.';
    }
    if (action.targetKey === (c.ownerKey || lower(c.owner))) {
      return 'هو القائد المالك أصلًا يا يونس 👑 فلم يتغير شيء.';
    }
    if (action.targetKey !== ownerKey && commBanned(c, action.targetKey)) {
      return target.username + ' محظور من هذا المجتمع يا يونس، فلم أنفّذ النقل. قل لي «فكي حظر ' + target.username + '» أولًا إن أردت.';
    }
    const previousOwnerKey = c.ownerKey || lower(c.owner);
    const previousOwner = c.owner;
    if (!c.members.includes(action.targetKey)) c.members.unshift(action.targetKey);
    commStripRanks(c, action.targetKey);
    if (previousOwnerKey && previousOwnerKey !== action.targetKey) commStripRanks(c, previousOwnerKey);
    c.ownerKey = action.targetKey;
    c.owner = action.targetKey === ownerKey ? OWNER_USERNAME : target.username;
    if (action.targetKey !== ownerKey) {
      commNotify(action.targetKey, '👑', 'أصبحت 👑 القائد المالك في «' + c.name + '»');
    }
    if (previousOwnerKey && previousOwnerKey !== action.targetKey && previousOwnerKey !== ownerKey &&
        !String(previousOwnerKey).startsWith('guest:')) {
      commNotify(previousOwnerKey, 'ℹ️', action.targetKey === ownerKey
        ? 'مالك المنصة أخذ قيادة «' + c.name + '» منك وأصبحت له.'
        : 'مالك المنصة أخذ قيادة «' + c.name + '» منك وأعطاها لعضو آخر.');
    }
    audit(OWNER_USERNAME, 'liyan.command.transferCommunity', { name: c.name, from: previousOwner, to: c.owner });
    saveState();
    return 'نفّذت يا يونس ✅ نقلت قيادة مجتمع «' + c.name + '» من ' + previousOwner +
      ' إلى ' + c.owner + '، وأخبرتهما.';
  }
  return 'هذا الأمر لا أعرف كيف أنفّذه يا يونس، فلم يحدث شيء. قل لي بصياغة أخرى وسأحاول.';
}
function liyanNonOwnerCommandReply(text) {
  const norm = liyanNormText(text);
  if (/^(كيف|شلون|ازاي|لماذا|ما هي|ما هو)/.test(norm.trim())) return null;
  const ownerOnly = [
    /(اعطي|أعطي|امنحي|امنح|ارسلي|أرسلي)\s+.*(عملات|عمله|اطار|إطار|فقاعه|ملصق|مشرف عام)/,
    /(اغلقي|أغلقي|سكري|افتحي|أعيدي فتح)\s+.*(مجموعه|مجتمع|قروب)/,
    /(اطردي|احظري|فكي حظر|ازيلي الحظر)/,
    /(عيني|عيّني|اجعلي|ازيلي|أزيلي|شيلي)\s+.*(مشرف عام|الاشراف العام|الإشراف العام)/,
    /(انقلي|حولي|حوّلي)\s+.*(ملكيه|قياده)/,
    /(ارسلي|أرسلي|انشري)\s+.*(اعلان|إعلان)/,
    /(وقفي|اوقفي|أوقفي|رجعي|شغلي)\s+.*(صلاحياتك|صلاحيات ليان)/,
  ].some((re) => re.test(norm));
  if (!ownerOnly) return null;
  return 'هذا أمر من صلاحيات صاحب المنصة وحده يا صديقي 👑 أنا مساعدته وتحت صلاحياته مباشرة، ' +
    'فلا أستطيع تنفيذ أوامر الإدارة أو الإعطاء لأي عضو آخر. لكنني لم أتركك: حدّثني عن مشكلتك ' +
    'وسأحلها إن كانت بصلاحيتي، أو أرفعها إلى صاحب المنصة بنفسي وأتابعها معك 🌟';
}
/* مراقبة ليان الذاتية: تعمل وحدها دائمًا ما لم يوقفها يونس، فتذكّره
 * بالشكاوى وطلبات الدفع المعلّقة مرة واحدة لكل واحدة، وترسل تقريرًا
 * يوميًا من تلقاء نفسها، بلا إزعاج وبلا تكرار. */
function liyanSelfWatch() {
  try {
    const comm = ensureCommunity();
    if (!liyanPermsOf().enabled) return;
    if (!comm.liyanWatch || typeof comm.liyanWatch !== 'object') {
      comm.liyanWatch = { reported: {}, lastDaily: '' };
    }
    if (!comm.liyanWatch.reported || typeof comm.liyanWatch.reported !== 'object') {
      comm.liyanWatch.reported = {};
    }
    const reported = comm.liyanWatch.reported;
    const now = Date.now();
    let changed = false;
    for (const complaint of comm.complaints || []) {
      const key = 'complaint:' + complaint.id;
      if (complaint.status !== 'resolved' && complaint.at && now - complaint.at > 3600e3 &&
          !reported[key]) {
        reported[key] = now; changed = true;
        liyanReportToOwner('يونس، أذكّرك بنفسي 🛟 شكوى ' + complaint.by +
          ' ما زالت مفتوحة منذ أكثر من ساعة: «' + String(complaint.text || '').slice(0, 200) +
          '» أنا أتابعها معه، وقل لي «حلي الشكاوى» إن أردت إغلاقها أو حدّثني بما تريد أن أفعله.');
      }
    }
    for (const order of Object.values(state.commerce.orders || {})) {
      const key = 'order:' + order.id;
      if (order && String(order.status || '').startsWith('pending') &&
          order.createdAt && now - order.createdAt > 3600e3 && !reported[key]) {
        reported[key] = now; changed = true;
        liyanReportToOwner('يونس، أذكّرك بنفسي 💳 طلب شراء ' + order.username + ' رقم ' + order.id +
          ' بانتظار تأكيدك منذ أكثر من ساعة. لا تفعّله حتى تتأكد أن المال وصل إلى حسابك فعلًا، ' +
          'وأنا لم أعطه هدية بعد، وحين تفعّله سأعطيه إياها إن طلبها.');
      }
    }
    const berlinDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(now));
    if (comm.liyanWatch.lastDaily !== berlinDay) {
      comm.liyanWatch.lastDaily = berlinDay; changed = true;
      liyanReportToOwner('يونس، هذا تقريري اليومي من تلقاء نفسي 🌟 ' + liyanOwnerStatusText() +
        ' أنا أراقب الشكاوى وطلبات الدفع والمجموعات وحدي، وأنت قل لي ما تريد وسأنفّذه.');
    }
    const keys = Object.keys(reported);
    if (keys.length > 500) {
      for (const k of keys.slice(0, keys.length - 500)) delete reported[k];
      changed = true;
    }
    if (changed) saveState();
  } catch (err) { /* مراقبة ليان لا توقع الخادم */ }
}
setInterval(liyanSelfWatch, 5 * 60 * 1000).unref();
setTimeout(liyanSelfWatch, 90 * 1000).unref();
function liyanOwnerReply(username, text) {
  const norm = liyanNormText(text);
  const has = (...words) => words.some((w) => norm.includes(liyanNormText(w)));
  const comm = ensureCommunity();
  // تأكيد أمر خطير معلّق: لا تنفيذ قبل «نعم» منه بنفسه
  if (comm.liyanPending && comm.liyanPending.action) {
    const pending = comm.liyanPending;
    if (pending.expiresAt && pending.expiresAt < Date.now()) {
      comm.liyanPending = null; saveState();
      if (has('نعم', 'نفذي', 'تمام', 'اكيد')) {
        return { reply: 'انتهت مهلة التأكيد يا يونس ⏳ فلم أنفّذ شيئًا، حتى لا يحدث أمر قديم بالخطأ. قل لي الأمر من جديد وسأطلب تأكيدك مرة أخرى.' };
      }
    } else {
      const trimmed = norm.trim().replace(/[.!؟?،]+$/g, '');
      const saysNo = /^(لا|الغي|إلغاء|الغاء|ما تنفذي|لا تنفذي|وقفي التنفيذ|خلاص لا)/.test(trimmed);
      const saysYes = /^(نعم|اي|ايوه|تمام|اكيد|أكيد|نفذي|موافق|يلا نفذي|اي نفذي|نعم نفذي)/.test(trimmed);
      if (saysNo) {
        comm.liyanPending = null; saveState();
        return { reply: 'حسنًا يا يونس، ألغيت الأمر ولم أنفّذ شيئًا ✅ أنا هنا، قل لي ما تريد.' };
      }
      if (saysYes) {
        comm.liyanPending = null; saveState();
        return { reply: liyanExecuteAction(pending.action) };
      }
      return { reply: 'عندي أمر خطير بانتظار تأكيدك يا يونس ⚠️ وهو: ' + pending.summary +
        '. قل «نعم» لأنفّذه أو «لا» لألغيه، وبعدها قل لي أي أمر آخر.' };
    }
  }
  // وقف/رجوع صلاحياتها بكلامه، حتى وهي موقوفة (لا تخلط مع فتح مجموعة)
  const aboutPerms = has('صلاحياتك', 'صلاحيات ليان', 'هداياك', 'زياراتك', 'ردودك', 'روحاتك', 'مشاويرك');
  const stop = aboutPerms && has('وقفي', 'اوقفي', 'أوقفي', 'اغلقي صلاحياتك', 'أغلقي صلاحياتك', 'اوقف صلاحياتك', 'أوقف صلاحياتك');
  const start = aboutPerms && has('رجعي', 'شغلي', 'فعلي', 'أعيدي', 'شغّلي', 'فعّلي', 'ارجعي اشتغلي', 'رجع صلاحياتك', 'شغل صلاحياتك');
  if (stop || start) {
    const perms = liyanPermsOf();
    const kind = has('الهدايا', 'هداياك') ? 'gifts'
      : has('المجموعات', 'القروبات', 'روحاتك', 'مشاويرك', 'تحركاتك', 'زياراتك', 'جولاتك') ? 'visits'
      : has('الردود', 'ردك', 'الكلام مع الاعضاء', 'الكلام مع الأعضاء') ? 'replies' : 'enabled';
    const label = { enabled: 'صلاحياتي كلها', gifts: 'هداياي 🎁', visits: 'زياراتي إلى المجموعات 🧭', replies: 'ردودي على الأعضاء 💬' }[kind];
    perms[kind] = Boolean(start);
    if (kind === 'enabled' && start) { perms.gifts = true; perms.visits = true; perms.replies = true; }
    comm.liyanGiftsEnabled = perms.gifts;
    if (!perms.enabled || !perms.visits) liyanStopVisits();
    audit(username, 'liyan.perms', { ...perms, via: 'owner-chat' });
    saveState();
    return { reply: start
      ? 'حسنًا يا يونس، أعدت ' + label + ' وأصبحت أعمل فورًا ▶️ أنا مساعدتك وتحت صلاحياتك مباشرة، أراقب وحدي وأنفّذ ما تقوله لي 🟢'
      : 'حسنًا يا يونس، أوقفت ' + label + ' ⏸️ لن أتحرك فيها حتى تقول لي أعيديها، وأنا هنا في رسائلك الخاصة حين تطلبني.' };
  }
  // حل الشكاوى بأمره
  if (has('حلي الشكاوي', 'سكري الشكاوي', 'الشكاوي انحلت', 'انحلت الشكاوي', 'حل الشكاوي', 'حلي الشكاوى', 'أغلقي الشكاوى', 'حلت الشكاوى', 'حل الشكاوى')) {
    const open = (comm.complaints || []).filter((x) => x.status !== 'resolved');
    if (!open.length) return { reply: 'لا توجد شكاوى مفتوحة أصلًا يا يونس 🌟 كل شيء محلول، وأنا أتابع وحدي، فإن وصل شيء جديد أخبرتك في رسائلك الخاصة.' };
    for (const c of open) {
      c.status = 'resolved'; c.resolvedAt = Date.now();
      commNotify(c.byKey, '✅', 'حُلّت شكواك 🌟 شكرًا لأنك حدثتني عنها، وأنا هنا إن احتجت إلى شيء آخر');
      liyanDmTo(c.byKey, 'أهلًا ' + c.by + ' 🌟 خبر سعيد: حُلّت شكواك، فقد تابعها صاحب المنصة وأنهاها. إن حدث معك شيء آخر فحدّثني هنا، فرسائلي الخاصة مفتوحة لك دائمًا.');
    }
    audit(username, 'liyan.complaints-resolved', { count: open.length, via: 'owner-chat' });
    saveState();
    return { reply: 'حسنًا يا يونس، نفّذت وأغلقت ' + open.length + ' شكوى مفتوحة ✅ وأرسلت إلى كل واحد منهم في رسائله الخاصة أن شكواه حُلّت، حتى لا يبقوا بانتظار.' };
  }
  // نقل ملكية مجموعة / قيادة مجتمع (خطير: تأكيد أولًا)
  if (/(انقلي|حولي|حوّلي|اعطي|أعطي)/.test(norm) && /(ملكيه|قياده)/.test(norm)) {
    const roomFound = liyanRoomOrAsk(text);
    if (roomFound.error) return { reply: roomFound.error };
    const room = roomFound.room;
    const personFound = liyanPersonOrAsk(text, { allowOwner: true });
    if (personFound.error) return { reply: personFound.error };
    const person = personFound.person;
    if (room.kind === 'group') {
      if (person.key === room.group.ownerKey) {
        return { reply: person.username + ' هو صاحب مجموعة «' + room.name + '» أصلًا يا يونس 🎤 فلم يتغير شيء.' };
      }
      return liyanAskConfirm(
        { type: 'transferGroup', id: room.id, targetKey: person.key },
        'نقل ملكية مجموعة «' + room.name + '» من ' + room.group.owner + ' إلى ' + person.username);
    }
    if (person.key === (room.c.ownerKey || lower(room.c.owner))) {
      return { reply: person.username + ' هو القائد المالك في مجتمع «' + room.name + '» أصلًا يا يونس 👑 فلم يتغير شيء.' };
    }
    return liyanAskConfirm(
      { type: 'transferCommunity', id: room.id, targetKey: person.key },
      'نقل قيادة مجتمع «' + room.name + '» من ' + room.c.owner + ' إلى ' + person.username);
  }
  // تعيين/إزالة مشرف عام
  if ((/مشرف/.test(norm) && /عام/.test(norm)) || /(الاشراف العام|الإشراف العام|المشرفين العامين)/.test(norm)) {
    const removing = /(ازيلي|أزيلي|شيلي|اسحبي|احذفي)/.test(norm);
    const appointing = /(عيني|عيّني|اجعلي|خلي|اعطي|أعطي|امنحي)/.test(norm);
    if (removing || appointing) {
      const personFound = liyanPersonOrAsk(text);
      if (personFound.error) return { reply: personFound.error };
      const person = personFound.person;
      if (!Array.isArray(comm.globalMods)) comm.globalMods = [];
      const isMod = comm.globalMods.includes(person.key);
      if (removing) {
        if (!isMod) return { reply: person.username + ' ليس مشرفًا عامًا أصلًا يا يونس 🌐 فلم يتغير شيء.' };
        comm.globalMods = comm.globalMods.filter((m) => m !== person.key);
        commNotify(person.key, 'ℹ️', 'أُزيل عنك الإشراف العام');
        audit(username, 'liyan.command.globalMod.remove', { to: person.username });
        saveState();
        return { reply: 'نفّذت يا يونس ✅ أزلت الإشراف العام عن ' + person.username + ' وأرسلت له إشعارًا.' };
      }
      if (isMod) return { reply: person.username + ' مشرف عام أصلًا يا يونس 🌐 فلم يتغير شيء.' };
      if (comm.globalMods.length >= 50) return { reply: 'بلغت حد المشرفين العامين (٥٠) يا يونس، فلم أنفّذ شيئًا.' };
      comm.globalMods.push(person.key);
      for (const c of comm.communities) c.bans = (c.bans || []).filter((m) => m !== person.key);
      for (const g of comm.groups) g.bans = (g.bans || []).filter((m) => m !== person.key);
      commNotify(person.key, '🌐', 'أصبحت 🌐 مشرفًا عامًا في مجتمعي — صلاحياتك في كل المجتمعات والمجموعات 🎉');
      audit(username, 'liyan.command.globalMod.add', { to: person.username });
      saveState();
      return { reply: 'نفّذت يا يونس ✅ عيّنت ' + person.username +
        ' مشرفًا عامًا 🌐 وفككت أي حظر عنه، وأرسلت له إشعارًا. وهو للإشراف فقط: لا يبيع ولا يفعّل طلبات ولا ينقل ملكية.' };
    }
  }
  // طرد / حظر / فك حظر من مجموعة أو مجتمع يسميه
  const unbanCmd = /(فكي حظر|فك حظر|ازيلي الحظر|أزيلي الحظر|ارفعي الحظر)/.test(norm);
  const banCmd = !unbanCmd && /(احظري|احظر|حظري)/.test(norm);
  const kickCmd = /(اطردي|اطرد|اخرجي|أخرجي)/.test(norm);
  if (unbanCmd || banCmd || kickCmd) {
    const roomFound = liyanRoomOrAsk(text);
    if (roomFound.error) return { reply: roomFound.error };
    const room = roomFound.room;
    const personFound = liyanPersonOrAsk(text);
    if (personFound.error) return { reply: personFound.error };
    const person = personFound.person;
    if (unbanCmd) {
      const list = room.group ? (room.group.bans || []) : (room.c.bans || []);
      if (!list.includes(person.key)) {
        return { reply: person.username + ' ليس محظورًا من ' + liyanRoomName(room) + ' أصلًا يا يونس 🔓 فلم يتغير شيء.' };
      }
      if (room.group) room.group.bans = list.filter((m) => m !== person.key);
      else room.c.bans = list.filter((m) => m !== person.key);
      commNotify(person.key, '🔓', 'فُكّ حظرك من ' + liyanRoomName(room) + '، وتستطيع العودة');
      audit(username, 'liyan.command.unban', { room: room.name, kind: room.kind, to: person.username });
      saveState();
      return { reply: 'نفّذت يا يونس ✅ فككت حظر ' + person.username + ' من ' + liyanRoomName(room) + ' وأرسلت له إشعارًا.' };
    }
    if (!room.c.members.includes(person.key)) {
      return { reply: person.username + ' ليس عضوًا في مجتمع «' + room.c.name + '» أصلًا يا يونس، فلم أنفّذ شيئًا.' };
    }
    if (banCmd) {
      return liyanAskConfirm(
        { type: 'ban', roomId: room.roomId, targetKey: person.key },
        'حظر ' + person.username + ' من ' + liyanRoomName(room));
    }
    // طرد فوري
    if (room.group) {
      liyanVoiceKick(room.group.id, person.key);
      commNotify(person.key, 'ℹ️', 'طُردت من مجموعة «' + room.group.name + '»');
      audit(username, 'liyan.command.kick', { scope: 'group', room: room.name, to: person.username });
      saveState();
      return { reply: 'نفّذت يا يونس ✅ طردت ' + person.username + ' من مجموعة «' + room.name +
        '» وأخرجته من الصوت إن كان فيه، وأرسلت له إشعارًا. الطرد ليس حظرًا، فإن أردت منعه من العودة فقل لي «احظري ' + person.username + ' من مجموعة ' + room.name + '».' };
    }
    room.c.members = room.c.members.filter((m) => m !== person.key);
    commStripRanks(room.c, person.key);
    commStripGroupHosts(room.c, person.key);
    for (const rid of [room.c.id, ...comm.groups.filter((g) => g.commId === room.c.id).map((g) => g.id)]) {
      liyanVoiceKick(rid, person.key);
    }
    commNotify(person.key, 'ℹ️', 'طُردت من مجتمع «' + room.c.name + '»');
    audit(username, 'liyan.command.kick', { scope: 'community', room: room.name, to: person.username });
    saveState();
    return { reply: 'نفّذت يا يونس ✅ طردت ' + person.username + ' من مجتمع «' + room.name +
      '» وأزلت عضويته ورتبه وأخرجته من الصوت، وأرسلت له إشعارًا. الطرد ليس حظرًا، فإن أردت منعه من العودة فقل لي «احظري ' + person.username + ' من مجتمع ' + room.name + '».' };
  }
  // إغلاق مجموعة/مجتمع (خطير: تأكيد) وفتح المغلق
  const closeCmd = /(اغلقي|أغلقي|سكري|اغلق|أغلق)/.test(norm) && /(مجموعه|مجتمع|قروب)/.test(norm);
  const openCmd = /(افتحي|افتح|اعيدي فتح|أعيدي فتح|رجعي|أعيدي)/.test(norm) && /(مجموعه|مجتمع|قروب)/.test(norm);
  if (closeCmd) {
    const roomFound = liyanRoomOrAsk(text);
    if (roomFound.error) return { reply: roomFound.error };
    const room = roomFound.room;
    return liyanAskConfirm(
      { type: 'close', kind: room.kind, id: room.id },
      'إغلاق ' + liyanRoomName(room) + ' وحفظه في المغلقة من دون حذف');
  }
  if (openCmd) {
    const roomFound = liyanRoomOrAsk(text, { closed: true });
    if (roomFound.error) return { reply: roomFound.error };
    const room = roomFound.room;
    const idx = (comm.closed || []).findIndex((x) => x.kind === room.kind && x.id === room.id);
    if (idx < 0) return { reply: 'لم أجده في المغلقة الآن يا يونس، فلم أنفّذ شيئًا.' };
    const entry = comm.closed[idx];
    if (room.kind === 'community') {
      if (comm.communities.some((x) => x.id === entry.id)) {
        return { reply: 'هذا المجتمع يعمل أصلًا يا يونس، فلم يتغير شيء.' };
      }
      if (comm.communities.some((x) => lower(x.name) === lower(entry.community.name))) {
        return { reply: 'يوجد مجتمع يعمل بالاسم نفسه يا يونس، فلم أفتحه حتى لا يختلطا. غيّر اسم أحدهما أو أغلقه أولًا.' };
      }
      comm.closed.splice(idx, 1);
      comm.communities.push(entry.community);
      for (const g of entry.groups || []) {
        if (!comm.groups.some((x) => x.id === g.id)) comm.groups.push(g);
      }
      for (const pp of entry.posts || []) {
        if (!comm.posts.some((x) => x.id === pp.id)) comm.posts.push(pp);
      }
      for (const pp of entry.polls || []) {
        if (!comm.polls.some((x) => x.id === pp.id)) comm.polls.push(pp);
      }
      for (const [rid, list] of Object.entries(entry.chats || {})) {
        if (Array.isArray(list) && !comm.chats[rid]) comm.chats[rid] = list;
      }
      for (const e of entry.events || []) {
        if (e && e.startsAt > Date.now() && !comm.events.some((x) => x.id === e.id)) comm.events.push(e);
      }
      comm.deletedSeeds = comm.deletedSeeds.filter((x) => x !== lower(entry.id));
      audit(username, 'liyan.command.open', { kind: 'community', name: entry.community.name });
      saveState();
      return { reply: 'نفّذت يا يونس ✅ فتحت مجتمع «' + entry.community.name + '» من جديد بمجموعاته ودردشاته كما كان.' };
    }
    const parent = comm.communities.find((c) => c.id === entry.group.commId);
    if (!parent) {
      return { reply: 'مجتمع هذه المجموعة نفسه مغلق يا يونس، فلم أفتحها. قل لي «افتحي مجتمع ' +
        (entry.commName || '') + '» أولًا ثم أفتح المجموعة.' };
    }
    if (comm.groups.some((x) => x.id === entry.id)) {
      return { reply: 'هذه المجموعة تعمل أصلًا يا يونس، فلم يتغير شيء.' };
    }
    comm.closed.splice(idx, 1);
    comm.groups.push(entry.group);
    if (Array.isArray(entry.chat) && entry.chat.length && !comm.chats[entry.id]) {
      comm.chats[entry.id] = entry.chat;
    }
    for (const e of entry.events || []) {
      if (e && e.startsAt > Date.now() && !comm.events.some((x) => x.id === e.id)) comm.events.push(e);
    }
    audit(username, 'liyan.command.open', { kind: 'group', name: entry.group.name });
    saveState();
    return { reply: 'نفّذت يا يونس ✅ فتحت مجموعة «' + entry.group.name + '» من جديد في مجتمع «' + parent.name + '» كما كانت.' };
  }
  // إرسال إعلان/رسالة إلى مجموعة أو مجتمع يسميه
  if (/(ارسلي|أرسلي|انشري|ابعتي)/.test(norm) && /(اعلان|إعلان|رساله|رسالة)/.test(norm)) {
    const roomFound = liyanRoomOrAsk(text);
    if (roomFound.error) return { reply: roomFound.error };
    const room = roomFound.room;
    const quoted = String(text || '').match(/«([^»]{2,500})»/) || String(text || '').match(/"([^"]{2,500})"/);
    const afterColon = String(text || '').split(/[:：]/).slice(1).join(':').trim();
    const announcement = cleanText(quoted ? quoted[1] : afterColon, 500);
    if (!announcement) {
      return { reply: 'حاضر يا يونس 📣 قل لي نص الإعلان بعد نقطتين هكذا: «أرسلي إعلانًا إلى ' +
        liyanRoomName(room) + ': نص الإعلان» وسأنشره فورًا.' };
    }
    liyanPostChat(room.roomId, '📣 إعلان من صاحب المنصة: ' + announcement);
    audit(username, 'liyan.command.announce', { room: room.name, kind: room.kind });
    saveState();
    return { reply: 'نفّذت يا يونس ✅ نشرت إعلانك في ' + liyanRoomName(room) + ': «' + announcement + '»' };
  }
  // إعطاء عملات لعضو بالاسم/@
  if (/(عملات|عمله)/.test(norm) && /(اعطي|أعطي|امنحي|امنح|ارسلي|أرسلي|حولي)/.test(norm)) {
    const amountMatch = liyanDigits(text).match(/\d{1,7}/);
    const amount = amountMatch ? Math.floor(Number(amountMatch[0])) : 0;
    if (!amount || amount < 1) {
      return { reply: 'حاضر يا يونس 🪙 كم عملة أعطيه؟ قل لي هكذا: «أعطي فلانًا ٥٠٠ عملة» وسأنفّذ فورًا.' };
    }
    if (amount > 100000) {
      return { reply: 'المبلغ كبير جدًا يا يونس 🪙 حد الإرسال مرة واحدة ١٠٠٠٠٠ عملة، فلم أنفّذ شيئًا. قل لي مبلغًا أصغر.' };
    }
    const personFound = liyanPersonOrAsk(text);
    if (personFound.error) return { reply: personFound.error };
    const person = personFound.person;
    const recipient = ensureUserFields(userRecord(person.key));
    if (!recipient) return { reply: 'هذا الشخص ليس عنده حساب مسجل يا يونس، فلم أنفّذ شيئًا.' };
    if (state.globalBans[person.key]) {
      return { reply: person.username + ' محظور من المنصة يا يونس، فلا تصله عملات، ولم أنفّذ شيئًا.' };
    }
    recipient.coins = Math.max(0, Math.floor(recipient.coins || 0)) + amount;
    commNotify(person.key, '🪙', 'وصلك ' + amount + ' عملة من صاحب المنصة 🪙 أصبح رصيدك ' +
      recipient.coins + ' عملة، وتستطيع الشراء بها هدايا وإطارات وفقاعات وملصقات');
    addTransaction({ type: 'coins_granted', username: OWNER_USERNAME, toUsername: person.username,
      coins: 0, balance: 0, where: 'liyan-command' });
    addTransaction({ type: 'coins_received', username: person.username, fromUsername: OWNER_USERNAME,
      coins: amount, balance: recipient.coins, where: 'liyan-command' });
    audit(username, 'liyan.command.coins', { to: person.username, amount });
    saveState();
    return { reply: 'نفّذت يا يونس ✅ أعطيت ' + person.username + ' ' + amount +
      ' عملة، وأصبح رصيده ' + recipient.coins + ' عملة، وأرسلت له إشعارًا.' };
  }
  // إعطاء إطار/فقاعة/ملصق/ميزة ملصقات لعضو
  const giveVerb = /(اعطي|أعطي|امنحي|امنح|اهدي|أهدي)/.test(norm);
  if (giveVerb && /(اطار|إطار|فقاعه|فقاعة|ملصق)/.test(norm)) {
    const personFound = liyanPersonOrAsk(text);
    if (personFound.error) return { reply: personFound.error };
    const person = personFound.person;
    const target = ensureUserFields(userRecord(person.key));
    if (!target) return { reply: 'هذا الشخص ليس عنده حساب مسجل يا يونس، فلم أنفّذ شيئًا.' };
    if (/(ميزه|ميزة)/.test(norm) && /ملصق/.test(norm)) {
      const already = Boolean(target.stickerMaker);
      target.stickerMaker = true;
      commNotify(person.key, '🎨', 'المالك أعطاك ميزة صناعة الملصقات مجانًا 👑 اصنع ملصقاتك من ملفك');
      audit(username, 'liyan.command.stickerMaker', { to: person.username });
      saveState();
      return { reply: already
        ? person.username + ' عنده ميزة صناعة الملصقات أصلًا يا يونس 🎨 فلم يتغير شيء.'
        : 'نفّذت يا يونس ✅ أعطيت ' + person.username + ' ميزة صناعة الملصقات مجانًا، وأرسلت له إشعارًا.' };
    }
    const kind = /اطار|إطار/.test(norm) ? 'frame' : /فقاعه|فقاعة/.test(norm) ? 'bubble' : 'sticker';
    const catalog = kind === 'frame' ? FRAME_CATALOG : kind === 'bubble' ? BUBBLE_CATALOG : STICKER_CATALOG;
    const label = kind === 'frame' ? 'إطار' : kind === 'bubble' ? 'فقاعة' : 'ملصق';
    const item = catalog.find((x) => norm.includes(liyanNormText(x.name)) ||
      new RegExp('(^|\\s)' + x.id + '(\\s|$)').test(norm));
    if (!item) {
      return { reply: 'حاضر يا يونس، أي ' + label + ' أعطي ' + person.username + '؟ عندنا: ' +
        catalog.map((x) => x.icon + ' ' + x.name).join('، ') +
        '. قل لي الاسم وسأنفّذ فورًا، ولم أعطه شيئًا بعد.' };
    }
    if (kind === 'frame') {
      if (!target.ownedFrames.includes(item.id)) target.ownedFrames.push(item.id);
      target.frame = item.id;
    } else if (kind === 'bubble') {
      if (!target.ownedBubbles.includes(item.id)) target.ownedBubbles.push(item.id);
      target.bubble = item.id;
    } else if (!target.ownedStickers.includes(item.id)) {
      target.ownedStickers.push(item.id);
    }
    commNotify(person.key, kind === 'frame' ? '🖼️' : kind === 'bubble' ? '💬' : '🎨',
      'المالك أعطاك ' + label + ' ' + item.icon + ' ' + item.name + ' مجانًا 👑');
    audit(username, 'liyan.command.' + kind, { itemId: item.id, to: person.username });
    saveState();
    return { reply: 'نفّذت يا يونس ✅ أعطيت ' + person.username + ' ' + label + ' ' +
      item.icon + ' ' + item.name + ' مجانًا' +
      (kind === 'sticker' ? '' : ' وارتداه فورًا') + '، وأرسلت له إشعارًا.' };
  }
  // هدية لعضو بأمره، بإثبات دفع مفعّل فقط مثل دائمًا
  if (giveVerb && /هديه|هدية/.test(norm)) {
    const personFound = liyanPersonOrAsk(text);
    if (personFound.error) return { reply: personFound.error };
    const person = personFound.person;
    const claim = liyanGiftClaim(person.username, { noReport: true });
    return { reply: claim.ok
      ? 'نفّذت يا يونس 🎁 تأكدت أن طلب ' + person.username + ' مفعّل ومدفوع، وأعطيته ' +
        claim.gift.giftIcon + ' ' + claim.gift.giftName + ' وأرسلت له إشعارًا بها.'
      : 'لم أستطع إعطاءه يا يونس، والسبب واضح: ' + claim.reply };
  }
  // أحدث الأعضاء: جواب مباشر بأسماء المسجلين وتواريخهم
  if (has('من دخل جديد', 'مين دخل جديد', 'من سجل جديد', 'مين سجل جديد',
      'احدث الاعضاء', 'أحدث الأعضاء', 'الاعضاء الجدد', 'الأعضاء الجدد',
      'من دخل', 'مين دخل', 'هل دخل احد', 'هل دخل أحد', 'دخل حدا جديد')) {
    return { reply: liyanNewestMembersText(10) };
  }
  // تقرير/أخبار/من متصل
  if (has('شو صار', 'شو الاخبار', 'تقرير', 'وضع البرنامج', 'كم شكوى', 'شكاوي مفتوحه',
      'طلبات الدفع', 'مين اونلاين', 'الاعضاء اونلاين', 'شو عندك', 'اخبار البرنامج',
      'ما الذي حدث', 'ما الاخبار', 'كم شكوى مفتوحه', 'من المتصل', 'الاعضاء المتصلون', 'ما عندك')) {
    return { reply: liyanOwnerStatusText() };
  }
  if (has('شو بتقدري', 'شو تقدرين', 'شو تسوين لي', 'ساعديني باداره', 'اوامر', 'ماذا تستطيعين', 'ماذا تقدرين', 'ساعديني في الاداره', 'الاوامر', 'ماذا تنفذين')) {
    return { reply: 'أنا مساعدتك الشخصية في البرنامج يا يونس 👑 أعمل وحدي دائمًا تحت صلاحياتك مباشرة: ' +
      'أراقب الشكاوى وطلبات الدفع والمجموعات، وأرسل إليك تقارير من تلقاء نفسي، وأنفّذ ما تقوله لي. ' +
      'قل لي مثلًا: «ما الذي حدث؟»، «حلي الشكاوى»، «أعطي فلانًا ٥٠٠ عملة»، «أعطي فلانًا إطارًا ذهبيًا»، ' +
      '«أرسلي إعلانًا إلى مجموعة كذا: النص»، «اطردي فلانًا من مجموعة كذا»، «عيّني فلانًا مشرفًا عامًا»، ' +
      '«اذهبي وانظري في مجموعة كذا». والأوامر الخطيرة كالحظر والإغلاق ونقل الملكية أطلب تأكيدك بـ«نعم» قبل تنفيذها. ماذا تريد مني الآن؟' };
  }
  // سلام صاحب المنصة
  if (has('هلا', 'مرحبا', 'السلام عليكم', 'صباح الخير', 'مساء الخير', 'الو', 'أهلا', 'ألو') && norm.length < 40) {
    return { reply: 'أهلًا يا يونس 👑 أنا ليان، مساعدتك في البرنامج وتحت صلاحياتك مباشرة. ' +
      liyanOwnerStatusText() +
      '\nقل لي ما تريد وسأنفّذه: «ما الذي حدث؟» أو «أعطي فلانًا ٥٠٠ عملة» أو «أرسلي إعلانًا إلى مجموعة كذا: النص».' };
  }
  // أمر لم تفهمه: تقول بصراحة ولا تدّعي تنفيذًا لم يحدث
  if (/^(اعطي|أعطي|امنحي|ارسلي|أرسلي|اغلقي|افتحي|اطردي|احظري|عيني|عيّني|انقلي|ازيلي|أزيلي|فكي|سكري|انشري|حولي|اجعلي)/.test(norm.trim())) {
    return { reply: 'سامحني يا يونس، لم أفهم هذا الأمر تمامًا فلم أنفّذ شيئًا، ولا أريد أن أدّعي تنفيذًا لم يحدث 🌟 ' +
      'جرّب صياغة مثل: «أعطي فلانًا ٥٠٠ عملة»، أو «اطردي فلانًا من مجموعة كذا»، ' +
      'أو «أرسلي إعلانًا إلى مجتمع كذا: النص»، وسأنفّذ فورًا.' };
  }
  return null;
}
function liyanNeedsAuthority(text) {
  const norm = aiNormalize(text);
  return ['فك الحظر', 'فك حظري', 'احظر', 'اطرد', 'احذف القروب', 'سكر القروب',
    'انقل الملكيه', 'خود القروب', 'عين مشرف', 'عين قائد', 'عين منسق',
    'اقبل المايك', 'اعطيني مايك', 'عطيني مايك', 'فعل طلبي', 'تفعيل طلبي',
    'دفعت وما وصلني', 'اشتريت وما وصلني', 'استرجع فلوسي', 'رجعلي فلوسي',
    'حدا يسب', 'عم يسبني', 'يهددني', 'يتحرش', 'يزعجني', 'انحظرت', 'حظروني',
    'طردوني', 'بدي اشتكي على', 'احذف المجموعة', 'أغلق المجموعة', 'خذ المجموعة',
    'اقبل الميكروفون', 'أعطني الميكروفون', 'فعل طلبي', 'دفعت ولم يصلني',
    'اشتريت ولم يصلني', 'أريد استرجاع مالي', 'أحد يسب', 'يسبني', 'تم حظري',
    'أريد أن أشتكي على'].some((w) => norm.includes(aiNormalize(w)));
}
function liyanFindRoomRequest(username, isOwner, text, contextRoomId) {
  const comm = ensureCommunity();
  const meKey = lower(username);
  const norm = aiNormalize(text);
  const intent = ['مشكله', 'ما يشتغل', 'مايشتغل', 'روحي', 'روح', 'شوفي', 'شوف',
    'تعالي', 'ساعديني', 'ساعدني', 'حلي', 'حل المشكله', 'في حدا', 'انحظرت',
    'ما اقدر', 'عطل', 'خطا', 'شكوى', 'اشتكي', 'نادي ليان', 'ليان تعالي',
    'مشكلة', 'لا يعمل', 'اذهبي', 'انظري', 'حل المشكلة', 'يوجد أحد', 'تم حظري',
    'لا أستطيع', 'اذهبي وانظري']
    .some((w) => norm.includes(aiNormalize(w)));
  let room = null;
  if (contextRoomId && (intent || norm.length >= 8)) room = commRoomById(contextRoomId);
  if (!room) {
    if (!intent) return null;
    const candidates = [];
    for (const g of comm.groups) {
      const parent = comm.communities.find((c) => c.id === g.commId);
      if (parent && aiNormalize(g.name).length >= 2 && norm.includes(aiNormalize(g.name))) {
        candidates.push({ c: parent, roomId: g.id, group: g, nameLen: aiNormalize(g.name).length });
      }
    }
    for (const c of comm.communities) {
      if (aiNormalize(c.name).length >= 2 && norm.includes(aiNormalize(c.name))) {
        candidates.push({ c, roomId: c.id, group: null, nameLen: aiNormalize(c.name).length });
      }
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => (b.nameLen - a.nameLen) ||
      ((b.group ? 1 : 0) - (a.group ? 1 : 0)));
    const top = candidates.filter((x) => x.nameLen === candidates[0].nameLen &&
      Boolean(x.group) === Boolean(candidates[0].group));
    const distinct = [...new Map(top.map((x) => [x.roomId, x])).values()];
    if (distinct.length > 1) return { ambiguous: distinct };
    room = candidates[0];
  }
  if (!room) return null;
  if (commBanned(room.c, meKey) || commGroupBanned(room.group, meKey)) return { blocked: room };
  if (!isOwner && !room.c.members.includes(meKey)) return { notJoined: room };
  return { room };
}
function liyanBeginVisit(visit) {
  const comm = ensureCommunity();
  const room = commRoomById(visit.roomId);
  if (!room) {
    visit.status = 'failed'; visit.returnedAt = Date.now();
    visit.outcomeText = 'عدت إلى غرفتي 🟢 ذهبت أبحث عن ' + visit.roomName +
      ' ولم أجده، فربما أُغلق أو تغيّر اسمه. حدّثني باسمه تمامًا وسأعود لأنظر فيه.';
    comm.liyanStatus = { state: 'help', visitId: '', roomId: '', roomName: '', commName: '', by: '', since: 0 };
    commNotify(visit.byKey, '🛟', visit.outcomeText);
    if (visit.byKey !== lower(OWNER_USERNAME)) {
      liyanReportToOwner('يونس، ' + visit.by + ' ناداني إلى مجموعة «' + visit.roomName +
        '» وذهبت أبحث عنها ولم أجدها 🧭 عدت إلى غرفتي وأخبرته أن يقول لي الاسم تمامًا.');
    }
    saveState();
    return;
  }
  visit.status = 'visiting'; visit.startedAt = Date.now();
  comm.liyanStatus = { state: 'visiting', visitId: visit.id, roomId: visit.roomId,
    roomName: visit.roomName, commName: visit.commName, by: visit.by, since: visit.startedAt };
  liyanPostChat(visit.roomId, 'أهلًا يا جماعة، أنا ليان 👋 جئت لأنظر في مشكلة حدثني عنها ' +
    visit.by + ' هنا. لحظة من فضلكم، أنظر الآن فيما يحدث وسأعود إليكم بالحل.');
  if (visit.byKey !== lower(OWNER_USERNAME)) {
    liyanReportToOwner('يونس، أنا ذاهبة الآن إلى ' + liyanRoomLabel(room) + ' لأنظر في مشكلة حدثني عنها ' +
      visit.by + ' 🧭 قال: «' + String(visit.problem || '').slice(0, 200) +
      '» وحين أعود إلى غرفتي سأخبرك بما حدث.');
  }
  audit('liyan', 'liyan.visit.start', { visitId: visit.id, roomId: visit.roomId, by: visit.by });
  saveState();
  const timer = setTimeout(() => {
    liyanVisitTimers.delete(visit.id);
    try { liyanFinishVisit(visit.id); } catch (err) { /* لا نوقع السيرفر عشان زيارة */ }
  }, 1800);
  if (timer.unref) timer.unref();
  liyanVisitTimers.set(visit.id, timer);
}
function liyanFinishVisit(visitId) {
  const comm = ensureCommunity();
  const visit = (comm.liyanVisits || []).find((x) => x.id === visitId);
  if (!visit || visit.status !== 'visiting') return;
  const room = commRoomById(visit.roomId);
  const label = room ? liyanRoomLabel(room) : 'مجموعة «' + visit.roomName + '»';
  let groupText = '';
  if (!room) {
    visit.status = 'failed';
    visit.outcome = 'الغرفة لم تعد موجودة وقت الوصول.';
    visit.outcomeText = 'عدت إلى غرفتي 🟢 ذهبت إلى ' + label +
      ' ولم أجده، فربما أُغلق أو تغيّر اسمه. حدّثني باسمه تمامًا وسأعود لأنظر فيه.';
  } else if (liyanNeedsAuthority(visit.problem)) {
    const complaint = liyanComplaintCreate(visit.by,
      'مشكلة في ' + label + ' في مجتمع «' + room.c.name + '»: ' + visit.problem, { noReport: true });
    visit.complaintId = complaint.id;
    visit.status = 'escalated';
    const staff = new Set([lower(OWNER_USERNAME), room.c.ownerKey,
      ...(room.group ? [room.group.ownerKey, ...(room.group.hosts || [])] : []),
      ...(room.c.leaders || []), ...(room.c.mods || [])]);
    for (const key of staff) {
      if (key && key !== visit.byKey) {
        commNotify(key, '🛟', 'رفعت ليان مشكلة في ' + label + ' من ' + visit.by + ': ' + visit.problem.slice(0, 120));
      }
    }
    groupText = 'عدت إليكم يا جماعة 🌟 رأيت المشكلة، وهي تحتاج إلى صلاحية قائد أو صاحب المنصة، ' +
      'فرفعتها إليهم بنفسي ولن أتركها معلّقة. يا ' + visit.by +
      '، وحين تُحل سيصلك إشعار، وإن حدث معك شيء جديد فحدّثني هنا أو في غرفتي.';
    visit.outcome = 'رفعتها شكوى إلى صاحب المنصة ونبّهت مسؤولي الغرفة.';
    visit.outcomeText = 'عدت إلى غرفتي 🟢 ذهبت إلى ' + label +
      ' ورأيت المشكلة بنفسي. وهي تحتاج إلى صلاحية قائد أو صاحب المنصة، فرفعتها شكوى إلى المالك ونبّهت مسؤولي الغرفة. وحين تُحل سيصلك إشعار، وأنا أتابعها معك.';
  } else {
    const answer = commAiReply(visit.problem, { username: visit.by }, []);
    const recent = (comm.chats[visit.roomId] || []).slice(-20);
    const voiceN = commVoicePeers(visit.roomId).length;
    const watchOn = Boolean(comm.watch[visit.roomId]);
    const seen = voiceN ? 'رأيت أن هناك ' + voiceN + ' في الصوت الآن. '
      : (watchOn ? 'رأيت أن المشاهدة تعمل عندكم الآن. '
        : (recent.length ? 'قرأت آخر كلامكم هنا ورأيت أين توقف الأمر. ' : ''));
    groupText = 'عدت إليكم يا جماعة 🌟 ' + seen + answer.reply +
      '\nيا ' + visit.by + '، جرّب وقل لي هنا إن نجح الأمر معك، وإن بقيت المشكلة قائمة فسأرفعها إلى صاحب المنصة.';
    visit.status = 'done';
    visit.outcome = 'كتبت الحل والمتابعة في الغرفة.';
    visit.outcomeText = 'عدت إلى غرفتي 🟢 ذهبت إلى ' + label +
      ' وكتبت الحل هناك وطلبت منك أن تجرّب وتخبرني. إن نجح الأمر فقل لي، وإن بقيت المشكلة قائمة معك فحدّثني بما حدث وسأرفعها إلى صاحب المنصة.';
  }
  if (room && groupText) {
    const msg = liyanPostChat(visit.roomId, groupText);
    visit.messageId = msg.id;
  }
  visit.returnedAt = Date.now();
  comm.liyanStatus = { state: 'help', visitId: '', roomId: '', roomName: '', commName: '', by: '', since: 0 };
  commNotify(visit.byKey, '🛟', visit.outcomeText);
  if (visit.source === 'dm' || visit.source === 'group') liyanDmTo(visit.byKey, visit.outcomeText);
  if (visit.byKey !== lower(OWNER_USERNAME)) {
    liyanReportToOwner('يونس، عدت إلى غرفتي من ' + label + ' 🟢 ' +
      (visit.status === 'escalated'
        ? 'رأيت مشكلة ' + visit.by + ' بنفسي، وهي تحتاج إلى صلاحيتك فرفعتها شكوى إليك ونبّهت مسؤولي الغرفة، وأخبرته أنني أتابعها معه.'
        : visit.status === 'failed'
          ? 'لم أستطع إكمال زيارة ' + visit.by + ' لأن الغرفة لم تعد موجودة، وأخبرته أن يقول لي الاسم تمامًا.'
          : 'كتبت الحل هناك لـ' + visit.by + ' وطلبت منه أن يجرّب ويخبرني، وإن بقيت المشكلة قائمة معه فسأرفعها إليك.'));
  }
  audit('liyan', 'liyan.visit.return', { visitId: visit.id, roomId: visit.roomId, status: visit.status });
  saveState();
  const next = (comm.liyanVisits || []).find((x) => x.status === 'queued');
  if (next) {
    const t = setTimeout(() => { try { liyanBeginVisit(next); } catch (err) {} }, 400);
    if (t.unref) t.unref();
  }
}
function liyanStopVisits() {
  const comm = ensureCommunity();
  for (const v of (comm.liyanVisits || [])) {
    if (v.status === 'visiting' || v.status === 'queued') {
      const timer = liyanVisitTimers.get(v.id);
      if (timer) { clearTimeout(timer); liyanVisitTimers.delete(v.id); }
      v.status = 'failed'; v.returnedAt = Date.now();
      v.outcome = 'أوقف صاحب المنصة صلاحيات ليان.';
      v.outcomeText = LIYAN_PAUSED_TEXT;
      commNotify(v.byKey, '⏸️', LIYAN_PAUSED_TEXT);
    }
  }
  comm.liyanStatus = { state: 'help', visitId: '', roomId: '', roomName: '', commName: '', by: '', since: 0 };
}
function liyanMaybeVisit(username, isOwner, text, source, contextRoomId) {
  const comm = ensureCommunity();
  if (!liyanCan('visits')) {
    return { handled: true, visit: null,
      reply: liyanPermsOf().enabled
        ? 'أوقف صاحب المنصة ذهابي إلى المجموعات الآن ⏸️ حدّثني عن مشكلتك هنا وسأحاول مساعدتك من غرفتي.'
        : LIYAN_PAUSED_TEXT };
  }
  const found = liyanFindRoomRequest(username, isOwner, text, contextRoomId);
  if (!found) return null;
  if (found.ambiguous) {
    const names = found.ambiguous.map((r) => liyanRoomLabel(r) + ' في مجتمع «' + r.c.name + '»').join('، أم ');
    return { handled: true, visit: null,
      reply: 'يوجد أكثر من مكان بالاسم نفسه، ولا أريد أن أذهب إلى المكان الخطأ 🌟 هل تقصد ' + names + '؟ قل لي أيّ واحد وسأذهب إليه فورًا.' };
  }
  const room = found.room || found.notJoined || found.blocked;
  const label = liyanRoomLabel(room);
  if (found.notJoined) {
    return { handled: true, visit: null,
      reply: 'أودّ أن أذهب لأنظر فيها بنفسي، لكنك لست منضمًا إلى ' + label + ' بعد 🌟 انضم إليه أولًا، ثم حدّثني عن المشكلة وسأذهب إليه فورًا.' };
  }
  if (found.blocked) {
    const complaint = liyanComplaintCreate(username,
      'مشكلة في ' + label + ' في مجتمع «' + room.c.name + '» والطالب محظور هناك: ' + text);
    return { handled: true, visit: null, complaintId: complaint.id,
      reply: 'فهمت عليك، وأنت محظور من ' + label + ' فلا أستطيع معالجتها من داخل المجموعة 🚫 لكنني لم أتركك: فقد رفعت الموضوع إلى صاحب المنصة بنفسي، وحين يُحل سيصلك إشعار.' };
  }
  if (commRateLimited(lower(username), 'liyan-visit', 6, 60 * 60 * 1000)) {
    return { handled: true, visit: null,
      reply: 'أنا ذهبت وعدت كثيرًا في هذه الساعة يا ' + username + ' 🌟 انتظرني قليلًا، وإن كانت المشكلة مستعجلة فارفعها شكوى إلى المالك وسأوصلها.' };
  }
  const active = (comm.liyanVisits || []).find((x) =>
    (x.status === 'visiting' || x.status === 'queued') &&
    x.byKey === lower(username) && x.roomId === room.roomId && x.problem === cleanText(text, 500));
  if (active) {
    return { handled: true, visit: liyanVisitPublic(active),
      reply: 'أنا أصلًا أتابع موضوعك في ' + label + ' يا ' + username + ' 🌟 وحين أعود سأخبرك بما حدث، فلا تقلق.' };
  }
  const visit = { id: newId(), by: username, byKey: lower(username), source: source || 'help',
    problem: cleanText(text, 500), commId: room.c.id,
    groupId: room.group ? room.group.id : '', roomId: room.roomId,
    roomName: room.group ? room.group.name : room.c.name, commName: room.c.name,
    status: 'queued', startedAt: 0, returnedAt: 0, outcome: '', outcomeText: '',
    messageId: '', complaintId: '' };
  comm.liyanVisits.push(visit);
  if (comm.liyanVisits.length > 200) comm.liyanVisits = comm.liyanVisits.slice(-200);
  const busy = comm.liyanStatus && comm.liyanStatus.state === 'visiting';
  if (!busy) liyanBeginVisit(visit); else saveState();
  return { handled: true, visit: liyanVisitPublic(visit),
    reply: busy
      ? 'أنا الآن أنظر في مشكلة في مجموعة «' + comm.liyanStatus.roomName + '» 🌟 وحين أعود إلى غرفتي سأذهب إلى ' + label + ' فورًا وسأخبرك بما حدث.'
      : 'حسنًا يا ' + username + '، ذاهبة الآن لأنظر في المشكلة في ' + label + ' بنفسي 🌟 وحين أعود إلى غرفتي سأخبرك بما حدث وبما حُلّ، لحظة من فضلك.' };
}
/* 🔗 دعوة الأصدقاء + 🎖️ شارات + 🌙 سهرات + 🏆 مسابقة الأسبوع + 🌍 ترجمة */
function commReferralCount(key) {
  if (!key) return 0;
  return Object.values(ensureCommunity().referrals || {}).filter((r) => r && r.by === key).length;
}
function commBadges(key, name) {
  const comm = ensureCommunity();
  const isOwner = key === lower(OWNER_USERNAME);
  const account = isOwner ? null : userRecord(key);
  const posts = comm.posts.filter((pp) => (pp.authorKey || lower(pp.author)) === key).length;
  const giftsSent = account ? Math.max(0, Math.floor((account.stats && account.stats.giftsSent) || 0)) : 0;
  const xpRec = comm.xp[key] || {};
  const bestStreak = Math.max(xpRec.streak || 0, xpRec.maxStreak || 0);
  const xp = commXpPublic(key, name);
  const level = isOwner ? 50 : Math.max(xp.level, account ? levelOf(account) : 1);
  const isLeader = comm.communities.some((c) => (c.ownerKey || lower(c.owner)) === key && !c.seed);
  const invited = commReferralCount(key);
  const defs = [
    ['firstPost', '📰', 'أول منشور', 'انشر أول منشور في أي مجتمع', posts >= 1],
    ['firstGift', '🎁', 'أول هدية', 'أرسل أول هدية إلى شخص في مجموعة', giftsSent >= 1],
    ['streak7', '🔥', '٧ أيام متتالية', 'سجّل حضورك ٧ أيام متتالية', bestStreak >= 7],
    ['level10', '⭐', 'مستوى ١٠', 'اصل إلى المستوى ١٠ بالنقاط والتفاعل', level >= 10],
    ['leader', '👑', 'قائد مجتمع', 'افتح مجتمعك وكن قائده', isLeader],
    ['points500', '💎', '٥٠٠ نقطة', 'اجمع ٥٠٠ نقطة', xp.points >= 500],
    ['invite3', '🔗', 'دعا ٣ أصدقاء', 'ادعُ ٣ أصدقاء برابط دعوتك ليتسجلوا', invited >= 3],
  ];
  return defs.map(([id, icon, label, desc, earned]) => ({ id, icon, label, desc, earned: Boolean(earned) }));
}
function commEventsPublic(meLower) {
  const comm = ensureCommunity();
  const now = Date.now();
  return (comm.events || [])
    .filter((e) => e.startsAt > now)
    .sort((a, b) => a.startsAt - b.startsAt).slice(0, 20)
    .map((e) => {
      const c = comm.communities.find((x) => x.id === e.commId);
      const g = e.groupId ? comm.groups.find((x) => x.id === e.groupId) : null;
      if (!c) return null;
      return { id: e.id, commId: e.commId, groupId: e.groupId || '',
        commName: c.name, commIcon: c.icon,
        groupName: g ? g.name : '', groupIcon: g ? g.icon : '',
        title: e.title, startsAt: e.startsAt,
        createdByName: e.createdByName || '',
        remindMe: Boolean(meLower && (e.reminders || []).includes(meLower)),
        remindersCount: (e.reminders || []).length,
        canDelete: Boolean(meLower && (meLower === lower(OWNER_USERNAME) ||
          commIsGlobalMod(meLower) || e.createdBy === meLower)) };
    }).filter(Boolean);
}
function commCheckEventReminders() {
  const comm = ensureCommunity();
  const now = Date.now();
  let changed = false;
  comm.events = (comm.events || []).filter((e) => e.startsAt > now - 3600e3);
  for (const e of comm.events) {
    if (e.startsAt - now > 3600e3 || e.startsAt <= now) continue;
    e.reminded = e.reminded || [];
    for (const key of e.reminders || []) {
      if (e.reminded.includes(key)) continue;
      e.reminded.push(key); changed = true;
      const mins = Math.max(1, Math.round((e.startsAt - now) / 60000));
      commNotify(key, '🌙', 'سهرة «' + e.title + '» تبدأ بعد ' + mins + ' دقيقة، جهّز نفسك 🎙️');
    }
  }
  if (changed) saveState();
}
/* تذكير السهرات يشتغل لحاله كل دقيقة، مو بس لمن حدا يفتح البرنامج */
setInterval(() => { try { commCheckEventReminders(); } catch (e) {} }, 60 * 1000).unref();
function commWeeklyContest() {
  const comm = ensureCommunity();
  const since = Date.now() - 7 * 864e5;
  const rows = comm.communities.map((c) => {
    const groupIds = comm.groups.filter((g) => g.commId === c.id).map((g) => g.id);
    const messages = [c.id, ...groupIds].reduce((n, id) =>
      n + (comm.chats[id] || []).filter((m) => m.at >= since).length, 0);
    const recentPosts = comm.posts.filter((pp) => pp.commId === c.id && pp.at >= since);
    const comments = recentPosts.reduce((n, pp) => n +
      (pp.comments || []).filter((cm) => cm.at >= since).length, 0);
    const likes = recentPosts.reduce((n, pp) => n + (pp.likes || []).length, 0);
    const voice = [c.id, ...groupIds].reduce((n, id) => n + commVoicePeers(id).length, 0);
    const score = messages + recentPosts.length * 5 + comments * 3 + likes * 2 + voice * 20;
    return { id: c.id, name: c.name, icon: c.icon, color: c.color, cover: c.cover || '',
      memberCount: c.members.length, messages, posts: recentPosts.length, comments, likes, voice, score };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
  rows.forEach((r, i) => { r.rank = i + 1; r.isWinner = i === 0; });
  return rows;
}
const commTranslateCache = new Map();
function commDetectLang(text) {
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/[ışğİ]/.test(text)) return 'tr';
  if (/[äöüßÄÖÜ]/.test(text)) return 'de';
  return 'en';
}
async function commTranslateFetch(url, parse) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctrl.signal,
      headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (compatible; Mujtamaai/1.0)' } });
    if (!res.ok) throw new Error('translate http ' + res.status);
    const out = parse(await res.json());
    if (!out || /^MYMEMORY WARNING/i.test(String(out))) throw new Error('translate empty');
    return String(out).slice(0, 1000);
  } finally { clearTimeout(timer); }
}
async function commTranslate(text, target) {
  const source = commDetectLang(text);
  if (source === target) return { text, source, same: true };
  const cacheKey = source + '|' + target + '|' + text;
  if (commTranslateCache.has(cacheKey)) return { text: commTranslateCache.get(cacheKey), source, cached: true };
  const q = encodeURIComponent(text);
  // سلسلة خدمات مجانية بلا مفتاح: إذا وحدة خلص حدها اليومي نجرب اللي بعدها
  const providers = [
    () => commTranslateFetch(
      'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=' + target + '&q=' + q,
      (d) => Array.isArray(d) && d[0] ? String(d[0]).replace(/,[a-z]{2,3}$/, '') : ''),
    () => commTranslateFetch(
      'https://translate.google.com/translate_a/single?client=at&dt=t&sl=auto&tl=' + target + '&q=' + q,
      (d) => Array.isArray(d) && Array.isArray(d[0]) ? d[0].map((seg) => seg && seg[0] || '').join('') : ''),
    () => commTranslateFetch(
      (process.env.TRANSLATE_API_URL || 'https://api.mymemory.translated.net/get') +
        '?q=' + q + '&langpair=' + encodeURIComponent(source + '|' + target),
      (d) => d && String(d.responseStatus) === '200' && d.responseData ? d.responseData.translatedText : ''),
  ];
  let lastErr = null;
  for (const provider of providers) {
    try {
      const clean = await provider();
      if (commTranslateCache.size > 500) commTranslateCache.clear();
      commTranslateCache.set(cacheKey, clean);
      return { text: clean, source };
    } catch (err) { lastErr = err; }
  }
  throw lastErr || new Error('translate failed');
}
const COMM_CHALLENGES = [
  { kind: 'post', goal: 1, icon: '📰', label: 'انشر منشورًا واحدًا في أي مجتمع' },
  { kind: 'comment', goal: 2, icon: '💬', label: 'علّق على منشورين' },
  { kind: 'chat', goal: 3, icon: '🗣️', label: 'اكتب ٣ رسائل في دردشة أي مجموعة' },
  { kind: 'story', goal: 1, icon: '⏳', label: 'ضع قصة اليوم' },
  { kind: 'pollVote', goal: 1, icon: '📊', label: 'صوّت في استطلاع واحد' },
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
      commNotify(key, '🏆', 'أنهيت تحدي اليوم وحصلت على +15 نقطة 🎉');
    }
  }
  comm.challenges[key] = rec;
}
function commStoriesPublic(meLower) {
  const comm = ensureCommunity();
  comm.stories = comm.stories.filter((x) => Date.now() - x.at < 864e5);
  return [...comm.stories].sort((a, b) => b.at - a.at).slice(0, 60).map((x) => ({
    id: x.id, author: x.author, authorHandle: handleOf(x.authorKey), authorAvatar: avatarOf(x.authorKey), authorFrame: frameOf(x.authorKey),
    text: x.text, icon: x.icon, image: x.image || '', at: x.at,
    likes: x.likes.length, likedByMe: meLower ? x.likes.includes(meLower) : false,
    mine: meLower === x.authorKey,
  }));
}
const MEMBER_REF_SECRET = OWNER_PW_FINGERPRINT || crypto.randomBytes(32).toString('hex');
function commMemberRef(key) {
  if (!key) return '';
  return crypto.createHmac('sha256', MEMBER_REF_SECRET).update(lower(key)).digest('hex').slice(0, 32);
}
function commResolveMember(c, body) {
  const ref = String((body && body.memberRef) || '');
  if (ref) {
    const byRef = c.members.find((m) => commMemberRef(m) === ref);
    if (byRef) return byRef;
  }
  const target = lower(cleanText(body && body.username, 24));
  if (c.members.includes(target)) return target;
  // زائر باسمه: نلقاه من أعضاء المجتمع إذا الاسم وحيد بينهم
  const comm = ensureCommunity();
  const byName = c.members.filter((m) => String(m).startsWith('guest:') &&
    lower(comm.guests[m] || '') === target);
  return byName.length === 1 ? byName[0] : '';
}
function commBanned(c, key) { return key !== lower(OWNER_USERNAME) && !commIsGlobalMod(key) && (c.bans || []).includes(key); }
/* 💬 مراسلة خاصة: بس بين أصدقاء (متابعة متبادلة)، والحظر يمنع */
const LIYAN_KEY = 'liyan-assistant'; // ليان: خاصها مفتوح على طول بلا صداقة
function commNameOf(key) {
  const comm = ensureCommunity();
  if (key === LIYAN_KEY) return 'ليان';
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
      isLiyan: otherKey === LIYAN_KEY, online: commIsOnlineKey(otherKey),
      dmRef: otherKey === LIYAN_KEY ? '' : commMemberRef(otherKey) },
    last: last ? { author: last.author, text: last.text, at: last.at, mine: last.fromKey === meLower } : null,
    unread: t.messages.filter((m) => m.fromKey !== meLower && m.at > since).length,
    isFriend: otherKey === LIYAN_KEY || commAreFriends(meLower, otherKey),
    blockedByMe: (comm.dmBlocks[meLower] || []).includes(otherKey) };
}
function commResolvePerson(ref, username) {
  const comm = ensureCommunity();
  const wantedRef = String(ref || '');
  if (wantedRef) {
    const candidates = [lower(OWNER_USERNAME), ...Object.keys(state.users), ...Object.keys(comm.guests)];
    const byRef = candidates.find((k) => commMemberRef(k) === wantedRef);
    if (byRef) return byRef;
  }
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
/* 🟢 الأعضاء الأونلاين بجنب ليان: حضور حقيقي من آخر نشاط بالسيرفر
 * (طلبات مجتمعي أو صوت) بآخر ٣ دقائق، بلا أسماء وهمية وبلا معلومات خاصة. */
const commPresence = new Map(); // key -> lastSeen
const COMM_ONLINE_WINDOW = 3 * 60 * 1000;
function commTouchPresence(key) {
  if (!key || key === LIYAN_KEY || String(key).startsWith('guest:') || presenceHidden(key)) return;
  commPresence.set(key, Date.now());
  if (commPresence.size > 5000) {
    const cutoff = Date.now() - COMM_ONLINE_WINDOW;
    for (const [k, at] of commPresence) if (at < cutoff) commPresence.delete(k);
  }
}
function commOnlineMembers() {
  const now = Date.now();
  const seen = new Map();
  for (const [key, at] of commPresence) {
    if (now - at <= COMM_ONLINE_WINDOW) seen.set(key, at);
    else commPresence.delete(key);
  }
  for (const room of commVoiceRooms.values()) {
    for (const peer of room.values()) {
      if (peer.key && peer.key !== LIYAN_KEY && !String(peer.key).startsWith('guest:')) {
        seen.set(peer.key, now);
      }
    }
  }
  return [...seen.entries()]
    .filter(([key]) => !presenceHidden(key) && (key === lower(OWNER_USERNAME) || userRecord(key)))
    .sort((a, b) => (b[0] === lower(OWNER_USERNAME)) - (a[0] === lower(OWNER_USERNAME)) || b[1] - a[1])
    .slice(0, 50)
    .map(([key]) => ({ username: commNameOf(key), handle: handleOf(key),
      avatar: avatarOf(key), frame: frameOf(key),
      isOwner: key === lower(OWNER_USERNAME), online: true }));
}

/* 🟢 أونلاين بالقروب: حضور كل غرفة من فتح الدردشة/الصوت بآخر دقيقة */
const commRoomPresence = new Map(); // roomId -> Map(key -> lastSeen)
const COMM_ROOM_WINDOW = 60 * 1000;
function commTouchRoom(roomId, key) {
  if (!roomId || !key || key === LIYAN_KEY || String(key).startsWith('guest:') || presenceHidden(key)) return;
  if (!commRoomPresence.has(roomId)) commRoomPresence.set(roomId, new Map());
  commRoomPresence.get(roomId).set(key, Date.now());
}
function commRoomOnline(room) {
  const now = Date.now();
  const seen = new Map();
  const map = commRoomPresence.get(room.roomId);
  if (map) for (const [key, at] of map) {
    if (now - at <= COMM_ROOM_WINDOW) seen.set(key, at); else map.delete(key);
  }
  const voiceRoom = commVoiceRooms.get(room.roomId);
  if (voiceRoom) for (const peer of voiceRoom.values()) {
    if (peer.key && peer.key !== LIYAN_KEY && !String(peer.key).startsWith('guest:')) seen.set(peer.key, now);
  }
  const list = [...seen.entries()]
    .filter(([key]) => !presenceHidden(key) && (key === lower(OWNER_USERNAME) || userRecord(key)))
    .sort((a, b) => (b[0] === lower(OWNER_USERNAME)) - (a[0] === lower(OWNER_USERNAME)) || b[1] - a[1])
    .slice(0, 50)
    .map(([key]) => ({ username: commNameOf(key), handle: handleOf(key),
      avatar: avatarOf(key), frame: frameOf(key),
      isOwner: key === lower(OWNER_USERNAME), online: true }));
  const st = liyanStatusPublic();
  if (st.state === 'visiting' && st.roomId === room.roomId) {
    list.unshift({ username: 'ليان', handle: '', avatar: '', frame: 'none',
      isOwner: false, isLiyan: true, online: true });
  }
  return list;
}
function commIsOnlineKey(key) {
  if (key === LIYAN_KEY) return true;
  if (presenceHidden(key)) return false;
  const at = commPresence.get(key);
  return Boolean(at && Date.now() - at <= COMM_ONLINE_WINDOW);
}

/* 🎬 مشاهدة معًا: يوتيوب فوق الدردشة، المضيف يتحكم والكل يتزامن بالاستطلاع */
const commWatchViewers = new Map(); // commId -> Map(key -> lastSeen)
function commWatchPosition(w) {
  if (!w) return 0;
  const pos = Number(w.position) || 0;
  const now = Math.max(0, pos + (w.playing ? (Date.now() - (w.updatedAt || Date.now())) / 1000 : 0));
  // الموضع ما يتجاوز مدة الفيديو إذا معروفة
  const dur = Number(w.durationSec) || 0;
  return dur > 0 ? Math.min(now, dur) : now;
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
  return Boolean(group) && key !== lower(OWNER_USERNAME) && !commIsGlobalMod(key) &&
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
    title: w.title || '', channel: w.channel || '',
    thumb: 'https://i.ytimg.com/vi/' + w.videoId + '/hqdefault.jpg',
    durationSec: Number(w.durationSec) || 0,
    canControl, isHost: canControl,
    playing: Boolean(w.playing), position: Math.round(commWatchPosition(w) * 10) / 10,
    updatedAt: w.updatedAt, viewers: viewersMap.size };
}
function commWatchDurationSec(input) {
  if (Number.isFinite(Number(input)) && Number(input) > 0) {
    return Math.min(86400, Math.floor(Number(input)));
  }
  const parts = String(input || '').trim().split(':').map((x) => Number(x));
  if (!parts.length || parts.length > 3 || parts.some((x) => !Number.isFinite(x) || x < 0)) return 0;
  return Math.min(86400, parts.reduce((sum, x) => sum * 60 + Math.floor(x), 0));
}
function commYoutubeId(input) {
  const str = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(str)) return str;
  const m = str.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}
/* 🔍 بحث يوتيوب بالاسم: الواحد يكتب اسم أغنية/أي شي وتطلعله نتائج يختار منها،
 * بلا ما يجيب رابط وبلا مفتاح API مدفوع. نستخدم واجهة بحث عميل الويب تبع
 * يوتيوب نفسه. ما في أي مفتاح مضمّن بالكود: إذا مالك المنصة حط
 * YOUTUBE_API_KEY بمتغيرات بيئة السيرفر يُستخدم، وإلا البحث يشتغل بدونه.
 * حدود صريحة: واجهة غير رسمية، يوتيوب يقدر يغيّرها أو يحجبها عن السيرفر
 * بأي وقت؛ وقتها البحث يفشل برسالة واضحة ولصق الرابط يضل يشتغل. */
const commYtSearchCache = new Map(); // q -> {at, results}
async function commYoutubeSearch(q) {
  const cached = commYtSearchCache.get(q);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.results;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  let data;
  try {
    const res = await fetch(
      'https://www.youtube.com/youtubei/v1/search' +
      (process.env.YOUTUBE_API_KEY ? '?key=' + encodeURIComponent(process.env.YOUTUBE_API_KEY) : ''),
      { method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context: { client: {
          clientName: 'WEB', clientVersion: '2.20241201.00.00', hl: 'ar', gl: 'DE' } },
          query: q }) });
    if (!res.ok) return null;
    data = await res.json();
  } catch (e) { return null; } finally { clearTimeout(timer); }
  const sections = (((data || {}).contents || {}).twoColumnSearchResultsRenderer || {})
    .primaryContents?.sectionListRenderer?.contents || [];
  const results = [];
  const seen = new Set();
  for (const sec of sections) {
    const items = (sec && sec.itemSectionRenderer && sec.itemSectionRenderer.contents) || [];
    for (const it of items) {
      const v = it && it.videoRenderer;
      if (!v || !/^[A-Za-z0-9_-]{11}$/.test(v.videoId || '') || seen.has(v.videoId)) continue;
      seen.add(v.videoId);
      const runs = (x) => ((x && x.runs) || []).map((r) => r.text || '').join('');
      results.push({
        videoId: v.videoId,
        title: cleanText(runs(v.title), 140) || 'فيديو يوتيوب',
        channel: cleanText(runs(v.ownerText), 60),
        duration: cleanText((v.lengthText && v.lengthText.simpleText) || '', 16),
        thumb: 'https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg',
      });
      if (results.length >= 10) break;
    }
    if (results.length >= 10) break;
  }
  if (commYtSearchCache.size >= 50) commYtSearchCache.clear();
  commYtSearchCache.set(q, { at: Date.now(), results });
  return results;
}
function commGroupPublic(g, meLower) {
  const comm = ensureCommunity();
  const parent = comm.communities.find((x) => x.id === g.commId);
  const chatList = comm.chats[g.id] || [];
  const last = chatList[chatList.length - 1] || null;
  const hostNames = (Array.isArray(g.hosts) ? g.hosts : [])
    .map((m) => commNameOf(m));
  // 🔥 تفاعل القروب لعرضه باكتشف: صوت هسه + مشاهدة شغالة + دردشة آخر ٢٤ ساعة
  const nowMs = Date.now();
  const recentChat = chatList.filter((m) => nowMs - m.at < 864e5).length;
  const voicePeers = commVoicePeers(g.id);
  return {
    id: g.id, commId: g.commId, name: g.name, icon: g.icon, owner: g.owner,
    host: g.owner, hostLabel: '🎤 مضيف',
    hosts: hostNames.map((username) => ({ username, label: '🎤 مضيف' })),
    cover: g.cover || '',
    canCover: Boolean(meLower) && (meLower === lower(OWNER_USERNAME) || commIsGlobalMod(meLower) || commIsGroupHost(g, meLower)),
    createdAt: g.createdAt,
    isMine: Boolean(meLower) && g.ownerKey === meLower,
    isHost: Boolean(meLower) && commIsGroupHost(g, meLower),
    canAppointHost: Boolean(meLower) &&
      (meLower === lower(OWNER_USERNAME) || commIsGlobalMod(meLower) || g.ownerKey === meLower),
    canTransfer: Boolean(meLower) && Boolean(parent) && commCanTransferGroup(parent, meLower) &&
      !(meLower !== lower(OWNER_USERNAME) && (commBanned(parent, meLower) || commGroupBanned(g, meLower))),
    canDelete: Boolean(meLower) && (meLower === lower(OWNER_USERNAME) ||
      g.ownerKey === meLower || (parent && commRankInfo(parent, null, meLower).score >= 250)),
    voiceCount: voicePeers.length,
    voiceSpeakers: voicePeers.filter((p) => p.canMic && !p.muted).map((p) => p.username),
    watchActive: Boolean(comm.watch[g.id]),
    activityScore: voicePeers.length * 20 + (comm.watch[g.id] ? 10 : 0) + recentChat,
    lastActivity: Math.max(g.createdAt || 0, last ? last.at : 0),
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
    globalMods: (comm.globalMods || []).filter((m) => userRecord(m)).map((m) => commNameOf(m)),
    owner: c.owner, createdAt: c.createdAt, seed: Boolean(c.seed),
    memberCount: c.members.length,
    members: c.members.slice(-200).map((m) => commMemberPublic(c, m).username),
    leaders: (c.leaders || []).map((m, i) => ({ username: commMemberPublic(c, m).username, number: i + 2, label: '⭐ قائد ' + (i + 2) })),
    coordinators: (c.mods || []).map((m, i) => ({ username: commMemberPublic(c, m).username, number: i + 1, label: '🛡️ منسق ' + (i + 1) })),
    mods: (c.mods || []).map((m) => commMemberPublic(c, m).username),
    wiki: c.wiki || '', welcome: c.welcome || '',
    banned: meLower ? commBanned(c, meLower) : false,
    lastActivity: Math.max(c.createdAt || 0, last ? last.at : 0,
      ...comm.posts.filter((p) => p.commId === c.id).map((p) => p.at)),
    // 🔥 تفاعل المجتمع لترتيب اكتشف: صوت هسه + دردشة المجتمع وقروباته
    // ومنشورات وإعجاب وتعليقات واستطلاعات آخر ٢٤ ساعة + وزن صغير للأعضاء
    activityScore: (() => {
      const day = 864e5; const now = Date.now();
      const groupIds = comm.groups.filter((g) => g.commId === c.id).map((g) => g.id);
      const recentChat = [c.id, ...groupIds].reduce((n, id) =>
        n + (comm.chats[id] || []).filter((m) => now - m.at < day).length, 0);
      const recentPosts = comm.posts.filter((p) => p.commId === c.id && now - p.at < day);
      const postScore = recentPosts.reduce((n, p) => n + 5 +
        (Array.isArray(p.likes) ? p.likes.length * 2 : 0) +
        (Array.isArray(p.comments) ? p.comments.filter((cm) => now - cm.at < day).length * 3 : 0), 0);
      const pollScore = comm.polls.filter((p) => p.commId === c.id && now - p.at < day)
        .reduce((n, p) => n + 3 + (p.options || []).reduce((v, o) =>
          v + (Array.isArray(o.votes) ? o.votes.length : 0), 0), 0);
      return commVoicePeers(c.id).length * 20 + recentChat + postScore + pollScore +
        Math.min(c.members.length, 50) / 10;
    })(),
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
    id: p.id, commId: p.commId, author: p.author, authorHandle: handleOf(p.authorKey || lower(p.author)), authorAvatar: avatarOf(p.authorKey || lower(p.author)), authorFrame: frameOf(p.authorKey || lower(p.author)), question: p.question, at: p.at,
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
    username: name, handle: handleOf(memberLower), avatar: avatarOf(memberLower), frame: frameOf(memberLower), isOwner, isGuest,
    isGlobalMod: commIsGlobalMod(memberLower),
    isLeader: commIsLeader(c, memberLower),
    isLeaderOwner: commIsLeader(c, memberLower),
    isSecondLeader: (c.members || []).includes(memberLower) && (c.leaders || []).includes(memberLower),
    isCoordinatorRank: (c.members || []).includes(memberLower) && (c.mods || []).includes(memberLower),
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
    image: p.image || '', video: p.video || '', at: p.at, pinned: Boolean(p.pinned),
    likes: p.likes.length, likedByMe: meLower ? p.likes.includes(meLower) : false,
    comments: p.comments.map((cm) => ({ id: cm.id, author: cm.author, authorHandle: handleOf(cm.authorKey || lower(cm.author)), authorAvatar: avatarOf(cm.authorKey || lower(cm.author)), authorFrame: frameOf(cm.authorKey || lower(cm.author)), text: cm.text, at: cm.at })),
  };
}
function commPostVisibleTo(p, meLower) {
  if (!meLower || meLower === lower(OWNER_USERNAME) || commIsGlobalMod(meLower)) return true;
  const c = ensureCommunity().communities.find((x) => x.id === p.commId);
  return !c || !commBanned(c, meLower);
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
      bio: 'حساب زائر قديم — أصبح الدخول بحساب مسجل فقط 🌟', level: 1,
      joined: comm0.communities.filter((cc) => cc.members.some((m) =>
        commMemberPublic(cc, m).username.toLowerCase() === key)).map((cc) => cc.id),
      joinedCommunities: comm0.communities.filter((cc) => cc.members.some((m) =>
        commMemberPublic(cc, m).username.toLowerCase() === key))
        .map((cc) => ({ id: cc.id, name: cc.name, icon: cc.icon })),
      posts: comm0.posts.filter((pp) => lower(pp.author) === key && commPostVisibleTo(pp, meLower))
        .sort((a, b) => b.at - a.at).slice(0, 50).map((pp) => commPostPublic(pp, meLower)),
      followers: 0, following: 0, followedByMe: false,
      dmRef: commMemberRef(Object.keys(comm0.guests).find((k) => lower(comm0.guests[k]) === key) || ''),
      isFriend: commAreFriends(meLower, Object.keys(comm0.guests).find((k) => lower(comm0.guests[k]) === key) || ''),
      iFollow: Boolean(meLower && (comm0.follows[Object.keys(comm0.guests).find((k) => lower(comm0.guests[k]) === key)] || []).includes(meLower)),
      followsMe: Boolean(meLower && (comm0.follows[meLower] || []).includes(Object.keys(comm0.guests).find((k) => lower(comm0.guests[k]) === key))),
      xp: { points: 0, level: 1, streak: 0, checkedInToday: false },
      invitedCount: 0, badges: [],
    };
  }
  const name = isOwner ? OWNER_USERNAME : account.username;
  const chatProfile = isOwner ? null : publicProfile(name);
  return {
    username: name, handle: handleOf(key), avatar: avatarOf(key), frame: frameOf(key), ownedFrames: ownedFramesOf(key),
    bubble: bubbleOf(key), ownedBubbles: ownedBubblesOf(key),
    ownedStickers: ownedStickersOf(key), stickerMaker: stickerMakerOf(key), isOwner,
    isGlobalMod: commIsGlobalMod(key),
    bio: chatProfile ? chatProfile.bio : '👑 مالك مجتمعي وشاتي',
    level: chatProfile ? chatProfile.level : 50,
    joined: comm.communities.filter((c) => c.members.includes(key)).map((c) => c.id),
    joinedCommunities: comm.communities.filter((c) => c.members.includes(key))
      .map((c) => ({ id: c.id, name: c.name, icon: c.icon })),
    posts: comm.posts.filter((p) => lower(p.author) === key && commPostVisibleTo(p, meLower))
      .sort((a, b) => b.at - a.at).slice(0, 50).map((p) => commPostPublic(p, meLower)),
    followers: (comm.follows[key] || []).length,
    following: Object.entries(comm.follows).filter(([, v]) => v.includes(key)).length,
    followedByMe: meLower ? (comm.follows[key] || []).includes(meLower) : false,
    dmRef: commMemberRef(key),
    isFriend: commAreFriends(meLower, key),
    iFollow: meLower ? (comm.follows[key] || []).includes(meLower) : false,
    followsMe: meLower ? (comm.follows[meLower] || []).includes(key) : false,
    xp: commXpPublic(key, name), online: commIsOnlineKey(key), hideOnline: presenceHidden(key),
    invitedCount: commReferralCount(key),
    badges: commBadges(key, name),
  };
}
// صفحة رسائل: آخر limit رسالة، أو الأقدم من before=<id أقدم رسالة معروضة>
function commPageMessages(list, before, limitRaw) {
  const limit = Math.max(1, Math.min(100, parseInt(limitRaw, 10) || 50));
  let end = list.length;
  if (before) {
    const idx = list.findIndex((m) => m.id === String(before));
    if (idx < 0) return { page: [], hasMore: false, cursorExpired: true };
    end = idx;
  }
  const start = Math.max(0, end - limit);
  return { page: list.slice(start, end), hasMore: start > 0, cursorExpired: false };
}
async function handleCommunityApi(req, res, url) {
  const comm = ensureCommunity();
  const sess = sessionFromRequest(req);
  // الدخول كزائر انلغى نهائيًا: الكل بحساب مسجل (أو المالك) حتى تثبت
  // ملكية المنتدى والقروب والمنصب بالحساب، مو بهوية جهاز تنمسح.
  const me = sess && sess.role !== 'guest'
    ? { username: sess.username, role: sess.role, key: lower(sess.username), isGuest: false, sessionHash: sessionHashFromRequest(req) }
    : null;
  const meLower = me ? me.key : '';
  const isOwner = Boolean(me && me.role === 'owner');
  if (me) commTouchPresence(meLower);
  const needLogin = () => sendJson(res, 401, { error: 'الدخول بحساب مسجل فقط 🔐 أنشئ حسابًا مجانيًا أو سجّل دخولك لتكمل — لا يوجد دخول كزائر.' });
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

  if (!me && !(url.pathname === '/api/community' && req.method === 'GET')) {
    return needLogin();
  }
  if (url.pathname === '/api/community' && req.method === 'GET') {
    if (!me) {
      // بلا حساب: بس ما يكفي لشاشة التسجيل/الدخول، بلا محتوى المجتمعات
      return sendJson(res, 200, {
        ok: true, owner: OWNER_USERNAME, free: true, me: null,
        leaderboard: [], reports: [], gifts: [], frames: [], bubbles: [], stickers: [],
        coinPlans: [], currency: 'EUR', paypalEmail: '', balance: 0,
        myOrders: [], ownerOrders: [], complaints: [], liyanGifts: [], myLiyanGifts: [],
        liyanGiftsEnabled: liyanPermsOf().gifts, liyanPerms: liyanPermsPublic(),
        liyanStatus: liyanStatusPublic(), liyanVisits: [], onlineMembers: [], newestMembers: [],
        dmUnread: 0, stories: [],
        challenge: null, notifs: [], notifUnread: 0,
        communities: [], posts: [], polls: [], closedItems: [], events: [], weeklyContest: [],
      });
    }
    commCheckEventReminders();
    const commId = url.searchParams.get('comm') || '';
    let posts = [...comm.posts].sort((a, b) =>
      (Number(b.pinned) - Number(a.pinned)) || (b.at - a.at));
    posts = posts.filter((p) => {
      const pc = findComm(p.commId);
      return pc && !commBanned(pc, meLower);
    });
    if (commId) posts = posts.filter((p) => p.commId === commId);
    return sendJson(res, 200, {
      ok: true, owner: OWNER_USERNAME, free: true,
      me: me ? { username: me.username, handle: handleOf(meLower), avatar: avatarOf(meLower), frame: frameOf(meLower),
        myFrames: ownedFramesOf(meLower), bubble: bubbleOf(meLower), myBubbles: ownedBubblesOf(meLower),
        myStickers: ownedStickersOf(meLower), myCustomStickers: customStickersOf(meLower),
        stickerMaker: stickerMakerOf(meLower), role: me.role, isOwner, isGlobalMod: commIsGlobalMod(meLower), isGuest: Boolean(me.isGuest),
        xp: commXpPublic(meLower, me.username),
        followers: (comm.follows[meLower] || []).length,
        following: Object.entries(comm.follows).filter(([, v]) => v.includes(meLower)).length,
        nearbyEnabled: Boolean(comm.nearby[meLower]), hideOnline: presenceHidden(meLower),
        invitedCount: commReferralCount(meLower) } : null,
      leaderboard: Object.entries(comm.xp)
        .filter(([k]) => !k.startsWith('guest:'))
        .map(([k, v]) => ({ username: v.name || k, handle: handleOf(k), avatar: avatarOf(k), frame: frameOf(k), points: v.points,
          level: commLevel(v.points), streak: v.streak || 0, isGuest: k.startsWith('guest:') }))
        .sort((a, b) => b.points - a.points).slice(0, 10),
      reports: (isOwner || commIsGlobalMod(meLower)) ? comm.reports.slice(-50).reverse() : [],
      globalMods: isOwner ? (comm.globalMods || []).filter((m) => userRecord(m)).map((m) => ({ username: commNameOf(m), handle: handleOf(m), avatar: avatarOf(m), frame: frameOf(m) })) : [],
      gifts: state.commerce.settings.gifts, frames: FRAME_CATALOG, bubbles: BUBBLE_CATALOG,
      stickers: STICKER_CATALOG, stickerMakerCost: STICKER_MAKER_COST,
      customStickerLimit: CUSTOM_STICKER_LIMIT,
      coinPlans: Object.values(state.commerce.settings.plans).filter((pl) => pl.type === 'coins'),
      currency: state.commerce.settings.currency || 'EUR',
      paypalEmail: isOwner ? state.commerce.settings.paypalEmail : '',
      balance: me && !me.isGuest && userRecord(me.username) ? Math.floor(userRecord(me.username).coins || 0) : 0,
      myOrders: me && !me.isGuest ? Object.values(state.commerce.orders)
        .filter((o) => lower(o.username) === lower(me.username))
        .sort((a, b) => b.createdAt - a.createdAt).slice(0, 10).map(publicOrder) : [],
      complaints: isOwner ? (comm.complaints || []).slice(-50).reverse() : [],
      liyanGifts: isOwner ? (comm.liyanGifts || []).slice(-50).reverse() : [],
      myLiyanGifts: (comm.liyanGifts || []).filter((x) => x.toKey === meLower).slice(-20).reverse(),
      liyanGiftsEnabled: liyanPermsOf().gifts,
      liyanPerms: liyanPermsPublic(),
      onlineMembers: commOnlineMembers(),
      liyanStatus: liyanStatusPublic(),
      liyanVisits: isOwner ? (comm.liyanVisits || []).slice(-50).reverse().map(liyanVisitPublic) : [],
      newestMembers: isOwner ? newestMembers(20) : [],
      ownerOrders: isOwner ? Object.values(state.commerce.orders)
        .sort((a, b) => (b.status.startsWith('pending') - a.status.startsWith('pending')) || (b.createdAt - a.createdAt))
        .slice(0, 30).map(publicOrder) : [],
      dmUnread: meLower ? commDmUnreadFor(meLower) : 0,
      stories: commStoriesPublic(meLower),
      challenge: commChallengePublic(meLower),
      notifs: meLower ? (comm.notifs[meLower] || []).slice(-30).reverse() : [],
      notifUnread: meLower ? (comm.notifs[meLower] || []).filter((n) => !n.read).length : 0,
      closedItems: isOwner ? (comm.closed || []).slice().reverse().map((x) => ({
        kind: x.kind, id: x.id,
        name: x.kind === 'community' ? x.community.name : x.group.name,
        icon: x.kind === 'community' ? (x.community.icon || '🌟') : (x.group.icon || '💬'),
        commId: x.kind === 'group' ? x.group.commId : x.id,
        commName: x.kind === 'group' ? (x.commName || '') : '',
        owner: x.kind === 'community' ? x.community.owner : x.group.owner,
        members: x.kind === 'community' ? (x.community.members || []).length : 0,
        groups: x.kind === 'community' ? (x.groups || []).length : 0,
        closedAt: x.closedAt || 0, closedBy: x.closedBy || '',
      })) : [],
      events: commEventsPublic(meLower),
      weeklyContest: commWeeklyContest(),
      communities: comm.communities.map((c) => commPublic(c, meLower)),
      posts: posts.slice(0, commId ? 60 : 40).map((p) => commPostPublic(p, meLower)),
      polls: comm.polls.filter((p) => (!commId || p.commId === commId) &&
        findComm(p.commId) && !commBanned(findComm(p.commId), meLower))
        .sort((a, b) => b.at - a.at).slice(0, 50)
        .map((p) => commPollPublic(p, meLower)),
    });
  }
  if (url.pathname === '/api/community/online' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, onlineMembers: commOnlineMembers(),
      liyanStatus: liyanStatusPublic(), liyanPerms: liyanPermsPublic() });
  }
  if (url.pathname === '/api/community/chat' && req.method === 'GET') {
    const room = resolveRoom(url.searchParams.get('comm'));
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commBanned(room.c, meLower) || commGroupBanned(room.group, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    commTouchRoom(room.roomId, meLower);
    const onlineInRoom = commRoomOnline(room);
    const onlineKeys = new Set(onlineInRoom.map((x) => lower(x.username)));
    const chatPg = commPageMessages(comm.chats[room.roomId] || [],
      url.searchParams.get('before'), url.searchParams.get('limit'));
    return sendJson(res, 200, { ok: true, hasMore: chatPg.hasMore, cursorExpired: Boolean(chatPg.cursorExpired),
      onlineInRoom, messages: chatPg.page
      .map((m) => ({ id: m.id, author: m.authorKey === LIYAN_KEY ? 'ليان' : m.author,
        isLiyan: m.authorKey === LIYAN_KEY,
        authorHandle: m.authorKey === LIYAN_KEY ? '' : handleOf(m.authorKey || lower(m.author)),
        authorAvatar: m.authorKey === LIYAN_KEY ? '' : avatarOf(m.authorKey || lower(m.author)),
        authorFrame: m.authorKey === LIYAN_KEY ? 'none' : frameOf(m.authorKey || lower(m.author)),
        authorBubble: m.authorKey === LIYAN_KEY ? 'none' : bubbleOf(m.authorKey || lower(m.author)), text: m.text, at: m.at,
        authorOnline: m.authorKey === LIYAN_KEY ? onlineKeys.has('ليان') : onlineKeys.has(lower(m.author)),
        giftId: m.giftId || '', giftIcon: m.giftIcon || '', giftName: m.giftName || '',
        giftTo: m.giftTo || '', giftAnimated: m.giftAnimated || '',
        sticker: stickerPublic(m.sticker),
        authorRef: commMemberRef(m.authorKey || lower(m.author)),
        authorRankLabel: m.authorKey === LIYAN_KEY ? '' : commRankInfo(room.c, room.group, m.authorKey || lower(m.author)).label,
        isFriend: m.authorKey !== LIYAN_KEY && commAreFriends(meLower, m.authorKey || lower(m.author)),
        likes: Array.isArray(m.likes) ? m.likes.length : 0,
        likedByMe: meLower && Array.isArray(m.likes) ? m.likes.includes(meLower) : false })) });
  }
  if (url.pathname === '/api/community/liyan-visit' && req.method === 'GET') {
    const visit = (comm.liyanVisits || []).find((x) => x.id === String(url.searchParams.get('id') || ''));
    if (!visit || (!isOwner && visit.byKey !== meLower)) {
      return sendJson(res, 404, { error: 'الزيارة غير موجودة.' });
    }
    return sendJson(res, 200, { ok: true, visit: liyanVisitPublic(visit), liyanStatus: liyanStatusPublic() });
  }
  if (url.pathname === '/api/community/watch' && req.method === 'GET') {
    const room = resolveRoom(url.searchParams.get('comm'));
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commBanned(room.c, meLower) || commGroupBanned(room.group, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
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
    if (commBanned(c, meLower) || commGroupBanned(grp, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    const memberKeys = c.members.slice(-500);
    // مالك المنصة يبين دائمًا بالأعضاء حتى لو ما انضم، حتى يلقى زر «خود المجتمع لحالك» عند اسمه
    if (meLower === lower(OWNER_USERNAME) && !memberKeys.includes(meLower)) memberKeys.unshift(meLower);
    const roomForOnline = { c, roomId: grp ? grp.id : c.id, group: grp };
    commTouchRoom(roomForOnline.roomId, meLower);
    const onlineInRoom = commRoomOnline(roomForOnline);
    const onlineNames = new Set(onlineInRoom.map((x) => lower(x.username)));
    const members = memberKeys.map((m) => ({ ...commMemberPublic(c, m), isMe: m === meLower, memberRef: commMemberRef(m),
      online: onlineNames.has(lower(commNameOf(m))) || commIsOnlineKey(m),
      isFriend: commAreFriends(meLower, m),
      iFollow: meLower ? (comm.follows[m] || []).includes(meLower) : false,
      followsMe: meLower ? (comm.follows[meLower] || []).includes(m) : false,
      isGroupOwner: commIsGroupOwner(grp, m),
      isGroupHost: Boolean(grp && Array.isArray(grp.hosts) && grp.hosts.includes(m)),
      groupRankLabel: grp ? commRankInfo(c, grp, m).label : '' }))
      .sort((a, b) => (b.rankScore - a.rankScore) || (b.level - a.level));
    const canSeeBanned = isOwner || commIsGlobalMod(meLower) ||
      commRankInfo(c, grp, meLower).score >= 200;
    const banned = canSeeBanned
      ? [...new Set([...(c.bans || []), ...(grp ? (grp.bans || []) : [])])]
          .map((m) => ({ username: commNameOf(m), handle: handleOf(m),
            scope: (c.bans || []).includes(m) ? 'community' : 'group' }))
      : [];
    return sendJson(res, 200, { ok: true, members, banned, onlineInRoom,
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
      const handle = handleOf(key);
      if (!key || seen.has(key) || (q && !lower(name).includes(q) && !handle.includes(q.replace(/^@+/, '')))) return;
      seen.add(key);
      people.push({ username: name, handle, avatar: avatarOf(key), frame: frameOf(key),
        isOwner: key === lower(OWNER_USERNAME), isGuest: Boolean(isGuest),
        level: commXpPublic(key, name).level, points: commXpPublic(key, name).points,
        isFriend: commAreFriends(meLower, key), ref: commMemberRef(key) });
    };
    pushPerson(lower(OWNER_USERNAME), OWNER_USERNAME, false);
    for (const acc of Object.values(state.users)) pushPerson(lower(acc.username), acc.username, false);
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
    if (url.searchParams.get('liyan') === '1') {
      // 💬 خاص ليان مفتوح على طول: أي عضو يراسلها بلا شرط صداقة
      thread = commDmGet(meLower, LIYAN_KEY, false) ||
        { id: commDmThreadId(meLower, LIYAN_KEY), a: meLower, b: LIYAN_KEY,
          messages: [], read: {}, updatedAt: 0 };
    } else if (tid && comm.dms[tid] && (comm.dms[tid].a === meLower || comm.dms[tid].b === meLower)) {
      // الحظر يمنع قراءة المحادثة بمعرفها أيضًا، مو بس الإرسال (ليان مستثناة: خاصها مفتوح دائمًا)
      const otherKey = comm.dms[tid].a === meLower ? comm.dms[tid].b : comm.dms[tid].a;
      if (otherKey !== LIYAN_KEY && commDmBlocked(meLower, otherKey)) {
        return sendJson(res, 403, { error: '🚫 المراسلة محظورة بينكما.' });
      }
      thread = comm.dms[tid];
    } else {
      const targetKey = commResolvePerson(url.searchParams.get('ref'), url.searchParams.get('u'));
      if (!targetKey) return sendJson(res, 404, { error: 'الشخص غير موجود.' });
      if (targetKey === meLower) return sendJson(res, 400, { error: 'لا تستطيع مراسلة نفسك.' });
      if (!commAreFriends(meLower, targetKey)) {
        return sendJson(res, 403, { error: 'المراسلة الخاصة بين الأصدقاء فقط 🤝 اطلب صداقته أولًا، وحين يقبل تستطيعان التراسل على الخاص.',
          notFriend: true, username: commNameOf(targetKey) });
      }
      if (commDmBlocked(meLower, targetKey)) {
        return sendJson(res, 403, { error: '🚫 المراسلة محظورة بينكما.' });
      }
      thread = commDmGet(meLower, targetKey, false) ||
        { id: '', a: meLower, b: targetKey, messages: [], read: {}, updatedAt: 0 };
    }
    if (thread.id) {
      thread.read = thread.read || {};
      thread.read[meLower] = Date.now();
      saveState();
    }
    const dmPg = commPageMessages(thread.messages,
      url.searchParams.get('before'), url.searchParams.get('limit'));
    return sendJson(res, 200, { ok: true, hasMore: dmPg.hasMore, cursorExpired: Boolean(dmPg.cursorExpired), thread: commDmPublic(thread, meLower),
      messages: dmPg.page.map((m) => ({ id: m.id, author: m.fromKey === LIYAN_KEY ? 'ليان' : m.author,
        isLiyan: m.fromKey === LIYAN_KEY,
        authorAvatar: avatarOf(m.fromKey), authorFrame: frameOf(m.fromKey), authorBubble: bubbleOf(m.fromKey),
        text: m.text, at: m.at, mine: m.fromKey === meLower, sticker: stickerPublic(m.sticker),
        authorHandle: handleOf(m.fromKey) })),
      dmUnread: commDmUnreadFor(meLower) });
  }
  if (req.method !== 'POST') return sendJson(res, 404, { error: 'غير موجود.' });
  if (!me) return needLogin();
  const body = await readJsonBody(req, 36 * 1024 * 1024); // فيديو قصير حتى 25 ميغا (base64 أكبر)

  if (url.pathname === '/api/community/watch/search') {
    const room = resolveRoom(body.commId || body.id);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const c = room.c;
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    if (commGroupBanned(room.group, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذه المجموعة 🚫' });
    if (!commCanWatch(c, room.group, meLower)) {
      return sendJson(res, 403, { error: 'المشاهدة يبدأها القادة والمنسقون ومضيف المجموعة فقط 🎬' });
    }
    const q = cleanText(body.q, 80);
    if (q.length < 2) return sendJson(res, 400, { error: 'اكتب اسم الأغنية أو أي شيء تريده 🎬' });
    if (commRateLimited(meLower, 'ytsearch', 20, 60 * 1000)) {
      return sendJson(res, 429, { error: 'عمليات بحث كثيرة بسرعة، انتظر قليلًا.' });
    }
    const results = await commYoutubeSearch(q);
    if (!results) {
      return sendJson(res, 502, { error: 'البحث لم يعمل الآن 🎬 جرّب بعد قليل، أو الصق رابط يوتيوب في الخانة نفسها.' });
    }
    return sendJson(res, 200, { ok: true, q, results });
  }
  if (url.pathname === '/api/community/watch/start') {
    const room = resolveRoom(body.commId || body.id);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const c = room.c;
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    if (commGroupBanned(room.group, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذه المجموعة 🚫' });
    if (!commCanWatch(c, room.group, meLower)) {
      return sendJson(res, 403, { error: 'المشاهدة يبدأها القادة والمنسقون ومضيف المجموعة فقط 🎬' });
    }
    const videoId = commYoutubeId(body.url || body.videoId);
    if (!videoId) return sendJson(res, 400, { error: 'لم نستطع تشغيل هذا الفيديو 🎬 ابحث بالاسم وجرّب نتيجة أخرى.' });
    if (commRateLimited(meLower, 'watch', 10, 60 * 1000)) {
      return sendJson(res, 429, { error: 'مشاهدات كثيرة بسرعة، انتظر قليلًا.' });
    }
    comm.watch[room.roomId] = { videoId, hostKey: meLower, hostName: me.username,
      title: cleanText(body.title, 140), channel: cleanText(body.channel, 80),
      durationSec: commWatchDurationSec(body.durationSec || body.duration),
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
    if (!w) return sendJson(res, 404, { error: 'لا توجد مشاهدة تعمل الآن.' });
    if (commBanned(c, meLower) || commGroupBanned(room.group, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    if (!commCanWatch(c, room.group, meLower)) {
      return sendJson(res, 403, { error: 'التحكم بالمشاهدة للقادة والمنسقين ومضيف المجموعة فقط 🎬' });
    }
    const action = String(body.action || '');
    const curPos = commWatchPosition(w);
    if (action === 'play') { w.playing = true; w.position = curPos; }
    else if (action === 'pause') { w.playing = false; w.position = curPos; }
    else if (action === 'seek') {
      const delta = Math.max(-3600, Math.min(3600, Number(body.delta) || 0));
      const target = Number.isFinite(Number(body.position)) && body.position !== undefined
        ? Number(body.position) : curPos + delta;
      w.position = Math.max(0, Math.min(
        Number(w.durationSec) > 0 ? Number(w.durationSec) : 86400, target));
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
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    if (!commCanWatch(c, room.group, meLower)) {
      return sendJson(res, 403, { error: 'إغلاق المشاهدة للقادة والمنسقين ومضيف المجموعة فقط 🎬' });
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
      return sendJson(res, 409, { error: 'المحادثة الصوتية ممتلئة الآن (الحد ' + COMM_VOICE_LIMIT + ' متكلمًا). جرّب بعد قليل.' });
    }
    if (commBanned(c, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    if (commGroupBanned(room.group, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذه المجموعة 🚫' });
    if (!c.members.includes(meLower)) { c.members.push(meLower); saveState(); }
    const token = crypto.randomBytes(24).toString('hex');
    const micDirect = commCanWatch(c, room.group, meLower);
    commVoiceTokens.set(token, {
      commId: room.roomId, username: me.username, role: me.role, key: meLower,
      sessionHash: me.sessionHash,
      isGuest: Boolean(me.isGuest), micDirect, expires: Date.now() + 60 * 1000,
    });
    for (const [t, v] of commVoiceTokens) if (v.expires < Date.now()) commVoiceTokens.delete(t);
    return sendJson(res, 200, { ok: true, token, commId: room.roomId, limit: COMM_VOICE_LIMIT,
      micDirect });
  }
  if (url.pathname === '/api/community/join') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commBanned(c, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    if (!c.members.includes(meLower)) {
      c.members.push(meLower);
      if (!Array.isArray(c.joinRewarded)) c.joinRewarded = [];
      if (!c.joinRewarded.includes(meLower)) { c.joinRewarded.push(meLower); commAward(meLower, me.username, 2); }
    }
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/leave') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commIsLeader(c, meLower)) return sendJson(res, 400, { error: 'القائد المالك لا يستطيع ترك مجتمعه.' });
    // الخروج المؤقت ما يمسح الملكية ولا الرتب: القائد/المنسق/المضيف ترجع رتبته
    // فورًا بس يرجع وينضم. الطرد والحظر وحدهما يشيلان الرتبة.
    c.members = c.members.filter((m) => m !== meLower);
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/create') {
    const name = cleanText(body.name, 40);
    if (textLen(name) < 3) return sendJson(res, 400, { error: 'اسم المجتمع ٣ أحرف على الأقل.' });
    if (comm.communities.some((c) => lower(c.name) === lower(name))) {
      return sendJson(res, 409, { error: 'يوجد مجتمع بالاسم نفسه.' });
    }
    const mine = comm.communities.filter((c) => commIsLeader(c, meLower)).length;
    if (!isOwner && mine >= 5) {
      return sendJson(res, 400, { error: 'بلغت حد إنشاء المجتمعات (٥).' });
    }
    if (commRateLimited(meLower, 'create', 5, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'تمهّل، وجرّب بعد قليل.' });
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
      owner: me.username, ownerKey: meLower, members: [meLower], leaders: [], mods: [], wiki: '', welcome: '', bans: [], joinRewarded: [meLower], cover: cleanCover(body.cover),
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
    if (!isOwner && !commIsLeader(c, meLower)) return sendJson(res, 403, { error: 'حذف المجتمع للقائد المالك أو مالك المنصة فقط.' });
    if (c.seed && !isOwner) return sendJson(res, 403, { error: 'المجتمعات الأساسية يحذفها المالك فقط.' });
    // 🔒 تسكير مو حذف نهائي: ينحفظ المجتمع كاملًا (قروباته ومنشوراته
    // واستطلاعاته ودردشاته) بقائمة المسكّرات، والمالك يرجّعه من ملفه.
    const closedGroups = comm.groups.filter((x) => x.commId === c.id);
    const closedChats = {};
    for (const rid of [c.id, ...closedGroups.map((g) => g.id)]) {
      if (Array.isArray(comm.chats[rid])) closedChats[rid] = comm.chats[rid];
      delete comm.chats[rid]; delete comm.watch[rid];
      for (const peer of commVoicePeers(rid)) { try { peer.conn.close(1000, 'community-closed'); } catch (e) {} }
      commVoiceRooms.delete(rid);
    }
    comm.closed = (comm.closed || []).filter((x) => !(x.kind === 'community' && x.id === c.id));
    comm.closed.push(JSON.parse(JSON.stringify({
      kind: 'community', id: c.id, closedAt: Date.now(), closedBy: me.username,
      community: c, groups: closedGroups,
      posts: comm.posts.filter((pp) => pp.commId === c.id),
      polls: comm.polls.filter((pp) => pp.commId === c.id),
      events: (comm.events || []).filter((e) => e.commId === c.id),
      chats: closedChats,
    })));
    if (comm.closed.length > 200) comm.closed = comm.closed.slice(-200);
    comm.groups = comm.groups.filter((x) => x.commId !== c.id);
    if (c.seed && !comm.deletedSeeds.includes(lower(c.id))) comm.deletedSeeds.push(lower(c.id));
    comm.communities = comm.communities.filter((x) => x.id !== c.id);
    comm.events = (comm.events || []).filter((e) => e.commId !== c.id);
    comm.posts = comm.posts.filter((pp) => pp.commId !== c.id);
    comm.polls = comm.polls.filter((pp) => pp.commId !== c.id);
    saveState();
    return sendJson(res, 200, { ok: true, closed: true });
  }
  if (url.pathname === '/api/community/post') {
    const c = findComm(body.commId);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    const title = cleanText(body.title, 120);
    const text = cleanText(body.body, 2000);
    if (!title && !text && !body.video) return sendJson(res, 400, { error: 'اكتب عنوانًا أو اختر فيديو.' });
    let image = '';
    if (body.image) {
      if (typeof body.image !== 'string' || body.image.length > 500000 ||
          !/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(body.image)) {
        return sendJson(res, 400, { error: 'الصورة كبيرة أو غير مدعومة.' });
      }
      image = body.image;
    }
    if (commRateLimited(meLower, 'post', 10, 10 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'منشورات كثيرة بسرعة، انتظر قليلًا.' });
    }
    let video = '';
    if (body.video) {
      if (typeof body.video !== 'string' || body.video.length > 35000000 ||
          !/^data:video\/(mp4|webm|quicktime);base64,[a-zA-Z0-9+/=]+$/.test(body.video)) {
        return sendJson(res, 400, { error: 'الفيديو كبير أو غير مدعوم، جرّب فيديو قصير أصغر.' });
      }
      video = body.video;
    }
    const post = {
      id: newId(), commId: c.id, author: me.username, authorKey: meLower,
      title: title || 'منشور جديد', body: text, image, video,
      likes: [], likeAwarded: [], comments: [], pinned: false, at: Date.now(),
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
    if (pc && commBanned(pc, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    if (!Array.isArray(post.likeAwarded)) post.likeAwarded = [...post.likes];
    if (post.likes.includes(meLower)) post.likes = post.likes.filter((m) => m !== meLower);
    else { post.likes.push(meLower);
      // النقطة مرة واحدة لكل مستخدم+منشور: التبديل رايح جاي ما يزرع نقاط
      if (post.authorKey && post.authorKey !== meLower && !post.likeAwarded.includes(meLower)) {
        post.likeAwarded.push(meLower);
        commAward(post.authorKey, post.author, 1);
        commNotify(post.authorKey, '❤️', me.username + ' أعجبه منشورك «' + post.title + '»');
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
      return sendJson(res, 429, { error: 'تعليقات كثيرة بسرعة، انتظر قليلًا.' });
    }
    const cc = findComm(post.commId);
    if (cc && !commAutoJoin(cc, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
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
    if (!isOwner && c && commBanned(c, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع 🚫' });
    }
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
      return sendJson(res, 403, { error: 'التثبيت للقادة والمشرف العام فقط 📌' });
    }
    post.pinned = !post.pinned;
    saveState();
    return sendJson(res, 200, { ok: true, post: commPostPublic(post, meLower) });
  }
  if (url.pathname === '/api/community/chat') {
    const room = resolveRoom(body.commId);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const c = room.c;
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    if (commGroupBanned(room.group, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذه المجموعة 🚫' });
    let sticker = null;
    if (body.stickerId) {
      const resolved = resolveStickerForSend(me.username, body.stickerId, isOwner);
      if (!resolved.ok) return sendJson(res, resolved.status || 403, { error: resolved.error });
      sticker = resolved.sticker;
    }
    const audio = (typeof body.audio === 'string' && body.audio.length < 900000 &&
      /^data:audio\/[a-z0-9.+-]+;base64,[a-zA-Z0-9+/=]+$/.test(body.audio)) ? body.audio : '';
    const text = sticker ? '🎨 ملصق: ' + sticker.name : (audio ? '🎙️ رسالة صوتية' : cleanText(body.text, 500));
    if (!text) return sendJson(res, 400, { error: 'اكتب رسالتك.' });
    if (commRateLimited(meLower, 'chat', 40, 60 * 1000)) {
      return sendJson(res, 429, { error: 'رسائل كثيرة بسرعة، انتظر قليلًا.' });
    }
    if (!Array.isArray(comm.chats[room.roomId])) comm.chats[room.roomId] = [];
    const msg = { id: newId(), author: me.username, authorKey: meLower, text, at: Date.now(), likes: [], sticker };
    commAward(meLower, me.username, 1); commChallengeBump(meLower, me.username, 'chat');
    comm.chats[room.roomId].push(msg);
    if (comm.chats[room.roomId].length > 300) comm.chats[room.roomId] = comm.chats[room.roomId].slice(-300);
    saveState();
    let visit = null;
    if (!sticker && aiNormalize(text).includes('ليان') &&
        ['مشكله', 'ما يشتغل', 'تعالي', 'ساعديني', 'ساعدني', 'شوفي', 'حلي', 'انحظرت', 'هلا', 'مرحبا', 'مشكلة', 'لا يعمل', 'انظري', 'تم حظري', 'أهلا']
          .some((w) => aiNormalize(text).includes(aiNormalize(w)))) {
      const called = liyanMaybeVisit(me.username, isOwner, text, 'group', room.roomId);
      if (called && called.visit) visit = called.visit;
    }
    return sendJson(res, 201, { ok: true, message: msg, visit, liyanStatus: liyanStatusPublic() });
  }
  if (url.pathname === '/api/community/global-mod') {
    // 🌐 إشراف عام: مالك المنصة بس يعطيه لأي حساب مسجل ويسحبه منه،
    // والمشرف العام صلاحياته بكل المجتمعات والقروبات. التكرار يزيله.
    if (!isOwner) return sendJson(res, 403, { error: 'الإشراف العام يعطيه مالك المنصة فقط 🌐' });
    const target = commResolvePerson(body.memberRef, body.username);
    if (!target) return sendJson(res, 404, { error: 'هذا الشخص ليس عنده حساب مسجل. والإشراف العام للحسابات المسجلة فقط.' });
    if (target === lower(OWNER_USERNAME)) {
      return sendJson(res, 400, { error: 'أنت مالك المنصة وفوق الإشراف العام أصلًا 👑' });
    }
    if (String(target).startsWith('guest:') || !userRecord(target)) {
      return sendJson(res, 400, { error: 'هذا حساب زائر قديم ولم يعد يستطيع الدخول. يجب أن يسجّل حسابًا، وبعدها تعطيه الإشراف العام.' });
    }
    if (!Array.isArray(comm.globalMods)) comm.globalMods = [];
    const removing = comm.globalMods.includes(target);
    if (removing) {
      comm.globalMods = comm.globalMods.filter((m) => m !== target);
    } else {
      if (comm.globalMods.length >= 50) return sendJson(res, 400, { error: 'بلغت حد المشرفين العامين (٥٠).' });
      comm.globalMods.push(target);
      // ما يضل محظورًا من أي مجتمع/قروب وهو مشرف عام
      for (const c of comm.communities) c.bans = (c.bans || []).filter((m) => m !== target);
      for (const g of comm.groups) g.bans = (g.bans || []).filter((m) => m !== target);
    }
    // إذا موجود بالصوت هسه: صلاحيته تتحدث فورًا بلا ما يطلع ويرجع
    for (const [rid, peers] of commVoiceRooms) {
      let touched = false;
      for (const peer of peers.values()) {
        if (peer.key !== target) continue;
        touched = true;
        if (!removing) {
          peer.canMic = true; peer.approver = true; peer.micRequested = false; peer.modMuted = false;
        } else {
          const roomInfo = commVoiceRoomOf(rid);
          const score = roomInfo ? commRank(roomInfo.c, roomInfo.group, target) : 0;
          if (score < 200) {
            peer.canMic = false; peer.approver = false; peer.micRequested = false; peer.muted = true;
          }
        }
      }
      if (touched) commVoiceBroadcast(rid);
    }
    commNotify(target, removing ? 'ℹ️' : '🌐', removing
      ? 'أُزيل عنك الإشراف العام'
      : 'أصبحت 🌐 مشرفًا عامًا في مجتمعي — صلاحياتك في كل المجتمعات والمجموعات 🎉');
    saveState();
    return sendJson(res, 200, { ok: true, removed: removing, isGlobalMod: !removing,
      username: commNameOf(target),
      globalMods: comm.globalMods.filter((m) => userRecord(m)).map((m) => commNameOf(m)) });
  }
  if (url.pathname === '/api/community/mod') {
    // تعيين الرتب: القائد يعيّن قادة ثانين ومنسقين، والمنسق يعيّن منسقين بعده.
    // body.rank = 'leader' | 'coordinator' (الافتراضي منسق للتوافق)، والتكرار على نفس الرتبة يزيلها.
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const want = body.rank === 'owner' ? 'owner' : body.rank === 'leader' ? 'leader' : 'coordinator';
    if (want === 'owner' && !isOwner) {
      return sendJson(res, 403, { error: 'نقل قيادة المجتمع لمالك المنصة فقط 👑' });
    }
    const myInfo = commRankInfo(c, null, meLower);
    const iAmLeaderTier = isOwner || myInfo.tier === 'globalMod' || myInfo.tier === 'leaderOwner' || myInfo.tier === 'leader';
    const iAmCoordinator = myInfo.tier === 'coordinator';
    if (want === 'leader' && !iAmLeaderTier) {
      return sendJson(res, 403, { error: 'تعيين القادة للقائد المالك والقادة فقط ⭐' });
    }
    if (want === 'coordinator' && !iAmLeaderTier && !iAmCoordinator) {
      return sendJson(res, 403, { error: 'تعيين المنسقين للقادة والمنسقين فقط 🛡️' });
    }
    let target = commResolveMember(c, body);
    // مالك المنصة يقدر ياخذ المجتمع لحاله حتى لو ما كان منضمًا له أصلًا
    if (!target && want === 'owner' && isOwner &&
        lower(cleanText(body.username, 24)) === lower(OWNER_USERNAME)) {
      target = lower(OWNER_USERNAME);
    }
    if (!target) return sendJson(res, 400, { error: 'يجب أن يكون عضوًا في المجتمع أولًا.' });
    if (!isOwner && target === meLower && commIsGlobalMod(meLower) &&
        myInfo.tier === 'globalMod') {
      return sendJson(res, 403, { error: 'المشرف العام لا يعيّن رتبة لنفسه، فهو للإشراف فقط 🌐' });
    }
    if (target === lower(OWNER_USERNAME) && want !== 'owner') {
      return sendJson(res, 400, { error: 'مالك المنصة فوق الرتب أصلًا 👑' });
    }
    if (!Array.isArray(c.leaders)) c.leaders = [];
    if (!Array.isArray(c.mods)) c.mods = [];
    if (String(target).startsWith('guest:') &&
        (want === 'owner' || !((want === 'leader' && c.leaders.includes(target)) ||
          (want === 'coordinator' && c.mods.includes(target))))) {
      return sendJson(res, 400, { error: 'هذا حساب زائر قديم ولم يعد يستطيع الدخول. يجب أن يسجّل حسابًا وينضم، وبعدها تعطيه الرتبة أو تنقل إليه القيادة.' });
    }
    if (want === 'owner') {
      // استرجاع آمن: مالك المنصة بس ينقل القيادة لصاحبها الحقيقي، مو بالاسم لحاله.
      if (target === (c.ownerKey || lower(c.owner))) {
        return sendJson(res, 400, { error: 'هذا هو القائد المالك أصلًا 👑' });
      }
      const previousOwnerKey = c.ownerKey || lower(c.owner);
      const previousOwner = c.owner;
      if (!c.members.includes(target)) c.members.unshift(target);
      commStripRanks(c, target);
      // القائد القديم يفقد القيادة والرتب تمامًا ويصير عضوًا عاديًا
      if (previousOwnerKey && previousOwnerKey !== target) commStripRanks(c, previousOwnerKey);
      c.ownerKey = target;
      c.owner = commMemberPublic(c, target).username;
      if (target !== lower(OWNER_USERNAME)) {
        commNotify(target, '👑', 'أصبحت 👑 القائد المالك في «' + c.name + '»');
      }
      if (previousOwnerKey && previousOwnerKey !== target &&
          previousOwnerKey !== lower(OWNER_USERNAME)) {
        commNotify(previousOwnerKey, 'ℹ️', target === lower(OWNER_USERNAME)
          ? 'مالك المنصة أخذ قيادة «' + c.name + '» منك وأصبحت له.'
          : 'مالك المنصة أخذ قيادة «' + c.name + '» منك وأعطاها لعضو آخر.');
      }
      saveState();
      return sendJson(res, 200, { ok: true, removed: false, transferred: true,
        previousOwner, rankLabel: '👑 القائد المالك', community: commPublic(c, meLower) });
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
        return sendJson(res, 403, { error: 'لا تستطيع إزالة رتبة أعلى منك أو برقمك نفسه.' });
      }
      commStripRanks(c, target);
    } else {
      if (want === 'leader') {
        if (c.leaders.length >= 20) return sendJson(res, 400, { error: 'بلغت حد القادة (٢٠).' });
        c.mods = c.mods.filter((m) => m !== target);
        c.leaders.push(target);
      } else {
        if (c.leaders.includes(target)) {
          return sendJson(res, 400, { error: 'هذا قائد أصلًا، وهو أعلى من المنسق ⭐' });
        }
        if (c.mods.length >= 50) return sendJson(res, 400, { error: 'بلغت حد المنسقين (٥٠).' });
        c.mods.push(target);
      }
    }
    const newInfo = commRankInfo(c, null, target);
    if (target !== meLower) {
      commNotify(target, removing ? 'ℹ️' : '🎉', removing
        ? 'أُزيلت رتبتك في «' + c.name + '»'
        : 'أصبحت ' + newInfo.label + ' في «' + c.name + '» 🎉');
    }
    saveState();
    return sendJson(res, 200, { ok: true, removed: removing,
      rankLabel: newInfo.label, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/wiki') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commRankInfo(c, null, meLower).score < 250) {
      return sendJson(res, 403, { error: 'تعديل الويكي للقادة والمنسقين فقط 📚' });
    }
    c.wiki = cleanText(body.text, 4000);
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/poll') {
    const c = findComm(body.commId);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    const question = cleanText(body.question, 200);
    const options = (Array.isArray(body.options) ? body.options : [])
      .map((o) => cleanText(o, 80)).filter(Boolean).slice(0, 6);
    if (!question || options.length < 2) {
      return sendJson(res, 400, { error: 'اكتب سؤالًا وخيارين على الأقل.' });
    }
    if (commRateLimited(meLower, 'poll', 10, 10 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'استطلاعات كثيرة بسرعة، انتظر قليلًا.' });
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
    if (vc && !commAutoJoin(vc, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    const idx = Number(body.option);
    if (!Number.isInteger(idx) || !poll.options[idx]) {
      return sendJson(res, 400, { error: 'اختر خيارًا صحيحًا.' });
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
    rec.maxStreak = Math.max(rec.maxStreak || 0, rec.streak);
    rec.lastDay = today; rec.checkins = (rec.checkins || 0) + 1;
    rec.name = me.username; rec.points += 10 + Math.min(20, rec.streak * 2);
    comm.xp[meLower] = rec; commChallengeBump(meLower, me.username, 'checkin'); saveState();
    return sendJson(res, 200, { ok: true, already: false, xp: commXpPublic(meLower, me.username) });
  }
  if (url.pathname === '/api/community/edit') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!isOwner && commBanned(c, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    if (!isOwner && !commIsAnyLeader(c, meLower)) return sendJson(res, 403, { error: 'تعديل المجتمع للقادة والمشرف العام فقط ✏️' });
    const next = {};
    if ('name' in body) {
      const name = cleanText(body.name, 40);
      if (textLen(name) < 3) return sendJson(res, 400, { error: 'اسم المجتمع ٣ أحرف على الأقل.' });
      if (comm.communities.some((x) => x.id !== c.id && lower(x.name) === lower(name))) {
        return sendJson(res, 409, { error: 'يوجد مجتمع بالاسم نفسه.' });
      }
      next.name = name;
    }
    if ('desc' in body) next.desc = cleanText(body.desc, 200);
    if ('welcome' in body) next.welcome = cleanText(body.welcome, 300);
    const icons = ['🌟', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗'];
    if ('icon' in body && icons.includes(body.icon)) next.icon = body.icon;
    if ('cover' in body) {
      if (body.cover && !validCover(body.cover)) {
        return sendJson(res, 400, { error: 'صورة الواجهة كبيرة أو غير مدعومة.' });
      }
      next.cover = cleanCover(body.cover);
    }
    Object.assign(c, next);
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/kick' || url.pathname === '/api/community/ban') {
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const grp = body.groupId ? comm.groups.find((g) => g.id === String(body.groupId) && g.commId === c.id) : null;
    if (body.groupId && !grp) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    if (!isOwner && (commBanned(c, meLower) || commGroupBanned(grp, meLower))) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    const iAmGroupOwner = commIsGroupHost(grp, meLower);
    const myScore = commRankInfo(c, grp, meLower).score;
    const iAmCommunityStaff = commRankInfo(c, null, meLower).score >= 250;
    if (myScore < 200) {
      return sendJson(res, 403, { error: 'الطرد والحظر للقادة والمنسقين ومضيف المجموعة فقط.' });
    }
    const target = commResolveMember(c, body);
    if (!target) return sendJson(res, 400, { error: 'العضو غير موجود في المجتمع.' });
    if (target === lower(OWNER_USERNAME)) {
      return sendJson(res, 400, { error: 'لا تستطيع طرد مالك المنصة 👑' });
    }
    if (!isOwner && target === (c.ownerKey || lower(c.owner))) {
      return sendJson(res, 400, { error: 'لا تستطيع طرد القائد المالك 👑' });
    }
    if (!isOwner && commRankInfo(c, grp, target).score >= myScore) {
      return sendJson(res, 403, { error: 'لا تستطيع طرد رتبة أعلى منك أو برقمك نفسه.' });
    }
    if (grp && body.groupId) {
      // groupId صريح = نطاق القروب بس، حتى لو الفاعل منسق/قائد بالمجتمع
      if (target === grp.ownerKey && !isOwner) {
        return sendJson(res, 400, { error: 'لا تستطيع طرد صاحب المجموعة من مجموعته 🎤' });
      }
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
    // عند الحظر بس: مالك المنصة ياخذ المجتمع/القروبات من المحظور أولًا،
    // حتى ما ترجع ملكيته/عضويته لحالها. الطرد العادي ما ينقل ملكية.
    const isBan = url.pathname.endsWith('/ban');
    if (isBan && target === (c.ownerKey || lower(c.owner))) {
      c.ownerKey = lower(OWNER_USERNAME); c.owner = OWNER_USERNAME;
      if (!c.members.includes(lower(OWNER_USERNAME))) c.members.push(lower(OWNER_USERNAME));
    }
    if (isBan) {
      for (const g of comm.groups) {
        if (g.commId === c.id && g.ownerKey === target) {
          g.ownerKey = lower(OWNER_USERNAME); g.owner = OWNER_USERNAME;
        }
      }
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
  if (url.pathname === '/api/community/unban') {
    // 🔓 فك الحظر: مالك/قادة/منسقون للمجتمع، ومضيف القروب لقروبه
    const c = findComm(body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const grp = body.groupId ? comm.groups.find((g) => g.id === String(body.groupId) && g.commId === c.id) : null;
    if (body.groupId && !grp) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    const targetKey = lower(cleanText(body.username, 24)) ||
      (Array.isArray(grp ? grp.bans : c.bans) ? '' : '');
    const bannedList = grp ? (grp.bans || []) : (c.bans || []);
    const target = bannedList.find((m) => m === targetKey) ||
      bannedList.find((m) => lower(commNameOf(m)) === targetKey);
    if (!target) return sendJson(res, 404, { error: 'هذا العضو ليس محظورًا أصلًا.' });
    if (!isOwner && target === meLower) {
      return sendJson(res, 403, { error: 'لا تستطيع فك حظر نفسك، فاطلب من قائد أو من مالك المنصة.' });
    }
    if (!isOwner && !commIsGlobalMod(meLower) &&
        (commBanned(c, meLower) || commGroupBanned(grp, meLower))) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    const allowed = isOwner || commIsGlobalMod(meLower) ||
      commRankInfo(c, grp, meLower).score >= 200;
    if (!allowed) return sendJson(res, 403, { error: 'فك الحظر للقادة والمنسقين ومضيف المجموعة فقط.' });
    if (grp) grp.bans = (grp.bans || []).filter((m) => m !== target);
    else c.bans = (c.bans || []).filter((m) => m !== target);
    commNotify(target, '🔓', grp
      ? 'فُكّ حظرك من مجموعة «' + grp.name + '»'
      : 'فُكّ حظرك من مجتمع «' + c.name + '»، وتستطيع العودة والانضمام');
    saveState();
    return sendJson(res, 200, { ok: true, scope: grp ? 'group' : 'community',
      community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/group-create') {
    const c = findComm(body.commId || body.id);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!commAutoJoin(c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    const name = cleanText(body.name, 40);
    if (textLen(name) < 2) return sendJson(res, 400, { error: 'اسم المجموعة حرفان على الأقل.' });
    if (comm.groups.some((g) => g.commId === c.id && lower(g.name) === lower(name))) {
      return sendJson(res, 409, { error: 'توجد مجموعة بالاسم نفسه في هذا المجتمع.' });
    }
    const mineHere = comm.groups.filter((g) => g.commId === c.id && g.ownerKey === meLower).length;
    if (!isOwner && mineHere >= 10) {
      return sendJson(res, 400, { error: 'بلغت حد المجموعات في هذا المجتمع (١٠).' });
    }
    if (comm.groups.filter((g) => g.commId === c.id).length >= 100) {
      return sendJson(res, 400, { error: 'بلغ هذا المجتمع حد المجموعات (١٠٠).' });
    }
    if (commRateLimited(meLower, 'group-create', 10, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'مجموعات كثيرة بسرعة، جرّب بعد قليل.' });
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
    if (commBanned(c, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    if (!isOwner && !commIsAnyLeader(c, meLower)) {
      return sendJson(res, 403, { error: 'صورة واجهة المجتمع للقادة والمشرف العام فقط 🖼️' });
    }
    if (body.cover && !validCover(body.cover)) {
      return sendJson(res, 400, { error: 'صورة الواجهة كبيرة أو غير مدعومة.' });
    }
    if (commRateLimited(meLower, 'cover', 20, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'غيّرت الصورة كثيرًا، جرّب بعد قليل.' });
    }
    c.cover = cleanCover(body.cover);
    saveState();
    return sendJson(res, 200, { ok: true, community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/group-host') {
    // صاحب القروب يعيّن مضيف ثاني بقروبه ويشيله؛ المضيف الجديد صلاحياته صلاحيات المضيف بقروبه بس.
    // مالك المنصة يقدر كمان، والمضيف يقدر يشيل نفسه. التكرار على نفس الشخص يزيله.
    const g = comm.groups.find((x) => x.id === String(body.id || body.groupId || ''));
    if (!g) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    const c = findComm(g.commId);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if ((commBanned(c, meLower)) || commGroupBanned(g, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    const target = commResolveMember(c, body);
    if (!target) return sendJson(res, 400, { error: 'يجب أن يكون عضوًا في المجتمع أولًا.' });
    if (target === lower(OWNER_USERNAME)) {
      return sendJson(res, 400, { error: 'مالك المنصة فوق الكل أصلًا 👑' });
    }
    if (target === g.ownerKey) {
      return sendJson(res, 400, { error: 'هذا صاحب المجموعة والمضيف الأول أصلًا 🎤' });
    }
    if (!Array.isArray(g.hosts)) g.hosts = [];
    const removing = g.hosts.includes(target);
    const canAppoint = isOwner || commIsGlobalMod(meLower) || g.ownerKey === meLower;
    if (!canAppoint && !(removing && target === meLower)) {
      return sendJson(res, 403, { error: 'تعيين مضيف المجموعة لصاحب المجموعة أو المشرف العام فقط 🎤' });
    }
    if (removing) {
      g.hosts = g.hosts.filter((m) => m !== target);
    } else {
      if (String(target).startsWith('guest:')) {
        return sendJson(res, 400, { error: 'هذا حساب زائر قديم ولم يعد يستطيع الدخول. يجب أن يسجّل حسابًا وينضم، وبعدها تعيّنه مضيفًا.' });
      }
      if (commBanned(c, target) || commGroupBanned(g, target)) {
        return sendJson(res, 400, { error: 'هذا العضو محظور، ففك حظره أولًا.' });
      }
      if (g.hosts.length >= 20) return sendJson(res, 400, { error: 'بلغت حد مضيفي المجموعة (٢٠).' });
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
        ? 'أُزيلت مضيفيتك من مجموعة «' + g.name + '»'
        : 'أصبحت 🎤 مضيفًا في مجموعة «' + g.name + '» 🎉');
    }
    saveState();
    commVoiceBroadcast(g.id);
    return sendJson(res, 200, { ok: true, removed: removing,
      rankLabel: removing ? '' : '🎤 مضيف',
      group: commGroupPublic(g, meLower), community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/group-transfer') {
    // 🎤 أخذ القروب من صاحبه وإعطاؤه لغيره: مالك المنصة وقائد المجتمع
    // والقادة الثانين والمنسقين، مو بالاسم لحاله.
    const g = comm.groups.find((x) => x.id === String(body.id || body.groupId || ''));
    if (!g) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    const c = findComm(g.commId);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!isOwner && (commBanned(c, meLower) || commGroupBanned(g, meLower))) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    if (!commCanTransferGroup(c, meLower)) {
      return sendJson(res, 403, { error: 'نقل ملكية المجموعة لمالك المنصة وقائد المجتمع والقادة الآخرين والمنسقين فقط 🎤' });
    }
    const target = commResolveMember(c, body);
    if (!target) return sendJson(res, 400, { error: 'يجب أن يكون عضوًا في المجتمع أولًا.' });
    if (target === lower(OWNER_USERNAME)) {
      return sendJson(res, 400, { error: 'مالك المنصة فوق الكل أصلًا 👑' });
    }
    if (target === g.ownerKey) {
      return sendJson(res, 400, { error: 'هذا صاحب المجموعة أصلًا 🎤' });
    }
    if (String(target).startsWith('guest:')) {
      return sendJson(res, 400, { error: 'هذا حساب زائر قديم ولم يعد يستطيع الدخول. يجب أن يسجّل حسابًا وينضم، وبعدها تنقل إليه المجموعة.' });
    }
    if (commBanned(c, target) || commGroupBanned(g, target)) {
      return sendJson(res, 400, { error: 'هذا العضو محظور، ففك حظره أولًا.' });
    }
    const previousOwnerKey = g.ownerKey;
    const previousOwner = g.owner;
    g.hosts = (g.hosts || []).filter((m) => m !== target && m !== previousOwnerKey);
    g.ownerKey = target;
    g.owner = commMemberPublic(c, target).username;
    if (!c.members.includes(target)) c.members.push(target);
    // صلاحية المايك بالصوت تتحدث فورًا: الصاحب الجديد مضيف، والقديم عضو عادي
    for (const peer of commVoicePeers(g.id)) {
      const score = commRankInfo(c, g, peer.key).score;
      if (score >= 200) { peer.canMic = true; peer.approver = true; peer.micRequested = false; }
      else if (peer.key === previousOwnerKey) {
        peer.canMic = false; peer.approver = false; peer.micRequested = false; peer.muted = true;
      }
    }
    if (target !== meLower) {
      commNotify(target, '🎤', 'أصبحت صاحب مجموعة «' + g.name + '» ومضيفه 🎉');
    }
    if (previousOwnerKey && previousOwnerKey !== meLower &&
        !String(previousOwnerKey).startsWith('guest:')) {
      commNotify(previousOwnerKey, 'ℹ️',
        'أُخذت منك مجموعة «' + g.name + '» وأصبح صاحبها «' + g.owner + '»');
    }
    saveState();
    commVoiceBroadcast(g.id);
    return sendJson(res, 200, { ok: true, transferred: true, previousOwner,
      group: commGroupPublic(g, meLower), community: commPublic(c, meLower) });
  }
  if (url.pathname === '/api/community/group-cover') {
    const g = comm.groups.find((x) => x.id === String(body.id || ''));
    if (!g) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    const gc = findComm(g.commId);
    if ((gc && commBanned(gc, meLower)) || commGroupBanned(g, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    if (!isOwner && !commIsGlobalMod(meLower) && !commIsGroupHost(g, meLower)) {
      return sendJson(res, 403, { error: 'صورة واجهة المجموعة للمضيف أو المشرف العام أو مالك المنصة فقط 🖼️' });
    }
    if (body.cover && !validCover(body.cover)) {
      return sendJson(res, 400, { error: 'صورة الواجهة كبيرة أو غير مدعومة.' });
    }
    if (commRateLimited(meLower, 'cover', 20, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'غيّرت الصورة كثيرًا، جرّب بعد قليل.' });
    }
    g.cover = cleanCover(body.cover);
    saveState();
    const c = findComm(g.commId);
    return sendJson(res, 200, { ok: true, group: commGroupPublic(g, meLower),
      community: c ? commPublic(c, meLower) : null });
  }
  if (url.pathname === '/api/community/group-delete') {
    const g = comm.groups.find((x) => x.id === String(body.id || ''));
    if (!g) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    const c = findComm(g.commId);
    if (!isOwner && !commIsGlobalMod(meLower) &&
        ((c && commBanned(c, meLower)) || commGroupBanned(g, meLower))) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    const allowed = isOwner || commIsGlobalMod(meLower) || g.ownerKey === meLower ||
      (c && commRankInfo(c, null, meLower).score >= 250);
    if (!allowed) return sendJson(res, 403, { error: 'حذف المجموعة للمضيف أو القادة والمنسقين فقط.' });
    // 🔒 تسكير مو حذف نهائي: القروب ودردشته ينحفظون بالمسكّرات
    // والمالك يرجّعه من ملفه.
    comm.closed = (comm.closed || []).filter((x) => !(x.kind === 'group' && x.id === g.id));
    comm.closed.push(JSON.parse(JSON.stringify({
      kind: 'group', id: g.id, closedAt: Date.now(), closedBy: me.username,
      commName: c ? c.name : '', group: g, chat: comm.chats[g.id] || [],
      events: (comm.events || []).filter((e) => e.groupId === g.id),
    })));
    if (comm.closed.length > 200) comm.closed = comm.closed.slice(-200);
    comm.groups = comm.groups.filter((x) => x.id !== g.id);
    comm.events = (comm.events || []).filter((e) => e.groupId !== g.id);
    delete comm.chats[g.id]; delete comm.watch[g.id];
    for (const peer of commVoicePeers(g.id)) { try { peer.conn.close(1000, 'group-closed'); } catch (e) {} }
    commVoiceRooms.delete(g.id);
    saveState();
    return sendJson(res, 200, { ok: true, closed: true, community: c ? commPublic(c, meLower) : null });
  }
  if (url.pathname === '/api/community/restore') {
    // 🔓 ترجيع المسكّر: مالك المنصة بس، من قائمة المسكّرات بملفه
    if (!isOwner) return sendJson(res, 403, { error: 'إعادة المغلقة لمالك المنصة فقط 👑' });
    const kind = body.kind === 'group' ? 'group' : 'community';
    const idx = (comm.closed || []).findIndex((x) => x.kind === kind && x.id === String(body.id || ''));
    if (idx < 0) return sendJson(res, 404, { error: 'هذا المغلق غير موجود.' });
    const entry = comm.closed[idx];
    if (kind === 'community') {
      if (findComm(entry.id)) return sendJson(res, 409, { error: 'هذا المجتمع يعمل أصلًا.' });
      if (comm.communities.some((x) => lower(x.name) === lower(entry.community.name))) {
        return sendJson(res, 409, { error: 'يوجد مجتمع يعمل بالاسم نفسه، فغيّر اسمه أو احذفه أولًا قبل الإعادة.' });
      }
      comm.closed.splice(idx, 1);
      comm.communities.push(entry.community);
      for (const g of entry.groups || []) {
        if (!comm.groups.some((x) => x.id === g.id)) comm.groups.push(g);
      }
      for (const pp of entry.posts || []) {
        if (!comm.posts.some((x) => x.id === pp.id)) comm.posts.push(pp);
      }
      for (const pp of entry.polls || []) {
        if (!comm.polls.some((x) => x.id === pp.id)) comm.polls.push(pp);
      }
      for (const [rid, list] of Object.entries(entry.chats || {})) {
        if (Array.isArray(list) && !comm.chats[rid]) comm.chats[rid] = list;
      }
      for (const e of entry.events || []) {
        if (e && e.startsAt > Date.now() && !comm.events.some((x) => x.id === e.id)) comm.events.push(e);
      }
      comm.deletedSeeds = comm.deletedSeeds.filter((x) => x !== lower(entry.id));
      saveState();
      return sendJson(res, 200, { ok: true, restored: true,
        community: commPublic(entry.community, meLower) });
    }
    const parent = findComm(entry.group.commId);
    if (!parent) return sendJson(res, 409, { error: 'مجتمع هذه المجموعة نفسه مغلق، فأعد المجتمع أولًا من المغلقة.' });
    if (comm.groups.some((x) => x.id === entry.id)) {
      return sendJson(res, 409, { error: 'هذه المجموعة تعمل أصلًا.' });
    }
    comm.closed.splice(idx, 1);
    comm.groups.push(entry.group);
    if (Array.isArray(entry.chat) && entry.chat.length && !comm.chats[entry.id]) {
      comm.chats[entry.id] = entry.chat;
    }
    for (const e of entry.events || []) {
      if (e && e.startsAt > Date.now() && !comm.events.some((x) => x.id === e.id)) comm.events.push(e);
    }
    saveState();
    return sendJson(res, 200, { ok: true, restored: true,
      community: commPublic(parent, meLower) });
  }
  if (url.pathname === '/api/community/closed-delete') {
    // 🗑️ حذف نهائي من المسكّرات: مالك المنصة بس وبقراره الصريح
    if (!isOwner) return sendJson(res, 403, { error: 'الحذف النهائي من المغلقة لمالك المنصة فقط 👑' });
    const kind = body.kind === 'group' ? 'group' : 'community';
    const before = (comm.closed || []).length;
    comm.closed = (comm.closed || []).filter((x) => !(x.kind === kind && x.id === String(body.id || '')));
    if (comm.closed.length === before) return sendJson(res, 404, { error: 'هذا المغلق غير موجود.' });
    saveState();
    return sendJson(res, 200, { ok: true, deleted: true });
  }
  if (url.pathname === '/api/community/presence') {
    // وضع المخفي: حفظ إخفاء حالة الاتصال عن الآخرين
    const hide = Boolean(body.hideOnline);
    if (!setPresenceHidden(meLower, hide)) return needLogin();
    return sendJson(res, 200, { ok: true, hideOnline: hide,
      onlineMembers: commOnlineMembers(),
      message: hide ? 'فعّلت وضع المخفي: لا يظهر أنك متصل الآن للآخرين 🙈' : 'أوقفت وضع المخفي: تظهر متصلًا الآن كالمعتاد 🟢' });
  }
  if (url.pathname === '/api/community/handle') {
    // 🔒 النك نيم ثابت بعد الدخول: العضو ما يقدر يغيّره أبدًا (مالك المنصة بس يقدر يغيّر نك نيمه)
    if (!isOwner) {
      return sendJson(res, 403, { error: 'اسم المستخدم ثابت ولا يتغير بعد الدخول 🔒' });
    }
    const wanted = lower(String(body.handle || '').trim().replace(/^@+/, ''));
    if (!validHandle(wanted)) {
      return sendJson(res, 400, { error: 'اسم المستخدم من ٣ إلى ٢٤: حروف إنجليزية صغيرة وأرقام و _ و . فقط، مثل @gjkl509' });
    }
    if (RESERVED_HANDLES.has(wanted) || (!isOwner && wanted === lower(OWNER_USERNAME))) {
      return sendJson(res, 403, { error: 'اسم المستخدم هذا محجوز، فاختر غيره.' });
    }
    if (handleTaken(wanted, meLower)) {
      return sendJson(res, 409, { error: 'اسم المستخدم هذا مأخوذ من شخص آخر، فلكل شخص اسم مستخدم واحد فريد. اختر غيره.' });
    }
    if (isOwner) state.ownerHandle = wanted;
    else {
      const account = userRecord(meLower);
      if (!account) return needLogin();
      account.handle = wanted;
    }
    saveState();
    return sendJson(res, 200, { ok: true, handle: wanted, message: 'أصبح اسم المستخدم الخاص بك @' + wanted + ' ✅' });
  }
  if (url.pathname === '/api/community/frame') {
    // 👑 المالك يقدر يعطي إطار لأي عضو مجانًا من ملفه، ويلبسه فورًا
    if (body.action === 'give' || body.toUsername) {
      if (!isOwner) return sendJson(res, 403, { error: 'إعطاء الإطارات مجانًا للمالك فقط 👑' });
      const frame = FRAME_CATALOG.find((f) => f.id === String(body.frameId || ''));
      if (!frame) return sendJson(res, 400, { error: 'الإطار غير موجود.' });
      const target = userRecord(cleanText(body.toUsername, 64));
      if (!target) return sendJson(res, 404, { error: 'هذا الشخص ليس عنده حساب مسجل، والإطارات للحسابات المسجلة فقط.' });
      ensureUserFields(target);
      if (!target.ownedFrames.includes(frame.id)) target.ownedFrames.push(frame.id);
      target.frame = frame.id;
      commNotify(lower(target.username), '🖼️', 'المالك أعطاك إطار ' + frame.icon + ' ' + frame.name + ' مجانًا 👑');
      audit(me.username, 'frame.given', { frameId: frame.id, to: target.username });
      saveState();
      return sendJson(res, 200, { ok: true, balance: 0, frame: frame.id,
        toUsername: target.username,
        message: '🖼️ أعطيت ' + target.username + ' إطار ' + frame.icon + ' ' + frame.name + ' مجانًا وارتداه فورًا 👑' });
    }
    const result = body.action === 'equip'
      ? equipFrameFor(me.username, body.frameId, isOwner)
      : buyFrameFor(me.username, body.frameId, isOwner);
    if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
    return sendJson(res, 200, result);
  }
  if (url.pathname === '/api/community/bubble') {
    // 👑 المالك يقدر يعطي فقاعة محادثة لأي عضو مجانًا من ملفه، ويلبسها فورًا
    if (body.action === 'give' || body.toUsername) {
      if (!isOwner) return sendJson(res, 403, { error: 'إعطاء الفقاعات مجانًا للمالك فقط 👑' });
      const bubble = BUBBLE_CATALOG.find((b) => b.id === String(body.bubbleId || ''));
      if (!bubble) return sendJson(res, 400, { error: 'الفقاعة غير موجودة.' });
      const target = userRecord(cleanText(body.toUsername, 64));
      if (!target) return sendJson(res, 404, { error: 'هذا الشخص ليس عنده حساب مسجل، والفقاعات للحسابات المسجلة فقط.' });
      ensureUserFields(target);
      if (!target.ownedBubbles.includes(bubble.id)) target.ownedBubbles.push(bubble.id);
      target.bubble = bubble.id;
      commNotify(lower(target.username), '💬', 'المالك أعطاك فقاعة ' + bubble.icon + ' ' + bubble.name + ' مجانًا 👑');
      audit(me.username, 'bubble.given', { bubbleId: bubble.id, to: target.username });
      saveState();
      return sendJson(res, 200, { ok: true, balance: 0, bubble: bubble.id,
        toUsername: target.username,
        message: '💬 أعطيت ' + target.username + ' فقاعة ' + bubble.icon + ' ' + bubble.name + ' مجانًا وارتداها فورًا 👑' });
    }
    const result = body.action === 'equip'
      ? equipBubbleFor(me.username, body.bubbleId, isOwner)
      : buyBubbleFor(me.username, body.bubbleId, isOwner);
    if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
    return sendJson(res, 200, result);
  }
  if (url.pathname === '/api/community/sticker') {
    // 🎨 ملصقات متحركة: شراء جاهز، شراء ميزة الصناعة مرة وحدة، صناعة خاصة،
    // حذف خاص، والمالك يعطي ملصقًا أو الميزة مجانًا لعضو من ملفه
    if (body.action === 'give' || body.action === 'giveMaker') {
      if (!isOwner) return sendJson(res, 403, { error: 'إعطاء الملصقات مجانًا للمالك فقط 👑' });
      const target = userRecord(cleanText(body.toUsername, 64));
      if (!target) return sendJson(res, 404, { error: 'هذا الشخص ليس عنده حساب مسجل، والملصقات للحسابات المسجلة فقط.' });
      ensureUserFields(target);
      if (body.action === 'giveMaker') {
        target.stickerMaker = true;
        commNotify(lower(target.username), '🎨', 'المالك أعطاك ميزة صناعة الملصقات مجانًا 👑 اصنع ملصقاتك من ملفك');
        audit(me.username, 'stickerMaker.given', { to: target.username });
        saveState();
        return sendJson(res, 200, { ok: true, balance: 0, stickerMaker: true,
          toUsername: target.username,
          message: '🎨 أعطيت ' + target.username + ' ميزة صناعة الملصقات مجانًا 👑' });
      }
      const sticker = STICKER_CATALOG.find((x) => x.id === String(body.stickerId || ''));
      if (!sticker) return sendJson(res, 400, { error: 'الملصق غير موجود.' });
      if (!target.ownedStickers.includes(sticker.id)) target.ownedStickers.push(sticker.id);
      commNotify(lower(target.username), '🎨', 'المالك أعطاك ملصق ' + sticker.icon + ' ' + sticker.name + ' مجانًا 👑');
      audit(me.username, 'sticker.given', { stickerId: sticker.id, to: target.username });
      saveState();
      return sendJson(res, 200, { ok: true, balance: 0, sticker: sticker.id,
        toUsername: target.username,
        message: '🎨 أعطيت ' + target.username + ' ملصق ' + sticker.icon + ' ' + sticker.name + ' مجانًا 👑' });
    }
    let result;
    if (body.action === 'buyMaker') result = buyStickerMakerFor(me.username, isOwner);
    else if (body.action === 'create') result = createCustomStickerFor(me.username, body, isOwner);
    else if (body.action === 'delete') result = deleteCustomStickerFor(me.username, body.stickerId, isOwner);
    else result = buyStickerFor(me.username, body.stickerId, isOwner);
    if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
    return sendJson(res, 200, result);
  }
  if (url.pathname === '/api/community/gift') {
    const room = resolveRoom(body.commId);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (!commAutoJoin(room.c, me, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع.' });
    if (commGroupBanned(room.group, meLower)) return sendJson(res, 403, { error: 'أنت محظور من هذه المجموعة 🚫' });
    const gift = state.commerce.settings.gifts.find((g) => g.id === String(body.giftId || ''));
    if (!gift) return sendJson(res, 400, { error: 'الهدية غير موجودة.' });
    const toName = cleanText(body.toUsername, 64);
    if (!toName || lower(toName) === lower(me.username)) return sendJson(res, 400, { error: 'اختر شخصًا غيرك تهديه.' });
    const recipient = userRecord(toName);
    // المالك يقدر يهدي أي شخص بالقروب مجانًا، حتى عضو زائر قديم باسمه:
    // الهدية توصل إعلانًا بالدردشة وإشعارًا، بلا عملات تنخصم منه أو تنضاف للمستلم.
    let recipientKey = recipient ? lower(recipient.username)
      : (lower(toName) === lower(OWNER_USERNAME) ? lower(OWNER_USERNAME) : '');
    if (!recipient && lower(toName) !== lower(OWNER_USERNAME)) {
      if (isOwner) {
        recipientKey = (room.c.members || [])
          .find((m) => lower(commNameOf(m)) === lower(toName)) || '';
        if (!recipientKey) {
          return sendJson(res, 404, { error: 'اختر شخصًا من أعضاء المجموعة لتهديه 🎁' });
        }
      } else {
        return sendJson(res, 404, { error: 'هذا الشخص ليس عنده حساب مسجل، والهدايا للحسابات المسجلة فقط.' });
      }
    }
    // الهدية ما توصل محظورًا عامًا ولا غير عضو بهالمجتمع (مالك المنصة مستثنى)
    if (recipientKey && recipientKey !== lower(OWNER_USERNAME)) {
      if (state.globalBans[recipientKey]) {
        return sendJson(res, 403, { error: 'هذا الشخص محظور من المنصة، فلا تصله هدايا.' });
      }
      if (!room.c.members.includes(recipientKey)) {
        return sendJson(res, 403, { error: 'الهدية لأعضاء هذا المجتمع فقط 🎁 اختر عضوًا منه.' });
      }
      if (commBanned(room.c, recipientKey) || commGroupBanned(room.group, recipientKey)) {
        return sendJson(res, 403, { error: 'هذا الشخص محظور من هذا المجتمع أو هذه المجموعة، فلا تصله هدايا هنا.' });
      }
    }
    const sender = userRecord(me.username);
    const cost = isOwner ? 0 : Math.max(0, Math.floor(gift.cost || 0));
    if ((!sender && cost > 0) || (sender && Math.floor(sender.coins || 0) < cost)) {
      return sendJson(res, 402, { error: `رصيدك غير كافٍ: الهدية ${cost} عملة ورصيدك ${sender ? Math.floor(sender.coins || 0) : 0}. اشترِ عملات من ملفك 🎁` });
    }
    if (sender) { sender.coins = Math.floor(sender.coins) - cost; ensureUserFields(sender).stats.giftsSent += 1; }
    const recipientCoins = recipient ? Math.floor(cost / 2) : 0;
    if (recipient) {
      ensureUserFields(recipient).stats.giftsReceived += 1;
      recipient.coins = Math.max(0, Math.floor(recipient.coins || 0)) + recipientCoins;
    }
    if (!comm.chats[room.roomId]) comm.chats[room.roomId] = [];
    const giftMsg = { id: newId(), author: me.username, authorKey: meLower,
      text: `🎁 ${me.username} أهدى ${gift.icon} ${gift.name} إلى ${toName}`, at: Date.now(), likes: [],
      giftId: gift.id, giftIcon: gift.icon, giftName: gift.name, giftTo: toName,
      giftAnimated: gift.animated || '' };
    comm.chats[room.roomId].push(giftMsg);
    if (comm.chats[room.roomId].length > 300) comm.chats[room.roomId] = comm.chats[room.roomId].slice(-300);
    addTransaction({ type: 'gift_sent', username: me.username, toUsername: toName,
      giftId: gift.id, coins: -cost, balance: sender ? sender.coins : 0, where: 'community' });
    if (recipientKey) commNotify(recipientKey, '🎁', me.username + ' أهداك ' + gift.icon + ' ' + gift.name +
      (recipientCoins > 0
        ? '، ووصلك ' + recipientCoins + ' عملة من الهدية 🪙 تُضاف إلى رصيدك (أصبح ' +
          Math.floor(recipient.coins || 0) + ') وتستطيع الشراء بها هدايا وإطارات وفقاعات وملصقات'
        : ''));
    if (recipient) addTransaction({ type: 'gift_received', username: recipient.username,
      fromUsername: me.username, giftId: gift.id, coins: recipientCoins, balance: recipient.coins, where: 'community' });
    audit(me.username, 'gift.sent', { giftId: gift.id, to: toName, cost, where: 'community' });
    saveState();
    return sendJson(res, 200, { ok: true, balance: sender ? sender.coins : 0,
      messageId: giftMsg.id, toUsername: toName,
      gift: { id: gift.id, name: gift.name, icon: gift.icon, animated: gift.animated || '' },
      message: `🎁 وصلت ${gift.icon} ${gift.name} إلى ${toName}` });
  }
  if (url.pathname === '/api/community/dm-gift') {
    // 🎁 هدية بالخاص: كل عضو وكل مشرف (قائد/منسق/مضيف/مشرف عام) يهدي بعملاته
    // مثل العضو، مو مجانًا (المجاني لصاحب المنصة بس)، ومو بيع ولا تفعيل طلبات.
    const gift = state.commerce.settings.gifts.find((g) => g.id === String(body.giftId || ''));
    if (!gift) return sendJson(res, 400, { error: 'الهدية غير موجودة.' });
    let thread = null; let targetKey = '';
    if (body.threadId && comm.dms[String(body.threadId)]) {
      thread = comm.dms[String(body.threadId)];
      if (thread.a !== meLower && thread.b !== meLower) {
        return sendJson(res, 403, { error: 'هذه المحادثة ليست لك.' });
      }
      targetKey = thread.a === meLower ? thread.b : thread.a;
    } else {
      targetKey = commResolvePerson(body.ref, body.username);
      if (!targetKey) return sendJson(res, 404, { error: 'الشخص غير موجود.' });
    }
    if (targetKey === LIYAN_KEY) {
      return sendJson(res, 400, { error: 'ليان هي التي تعطي هدايا الشكر للمشترين 🎁 إن أردت هديتك منها فاطلبها منها.' });
    }
    if (targetKey === meLower) return sendJson(res, 400, { error: 'اختر شخصًا غيرك تهديه.' });
    if (!commAreFriends(meLower, targetKey)) {
      return sendJson(res, 403, { error: 'الهدية على الخاص بين الأصدقاء فقط 🤝 أو أرسلها إليه في مجموعة من زر 🎁.' });
    }
    if (commDmBlocked(meLower, targetKey)) {
      return sendJson(res, 403, { error: '🚫 المراسلة محظورة بينكما.' });
    }
    if (state.globalBans[targetKey]) {
      return sendJson(res, 403, { error: 'هذا الشخص محظور من المنصة، فلا تصله هدايا.' });
    }
    if (commRateLimited(meLower, 'dm-gift', 30, 60000)) {
      return sendJson(res, 429, { error: 'هدايا كثيرة بسرعة، انتظر قليلًا 🎁' });
    }
    const recipient = userRecord(targetKey);
    const toName = recipient ? recipient.username : commNameOf(targetKey);
    const sender = userRecord(me.username);
    const cost = isOwner ? 0 : Math.max(0, Math.floor(gift.cost || 0));
    if ((!sender && cost > 0) || (sender && Math.floor(sender.coins || 0) < cost)) {
      return sendJson(res, 402, { error: `رصيدك غير كافٍ: الهدية ${cost} عملة ورصيدك ${sender ? Math.floor(sender.coins || 0) : 0}. اشترِ عملات من ملفك 🎁` });
    }
    if (sender) { sender.coins = Math.floor(sender.coins) - cost; ensureUserFields(sender).stats.giftsSent += 1; }
    const recipientCoins = recipient ? Math.floor(cost / 2) : 0;
    if (recipient) {
      ensureUserFields(recipient).stats.giftsReceived += 1;
      recipient.coins = Math.max(0, Math.floor(recipient.coins || 0)) + recipientCoins;
    }
    if (!thread) thread = commDmGet(meLower, targetKey, true);
    const msg = { id: crypto.randomBytes(8).toString('hex'), fromKey: meLower,
      author: me.username, text: `🎁 ${me.username} أهدى ${gift.icon} ${gift.name} إلى ${toName}`,
      at: Date.now(), sticker: null };
    thread.messages.push(msg);
    thread.messages = thread.messages.slice(-200);
    thread.updatedAt = msg.at;
    thread.read = thread.read || {}; thread.read[meLower] = msg.at;
    commNotify(targetKey, '🎁', me.username + ' أهداك ' + gift.icon + ' ' + gift.name + ' على الخاص' +
      (recipientCoins > 0
        ? '، ووصلك ' + recipientCoins + ' عملة من الهدية 🪙 تُضاف إلى رصيدك (أصبح ' +
          Math.floor(recipient.coins || 0) + ') وتستطيع الشراء بها هدايا وإطارات وفقاعات وملصقات'
        : ''));
    addTransaction({ type: 'gift_sent', username: me.username, toUsername: toName,
      giftId: gift.id, coins: -cost, balance: sender ? sender.coins : 0, where: 'dm' });
    if (recipient) addTransaction({ type: 'gift_received', username: recipient.username,
      fromUsername: me.username, giftId: gift.id, coins: recipientCoins, balance: recipient.coins, where: 'dm' });
    audit(me.username, 'gift.sent', { giftId: gift.id, to: toName, cost, where: 'dm' });
    saveState();
    return sendJson(res, 200, { ok: true, balance: sender ? sender.coins : 0,
      thread: commDmPublic(thread, meLower), messageId: msg.id, toUsername: toName,
      gift: { id: gift.id, name: gift.name, icon: gift.icon, animated: gift.animated || '' },
      message: `🎁 وصلت ${gift.icon} ${gift.name} إلى ${toName}` });
  }
  if (url.pathname === '/api/community/send-coins') {
    // 🪙 إرسال عملات: العضو/المشرف يحوّل من رصيده، وصاحب المنصة يعطي أي حدا.
    // حدود ضد الغلط، بلا سالب وبلا تحويل للنفس، وسجل وإشعار للمستلم.
    const amount = Math.floor(Number(body.amount));
    const maxAmount = isOwner ? 100000 : 5000;
    if (!Number.isFinite(amount) || amount < 1 || amount > maxAmount) {
      return sendJson(res, 400, { error: 'اكتب مبلغ عملات صحيح من ١ إلى ' + maxAmount + ' 🪙' });
    }
    let targetKey = '';
    if (body.threadId && comm.dms[String(body.threadId)]) {
      const thread = comm.dms[String(body.threadId)];
      if (thread.a !== meLower && thread.b !== meLower) {
        return sendJson(res, 403, { error: 'هذه المحادثة ليست لك.' });
      }
      targetKey = thread.a === meLower ? thread.b : thread.a;
    } else {
      targetKey = commResolvePerson(body.ref, body.toUsername || body.username);
    }
    if (!targetKey || targetKey === LIYAN_KEY) {
      return sendJson(res, 404, { error: 'اختر عضوًا مسجلًا لترسل له عملات 🪙' });
    }
    if (targetKey === meLower) return sendJson(res, 400, { error: 'لا تستطيع إرسال عملات إلى نفسك 🪙' });
    if (targetKey === lower(OWNER_USERNAME)) {
      return sendJson(res, 400, { error: 'صاحب المنصة لا يحتاج إلى عملات 👑 أرسلها إلى عضو آخر.' });
    }
    const recipient = userRecord(targetKey);
    if (!recipient) return sendJson(res, 404, { error: 'هذا الشخص ليس عنده حساب مسجل، والعملات للحسابات المسجلة فقط 🪙' });
    if (state.globalBans[targetKey]) {
      return sendJson(res, 403, { error: 'هذا الشخص محظور من المنصة، فلا تصله عملات.' });
    }
    if (commRateLimited(meLower, 'send-coins', 20, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'أرسلت عملات كثيرة في هذه الساعة 🪙 انتظر قليلًا ثم تابع.' });
    }
    const sender = userRecord(me.username);
    if (!isOwner) {
      if (!sender || Math.floor(sender.coins || 0) < amount) {
        return sendJson(res, 402, { error: `رصيدك غير كافٍ: تريد إرسال ${amount} عملة ورصيدك ${sender ? Math.floor(sender.coins || 0) : 0} 🪙` });
      }
      sender.coins = Math.floor(sender.coins) - amount;
    }
    ensureUserFields(recipient);
    recipient.coins = Math.max(0, Math.floor(recipient.coins || 0)) + amount;
    commNotify(targetKey, '🪙', 'وصلك ' + amount + ' عملة من ' + me.username +
      ' 🪙 أصبح رصيدك ' + recipient.coins + ' عملة، وتستطيع الشراء بها هدايا وإطارات وفقاعات وملصقات');
    addTransaction({ type: isOwner ? 'coins_granted' : 'coins_sent', username: me.username,
      toUsername: recipient.username, coins: isOwner ? 0 : -amount,
      balance: sender ? sender.coins : 0, where: 'community' });
    addTransaction({ type: 'coins_received', username: recipient.username,
      fromUsername: me.username, coins: amount, balance: recipient.coins, where: 'community' });
    audit(me.username, isOwner ? 'coins.granted' : 'coins.sent',
      { to: recipient.username, amount });
    saveState();
    return sendJson(res, 200, { ok: true, balance: sender ? sender.coins : 0,
      toUsername: recipient.username, amount,
      message: '🪙 وصلت ' + amount + ' عملة إلى ' + recipient.username });
  }
  if (url.pathname === '/api/community/order-action') {
    if (!isOwner) return sendJson(res, 403, { error: 'تفعيل الطلبات للمالك فقط 👑' });
    const orderId = String(body.orderId || '');
    const order = Object.prototype.hasOwnProperty.call(state.commerce.orders, orderId)
      ? state.commerce.orders[orderId] : null;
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
    // ليان: تحكي طبيعي، وإذا المشكلة بقروب معين بتروحله وترجع تخبر الطالب
    const text = cleanText(body.text, 500);
    if (!text) return sendJson(res, 400, { error: 'حدّثني بما يشغل بالك 🌟' });
    if (commRateLimited(meLower, 'ai', 30, 60 * 1000)) {
      return sendJson(res, 429, { error: 'تمهّل عليّ قليلًا 🌟 رسائلك كثيرة بسرعة، انتظر لحظة ثم عد وحدّثني.' });
    }
    // صاحب المنصة: خاصها مفتوح إله دائمًا وترد فورًا وتنفذ أوامره بصلاحياتها، حتى وهي موقوفة عالأعضاء
    if (isOwner) {
      const own = liyanOwnerReply(me.username, text);
      if (own) {
        return sendJson(res, 200, { ok: true, reply: own.reply, topic: 'liyan-owner',
          visit: null, liyanStatus: liyanStatusPublic(), liyanPerms: liyanPermsPublic(),
          suggestions: COMM_AI_SUGGESTIONS });
      }
    }
    if (!liyanCan('replies')) {
      return sendJson(res, 200, { ok: true, reply: isOwner
        ? 'أنا موقوفة منك الآن يا يونس ⏸️ لكن رسائلي الخاصة مفتوحة لك دائمًا: قل لي «أعيدي صلاحياتك» وسأعود إلى العمل فورًا.'
        : LIYAN_PAUSED_TEXT, topic: 'liyan-paused',
        visit: null, liyanStatus: liyanStatusPublic(), suggestions: COMM_AI_SUGGESTIONS });
    }
    if (!isOwner) {
      const guard = liyanNonOwnerCommandReply(text);
      if (guard) {
        return sendJson(res, 200, { ok: true, reply: guard, topic: 'liyan-owner-only',
          visit: null, liyanStatus: liyanStatusPublic(), suggestions: COMM_AI_SUGGESTIONS });
      }
    }
    const history = Array.isArray(body.history) ? body.history.slice(-24) : [];
    const payCall = liyanPaymentReply(me.username, text);
    if (payCall) {
      return sendJson(res, 200, { ok: true, reply: payCall.reply, topic: 'liyan-payment',
        suggestions: COMM_AI_SUGGESTIONS });
    }
    if (!isLiyanGiftRequest(text)) {
      const visitCall = liyanMaybeVisit(me.username, isOwner, text, 'help', body.contextRoomId);
      if (visitCall && visitCall.handled) {
        return sendJson(res, 200, { ok: true, reply: visitCall.reply, topic: 'liyan-visit',
          visit: visitCall.visit || null, liyanStatus: liyanStatusPublic(),
          suggestions: COMM_AI_SUGGESTIONS });
      }
    }
    if (isLiyanGiftRequest(text)) {
      const claim = liyanGiftClaim(me.username);
      return sendJson(res, 200, { ok: claim.ok, reply: claim.reply, topic: 'liyan-gift',
        gift: claim.gift || null, suggestions: COMM_AI_SUGGESTIONS });
    }
    let r;
    if (AI_API_KEY) {
      try { r = await commAiExternal(text, me, history); }
      catch (err) { r = commAiReply(text, me, history); }
    } else {
      r = commAiReply(text, me, history);
    }
    return sendJson(res, 200, { ok: true, reply: r.reply, topic: r.topic,
      suggestions: r.suggestions || COMM_AI_SUGGESTIONS });
  }
  if (url.pathname === '/api/community/complaint') {
    // 🛟 شكوى من غرفة المساعدة (ليان) توصل صاحب المنصة
    const text = cleanText(body.text, 500);
    if (!liyanCan('replies')) return sendJson(res, 403, { error: LIYAN_PAUSED_TEXT });
    if (!text || text.length < 3) return sendJson(res, 400, { error: 'حدّثني عن مشكلتك أولًا بجملة واضحة، ثم سأوصلها 🌟' });
    if (commRateLimited(meLower, 'complaint', 3, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'رفعت شكاوى كثيرة في هذه الساعة 🌟 انتظرني قليلًا، فالتي رفعتها أتابعها.' });
    }
    const complaint = liyanComplaintCreate(me.username, text);
    return sendJson(res, 201, { ok: true, complaint,
      message: 'حسنًا، أوصلتها إلى صاحب المنصة بنفسي 📨 وحين تُحل سيصلك إشعار، وأنا أتابعها معك.' });
  }
  if (url.pathname === '/api/community/complaint-resolve') {
    if (!isOwner) return sendJson(res, 403, { error: 'حل الشكاوى لصاحب المنصة فقط 👑' });
    const complaint = (comm.complaints || []).find((x) => x.id === String(body.id || ''));
    if (!complaint) return sendJson(res, 404, { error: 'الشكوى غير موجودة.' });
    if (complaint.status !== 'resolved') {
      complaint.status = 'resolved'; complaint.resolvedAt = Date.now();
      commNotify(complaint.byKey, '✅', 'حُلّت شكواك 🌟 شكرًا لأنك حدثتني عنها، وأنا هنا إن احتجت إلى شيء آخر');
      saveState();
    }
    return sendJson(res, 200, { ok: true, complaint });
  }
  if (url.pathname === '/api/community/liyan-gift') {
    // 🎁 طلب هدية من ليان: بس بإثبات شراء مفعّل، مرة وحدة لكل طلب
    if (commRateLimited(meLower, 'liyan-gift', 10, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'طلبات هدية كثيرة بسرعة، انتظر قليلًا 🎁' });
    }
    const claim = liyanGiftClaim(me.username);
    if (!claim.ok) return sendJson(res, claim.status, { error: claim.reply });
    return sendJson(res, 200, { ok: true, gift: claim.gift, message: claim.reply });
  }
  if (url.pathname === '/api/community/liyan-gifts-toggle') {
    if (!isOwner) return sendJson(res, 403, { error: 'تشغيل هدايا ليان وإيقافها لصاحب المنصة فقط 👑' });
    const perms = liyanPermsOf();
    perms.gifts = body.enabled !== false;
    comm.liyanGiftsEnabled = perms.gifts;
    audit(me.username, 'liyan.gifts-toggle', { enabled: perms.gifts });
    saveState();
    return sendJson(res, 200, { ok: true, liyanGiftsEnabled: perms.gifts, liyanPerms: liyanPermsPublic(),
      message: perms.gifts ? '🎁 هدايا ليان مفعّلة' : '🎁 هدايا ليان موقوفة' });
  }
  if (url.pathname === '/api/community/liyan-perms') {
    // ✨ صاحب المنصة يوقف/يرجع صلاحيات ليان بأي وقت، كلها أو كل وحدة لحالها
    if (!isOwner) return sendJson(res, 403, { error: 'صلاحيات ليان يبدّلها صاحب المنصة فقط 👑' });
    const perms = liyanPermsOf();
    for (const k of ['enabled', 'gifts', 'visits', 'replies']) {
      if (body[k] !== undefined) perms[k] = body[k] !== false;
    }
    comm.liyanGiftsEnabled = perms.gifts;
    if (!perms.enabled || !perms.visits) liyanStopVisits();
    audit(me.username, 'liyan.perms', { ...perms });
    saveState();
    return sendJson(res, 200, { ok: true, liyanPerms: liyanPermsPublic(),
      liyanGiftsEnabled: perms.gifts, liyanStatus: liyanStatusPublic(),
      message: !perms.enabled ? '⏸️ أوقفت صلاحيات ليان'
        : '▶️ صلاحيات ليان مفعّلة' });
  }
  if (url.pathname === '/api/community/paypal-email') {
    // 💳 حساب الدفع يغيّره صاحب المنصة بس من ملفه، وما ينعرض عامًا
    if (!isOwner) return sendJson(res, 403, { error: 'حساب الدفع يغيّره صاحب المنصة فقط 👑' });
    const email = cleanText(body.email, 200);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { error: 'اكتب بريد حساب الدفع الإلكتروني بصورة صحيحة.' });
    }
    state.commerce.settings.paypalEmail = email;
    audit(me.username, 'commerce.paypal_email_updated', {});
    saveState();
    return sendJson(res, 200, { ok: true, paypalEmail: email,
      message: email ? '💳 حُفظ حساب الدفع، وليان تعطيه للأعضاء على الخاص فقط' : '💳 أُزيل حساب الدفع' });
  }
  if (url.pathname === '/api/community/chat-react') {
    const room = resolveRoom(body.commId);
    if (!room) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    if (commBanned(room.c, meLower) || commGroupBanned(room.group, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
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
      return sendJson(res, 429, { error: 'بلاغات كثيرة، انتظر قليلًا.' });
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
      return sendJson(res, 400, { error: 'لم يصلنا موقع تقريبي صحيح.' });
    }
    if (commRateLimited(meLower, 'nearby', 30, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'تمهّل، وجرّب بعد قليل.' });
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
      .filter(([k]) => k !== meLower && !k.startsWith('guest:'))
      .map(([k, v]) => ({ k, v, km: distKm(mine, v) }))
      .filter((x) => x.km <= 50)
      .sort((a, b) => a.km - b.km).slice(0, 50)
      .map(({ k, v, km }) => ({
        username: v.username || k, avatar: avatarOf(k), frame: frameOf(k), isGuest: Boolean(v.isGuest),
        isOwner: k === lower(OWNER_USERNAME), band: band(km),
        followedByMe: (comm.follows[k] || []).includes(meLower),
        canFollow: true,
      }));
    return sendJson(res, 200, { ok: true, enabled: true, people });
  }
  if (url.pathname === '/api/community/dm') {
    let sticker = null;
    if (body.stickerId) {
      const resolved = resolveStickerForSend(me.username, body.stickerId, isOwner);
      if (!resolved.ok) return sendJson(res, resolved.status || 403, { error: resolved.error });
      sticker = resolved.sticker;
    }
    const audio = (typeof body.audio === 'string' && body.audio.length < 900000 &&
      /^data:audio\/[a-z0-9.+-]+;base64,[a-zA-Z0-9+/=]+$/.test(body.audio)) ? body.audio : '';
    const text = sticker ? '🎨 ملصق: ' + sticker.name : (audio ? '🎙️ رسالة صوتية' : cleanText(body.text, 500));
    if (!text) return sendJson(res, 400, { error: 'اكتب رسالتك.' });
    let thread = null; let targetKey = '';
    if (body.liyan === true || String(body.threadId || '') === commDmThreadId(meLower, LIYAN_KEY)) {
      targetKey = LIYAN_KEY; // 💬 خاص ليان مفتوح على طول بلا صداقة
    } else if (body.threadId && comm.dms[String(body.threadId)]) {
      thread = comm.dms[String(body.threadId)];
      if (thread.a !== meLower && thread.b !== meLower) {
        return sendJson(res, 403, { error: 'هذه المحادثة ليست لك.' });
      }
      targetKey = thread.a === meLower ? thread.b : thread.a;
    } else {
      targetKey = commResolvePerson(body.ref, body.username);
      if (!targetKey) return sendJson(res, 404, { error: 'الشخص غير موجود.' });
      if (targetKey === meLower) return sendJson(res, 400, { error: 'لا تستطيع مراسلة نفسك.' });
    }
    const toLiyan = targetKey === LIYAN_KEY;
    if (!toLiyan && !commAreFriends(meLower, targetKey)) {
      return sendJson(res, 403, { error: 'المراسلة الخاصة بين الأصدقاء فقط 🤝 اطلب صداقته أولًا، وحين يقبل تستطيعان التراسل على الخاص.', notFriend: true });
    }
    if (!toLiyan && commDmBlocked(meLower, targetKey)) {
      return sendJson(res, 403, { error: '🚫 المراسلة محظورة بينكما.' });
    }
    if (commRateLimited(meLower, 'dm', 30, 60000)) {
      return sendJson(res, 429, { error: 'رسائل كثيرة بسرعة، انتظر قليلًا.' });
    }
    if (!thread) thread = commDmGet(meLower, targetKey, true);
    const msg = { id: crypto.randomBytes(8).toString('hex'), fromKey: meLower,
      author: me.username, text, at: Date.now(), sticker, audio: audio || undefined };
    thread.messages.push(msg);
    thread.messages = thread.messages.slice(-200);
    if (!toLiyan) commNotify(targetKey, '💬', me.username + (sticker ? ' أرسل لك ملصقًا 🎨' : ' أرسل لك رسالة خاصة'));
    thread.updatedAt = msg.at;
    thread.read = thread.read || {}; thread.read[meLower] = msg.at;
    let liyanReply = null;
    const ownerCall = toLiyan && isOwner && !sticker ? liyanOwnerReply(me.username, text) : null;
    if (ownerCall) {
      liyanReply = { id: crypto.randomBytes(8).toString('hex'), fromKey: LIYAN_KEY,
        author: 'ليان', text: cleanText(ownerCall.reply, 2000) || ownerCall.reply, at: Date.now() + 1, sticker: null };
      thread.messages.push(liyanReply);
      thread.messages = thread.messages.slice(-200);
      thread.updatedAt = liyanReply.at;
      thread.read[meLower] = liyanReply.at;
    } else if (toLiyan && !liyanCan('replies')) {
      liyanReply = { id: crypto.randomBytes(8).toString('hex'), fromKey: LIYAN_KEY,
        author: 'ليان', text: isOwner
          ? 'أنا موقوفة منك الآن يا يونس ⏸️ لكن رسائلي الخاصة مفتوحة لك دائمًا: قل لي «أعيدي صلاحياتك» وسأعود إلى العمل فورًا.'
          : LIYAN_PAUSED_TEXT, at: Date.now() + 1, sticker: null };
      thread.messages.push(liyanReply);
      thread.messages = thread.messages.slice(-200);
      thread.updatedAt = liyanReply.at;
      thread.read[meLower] = liyanReply.at;
    } else if (toLiyan) {
      // ✨ ليان ترد فورًا أونلاين، وطلب الهدية/الشكوى يشتغل من الخاص كمان
      let replyText;
      const dmGuardCall = !sticker && !isOwner ? liyanNonOwnerCommandReply(text) : null;
      const dmPayCall = !sticker && !dmGuardCall ? liyanPaymentReply(me.username, text) : null;
      const dmVisitCall = !sticker && !dmGuardCall && !dmPayCall && !isLiyanGiftRequest(text) &&
        !/ارفع شكواي|ارفع شكوى|شكوى للمالك/.test(text)
        ? liyanMaybeVisit(me.username, isOwner, text, 'dm', body.contextRoomId) : null;
      if (dmGuardCall) {
        replyText = dmGuardCall;
      } else if (dmPayCall) {
        replyText = dmPayCall.reply;
      } else if (dmVisitCall && dmVisitCall.handled) {
        replyText = dmVisitCall.reply;
      } else if (!sticker && isLiyanGiftRequest(text)) {
        replyText = liyanGiftClaim(me.username).reply;
      } else if (!sticker && /ارفع شكواي|ارفع شكوى|شكوى للمالك/.test(text)) {
        const prev = [...thread.messages].reverse().find((m) => m.fromKey === meLower &&
          m.id !== msg.id && !/ارفع شكواي|ارفع شكوى/.test(m.text) && m.text.trim().length >= 3);
        if (!prev) {
          replyText = 'حدّثني عن مشكلتك أولًا بجملة واضحة، ثم قل لي «ارفع شكواي للمالك» وسأوصلها إليه بنفسي 🌟';
        } else if (commRateLimited(meLower, 'complaint', 3, 60 * 60 * 1000)) {
          replyText = 'رفعت شكاوى كثيرة في هذه الساعة 🌟 انتظرني قليلًا، فالتي رفعتها أتابعها لك.';
        } else {
          liyanComplaintCreate(me.username, prev.text);
          replyText = 'حسنًا، أوصلتها إلى صاحب المنصة بنفسي 📨 وحين تُحل سيصلك إشعار، وأنا أتابعها معك.';
        }
      } else {
        const history = thread.messages.slice(0, -1).slice(-24)
          .map((m) => ({ from: m.fromKey === meLower ? 'me' : 'ai', text: m.text, at: m.at }));
        if (AI_API_KEY && !sticker) {
          try { replyText = (await commAiExternal(text, me, history)).reply; }
          catch (err) { replyText = commAiReply(text, me, history).reply; }
        } else {
          replyText = commAiReply(sticker ? 'ملصق' : text, me, history).reply;
        }
      }
      liyanReply = { id: crypto.randomBytes(8).toString('hex'), fromKey: LIYAN_KEY,
        author: 'ليان', text: cleanText(replyText, 2000) || replyText, at: Date.now() + 1, sticker: null };
      thread.messages.push(liyanReply);
      thread.messages = thread.messages.slice(-200);
      thread.updatedAt = liyanReply.at;
      thread.read[meLower] = liyanReply.at;
    }
    saveState();
    return sendJson(res, 200, { ok: true, thread: commDmPublic(thread, meLower),
      message: { id: msg.id, author: msg.author, text: msg.text, at: msg.at, mine: true },
      reply: liyanReply ? { id: liyanReply.id, author: liyanReply.author,
        text: liyanReply.text, at: liyanReply.at, mine: false } : null });
  }
  if (url.pathname === '/api/community/dm-block') {
    let targetKey = '';
    if (body.threadId && comm.dms[String(body.threadId)]) {
      const t = comm.dms[String(body.threadId)];
      if (t.a !== meLower && t.b !== meLower) return sendJson(res, 403, { error: 'هذه المحادثة ليست لك.' });
      targetKey = t.a === meLower ? t.b : t.a;
    } else targetKey = commResolvePerson(body.ref, body.username);
    if (targetKey === LIYAN_KEY) return sendJson(res, 400, { error: 'رسائل ليان الخاصة مفتوحة دائمًا ولا تُحظر 🌟' });
    if (!targetKey || targetKey === meLower) return sendJson(res, 400, { error: 'الشخص غير موجود.' });
    if (!Array.isArray(comm.dmBlocks[meLower])) comm.dmBlocks[meLower] = [];
    if (body.block) {
      if (!comm.dmBlocks[meLower].includes(targetKey)) comm.dmBlocks[meLower].push(targetKey);
    } else comm.dmBlocks[meLower] = comm.dmBlocks[meLower].filter((k) => k !== targetKey);
    saveState();
    return sendJson(res, 200, { ok: true, blocked: Boolean(body.block),
      message: body.block ? '🚫 حُظر، ولم يعد يستطيع مراسلتك على الخاص.' : '✅ فُكّ الحظر.' });
  }
  if (url.pathname === '/api/community/follow') {
    const key = commResolvePerson(body.ref, body.username);
    const target = key ? commNameOf(key) : cleanText(body.username, 24);
    if (!key || key === meLower) return sendJson(res, 400, { error: 'لا تستطيع طلب صداقة نفسك.' });
    if (commDmBlocked(meLower, key)) return sendJson(res, 403, { error: '🚫 يوجد حظر بينكما.' });
    if (String(key).startsWith('guest:') &&
        !(comm.follows[key] || []).includes(meLower)) {
      return sendJson(res, 400, { error: 'هذا حساب زائر قديم ولم يعد يستطيع الدخول. يجب أن يسجّل حسابًا أولًا.' });
    }
    if (!Array.isArray(comm.follows[key])) comm.follows[key] = [];
    let followedNow = false;
    if (comm.follows[key].includes(meLower)) {
      comm.follows[key] = comm.follows[key].filter((m) => m !== meLower);
    } else { comm.follows[key].push(meLower); followedNow = true; }
    if (followedNow) {
      commChallengeBump(meLower, me.username, 'follow');
      if (!commRateLimited(meLower + ':' + key, 'follow-notify', 3, 60 * 60 * 1000)) commNotify(key, '🤝', commAreFriends(meLower, key)
        ? me.username + ' قبل صداقتك، فأصبحتما صديقين 🤝'
        : me.username + ' طلب صداقتك، اقبل من ملفه 🤝');
    }
    saveState();
    const nowFriends = commAreFriends(meLower, key);
    return sendJson(res, 200, { ok: true, isFriend: nowFriends,
      message: nowFriends ? '🤝 أصبحتما صديقين، وتستطيعان التراسل على الخاص الآن 💬'
        : (comm.follows[key] || []).includes(meLower)
          ? '📩 أُرسل طلب الصداقة، وحين يقبل تستطيعان التراسل على الخاص.'
          : 'أُلغيت المتابعة.',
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
    if (!text && !image) return sendJson(res, 400, { error: 'اكتب شيئًا في قصتك أو ضع صورة ⏳' });
    if (commRateLimited(meLower, 'story', 5, 60 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'قصص كثيرة بسرعة، انتظر قليلًا.' });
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
    if (!st || Date.now() - st.at >= 864e5) return sendJson(res, 404, { error: 'انتهى وقت القصة ⏳' });
    if (st.likes.includes(meLower)) st.likes = st.likes.filter((m) => m !== meLower);
    else {
      st.likes.push(meLower);
      if (st.authorKey !== meLower &&
          !commRateLimited(meLower + ':' + st.id, 'story-like-notify', 3, 60 * 60 * 1000)) {
        commNotify(st.authorKey, '❤️', me.username + ' أعجبته قصتك');
      }
    }
    saveState();
    return sendJson(res, 200, { ok: true, stories: commStoriesPublic(meLower) });
  }
  if (url.pathname === '/api/community/story-delete') {
    const st = comm.stories.find((x) => x.id === String(body.storyId || ''));
    if (!st) return sendJson(res, 404, { error: 'القصة غير موجودة.' });
    if (!isOwner && !commIsGlobalMod(meLower) && st.authorKey !== meLower) {
      return sendJson(res, 403, { error: 'حذف القصة لصاحبها فقط.' });
    }
    comm.stories = comm.stories.filter((x) => x.id !== st.id);
    saveState();
    return sendJson(res, 200, { ok: true, stories: commStoriesPublic(meLower) });
  }
  if (url.pathname === '/api/community/event') {
    const c = findComm(body.commId);
    if (!c) return sendJson(res, 404, { error: 'المجتمع غير موجود.' });
    const group = body.groupId
      ? comm.groups.find((g) => g.id === String(body.groupId) && g.commId === c.id) : null;
    if (body.groupId && !group) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    const canSchedule = isOwner || commIsGlobalMod(meLower) || commIsAnyLeader(c, meLower) ||
      commIsCoordinator(c, meLower) || (group && commIsGroupHost(group, meLower));
    if (!canSchedule) {
      return sendJson(res, 403, { error: 'جدولة السهرات للقائد والمنسقين وصاحب المجموعة والمشرف العام والمالك فقط 🌙' });
    }
    if (commBanned(c, meLower) || commGroupBanned(group, meLower)) {
      return sendJson(res, 403, { error: 'أنت محظور من هذا المجتمع أو هذه المجموعة 🚫' });
    }
    const title = cleanText(body.title, 80);
    const startsAt = Math.floor(Number(body.startsAt) || 0);
    if (title.length < 2) return sendJson(res, 400, { error: 'اكتب عنوان السهرة 🌙' });
    if (!startsAt || startsAt <= Date.now() || startsAt > Date.now() + 60 * 864e5) {
      return sendJson(res, 400, { error: 'اختر وقت سهرة قادم خلال ٦٠ يومًا 🌙' });
    }
    const upcoming = (comm.events || []).filter((e) => e.commId === c.id && e.startsAt > Date.now());
    if (upcoming.length >= 20) return sendJson(res, 400, { error: 'توجد سهرات مجدولة كثيرة في هذا المجتمع، فانتظر حتى تنتهي واحدة.' });
    const ev = { id: newId(), commId: c.id, groupId: group ? group.id : null,
      title, startsAt, createdBy: meLower, createdByName: me.username,
      reminders: [], reminded: [], at: Date.now() };
    comm.events.push(ev);
    saveState();
    return sendJson(res, 201, { ok: true, event: commEventsPublic(meLower).find((e) => e.id === ev.id),
      events: commEventsPublic(meLower),
      message: '🌙 جُدولت سهرة «' + title + '» وستظهر في اكتشف للجميع' });
  }
  if (url.pathname === '/api/community/event-remind') {
    const ev = (comm.events || []).find((e) => e.id === String(body.id || ''));
    if (!ev || ev.startsAt <= Date.now() || !findComm(ev.commId)) {
      return sendJson(res, 404, { error: 'هذه السهرة لم تعد موجودة.' });
    }
    ev.reminders = ev.reminders || [];
    const on = !ev.reminders.includes(meLower);
    ev.reminders = on ? [...ev.reminders, meLower] : ev.reminders.filter((k) => k !== meLower);
    if (!on) ev.reminded = (ev.reminded || []).filter((k) => k !== meLower);
    saveState();
    commCheckEventReminders();
    return sendJson(res, 200, { ok: true, remindMe: on, events: commEventsPublic(meLower),
      message: on ? '🔔 حسنًا، سنذكّرك قبل السهرة' : 'أُزيل التذكير' });
  }
  if (url.pathname === '/api/community/event-delete') {
    const ev = (comm.events || []).find((e) => e.id === String(body.id || ''));
    if (!ev) return sendJson(res, 404, { error: 'هذه السهرة غير موجودة.' });
    if (!(isOwner || commIsGlobalMod(meLower) || ev.createdBy === meLower)) {
      return sendJson(res, 403, { error: 'حذف السهرة لمن جدولها والمشرف العام والمالك فقط.' });
    }
    comm.events = comm.events.filter((e) => e.id !== ev.id);
    saveState();
    return sendJson(res, 200, { ok: true, events: commEventsPublic(meLower), message: 'حُذفت السهرة' });
  }
  if (url.pathname === '/api/community/translate') {
    const text = cleanText(body.text, 500);
    const target = ['ar', 'en', 'de', 'tr'].includes(String(body.lang || '')) ? String(body.lang) : 'ar';
    if (!text) return sendJson(res, 400, { error: 'لا يوجد نص للترجمة.' });
    if (commRateLimited(meLower, 'translate', 30, 60 * 1000)) {
      return sendJson(res, 429, { error: 'عمليات ترجمة كثيرة بسرعة، انتظر قليلًا 🌍' });
    }
    try {
      const out = await commTranslate(text, target);
      return sendJson(res, 200, { ok: true, translated: out.text, source: out.source, lang: target, same: Boolean(out.same) });
    } catch (err) {
      return sendJson(res, 502, { error: 'خدمة الترجمة لم ترد الآن 🌍 جرّب بعد قليل، فالرسالة الأصلية في الأعلى.' });
    }
  }
  if (url.pathname === '/api/community/notifs-read') {
    for (const n of comm.notifs[meLower] || []) n.read = true;
    saveState();
    return sendJson(res, 200, { ok: true, notifUnread: 0 });
  }
  return sendJson(res, 404, { error: 'غير موجود.' });
}

const EMBEDDED_ICONS = {
  '/mujtamaai-icon-512.png': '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',
  '/mujtamaai-icon-192.png': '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',
  '/icon-192.png': 'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAIAAADdvvtQAAADrUlEQVR4nO3cMW4UMRiG4Q1Kl4aOFomCnhKJi3ADTsQNuAgSJT0FB+AA9BQgEEIk2fnG9v/PPE+deEb2u17Dbubm7unzC2z1ZPUN0JuAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICI3K668LOPn1dd+qi+vXk1/6I3k59Ur5sJZpY0LyDpTDYno0lnIPXMN2fOZwSknlUmzPzwgNSz1uj5HxuQeioYugoDA1JPHePWYlRA6qlm0Ir4n2giQwKy/dQ0Yl3sQEQERGT/gLx/Vbb76tiBiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIiICICIiIgIgIiIiAiAiIyLLnRO/i3weR7vWnux1HXmL/x/zOmY77n2Gb3EPHkXe8jWu1fAt7cAo2z1HHkdfqF9AjJ3rDenQceblmAV01xYf/4Qo6BVTqpb985CI6BURBbQIqeHpdOHIdbQKiJgERERARAREREJE2AW3+qOjBX+w4ch1tAqKmTgFteF0+8lc6jlxEp4AuV07u4X+4gmYBXQq89EuNvFy/gC4HPRd3rOfS9xuJP3X84unyr7Tu+0Fb74DYwFdaKURARAREREBEBEREQEQERERARAREREBEBEREQEQERERARAREREBEBEREQEQERERARAREREBEBEREQEQERERARPYPqNEzjk9o99WxAxEREJEhAXkXq2nEutiBiIwKyCZUzaAVGbgDaaiOcWsx9i1MQxUMXYXhZyANrTV6/mccojW0yoSZn/SvMA3NN2fO939K6/08w3WCmS/X2QH99viSPn24G3on//P67fcl191syTa/LKDH+/ruy/yLvnj/cv5FO7pdfQPlSOcqPsr4i3quJaA/1LOBgH5RzzbOQNKJnH0HUk/o1AGpJ3fegNSzizOegaSzo9PtQOrZ17kCUs/uThSQekY4xRlIOuMcfwdSz1AHD0g9ox05IPVMcMwzkHSmOeAOpJ6ZjhaQeiY7VEDqme8gZyDprHKEHUg9C7UPSD1r9Q5IPct1PQNJp4iWO5B66ugXkHpKaRaQeqppcwaSTk09diD1lNXg8S5U1mMHoiwBEREQEQERERARAREREBEBEREQEQERERARAREREBEBEREQEQERERARAREREJEfNsbhNwXbhX8AAAAASUVORK5CYII=',
  '/icon-512.png': 'iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAALrklEQVR4nO3dPW5byxmAYSpwp0adWwEp0rsM4I1kB1nR3UE2YiCl+xRZgBeQPoUv7jUoiSKp8zNn3uepDXGGPOd7NTyw/fD49HwCoOcvey8AgH0IAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAEQJAECUAABECQBAlAAARAkAQJQAAER92nsB8/j87fveS4CKH1+/7L2EGTw8Pj3vvYajMvFhEHpwHwG4mbkPw1KCmwjAtcx9OBAluIYAvM/oh4OSgcsE4BKjHyYgA28RgNcZ/TAZGXjJ3wN4hekP83FfvyQA51wlMCt39xlfAf3JxQERvg76yQngd6Y/dLjffxKA08nVAD3u+pMAnFwHUOXerwfAFQBl8QmQDkD8swdO7TnQDUD5Uwd+lZ0G0QBkP2/gVc2ZUAxA85MGLgtOhmIAADgFAxCMPHCl2nxoBaD26QK3Sk2JUABSnytwt86sCAUAgF9VAtBJOvBxkYlRCQAAZxIBiMQcWFBhbiQCAMBL8wegkHFgDdNPj/kDAMCrBAAgavIATH+CA1Y19wyZPAAAvEUAAKJmDsDcZzdgGxNPkpkDAMAFAgAQJQAAUQIAEDVtACZ+bgNsbNZ5Mm0AALhMAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAAogQAIEoAAKIEACBKAACiBAAgSgAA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',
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
  res.setHeader('Permissions-Policy',
    'camera=(self), microphone=(self), geolocation=(self), display-capture=(self), ' +
    'screen-wake-lock=(self), autoplay=(self "https://www.youtube-nocookie.com"), ' +
    'picture-in-picture=(self "https://www.youtube-nocookie.com")');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https://i.ytimg.com; " +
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
    let size = 0; const chunks = []; let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; req.destroy(); reject(new Error('body-timeout')); }
    }, limit > 1024 * 1024 ? 120000 : 15000);
    const done = (fn, value) => {
      if (settled) return;
      settled = true; clearTimeout(timer); fn(value);
    };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
      // فوق الحد: نصرّف بقية الجسم بلا تخزين حتى يصل رد 413 منظم
    });
    req.on('end', () => {
      if (size > limit) return done(reject, new Error('too-large'));
      try { done(resolve, chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { done(reject, new Error('bad-json')); }
    });
    req.on('error', (err) => done(reject, err));
  });
}
/* X-Forwarded-For يُصدَّق فقط إذا TRUST_PROXY مفعّل (render.yaml يضبطه ١
 * لأن Render خلف بروكسي، وبلاه يصير كل الزوار بعنوان واحد وينكسر حد
 * الدخول). آخر قيمة هي التي يضيفها البروكسي نفسه، والأولى يقدر العميل
 * يزوّرها لتجاوز حد المحاولات. بلا TRUST_PROXY نأخذ عنوان المقبس فقط. */
function clientIp(req) {
  if (TRUST_PROXY) {
    const parts = String(req.headers['x-forwarded-for'] || '')
      .split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return req.socket.remoteAddress || 'unknown';
}
const authAttempts = new Map();
function authRateLimited(ip, kind = 'fail', max = 20) {
  const now = Date.now();
  if (authAttempts.size > 5000) {
    for (const [k, list] of authAttempts) {
      const fresh = list.filter((t) => now - t < 10 * 60 * 1000);
      if (fresh.length) authAttempts.set(k, fresh); else authAttempts.delete(k);
    }
  }
  const key = kind + ':' + ip;
  const list = (authAttempts.get(key) || []).filter((t) => now - t < 10 * 60 * 1000);
  authAttempts.set(key, list);
  return list.length >= max;
}
function noteAuthFailure(ip, kind = 'fail') {
  const key = kind + ':' + ip;
  const list = (authAttempts.get(key) || []).filter((t) => Date.now() - t < 10 * 60 * 1000);
  list.push(Date.now());
  authAttempts.set(key, list);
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
      if (commRateLimited(lower(sess.username), 'post-video', 5, 60 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'فيديوهات كثيرة بسرعة، انتظر قليلًا.' });
      }
      const mime = String(req.headers['content-type'] || '').split(';')[0].trim();
      if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(mime)) {
        return sendJson(res, 400, { error: 'صيغة الفيديو غير مدعومة. استخدم MP4.' });
      }
      const chunks = []; let size = 0;
      req.on('data', (chunk) => { size += chunk.length; if (size > 8 * 1024 * 1024) req.destroy(); else chunks.push(chunk); });
      req.on('end', () => {
        if (!chunks.length || size > 8 * 1024 * 1024) return sendJson(res, 400, { error: 'الفيديو فارغ أو كبير. الحد ٨ ميغا.' });
        const buf = Buffer.concat(chunks);
        const looksMp4 = buf.length > 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
        const looksWebm = buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
        if ((mime === 'video/webm' && !looksWebm) ||
            ((mime === 'video/mp4' || mime === 'video/quicktime') && !looksMp4)) {
          return sendJson(res, 400, { error: 'الملف ليس فيديو صالحًا بصيغته المعلنة.' });
        }
        const id = newId();
        state.videos[id] = { mime, data: buf.toString('base64'), at: Date.now() };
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
      res.writeHead(200, { 'Content-Type': video.mime, 'Content-Length': buf.length,
        'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline' });
      return res.end(buf);
    }
    if (url.pathname === '/api/avatar' && req.method === 'POST') {
      // صورة البروفايل: بحساب مسجل/مالك، أو زائر شاتي بجلسته (مجتمعي بلا زوار)
      const sess = sessionFromRequest(req);
      let key = '';
      if (sess) key = lower(sess.username);
      if (!key) return sendJson(res, 401, { error: 'ادخل أولًا حتى تضع صورة ملفك الشخصي.' });
      if (commRateLimited(key, 'avatar', 20, 60 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'غيّرت الصورة كثيرًا، جرّب بعد قليل.' });
      }
      const body = await readJsonBody(req, 220 * 1024);
      if (!state.avatars || typeof state.avatars !== 'object') state.avatars = {};
      if (body.avatar === '' || body.avatar === null) {
        delete state.avatars[key];
      } else if (validAvatar(body.avatar)) {
        state.avatars[key] = body.avatar;
      } else {
        return sendJson(res, 400, { error: 'الصورة كبيرة أو غير مدعومة، جرّب صورة أخرى.' });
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
      if (!ALLOW_GUESTS) return sendJson(res, 403, { error: 'دخول الزوار مغلق حاليًا من صاحب المنصة.' });
      const ip = clientIp(req);
      if (authRateLimited(ip, 'guest', 20)) return sendJson(res, 429, { error: 'محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.' });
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
      noteAuthFailure(ip, 'guest');
      const token = createSession(username, 'guest', displayName);
      return sendJson(res, 201, { ok: true, user: { username, displayName, role: 'guest' } },
        { 'Set-Cookie': sessionCookie(req, token) });
    }
    if ((url.pathname === '/api/register' || url.pathname === '/api/login') && req.method === 'POST') {
      const ip = clientIp(req);
      const isRegister = url.pathname === '/api/register';
      if (authRateLimited(ip, isRegister ? 'register' : 'fail', 20)) {
        return sendJson(res, 429, { error: 'محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.' });
      }
      const body = await readJsonBody(req);
      if (typeof body.username === 'string' && textLen(body.username.trim()) > 24) {
        return sendJson(res, 400, { error: 'اسم المستخدم من ٣ إلى ٢٤ حرفًا أو رقمًا، بدون مسافات.' });
      }
      const username = cleanText(body.username, 24);
      const password = typeof body.password === 'string' ? body.password : '';
      if (!validUsername(username)) return sendJson(res, 400, { error: 'اسم المستخدم من ٣ إلى ٢٤ حرفًا أو رقمًا، بدون مسافات.' });
      const key = lower(username);

      if (url.pathname === '/api/register') {
        if (!ALLOW_REGISTRATION) return sendJson(res, 403, { error: 'التسجيل مغلق حاليًا من صاحب المنصة.' });
        if (key === lower(OWNER_USERNAME) || key.replace(/[^a-z0-9]/g, '') === lower(OWNER_USERNAME).replace(/[^a-z0-9]/g, '')) return sendJson(res, 403, { error: 'هذا الاسم محجوز لصاحب المنصة.' });
        if (RESERVED_USER_KEYS.has(key)) return sendJson(res, 403, { error: 'هذا الاسم محجوز، اختر اسمًا آخر.' });
        if (password.length < 8) return sendJson(res, 400, { error: 'كلمة السر ٨ أحرف على الأقل.' });
        if (userRecord(key)) return sendJson(res, 409, { error: 'اسم المستخدم مستخدم من قبل.' });
        if (state.globalBans[key]) return sendJson(res, 403, { error: 'هذا الاسم محظور من المنصة.' });
        // 🔗 دعوة الأصدقاء: ref=@handle من رابط الدعوة، تنربط مرة وحدة عند التسجيل بس
        const commRef = ensureCommunity();
        const refHandle = lower(String(body.ref || '').trim().replace(/^@+/, ''));
        let inviterKey = '';
        if (validHandle(refHandle)) {
          if (lower(handleOf(lower(OWNER_USERNAME)) || '') === refHandle) inviterKey = lower(OWNER_USERNAME);
          else {
            const inviter = Object.values(state.users).find((u) => lower(u.handle || '') === refHandle);
            if (inviter) inviterKey = lower(inviter.username);
          }
        }
        const referralOk = Boolean(inviterKey && inviterKey !== key && !commRef.referrals[key]);
        state.users[key] = ensureUserFields({ username, passHash: hashPassword(password), createdAt: Date.now(),
          coins: referralOk ? 20 : 0, vipUntil: 0 });
        if (referralOk) {
          const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
          const rewardedToday = Object.values(commRef.referrals)
            .filter((r) => r && r.by === inviterKey && r.rewarded && (r.at || 0) >= dayStart.getTime()).length;
          const rewardInviter = rewardedToday < 3;
          commRef.referrals[key] = { by: inviterKey, at: Date.now(), rewarded: rewardInviter };
          if (rewardInviter && inviterKey !== lower(OWNER_USERNAME)) {
            const inviterAcc = ensureUserFields(userRecord(inviterKey));
            if (inviterAcc) inviterAcc.coins = Math.max(0, Math.floor(inviterAcc.coins || 0)) + 20;
            commAward(inviterKey, commNameOf(inviterKey), 50);
          }
          commNotify(inviterKey, '🔗', rewardInviter
            ? username + ' سجّل من رابط دعوتك 🎉 حصلت على +٥٠ نقطة و+٢٠ عملة'
            : username + ' سجّل من رابط دعوتك 🎉 (انتهت مكافأة الدعوات لليوم، وغدًا من جديد)');
          commNotify(key, '🎁', 'أهلًا بك 🌟 حصلت على ٢٠ عملة ترحيبية لأنك دخلت بدعوة صديق');
        }
        const registeredAt = state.users[key].createdAt;
        liyanReportToOwner('يونس، دخل عضو جديد الآن 🆕 اسمه ' + username +
          ' واسم المستخدم @' + handleOf(key) + '، وسجّل في ' +
          berlinDateTimeText(registeredAt) + '. تستطيع رؤيته في ملفك في قسم «🆕 أحدث الأعضاء».');
        noteAuthFailure(ip, 'register'); // حد تسجيل مستقل عن فشل الدخول
        saveState();
        const token = createSession(username, 'user');
        return sendJson(res, 201, { ok: true, user: { username, role: 'user' },
          referral: referralOk ? { welcomeCoins: 20 } : null },
          { 'Set-Cookie': sessionCookie(req, token) });
      }

      // تسجيل الدخول: المالك أولًا، ثم المستخدمون
      if (key === lower(OWNER_USERNAME)) {
        if (!OWNER_PASSWORD) return sendJson(res, 503, { error: 'دخول مالك المنصة غير مضبوط على الخادم بعد (OWNER_PASSWORD).' });
        const cleanPw = (v) => String(v || '').normalize('NFC').replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').trim();
        if (!timingSafeEqualStr(cleanPw(password), cleanPw(OWNER_PASSWORD))) {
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
      if (state.globalBans[key]) return sendJson(res, 403, { error: 'حسابك محظور من المنصة من صاحبها.' });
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
      if (sess.role === 'owner') return sendJson(res, 400, { error: 'أنت المالك، كل شيء عندك مجانًا ولا تحتاج إلى شراء عملات 👑' });
      if (commRateLimited(lower(sess.username), 'order', 10, 60 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'طلبات كثيرة بسرعة، انتظر قليلًا.' });
      }
      const body = await readJsonBody(req);
      const planId = String(body.planId || '');
      const plan = Object.prototype.hasOwnProperty.call(state.commerce.settings.plans, planId)
        ? state.commerce.settings.plans[planId] : null;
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
          const room = ownRoom(body.roomId);
          if (!room) return sendJson(res, 404, { error: 'الغرفة غير موجودة.' });
          if (sess.role !== 'owner' && lower(room.ownerUsername) !== lower(sess.username)) {
            return sendJson(res, 403, { error: 'تستطيع ترقية غرفتك أو ترويجها فقط.' });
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
      liyanReportToOwner('يونس، ' + sess.username + ' أنشأ طلب شراء جديدًا رقم ' + order.id +
        ' بقيمة ' + (order.amountCents / 100).toFixed(2) + ' ' + order.currency + ' 💳 ' +
        'حين يحدثني سأعطيه حساب الدفع على الخاص بيني وبينه، وإن قال إنه دفع فسأرفع لك تنبيهًا. ' +
        'لا تفعّل شيئًا حتى تتأكد أن المال وصل إلى حسابك فعلًا، وبعدها سأعطيه هدية الشكر.');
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
          : `أُنشئ طلبك ✅ رقمه ${order.id} وقيمته ${(order.amountCents / 100).toFixed(2)} ${order.currency}. الآن حدّث ليان على الخاص أو في غرفة المساعدة، وهي تعطيك حساب الدفع بينك وبينها فقط وتشرح لك خطوة خطوة. ⚠️ الدفع فقط للحساب الذي تعطيك إياه ليان داخل البرنامج، ولا أحد يطلب كلمة سرك أو أي رمز.`, 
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
        // طلب مرفوض (أو غير قابل للتفعيل) ما يرجع يشتغل بالwebhook:
        // نأكد الاستلام حتى ما يعيد Stripe الإرسال، بلا تفعيل
        if (order.status === 'rejected' ||
            !['pending_payment', 'pending_manual', 'paid', 'activated'].includes(order.status)) {
          audit('stripe-webhook', 'order.webhook_ignored', { orderId: order.id, status: order.status });
          saveState();
          return sendJson(res, 200, { received: true, ignored: true });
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
        return sendJson(res, 409, { error: 'وضع mesh مفعّل: الصوت/الفيديو بإشارات WebSocket على هذا الخادم، ولا حاجة لرمز LiveKit.' });
      }
      const body = await readJsonBody(req);
      const room = ownRoom(body.roomId);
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
      if (match) {
        const hash = sha256(match[1]);
        const outSess = state.sessions[hash];
        if (outSess && outSess.username) commPresence.delete(lower(outSess.username));
        delete state.sessions[hash]; saveState();
        try {
          for (const conn of [...connections]) {
            if (conn.account.sessionHash === hash) conn.close(1000, 'logout');
          }
          for (const room of commVoiceRooms.values()) {
            for (const peer of [...room.values()]) {
              if (peer.conn.account.sessionHash === hash) peer.conn.close(1000, 'logout');
            }
          }
        } catch (e) {}
      }
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
    }
    if (url.pathname.startsWith('/api/community')) {
      return await handleCommunityApi(req, res, url);
    }
    if (url.pathname === '/api/yons-vip/config') {
      return sendJson(res, 200, { paypalAuto: yonsPaypalConfigured() });
    }
    if (url.pathname === '/api/yons-vip/paypal/create' && req.method === 'POST') {
      if (!yonsPaypalConfigured()) return sendJson(res, 503, { error: 'paypal-not-configured' });
      const body = await readJsonBody(req);
      const plan = YONS_VIP_PLANS[body.plan] ? body.plan : 'month';
      const proto = isSecureRequest(req) ? 'https' : 'http';
      try {
        const email = typeof body.email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email) ? body.email.slice(0, 120) : '';
        const created = await yonsPaypalCreateOrder(plan, proto + '://' + req.headers.host, email);
        return sendJson(res, 200, created);
      } catch { return sendJson(res, 502, { error: 'paypal-create-failed' }); }
    }
    if (url.pathname === '/api/yons-vip/paypal/capture' && req.method === 'POST') {
      if (!yonsPaypalConfigured()) return sendJson(res, 503, { error: 'paypal-not-configured' });
      const body = await readJsonBody(req);
      const orderId = String(body.orderId || '').slice(0, 64);
      try {
        const made = orderId ? await yonsPaypalCaptureOrder(orderId) : null;
        if (!made) return sendJson(res, 402, { error: 'paypal-not-completed' });
        return sendJson(res, 200, { ok: true, code: made.code, plan: made.plan, until: made.until });
      } catch { return sendJson(res, 502, { error: 'paypal-capture-failed' }); }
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
    if (!res.headersSent) {
      if (err && err.message === 'too-large') sendJson(res, 413, { error: 'الطلب كبير جدًا.' });
      else if (err && err.message === 'body-timeout') sendJson(res, 408, { error: 'انتهت مهلة الطلب.' });
      else sendJson(res, 400, { error: 'طلب غير صالح.' });
    }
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
    this.ip = 'unknown';
    this.msgTimes = [];
    this.signalTimes = [];
    this.buffer = Buffer.alloc(0);
    this.fragments = []; this.fragmentOpcode = null; this.actionTimes = {};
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
    else if (this.kind === 'yonschat') handleYonsChatDisconnect(this);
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
      if ((b0 & 0x70) !== 0 || !masked || ![0x0, 0x1, 0x2, 0x8, 0x9, 0xa].includes(opcode)) {
        return this.close(1002, 'protocol');
      }
      if (opcode >= 0x8 && !fin) return this.close(1002, 'protocol');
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
      if (opcode >= 0x8 && length > 125) return this.close(1002, 'protocol');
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
      if (opcode === 0x2) return this.close(1003, 'binary unsupported');
      if (opcode === 0x1 || opcode === 0x0) {
        if (opcode === 0x1 && this.fragmentOpcode !== null) return this.close(1002, 'protocol');
        if (opcode === 0x0 && this.fragmentOpcode === null) return this.close(1002, 'protocol');
        if (opcode === 0x1) this.fragmentOpcode = opcode;
        this.fragments.push(payload);
        if (this.fragments.reduce((n, f) => n + f.length, 0) > MAX_WS_PAYLOAD) return this.close(1009, 'too large');
        if (!fin) continue;
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(this.fragments)); }
        catch { return this.close(1007, 'invalid utf8'); }
        this.fragments = []; this.fragmentOpcode = null;
        let msg;
        try { msg = JSON.parse(text); } catch { this.send({ type: 'error', error: 'رسالة غير صالحة.' }); continue; }
        if (this.kind !== 'yonschat' && !sessionStillValid(this.account.sessionHash)) {
          this.send({ type: 'error', error: 'انتهت جلستك، سجّل دخولك من جديد.' });
          return this.close(1000, 'session-expired');
        }
        try {
          if (this.kind === 'community') handleCommunityVoiceMessage(this, msg);
          else if (this.kind === 'yonschat') handleYonsChatMessage(this, msg);
          else handleMessage(this, msg);
        }
        catch (err) { console.error('خطأ في معالجة رسالة:', err); this.send({ type: 'error', error: 'حدث خطأ في الخادم.' }); }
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
/* SDP: المستمع يقدر يبعث offer/answer استقبال بس (recvonly/inactive).
 * أي قسم صوت/فيديو باتجاه إرسال (أو بلا اتجاه = sendrecv افتراضيًا)
 * يحتاج إذن مايك/كاميرا، حتى ما يبث عميل معدّل بلا قبول. */
function sdpPublishingKinds(sdp) {
  const kinds = new Set();
  let current = '';
  let direction = '';
  const flush = () => {
    if ((current === 'audio' || current === 'video') &&
        (!direction || direction === 'sendrecv' || direction === 'sendonly')) kinds.add(current);
  };
  for (const rawLine of String(sdp || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('m=')) {
      flush();
      current = line.slice(2).split(/\s+/)[0].toLowerCase();
      direction = '';
    } else if (current && /^a=(sendrecv|sendonly|recvonly|inactive)$/.test(line)) {
      direction = line.slice(2);
    }
  }
  flush();
  return kinds;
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
      if (!target.canMic) return;
      if (target.approver) {
        const roomInfo = commVoiceRoomOf(conn.commId);
        if (!roomInfo || commRank(roomInfo.c, roomInfo.group, target.key) >=
            commRank(roomInfo.c, roomInfo.group, me.key)) return;
      }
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
    if (msg.camera && !me.canMic && !me.approver) return;
    const nowCam = Date.now();
    conn.actionTimes.voiceCamera = (conn.actionTimes.voiceCamera || []).filter((t) => nowCam - t < 10000);
    if (conn.actionTimes.voiceCamera.length >= 20) return;
    conn.actionTimes.voiceCamera.push(nowCam);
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
    if (signal.kind === 'offer' || signal.kind === 'answer') {
      const publishing = sdpPublishingKinds(signal.sdp);
      const canPublish = (me.canMic || me.approver) && !me.modMuted;
      if (publishing.has('audio') && !canPublish) return;
      if (publishing.has('video') && !canPublish && !me.camera) return;
    }
    target.conn.send({
      type: 'voiceSignal', commId: conn.commId, from: conn.id,
      fromUsername: me.username,
      signal: signal.kind === 'ice'
        ? { kind: 'ice', candidate: signal.candidate || null }
        : { kind: signal.kind, sdp: signal.sdp },
    });
  }
}

/* ---------------- Yons Chat (صفحة مستقلة /yons-chat.html) ----------------
 * دردشة عشوائية واحد-لواحد: مطابقة وإشارات WebRTC ورسائل وهدايا
 * تجريبية وحظر/إبلاغ للجلسة. VIP يفعّل بكود موقّع من المالك بعد دفع يدوي.
 * الحالة بالذاكرة فقط وتضيع عند إعادة تشغيل الخادم. */
const yonsChatConns = new Map(); // connId -> conn
const yonsChatWaiting = new Map(); // connId -> conn
const yonsChatPartners = new Map(); // connId -> connId
const yonsChatBlocked = new Map(); // connId -> Set<connId> (هذه الجلسة فقط)
const yonsChatReports = [];
const yonsAutoBans = new Map(); // key (ip/device) -> until timestamp
const yonsReportCounts = new Map(); // reported key -> Set<reporter key>
const YONS_SEVERE_WORDS = ['كس امك','كس اختك','ابن القحبة','قحبة','شرموطة','منيوك','fuck you','motherfucker','hurensohn','wichser','fotze'];
function yonsIdentityKeys(conn) {
  const keys = [];
  if (conn.ip) keys.push('ip:' + conn.ip);
  if (conn.yonsDeviceId) keys.push('dev:' + conn.yonsDeviceId);
  return keys;
}
function yonsBannedUntil(conn) {
  let until = 0;
  for (const key of yonsIdentityKeys(conn)) until = Math.max(until, yonsAutoBans.get(key) || 0);
  return until > Date.now() ? until : 0;
}
function yonsAutoBan(conn, days) {
  const until = Date.now() + days * 86400000;
  for (const key of yonsIdentityKeys(conn)) yonsAutoBans.set(key, until);
  yonsChatWaiting.delete(conn.id);
  yonsDisconnectPair(conn.id, 'banned');
  yonsSend(conn, 'auto-banned', { until });
  return until;
}
const YONS_LANGUAGES = new Set(['any', 'ar', 'de', 'en']);
const YONS_MODES = new Set(['video', 'voice', 'text']);
const YONS_GIFT_IDS = new Set(['rose', 'heart', 'bear', 'crown', 'car', 'diamond']);
const YONS_COUNTRIES = new Set(['any', 'DE', 'SY', 'JO', 'TR', 'IQ', 'EG', 'SA', 'AE', 'KW', 'LB', 'PS', 'YE', 'DZ', 'MA', 'TN', 'LY', 'SD']);
function yonsCleanText(value, max) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}
function yonsRateLimited(conn, key, limit, windowMs) {
  const now = Date.now();
  conn.yonsRates ||= {};
  const hits = (conn.yonsRates[key] || []).filter((t) => now - t < windowMs);
  hits.push(now);
  conn.yonsRates[key] = hits;
  return hits.length > limit;
}
function yonsSend(conn, type, payload) { conn.send({ type, payload }); }
const YONS_VIP_PLANS = { month: 30, quarter: 90 };
function yonsVipSign(body) {
  return crypto.createHmac('sha256', 'yons-vip:' + OWNER_PASSWORD).update(body).digest('base64url');
}
function yonsVipMakeCode(plan) {
  const days = YONS_VIP_PLANS[plan] || 30;
  const payload = { p: YONS_VIP_PLANS[plan] ? plan : 'month', exp: Date.now() + days * 86400000, n: crypto.randomBytes(6).toString('hex') };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { code: 'YC-' + body + '.' + yonsVipSign(body), until: payload.exp, plan: payload.p };
}
function yonsVipVerify(code) {
  if (!OWNER_PASSWORD || typeof code !== 'string' || code.length > 300) return null;
  const raw = code.trim().replace(/^YC-/, '');
  const dot = raw.lastIndexOf('.');
  if (dot < 1) return null;
  const body = raw.slice(0, dot); const sig = raw.slice(dot + 1);
  const expected = yonsVipSign(body);
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!YONS_VIP_PLANS[payload.p] || !(payload.exp > Date.now())) return null;
    return payload;
  } catch { return null; }
}
function yonsIsVip(conn) { return Boolean(conn.yonsVipUntil && conn.yonsVipUntil > Date.now()); }
const YONS_VIP_PRICES = { month: '4.99', quarter: '11.99' };
const yonsPaypalPending = new Map(); // orderId -> {plan, amount, at}
function yonsPaypalConfigured() {
  return Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);
}
function yonsPaypalBase() {
  return process.env.PAYPAL_ENV === 'sandbox' ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';
}
async function yonsPaypalToken() {
  const auth = Buffer.from(process.env.PAYPAL_CLIENT_ID + ':' + process.env.PAYPAL_CLIENT_SECRET).toString('base64');
  const res = await fetch(yonsPaypalBase() + '/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error('paypal-auth');
  const data = await res.json();
  return data.access_token;
}
async function yonsPaypalCreateOrder(plan, origin, email) {
  const amount = YONS_VIP_PRICES[plan] || YONS_VIP_PRICES.month;
  const token = await yonsPaypalToken();
  const res = await fetch(yonsPaypalBase() + '/v2/checkout/orders', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [{
        amount: { currency_code: 'EUR', value: amount },
        custom_id: 'yons-vip-' + plan,
        description: 'Yons Chat VIP ' + plan,
      }],
      application_context: {
        brand_name: 'Yons Chat', user_action: 'PAY_NOW',
        return_url: origin + '/yons-chat.html?v=24&paypal=return',
        cancel_url: origin + '/yons-chat.html?v=24&paypal=cancel',
      },
    }),
  });
  if (!res.ok) throw new Error('paypal-create');
  const order = await res.json();
  const approve = (order.links || []).find((l) => l.rel === 'approve' || l.rel === 'payer-action');
  if (!order.id || !approve) throw new Error('paypal-create');
  yonsPaypalPending.set(order.id, { plan, amount, email: email || '', at: Date.now() });
  if (yonsPaypalPending.size > 1000) {
    for (const [id, v] of yonsPaypalPending) if (Date.now() - v.at > 86400000) yonsPaypalPending.delete(id);
  }
  return { orderId: order.id, approveUrl: approve.href };
}
async function yonsPaypalCaptureOrder(orderId) {
  const pending = yonsPaypalPending.get(orderId);
  if (!pending) return null;
  const token = await yonsPaypalToken();
  const res = await fetch(yonsPaypalBase() + '/v2/checkout/orders/' + encodeURIComponent(orderId) + '/capture', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) return null;
  const order = await res.json();
  const unit = (order.purchase_units || [])[0] || {};
  const capture = (((unit.payments || {}).captures) || [])[0] || {};
  const paidAmount = capture.amount && capture.amount.value;
  const paidCurrency = capture.amount && capture.amount.currency_code;
  if (order.status !== 'COMPLETED' || capture.status !== 'COMPLETED' ||
      paidAmount !== pending.amount || paidCurrency !== 'EUR' ||
      unit.custom_id !== 'yons-vip-' + pending.plan) return null;
  yonsPaypalPending.delete(orderId);
  const made = yonsVipMakeCode(pending.plan);
  if (pending.email && process.env.RESEND_API_KEY && process.env.RESEND_FROM) {
    fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.RESEND_FROM, to: [pending.email],
        subject: 'Yons Chat VIP Code',
        text: 'Your Yons Chat VIP activation code: ' + made.code,
      }),
    }).catch(() => {});
  }
  return made;
}
function yonsBroadcastOnline() {
  for (const conn of yonsChatConns.values()) yonsSend(conn, 'online-count', yonsChatConns.size);
}
function yonsDisconnectPair(id, reason = 'left', notifyOther = true) {
  const otherId = yonsChatPartners.get(id);
  yonsChatPartners.delete(id);
  if (otherId) {
    yonsChatPartners.delete(otherId);
    const other = yonsChatConns.get(otherId);
    if (other && notifyOther) yonsSend(other, 'partner-left', { reason });
  }
  return otherId;
}
function yonsCompatible(a, b) {
  const pa = a.yonsPrefs || {}; const pb = b.yonsPrefs || {};
  const languageOk =
    (pa.language === 'any' || pa.language === pb.ownLanguage) &&
    (pb.language === 'any' || pb.language === pa.ownLanguage);
  const countryOk =
    (pa.country === 'any' || pa.country === pb.ownCountry) &&
    (pb.country === 'any' || pb.country === pa.ownCountry);
  const modeOk = !pa.mode || !pb.mode || pa.mode === pb.mode;
  return modeOk && languageOk && countryOk &&
    !(yonsChatBlocked.get(a.id) || new Set()).has(b.id) &&
    !(yonsChatBlocked.get(b.id) || new Set()).has(a.id);
}
function yonsAiReply(text, conn) {
  const t = String(text || '').toLowerCase();
  const name = (conn && conn.yonsNickname) || '';
  if (/سلام|هلا|مرحبا|هاي|hello/.test(t)) return 'هلا فيك' + (name ? ' ' + name : '') + ' 🌸 أنا ليان، مساعدة ذكية بالبرنامج. كيف يومك؟';
  if (/كيفك|شلونك|اخبارك/.test(t)) return 'أنا بخير، شكرًا لسؤالك 😊 وأنت كيفك؟ من أي بلد؟';
  if (/اسمك|من انت|مين انت/.test(t)) return 'أنا ليان 🤖 مساعدة ذكية داخل Yons Chat، موجودة أتحدث معك لين يجي شخص حقيقي.';
  if (/المانيا|ألمانيا|deutschland/.test(t)) return 'ألمانيا حلوة 🇩🇪 بأي مدينة أنت؟ وشو تشتغل هناك؟';
  if (/عراق/.test(t)) return 'أهلًا بأهل العراق 🇮🇶 من أي محافظة؟';
  if (/سوريا/.test(t)) return 'أهلًا بأهل سوريا 🌸 من أي مدينة؟';
  if (/مصر/.test(t)) return 'أهلًا بأهل مصر 🇪🇬 من أي محافظة؟';
  if (/سعودية|الرياض|جدة/.test(t)) return 'أهلًا بأهل السعودية 🇸🇦 كيف الأجواء عندكم؟';
  if (/شغل|عمل|وظيفة|اشتغل/.test(t)) return 'الله يقويك 💪 شو طبيعة شغلك؟ تحبه؟';
  if (/تعبان|زعلان|حزين|مكتئب/.test(t)) return 'سلامتك 🌸 احكي لي شو مضايقك، أنا أسمعك.';
  if (/فرحان|مبسوط|سعيد/.test(t)) return 'يدوم عليك الفرح 😊 شو صار معك الحلو؟';
  if (/قهوة|شاي|اكل|أكل|جوعان/.test(t)) return 'صحتين ☕ أنا أحب القهوة، أنت شو تحب؟';
  if (/كورة|كرة|مباراة|فريق/.test(t)) return 'تحب الكورة ⚽ أي فريق تشجع؟';
  if (/اغنية|أغنية|موسيقى|طرب/.test(t)) return 'الموسيقى حلوة 🎵 مين مطربك المفضل؟';
  if (/شكرا|مشكور/.test(t)) return 'العفو 🌸 أنا موجودة، كمل حديثك.';
  if (/وداع|باي|مع السلامة/.test(t)) return 'مع السلامة 👋 أتمنى لك يومًا سعيدًا، ارجع متى ما حبيت.';
  if (/\?|؟/.test(t)) return 'سؤال حلو 😊 احكي لي رأيك أنت أول، وبعدها أقولك رأيي.';
  const replies = [
    'احكي لي أكثر 😊 شو تحب تسوي بوقت فراغك؟',
    'حلو! ومن أي بلد أنت؟',
    'أنا أسمعك 🌸 شو صار معك اليوم؟',
    'جميل، وشو هوايتك المفضلة؟',
    'تمام 😊 وشو خططك لبكرا؟',
    'أحب أسمع قصص الناس 🌸 احكي لي عن مدينتك.',
  ];
  return replies[Math.floor(Math.random() * replies.length)];
}
function yonsMatchAi(conn) {
  if (conn.closed || !yonsChatWaiting.has(conn.id)) return;
  yonsChatWaiting.delete(conn.id);
  conn.yonsAiPartner = true;
  yonsSend(conn, 'matched', { initiator: false, nickname: 'ليان 🤖', vip: false, ai: true });
  clearInterval(conn.yonsAiChatTimer);
  const aiLines = [
    'شو تحب نسولف عنه؟ بلدك، شغلك، ولا هواياتك؟ 🌸',
    'إذا حبيت، ابعث لي هدية من زر الهدايا 🎁',
    'أنا موجودة معك لين يجي شخص حقيقي، ما أتركك وحدك 😊',
  ];
  let aiLineIdx = 0;
  conn.yonsAiChatTimer = setInterval(() => {
    if (conn.closed || !conn.yonsAiPartner) { clearInterval(conn.yonsAiChatTimer); return; }
    yonsSend(conn, 'chat-message', { text: aiLines[aiLineIdx++ % aiLines.length], nickname: 'ليان 🤖' });
  }, 45000);
  setTimeout(() => {
    if (!conn.closed && conn.yonsAiPartner) {
      yonsSend(conn, 'chat-message', { text: 'هلا فيك 🌸 أنا ليان، مساعدة ذكية بالبرنامج. أتحدث معك لين يجي شخص حقيقي، كيفك؟', nickname: 'ليان 🤖' });
    }
  }, 800);
}
function yonsFindPartner(conn) {
  const waiting = [...yonsChatWaiting.entries()]
    .sort((x, y) => Number(yonsIsVip(y[1])) - Number(yonsIsVip(x[1])));
  for (const [id, candidate] of waiting) {
    if (id === conn.id) continue;
    if (candidate.closed || !yonsChatConns.has(id)) { yonsChatWaiting.delete(id); continue; }
    if (yonsCompatible(conn, candidate)) {
      yonsChatWaiting.delete(id);
      yonsChatPartners.set(conn.id, id);
      yonsChatPartners.set(id, conn.id);
      yonsSend(conn, 'matched', { initiator: true, nickname: candidate.yonsNickname || 'ضيف', vip: yonsIsVip(candidate) });
      yonsSend(candidate, 'matched', { initiator: false, nickname: conn.yonsNickname || 'ضيف', vip: yonsIsVip(conn) });
      return true;
    }
  }
  for (const candidate of yonsChatConns.values()) {
    if (candidate.id === conn.id || !candidate.yonsAiPartner || candidate.closed) continue;
    if (!yonsCompatible(conn, candidate)) continue;
    candidate.yonsAiPartner = false; clearInterval(candidate.yonsAiChatTimer);
    yonsSend(candidate, 'chat-message', { text: 'وصل شخص حقيقي 🌸 أترككم مع بعض، وأرجع إذا احتجتني.', nickname: 'ليان 🤖' });
    yonsChatPartners.set(conn.id, candidate.id);
    yonsChatPartners.set(candidate.id, conn.id);
    yonsSend(conn, 'matched', { initiator: true, nickname: candidate.yonsNickname || 'ضيف', vip: yonsIsVip(candidate) });
    yonsSend(candidate, 'matched', { initiator: false, nickname: conn.yonsNickname || 'ضيف', vip: yonsIsVip(conn) });
    return true;
  }
  yonsChatWaiting.set(conn.id, conn);
  yonsSend(conn, 'searching');
  clearTimeout(conn.yonsAiTimer);
  // ليان ملغية في Yons Chat بقرار المالك
  return false;
}
function yonsValidSignal(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.type === 'ice-candidate') {
    return !!payload.candidate && typeof payload.candidate === 'object' &&
      typeof payload.candidate.candidate === 'string' && payload.candidate.candidate.length <= 4096;
  }
  if (payload.type === 'offer' || payload.type === 'answer') {
    return !!payload.sdp && payload.sdp.type === payload.type &&
      typeof payload.sdp.sdp === 'string' && payload.sdp.sdp.length <= 32768;
  }
  return false;
}
function handleYonsChatMessage(conn, msg) {
  if (!msg || typeof msg.type !== 'string') return;
  const payload = msg.payload;
  const partner = () => yonsChatConns.get(yonsChatPartners.get(conn.id));
  if (msg.type === 'profile') {
    if (payload && typeof payload === 'object') {
      conn.yonsNickname = yonsCleanText(payload.nickname, 24) || 'ضيف';
      if (typeof payload.deviceId === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(payload.deviceId)) {
        conn.yonsDeviceId = payload.deviceId;
      }
      const bannedUntil = yonsBannedUntil(conn);
      if (bannedUntil) yonsSend(conn, 'auto-banned', { until: bannedUntil });
    }
    return;
  }
  if (msg.type === 'vip-activate' || msg.type === 'vip-status') {
    if (yonsRateLimited(conn, 'vip', 20, 60_000)) return yonsSend(conn, 'rate-limited');
    const payloadCode = payload && typeof payload === 'object' ? payload.code : '';
    const verified = yonsVipVerify(payloadCode);
    if (verified) conn.yonsVipUntil = verified.exp;
    return yonsSend(conn, 'vip-status', { active: yonsIsVip(conn), until: conn.yonsVipUntil || 0, invalid: Boolean(payloadCode) && !verified });
  }
  if (msg.type === 'vip-owner') {
    if (yonsRateLimited(conn, 'vip-owner', 5, 600_000)) return yonsSend(conn, 'rate-limited');
    const password = payload && typeof payload === 'object' ? String(payload.password || '') : '';
    const plan = payload && YONS_VIP_PLANS[payload.plan] ? payload.plan : 'month';
    const selfActivate = Boolean(payload && payload.self);
    const cleanPw = (v) => String(v || '').normalize('NFC').replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').trim();
    if (!OWNER_PASSWORD || !timingSafeEqualStr(cleanPw(password), cleanPw(OWNER_PASSWORD))) {
      return yonsSend(conn, 'vip-owner-result', { ok: false });
    }
    const made = yonsVipMakeCode(plan);
    if (selfActivate) conn.yonsVipUntil = made.until;
    return yonsSend(conn, 'vip-owner-result', { ok: true, code: made.code, plan: made.plan, until: made.until, active: yonsIsVip(conn) });
  }
  if (msg.type === 'find-partner') {
    if (yonsRateLimited(conn, 'find', 20, 60_000)) return yonsSend(conn, 'rate-limited');
    const bannedUntil = yonsBannedUntil(conn);
    if (bannedUntil) return yonsSend(conn, 'auto-banned', { until: bannedUntil });
    const prefs = payload && typeof payload === 'object' ? payload : {};
    yonsDisconnectPair(conn.id, 'next');
    conn.yonsAiPartner = false; clearTimeout(conn.yonsAiTimer); clearInterval(conn.yonsAiChatTimer);
    yonsChatWaiting.delete(conn.id);
    conn.yonsPrefs = {
      mode: YONS_MODES.has(prefs.mode) ? prefs.mode : 'video',
      language: YONS_LANGUAGES.has(prefs.language) ? prefs.language : 'any',
      ownLanguage: YONS_LANGUAGES.has(prefs.ownLanguage) && prefs.ownLanguage !== 'any' ? prefs.ownLanguage : 'ar',
      country: YONS_COUNTRIES.has(prefs.country) ? prefs.country : 'any',
      ownCountry: YONS_COUNTRIES.has(prefs.ownCountry) ? prefs.ownCountry : 'any',
    };
    yonsFindPartner(conn);
    return;
  }
  if (msg.type === 'signal') {
    const other = partner();
    if (!other || yonsRateLimited(conn, 'signal', 300, 60_000)) return;
    if (yonsValidSignal(payload)) yonsSend(other, 'signal', payload);
    return;
  }
  if (msg.type === 'chat-message') {
    const other = partner();
    if ((!other && !conn.yonsAiPartner) || yonsRateLimited(conn, 'chat', 60, 60_000)) return;
    const clean = yonsCleanText(payload, 1000);
    if (!clean) return;
    const lowerText = clean.toLowerCase();
    conn.yonsLastMessages = (conn.yonsLastMessages || []).filter((m) => Date.now() - m.at < 30000);
    conn.yonsLastMessages.push({ text: lowerText, at: Date.now() });
    const repeats = conn.yonsLastMessages.filter((m) => m.text === lowerText).length;
    if (repeats >= 5) { yonsAutoBan(conn, 1); return; }
    if (YONS_SEVERE_WORDS.some((w) => lowerText.includes(w))) {
      conn.yonsWarnings = (conn.yonsWarnings || 0) + 1;
      if (conn.yonsWarnings >= 3) { yonsAutoBan(conn, 1); return; }
      return yonsSend(conn, 'message-blocked', { warnings: conn.yonsWarnings });
    }
    if (conn.yonsAiPartner && !other) {
      setTimeout(() => {
        if (!conn.closed && conn.yonsAiPartner) yonsSend(conn, 'chat-message', { text: yonsAiReply(clean, conn), nickname: 'ليان 🤖' });
      }, 900);
    } else {
      yonsSend(other, 'chat-message', { text: clean, nickname: conn.yonsNickname || 'ضيف' });
    }
    return;
  }
  if (msg.type === 'gift') {
    const other = partner();
    if ((!other && !conn.yonsAiPartner) || yonsRateLimited(conn, 'gift', 30, 60_000)) return;
    if (conn.yonsAiPartner && !other) {
      setTimeout(() => { if (!conn.closed && conn.yonsAiPartner) yonsSend(conn, 'chat-message', { text: 'شكرًا على الهدية 🌸', nickname: 'ليان 🤖' }); }, 700);
      return;
    }
    const id = payload && typeof payload === 'object' ? String(payload.id || '') : '';
    if (YONS_GIFT_IDS.has(id)) yonsSend(other, 'gift', { id, nickname: conn.yonsNickname || 'ضيف' });
    return;
  }
  if (msg.type === 'voice-message') {
    const other = partner();
    if (!other || yonsRateLimited(conn, 'voice', 20, 60_000)) return;
    if (!payload || typeof payload !== 'object') return;
    const data = typeof payload.data === 'string' ? payload.data : '';
    if (!/^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(data) || data.length > 340_000) return;
    const seconds = Math.min(30, Math.max(0, Number(payload.seconds) || 0));
    yonsSend(other, 'voice-message', { data, seconds, nickname: conn.yonsNickname || 'ضيف' });
    return;
  }
  if (msg.type === 'report-user') {
    const other = partner();
    if (!other || yonsRateLimited(conn, 'report', 10, 60_000)) return;
    yonsChatReports.push({
      reporter: conn.id, reported: other.id,
      reason: yonsCleanText(payload, 80) || 'other',
      at: new Date().toISOString(),
    });
    if (yonsChatReports.length > 1000) yonsChatReports.splice(0, yonsChatReports.length - 1000);
    const reportedKeys = yonsIdentityKeys(other);
    const reporterKey = (yonsIdentityKeys(conn)[1] || yonsIdentityKeys(conn)[0] || conn.id);
    let shouldBan = false;
    for (const key of reportedKeys) {
      if (!yonsReportCounts.has(key)) yonsReportCounts.set(key, new Set());
      yonsReportCounts.get(key).add(reporterKey);
      if (yonsReportCounts.get(key).size >= 3) shouldBan = true;
    }
    if (shouldBan || conn.yonsOwner || conn.yonsMod) yonsAutoBan(other, 7);
    yonsDisconnectPair(conn.id, 'reported');
    yonsSend(conn, 'report-received');
    return;
  }
  if (msg.type === 'block-user') {
    const other = partner();
    if (!other) return;
    if (!yonsChatBlocked.has(conn.id)) yonsChatBlocked.set(conn.id, new Set());
    yonsChatBlocked.get(conn.id).add(other.id);
    yonsDisconnectPair(conn.id, 'blocked');
    yonsSend(conn, 'user-blocked');
    return;
  }
  if (msg.type === 'owner-login') {
    if (yonsRateLimited(conn, 'owner-login', 5, 600_000)) return yonsSend(conn, 'rate-limited');
    const password = payload && typeof payload === 'object' ? String(payload.password || '') : '';
    const cleanPw = (v) => String(v || '').normalize('NFC').replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').trim();
    conn.yonsOwner = Boolean(OWNER_PASSWORD) && timingSafeEqualStr(cleanPw(password), cleanPw(OWNER_PASSWORD));
    return yonsSend(conn, 'owner-status', { owner: conn.yonsOwner, mod: Boolean(conn.yonsMod) });
  }
  if (msg.type === 'owner-action') {
    if (!conn.yonsOwner) return yonsSend(conn, 'owner-status', { owner: false, mod: Boolean(conn.yonsMod) });
    const action = payload && typeof payload === 'object' ? String(payload.action || '') : '';
    const nickname = yonsCleanText(payload && payload.nickname, 24);
    if (action === 'unban-all') {
      yonsAutoBans.clear(); yonsReportCounts.clear();
      return yonsSend(conn, 'owner-done', { action });
    }
    const target = [...yonsChatConns.values()].find((c) => (c.yonsNickname || '') === nickname);
    if (action === 'make-mod' && target) {
      target.yonsMod = true;
      yonsSend(target, 'owner-status', { owner: Boolean(target.yonsOwner), mod: true });
      return yonsSend(conn, 'owner-done', { action, nickname });
    }
    if (action === 'remove-mod' && target) {
      target.yonsMod = false;
      yonsSend(target, 'owner-status', { owner: Boolean(target.yonsOwner), mod: false });
      return yonsSend(conn, 'owner-done', { action, nickname });
    }
    if (action === 'ban-partner') {
      const other = partner();
      if (other) yonsAutoBan(other, 7);
      return yonsSend(conn, 'owner-done', { action });
    }
    return yonsSend(conn, 'owner-done', { action, notFound: true });
  }
  if (msg.type === 'leave-chat') {
    conn.yonsAiPartner = false; clearTimeout(conn.yonsAiTimer); clearInterval(conn.yonsAiChatTimer);
    yonsChatWaiting.delete(conn.id);
    yonsDisconnectPair(conn.id);
  }
}
function handleYonsChatDisconnect(conn) {
  conn.yonsAiPartner = false; clearTimeout(conn.yonsAiTimer); clearInterval(conn.yonsAiChatTimer);
  yonsChatWaiting.delete(conn.id);
  yonsChatBlocked.delete(conn.id);
  yonsDisconnectPair(conn.id);
  yonsChatConns.delete(conn.id);
  yonsBroadcastOnline();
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
    if (commBanned(c, grant.key) || commGroupBanned(grp, grant.key) ||
        (grant.key !== lower(OWNER_USERNAME) && state.globalBans[grant.key])) {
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
    if (!sessionStillValid(grant.sessionHash)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return;
    }
    // مقعد صوت واحد لكل حساب بنفس الغرفة: الاتصال الجديد يبدّل القديم
    for (const peer of commVoicePeers(voiceRoomId)) {
      if (peer.key === grant.key) { try { peer.conn.close(1000, 'replaced'); } catch (e) {} }
    }
    const conn = new WsConnection(socket, {
      username: grant.username, displayName: grant.username, role: grant.role,
      sessionHash: grant.sessionHash,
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
  if (url.pathname === '/ws-yons-chat') {
    const ip = clientIp(req);
    let sameIp = 0;
    for (const c of yonsChatConns.values()) if (c.ip === ip) sameIp++;
    if (yonsChatConns.size >= 500 || sameIp >= 20) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n'); socket.destroy(); return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const conn = new WsConnection(socket, { username: 'yons-guest', displayName: 'ضيف', role: 'guest' });
    conn.kind = 'yonschat';
    conn.ip = ip;
    conn.yonsNickname = 'ضيف';
    yonsChatConns.set(conn.id, conn);
    yonsBroadcastOnline();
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
  const conn = new WsConnection(socket, { username: sess.username, displayName: sess.displayName || sess.username, role: sess.role, sessionHash: sessionHashFromRequest(req) });
  conn.ip = clientIp(req);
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
    if (!sessionStillValid(conn.account.sessionHash)) { conn.close(1000, 'session-expired'); continue; }
    if (!conn.alive) { conn.close(1001, 'timeout'); continue; }
    conn.alive = false;
    conn.ping();
  }
  for (const room of commVoiceRooms.values()) {
    for (const peer of [...room.values()]) {
      const conn = peer.conn;
      if (!sessionStillValid(conn.account.sessionHash)) { conn.close(1000, 'session-expired'); continue; }
      if (!conn.alive) { conn.close(1001, 'timeout'); continue; }
      conn.alive = false;
      conn.ping();
    }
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
function ownRoom(id) {
  const key = String(id || '');
  return Object.prototype.hasOwnProperty.call(state.rooms, key) ? state.rooms[key] : null;
}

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
  return Object.values(state.rooms).filter((r) => !r.callRoom) // مكالمات خاصة مخفية من القائمة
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
      topRooms: Object.values(state.rooms).filter((r) => !r.callRoom).map((r) => ({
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
  const msg = { type: 'rooms', rooms: roomSummaries(), categories: state.categories, settings: publicSettings(null), market: state.market || [], topUsers: Object.values(state.users).sort((x,y)=>(y.points||0)-(x.points||0)).slice(0,10).map((u)=>({name:u.displayName||u.username, avatar:avatarOf(lower(u.username)), frame:frameOf(lower(u.username)), level:levelOf(u), points:u.points||0})) };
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
function removeFromRandomQueues(conn, wholeAccount = false) {
  let removed = false;
  for (const q of [randomCallQueue, randomVoiceQueue]) {
    for (let i = q.length - 1; i >= 0; i -= 1) {
      if (q[i] === conn || (wholeAccount &&
          lower(q[i].account.username) === lower(conn.account.username))) {
        q.splice(i, 1); removed = true;
      }
    }
  }
  return removed;
}
function clearLiveBattle(room) {
  if (!room || !room.live) return;
  const other = room.live.battleRoomId ? ownRoom(room.live.battleRoomId) : null;
  room.live.battle = null; room.live.battleRoomId = null;
  if (other && other.live && other.live.battleRoomId === room.id) {
    other.live.battle = null; other.live.battleRoomId = null;
    broadcastRoom(other);
  }
}
function cleanupLiveForConn(room, conn) {
  if (!room || !room.live) return false;
  if (room.live.hostId === conn.id) {
    clearLiveBattle(room);
    room.live = null;
    return true;
  }
  if (Array.isArray(room.live.guests) && room.live.guests.some((g) => g.id === conn.id)) {
    room.live.guests = room.live.guests.filter((g) => g.id !== conn.id);
    return true;
  }
  return false;
}
function leaveCurrentRoom(conn, notify = true) {
  const room = conn.roomId ? ownRoom(conn.roomId) : null;
  const liveChanged = cleanupLiveForConn(room, conn);
  conn.roomId = null; conn.voiceRoomId = null; conn.mic = false; conn.cam = false;
  conn.handRaised = false; conn.handRaisedAt = 0; conn.micGranted = false;
  conn.liveGuestInvite = null;
  if (liveChanged) saveState();
  if (room && notify) broadcastRoom(room);
  return room;
}
function handleDisconnect(conn) {
  removeFromRandomQueues(conn);
  const room = conn.roomId ? ownRoom(conn.roomId) : null;
  if (cleanupLiveForConn(room, conn)) saveState();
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
  conn.mutedByAdmin = Boolean(room.mutedUsers && (room.mutedUsers[lower(conn.account.username)] ||
    (conn.account.role === 'guest' && room.mutedUsers[lower(displayNameOf(conn))])));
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
      ? [...connections].find((c) => c.id === String(msg.targetId))
      : [...connections].find((c) => lower(c.account.username) ===
          lower(cleanText(msg.targetUsername, 64))) || null;
    const targetName = targetConn ? targetConn.account.username : cleanText(msg.targetUsername, 64);
    if (!targetName || RESERVED_USER_KEYS.has(lower(targetName))) return fail(conn, 'اختر مستخدمًا صحيحًا.');
    if (lower(targetName) === lower(OWNER_USERNAME)) return fail(conn, 'لا يمكن حظر مالك المنصة.');
    if (action === 'globalBan') {
      state.globalBans[lower(targetName)] = {
        username: targetName,
        displayName: targetConn ? displayNameOf(targetConn) : targetName, at: Date.now(),
      };
      // الزائر معرّفه يتجدد كل جلسة، فالحظر ينحفظ باسمه المعروض كمان
      if (targetConn && targetConn.account.role === 'guest') {
        state.globalBans[lower(displayNameOf(targetConn))] = {
          username: displayNameOf(targetConn), displayName: displayNameOf(targetConn),
          guestName: true, at: Date.now(),
        };
      }
      for (const key of Object.keys(state.sessions)) {
        if (lower(state.sessions[key].username) === lower(targetName)) delete state.sessions[key];
      }
      saveState();
      sfuBestEffort('global-ban remove', sfuRemoveEverywhere(targetName));
      // ويفصل صوت مجتمعي أيضًا، مو بس اتصالات الشات
      for (const peers of commVoiceRooms.values()) {
        for (const peer of [...peers.values()]) {
          if (peer.key === lower(targetName)) {
            try { peer.conn.send({ type: 'voiceBanned', commId: peer.commId, scope: 'global' }); } catch (e) {}
            try { peer.conn.close(1000, 'global-ban'); } catch (e) {}
          }
        }
      }
      for (const [t, v] of commVoiceTokens) {
        if (v.key === lower(targetName)) commVoiceTokens.delete(t);
      }
      for (const target of connsOfUsername(targetName)) {
        target.send({ type: 'kicked', global: true, reason: 'حظرك صاحب المنصة من المنصة كلها.' });
        target.close(1000, 'global-ban');
      }
    } else {
      delete state.globalBans[lower(targetName)];
      for (const [k, v] of Object.entries(state.globalBans)) {
        if (v && v.guestName && lower(v.displayName) === lower(targetName)) {
          delete state.globalBans[k];
        }
      }
      saveState();
    }
    broadcastPresence();
    return;
  }

  const room = ownRoom(msg.roomId || conn.roomId);
  if (!room) return fail(conn, 'الغرفة غير موجودة.');
  const role = roomRole(conn, room);
  if (role === 'mod' && conn.roomId !== room.id) {
    return fail(conn, 'المشرف يدير الغرفة وهو حاضر فيها فقط.');
  }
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
      clearLiveBattle(room); room.live = null;
      sfuBestEffort('delete room', sfuDeleteChatRoom(room));
      for (const member of roomMembers(room.id)) {
        member.send({ type: 'roomClosed', roomId: room.id, reason: 'أغلق صاحب المنصة هذه الغرفة.' });
        member.roomId = null; member.voiceRoomId = null; member.mic = false; member.cam = false;
        member.handRaised = false; member.micGranted = false;
      }
      // غرفة أساسية محذوفة قصدًا ما ترجع بعد إعادة التشغيل
      if (SEED_ROOMS.some((seed) => lower(seed.name) === lower(room.name))) {
        if (!Array.isArray(state.deletedSeedRooms)) state.deletedSeedRooms = [];
        if (!state.deletedSeedRooms.includes(lower(room.name))) {
          state.deletedSeedRooms.push(lower(room.name));
        }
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
        return fail(conn, 'يجب أن يكون عند المشرف حساب مسجل، لا حساب زائر.');
      }
      const newRank = ['green', 'blue', 'purple', 'gold'].includes(msg.rank) ? msg.rank : 'green';
      if (role === 'mod' && !(actorRank > targetRank && actorRank > MOD_RANK_SCORE[newRank])) {
        return fail(conn, 'المشرف يستطيع ترقية من هو تحته فقط وإلى رتبة تحت رتبته، والترقية الأعلى لصاحب الغرفة والمالك.');
      }
      room.mods[lower(targetName)] = targetName;
      room.modRanks[lower(targetName)] = newRank;
      break;
    }
    case 'demote':
      if (!targetName || targetRole === 'owner' || targetRole === 'roomOwner') return fail(conn, 'اختر مستخدمًا صحيحًا.');
      if (role === 'mod' && actorRank <= targetRank) {
        return fail(conn, 'المشرف لا يعزل من رتبته أعلى منه أو تساويه، فالعزل لصاحب الغرفة والمالك.');
      }
      delete room.mods[lower(targetName)];
      delete room.modRanks[lower(targetName)];
      for (const target of targetConns) {
        target.micGranted = false; target.mic = false; target.cam = false;
        target.send({ type: 'micPermission', granted: false, roomId: room.id,
          voiceRoomId: target.voiceRoomId });
      }
      sfuBestEffort('demote publish', sfuSetPublish(room, targetName, false));
      break;
    case 'kick':
    case 'ban': {
      if (!targetName) return fail(conn, 'اختر مستخدمًا صحيحًا.');
      if (targetRole === 'owner') return fail(conn, 'لا يمكن طرد مالك المنصة.');
      if (targetRole === 'roomOwner' && role !== 'owner') return fail(conn, 'صاحب الغرفة لا يطرده إلا مالك المنصة.');
      if (targetRole === 'mod' && role === 'mod') return fail(conn, 'المشرف لا يطرد مشرفًا آخر.');
      if (action === 'ban') {
        room.bans[lower(targetName)] = targetName;
        room.banAliases = room.banAliases || {};
        for (const tc of targetConns) {
          if (tc.account.role === 'guest') {
            room.bans[lower(displayNameOf(tc))] = displayNameOf(tc);
            room.banAliases[lower(targetName)] = lower(displayNameOf(tc));
            room.banAliases[lower(displayNameOf(tc))] = lower(targetName);
          }
        }
        delete room.mods[lower(targetName)];
        delete room.modRanks[lower(targetName)];
      }
      sfuBestEffort('kick/ban remove', sfuRemoveFromRoom(room, targetName));
      for (const target of targetConns) {
        cleanupLiveForConn(room, target);
        target.send({ type: 'kicked', roomId: room.id, banned: action === 'ban',
          reason: action === 'ban' ? 'حُظرت من هذه الغرفة.' : 'طُردت من هذه الغرفة.' });
        target.roomId = null; target.voiceRoomId = null; target.mic = false; target.cam = false;
        target.handRaised = false; target.micGranted = false; target.liveGuestInvite = null;
      }
      break;
    }
    case 'unban':
      if (targetName) {
        const keys = new Set([lower(targetName)]);
        const alias = room.banAliases && room.banAliases[lower(targetName)];
        if (alias) keys.add(lower(alias));
        for (const tc of targetConns) keys.add(lower(displayNameOf(tc)));
        // حظر زائر قديم بلا alias: إذا القيمة نفس الاسم المطلوب، شيل مفتاحها كمان
        for (const [k, v] of Object.entries(room.bans || {})) {
          if (lower(v) === lower(targetName)) keys.add(k);
        }
        for (const k of keys) {
          delete room.bans[k];
          if (room.banAliases) delete room.banAliases[k];
        }
      }
      break;
    case 'mute':
    case 'unmute': {
      if (!targetName) return fail(conn, 'اختر مستخدمًا صحيحًا.');
      if (role === 'mod' && targetRole === 'mod' && actorRank <= targetRank) {
        return fail(conn, 'المشرف لا يكتم مشرفًا رتبته أعلى منه أو تساويه.');
      }
      if (targetRole === 'owner' && role !== 'owner') return fail(conn, 'لا يمكن كتم مالك المنصة.');
      if (targetRole === 'roomOwner' && role !== 'owner') return fail(conn, 'صاحب الغرفة لا يكتمه إلا مالك المنصة.');
      room.mutedUsers = room.mutedUsers || {};
      const muteKeys = [lower(targetName),
        ...targetConns.filter((tc) => tc.account.role === 'guest')
          .map((tc) => lower(displayNameOf(tc)))];
      if (action === 'mute') for (const k of muteKeys) room.mutedUsers[k] = true;
      else for (const k of muteKeys) delete room.mutedUsers[k];
      sfuBestEffort('mute', sfuSetMuted(room, targetName, action === 'mute'));
      for (const target of targetConns) {
        target.mutedByAdmin = action === 'mute';
        if (target.mutedByAdmin) { target.mic = false; target.cam = false; }
        target.send({ type: 'forceMute', muted: target.mutedByAdmin });
      }
      sfuBestEffort('mute publish', sfuSetPublish(room, targetName,
        action === 'unmute' && targetConns.some((c) => c.micGranted)));
      break;
    }
    case 'createChannel': {
      const name = cleanText(msg.name, 40);
      if (!name) return fail(conn, 'اكتب اسم القناة.');
      if (room.channels.length >= 30) return fail(conn, 'بلغت الحد الأقصى للقنوات.');
      room.channels.push({ id: newId(), name, messages: [] });
      break;
    }
    case 'deleteChannel':
      if (room.channels.length <= 1) return fail(conn, 'يجب أن تبقى قناة واحدة على الأقل.');
      room.channels = room.channels.filter((c) => c.id !== msg.channelId);
      break;
    case 'createVoice': {
      const name = cleanText(msg.name, 40);
      if (!name) return fail(conn, 'اكتب اسم الغرفة الصوتية.');
      if (room.voiceRooms.length >= 20) return fail(conn, 'بلغت الحد الأقصى للغرف الصوتية.');
      room.voiceRooms.push({ id: newId(), name });
      break;
    }
    case 'deleteVoice':
      if (room.voiceRooms.length <= 1) return fail(conn, 'يجب أن تبقى غرفة صوتية واحدة على الأقل.');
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
      if (role === 'mod' && targetRole === 'mod' && actorRank <= targetRank) {
        return fail(conn, 'المشرف لا يتحكم بميكروفون مشرف رتبته أعلى منه أو تساويه.');
      }
      if (action === 'grantMic' && targetConns.some((c) => c.mutedByAdmin)) {
        return fail(conn, 'هذا الشخص مكتوم من المشرف، ففك الكتم أولًا ثم أعطه الميكروفون.');
      }
      if (action === 'revokeMic' && targetRole === 'owner' && role !== 'owner') return fail(conn, 'لا يمكن سحب ميكروفون مالك المنصة.');
      if (action === 'revokeMic' && targetRole === 'roomOwner' && role !== 'owner') {
        return fail(conn, 'ميكروفون صاحب الغرفة لا يسحبه إلا مالك المنصة.');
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
      // تحقق كل الحقول أولًا، وبعدها طبّق دفعة واحدة: طلب مرفوض ما يترك
      // نص تعديلات مطبقة وراه
      const patch = {};
      if (msg.name !== undefined) {
        patch.name = cleanText(msg.name, 48);
        if (!patch.name) return fail(conn, 'اكتب اسم الغرفة.');
      }
      if (msg.category !== undefined) {
        if (!CATEGORY_IDS.has(String(msg.category))) return fail(conn, 'تصنيف غير معروف.');
        patch.category = String(msg.category);
      }
      if (msg.topic !== undefined) {
        if (typeof msg.topic !== 'string') return fail(conn, 'موضوع الغرفة نص فقط.');
        patch.topic = cleanText(msg.topic, 160);
      }
      if (msg.capacity !== undefined) {
        if (!Number.isFinite(Number(msg.capacity))) return fail(conn, 'سعة الغرفة رقم فقط.');
        const capLimit = isPlatformOwner(conn) || room.premiumUntil > Date.now() ? 1000
          : isVip(conn.account.username) ? 500 : 200;
        patch.capacity = Math.min(cleanCapacity(msg.capacity, room.capacity), capLimit);
      }
      if (msg.vipOnly !== undefined) {
        if (msg.vipOnly && !isPlatformOwner(conn) && !isVip(conn.account.username) &&
            !(room.premiumUntil > Date.now())) {
          return fail(conn, 'الغرفة الخاصة بأعضاء VIP من مزايا VIP أو الغرفة المميزة.');
        }
        patch.vipOnly = Boolean(msg.vipOnly);
      }
      if (msg.password !== undefined) {
        if (typeof msg.password !== 'string') return fail(conn, 'كلمة سر الغرفة نص فقط.');
        if (msg.password && msg.password.length < 4) {
          return fail(conn, 'كلمة سر الغرفة ٤ أحرف على الأقل، أو اتركها فارغة للإلغاء.');
        }
        patch.passwordHash = msg.password ? hashPassword(msg.password) : null;
      }
      Object.assign(room, patch);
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

/* حد محاولات كلمة سر الغرفة: لكل مستخدم+غرفة، قفل مؤقت بعد ٥ غلطات.
 * الزائر يُحسب باسمه المعروض (معرّفه يتجدد كل دخول). بالذاكرة فقط. */
const roomPwAttempts = new Map(); // key|roomId -> {fails, lockedUntil}
function roomPwLocked(keys) {
  const now = Date.now();
  let until = 0;
  for (const key of keys) {
    const att = roomPwAttempts.get(key);
    if (att && att.lockedUntil > now) until = Math.max(until, att.lockedUntil);
  }
  return until;
}
function noteRoomPwFailure(keys) {
  const now = Date.now();
  if (roomPwAttempts.size > 5000) {
    for (const [k, att] of roomPwAttempts) {
      if (!att || (att.lockedUntil <= now && now - (att.at || 0) > 10 * 60 * 1000)) {
        roomPwAttempts.delete(k);
      }
    }
    while (roomPwAttempts.size > 5000) {
      roomPwAttempts.delete(roomPwAttempts.keys().next().value);
    }
  }
  for (const { key, max } of keys) {
    const att = roomPwAttempts.get(key);
    const rec = att && att.lockedUntil <= now && att.fails < max && now - (att.at || 0) < 10 * 60 * 1000
      ? att : { fails: 0, lockedUntil: 0, at: now };
    rec.fails += 1; rec.at = now;
    if (rec.fails >= max) { rec.lockedUntil = now + 5 * 60 * 1000; rec.fails = 0; }
    roomPwAttempts.set(key, rec);
  }
}
const accountRateKey = (conn) => conn.account.role === 'guest'
  ? 'guest:' + lower(displayNameOf(conn)) + ':' + (conn.ip || 'unknown')
  : lower(conn.account.username);
function handleMessage(conn, msg) {
  if (!msg || typeof msg.type !== 'string') return;
  if (state.globalBans[lower(conn.account.username)] && !isPlatformOwner(conn)) {
    conn.send({ type: 'kicked', global: true, reason: 'حظرك صاحب المنصة من المنصة كلها.' });
    return conn.close(1000, 'global-ban');
  }
  switch (msg.type) {
    case 'createRoom': {
      if (conn.account.role === 'guest') {
        return fail(conn, 'الزائر يستطيع دخول الغرف والتكلم، لكن إنشاء غرفة يحتاج إلى حساب مسجل.');
      }
      const name = cleanText(msg.name, 48);
      if (!name) return fail(conn, 'اكتب اسم الغرفة.');
      const password = typeof msg.password === 'string' ? msg.password : '';
      if (password && password.length < 4) return fail(conn, 'كلمة سر الغرفة ٤ أحرف على الأقل.');
      const owned = Object.values(state.rooms)
        .filter((r) => lower(r.ownerUsername) === lower(conn.account.username)).length;
      const roomLimit = isPlatformOwner(conn) ? 100 : isVip(conn.account.username) ? 25 : 10;
      if (owned >= roomLimit) return fail(conn, `بلغت الحد الأقصى لغرفك (${roomLimit}).`);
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
      removeFromRandomQueues(conn, true);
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
      notifyUser(request.ownerUsername, `وافق مالك المنصة على غرفتك «${room.name}» وأصبحت مفتوحة.`, 'room');
      return;
    }
    case 'joinRoom': {
      const room = ownRoom(msg.roomId);
      if (!room) return fail(conn, 'الغرفة غير موجودة.');
      const role = roomRole(conn, room);
      // غرفة مكالمة خاصة: الطرفان بس (ومالك المنصة فوق الكل كالعادة)
      if (room.callRoom && role !== 'owner' &&
          !(room.callParticipants || []).includes(lower(conn.account.username))) {
        return fail(conn, 'هذه مكالمة خاصة بين شخصين، فلا تستطيع دخولها.');
      }
      if (role !== 'owner' && (room.bans[lower(conn.account.username)] ||
          (conn.account.role === 'guest' && room.bans[lower(displayNameOf(conn))]))) {
        return fail(conn, 'أنت محظور من هذه الغرفة.');
      }
      if (room.locked && !canModerate(conn, room)) return fail(conn, 'الغرفة مقفلة حاليًا.');
      if (room.vipOnly && !canModerate(conn, room) && !isVip(conn.account.username)) {
        return fail(conn, 'هذه غرفة خاصة بأعضاء VIP والمشرفين.');
      }
      if (room.passwordHash && !canModerate(conn, room)) {
        const identityKey = (conn.account.role === 'guest'
          ? 'guest:' + lower(displayNameOf(conn)) : lower(conn.account.username)) + '|' + room.id;
        const ipKey = 'ip:' + (conn.ip || 'unknown') + '|' + room.id;
        const lockedUntil = roomPwLocked([identityKey, ipKey]);
        if (lockedUntil > Date.now()) {
          return fail(conn, 'محاولات كثيرة على كلمة سر الغرفة. انتظر ' +
            Math.ceil((lockedUntil - Date.now()) / 60000) + ' دقيقة وحاول مجددًا.');
        }
        const pw = typeof msg.password === 'string' ? msg.password : '';
        if (!pw || !verifyPassword(pw, room.passwordHash)) {
          if (pw) { // الغلطة الفعلية بس تنحسب، وتغيير اسم الزائر ما يصفّر حد IP
            noteRoomPwFailure([{ key: identityKey, max: 5 }, { key: ipKey, max: 20 }]);
          }
          conn.send({ type: 'roomPasswordRequired', roomId: room.id, roomName: room.name });
          return fail(conn, 'هذه الغرفة محمية بكلمة سر.');
        }
        roomPwAttempts.delete(identityKey);
      }
      if (conn.roomId !== room.id && role !== 'owner' &&
          roomMembers(room.id).length >= room.capacity) {
        return fail(conn, 'الغرفة ممتلئة حاليًا.');
      }
      removeFromRandomQueues(conn, true);
      joinRoom(conn, room);
      return;
    }
    case 'randomCall': {
      if (commRateLimited(accountRateKey(conn), 'random-call', 30, 60 * 1000)) {
        return fail(conn, 'طلبات مكالمة عشوائية كثيرة بسرعة، انتظر قليلًا.');
      }
      const inCall = [...connections].some((c) =>
        lower(c.account.username) === lower(conn.account.username) && c.roomId &&
        ownRoom(c.roomId) && ownRoom(c.roomId).callRoom);
      if (inCall) {
        removeFromRandomQueues(conn, true);
        return fail(conn, 'أنت في مكالمة خاصة الآن، اخرج منها أولًا.');
      }
      const queue = msg.mode === 'voice' ? randomVoiceQueue : randomCallQueue;
      const otherQueue = msg.mode === 'voice' ? randomCallQueue : randomVoiceQueue;
      const qi = queue.indexOf(conn);
      if (qi >= 0) { queue.splice(qi, 1); conn.send({ type: 'randomWaiting', waiting: false, mode: msg.mode || 'video' }); return; }
      // مقعد انتظار واحد للحساب كله، مو لكل تبويب/اتصال
      removeFromRandomQueues(conn, true);
      conn.priorityRandom = Boolean(msg.priority);
      const partner = queue.find((c) => c !== conn &&
        lower(c.account.username) !== lower(conn.account.username) &&
        sessionStillValid(c.account.sessionHash) &&
        !(c.roomId && ownRoom(c.roomId) && ownRoom(c.roomId).callRoom));
      if (!partner) {
        if (conn.priorityRandom) queue.unshift(conn); else queue.push(conn);
        conn.send({ type: 'randomWaiting', waiting: true, mode: msg.mode || 'video' });
        return;
      }
      queue.splice(queue.indexOf(partner), 1);
      for (const q of [randomCallQueue, randomVoiceQueue]) {
        for (const c of [partner, conn]) {
          const ix = q.indexOf(c); if (ix >= 0) q.splice(ix, 1);
        }
      }
      for (const c of [partner, conn]) c.priorityRandom = false; // الأولوية مجانية
      const room = makeRoom({ name: msg.mode === 'voice' ? '🎙️ مكالمة صوت عشوائية' : '📹 مكالمة عشوائية', ownerUsername: OWNER_USERNAME, topic: msg.mode === 'voice' ? 'مكالمة صوت عشوائية بين شخصين' : 'مكالمة فيديو عشوائية بين شخصين', capacity: 2 });
      room.expiresAt = Date.now() + 60 * 60 * 1000;
      room.privateEnabled = true;
      room.callRoom = true; room.capacity = 2;
      room.callParticipants = [lower(partner.account.username), lower(conn.account.username)];
      state.rooms[room.id] = room;
      saveState(); broadcastPresence();
      for (const c of [partner, conn]) {
        joinRoom(c, room);
        c.send({ type: 'randomMatched', roomId: room.id, voiceRoomId: room.voiceRooms[0].id, mode: msg.mode || 'video' });
      }
      return;
    }
    case 'leaveRoom': {
      removeFromRandomQueues(conn, true);
      leaveCurrentRoom(conn);
      conn.send({ type: 'leftRoom' });
      broadcastPresence();
      return;
    }
    case 'admin': return handleAdmin(conn, msg);
    case 'chat': {
      const room = state.rooms[conn.roomId];
      if (!room) return fail(conn, 'ادخل غرفة أولًا.');
      if (conn.mutedByAdmin) {
        return fail(conn, 'كتمك المشرف في هذه الغرفة، فلا تستطيع الكتابة الآن.');
      }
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
      if (commRateLimited(accountRateKey(conn), 'chat-account', 20, 10000)) {
        return fail(conn, 'أرسلت رسائل كثيرة بسرعة من حسابك. انتظر قليلًا.');
      }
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
      // والصوتيات الكبيرة مثلها: آخر ١٠ رسائل صوتية بالقناة بس تبقى بالحالة
      let keptAudio = 0;
      for (let i = channel.messages.length - 1; i >= 0; i -= 1) {
        if (!channel.messages[i].audio) continue;
        keptAudio += 1;
        if (keptAudio > 10) { delete channel.messages[i].audio; channel.messages[i].text ||= '🎤 رسالة صوتية قديمة'; }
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
      conn.postTimes = (conn.postTimes || []).filter((t) => Date.now() - t < 60 * 1000);
      if (conn.postTimes.length >= 10) return fail(conn, 'منشورات كثيرة بسرعة، انتظر قليلًا.');
      conn.postTimes.push(Date.now());
      state.posts.push({ id: newId(), authorUsername: conn.account.username, authorDisplayName: displayNameOf(conn),
        text, image: image || undefined, videoId: videoId || undefined, likes: [], comments: [], at: Date.now() });
      { const u = userRecord(conn.account.username);
        if (u && Date.now() - (u.lastPostPointsAt || 0) >= 60 * 60 * 1000) {
          u.points = (u.points || 0) + 5; u.lastPostPointsAt = Date.now();
        } } if (state.posts.length > 200) state.posts = state.posts.slice(-200);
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
      if (commRateLimited(accountRateKey(conn), 'story', 10, 60 * 60 * 1000)) return fail(conn, 'قصص كثيرة بسرعة، انتظر قليلًا.');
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
        return fail(conn, 'تستطيع حذف قصتك فقط، ومالك المنصة يستطيع حذف أي قصة.');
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
      if (conn.account.role === 'guest') return sendError(conn, 'السوق يحتاج حسابًا مسجلًا.');
      if (commRateLimited(accountRateKey(conn), 'market', 10, 60 * 60 * 1000)) return sendError(conn, 'إعلانات سوق كثيرة بسرعة، انتظر قليلًا.');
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
        return fail(conn, 'تستطيع حذف منشورك فقط، ومالك المنصة يستطيع حذف أي منشور.');
      }
      state.posts.splice(idx, 1);
      saveState(); broadcastPosts();
      return;
    }
    case 'profile': {
      if (conn.account.role === 'guest') return fail(conn, 'الملف الشخصي يحتاج حسابًا مسجلًا.');
      const user = ensureUserFields(userRecord(conn.account.username));
      if (!user) { // المالك: ملفه بلا سجل مستخدم، الصورة عبر /api/avatar
        if (msg.hideOnline !== undefined) setPresenceHidden(lower(conn.account.username), Boolean(msg.hideOnline));
        conn.send({ type: 'profile', profile: publicProfile(conn.account.username) });
        broadcastPresence();
        return;
      }
      if (msg.bio !== undefined) user.bio = cleanText(msg.bio, 240);
      if (msg.hideOnline !== undefined) setPresenceHidden(lower(conn.account.username), Boolean(msg.hideOnline));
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
      const addUnique = (arr, v) => {
        if (arr.map(lower).includes(lower(v))) return false;
        arr.push(v); return true;
      };
      const removeValue = (arr, v) => arr.filter((x) => lower(x) !== lower(v));
      if (msg.type === 'follow') {
        const newlyFollowing = addUnique(me.following, target.username);
        addUnique(target.followers, me.username);
        // الإشعار عند متابعة جديدة فعلًا بس، مو كل تكرار للطلب
        if (newlyFollowing) notifyUser(target.username, `${displayNameOf(conn)} بدأ متابعتك.`, 'follow');
      } else if (msg.type === 'unfollow') {
        me.following = removeValue(me.following, target.username);
        target.followers = removeValue(target.followers, me.username);
      } else if (msg.type === 'friendRequest') {
        if (commRateLimited(accountRateKey(conn), 'friend-request', 20, 60 * 60 * 1000)) {
          return fail(conn, 'طلبات صداقة كثيرة بسرعة، انتظر قليلًا.');
        }
        const newlyRequested = addUnique(target.friendRequests, me.username);
        if (newlyRequested) notifyUser(target.username, `${displayNameOf(conn)} أرسل لك طلب صداقة.`, 'friend');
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
      if (!conn.nearby || Date.now() - conn.nearby.at >= 15 * 60 * 1000) {
        return fail(conn, 'فعّل «أصدقاء بالقرب» أولًا حتى تستدعي قريبًا 📍');
      }
      if (Date.now() - (conn.lastNearbyCallAt || 0) < 30 * 1000) {
        return fail(conn, 'استدعاءات كثيرة بسرعة، انتظر قليلًا.');
      }
      const target = [...connections].find((c) => lower(c.account.username) === lower(msg.targetUsername || '') && c.account.role !== 'guest');
      if (!target) return fail(conn, 'هذا العضو غير متصل الآن.');
      if (!target.nearby || Date.now() - target.nearby.at >= 15 * 60 * 1000) {
        return fail(conn, 'هذا العضو لم يفعّل «أصدقاء بالقرب».');
      }
      {
        const rad2 = (d) => d * Math.PI / 180;
        const dLat = rad2(target.nearby.lat - conn.nearby.lat);
        const dLng = rad2(target.nearby.lng - conn.nearby.lng);
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad2(conn.nearby.lat)) *
          Math.cos(rad2(target.nearby.lat)) * Math.sin(dLng / 2) ** 2;
        const km = 6371 * 2 * Math.asin(Math.sqrt(h));
        if (km > 50) return fail(conn, 'هذا العضو بعيد عنك أكثر من ٥٠ كم.');
      }
      conn.lastNearbyCallAt = Date.now();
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
      if (!callerConn) return fail(conn, 'المتصل غير متصل الآن.');
      const room = makeRoom({ name: '📹 مكالمة القريبين', ownerUsername: OWNER_USERNAME, topic: 'مكالمة فيديو بين صديقين قريبين', capacity: 2 });
      room.expiresAt = Date.now() + 60 * 60 * 1000;
      room.privateEnabled = true;
      room.callRoom = true;
      room.callParticipants = [lower(callerConn.account.username), lower(conn.account.username)];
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
      if (user.lastDailyReward === today) return fail(conn, 'حصلت على هدية اليوم. عد غدًا من أجل هدية جديدة 🎁');
      user.lastDailyReward = today;
      user.coins = Math.floor(user.coins || 0) + 20;
      addTransaction({ type: 'daily_reward', username: conn.account.username, coins: 20, balance: user.coins });
      saveState();
      conn.send({ type: 'notice', message: `🎁 مبارك! حصلت على هدية اليوم 20 عملة. رصيدك ${user.coins}.` });
      return;
    }
    case 'paidMessage': {
      const room = ownRoom(conn.roomId);
      if (!room) return fail(conn, 'ادخل غرفة أولًا.');
      if (conn.mutedByAdmin) return fail(conn, 'كتمك المشرف في هذه الغرفة، فلا تستطيع إرسال رسالة مميزة الآن.');
      if (room.safeMode && conn.account.role === 'guest' && !canModerate(conn, room)) {
        return fail(conn, 'الوضع الآمن مفعّل: الزوار يستمعون فقط في هذه الغرفة.');
      }
      if (commRateLimited(accountRateKey(conn), 'paid-message', 5, 60 * 1000)) {
        return fail(conn, 'رسائل مميزة كثيرة بسرعة، انتظر قليلًا.');
      }
      const text = filterBlockedWords(cleanText(msg.text, 300));
      if (!text) return fail(conn, 'اكتب الرسالة المميزة.');
      if ((room.safeMode || conn.account.role === 'guest') && /https?:\/\//i.test(text) && !canModerate(conn, room)) {
        return fail(conn, 'الروابط ممنوعة للزوار وفي الوضع الآمن.');
      }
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
      conn.send({ type: 'notice', message: '📣 رُفعت غرفتك إلى أعلى القائمة لمدة ساعة.' });
      return;
    }
    case 'buyFrame':
    case 'equipFrame': {
      if (conn.account.role === 'guest') return fail(conn, 'إطارات الملف الشخصي تحتاج إلى حساب مسجل وعملات 🖼️');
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
        if (room.quiz.answers[key] !== undefined) return fail(conn, 'أجبت عن هذه المسابقة أصلًا.');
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
      // الترجمة الصوتية للي معه مايك ممنوح بس، مو أي حاضر يبث نصًا باسم صوت
      if (!room || !conn.voiceRoomId || !conn.micGranted || conn.mutedByAdmin) return;
      if (commRateLimited(accountRateKey(conn), 'caption', 60, 60 * 1000)) return;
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
      if (commRateLimited(accountRateKey(conn), 'report', 10, 60 * 60 * 1000)) {
        return fail(conn, 'بلاغات كثيرة بسرعة، انتظر قليلًا.');
      }
      const duplicate = state.reports.find((r) => r.status === 'open' &&
        lower(r.reporter) === lower(conn.account.username) &&
        lower(r.targetUsername) === lower(target ? target.account.username : cleanText(msg.targetUsername, 64)) &&
        r.messageId === cleanText(msg.messageId, 80) && r.reason === reason &&
        Date.now() - (r.at || 0) < 60 * 60 * 1000);
      if (duplicate) {
        conn.send({ type: 'reportReceived', reportId: duplicate.id });
        return;
      }
      const report = { id: newId(), roomId: room ? room.id : null,
        reporter: conn.account.username, reporterName: displayNameOf(conn),
        targetUsername: target ? target.account.username : cleanText(msg.targetUsername, 64),
        targetName: target ? displayNameOf(target) : cleanText(msg.targetUsername, 64),
        messageId: cleanText(msg.messageId, 80), reason, status: 'open', at: Date.now() };
      state.reports.push(report);
      if (state.reports.length > 500) state.reports = state.reports.slice(-500);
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
      if (room && roomRole(conn, room) === 'mod' && conn.roomId !== room.id) {
        return fail(conn, 'المشرف يعالج بلاغات الغرفة وهو حاضر فيها فقط.');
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
      if (!room || !canModerate(conn, room)) return fail(conn, 'فتح الرسائل الخاصة وإغلاقها لصاحب الغرفة والمشرفين ومالك المنصة.');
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
        return fail(conn, 'اختر كمية صحيحة من العملات داخل غرفة.');
      }
      const hostName = cleanText(msg.targetUsername, 64) || room.ownerUsername;
      // الدعم لمضيف الغرفة (صاحبها) الحاضر فيها بس، مو أي حساب من برا
      if (lower(hostName) !== lower(room.ownerUsername)) {
        return fail(conn, 'دعم المضيف لصاحب الغرفة فقط 🎁');
      }
      if (!roomMembers(room.id).some((c) => lower(c.account.username) === lower(room.ownerUsername))) {
        return fail(conn, 'مضيف الغرفة غير حاضر الآن، جرّب حين يعود.');
      }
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
      const pending = Object.values(state.commerce.payoutRequests || {})
        .find((r) => r && r.status === 'pending_manual' && lower(r.username) === lower(user.username));
      if (pending) return fail(conn, 'لديك طلب سحب بانتظار مراجعة المالك أصلًا، فانتظر نتيجته أولًا.');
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
      // منع هدية النفس بالاسم أيضًا: اتصال ثانٍ لنفس الحساب مو شخص ثانٍ
      if (!target || target.id === conn.id ||
          lower(target.account.username) === lower(conn.account.username)) {
        return fail(conn, 'اختر مستخدمًا متصلًا غيرك.');
      }
      if (state.globalBans[lower(target.account.username)]) return fail(conn, 'المستخدم غير متاح.');
      if (target.account.role === 'guest') return fail(conn, 'الهدايا للحسابات المسجلة فقط، فالزائر ليس عنده رصيد تصله العملات.');
      const sender = userRecord(conn.account.username);
      const cost = isPlatformOwner(conn) ? 0 : Math.max(0, Math.floor(gift.cost || 0));
      if ((!sender && cost > 0) || (sender && Math.floor(sender.coins || 0) < cost)) {
        return fail(conn, `رصيدك غير كافٍ: الهدية ${cost} عملة ورصيدك ${sender ? Math.floor(sender.coins || 0) : 0}. اشترِ عملات من ملفك 🎁`);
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
        id: newId(), gift: { id: gift.id, name: gift.name, icon: gift.icon, cost, animated: gift.animated || '' },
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
          const oid1 = String(msg.orderId || '');
          const order = Object.prototype.hasOwnProperty.call(state.commerce.orders, oid1) ? state.commerce.orders[oid1] : null;
          if (!order) return fail(conn, 'الطلب غير موجود.');
          activateOrder(order, conn.account.username, order.provider || 'manual');
        } else if (action === 'rejectOrder') {
          const oid2 = String(msg.orderId || '');
          const order = Object.prototype.hasOwnProperty.call(state.commerce.orders, oid2) ? state.commerce.orders[oid2] : null;
          if (!order || order.status === 'activated') return fail(conn, 'الطلب غير قابل للرفض.');
          order.status = 'rejected'; order.rejectedAt = Date.now();
          audit(conn.account.username, 'order.rejected', { orderId: order.id });
          saveState();
        } else if (action === 'approvePayout' || action === 'rejectPayout') {
          const reqId = String(msg.requestId || '');
          const request = Object.prototype.hasOwnProperty.call(state.commerce.payoutRequests, reqId) ? state.commerce.payoutRequests[reqId] : null;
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
          if (Math.floor(user.coins || 0) + amount < 0) return fail(conn, 'لا يمكن أن يصبح الرصيد سالبًا.');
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
      const pmRoom = ownRoom(conn.roomId);
      const pmAllowed = isPlatformOwner(conn) || isPlatformOwner(target) ||
        (pmRoom && target.roomId === pmRoom.id && (pmRoom.privateEnabled || canModerate(conn, pmRoom)));
      if (!pmAllowed) return fail(conn, 'الرسائل الخاصة مغلقة. وصاحب الغرفة يستطيع فتحها من إدارة الغرفة.');
      if (!isPlatformOwner(target) && pmRoom && target.roomId === pmRoom.id && conn.mutedByAdmin) {
        return fail(conn, 'كتمك المشرف في هذه الغرفة، فلا تستطيع إرسال رسائل خاصة منها الآن.');
      }
      if (!isPlatformOwner(target) && pmRoom && target.roomId === pmRoom.id &&
          pmRoom.safeMode && conn.account.role === 'guest' && !canModerate(conn, pmRoom)) {
        return fail(conn, 'الوضع الآمن مفعّل: الزوار يستمعون فقط في هذه الغرفة.');
      }
      if (state.globalBans[lower(target.account.username)]) return fail(conn, 'المستخدم غير متاح.');
      const now = Date.now();
      conn.msgTimes = conn.msgTimes.filter((t) => now - t < 10000);
      if (conn.msgTimes.length >= 10) return fail(conn, 'أرسلت رسائل كثيرة بسرعة. انتظر قليلًا.');
      if (commRateLimited(accountRateKey(conn), 'chat-account', 20, 10000)) {
        return fail(conn, 'أرسلت رسائل كثيرة بسرعة من حسابك. انتظر قليلًا.');
      }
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
      if (!room || !conn.voiceRoomId) return fail(conn, 'ادخل الغرفة الصوتية أولًا ثم اطلب الميكروفون.');
      if (msg.type === 'requestMic') {
        if (conn.micGranted) return fail(conn, 'الميكروفون معك أصلًا.');
        if (conn.mutedByAdmin) return fail(conn, 'كتمك المشرف في هذه الغرفة.');
        if (!conn.handRaised) { conn.handRaised = true; conn.handRaisedAt = Date.now(); }
      } else {
        conn.handRaised = false; conn.handRaisedAt = 0;
      }
      broadcastRoom(room);
      return;
    }
    case 'deleteMessage': {
      const room = ownRoom(msg.roomId || conn.roomId);
      if (!room) return fail(conn, 'الغرفة غير موجودة.');
      if (!canModerate(conn, room)) return fail(conn, 'حذف الرسائل للمشرفين ومالك المنصة فقط.');
      if (roomRole(conn, room) === 'mod' && conn.roomId !== room.id) {
        return fail(conn, 'المشرف يحذف وهو حاضر في الغرفة فقط.');
      }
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
      const room = ownRoom(msg.roomId || conn.roomId);
      if (!room) return fail(conn, 'الغرفة غير موجودة.');
      if (!canModerate(conn, room)) return fail(conn, 'التثبيت للمشرفين ومالك المنصة فقط.');
      if (roomRole(conn, room) === 'mod' && conn.roomId !== room.id) {
        return fail(conn, 'المشرف يثبّت وهو حاضر في الغرفة فقط.');
      }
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
      if (voiceRoomId && !room.callRoom) removeFromRandomQueues(conn, true);
      const changedVoice = conn.voiceRoomId !== voiceRoomId;
      conn.voiceRoomId = voiceRoomId;
      if (!voiceRoomId) {
        conn.mic = false; conn.cam = false;
        conn.handRaised = false; conn.handRaisedAt = 0; conn.micGranted = false;
      } else if (changedVoice) {
        conn.handRaised = false; conn.handRaisedAt = 0;
        conn.micGranted = Boolean(canModerate(conn, room) ||
          (room.callRoom && (room.callParticipants || []).includes(lower(conn.account.username)))) && !conn.mutedByAdmin;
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
      if (signal.kind === 'offer' || signal.kind === 'answer') {
        const publishing = sdpPublishingKinds(signal.sdp);
        const callParticipant = room.callRoom &&
          (room.callParticipants || []).includes(lower(conn.account.username));
        const canAudio = conn.micGranted && !conn.mutedByAdmin;
        const canVideo = canAudio || canModerate(conn, room) || callParticipant;
        if ((publishing.has('audio') && !canAudio) || (publishing.has('video') && !canVideo)) {
          return fail(conn, 'الميكروفون والكاميرا يحتاجان إلى إذن قبل البث.');
        }
      }
      const now = Date.now();
      conn.signalTimes = conn.signalTimes.filter((t) => now - t < 10000);
      if (conn.signalTimes.length >= 240) return fail(conn, 'إشارات اتصال كثيرة بسرعة. انتظر قليلًا.');
      conn.signalTimes.push(now);
      target.send({
        type: 'rtcSignal', from: conn.id, fromUsername: conn.account.username,
        roomId: room.id, voiceRoomId: conn.voiceRoomId,
        signal: signal.kind === 'ice'
          ? { kind: 'ice', candidate: signal.candidate || null }
          : { kind: signal.kind, sdp: signal.sdp },
      });
      return;
    }
    case 'mediaState': {
      conn.mic = Boolean(msg.mic) && conn.micGranted && !conn.mutedByAdmin;
      const mediaRoom = ownRoom(conn.roomId);
      conn.cam = Boolean(msg.cam) && !conn.mutedByAdmin && Boolean(conn.micGranted ||
        (mediaRoom && (canModerate(conn, mediaRoom) ||
          (mediaRoom.callRoom && (mediaRoom.callParticipants || []).includes(lower(conn.account.username))))));
      const room = state.rooms[conn.roomId];
      if (room) broadcastRoom(room);
      return;
    }
    case 'liveStart': {
      if (conn.account.role === 'guest') return fail(conn, 'البث المباشر يحتاج إلى حساب مسجل 🔴');
      const room = ownRoom(conn.roomId);
      if (!room) return fail(conn, 'ادخل غرفة أولًا.');
      if (conn.mutedByAdmin) return fail(conn, 'كتمك المشرف في هذه الغرفة، فلا تستطيع فتح بث مباشر الآن.');
      if (!conn.voiceRoomId || !conn.micGranted || !conn.cam) {
        return fail(conn, 'ادخل الصوت وافتح الميكروفون والكاميرا أولًا، ثم ابدأ البث المباشر 🔴');
      }
      removeFromRandomQueues(conn, true);
      if (room.live && room.live.hostId !== conn.id) {
        const hostConn = [...connections].find((c) => c.id === room.live.hostId && c.roomId === room.id);
        if (hostConn) return fail(conn, 'يوجد بث مباشر يعمل في هذه الغرفة الآن، فلا تستطيع أخذه. انتظر حتى ينتهي أو افتح بثًا مباشرًا في غرفة أخرى 🔴');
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
      const room = ownRoom(conn.roomId);
      if (room && room.live && (room.live.hostId === conn.id || conn.isOwner ||
          isPlatformOwner(conn) || canModerate(conn, room))) {
        const guestIds = new Set((room.live.guests || []).map((g) => g.id));
        clearLiveBattle(room);
        room.live = null;
        for (const member of roomMembers(room.id)) {
          if (!guestIds.has(member.id) || canModerate(member, room)) continue;
          member.micGranted = false; member.mic = false; member.cam = false;
          member.send({ type: 'micPermission', granted: false, roomId: room.id,
            voiceRoomId: member.voiceRoomId });
        }
        broadcastRoom(room); saveState();
      }
      return;
    }
    case 'liveInviteGuest': {
      const room = state.rooms[conn.roomId];
      if (!room || !room.live || room.live.hostId !== conn.id) return fail(conn, 'ابدأ البث المباشر أولًا.');
      const target = [...connections].find((c) => c.id === String(msg.targetId || '') && c.roomId === room.id);
      if (!target) return fail(conn, 'المشاهد غير موجود.');
      if (target.liveGuestInvite && target.liveGuestInvite.hostId === conn.id &&
          Date.now() - target.liveGuestInvite.at < 30000) return;
      if (commRateLimited(accountRateKey(conn), 'live-invite', 20, 60 * 1000)) {
        return fail(conn, 'دعوات بث مباشر كثيرة بسرعة، انتظر قليلًا.');
      }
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
        return fail(conn, 'ليس عندك دعوة صعود إلى هذا البث المباشر. اطلب من المضيف أن يدعوك أولًا 🎤');
      }
      if (conn.mutedByAdmin) return fail(conn, 'كتمك المشرف في هذه الغرفة، فلا تستطيع الصعود بالميكروفون.');
      if (!conn.voiceRoomId) return fail(conn, 'ادخل الغرفة الصوتية أولًا ثم اصعد إلى البث المباشر.');
      conn.liveGuestInvite = null;
      room.live.guests = room.live.guests || [];
      if (!room.live.guests.some((g) => g.id === conn.id)) room.live.guests.push({ id: conn.id, name: displayNameOf(conn) });
      conn.micGranted = true; conn.handRaised = false;
      conn.send({ type: 'micPermission', granted: true });
      broadcastRoom(room); saveState(); return;
    }
    case 'liveBattle': {
      const room = state.rooms[conn.roomId];
      if (!room || !room.live || room.live.hostId !== conn.id) return fail(conn, 'ابدأ البث المباشر أولًا.');
      if (room.live.battle && room.live.battle.endsAt > Date.now()) {
        return fail(conn, 'أنت في معركة بث مباشر تعمل أصلًا ⚔️');
      }
      if (room.live.battle && room.live.battle.endsAt <= Date.now()) clearLiveBattle(room);
      const other = Object.values(state.rooms).find((r) => r.id !== room.id && r.live && !r.callRoom &&
        [...connections].some((c) => c.id === r.live.hostId && c.roomId === r.id) &&
        !(r.live.battle && r.live.battle.endsAt > Date.now()));
      if (!other) return fail(conn, 'لا يوجد بث مباشر آخر الآن للتحدي. دع شخصًا آخر يفتح بثًا مباشرًا في غرفة أخرى.');
      const endsAt = Date.now() + 5 * 60 * 1000;
      room.live.battle = { opponentName: other.live.hostName, opponentRoom: other.name, endsAt, myHearts: 0, theirHearts: 0 };
      other.live.battle = { opponentName: room.live.hostName, opponentRoom: room.name, endsAt, myHearts: 0, theirHearts: 0 };
      room.live.battleRoomId = other.id; other.live.battleRoomId = room.id;
      broadcastRoom(room); broadcastRoom(other); saveState(); return;
    }
    case 'liveHeart': {
      const room = state.rooms[conn.roomId];
      if (Date.now() - (conn.lastHeartAt || 0) < 1000) return;
      conn.lastHeartAt = Date.now();
      if (room && room.live) { room.live.hearts = (room.live.hearts || 0) + 1;
        if (room.live.battle && room.live.battle.endsAt <= Date.now()) clearLiveBattle(room);
        if (room.live.battle && room.live.battleRoomId && ownRoom(room.live.battleRoomId)) {
          const other = ownRoom(room.live.battleRoomId);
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

loadRemoteState().catch(async (err) => { await new Promise(r=>setTimeout(r,5000)); dbLoadFailed=false; return loadRemoteState(); }).catch((err) => { dbStatus = 'load-error: ' + err.message; console.error('تعذّر تحميل قاعدة البيانات:', err.message); }).finally(() => {
server.listen(PORT, HOST, () => {
  const addr = server.address();
  console.log(`شاتي يعمل على http://${HOST}:${addr.port}`);
  console.log(`مالك المنصة: ${OWNER_USERNAME} — فحص الصحة: http://localhost:${addr.port}/healthz`);
  console.log(mediaMode() === 'sfu'
    ? 'وضع الوسائط: LiveKit SFU ذاتي الاستضافة'
    : 'وضع الوسائط: WebRTC mesh لمجموعات صغيرة (Render)');
});
});
