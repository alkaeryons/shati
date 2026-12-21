'use strict';
const $ = (id) => document.getElementById(id);
const els = {
  auth: $('auth'), app: $('app'), sidebar: $('sidebar'),
  tabLogin: $('tabLogin'), tabRegister: $('tabRegister'), tabGuest: $('tabGuest'), authForm: $('authForm'),
  username: $('usernameInput'), password: $('passwordInput'), authSubmit: $('authSubmit'),
  usernameLabel: $('usernameLabel'), passwordLabel: $('passwordLabel'),
  authError: $('authError'),
  selfName: $('selfName'), selfRole: $('selfRole'), logout: $('logoutBtn'),
  roomList: $('roomList'), roomSearch: $('roomSearchInput'), categoryFilters: $('categoryFilters'),
  newRoom: $('newRoomInput'), createRoom: $('createRoomBtn'), createRoomBox: $('createRoomBox'),
  newRoomCategory: $('newRoomCategory'), newRoomTopic: $('newRoomTopic'),
  newRoomCapacity: $('newRoomCapacity'), newRoomPassword: $('newRoomPassword'),
  privateList: $('privateList'), postText: $('postText'), postImageBtn: $('postImageBtn'), postImageInput: $('postImageInput'), postPublishBtn: $('postPublishBtn'), postImageName: $('postImageName'), postList: $('postList'),
  ownerPanel: $('ownerPanel'), pendingRoomList: $('pendingRoomList'), onlineList: $('onlineList'), globalBanList: $('globalBanList'),
  roomTools: $('roomTools'), channelList: $('channelList'), voiceList: $('voiceList'),
  userList: $('userList'), banList: $('banList'),
  speakerList: $('speakerList'), micQueueList: $('micQueueList'), listenerList: $('listenerList'),
  newChannel: $('newChannelInput'), addChannel: $('addChannelBtn'),
  newVoice: $('newVoiceInput'), addVoice: $('addVoiceBtn'),
  invite: $('inviteBtn'), announce: $('announceBtn'), unpin: $('unpinBtn'),
  lock: $('lockBtn'), privateToggle: $('privateToggleBtn'), deleteRoom: $('deleteRoomBtn'), leaveRoom: $('leaveRoomBtn'),
  roomSettings: $('roomSettingsBtn'), feature: $('featureBtn'), clearQueue: $('clearQueueBtn'),
  roomTitle: $('roomTitle'), channelTitle: $('channelTitle'), roomTopic: $('roomTopic'), connStatus: $('connStatus'),
  pinnedBox: $('pinnedBox'), messages: $('messages'), noRoomHint: $('noRoomHint'),
  sendForm: $('sendForm'), messageInput: $('messageInput'), sendBtn: $('sendBtn'), imageBtn: $('imageBtn'), imageInput: $('imageInput'),
  appError: $('appError'), videoSection: $('videoSection'),
  activeVoiceName: $('activeVoiceName'), videoGrid: $('videoGrid'),
  micBtn: $('micBtn'), camBtn: $('camBtn'), leaveVoice: $('leaveVoiceBtn'),
  requestMic: $('requestMicBtn'), micStatus: $('micStatus'),
  voiceControls: $('voiceControls'), voiceHint: $('voiceHint'),
  requestMic2: $('requestMicBtn2'), micBtn2: $('micBtn2'), camBtn2: $('camBtn2'),
  requestMic3: $('requestMicBtn3'), micBtn3: $('micBtn3'), camBtn3: $('camBtn3'),
  commerceBox: $('commerceBox'), adsBox: $('adsBox'), pricingBox: $('pricingBox'),
  profileBox: $('profileBox'), notificationList: $('notificationList'),
  editProfile: $('editProfileBtn'), payout: $('payoutBtn'), nearbyBtn: $('nearbyBtn'), nearbyList: $('nearbyList'),
  commerceAdminBox: $('commerceAdminBox'), analyticsBox: $('analyticsBox'),
  commerceSettings: $('commerceSettingsBtn'), grantCoins: $('grantCoinsBtn'),
  ad: $('adBtn'), safety: $('safetyBtn'), stageBox: $('stageBox'),
  event: $('eventBtn'), poll: $('pollBtn'), quiz: $('quizBtn'), music: $('musicBtn'),
  safeMode: $('safeModeBtn'), tip: $('tipBtn'),
  captionBtn: $('captionBtn'), lowDataBtn: $('lowDataBtn'), captionBox: $('captionBox'),
  mediaError: $('mediaError'), menuBtn: $('menuBtn'), closeSidebar: $('closeSidebarBtn'),
};

let authMode = 'login';
let ws = null;
let self = null;          // {id, username, role: owner|user}
let rooms = [];           // ملخصات كل الغرف
let room = null;          // لقطة الغرفة الحالية
let dashboard = null;     // لوحة مالك المنصة
let activeChannelId = null;
let micOn = false;
let camOn = false;
let micTogglePromise = null;
let camTogglePromise = null;
let liveBusy = false;
let activeVoiceId = null;
let mediaMode = 'mesh'; // 'sfu' عند ضبط LiveKit على السيرفر، وإلا mesh (Render)
let iceServers = [];
let meshVoiceLimit = 12;
let categories = [{ id: 'general', label: 'عام' }, { id: 'countries', label: 'دول' }, { id: 'regions', label: 'مناطق' }];
let activeCategory = 'all';
let privateMessages = [];
let posts = [];
let stories = [];
let pendingStoryImage = '';
let pendingPostImage = '';
let pendingPostVideoId = '';
let commerce = null;
let profile = null;
let notifications = [];
let nearbyEnabled = false;
let lowData = false;
let captionsOn = false;
let speechRecognition = null;
const ROLE_LABEL = { owner: '👑 مالك المنصة', roomOwner: '⭐ صاحب الغرفة', mod: '🛡️ مشرف', member: 'عضو', guest: '👤 زائر' };
const MOD_RANKS = { green: '🟢 مشرف أخضر', blue: '🔵 مشرف أزرق', purple: '🟣 مشرف بنفسجي', gold: '🟡 مشرف ذهبي' };
const CATEGORY_LABEL = { general: 'عام', countries: 'دول', regions: 'مناطق' };
const displayName = (u) => (u && (u.displayName || u.username)) || '';
const FRAME_IDS = ['pink', 'blue', 'neon', 'gold', 'royal', 'diamond'];
const frameCls = (frame) => FRAME_IDS.includes(frame) ? ` ava-frame frame-${frame}` : '';
function avatarImg(avatar, cls, frame) {
  return avatar ? `<img class="${cls || 'avatar-img'}${frameCls(frame)}" alt="" src="${esc(avatar)}">` : '';
}
async function compressAvatar(file) {
  const img = await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('تعذّر فتح الصورة، جرّب صورة ثانية.')); };
    im.src = url;
  });
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  canvas.getContext('2d').drawImage(img,
    (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
  let out = canvas.toDataURL('image/jpeg', 0.82);
  for (const q of [0.7, 0.55, 0.4]) { if (out.length <= 120000) break; out = canvas.toDataURL('image/jpeg', q); }
  return out;
}
async function setAvatar(avatar) {
  const res = await fetch('/api/avatar', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ avatar }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'تعذّر حفظ الصورة.');
  if (self) self.avatar = data.avatar || '';
  if (profile) profile.avatar = data.avatar || '';
  renderProfile();
  return data.avatar || '';
}
const selfMember = () => room && self ? room.users.find((u) => u.id === self.id) : null;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function safeHttpsUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}
function showError(el, msg) { el.textContent = msg || ''; }
let lastOfflineNoticeAt = 0;
function send(obj) {
  const silent = obj && ['rtcSignal', 'mediaState', 'caption'].includes(obj.type);
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    if (!silent && els.appError && Date.now() - lastOfflineNoticeAt > 5000) {
      lastOfflineNoticeAt = Date.now();
      showError(els.appError, 'الاتصال مقطوع هسه — ما انبعت شي. جرّب بعد ما يرجع الاتصال.');
    }
    return false;
  }
  try { ws.send(JSON.stringify(obj)); return true; } catch { return false; }
}
const offlineMsg = 'الاتصال مقطوع هسه — ما انبعت شي، كلامك محفوظ. جرّب بعد ما يرجع الاتصال.';
function admin(action, extra) { send({ type: 'admin', action, roomId: room ? room.id : undefined, ...(extra || {}) }); }
function isOwner() { return self && self.role === 'owner'; }
function myRoomRole() { return room ? room.selfRole : null; }
function canMod() { return ['owner', 'roomOwner', 'mod'].includes(myRoomRole()); }
function canAdmin() { return ['owner', 'roomOwner'].includes(myRoomRole()); }

/* ---------- الدخول والحسابات ---------- */
function setAuthMode(mode) {
  authMode = mode;
  els.tabLogin.classList.toggle('primary', mode === 'login');
  els.tabRegister.classList.toggle('primary', mode === 'register');
  els.tabGuest.classList.toggle('primary', mode === 'guest');
  els.passwordLabel.hidden = mode === 'guest';
  els.usernameLabel.firstChild.textContent = mode === 'guest' ? 'الاسم المستعار\n        ' : 'اسم المستخدم\n        ';
  els.username.placeholder = 'مثال: أبو علي';
  els.authSubmit.textContent = mode === 'login' ? 'دخول'
    : mode === 'register' ? 'إنشاء الحساب والدخول' : 'دخول زائر بسرعة';
  els.password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  showError(els.authError, '');
}
els.tabLogin.addEventListener('click', () => setAuthMode('login'));
els.tabRegister.addEventListener('click', () => setAuthMode('register'));
els.tabGuest.addEventListener('click', () => setAuthMode('guest'));

els.authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.authError, '');
  try {
    const endpoint = authMode === 'login' ? '/api/login' : authMode === 'register' ? '/api/register' : '/api/guest';
    const res = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: (els.username.value.trim() || (authMode==='guest' ? 'زائر'+Math.floor(1000+Math.random()*9000) : '')).replace(/[\s\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, ''), password: els.password.value }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'حدث خطأ.');
    enterApp();
  } catch (err) { showError(els.authError, err.message); }
});
els.logout.addEventListener('click', async () => {
  try { await fetch('/api/logout', { method: 'POST' }); } catch { /* ignore */ }
  location.reload();
});

async function boot() {
  try {
    const res = await fetch('/api/me');
    const data = await res.json();
    if (data.user) enterApp();
    if (data.registrationOpen === false) els.tabRegister.disabled = true;
    if (data.guestsOpen === false) els.tabGuest.disabled = true;
    if (data.categories) categories = data.categories;
  } catch { /* ابقَ على شاشة الدخول */ }
}
function enterApp() {
  els.auth.hidden = true;
  els.app.hidden = false;
  document.body.classList.add('loggedIn');
  connectWs();
}
let wsReconnectDelay = 1000;
let wsReconnectTimer = null;
function connectWs() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(`${proto}//${location.host}/ws`);
  ws = socket;
  els.connStatus.textContent = 'جارٍ الاتصال…';
  socket.addEventListener('open', () => { wsReconnectDelay = 1000; els.connStatus.textContent = 'متصل'; });
  socket.addEventListener('error', () => { try { socket.close(); } catch { /* يُعالج في close */ } });
  socket.addEventListener('close', () => {
    if (ws === socket) ws = null;
    els.connStatus.textContent = 'انقطع الاتصال — إعادة الاتصال تلقائيًا…';
    clearTimeout(wsReconnectTimer);
    wsReconnectTimer = setTimeout(connectWs, wsReconnectDelay);
    wsReconnectDelay = Math.min(wsReconnectDelay * 2, 30000);
  });
  socket.addEventListener('message', (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    handleServerMessage(msg);
  });
}

function handleServerMessage(msg) {
  switch (msg.type) {
    case 'hello':
      self = msg.self;
      mediaMode = msg.mediaMode || (msg.sfuConfigured ? 'sfu' : 'mesh');
      iceServers = msg.iceServers || [];
      meshVoiceLimit = msg.meshVoiceLimit || meshVoiceLimit;
      rooms = msg.rooms || []; window.__topUsers = msg.topUsers || window.__topUsers || [];
      posts = msg.posts || posts;
      window.__posts = posts;
      window.__market = msg.market || window.__market || [];
      window.__welcomeText = (msg.settings && msg.settings.welcomeText) || msg.welcomeText || window.__welcomeText;
      stories = msg.stories || stories;
      if (msg.categories) categories = msg.categories;
      els.selfName.textContent = displayName(self);
      els.selfRole.textContent = isOwner() ? '👑 مالك المنصة — مشرف عام على كل الغرف'
        : self.role === 'guest' ? '👤 زائر — إنشاء الغرف يحتاج حسابًا' : 'عضو مسجل';
      els.ownerPanel.hidden = !isOwner();
      document.getElementById('ownerTabBtn').hidden = !isOwner();
      els.createRoomBox.hidden = self.role === 'guest';
      els.nearbyBtn.disabled = self.role === 'guest';
      if (self.role === 'guest') els.nearbyBtn.textContent = 'أصدقاء بالقرب تحتاج حسابًا';
      commerce = msg.commerce || commerce;
      profile = msg.profile || profile;
      notifications = msg.notifications || notifications;
      renderCommerce(); renderProfile(); renderNotifications(); renderPosts(); renderStories();
      renderRooms();
      autoJoinFromLink();
      break;
    case 'posts': window.__posts = msg.posts;
      posts = msg.posts || [];
      renderPosts();
      break;
    case 'stories':
      stories = msg.stories || [];
      renderStories();
      break;
    case 'nearbyInvite':
      if (confirm(`${msg.fromDisplayName} القريب منك يستدعيك لمكالمة فيديو. تقبل؟`)) {
        send({ type: 'nearbyAccept', fromUsername: msg.fromUsername });
      }
      break;
    case 'liveGuestInvite':
      if (confirm(`${msg.fromName} يدعوك تطلع كيست باللايف. تقبل؟`)) {
        send({ type: 'liveGuestAccept' });
        setTimeout(async () => { await setMic(true); await setCam(true); }, 600);
      }
      break;
    case 'notice':
      alert(msg.message);
      break;
    case 'randomWaiting': {
      const btn = document.getElementById(msg.mode === 'voice' ? 'randomVoiceBtn' : 'randomCallBtn');
      if (btn) btn.textContent = msg.waiting ? '⏳ بانتظار شخص… اضغط للإلغاء' : (msg.mode === 'voice' ? '🎙️ مكالمة صوت عشوائية' : '📹 مكالمة فيديو عشوائية');
      break;
    }
    case 'randomMatched': {
      const btn = document.getElementById(msg.mode === 'voice' ? 'randomVoiceBtn' : 'randomCallBtn');
      if (btn) btn.textContent = msg.mode === 'voice' ? '🎙️ مكالمة صوت عشوائية' : '📹 مكالمة فيديو عشوائية';
      setTimeout(async () => {
        await joinVoice(msg.voiceRoomId, 'المجلس الصوتي');
        await setMic(true);
        if (msg.mode !== 'voice') await setCam(true);
      }, 400);
      break;
    }
    case 'roomPending':
      showError(els.appError, msg.message);
      alert(msg.message);
      break;
    case 'messageLikes':
      document.querySelectorAll(`[data-like-for="${msg.messageId}"]`).forEach((b) => { b.textContent = b.textContent.includes('لايك') ? '❤️ لايك ' + msg.likes : '❤️ ' + msg.likes; });
      break;
    case 'rooms':
      window.__welcomeText = (msg.settings && msg.settings.welcomeText) || msg.welcomeText || window.__welcomeText;
      window.__market = msg.market || window.__market || [];
      if (msg.posts) { posts = msg.posts; window.__posts = posts; }
      rooms = msg.rooms || []; window.__topUsers = msg.topUsers || window.__topUsers || [];
      if (msg.categories) categories = msg.categories;
      renderRooms();
      break;
    case 'dashboard':
      dashboard = msg;
      rooms = msg.rooms || rooms;
      renderRooms();
      renderDashboard();
      break;
    case 'joined':
      if (activeVoiceId) leaveVoice(false);
      room = msg.room;
      activeChannelId = room.channels[0] ? room.channels[0].id : null;
      renderRoom();
      els.sidebar.classList.remove('open'); els.sidebar.style.display='none'; document.body.classList.add('panel-hidden');
      break;
    case 'room':
      if (room && msg.room.id === room.id) { room = msg.room; renderRoom(); syncMeshWithRoom(); }
      break;
    case 'voiceJoined':
      if (msg.voiceRoomId && msg.voiceRoomId === activeVoiceId) {
        meshJoinedAck = true;
        if (msg.mediaMode) mediaMode = msg.mediaMode;
        els.voiceControls.hidden = false;
        els.videoSection.hidden = false;
        syncMeshWithRoom();
        renderRoom();
      }
      break;
    case 'rtcSignal':
      handleRtcSignal(msg).catch((err) => console.warn('rtcSignal', err));
      break;
    case 'leftRoom':
    case 'roomClosed':
      leaveVoice(false);
      room = null;
      renderRoom();
      if (msg.reason) showError(els.appError, msg.reason);
      break;
    case 'message':
      if (room && msg.roomId === room.id) {
        const channel = room.channels.find((c) => c.id === msg.message.channelId);
        if (channel) {
          channel.messages.push(msg.message);
          if (channel.id === activeChannelId) appendMessage(msg.message);
        }
      }
      break;
    case 'messageDeleted':
      if (room && msg.roomId === room.id) {
        const channel = room.channels.find((c) => c.id === msg.channelId);
        if (channel) channel.messages = channel.messages.filter((m) => m.id !== msg.messageId);
        renderMessages();
      }
      break;
    case 'commerce':
      commerce = msg.commerce;
      renderCommerce();
      break;
    case 'profile':
      profile = msg.profile;
      renderProfile();
      break;
    case 'avatar':
      if (self) self.avatar = msg.avatar || '';
      if (msg.profile) profile = msg.profile;
      renderProfile();
      break;
    case 'nearby':
      nearbyEnabled = Boolean(msg.enabled);
      els.nearbyBtn.textContent = nearbyEnabled ? 'إيقاف أصدقاء بالقرب' : 'تفعيل أصدقاء بالقرب';
      renderNearby(msg.users || []);
      break;
    case 'notification':
      notifications.push(msg.notification);
      renderNotifications();
      break;
    case 'gift': {
      showError(els.appError, `${msg.gift.gift.icon} ${msg.gift.fromDisplayName} أهدى ${msg.gift.gift.name} إلى ${msg.gift.toDisplayName}`);
      if ((msg.gift.gift.cost || 0) >= 200) {
        const overlay = document.createElement('div');
        overlay.textContent = `${msg.gift.gift.icon} ${msg.gift.gift.name}`;
        overlay.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font-size:64px;font-weight:800;background:rgba(0,0,0,.45);color:#fff;z-index:9999;pointer-events:none';
        document.body.appendChild(overlay);
        setTimeout(() => overlay.remove(), 3000);
      }
      break;
    }
    case 'tip':
      showError(els.appError, `💛 ${msg.fromDisplayName} دعم المضيف بـ ${msg.amount} عملة`);
      break;
    case 'caption':
      els.captionBox.hidden = false;
      els.captionBox.textContent = `${msg.fromDisplayName}: ${msg.text}`;
      maybeTranslateCaption(msg.text);
      break;
    case 'quizResult':
      showError(els.appError, msg.correct ? `✅ إجابة صحيحة! +${msg.points} نقطة` : '❌ إجابة غير صحيحة.');
      break;
    case 'reportReceived':
      alert('وصل بلاغك للمشرفين.');
      break;
    case 'payoutRequested':
      alert('وصل طلب السحب للمالك للمراجعة اليدوية. لا تحويل تلقائي.');
      break;
    case 'privateMessage':
      privateMessages.push(msg.message);
      renderPrivateMessages();
      break;
    case 'micPermission':
      if (msg.granted) showError(els.mediaError, 'أعطاك المشرف المايك. شغّله من زر المايك.');
      else { setMic(false); showError(els.mediaError, 'سحب المشرف المايك منك.'); }
      break;
    case 'roomPasswordRequired': {
      const pw = prompt(`غرفة «${msg.roomName}» محمية بكلمة سر. اكتبها:`);
      if (pw) send({ type: 'joinRoom', roomId: msg.roomId, password: pw });
      break;
    }
    case 'forceMute':
      if (msg.muted) setMic(false);
      showError(els.mediaError, msg.muted ? 'كتم المشرف مايكك.' : '');
      break;
    case 'kicked':
      leaveVoice(false);
      room = null;
      renderRoom();
      alert(msg.reason || 'طُردت من الغرفة.');
      if (msg.global) location.reload();
      break;
    case 'error':
      showError(els.appError, msg.error); alert(msg.error);
      if (activeVoiceId && !meshJoinedAck && /ممتلئة|صوتية/.test(msg.error || '')) leaveVoice(false);
      break;
  }
}
function autoJoinFromLink() {
  const params = new URLSearchParams(location.search);
  const roomId = params.get('room');
  if (roomId && rooms.some((r) => r.id === roomId)) { send({ type: 'joinRoom', roomId }); return; }
  if (room && rooms.some((r) => r.id === room.id)) { send({ type: 'joinRoom', roomId: room.id }); return; }
  const first = rooms.find((r) => !r.hasPassword && r.status === 'open') || rooms[0];
  if (first) send({ type: 'joinRoom', roomId: first.id });
}

/* ---------- العرض ---------- */
function joinRoomPrompt(r) {
  if (r.hasPassword && !isOwner()) {
    const pw = prompt(`غرفة «${r.name}» محمية بكلمة سر. اكتبها:`);
    if (!pw) return;
    send({ type: 'joinRoom', roomId: r.id, password: pw });
  } else send({ type: 'joinRoom', roomId: r.id });
}
function renderCategoryFilters() {
  els.categoryFilters.innerHTML = '';
  const all = [{ id: 'all', label: 'الكل' }, { id: 'featured', label: '⭐ مميزة' }, ...categories];
  for (const cat of all) {
    const btn = document.createElement('button');
    btn.textContent = cat.label;
    btn.className = activeCategory === cat.id ? 'active' : '';
    btn.addEventListener('click', () => { activeCategory = cat.id; renderRooms(); });
    els.categoryFilters.appendChild(btn);
  }
}
function renderRooms() {
  renderCategoryFilters();
  const query = (els.roomSearch.value || '').trim().toLowerCase();
  const visible = rooms.filter((r) => {
    if (activeCategory === 'featured' && !r.featured) return false;
    if (!['all', 'featured'].includes(activeCategory) && r.category !== activeCategory) return false;
    return !query || `${r.name} ${r.topic || ''} ${r.ownerUsername}`.toLowerCase().includes(query);
  });
  els.roomList.innerHTML = '';
  if (!visible.length) {
    els.roomList.innerHTML = '<p class="muted small">لا غرف مطابقة. جرّب بحثًا أو تصنيفًا آخر.</p>';
    return;
  }
  for (const r of visible) {
    const row = document.createElement('div');
    row.className = 'list-item room-card' + (r.featured ? ' featured' : '') +
      (room && room.id === r.id ? ' active' : '');
    const main = document.createElement('button');
    main.className = 'grow';
    main.style.cssText = 'background:none;border:none;text-align:start;padding:0;color:inherit';
    const status = r.status === 'locked' ? '<span class="badge red">مقفلة</span>'
      : r.status === 'full' ? '<span class="badge red">ممتلئة</span>'
      : '<span class="badge green">مفتوحة</span>';
    main.innerHTML = `${r.featured ? '⭐ ' : ''}${r.promoted ? '📣 ' : ''}${r.premium ? '💎 ' : ''}${r.vipOnly ? '👑 ' : ''}${r.hasPassword ? '🔒 ' : ''}${esc(r.name)}
      <span class="room-sub">${esc(r.topic || 'غرفة صوتية عربية')}</span>
      <span class="room-sub">صاحبها: ${esc(r.ownerUsername)}</span>
      <span class="room-meta">
        <span class="badge">${esc(CATEGORY_LABEL[r.category] || r.category)}</span>${status}
        ${r.premium ? '<span class="badge gold">غرفة مميزة</span>' : ''}
        ${r.promoted ? '<span class="badge gold">مروّجة</span>' : ''}
        ${r.vipOnly ? '<span class="badge gold">VIP فقط</span>' : ''}
        <span class="badge">👥 ${r.memberCount}/${r.capacity}</span>
        <span class="badge">🎙️ ${r.speakerCount || 0} متحدث</span>
        <span class="badge">🎧 ${r.listenerCount || 0} مستمع</span>
        ${r.queueCount ? `<span class="badge">✋ ${r.queueCount} بالطابور</span>` : ''}
      </span>`;
    main.addEventListener('click', () => joinRoomPrompt(r));
    row.appendChild(main);
    if (isOwner()) {
      const del = document.createElement('button');
      del.className = 'icon-btn danger';
      del.textContent = 'حذف';
      del.title = 'حذف هذه الغرفة (مالك المنصة)';
      del.addEventListener('click', () => {
        if (confirm(`حذف غرفة «${r.name}» نهائيًا؟`)) {
          send({ type: 'admin', action: 'deleteRoom', roomId: r.id });
        }
      });
      row.appendChild(del);
    }
    els.roomList.appendChild(row);
  }
}
function renderDashboard() {
  if (!dashboard || !isOwner()) return;
  const pending = dashboard.pendingRooms || [];
  els.pendingRoomList.innerHTML = pending.length ? '' : '<p class="muted small">لا طلبات غرف تنتظر موافقتك.</p>';
  for (const req of pending) {
    const div = document.createElement('div');
    div.className = 'list-item';
    div.innerHTML = `<span class="grow"><strong>${esc(req.name)}</strong>
      <span class="room-sub">طلبها ${esc(req.requestedBy || req.ownerUsername)} · ${esc(req.topic || 'بدون وصف')}</span></span>`;
    const approve = document.createElement('button');
    approve.textContent = 'موافقة وفتح'; approve.className = 'primary';
    approve.addEventListener('click', () => send({ type: 'roomApprove', requestId: req.id }));
    const reject = document.createElement('button');
    reject.textContent = 'رفض'; reject.className = 'danger';
    reject.addEventListener('click', () => { if (confirm(`رفض طلب غرفة «${req.name}»؟`)) send({ type: 'roomReject', requestId: req.id }); });
    div.append(approve, reject);
    els.pendingRoomList.appendChild(div);
  }
  els.onlineList.innerHTML = dashboard.online.length ? '' : '<p class="muted small">لا أحد متصل.</p>';
  for (const u of dashboard.online) {
    const div = document.createElement('div');
    div.className = 'list-item';
    div.innerHTML = `<span class="grow">${u.platformRole === 'owner' ? '👑 ' : ''}${esc(displayName(u))} <span class="badge">${esc(ROLE_LABEL[u.platformRole] || u.platformRole || '')}</span>
      <span class="room-sub">${u.roomName ? 'في: ' + esc(u.roomName) : 'خارج الغرف'}</span></span>`;
    if (u.platformRole !== 'owner') {
      const ban = document.createElement('button');
      ban.className = 'icon-btn danger';
      ban.textContent = 'حظر عام';
      ban.addEventListener('click', () => {
        if (confirm(`حظر ${u.username} من المنصة كلها؟`)) {
          send({ type: 'admin', action: 'globalBan', targetId: u.id, targetUsername: u.username });
        }
      });
      div.appendChild(ban);
    }
    els.onlineList.appendChild(div);
  }
  els.globalBanList.innerHTML = dashboard.globalBans.length ? '' : '<p class="muted small">لا محظورين.</p>';
  for (const b of dashboard.globalBans) {
    const div = document.createElement('div');
    div.className = 'list-item';
    div.innerHTML = `<span class="grow">${esc(b.displayName || b.username)}</span>`;
    const unban = document.createElement('button');
    unban.className = 'icon-btn';
    unban.textContent = 'فك الحظر';
    unban.addEventListener('click', () => send({ type: 'admin', action: 'globalUnban', targetUsername: b.username }));
    div.appendChild(unban);
    els.globalBanList.appendChild(div);
  }
}

const _renderDashboardBase = renderDashboard;
renderDashboard = function () { _renderDashboardBase(); renderCommerceAdmin(); };
function renderRoom() {
  const hasRoom = Boolean(room);
  els.roomTools.hidden = !hasRoom;
  els.messageInput.disabled = !hasRoom;
  els.imageBtn.disabled = !hasRoom;
  document.getElementById('locationBtn').disabled = !hasRoom;
  els.sendBtn.disabled = !hasRoom;
  if (!hasRoom) {
    els.roomTitle.textContent = 'اختر غرفة';
    els.channelTitle.textContent = '';
    els.roomTopic.textContent = '';
    els.pinnedBox.hidden = true;
    els.messages.innerHTML = '<div class="welcome-hero"><div class="hero-emoji-lg">🎙️</div><h2>أهلًا بك في شاتي</h2><p>غرف صوتية عربية، لايف، تحديات وهدايا. جارٍ دخولك أول غرفة…</p></div>';
    renderRooms();
    return;
  }
  if (!room.channels.some((c) => c.id === activeChannelId)) {
    activeChannelId = room.channels[0] ? room.channels[0].id : null;
  }
  els.roomTitle.textContent = `${room.featured ? '⭐ ' : ''}${room.hasPassword ? '🔒 ' : ''}${room.locked ? '⛔ ' : ''}${room.name}`;
  els.roomTopic.textContent = [room.topic, CATEGORY_LABEL[room.category],
    room.premium ? '💎 غرفة مميزة' : '', room.promoted ? '📣 مروّجة' : '',
    room.vipOnly ? '👑 VIP فقط' : '', room.safeMode ? '🛡️ وضع آمن' : '',
    `الحاضرون ${room.users.length}/${room.capacity}`, room.expiresAt ? `تنتهي ${new Date(room.expiresAt).toLocaleDateString('ar')}` : 'غرفة دائمة'].filter(Boolean).join(' · ');
  els.safeMode.textContent = room.safeMode ? 'إيقاف الوضع الآمن' : 'الوضع الآمن';
  renderStageBox();
  els.feature.hidden = !isOwner();
  els.feature.textContent = room.featured ? 'إلغاء تمييز الغرفة' : '⭐ تمييز الغرفة';
  const activeChannel = room.channels.find((c) => c.id === activeChannelId);
  els.channelTitle.textContent = activeChannel ? ` · #${activeChannel.name}` : '';
  document.querySelectorAll('[data-admin-only]').forEach((el) => { el.hidden = !canAdmin(); });
  document.querySelectorAll('[data-mod-only]').forEach((el) => { el.hidden = !canMod(); });
  els.lock.textContent = room.locked ? 'فتح الغرفة' : 'قفل الغرفة';
  els.privateToggle.textContent = room.privateEnabled ? '🔒 قفل الرسائل الخاصة' : '🔓 فتح الرسائل الخاصة';

  if (room.pinned) {
    els.pinnedBox.hidden = false;
    els.pinnedBox.textContent = `📌 ${room.pinned.authorName || room.pinned.authorUsername || ''}: ${room.pinned.text}`;
  } else els.pinnedBox.hidden = true;

  els.channelList.innerHTML = '';
  for (const channel of room.channels) {
    const row = document.createElement('div');
    row.className = 'list-item' + (channel.id === activeChannelId ? ' active' : '');
    const btn = document.createElement('button');
    btn.className = 'grow';
    btn.style.cssText = 'background:none;border:none;text-align:start;padding:0;color:inherit';
    btn.textContent = `# ${channel.name}`;
    btn.addEventListener('click', () => { activeChannelId = channel.id; renderRoom(); });
    row.appendChild(btn);
    if (canAdmin() && room.channels.length > 1) {
      const del = document.createElement('button');
      del.className = 'icon-btn danger'; del.textContent = '✕'; del.title = 'حذف القناة';
      del.addEventListener('click', () => admin('deleteChannel', { channelId: channel.id }));
      row.appendChild(del);
    }
    els.channelList.appendChild(row);
  }

  els.voiceList.innerHTML = '';
  for (const voice of room.voiceRooms) {
    const occupants = room.users.filter((u) => u.voiceRoomId === voice.id);
    const row = document.createElement('div');
    row.className = 'list-item' + (voice.id === activeVoiceId ? ' active' : '');
    const btn = document.createElement('button');
    btn.className = 'grow';
    btn.style.cssText = 'background:none;border:none;text-align:start;padding:0;color:inherit';
    btn.innerHTML = `🔊 ${esc(voice.name)} <span class="badge">${occupants.length}</span>
      <span class="room-sub">🎙️ ${occupants.filter((u) => u.micGranted).length} متحدث · 🎧 ${occupants.filter((u) => !u.micGranted).length} مستمع · ${occupants.map((u) => esc(displayName(u))).join('، ')}</span>`;
    btn.addEventListener('click', () => joinVoice(voice.id, voice.name));
    row.appendChild(btn);
    if (canAdmin() && room.voiceRooms.length > 1) {
      const del = document.createElement('button');
      del.className = 'icon-btn danger'; del.textContent = '✕'; del.title = 'حذف الغرفة الصوتية';
      del.addEventListener('click', () => admin('deleteVoice', { voiceRoomId: voice.id }));
      row.appendChild(del);
    }
    els.voiceList.appendChild(row);
  }

  els.voiceControls.hidden = false;
  els.videoSection.hidden = !activeVoiceId;
  els.voiceHint.textContent = activeVoiceId ? 'أنت داخل الغرفة الصوتية. اطلب المايك أو شغّله من هنا.' : 'اضغط اسم الغرفة الصوتية للدخول، وبعدها اطلب المايك من هنا.';
  renderStage();
  renderUsers();
  renderBans();
  renderMessages();
  renderRooms();
}
function stageRow(user, kind) {
  const div = document.createElement('div');
  div.className = 'list-item' + (kind === 'speaker' ? ' stage-seat' : kind === 'queue' ? ' queue-seat' : '');
  const icon = kind === 'speaker' ? '🎙️' : kind === 'queue' ? `✋ ${user.queuePosition || ''}` : '🎧';
  div.innerHTML = `<span class="grow">${icon} ${esc(displayName(user))}
    <span class="room-sub">${esc(ROLE_LABEL[user.role] || user.role || '')}${user.mutedByAdmin ? ' · مكتوم' : ''}</span></span>`;
  if (canMod() && user.role !== 'owner') {
    if (kind === 'queue') {
      div.appendChild(actionBtn('منح المايك', () =>
        admin('grantMic', { targetId: user.id, targetUsername: user.username })));
    }
    if (kind === 'speaker') {
      div.appendChild(actionBtn('سحب المايك', () =>
        admin('revokeMic', { targetId: user.id, targetUsername: user.username })));
    }
  }
  return div;
}
function renderStage() {
  const speakers = room.speakers || room.users.filter((u) => u.voiceRoomId && u.micGranted);
  const listeners = room.listeners || room.users.filter((u) => u.voiceRoomId && !u.micGranted);
  const queueUsers = (room.micQueue || []).map((q) =>
    room.users.find((u) => u.id === q.id)).filter(Boolean);
  els.speakerList.innerHTML = speakers.length ? '' : '<p class="muted small">لا متحدثين بعد.</p>';
  for (const u of speakers) els.speakerList.appendChild(stageRow(u, 'speaker'));
  els.micQueueList.innerHTML = queueUsers.length ? '' : '<p class="muted small">طابور المايك فارغ.</p>';
  for (const u of queueUsers) els.micQueueList.appendChild(stageRow(u, 'queue'));
  els.listenerList.innerHTML = listeners.length ? '' : '<p class="muted small">لا مستمعين في الصوت.</p>';
  for (const u of listeners) els.listenerList.appendChild(stageRow(u, 'listener'));
  const me = selfMember();
  els.micStatus.textContent = !activeVoiceId ? ''
    : me && me.micGranted ? '🎙️ المايك معك: تقدر تتكلم وتشغّل الكاميرا.'
    : me && me.handRaised ? `✋ طلبك في طابور المايك، دورك ${me.queuePosition || ''}.`
    : '🎧 أنت مستمع. اضغط «طلب المايك» وانتظر منح المشرف.';
  els.requestMic.textContent = me && me.handRaised ? 'إلغاء طلب المايك' : '✋ طلب المايك';
  els.requestMic.disabled = Boolean(me && me.micGranted);
  els.requestMic2.textContent = els.requestMic.textContent;
  els.requestMic2.disabled = els.requestMic.disabled;
  els.requestMic3.textContent = els.requestMic.textContent;
  els.requestMic3.disabled = els.requestMic.disabled;
  updateMediaButtons();
}
function renderPrivateMessages() {
  els.privateList.innerHTML = privateMessages.length ? '' : '<p class="muted small">لا رسائل خاصة بعد.</p>';
  for (const m of privateMessages.slice(-30)) {
    const mine = self && m.fromId === self.id;
    const div = document.createElement('div');
    div.className = 'private-msg';
    div.innerHTML = `<strong>${mine ? 'أنت ← ' + esc(m.toDisplayName) : esc(m.fromDisplayName) + ' ← أنت'}</strong>
      <div class="text"></div>`;
    div.querySelector('.text').textContent = m.text;
    els.privateList.appendChild(div);
  }
  els.privateList.scrollTop = els.privateList.scrollHeight;
}
function renderUsers() {
  els.userList.innerHTML = '';
  for (const user of room.users) {
    const div = document.createElement('div');
    div.className = 'list-item' + (user.frame && user.frame !== 'none' ? ` frame-${user.frame}` : '');
    const icons = `${user.voiceRoomId ? (user.micGranted ? ' 🎙️' : ' 🎧') : ''}${user.handRaised ? ' ✋' : ''}${user.cam ? ' 📷' : ''}${user.mutedByAdmin ? ' 🔇' : ''}`;
    div.innerHTML = `${avatarImg(user.avatar, 'avatar-img', user.frame)}<span class="grow ${user.vip ? 'vip-name' : ''}">${user.vip ? '💎 ' : ''}${esc(displayName(user))}${icons}
      <span class="room-sub">${user.role === 'mod' && MOD_RANKS[user.modRank] ? MOD_RANKS[user.modRank] : esc(ROLE_LABEL[user.role] || user.role || '')} · مستوى ${user.level || 1} ${(user.achievements || []).map((a) => esc(a)).join(' ')}</span></span>`;
    const actions = document.createElement('span');
    actions.className = 'user-actions';
    const isSelf = self && user.id === self.id;
    if (!isSelf) {
      actions.appendChild(actionBtn('🎁 هدية', () => sendGift(user)));
      if (user.platformRole !== 'guest') {
        actions.appendChild(actionBtn('متابعة', () => send({ type: 'follow', targetUsername: user.username })));
        actions.appendChild(actionBtn('طلب صداقة', () => send({ type: 'friendRequest', targetUsername: user.username })));
      }
      actions.appendChild(actionBtn('بلاغ', () => {
        const reason = prompt(`سبب البلاغ عن ${displayName(user)}:`);
        if (reason && reason.trim()) send({ type: 'report', targetId: user.id, reason: reason.trim() });
      }));
      actions.appendChild(actionBtn('✉️ رسالة خاصة', () => {
        const text = prompt(`رسالة خاصة إلى ${displayName(user)}:`);
        if (text && text.trim()) send({ type: 'privateMessage', toId: user.id, text: text.trim() });
      }));
    }
    if (!isSelf && user.role !== 'owner') {
      if (canMod() && user.voiceRoomId && !user.micGranted) {
        actions.appendChild(actionBtn('منح المايك', () =>
          admin('grantMic', { targetId: user.id, targetUsername: user.username })));
      }
      if (canMod() && user.voiceRoomId && user.micGranted) {
        actions.appendChild(actionBtn('سحب المايك', () =>
          admin('revokeMic', { targetId: user.id, targetUsername: user.username })));
      }
      if (canMod() && user.role === 'member') {
        actions.appendChild(actionBtn('ترقية مشرف', () => {
          const choice = prompt('اختر لون الإشراف برقمه:\n1. 🟢 أخضر\n2. 🔵 أزرق\n3. 🟣 بنفسجي\n4. 🟡 ذهبي');
          const rank = ['green', 'blue', 'purple', 'gold'][Number(choice) - 1] || 'green';
          admin('promote', { targetId: user.id, targetUsername: user.username, rank });
        }));
      }
      if (canMod() && user.role === 'mod') {
        actions.appendChild(actionBtn('إزالة مشرف', () => admin('demote', { targetId: user.id, targetUsername: user.username })));
      }
      if (canMod() && !(user.role === 'roomOwner' && !isOwner())) {
        actions.appendChild(actionBtn(user.mutedByAdmin ? 'فك الكتم' : 'كتم',
          () => admin(user.mutedByAdmin ? 'unmute' : 'mute', { targetId: user.id, targetUsername: user.username })));
        actions.appendChild(actionBtn('طرد', () => admin('kick', { targetId: user.id, targetUsername: user.username })));
        actions.appendChild(actionBtn('حظر غرفة', () => admin('ban', { targetId: user.id, targetUsername: user.username })));
      }
      if (isOwner()) {
        const ban = actionBtn('حظر عام', () => {
          if (confirm(`حظر ${displayName(user)} من المنصة كلها؟`)) {
            send({ type: 'admin', action: 'globalBan', targetId: user.id, targetUsername: user.username });
          }
        });
        ban.classList.add('danger');
        actions.appendChild(ban);
      }
    }
    div.appendChild(actions);
    els.userList.appendChild(div);
  }
}
function actionBtn(label, fn) {
  const btn = document.createElement('button');
  btn.className = 'icon-btn';
  btn.textContent = label;
  btn.addEventListener('click', () => fn(btn));
  return btn;
}
function renderBans() {
  const bans = room.bans || [];
  els.banList.innerHTML = bans.length ? '' : '<p class="muted small">لا محظورين من هذه الغرفة.</p>';
  for (const name of bans) {
    const div = document.createElement('div');
    div.className = 'list-item';
    div.innerHTML = `<span class="grow">${esc(name)}</span>`;
    if (canAdmin()) {
      div.appendChild(actionBtn('فك الحظر', () => admin('unban', { targetUsername: name })));
    }
    els.banList.appendChild(div);
  }
}
function messageEl(message) {
  const div = document.createElement('div');
  div.className = 'msg' + (self && (message.authorId === self.username || message.authorUsername === displayName(self)) ? ' mine' : '');
  const time = new Date(message.at).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
  div.innerHTML = `<div class="meta">${avatarImg(message.authorAvatar, 'avatar-img avatar-small', message.authorFrame)}<strong>${esc(message.authorUsername)}</strong>
    <span class="badge">${ROLE_LABEL[message.authorRole] || ''}</span><span>${esc(time)}</span></div>
    <div class="text"></div>`;
  div.querySelector('.text').textContent = message.text || '';
  if (message.text && message.text.startsWith('STICKER:')) { const st=document.createElement('span'); st.className='sticker-anim'; st.textContent=message.text.slice(8); div.querySelector('.text').textContent=''; div.appendChild(st); }
  if (message.audio) { const au=document.createElement('audio'); au.controls=true; au.src=message.audio; au.style.width='220px'; div.appendChild(au); }
  if (message.image) {
    const img = document.createElement('img');
    img.className = 'chat-image'; img.src = message.image; img.alt = 'صورة مرسلة'; img.loading = 'lazy';
    img.addEventListener('click', () => {
      const ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px';
      const big = document.createElement('img'); big.src = message.image; big.style.cssText = 'max-width:96vw;max-height:80vh;border-radius:14px';
      const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:12px';
      const like = document.createElement('button'); like.textContent = '❤️ لايك ' + ((message.likes || []).length || '');
      like.addEventListener('click', (e) => { e.stopPropagation(); send({ type: 'messageLike', messageId: message.id }); });
      like.dataset.likeFor = message.id;
      const close = document.createElement('button'); close.textContent = '✕ إغلاق';
      close.addEventListener('click', () => ov.remove());
      row.append(like, close); ov.append(big, row);
      ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
      document.body.appendChild(ov);
    });
    const likeBtn = document.createElement('button'); likeBtn.type = 'button';
    likeBtn.textContent = '❤️ ' + ((message.likes || []).length || 0);
    likeBtn.dataset.likeFor = message.id;
    likeBtn.addEventListener('click', () => send({ type: 'messageLike', messageId: message.id }));
    div.appendChild(img);
    div.appendChild(likeBtn);
  }
  if (canMod()) {
    const meta = div.querySelector('.meta');
    meta.appendChild(actionBtn('📌', () => send({
      type: 'pin', roomId: room.id, channelId: message.channelId, messageId: message.id })));
    meta.appendChild(actionBtn('حذف', () => send({
      type: 'deleteMessage', roomId: room.id, channelId: message.channelId, messageId: message.id })));
  }
  return div;
}
function renderMessages() {
  if (!room) return;
  const channel = room.channels.find((c) => c.id === activeChannelId);
  els.messages.innerHTML = '';
  if (!channel || !channel.messages.length) {
    els.messages.innerHTML = '<p class="muted">لا رسائل بعد. اكتب أول رسالة.</p>';
    return;
  }
  for (const message of channel.messages) els.messages.appendChild(messageEl(message));
  els.messages.scrollTop = els.messages.scrollHeight;
}
function appendMessage(message) {
  const hint = els.messages.querySelector('.muted');
  if (hint) hint.remove();
  const nearBottom = els.messages.scrollHeight - els.messages.scrollTop -
    els.messages.clientHeight < 180;
  const mine = self && message && (message.authorId === self.username ||
    message.authorUsername === self.username || message.authorUsername === self.displayName);
  els.messages.appendChild(messageEl(message));
  if (nearBottom || mine) els.messages.scrollTop = els.messages.scrollHeight;
}

/* ---------- الربح والملف والفعاليات ---------- */
const money = (cents, currency) => `${(cents / 100).toFixed(2)} ${esc(currency || '')}`;
const dateText = (ts) => ts ? new Date(ts).toLocaleDateString('ar') : '—';
async function createOrder(plan) {
  if (!self || self.role === 'guest') return alert('الشراء يحتاج حسابًا مسجلًا.');
  const body = { planId: plan.id };
  if (plan.type === 'promotion' || plan.type === 'premiumRoom') {
    const useCurrent = room && confirm(`تطبيق «${plan.label}» على غرفتك الحالية «${room.name}»؟`);
    if (useCurrent) body.roomId = room.id;
    else if (plan.type === 'premiumRoom') {
      const name = prompt('اسم الغرفة المميزة الجديدة:');
      if (!name) return;
      body.newRoom = { name, category: prompt('التصنيف general/countries/regions:', 'general') || 'general',
        topic: prompt('موضوع الغرفة:', '') || '', vipOnly: confirm('غرفة VIP فقط؟') };
    } else return alert('ادخل غرفتك أولًا ثم اطلب الترويج.');
  }
  try {
    const res = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذّر إنشاء الطلب.');
    const checkoutUrl = safeHttpsUrl(data.checkoutUrl);
    if (checkoutUrl) location.href = checkoutUrl;
    else if (data.checkoutUrl) alert('رابط الدفع الراجع غير آمن (لازم https)، فما فتحته. تواصل مع المالك.');
    else alert(data.message || 'وصل طلبك للمالك.');
    const c = await (await fetch('/api/commerce')).json();
    commerce = c; renderCommerce();
  } catch (err) { alert(err.message); }
}
function renderCommerce() {
  if (!commerce) return;
  const settings = commerce.settings;
  els.commerceBox.innerHTML = '';
  const head = document.createElement('div');
  head.innerHTML = self && self.role === 'guest'
    ? 'الزائر يقدر يستمع ويطلب المايك. الشراء والهدايا للحسابات المسجلة.'
    : `🪙 رصيدك: <strong>${commerce.balance || 0}</strong> عملة · أرباح مضيف: <strong>${commerce.earningsCoins || 0}</strong>
       ${commerce.vip ? `· 💎 VIP حتى ${dateText(commerce.vipUntil)}` : ''}
       <span class="room-sub">كل شيء مجاني 🎉 الهدايا وإطارات البروفايل بس بعملات: اختر باقة فينشأ طلب برقم، وبعدين كلّم ليان بـ«مجتمعي» خاص وهي تعطيك حساب الدفع بينك وبينها بس.</span>`;
  els.commerceBox.appendChild(head);
  for (const plan of Object.values(settings.plans || {}).filter((pl) => pl.type === 'coins')) {
    const row = document.createElement('div');
    row.className = 'list-item';
    row.innerHTML = `<span class="grow">${esc(plan.label)}
      <span class="room-sub">${money(plan.priceCents, settings.currency)}${plan.days ? ` · ${plan.days} يوم` : ''}${plan.coins ? ` · ${plan.coins} عملة` : ''}${plan.capacity ? ` · سعة ${plan.capacity}` : ''}</span></span>`;
    row.appendChild(actionBtn('اشتري 🎁', () => createOrder(plan)));
    els.commerceBox.appendChild(row);
  }
  if (self && self.role !== 'guest' && (commerce.frames || []).length) {
    const fh = document.createElement('div');
    fh.innerHTML = '<strong>🖼️ إطارات البروفايل</strong><span class="room-sub">تنشرى بالعملات وتضل عندك على طول، وبتبين حول صورتك بكل مكان.</span>';
    els.commerceBox.appendChild(fh);
    for (const fr of commerce.frames) {
      const owned = (commerce.myFrames || []).includes(fr.id);
      const wearing = commerce.myFrame === fr.id;
      const row = document.createElement('div');
      row.className = 'list-item';
      row.innerHTML = `<span class="avatar-placeholder ava-frame frame-${esc(fr.id)}" >${esc(fr.icon)}</span><span class="grow">إطار ${esc(fr.name)}<span class="room-sub">${owned ? 'عندك ✅' : fr.cost + ' عملة'}</span></span>`;
      row.appendChild(actionBtn(wearing ? 'لابسه ✅' : owned ? 'البس' : `اشتري ${fr.cost} 🪙`, () => {
        if (wearing) return;
        if (!owned && !confirm(`تشتري إطار ${fr.icon} ${fr.name} بـ${fr.cost} عملة؟ رصيدك ${commerce.balance || 0}.`)) return;
        send({ type: owned ? 'equipFrame' : 'buyFrame', frame: fr.id });
      }));
      els.commerceBox.appendChild(row);
    }
    if (commerce.myFrame && commerce.myFrame !== 'none') {
      const off = document.createElement('div');
      off.className = 'list-item';
      off.innerHTML = '<span class="grow">بلا إطار</span>';
      off.appendChild(actionBtn('شيل الإطار', () => send({ type: 'equipFrame', frame: 'none' })));
      els.commerceBox.appendChild(off);
    }
  }
  if (commerce.orders && commerce.orders.length) {
    const orders = document.createElement('div');
    orders.innerHTML = '<strong>طلباتي</strong>' + commerce.orders.slice(0, 5).map((o) =>
      `<div class="room-sub">${esc(o.planSnapshot.label)} — ${esc(o.status)} — ${money(o.amountCents, o.currency)}</div>`).join('');
    els.commerceBox.appendChild(orders);
  }
  els.adsBox.innerHTML = '';
  for (const ad of (settings.ads || []).filter((a) => a.active)) {
    const div = document.createElement('div');
    div.className = 'ad-card';
    div.innerHTML = `<strong>📣 ${esc(ad.title)}</strong><div>${esc(ad.text)}</div>`;
    const adUrl = safeHttpsUrl(ad.url);
    if (adUrl) {
      const a = document.createElement('a');
      a.href = adUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'افتح الإعلان';
      div.appendChild(a);
    }
    els.adsBox.appendChild(div);
  }
  els.pricingBox.innerHTML = `<p><strong>💳 الشراء عبر ليان:</strong> اختر باقة فوق فينشأ طلب برقم، وبعدين كلّم ليان بـ«مجتمعي» خاص وهي تعطيك حساب الدفع بينك وبينها بس مع رقم الطلب. ⚠️ الدفع بس للحساب يلي تعطيه ليان داخل البرنامج، ولا حدا يطلب كلمة سرك أو أي كود. الغرف وكل شيء ثاني مجاني.</p><p><strong>الشروط:</strong> ${esc(settings.terms || '')}</p>
    <p><strong>الاسترداد:</strong> ${esc(settings.refund || '')}</p>
    <p>مزايا VIP: شارة ولون اسم وإطار وأولوية طابور مايك وغرف VIP وحدود غرف أعلى.</p>`;
}
async function compressImage(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch {
    bitmap = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('تعذّر فتح الصورة، جرّب صورة ثانية.')); };
      img.src = url;
    });
    bitmap.width = bitmap.naturalWidth; bitmap.height = bitmap.naturalHeight;
  }
  const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let image = canvas.toDataURL('image/jpeg', 0.6);
  for (const q of [0.5, 0.4, 0.3]) { if (image.length <= 440000) break; image = canvas.toDataURL('image/jpeg', q); }
  if (image.length > 440000) {
    const small = document.createElement('canvas');
    small.width = Math.round(canvas.width / 2); small.height = Math.round(canvas.height / 2);
    small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
    image = small.toDataURL('image/jpeg', 0.5);
  }
  return image;
}

const CAMERA_FILTERS = { none:'none', warm:'sepia(.35) saturate(1.4) hue-rotate(-10deg)', cool:'saturate(1.2) hue-rotate(25deg) brightness(1.05)', vivid:'saturate(1.9) contrast(1.15)', mono:'grayscale(1) contrast(1.1)', retro:'sepia(.7) contrast(.9) brightness(1.05)', glow:'brightness(1.18) saturate(1.35) contrast(.95)' };
function cameraFilterCss(){ const el=document.getElementById('cameraFilter'); return CAMERA_FILTERS[el?el.value:'none']||'none'; }
function cameraSticker(){ const el=document.getElementById('cameraSticker'); return el?el.value:''; }
function drawStickerFrame(ctx,w,h){
  ctx.filter='none'; ctx.strokeStyle='#f5c542'; ctx.lineWidth=Math.max(6,w*.012); ctx.strokeRect(ctx.lineWidth/2,ctx.lineWidth/2,w-ctx.lineWidth,h-ctx.lineWidth);
  const st=cameraSticker(); if(st){ ctx.font=`${Math.round(Math.min(w,h)*.18)}px sans-serif`; ctx.fillText(st,w*.04,h*.2); }
}
function applyCameraFilter(){
  document.querySelectorAll('.tile.local-tile video').forEach((v)=>{ v.style.filter=cameraFilterCss(); });
  document.querySelectorAll('.tile.local-tile .tile-sticker').forEach((el)=>{ el.textContent=cameraSticker(); });
}
function decorateLocalTile(tile){
  tile.classList.add('local-tile');
  const st=document.createElement('span'); st.className='tile-sticker'; st.textContent=cameraSticker(); tile.appendChild(st);
  const v=tile.querySelector('video'); if(v) v.style.filter=cameraFilterCss();
}
function shareLocationOnce(onLink){
  if(!navigator.geolocation) return alert('الموقع غير مدعوم في هذا المتصفح.');
  if(!confirm('مشاركة موقعك الحالي مرة واحدة فقط؟ سيظهر رابط خرائط بإحداثياتك، ولن يكون هناك تتبع دائم.')) return;
  navigator.geolocation.getCurrentPosition((pos)=>{
    const lat=pos.coords.latitude.toFixed(6), lng=pos.coords.longitude.toFixed(6);
    onLink(`📍 موقعي: https://www.google.com/maps?q=${lat},${lng}`);
  },()=>alert('ما قدرت أقرأ الموقع. اسمح بالموقع إذا بدك تشاركه.'),{enableHighAccuracy:false,timeout:10000,maximumAge:0});
}
function renderStories(){
  const box=document.getElementById('storyList'); if(!box) return;
  const now=Date.now(); stories=(stories||[]).filter((s)=>now-(s.at||0)<24*60*60*1000);
  box.innerHTML=stories.length?'':'<p class="muted small">لا قصص اليوم بعد.</p>';
  for(const story of stories){
    const div=document.createElement('article'); div.className='story-card';
    const mins=Math.max(0,Math.round((24*60*60*1000-(now-story.at))/60000));
    div.innerHTML=`${avatarImg(story.authorAvatar, 'avatar-img avatar-small', story.authorFrame)}<strong>${esc(story.authorDisplayName||story.authorUsername)}</strong><div class="room-sub">تختفي بعد ${mins>=60?Math.ceil(mins/60)+' ساعة':mins+' دقيقة'}</div><p></p>`;
    div.querySelector('p').textContent=story.text||'';
    if(story.image){ const img=document.createElement('img'); img.src=story.image; img.alt='صورة القصة'; img.loading='lazy'; div.appendChild(img); }
    if(self&&(self.role==='owner'||lowerName(self.username)===lowerName(story.authorUsername))){
      const del=document.createElement('button'); del.textContent='حذف'; del.className='danger';
      del.addEventListener('click',()=>{ if(confirm('حذف هذه القصة؟')) send({type:'storyDelete',storyId:story.id}); });
      div.appendChild(del);
    }
    box.appendChild(div);
  }
}
function openImageViewer(src) {
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px';
  const big = document.createElement('img'); big.src = src; big.alt = 'صورة'; big.style.cssText = 'max-width:96vw;max-height:80vh;border-radius:14px';
  const close = document.createElement('button'); close.type = 'button'; close.textContent = '✕ إغلاق';
  close.addEventListener('click', () => ov.remove());
  ov.append(big, close);
  ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
}
function renderPosts() {
  els.postList.innerHTML = posts.length ? '' : '<p class="muted small">لا منشورات بعد. انشر أول منشور.</p>';
  for (const post of posts) {
    const div = document.createElement('article');
    div.className = 'post-card';
    const time = new Date(post.at).toLocaleString('ar', { dateStyle: 'medium', timeStyle: 'short' });
    div.innerHTML = `${avatarImg(post.authorAvatar, 'avatar-img avatar-small', post.authorFrame)}<strong>${esc(post.authorDisplayName || post.authorUsername)}</strong>
      <span class="room-sub">${esc(time)}</span>
      <p class="post-text"></p>`;
    div.querySelector('.post-text').textContent = post.text || '';
    if (post.videoId) {
      const video = document.createElement('video');
      video.className = 'chat-image'; video.src = `/api/video/${encodeURIComponent(post.videoId)}`;
      video.controls = true; video.playsInline = true; video.preload = 'metadata';
      div.appendChild(video);
    }
    if (post.image) {
      const img = document.createElement('img');
      img.className = 'chat-image'; img.src = post.image; img.alt = 'صورة المنشور'; img.loading = 'lazy';
      img.addEventListener('click', () => openImageViewer(post.image));
      div.appendChild(img);
    }
    const actions = document.createElement('div');
    actions.className = 'row wrap';
    const like = document.createElement('button');
    like.textContent = `❤️ ${(post.likes || []).length}`;
    like.addEventListener('click', () => send({ type: 'postLike', postId: post.id }));
    const comment = document.createElement('button');
    comment.textContent = `💬 ${(post.comments || []).length}`;
    comment.addEventListener('click', () => {
      const text = prompt('اكتب تعليقك:');
      if (text && text.trim()) send({ type: 'postComment', postId: post.id, text: text.trim() });
    });
    actions.append(like, comment);
    if (self && (self.role === 'owner' || lowerName(self.username) === lowerName(post.authorUsername))) {
      const del = document.createElement('button');
      del.textContent = 'حذف'; del.className = 'danger';
      del.addEventListener('click', () => { if (confirm('حذف هذا المنشور؟')) send({ type: 'postDelete', postId: post.id }); });
      actions.appendChild(del);
    }
    div.appendChild(actions);
    for (const c of (post.comments || []).slice(-5)) {
      const p = document.createElement('p');
      p.className = 'private-msg';
      p.innerHTML = `${avatarImg(c.authorAvatar, 'avatar-img avatar-tiny', c.authorFrame)}${esc(c.authorDisplayName)}: `;
      p.appendChild(document.createTextNode(c.text));
      div.appendChild(p);
    }
    els.postList.appendChild(div);
  }
}
const lowerName = (v) => String(v || '').toLowerCase();
function renderProfile() {
  const myAvatar = (profile && profile.avatar) || (self && self.avatar) || '';
  const avatarBox = document.getElementById('myAvatarBox');
  if (avatarBox) {
    const myFrame = (profile && profile.frame) || (self && self.frame) || (commerce && commerce.myFrame) || 'none';
    avatarBox.innerHTML = myAvatar
      ? `<img class="avatar-img avatar-big${frameCls(myFrame)}" alt="صورة بروفايلي" src="${esc(myAvatar)}">`
      : `<span class="avatar-placeholder${frameCls(myFrame)}">👤</span>`;
    const del = document.getElementById('avatarDeleteBtn');
    if (del) del.hidden = !myAvatar;
    const pick = document.getElementById('avatarPickLabel');
    if (pick) pick.firstChild.textContent = myAvatar ? '📷 غيّر صورة البروفايل ' : '📷 حط صورة بروفايل ';
  }
  if (!profile) {
    els.profileBox.innerHTML = '<p class="muted small">تقدر تحط صورة بروفايل فوق. سجّل حسابًا لملف غني ومتابعة وأصدقاء وإنجازات.</p>';
    return;
  }
  els.profileBox.innerHTML = `<div class="list-item frame-${esc(profile.frame || 'none')}">
    ${avatarImg(profile.avatar, 'avatar-img avatar-big', profile.frame)}
    <span class="grow ${profile.vip ? 'vip-name' : ''}">${profile.vip ? '💎 ' : ''}${esc(profile.username)}
    <span class="room-sub">${esc(profile.bio || 'بدون نبذة')} · مستوى ${profile.level} · ${profile.points} نقطة</span>
    <span class="room-sub">متابِعون ${profile.followers} · يتابع ${profile.following} · أصدقاء ${profile.friends}</span>
    <span class="room-sub">${(profile.achievements || []).map((a) => esc(a)).join(' · ')}</span></span></div>
    <div class="list-item"><span class="grow">🙈 وضع المخفي<span class="room-sub">${profile.hideOnline ? 'مفعّل — لا يظهر للآخرين أنك متصل الآن ولا آخر ظهورك' : 'غير مفعّل — يظهر للآخرين أنك متصل الآن'}</span></span><button data-hide-online="${profile.hideOnline ? '0' : '1'}">${profile.hideOnline ? '🟢 إظهار حالتي' : '🙈 إخفاء حالتي'}</button></div>
    <h4>متابِعوني</h4>${(profile.followerNames || []).map((n) => `<div class="list-item"><span class="grow">${esc(n)}</span>${(profile.followingNames || []).includes(n) ? '<span class="room-sub">تتابعه</span>' : `<button data-followback="${esc(n)}">رد المتابعة</button>`}</div>`).join('') || '<p class="muted small">لا متابِعين بعد.</p>'}
    <h4>أتابعهم</h4>${(profile.followingNames || []).map((n) => `<div class="list-item"><span class="grow">${esc(n)}</span><button data-unfollow="${esc(n)}">إلغاء المتابعة</button></div>`).join('') || '<p class="muted small">لا تتابع أحدًا بعد.</p>'}`;
  els.profileBox.querySelectorAll('[data-hide-online]').forEach((b) => b.addEventListener('click', () => send({ type: 'profile', hideOnline: b.dataset.hideOnline === '1' })));
  els.profileBox.querySelectorAll('[data-followback]').forEach((b) => b.addEventListener('click', () => send({ type: 'follow', targetUsername: b.dataset.followback })));
  els.profileBox.querySelectorAll('[data-unfollow]').forEach((b) => b.addEventListener('click', () => send({ type: 'unfollow', targetUsername: b.dataset.unfollow })));
}
function renderNearby(users) {
  els.nearbyList.innerHTML = '';
  if (!nearbyEnabled) return;
  if (!users.length) {
    els.nearbyList.innerHTML = '<p class="muted small">ما في أعضاء قريبين مفعّلين الميزة هسه.</p>';
    return;
  }
  for (const user of users) {
    const div = document.createElement('div');
    div.className = 'list-item';
    const label = document.createElement('span');
    label.className = 'grow';
    label.innerHTML = `${esc(user.displayName || user.username)}<span class="room-sub">📍 ${esc(user.distance)}</span>`;
    const btn = document.createElement('button');
    btn.textContent = 'طلب صداقة';
    btn.addEventListener('click', () => { send({ type: 'friendRequest', targetUsername: user.username }); btn.disabled = true; btn.textContent = 'أُرسل الطلب'; });
    const callBtn = document.createElement('button');
    callBtn.textContent = '📹 استدعاء مجاني';
    callBtn.addEventListener('click', () => {
      if (confirm(`استدعاء ${user.displayName || user.username} لمكالمة فيديو مجانًا؟`)) {
        send({ type: 'nearbyCall', targetUsername: user.username });
      }
    });
    div.append(label, btn, callBtn);
    els.nearbyList.appendChild(div);
  }
}
function renderNotifications() {
  els.notificationList.innerHTML = notifications.length ? '' : '<p class="muted small">لا إشعارات.</p>';
  for (const n of notifications.slice(-10).reverse()) {
    const div = document.createElement('div');
    div.className = 'private-msg';
    div.textContent = `${n.read ? '' : '🔔 '}${n.text}`;
    els.notificationList.appendChild(div);
  }
}
function sendGift(user) {
  const gifts = commerce && commerce.settings.gifts || [];
  if (!gifts.length) return alert('لا هدايا مضبوطة.');
  const choice = prompt(`رصيدك ${commerce ? commerce.balance || 0 : 0} عملة. اختر هدية برقمها:\n` + gifts.map((g, i) => `${i + 1}. ${g.icon} ${g.name} — ${g.cost} عملة`).join('\n'));
  const gift = gifts[Number(choice) - 1];
  if (gift) send({ type: 'gift', giftId: gift.id, toId: user.id });
}
function renderStageBox() {
  if (!room) { els.stageBox.innerHTML = ''; return; }
  els.stageBox.innerHTML = '';
  if (room.nowPlaying) {
    const div = document.createElement('div');
    div.className = 'private-msg';
    div.innerHTML = `🎵 <strong>${esc(room.nowPlaying.title)}</strong> <span class="room-sub">بدأها ${esc(room.nowPlaying.startedBy)}</span>`;
    const musicUrl = safeHttpsUrl(room.nowPlaying.url);
    if (musicUrl) {
      const a = document.createElement('a');
      a.href = musicUrl; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = 'افتح الموسيقى/الكاريوكي';
      div.appendChild(document.createElement('br')); div.appendChild(a);
      if (/\.(mp3|ogg|wav)(\?|$)/i.test(musicUrl)) {
        const audio = document.createElement('audio');
        audio.controls = true; audio.src = musicUrl; audio.style.width = '100%';
        div.appendChild(audio);
      }
    }
    els.stageBox.appendChild(div);
  }
  for (const event of (room.events || []).slice(-5)) {
    const div = document.createElement('div');
    div.className = 'list-item';
    div.innerHTML = `<span class="grow">📅 ${esc(event.title)}
      <span class="room-sub">${new Date(event.startsAt).toLocaleString('ar')} · ${esc(event.description || '')}</span></span>`;
    els.stageBox.appendChild(div);
  }
  if (room.poll) {
    const div = document.createElement('div');
    div.className = 'private-msg';
    div.innerHTML = `<strong>📊 ${esc(room.poll.question)}</strong>`;
    room.poll.options.forEach((option, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `<span class="grow">${esc(option)} — ${room.poll.counts[i] || 0}</span>`;
      if (!room.poll.closed) row.appendChild(actionBtn('صوّت', () => send({ type: 'pollVote', optionIndex: i })));
      div.appendChild(row);
    });
    if (canMod() && !room.poll.closed) div.appendChild(actionBtn('إغلاق الاستطلاع', () => send({ type: 'pollClose' })));
    els.stageBox.appendChild(div);
  }
  if (room.quiz) {
    const div = document.createElement('div');
    div.className = 'private-msg';
    div.innerHTML = `<strong>🧠 ${esc(room.quiz.question)}</strong>`;
    room.quiz.options.forEach((option, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `<span class="grow">${esc(option)}${room.quiz.closed && room.quiz.correctIndex === i ? ' ✅' : ''}</span>`;
      if (!room.quiz.closed && !room.quiz.answered) {
        row.appendChild(actionBtn('أجب', () => send({ type: 'quizAnswer', optionIndex: i })));
      }
      div.appendChild(row);
    });
    if (canMod() && !room.quiz.closed) div.appendChild(actionBtn('إغلاق المسابقة', () => send({ type: 'quizClose' })));
    els.stageBox.appendChild(div);
  }
  if (room.quizLeaderboard && room.quizLeaderboard.length) {
    const div = document.createElement('div');
    div.innerHTML = '<strong>🏆 متصدرو المسابقات</strong>' + room.quizLeaderboard.slice(0, 5)
      .map((x) => `<div class="room-sub">${esc(x.username)} — ${x.points} نقطة</div>`).join('');
    els.stageBox.appendChild(div);
  }
  if (room.analytics) {
    const div = document.createElement('div');
    div.className = 'muted small';
    div.textContent = `تحليلات الغرفة: دخول ${room.analytics.joins} · رسائل ${room.analytics.messages} · ذروة ${room.analytics.peak} · زوار فريدون ${room.analytics.uniqueVisitors}`;
    els.stageBox.appendChild(div);
  }
  for (const report of room.reports || []) {
    const div = document.createElement('div');
    div.className = 'list-item';
    div.innerHTML = `<span class="grow">🚩 بلاغ عن ${esc(report.targetName)}<span class="room-sub">${esc(report.reason)}</span></span>`;
    div.appendChild(actionBtn('حلّ البلاغ', () => send({ type: 'reportResolve', reportId: report.id })));
    els.stageBox.appendChild(div);
  }
}
function renderCommerceAdmin() {
  if (!dashboard || !dashboard.commerce || !isOwner()) return;
  const c = dashboard.commerce;
  els.commerceAdminBox.innerHTML = `<div>الدخل المسجل: <strong>${Object.entries(c.revenueByCurrency || {})
    .map(([cur, cents]) => money(cents, cur)).join(' · ') || '0'}</strong>
    <span class="room-sub">طلبات معلقة ${c.pendingOrders} · VIP نشط ${c.vipUsers.length} · غرف مدفوعة ${c.paidRooms.length}</span></div>`;
  for (const order of c.orders.slice(0, 20)) {
    const row = document.createElement('div');
    row.className = 'list-item';
    row.innerHTML = `<span class="grow">${esc(order.username)} — ${esc(order.planSnapshot.label)}
      <span class="room-sub">${esc(order.status)} · ${money(order.amountCents, order.currency)} · ${esc(order.provider)}</span></span>`;
    if (order.status.startsWith('pending')) {
      row.appendChild(actionBtn('تفعيل يدوي', () => send({ type: 'commerceAdmin', action: 'approveOrder', orderId: order.id })));
      row.appendChild(actionBtn('رفض', () => send({ type: 'commerceAdmin', action: 'rejectOrder', orderId: order.id })));
    }
    els.commerceAdminBox.appendChild(row);
  }
  for (const req of c.payoutRequests || []) {
    if (req.status !== 'pending_manual') continue;
    const row = document.createElement('div');
    row.className = 'list-item';
    row.innerHTML = `<span class="grow">طلب سحب ${esc(req.username)} — ${req.amountCoins} عملة
      <span class="room-sub">${esc(req.note || '')} · تحويل يدوي خارج المنصة</span></span>`;
    row.appendChild(actionBtn('موافقة', () => send({ type: 'commerceAdmin', action: 'approvePayout', requestId: req.id })));
    row.appendChild(actionBtn('رفض', () => send({ type: 'commerceAdmin', action: 'rejectPayout', requestId: req.id })));
    els.commerceAdminBox.appendChild(row);
  }
  const expiring = document.createElement('div');
  expiring.innerHTML = `<span class="room-sub">قرب انتهاء VIP: ${c.expiringVip.map((u) => esc(u.username)).join('، ') || 'لا أحد'}
    · غرف قرب الانتهاء: ${c.expiringRooms.map((r) => esc(r.name)).join('، ') || 'لا شيء'}</span>`;
  els.commerceAdminBox.appendChild(expiring);
  const a = dashboard.analytics;
  els.analyticsBox.innerHTML = a ? `<div>دخول كلي ${a.joins} · رسائل ${a.messages} · ذروة متصلين ${a.peakOnline}
    <span class="room-sub">أفضل الغرف: ${a.topRooms.map((r) => `${esc(r.name)} (${r.joins})`).join('، ') || '—'}</span>
    <span class="room-sub">أفضل المضيفين: ${a.topHosts.map((h) => `${esc(h.username)} (${h.earningsCoins})`).join('، ') || '—'}</span>
    <span class="room-sub">بلاغات مفتوحة: ${(dashboard.reports || []).length}</span></div>` : '';
}

/* ---------- إجراءات الواجهة ---------- */
els.roomSearch.addEventListener('input', renderRooms);
if (els.messageInput) els.messageInput.maxLength = 1000;
els.createRoom.addEventListener('click', () => {
  const name = els.newRoom.value.trim();
  if (!name) return showError(els.appError, 'اكتب اسم الغرفة أولًا.');
  send({
    type: 'createRoom', name, category: els.newRoomCategory.value,
    topic: els.newRoomTopic.value.trim(), capacity: Number(els.newRoomCapacity.value || 200),
    password: els.newRoomPassword.value,
  });
  els.newRoom.value = ''; els.newRoomTopic.value = ''; els.newRoomPassword.value = '';
});
els.newRoom.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) els.createRoom.click(); });
els.leaveRoom.addEventListener('click', () => { leaveVoice(false); send({ type: 'leaveRoom' }); });
els.deleteRoom.addEventListener('click', () => {
  if (room && confirm(`حذف غرفة «${room.name}» نهائيًا؟`)) admin('deleteRoom');
});
els.lock.addEventListener('click', () => { if (room) admin(room.locked ? 'unlock' : 'lock'); });
els.privateToggle.addEventListener('click', () => { if (room) send({ type: 'privateToggle', enabled: !room.privateEnabled }); });
els.feature.addEventListener('click', () => { if (room) admin(room.featured ? 'unfeature' : 'feature'); });
els.clearQueue.addEventListener('click', () => admin('clearMicQueue'));
els.roomSettings.addEventListener('click', () => {
  if (!room) return;
  const topic = prompt('موضوع/وصف الغرفة:', room.topic || '');
  if (topic === null) return;
  const category = prompt('التصنيف: general (عام) أو countries (دول) أو regions (مناطق):', room.category);
  if (category === null) return;
  const capacity = prompt('سعة الغرفة (2 إلى 1000):', String(room.capacity));
  if (capacity === null) return;
  const password = prompt(room.hasPassword
    ? 'كلمة سر جديدة، أو اتركها فارغة حتى تضل القديمة، أو اكتب «إلغاء» لحذفها:'
    : 'كلمة سر الغرفة (اختيارية، اتركها فارغة بلا كلمة سر):', '');
  if (password === null) return;
  const patch = { topic: topic.trim(), category: category.trim(), capacity: Number(capacity) };
  if (!room.hasPassword) patch.password = password;
  else if (password.trim() === 'إلغاء') patch.password = '';
  else if (password) patch.password = password;
  admin('updateRoom', patch);
});
els.requestMic.addEventListener('click', async () => {
  if (!room) return alert('ادخل غرفة أولًا.');
  if (!activeVoiceId && !(await ensureVoiceJoined())) return;
  const me = selfMember();
  const cancelling = Boolean(me && me.handRaised);
  if (!send({ type: cancelling ? 'cancelMicRequest' : 'requestMic' })) return alert(offlineMsg);
  els.micStatus.textContent = cancelling
    ? 'أُلغي طلب المايك.'
    : '✋ انبعت طلب المايك، انتظر منح المشرف.';
});
els.unpin.addEventListener('click', () => send({ type: 'unpin', roomId: room.id }));
els.announce.addEventListener('click', () => {
  const text = prompt('نص الإعلان المثبت:');
  if (text && text.trim()) admin('announce', { text: text.trim() });
});
els.addChannel.addEventListener('click', () => {
  const name = els.newChannel.value.trim();
  if (name) { els.newChannel.value = ''; admin('createChannel', { name }); }
});
els.addVoice.addEventListener('click', () => {
  const name = els.newVoice.value.trim();
  if (name) { els.newVoice.value = ''; admin('createVoice', { name }); }
});
els.invite.addEventListener('click', async () => {
  if (!room) return;
  const link = `${location.origin}${location.pathname}?room=${encodeURIComponent(room.id)}`;
  const text = `تعال ادخل غرفتي «${room.name}» في الشات:\n${link}\nتقدر تدخل زائر باسم مستعار أو تسوّي حساب.`;
  try {
    if (navigator.share) await navigator.share({ title: room.name, text, url: link });
    else { await navigator.clipboard.writeText(text); alert('نُسخت الدعوة. الصقها لأصدقائك.'); }
  } catch { /* ألغى المستخدم المشاركة */ }
});
els.imageBtn.addEventListener('click', () => els.imageInput.click());
els.imageInput.addEventListener('change', async () => {
  const file = els.imageInput.files && els.imageInput.files[0];
  els.imageInput.value = '';
  if (!file || !room || !activeChannelId) return;
  try {
    const image = await compressImage(file);
    if (send({ type: 'chat', channelId: activeChannelId, text: els.messageInput.value.trim(), image })) els.messageInput.value = '';
    else alert(offlineMsg);
  } catch { alert('تعذّر تجهيز الصورة، جرّب صورة ثانية.'); }
});
els.postImageBtn.addEventListener('click', () => els.postImageInput.click());
els.postImageInput.addEventListener('change', async () => {
  const file = els.postImageInput.files && els.postImageInput.files[0];
  els.postImageInput.value = '';
  if (!file) return;
  try {
    pendingPostImage = await compressImage(file);
    els.postImageName.textContent = 'تم تجهيز الصورة، اضغط نشر.';
  } catch (err) { alert(err.message || 'تعذّر تجهيز الصورة.'); }
});
document.getElementById('postVideoBtn').addEventListener('click', () => document.getElementById('postVideoInput').click());
document.getElementById('postVideoInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  pendingPostVideoId = '';
  if (file.size > 8 * 1024 * 1024) { els.postImageName.textContent = ''; return alert('الفيديو كبير. الحد ٨ ميغا، اختر فيديو أقصر.'); }
  els.postImageName.textContent = 'جارٍ رفع الفيديو…';
  try {
    const res = await fetch('/api/post-video', { method: 'POST', headers: { 'Content-Type': file.type || 'video/mp4' }, body: file });
    const data = await res.json();
    if (!res.ok || !data.videoId) throw new Error(data.error || 'تعذّر رفع الفيديو.');
    pendingPostVideoId = data.videoId;
    els.postImageName.textContent = 'تم تجهيز الفيديو، اضغط نشر.';
  } catch (err) { pendingPostVideoId = ''; els.postImageName.textContent = ''; alert(err.message); }
});
els.postPublishBtn.addEventListener('click', () => {
  const text = els.postText.value.trim();
  if (!text && !pendingPostImage && !pendingPostVideoId) return alert('اكتب منشورًا أو أضف صورة أو فيديو.');
  if (!send({ type: 'postCreate', text, image: pendingPostImage, videoId: pendingPostVideoId })) return alert(offlineMsg);
  els.postText.value = ''; pendingPostImage = ''; pendingPostVideoId = ''; els.postImageName.textContent = '';
});

document.getElementById('cameraFilter').addEventListener('change', applyCameraFilter);
document.getElementById('cameraSticker').addEventListener('change', applyCameraFilter);
document.getElementById('capturePhotoBtn').addEventListener('click', () => {
  const video=document.querySelector('.tile.local-tile video');
  if(!video || !video.videoWidth) return alert('شغّل الكاميرا أولًا حتى تلتقط صورة.');
  if(!room || !activeChannelId) return alert('ادخل غرفة أولًا لإرسال الصورة.');
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,640/Math.max(video.videoWidth,video.videoHeight));
  canvas.width=Math.round(video.videoWidth*scale); canvas.height=Math.round(video.videoHeight*scale);
  const ctx=canvas.getContext('2d'); ctx.filter=cameraFilterCss();
  ctx.drawImage(video,0,0,canvas.width,canvas.height); drawStickerFrame(ctx,canvas.width,canvas.height);
  alert(send({type:'chat',channelId:activeChannelId,text:'📸',image:canvas.toDataURL('image/jpeg',0.5)}) ? 'انبعثت الصورة للغرفة 📸' : offlineMsg);
});
document.getElementById('locationBtn').addEventListener('click', () => {
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(5,8,20,.96);z-index:99;color:#fff;padding:70px 20px;text-align:center;overflow-y:auto';
  ov.innerHTML = '<h2>➕ خيارات</h2>';
  const items = [...document.querySelectorAll('.floatBtn')].filter((b) => b.id !== 'installFloatBtn');
  for (const b of items) {
    const item = document.createElement('button');
    item.type = 'button'; item.textContent = b.textContent;
    item.style.cssText = 'display:block;width:100%;margin:10px 0;min-height:52px;border-radius:16px;background:#1b2447;color:#fff;font-size:1.1rem';
    item.addEventListener('click', () => { ov.remove(); b.click(); });
    ov.appendChild(item);
  }
  const loc = document.createElement('button');
  loc.type = 'button'; loc.textContent = '📍 مشاركة موقعي';
  loc.style.cssText = 'display:block;width:100%;margin:10px 0;min-height:52px;border-radius:16px;background:#1b2447;color:#fff;font-size:1.1rem';
  loc.addEventListener('click', () => { ov.remove(); shareMyLocation(); });
  ov.appendChild(loc);
  const c = document.createElement('button'); c.textContent = '✕ إغلاق';
  c.addEventListener('click', () => ov.remove()); ov.appendChild(c);
  document.body.appendChild(ov);
});
function shareMyLocation() {
  if(!room || !activeChannelId) return;
  shareLocationOnce((link)=>send({type:'chat',channelId:activeChannelId,text:link}));
}
document.getElementById('postLocationBtn').addEventListener('click', () => {
  shareLocationOnce((link)=>{ els.postText.value=(els.postText.value.trim()+'\n'+link).trim().slice(0,1000); alert('أُضيف رابط موقعك للمنشور. اضغط نشر إذا بدك تنشره.'); });
});
document.getElementById('storyImageBtn').addEventListener('click',()=>document.getElementById('storyImageInput').click());
document.getElementById('storyImageInput').addEventListener('change',async(e)=>{
  const file=e.target.files&&e.target.files[0]; e.target.value=''; if(!file) return;
  try{ pendingStoryImage=await compressImage(file); document.getElementById('storyImageName').textContent='تم تجهيز صورة القصة، اضغط نشر قصة.'; }
  catch(err){ alert(err.message||'تعذّر تجهيز الصورة.'); }
});
document.getElementById('storyPublishBtn').addEventListener('click',()=>{
  const text=document.getElementById('storyText').value.trim();
  if(!text && !pendingStoryImage) return alert('اكتب قصة أو أضف صورة.');
  if(!send({type:'storyCreate',text,image:pendingStoryImage})) return alert(offlineMsg);
  document.getElementById('storyText').value=''; pendingStoryImage=''; document.getElementById('storyImageName').textContent='';
});
els.sendForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = els.messageInput.value.trim();
  if (!text || !room || !activeChannelId) return;
  if (!send({ type: 'chat', channelId: activeChannelId, text })) { showError(els.appError, offlineMsg); return; }
  els.messageInput.value = '';
});
els.menuBtn.addEventListener('click', () => { document.body.classList.remove('panel-hidden'); els.sidebar.style.display=''; els.sidebar.classList.toggle('open'); });
els.closeSidebar.addEventListener('click', () => { els.sidebar.classList.remove('open'); els.sidebar.style.display='none'; document.body.classList.add('panel-hidden'); });
const avatarFileEl = document.getElementById('avatarFile');
if (avatarFileEl) avatarFileEl.addEventListener('change', async () => {
  const file = avatarFileEl.files && avatarFileEl.files[0];
  avatarFileEl.value = '';
  if (!file) return;
  try { await setAvatar(await compressAvatar(file)); alert('📷 انحطت صورة بروفايلك'); }
  catch (err) { alert(err.message); }
});
const avatarDeleteEl = document.getElementById('avatarDeleteBtn');
if (avatarDeleteEl) avatarDeleteEl.addEventListener('click', async () => {
  if (!confirm('تحذف صورة بروفايلك؟')) return;
  try { await setAvatar(''); alert('🗑️ انحذفت صورة البروفايل'); }
  catch (err) { alert(err.message); }
});
els.editProfile.addEventListener('click', () => {
  const bio = prompt('نبذتك:', profile ? profile.bio || '' : '');
  if (bio === null) return;
  send({ type: 'profile', bio: bio.trim() });
});
els.nearbyBtn.addEventListener('click', () => {
  if (nearbyEnabled) { send({ type: 'nearby', enabled: false }); return; }
  if (!navigator.geolocation) return alert('الموقع غير مدعوم في هذا المتصفح.');
  els.nearbyBtn.disabled = true;
  els.nearbyBtn.textContent = 'جارٍ تحديد الموقع التقريبي…';
  navigator.geolocation.getCurrentPosition((pos) => {
    els.nearbyBtn.disabled = false;
    send({ type: 'nearby', enabled: true, lat: pos.coords.latitude, lng: pos.coords.longitude });
  }, () => {
    els.nearbyBtn.disabled = false;
    els.nearbyBtn.textContent = 'تفعيل أصدقاء بالقرب';
    alert('ما قدرت أقرأ الموقع. اسمح بالموقع للمتصفح إذا بدك الميزة.');
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
});
els.payout.addEventListener('click', () => {
  const amount = prompt(`أرباحك ${commerce ? commerce.earningsCoins || 0 : 0} عملة. كم تطلب سحبه؟`);
  if (!amount) return;
  send({ type: 'payoutRequest', amount: Number(amount), note: prompt('ملاحظة للمالك (بدون بيانات بنكية هنا):', '') || '' });
});
els.event.addEventListener('click', () => {
  const title = prompt('عنوان الفعالية:'); if (!title) return;
  const when = prompt('الوقت بصيغة 2026-12-13T20:00:', '');
  send({ type: 'eventCreate', title, description: prompt('الوصف:', '') || '',
    startsAt: when ? new Date(when).getTime() : Date.now() });
});
els.poll.addEventListener('click', () => {
  const question = prompt('سؤال الاستطلاع:'); if (!question) return;
  const options = (prompt('الخيارات مفصولة بفاصلة:', '') || '').split(/[،,]/).map((x) => x.trim()).filter(Boolean);
  send({ type: 'pollCreate', question, options });
});
els.quiz.addEventListener('click', () => {
  const question = prompt('سؤال المسابقة:'); if (!question) return;
  const options = (prompt('الخيارات مفصولة بفاصلة:', '') || '').split(/[،,]/).map((x) => x.trim()).filter(Boolean);
  const correct = Number(prompt(`رقم الإجابة الصحيحة من 1 إلى ${options.length}:`, '1')) - 1;
  send({ type: 'quizCreate', question, options, correctIndex: correct });
});
els.music.addEventListener('click', () => {
  const title = prompt('عنوان الموسيقى/الكاريوكي، أو اتركه فارغًا للإيقاف:', '');
  if (title === null) return;
  if (!title.trim()) return send({ type: 'nowPlaying', title: '', url: '' });
  send({ type: 'nowPlaying', title: title.trim(), url: prompt('رابط https لملف صوتي أو صفحة موسيقى:', '') || '' });
});
els.safeMode.addEventListener('click', () => {
  if (room) send({ type: 'safeMode', enabled: !room.safeMode });
});
els.tip.addEventListener('click', () => {
  if (!room) return;
  const amount = prompt('كم عملة تدعم بها مضيف الغرفة؟');
  if (amount) send({ type: 'tipHost', amount: Number(amount), targetUsername: room.ownerUsername });
});
els.commerceSettings.addEventListener('click', () => {
  if (!commerce) return;
  const settings = JSON.parse(JSON.stringify(commerce.settings));
  settings.currency = prompt('عملة الأسعار (EUR/USD/SAR...):', settings.currency) || settings.currency;
  for (const plan of Object.values(settings.plans)) {
    const price = prompt(`سعر «${plan.label}» بالسنت/الهللة:`, String(plan.priceCents));
    if (price === null) return;
    plan.priceCents = Number(price);
    if (plan.days !== undefined) {
      const days = prompt(`مدة «${plan.label}» بالأيام:`, String(plan.days));
      if (days === null) return;
      plan.days = Number(days);
    }
  }
  settings.paypalEmail = prompt('حساب الدفع (ما بينعرض عامًا، ليان تعطيه خاصًا بس):', settings.paypalEmail || '') ?? settings.paypalEmail;
  settings.terms = prompt('نص الشروط:', settings.terms) ?? settings.terms;
  settings.refund = prompt('نص الاسترداد:', settings.refund) ?? settings.refund;
  send({ type: 'commerceAdmin', action: 'updateSettings', settings });
});
els.grantCoins.addEventListener('click', () => {
  const targetUsername = prompt('اسم المستخدم المسجل:'); if (!targetUsername) return;
  const amount = prompt('كمية العملات (سالب للخصم):'); if (!amount) return;
  send({ type: 'commerceAdmin', action: 'grantCoins', targetUsername, amount: Number(amount) });
});
els.ad.addEventListener('click', () => {
  const title = prompt('عنوان الإعلان:'); if (!title) return;
  send({ type: 'commerceAdmin', action: 'upsertAd', ad: { title,
    text: prompt('نص الإعلان:', '') || '', url: prompt('رابط https اختياري:', '') || '', active: true } });
});
els.safety.addEventListener('click', () => {
  const words = prompt('كلمات ممنوعة مفصولة بفاصلة:', dashboard && dashboard.safety ? dashboard.safety.blockedWords.join('،') : '');
  if (words === null) return;
  const share = prompt('نسبة المضيف من الدعم %:', String(commerce ? commerce.settings.creatorSharePercent : 70));
  send({ type: 'safetyAdmin', blockedWords: words.split(/[،,]/).map((x) => x.trim()).filter(Boolean),
    creatorSharePercent: Number(share) });
});
els.lowDataBtn.addEventListener('click', async () => {
  lowData = !lowData;
  els.lowDataBtn.textContent = lowData ? '📉 بيانات منخفضة: تعمل' : '📉 بيانات منخفضة';
  if (lowData && camOn) await setCam(false);
  showError(els.mediaError, lowData ? 'وضع البيانات المنخفضة: كاميرا مطفأة وجودة أقل عند تشغيلها.' : '');
});
async function maybeTranslateCaption(text) {
  try {
    if (!window.Translator || !captionsOn) return;
    const target = (navigator.language || 'ar').slice(0, 2);
    if (target === 'ar') return;
    const translator = await window.Translator.create({ sourceLanguage: 'ar', targetLanguage: target });
    const translated = await translator.translate(text);
    els.captionBox.textContent += ` — ${translated}`;
  } catch { /* الترجمة تعتمد على دعم المتصفح */ }
}
els.captionBtn.addEventListener('click', () => {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (captionsOn) {
    captionsOn = false;
    if (speechRecognition) speechRecognition.stop();
    els.captionBtn.textContent = '💬 تعليقات/ترجمة';
    return;
  }
  if (!Recognition) {
    els.captionBox.hidden = false;
    els.captionBox.textContent = 'التعليقات الصوتية غير مدعومة في هذا المتصفح. تقدر تستقبل تعليقات غيرك إن فعّلها.';
    return;
  }
  if (!activeVoiceId) return showError(els.mediaError, 'ادخل غرفة صوتية أولًا للتعليقات.');
  captionsOn = true;
  els.captionBtn.textContent = '💬 التعليقات تعمل';
  speechRecognition = new Recognition();
  speechRecognition.lang = 'ar-SA';
  speechRecognition.interimResults = false;
  speechRecognition.continuous = true;
  speechRecognition.onresult = (event) => {
    const text = event.results[event.results.length - 1][0].transcript;
    send({ type: 'caption', text, lang: 'ar' });
  };
  speechRecognition.onend = () => { if (captionsOn) { try { speechRecognition.start(); } catch { /* ignore */ } } };
  speechRecognition.start();
});

/* ---------- الصوت والفيديو: SFU أو mesh ----------
 * وضع SFU (سيرفر دائم): LiveKit ذاتي الاستضافة، كل مشارك يرفع وسائطه
 * مرة واحدة وSFU يوزّع بطبقات simulcast؛ رمز الدخول من سيرفر الشات.
 * وضع mesh (Render، بلا متغيرات LiveKit): كل جهاز يتصل بكل جهاز مباشرة
 * WebRTC، والإشارات (عرض/جواب/ICE) عبر WebSocket على سيرفر الشات نفسه.
 * مناسب لمجموعات صغيرة فقط، وبلا أي خدمة إشارات أو CDN خارجي. */
let lkRoom = null;
let lkConnecting = false;
let lkLoadPromise = null;
let meshPeers = new Map(); // connId -> {pc, username, polite, makingOffer, ignoreOffer, remoteStream, pendingIce}
function emptyMediaStream() {
  try { return new MediaStream(); } catch { return null; }
}
let localStream = emptyMediaStream();
let meshJoinedAck = false;

function loadLiveKit() {
  if (window.LivekitClient) return Promise.resolve();
  if (!lkLoadPromise) {
    lkLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/livekit-client.umd.js';
      script.onload = () => resolve();
      script.onerror = () => { lkLoadPromise = null; reject(new Error('مكتبة الصوت/الفيديو لم تُحمّل من السيرفر.')); };
      document.head.appendChild(script);
    });
  }
  return lkLoadPromise;
}

async function joinVoice(voiceRoomId, voiceName) {
  if (!room || lkConnecting) return;
  if (activeVoiceId === voiceRoomId && (lkRoom || mediaMode === 'mesh')) return;
  leaveVoice(false);
  activeVoiceId = voiceRoomId;
  meshJoinedAck = false;
  els.videoSection.hidden = false;
  els.sidebar.classList.remove('open'); els.sidebar.style.display='none'; document.body.classList.add('panel-hidden');
  els.activeVoiceName.textContent = `🔊 ${voiceName}`;
  showError(els.mediaError, '');
  if (mediaMode === 'mesh') {
    send({ type: 'joinVoice', voiceRoomId });
    syncMeshWithRoom();
    renderRoom();
    return;
  }
  await joinVoiceSfu(voiceRoomId);
}

async function joinVoiceSfu(voiceRoomId) {
  lkConnecting = true;
  try {
    send({ type: 'joinVoice', voiceRoomId });
    await new Promise((r) => setTimeout(r, 150));
    const res = await fetch('/api/livekit/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: room.id, voiceRoomId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'تعذّر الحصول على رمز دخول الصوت.');
    await loadLiveKit();
    const LK = window.LivekitClient;
    lkRoom = new LK.Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: LK.VideoPresets.h720.resolution },
      publishDefaults: {
        simulcast: true,
        videoSimulcastLayers: [LK.VideoPresets.h180, LK.VideoPresets.h360, LK.VideoPresets.h720],
        videoCodec: 'vp8',
        dtx: true,
        red: true,
      },
    });
    lkRoom.on(LK.RoomEvent.TrackSubscribed, (track, publication, participant) => {
      attachRemoteTrack(track, participant);
    });
    lkRoom.on(LK.RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      track.detach().forEach((el) => el.remove());
      if (!participant.videoTrackPublications.size) removeTile(participant.identity);
    });
    lkRoom.on(LK.RoomEvent.ParticipantDisconnected, (participant) => {
      removeTile(participant.identity);
    });
    lkRoom.on(LK.RoomEvent.LocalTrackPublished, (publication) => {
      if (publication.source === LK.Track.Source.Camera && publication.track) {
        addLocalTile(publication.track);
      }
    });
    lkRoom.on(LK.RoomEvent.LocalTrackUnpublished, (publication) => {
      if (publication.source === LK.Track.Source.Camera) removeTile('local');
    });
    lkRoom.on(LK.RoomEvent.Disconnected, () => {
      if (activeVoiceId) showError(els.mediaError, 'انقطع اتصال الصوت/الفيديو. ادخل الغرفة الصوتية من جديد.');
    });
    await lkRoom.connect(data.url, data.token, { autoSubscribe: true });
    if (data.muted) showError(els.mediaError, 'المشرف كاتم مايكك في هذه الغرفة.');
    else if (!data.micGranted) showError(els.mediaError, 'أنت مستمع. اطلب المايك وانتظر منح المشرف.');
    renderRoom();
  } catch (err) {
    showError(els.mediaError, `تعذّر دخول الغرفة الصوتية: ${err.message}`);
    activeVoiceId = null;
    els.videoSection.hidden = true;
    if (lkRoom) { try { await lkRoom.disconnect(); } catch { /* ignore */ } lkRoom = null; }
  } finally {
    lkConnecting = false;
  }
}

/* ----- وضع mesh: اتصال مباشر بين الأجهزة، إشارات عبر سيرفر الشات ----- */
function syncMeshWithRoom() {
  if (mediaMode !== 'mesh' || !activeVoiceId || !room) return;
  if (!room.voiceRooms.some((v) => v.id === activeVoiceId)) { leaveVoice(false); return; }
  if (meshJoinedAck) {
    const me = room.users.find((u) => self && u.id === self.id);
    if (!me || me.voiceRoomId !== activeVoiceId) { if (meshJoinedAck) leaveVoice(false); return; }
  }
  const desired = new Map();
  for (const user of room.users) {
    if (user.voiceRoomId === activeVoiceId && self && user.id !== self.id) {
      desired.set(user.id, user.username);
    }
  }
  for (const [peerId, peer] of [...meshPeers]) {
    if (!desired.has(peerId)) closeMeshPeer(peerId, peer);
  }
  for (const [peerId, username] of desired) {
    if (!meshPeers.has(peerId)) createMeshPeer(peerId, username);
    else meshPeers.get(peerId).username = username;
  }
}
function createMeshPeer(peerId, username) {
  const pc = new RTCPeerConnection({ iceServers });
  const peer = {
    pc, username,
    polite: Boolean(self && self.id > peerId),
    makingOffer: false, ignoreOffer: false,
    remoteStream: new MediaStream(), pendingIce: [],
  };
  meshPeers.set(peerId, peer);
  ensureMeshTile(peerId, username);
  pc.ontrack = (event) => {
    if (event.streams && event.streams[0]) peer.remoteStream = event.streams[0];
    else peer.remoteStream.addTrack(event.track);
    const tile = ensureMeshTile(peerId, peer.username);
    const video = tile.querySelector('video');
    if (video.srcObject !== peer.remoteStream) video.srcObject = peer.remoteStream;
    video.play().catch(() => { /* يحتاج تفاعل المستخدم أحيانًا */ });
  };
  pc.onicecandidate = (event) => {
    send({
      type: 'rtcSignal', to: peerId,
      signal: { kind: 'ice', candidate: event.candidate ? event.candidate.toJSON() : null },
    });
  };
  pc.onnegotiationneeded = async () => {
    try {
      peer.makingOffer = true;
      await pc.setLocalDescription();
      send({ type: 'rtcSignal', to: peerId, signal: { kind: 'offer', sdp: pc.localDescription.sdp } });
    } catch (err) { console.warn('mesh offer', err); }
    finally { peer.makingOffer = false; }
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') {
      showError(els.mediaError, 'تعذّر الاتصال المباشر ببعض المشاركين (شبكة صارمة). جرّب شبكة أخرى.');
      try { pc.restartIce(); } catch { /* ignore */ }
    }
  };
  // الطرف ذو المعرّف الأصغر يبدأ بإنشاء قناتي الصوت والفيديو؛
  // الطرف الآخر يستقبلهما ثم يفعّل إرساله عليهما عند تشغيل المايك/الكاميرا.
  if (self && self.id < peerId) {
    pc.addTransceiver('audio', { direction: 'sendrecv' });
    pc.addTransceiver('video', { direction: 'sendrecv' });
  }
  applyLocalTracks(peer);
  return peer;
}
function applyLocalTracks(peer) {
  for (const transceiver of peer.pc.getTransceivers()) {
    const kind = transceiver.receiver && transceiver.receiver.track
      ? transceiver.receiver.track.kind : null;
    if (kind !== 'audio' && kind !== 'video') continue;
    const track = kind === 'audio'
      ? (localStream ? localStream.getAudioTracks()[0] : null) : (localStream ? localStream.getVideoTracks()[0] : null);
    if (transceiver.sender.track !== (track || null)) {
      transceiver.sender.replaceTrack(track || null).catch(() => { /* ignore */ });
    }
    if (transceiver.direction !== 'sendrecv') transceiver.direction = 'sendrecv';
  }
}
async function handleRtcSignal(msg) {
  if (mediaMode !== 'mesh' || !activeVoiceId || msg.voiceRoomId !== activeVoiceId) return;
  let peer = meshPeers.get(msg.from);
  if (!peer) {
    const user = room && room.users.find((u) => u.id === msg.from);
    if (!user) return;
    peer = createMeshPeer(msg.from, user.username);
  }
  const { pc } = peer;
  const signal = msg.signal || {};
  if (signal.kind === 'offer') {
    const collision = peer.makingOffer || pc.signalingState !== 'stable';
    peer.ignoreOffer = !peer.polite && collision;
    if (peer.ignoreOffer) return;
    await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
    await flushPendingIce(peer);
    applyLocalTracks(peer);
    await pc.setLocalDescription();
    send({ type: 'rtcSignal', to: msg.from, signal: { kind: 'answer', sdp: pc.localDescription.sdp } });
  } else if (signal.kind === 'answer') {
    if (pc.signalingState === 'stable') return;
    await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
    await flushPendingIce(peer);
    applyLocalTracks(peer);
  } else if (signal.kind === 'ice') {
    if (!pc.remoteDescription) { peer.pendingIce.push(signal.candidate); return; }
    try { await pc.addIceCandidate(signal.candidate); }
    catch (err) { if (!peer.ignoreOffer) console.warn('mesh ice', err); }
  }
}
async function flushPendingIce(peer) {
  const pending = peer.pendingIce;
  peer.pendingIce = [];
  for (const candidate of pending) {
    try { await peer.pc.addIceCandidate(candidate); } catch { /* ignore */ }
  }
}
function ensureMeshTile(peerId, username) {
  let tile = els.videoGrid.querySelector(`.tile[data-mesh-id="${CSS.escape(peerId)}"]`);
  if (tile) {
    tile.querySelector('.tile-name').textContent = username;
    return tile;
  }
  tile = document.createElement('div');
  tile.className = 'tile';
  tile.dataset.meshId = peerId;
  const video = document.createElement('video');
  video.autoplay = true; video.playsInline = true;
  const label = document.createElement('span');
  label.className = 'tile-name';
  label.textContent = username;
  tile.append(video, label);
  els.videoGrid.appendChild(tile);
  return tile;
}
function closeMeshPeer(peerId, peer) {
  meshPeers.delete(peerId);
  try { peer.pc.close(); } catch { /* ignore */ }
  const tile = els.videoGrid.querySelector(`.tile[data-mesh-id="${CSS.escape(peerId)}"]`);
  if (tile) tile.remove();
}
function addLocalMeshTile() {
  removeTile('local');
  const tile = document.createElement('div');
  tile.className = 'tile'; tile.id = 'tile-local';
  const video = document.createElement('video');
  video.autoplay = true; video.playsInline = true; video.muted = true;
  video.srcObject = localStream;
  const label = document.createElement('span');
  label.className = 'tile-name';
  label.textContent = `${self ? self.username : ''} (أنت)`;
  tile.append(video, label); decorateLocalTile(tile);
  els.videoGrid.appendChild(tile);
}

function attachRemoteTrack(track, participant) {
  const LK = window.LivekitClient;
  if (track.kind === LK.Track.Kind.Audio) {
    const el = track.attach();
    el.autoplay = true;
    el.dataset.lkAudio = participant.identity;
    document.body.appendChild(el);
    return;
  }
  removeTile(participant.identity);
  const tile = document.createElement('div');
  tile.className = 'tile'; tile.id = `tile-${CSS.escape(participant.identity)}`;
  tile.dataset.identity = participant.identity;
  const video = track.attach();
  video.autoplay = true; video.playsInline = true;
  const label = document.createElement('span');
  label.className = 'tile-name';
  label.textContent = participant.name || participant.identity;
  tile.append(video, label);
  els.videoGrid.appendChild(tile);
}
function addLocalTile(track) {
  removeTile('local');
  const tile = document.createElement('div');
  tile.className = 'tile'; tile.id = 'tile-local';
  const video = track.attach();
  video.autoplay = true; video.playsInline = true; video.muted = true;
  const label = document.createElement('span');
  label.className = 'tile-name';
  label.textContent = `${self ? self.username : ''} (أنت)`;
  tile.append(video, label); decorateLocalTile(tile);
  els.videoGrid.appendChild(tile);
}
function removeTile(identity) {
  document.querySelectorAll(`[data-lk-audio="${CSS.escape(String(identity))}"]`)
    .forEach((el) => el.remove());
  const tile = identity === 'local'
    ? document.getElementById('tile-local')
    : document.querySelector(`.tile[data-identity="${CSS.escape(String(identity))}"]`);
  if (tile) tile.remove();
}
function leaveVoice(notifyServer = true) {
  if (lkRoom) {
    const roomToClose = lkRoom;
    lkRoom = null;
    roomToClose.disconnect().catch(() => { /* ignore */ });
  }
  for (const [peerId, peer] of [...meshPeers]) closeMeshPeer(peerId, peer);
  if (localStream) for (const track of localStream.getTracks()) track.stop();
  localStream = emptyMediaStream();
  meshJoinedAck = false;
  document.querySelectorAll('[data-lk-audio]').forEach((el) => el.remove());
  els.videoGrid.innerHTML = '';
  activeVoiceId = null;
  micOn = false; camOn = false;
  updateMediaButtons();
  els.videoSection.hidden = true;
  if (notifyServer) send({ type: 'joinVoice', voiceRoomId: null });
  if (room) renderRoom();
}
els.leaveVoice.addEventListener('click', () => leaveVoice(true));

async function ensureVoiceJoined() {
  if (activeVoiceId) return true;
  if (!room || !room.voiceRooms || !room.voiceRooms[0]) {
    showError(els.mediaError, 'ادخل غرفة أولًا.');
    alert('ادخل غرفة أولًا.');
    return false;
  }
  await joinVoice(room.voiceRooms[0].id, room.voiceRooms[0].name);
  return Boolean(activeVoiceId);
}
function setMic(on) {
  if (micTogglePromise) return micTogglePromise;
  micTogglePromise = setMicInner(on).finally(() => {
    micTogglePromise = null;
    updateMediaButtons();
  });
  updateMediaButtons();
  return micTogglePromise;
}
async function setMicInner(on) {
  if (!activeVoiceId) {
    if (!on) { micOn = false; updateMediaButtons(); return; }
    if (!(await ensureVoiceJoined())) return;
  }
  const me = selfMember();
  if (on && me && !me.micGranted) {
    showError(els.mediaError, 'أنت مستمع. اضغط «طلب المايك» وانتظر منح المشرف.');
    return;
  }
  if (mediaMode === 'mesh') {
    try {
      if (on) {
        const me = room && room.users.find((u) => self && u.id === self.id);
        if (me && me.mutedByAdmin) throw new Error('المشرف كاتم مايكك في هذه الغرفة.');
        if (!localStream || !localStream.getAudioTracks().length) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
          if (!localStream) localStream = stream; else localStream.addTrack(stream.getAudioTracks()[0]);
        }
      } else {
        if (localStream) for (const track of localStream.getAudioTracks()) { track.stop(); localStream.removeTrack(track); }
      }
      micOn = on;
      for (const peer of meshPeers.values()) applyLocalTracks(peer);
    } catch (err) {
      micOn = false;
      showError(els.mediaError, on ? `تعذّر تشغيل المايك: ${err.message}` : '');
    }
  } else {
    if (!lkRoom) { showError(els.mediaError, 'ادخل غرفة صوتية أولًا.'); return; }
    try {
      await lkRoom.localParticipant.setMicrophoneEnabled(on);
      micOn = on;
    } catch (err) {
      micOn = false;
      showError(els.mediaError, on ? `تعذّر تشغيل المايك: ${err.message}` : '');
    }
  }
  updateMediaButtons();
  send({ type: 'mediaState', mic: micOn, cam: camOn });
}
function setCam(on) {
  if (camTogglePromise) return camTogglePromise;
  camTogglePromise = setCamInner(on).finally(() => {
    camTogglePromise = null;
    updateMediaButtons();
  });
  updateMediaButtons();
  return camTogglePromise;
}
async function setCamInner(on) {
  if (!activeVoiceId) {
    if (!on) { camOn = false; updateMediaButtons(); return; }
    if (!(await ensureVoiceJoined())) return;
  }
  if (mediaMode === 'mesh') {
    try {
      if (on) {
        if (!localStream || !localStream.getVideoTracks().length) {
          let stream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'user', width: { ideal: lowData ? 320 : 640 }, height: { ideal: lowData ? 180 : 360 } },
            });
          } catch { stream = await navigator.mediaDevices.getUserMedia({ video: true }); }
          if (!localStream) localStream = stream; else localStream.addTrack(stream.getVideoTracks()[0]);
        }
        els.videoSection.hidden = false; addLocalMeshTile();
      } else {
        if (localStream) for (const track of localStream.getVideoTracks()) { track.stop(); localStream.removeTrack(track); }
        removeTile('local');
      }
      camOn = on;
      for (const peer of meshPeers.values()) applyLocalTracks(peer);
    } catch (err) {
      camOn = false;
      showError(els.mediaError, on ? `تعذّر تشغيل الكاميرا: ${err.message}` : ''); if (on) alert('تعذّر تشغيل الكاميرا. اسمح للكاميرا من إعدادات المتصفح ثم جرّب مجددًا.');
    }
  } else {
    if (!lkRoom) { showError(els.mediaError, 'ادخل غرفة صوتية أولًا.'); return; }
    try {
      await lkRoom.localParticipant.setCameraEnabled(on);
      camOn = on;
      if (!on) removeTile('local');
    } catch (err) {
      camOn = false;
      showError(els.mediaError, on ? `تعذّر تشغيل الكاميرا: ${err.message}` : ''); if (on) alert('تعذّر تشغيل الكاميرا. اسمح للكاميرا من إعدادات المتصفح ثم جرّب مجددًا.');
    }
  }
  updateMediaButtons();
  send({ type: 'mediaState', mic: micOn, cam: camOn });
}
function updateMediaButtons() {
  const me = selfMember();
  const granted = !activeVoiceId || !me || me.micGranted;
  els.micBtn.textContent = micOn ? '🎙️ المايك يعمل' : granted ? '🔇 المايك صامت' : '🔇 بلا مايك';
  els.camBtn.textContent = camOn ? '📷 الكاميرا تعمل' : '📷 الكاميرا مطفأة';
  els.micBtn.disabled = Boolean(micTogglePromise) || Boolean(activeVoiceId && me && !me.micGranted && !micOn);
  els.camBtn.disabled = Boolean(camTogglePromise);
  els.micBtn2.textContent = els.micBtn.textContent;
  els.camBtn2.textContent = els.camBtn.textContent;
  els.micBtn2.disabled = els.micBtn.disabled;
  els.camBtn2.disabled = els.camBtn.disabled;
  els.micBtn3.textContent = els.micBtn.textContent;
  els.camBtn3.textContent = els.camBtn.textContent;
  els.micBtn3.disabled = els.micBtn.disabled;
  els.camBtn3.disabled = els.camBtn.disabled;
}
els.micBtn.addEventListener('click', () => setMic(!micOn));
els.camBtn.addEventListener('click', () => setCam(!camOn));
els.micBtn2.addEventListener('click', () => setMic(!micOn));
els.camBtn2.addEventListener('click', () => setCam(!camOn));
els.requestMic2.addEventListener('click', () => els.requestMic.click());
els.micBtn3.addEventListener('click', () => setMic(!micOn));
els.camBtn3.addEventListener('click', () => setCam(!camOn));
els.requestMic3.addEventListener('click', () => els.requestMic.click());
updateMediaButtons();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js?v=40').catch(() => { /* اختياري */ });
}
boot();

document.querySelectorAll('#tabBar [data-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#tabBar [data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('[data-tab-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.tabPanel !== btn.dataset.tab;
    });
    els.sidebar.scrollTop = 0;
  });
});

document.getElementById('randomRoomBtn').addEventListener('click', () => {
  const open = rooms.filter((r) => !r.locked && !r.hasPassword && !r.vipOnly);
  if (!open.length) return alert('لا غرف مفتوحة هسه.');
  const pick = open[Math.floor(Math.random() * open.length)];
  send({ type: 'joinRoom', roomId: pick.id });
});
document.getElementById('randomCallBtn').addEventListener('click', (e) => { e.currentTarget.textContent = '⏳ جارٍ البحث عن شخص… اضغط للإلغاء'; send({ type: 'randomCall', mode: 'video' }); });
document.getElementById('randomVoiceBtn').addEventListener('click', (e) => { e.currentTarget.textContent = '⏳ جارٍ البحث عن شخص… اضغط للإلغاء'; send({ type: 'randomCall', mode: 'voice' }); });
document.getElementById('dailyRewardBtn').addEventListener('click', () => send({ type: 'dailyReward' }));
document.getElementById('roomBoostBtn').addEventListener('click', () => {
  if (confirm('رفع غرفتك لأعلى القائمة ساعة مجانًا؟')) send({ type: 'roomBoost' });
});
document.getElementById('buyFrameBtn').addEventListener('click', () => {
  const frames = (commerce && commerce.frames) || [
    { id: 'pink', name: 'وردي', icon: '🌸', cost: 50 }, { id: 'blue', name: 'أزرق', icon: '💙', cost: 50 },
    { id: 'neon', name: 'نيون', icon: '⚡', cost: 100 }, { id: 'gold', name: 'ذهبي', icon: '👑', cost: 200 },
    { id: 'royal', name: 'ملكي', icon: '💜', cost: 300 }, { id: 'diamond', name: 'ماسي', icon: '💎', cost: 500 }];
  const owned = (commerce && commerce.myFrames) || [];
  const choice = prompt('🖼️ إطارات البروفايل بالعملات، اختر برقمه:\n' +
    frames.map((f, i) => `${i + 1}. ${f.icon} ${f.name} — ${owned.includes(f.id) ? 'عندك ✅' : f.cost + ' عملة'}`).join('\n') +
    `\nرصيدك ${commerce ? commerce.balance || 0 : 0} عملة`);
  const fr = frames[Number(choice) - 1];
  if (!fr) return;
  if (owned.includes(fr.id)) { send({ type: 'equipFrame', frame: fr.id }); return; }
  if (confirm(`تشتري إطار ${fr.icon} ${fr.name} بـ${fr.cost} عملة؟`)) send({ type: 'buyFrame', frame: fr.id });
});
const paidBtn = document.createElement('button');
paidBtn.textContent = '🌟';
paidBtn.title = 'رسالة مميزة مجانية';
paidBtn.addEventListener('click', () => {
  const text = prompt('رسالتك المميزة الملونة (مجانية):');
  if (text && text.trim()) send({ type: 'paidMessage', text: text.trim() });
});
document.getElementById('emojiBar').appendChild(paidBtn);
document.querySelectorAll('#emojiBar button').forEach((btn) => {
  if (btn === paidBtn) return;
  btn.addEventListener('click', () => {
    if (!room || !activeChannelId) return alert('ادخل غرفة أولًا.');
    send({ type: 'chat', channelId: activeChannelId, text: btn.textContent });
  });
});

document.getElementById('liveBtn').addEventListener('click', async () => {
  if (liveBusy) return;
  liveBusy = true;
  try {
    const btn = document.getElementById('liveBtn');
    const live = room && room.live;
    const mine = live && self && ((live.hostUsername && self.username &&
      live.hostUsername.toLowerCase() === self.username.toLowerCase()) ||
      (live.hostId && (live.hostId === self.connId || live.hostId === self.id)));
    if (live && !mine) { send({ type: 'liveHeart' }); return; }
    if (live && mine) {
      send({ type: 'liveStop' });
      await setMic(false);
      await setCam(false);
      btn.textContent = 'لايف';
      return;
    }
    if (!room) return alert('ادخل غرفة أولًا.');
    if (!activeVoiceId && room.voiceRooms && room.voiceRooms[0]) await joinVoice(room.voiceRooms[0].id, room.voiceRooms[0].name);
    await setMic(true);
    await setCam(true);
    if (!camOn || !micOn) {
      showError(els.mediaError, 'ما بدأ اللايف لأن المايك أو الكاميرا ما اشتغلوا. اسمح لهما وجرّب مجددًا.');
      await setMic(false); await setCam(false);
      btn.textContent = 'لايف';
      return;
    }
    if (!send({ type: 'liveStart' })) {
      await setMic(false);
      await setCam(false);
      alert(offlineMsg);
      return;
    }
    send({ type: 'chat', channelId: activeChannelId, text: 'بدأت بثًا مباشرًا! ادخلوا الغرفة الصوتية للمشاهدة وابعثوا ❤️' });
    btn.textContent = '⏹️ إنهاء اللايف';
  } finally {
    liveBusy = false;
  }
});
setInterval(() => {
  const btn = document.getElementById('liveBtn');
  if (!btn) return;
  btn.onclick = null;
  if (!room || !room.live) { if (btn.textContent !== 'لايف') btn.textContent = 'لايف'; return; }
  const mine = self && ((room.live.hostUsername && self.username &&
    room.live.hostUsername.toLowerCase() === self.username.toLowerCase()) ||
    (room.live.hostId && (room.live.hostId === self.connId || room.live.hostId === self.id)));
  btn.textContent = mine ? `⏹️ إنهاء اللايف ❤️${room.live.hearts || 0}` : `لايف: ${room.live.hostName} ❤️${room.live.hearts || 0}`;
}, 1500);

setAuthMode('guest');
try { const savedName = localStorage.getItem('shatiName'); if (savedName) els.username.value = savedName; } catch {}
els.username.addEventListener('change', () => { try { localStorage.setItem('shatiName', els.username.value.trim()); } catch {} });
document.getElementById('quickGuestBtn').addEventListener('click', async () => {
  setAuthMode('guest');
  if (!els.username.value.trim()) els.username.value = 'زائر' + Math.floor(1000 + Math.random() * 9000);
  els.authForm.requestSubmit();
});

function renderLivePanel() {
  const panel = document.getElementById('livePanel');
  if (!panel) return;
  if (!room || !room.live) { panel.hidden = true; panel.innerHTML = ''; return; }
  panel.hidden = false;
  const viewers = room.users.filter((u) => u.voiceRoomId);
  const channel = room.channels.find((c) => c.id === activeChannelId) || room.channels[0];
  const comments = channel ? channel.messages.slice(-6) : [];
  const isHost = self && room.live.hostUsername && self.username && room.live.hostUsername.toLowerCase() === self.username.toLowerCase();
  const guests = (room.live.guests || []).map((g) => g.name).join('، ');
  const battle = room.live.battle;
  const remain = battle ? Math.max(0, Math.round((battle.endsAt - Date.now()) / 1000)) : 0;
  panel.innerHTML = '';
  const head = document.createElement('div');
  head.textContent = `لايف ${room.live.hostName} · 👁️ ${viewers.length} مشاهد · ❤️ ${room.live.hearts || 0}` + (guests ? ` · 🎙️ ضيوف: ${guests}` : '');
  panel.appendChild(head);
  const eye = document.createElement('button');
  eye.type = 'button'; eye.textContent = '👁️'; eye.title = 'المشاهدون';
  eye.addEventListener('click', () => alert('المشاهدون: ' + (viewers.map((u) => u.displayName || u.username).join('، ') || 'لا أحد بعد')));
  panel.appendChild(eye);
  if (battle) {
    const b = document.createElement('div');
    b.textContent = `⚔️ تحدي ضد ${battle.opponentName} (${battle.opponentRoom}) — أنت ${battle.myHearts || 0} ❤️ × ${battle.theirHearts || 0} ❤️ — باقي ${Math.floor(remain/60)}:${String(remain%60).padStart(2,'0')}`;
    panel.appendChild(b);
  }
  if (isHost) {
    for (const u of viewers) {
      if (u.username && self.username && u.username.toLowerCase() === self.username.toLowerCase()) continue;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.textContent = `➕ ادعُ ${u.displayName || u.username} كيست`;
      btn.addEventListener('click', () => send({ type: 'liveInviteGuest', targetId: u.id }));
      panel.appendChild(btn);
    }
    const bb = document.createElement('button');
    bb.type = 'button'; bb.textContent = '⚔️ تحدي لايف ثاني';
    bb.addEventListener('click', () => send({ type: 'liveBattle' }));
    panel.appendChild(bb);
  } else {
    const hb = document.createElement('button');
    hb.type = 'button'; hb.textContent = '❤️ ابعث قلب';
    hb.addEventListener('click', () => send({ type: 'liveHeart' }));
    panel.appendChild(hb);
  }
}
setInterval(renderLivePanel, 2000);

setInterval(() => {
  const has = Boolean(room);
  for (const id of ['voiceBar','sendForm']) { const el=document.getElementById(id); if (el) el.style.display = has ? '' : 'none'; }
}, 800);

function renderHomeMenu() {
  const box = document.getElementById('homeMenu');
  if (!box) return;
  box.innerHTML = '';
  const liveRooms = rooms.filter((r) => r.live);
  const title = document.createElement('h3');
  title.textContent = liveRooms.length ? 'لايف الآن' : '⭐ الغرف';
  box.appendChild(title);
  const list = liveRooms.length ? liveRooms : rooms.slice(0, 9);
  for (const r of list) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'primary';
    btn.style.cssText = 'width:100%;min-height:56px;margin:6px 0;font-size:18px';
    btn.textContent = `${r.live ? '📺' : '🎙️'} ${r.name} · 👥 ${r.memberCount || 0}${r.live ? ' · لايف ' + (r.live.hostName || '') + ' ❤️' + (r.live.hearts || 0) : ''}`;
    btn.addEventListener('click', () => joinRoomPrompt(r));
    box.appendChild(btn);
  }
  const actions = [
    ['🎲 غرفة عشوائية', () => document.getElementById('randomRoomBtn').click()],
    ['📹 مكالمة فيديو عشوائية', (b) => { window.__randomSearching = window.__randomSearching === 'video' ? null : 'video'; b.textContent = window.__randomSearching ? '⏳ جارٍ البحث عن شخص… اضغط للإلغاء' : '📹 مكالمة فيديو عشوائية'; send({ type: 'randomCall', mode: 'video' }); }],
    ['🎙️ مكالمة صوت عشوائية', (b) => { window.__randomSearching = window.__randomSearching === 'voice' ? null : 'voice'; b.textContent = window.__randomSearching ? '⏳ جارٍ البحث عن شخص… اضغط للإلغاء' : '🎙️ مكالمة صوت عشوائية'; send({ type: 'randomCall', mode: 'voice' }); }],
    ['📰 المنشورات والقصص', () => document.querySelector('[data-tab="posts"]').click()],
    ['👤 ملفي والعملات', () => document.querySelector('[data-tab="me"]').click()],
  ];
  const top = window.__topUsers || [];
  if (top.length) {
    const th = document.createElement('h3'); th.textContent = '🏆 الأكثر نشاطًا'; box.appendChild(th);
    top.forEach((u, i) => { const d = document.createElement('div'); d.className = 'room-sub'; d.style.fontSize = '17px'; d.innerHTML = `${i + 1}. ${avatarImg(u.avatar, 'avatar-img avatar-tiny', u.frame)}${esc(u.name)} · لفل ${u.level} · ${u.points} نقطة`; box.appendChild(d); });
  }
  const t2 = document.createElement('h3'); t2.textContent = '⚡ دخول سريع'; box.appendChild(t2);
  for (const [label, fn] of actions) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.style.cssText = 'width:100%;min-height:52px;margin:6px 0;font-size:17px';
    btn.textContent = (label.includes('فيديو عشوائية') && window.__randomSearching === 'video') || (label.includes('صوت عشوائية') && window.__randomSearching === 'voice') ? '⏳ جارٍ البحث عن شخص… اضغط للإلغاء' : label; btn.addEventListener('click', () => fn(btn)); box.appendChild(btn);
  }
}
setInterval(renderHomeMenu, 3000);

document.getElementById('emojiToggleBtn').addEventListener('click', () => {
  const bar = document.getElementById('emojiBar'); bar.hidden = !bar.hidden;
});
let recorder = null; let recChunks = [];
document.getElementById('recordBtn').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
  try {
    if (!window.MediaRecorder) { alert('التسجيل ما يشتغل بهالمتصفح. افتح الشات من سفاري مباشرة.'); return; }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/mp4','audio/aac','audio/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    recorder = new MediaRecorder(stream, { audioBitsPerSecond: 24000, ...(mime ? { mimeType: mime } : {}) }); recChunks = [];
    recorder.ondataavailable = (ev) => { if (ev.data.size) recChunks.push(ev.data); };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop()); btn.textContent = '🎤'; btn.style.background = '';
      const blob = new Blob(recChunks, { type: (recorder.mimeType || 'audio/mp4').split(';')[0] });
      (async () => {
        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
          const rate = 16000, len = Math.floor(buf.duration * rate);
          const data = buf.getChannelData(0), out = new Int16Array(len);
          for (let i = 0; i < len; i++) { const s = data[Math.floor(i * buf.sampleRate / rate)] || 0; out[i] = Math.max(-32768, Math.min(32767, s * 32767)); }
          const wav = new ArrayBuffer(44 + len * 2), v = new DataView(wav);
          const wstr = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
          wstr(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); wstr(8, 'WAVEfmt '); v.setUint32(16, 16, true);
          v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
          v.setUint16(32, 2, true); v.setUint16(34, 16, true); wstr(36, 'data'); v.setUint32(40, len * 2, true);
          new Int16Array(wav, 44).set(out);
          const reader = new FileReader();
          reader.onload = () => send({ type: 'chat', channelId: activeChannelId, text: '🎤 تسجيل صوتي', audio: reader.result });
          reader.readAsDataURL(new Blob([wav], { type: 'audio/wav' }));
        } catch {
          const reader = new FileReader();
          reader.onload = () => send({ type: 'chat', channelId: activeChannelId, text: '🎤 تسجيل صوتي', audio: reader.result });
          reader.readAsDataURL(blob);
        }
      })();
    };
    recorder.start(); btn.textContent = '⏹️'; btn.style.background = '#dc2626';
    setTimeout(() => { if (recorder && recorder.state === 'recording') recorder.stop(); }, 30000);
  } catch (err) { alert('ما اشتغل التسجيل: اسمح للمايك من إعدادات سفاري، وافتح الشات من سفاري مباشرة مو من داخل تطبيق ثاني.'); }
});

(function stickers() {
  const bar = document.getElementById('emojiBar');
  for (const s of ['🐱','🐶','🦁','🐸','🦄','🤖','👑','💃','🕺','🎸']) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sticker-btn'; b.textContent = s;
    b.addEventListener('click', () => send({ type: 'chat', channelId: activeChannelId || (room && room.channels && room.channels[0] && room.channels[0].id), text: 'STICKER:' + s }));
    bar.appendChild(b);
  }
  const loadStickers = () => {
    try {
      const list = JSON.parse(localStorage.getItem('shatiStickers') || '[]');
      return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
    } catch { return []; }
  };
  const mine = loadStickers();
  for (const src of mine) {
    const b = document.createElement('button'); b.type = 'button';
    const img = document.createElement('img'); img.src = src; img.style.cssText = 'width:36px;height:36px;object-fit:contain'; b.appendChild(img);
    b.addEventListener('click', () => send({ type: 'chat', channelId: activeChannelId, text: '', image: src }));
    bar.appendChild(b);
  }
  const add = document.createElement('button'); add.type = 'button'; add.textContent = '➕ ملصق';
  add.addEventListener('click', () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*,.gif';
    input.onchange = async () => {
      const file = input.files[0]; if (!file) return;
      const data = await compressImage(file).catch(() => null);
      if (!data) return alert('تعذّرت قراءة الملصق.');
      const list = loadStickers();
      list.push(data);
      try { localStorage.setItem('shatiStickers', JSON.stringify(list.slice(-12))); } catch { /* التخزين ممتلئ */ }
      alert(send({ type: 'chat', channelId: activeChannelId, text: '', image: data })
        ? 'انضاف ملصقك وبعثته. تلقاه بصف الإيموجي.' : 'انضاف ملصقك، بس ' + offlineMsg);
    };
    input.click();
  });
  bar.appendChild(add);
})();

(function shareBtn() {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = '📤 مشاركة الشات';
  btn.className = 'floatBtn'; btn.style.cssText = 'position:fixed;left:96px;top:112px;z-index:8;min-height:40px;border-radius:14px;background:#1b2447;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.4)';
  btn.addEventListener('click', async () => {
    const url = location.origin + '/' + (room ? '?room=' + room.id : '');
    const text = 'تعال على شاتي 🎙️ غرف صوتية عربية ولايف: ' + url;
    if (navigator.share) {
      try { await navigator.share({ title: 'شاتي', text, url }); return; }
      catch (err) { if (err && err.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); alert('اننسخ رابط الشات، الصقه وابعثه لأي شخص 📤'); }
    catch { prompt('انسخ رابط الشات:', text); }
  });
  document.body.appendChild(btn);
})();

(function installBtn() {
  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; });
  const btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = '📲 تثبيت التطبيق';
  btn.id = 'installFloatBtn'; btn.className = 'floatBtn'; btn.style.cssText = 'position:fixed;left:96px;top:112px;z-index:8;min-height:40px;border-radius:14px;background:#1b2447;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.4)';
  btn.addEventListener('click', async () => {
    if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; return; }
    const ov=document.createElement('div');ov.style.cssText='position:fixed;inset:0;background:rgba(5,8,20,.96);z-index:99;color:#fff;padding:70px 20px;text-align:center;font-size:1.25rem;line-height:2';
    const ua = navigator.userAgent || '';
    const isIos = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/.test(ua);
    const installed = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    ov.innerHTML = '<h2>📲 تثبيت شاتي</h2>' + (installed
      ? '<p>شاتي مثبّت عندك أصلًا 🎉</p>'
      : isIos
        ? '<p>١- افتح هالرابط بمتصفح سفاري</p><p>٢- اكبس زر المشاركة ⬆️ تحت الشاشة</p><p>٣- اختر «إضافة إلى الشاشة الرئيسية»</p><p>٤- اكبس «إضافة»</p><p>وبيصير شاتي مع تطبيقاتك 🎉</p>'
        : isAndroid
          ? '<p>١- افتح هالرابط بمتصفح كروم</p><p>٢- اكبس قائمة ⋮ فوق الشاشة</p><p>٣- اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»</p><p>وبيصير شاتي مع تطبيقاتك 🎉</p>'
          : '<p>١- افتح هالرابط بمتصفح كروم أو إيدج</p><p>٢- اكبس أيقونة التثبيت بشريط العنوان، أو قائمة المتصفح ⋮</p><p>٣- اختر «تثبيت شاتي»</p><p>وبيصير شاتي مع تطبيقاتك 🎉</p>');
    const c=document.createElement('button');c.textContent='✕ إغلاق';c.addEventListener('click',()=>ov.remove());ov.appendChild(c);document.body.appendChild(ov);
  });
  document.body.appendChild(btn);
})();

(function welcomeMarquee() {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:38px;box-sizing:border-box;line-height:26px;z-index:9;background:linear-gradient(90deg,#7c3aed,#06b6d4);color:#fff;overflow:hidden;white-space:nowrap;padding:6px 0;font-weight:700';
  const inner = document.createElement('span');
  inner.style.cssText = 'display:inline-block;animation:welcomeScroll 18s linear infinite';
  inner.textContent = 'أهلًا وسهلًا بكم في شاتي 🎙️';
  bar.appendChild(inner); document.body.appendChild(bar);
  setInterval(() => {
    const t = window.__welcomeText;
    if (t && inner.textContent !== t) inner.textContent = t;
    if (isOwner() && !document.getElementById('welcomeEditBtn')) {
      const b = document.createElement('button'); b.id = 'welcomeEditBtn'; b.type = 'button';
      b.textContent = '✏️ رسالة الترحيب';
      b.className = 'floatBtn'; b.style.cssText = 'position:fixed;left:96px;top:208px;z-index:8;min-height:40px;border-radius:14px;background:#1b2447;color:#fff';
      b.addEventListener('click', () => { const t2 = prompt('اكتب رسالة الترحيب المتحركة:', inner.textContent); if (t2) send({ type: 'setWelcome', text: t2 }); });
      document.body.appendChild(b);
    }
  }, 2000);
})();

(function shortsFeed() {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = '🎬 فيديوهات قصيرة';
  btn.className = 'floatBtn'; btn.style.cssText = 'position:fixed;left:96px;top:256px;z-index:8;min-height:40px;border-radius:14px;background:#1b2447;color:#fff';
  btn.addEventListener('click', () => {
    const vids = (window.__posts || []).filter((p) => p.videoId);
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:#000;z-index:98;overflow-y:auto;scroll-snap-type:y mandatory';
    const close = document.createElement('button'); close.textContent = '✕ إغلاق';
    close.style.cssText = 'position:fixed;top:44px;left:10px;z-index:99';
    close.addEventListener('click', () => ov.remove()); ov.appendChild(close);
    if (!vids.length) ov.insertAdjacentHTML('beforeend','<p class="overlay-empty-light">لسا ما في فيديوهات قصيرة. انشر أول فيديو من المنشورات 🎬</p>');
    for (const p of vids) {
      const sec = document.createElement('div');
      sec.style.cssText = 'height:100dvh;scroll-snap-align:start;position:relative;display:flex;align-items:center;justify-content:center';
      const v = document.createElement('video');
      v.src = '/api/video/' + encodeURIComponent(p.videoId); v.controls = true; v.loop = true; v.playsInline = true;
      v.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000';
      const cap = document.createElement('div');
      cap.textContent = (p.authorDisplayName || p.authorUsername || p.authorName || '') + ' — ' + (p.text || '');
      cap.style.cssText = 'position:absolute;bottom:70px;right:14px;color:#fff;font-weight:700;text-shadow:0 1px 4px #000';
      sec.append(v, cap); ov.appendChild(sec);
    }
    document.body.appendChild(ov);
    const first = ov.querySelector('video'); if (first) first.play().catch(() => {});
  });
  document.body.appendChild(btn);
})();

(function market() {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = '🛍️ السوق';
  btn.className = 'floatBtn'; btn.style.cssText = 'position:fixed;left:96px;top:304px;z-index:8;min-height:40px;border-radius:14px;background:#1b2447;color:#fff';
  btn.addEventListener('click', () => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:#0b1226;z-index:98;overflow-y:auto;padding:60px 14px 20px;color:#fff';
    const close = document.createElement('button'); close.textContent = '✕ إغلاق';
    close.textContent='⬅️ رجوع'; close.style.cssText='position:fixed;bottom:20px;left:14px;right:14px;z-index:99;min-height:56px;font-size:1.2rem;background:#7c3aed;color:#fff;border-radius:16px';
    close.addEventListener('click', () => ov.remove()); ov.appendChild(close);
    const form=document.createElement('div');form.style.cssText='display:flex;flex-direction:column;gap:8px;margin-bottom:14px';
    form.innerHTML='<h2>🛍️ السوق — بيع واشتري</h2><input id="mkTitle" placeholder="شو عندك للبيع؟ مثال: آيفون 12"><input id="mkPrice" placeholder="السعر مثال: 200 يورو"><input id="mkDesc" placeholder="وصف وطريقة التواصل">';
    ov.appendChild(form);
    const add = document.createElement('button'); add.textContent = '➕ اعرض منتج للبيع';
    add.textContent='➕ انشر بالسوق'; add.style.cssText='min-height:52px;font-size:1.1rem;background:#06b6d4;color:#fff;border-radius:14px';
    add.addEventListener('click', () => {
      const title = ov.querySelector('#mkTitle').value.trim(); if (!title) return alert('اكتب شو بدك تبيع أولًا');
      if (!send({ type: 'marketCreate', title, price: ov.querySelector('#mkPrice').value.trim(), desc: ov.querySelector('#mkDesc').value.trim() })) return alert(offlineMsg);
      alert('اننشر منتجك بالسوق 🛍️'); ov.remove();
    });
    ov.appendChild(add);
    const items = window.__market || [];
    if (!items.length) ov.insertAdjacentHTML('beforeend','<p class="overlay-empty">السوق فاضي لسا، اعرض أول منتج 🛍️</p>');
    for (const it of items) {
      const card = document.createElement('div');
      card.style.cssText = 'background:#16204a;border-radius:16px;padding:14px;margin-top:12px';
      card.innerHTML = '<strong></strong><div></div><small></small>';
      card.querySelector('strong').textContent = it.title + (it.price ? ' — ' + it.price : '');
      card.querySelector('div').textContent = it.desc || '';
      card.querySelector('small').textContent = 'البائع: ' + it.seller;
      ov.appendChild(card);
    }
    document.body.appendChild(ov);
  });
  document.body.appendChild(btn);
})();

(function aiChat() {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = '🤖 ذكاء اصطناعي';
  btn.className = 'floatBtn'; btn.style.cssText = 'position:fixed;left:96px;top:352px;z-index:8;min-height:40px;border-radius:14px;background:#1b2447;color:#fff';
  btn.addEventListener('click', () => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:#0b1226;z-index:98;display:flex;flex-direction:column;padding:60px 14px 14px;color:#fff';
    const close = document.createElement('button'); close.textContent = '✕ إغلاق';
    close.style.cssText = 'position:fixed;top:44px;left:10px;z-index:99';
    close.addEventListener('click', () => ov.remove()); ov.appendChild(close);
    const log = document.createElement('div');
    log.style.cssText = 'flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:8px';
    const say = (who, text) => { const d = document.createElement('div'); d.textContent = who + ': ' + text; d.style.cssText = 'background:#16204a;border-radius:14px;padding:10px'; log.appendChild(d); log.scrollTop = log.scrollHeight; };
    say('🤖', 'أهلًا! أنا مساعد شاتي الذكي. اسألني عن الغرف، اللايف، السوق، أو اطلب نكتة أو فكرة سهرة 🎙️');
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;margin-top:10px';
    const input = document.createElement('input'); input.placeholder = 'اكتب سؤالك…'; input.style.flex = '1';
    const sendBtn = document.createElement('button'); sendBtn.textContent = 'إرسال';
    const reply = (q) => {
      q = q.toLowerCase();
      if (q.includes('نكت')) return 'ليش الكمبيوتر ما يجوع؟ لأنه عنده بايتات كثيرة 😂';
      if (q.includes('غرف')) return 'افتح 🎙️ الغرف واختر غرفة، أو افتح غرفتك مجانًا من زر إنشاء غرفة.';
      if (q.includes('لايف')) return 'اكبس زر لايف على اليسار، واسمح للكاميرا، وبيبين عندك المشاهدون والقلوب والتحدي.';
      if (q.includes('سوق') || q.includes('تسوق') || q.includes('بيع')) return 'افتح 🛍️ السوق واعرض منتجك بالسعر وطريقة التواصل، مجانًا.';
      if (q.includes('فيديو')) return 'الفيديوهات القصيرة من زر 🎬، وتنشر فيديوك من المنشورات.';
      if (q.includes('سلام') || q.includes('مرحب') || q.includes('هلا')) return 'هلا وغلا 🌹 نورت شاتي!';
      if (q.includes('سهر')) return 'فكرة سهرة: مسابقة أسئلة، كاريوكي، وتحدي لايف مع غرفة ثانية 🔥';
      return 'سؤال حلو! جرّب تسألني عن الغرف أو اللايف أو السوق، أو اطلب نكتة 😊';
    };
    const go = () => { const q = input.value.trim(); if (!q) return; say('أنت', q); input.value = ''; setTimeout(() => say('🤖', reply(q)), 400); };
    sendBtn.addEventListener('click', go);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    row.append(input, sendBtn); ov.append(log, row); document.body.appendChild(ov);
  });
  document.body.appendChild(btn);
})();

(function radioYt() {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = '📻 راديو وأغاني';
  btn.className = 'floatBtn'; btn.style.cssText = 'position:fixed;left:96px;top:400px;z-index:8;min-height:40px;border-radius:14px;background:#1b2447;color:#fff';
  btn.addEventListener('click', () => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:#0b1226;z-index:98;overflow-y:auto;padding:60px 14px 90px;color:#fff';
    const close = document.createElement('button'); close.textContent = '⬅️ رجوع';
    close.style.cssText = 'position:fixed;bottom:20px;left:14px;right:14px;z-index:999;min-height:56px;font-size:1.2rem;background:#7c3aed;color:#fff;border-radius:16px';
    close.addEventListener('click', () => ov.remove()); ov.appendChild(close);
    ov.insertAdjacentHTML('beforeend','<h2>📻 راديو وأغاني يوتيوب</h2>');
    const input = document.createElement('input'); input.placeholder = 'الصق رابط أغنية يوتيوب هنا'; input.style.width = '100%';
    const play = document.createElement('button'); play.textContent = '▶️ شغّل من يوتيوب';
    play.style.cssText = 'min-height:52px;width:100%;margin-top:8px;background:#dc2626;color:#fff;border-radius:14px;font-size:1.1rem';
    const frame = document.createElement('div'); frame.style.marginTop = '14px';
    play.addEventListener('click', () => {
      const m = input.value.match(/(?:v=|youtu\.be\/|shorts\/|live\/|embed\/)([\w-]{6,})/);
      if (!m) return alert('الصق رابط يوتيوب صحيح');
      frame.innerHTML = '<iframe class="yt-frame" width="100%" height="260" referrerpolicy="strict-origin-when-cross-origin" src="https://www.youtube-nocookie.com/embed/' + m[1] + '?playsinline=1&origin=' + encodeURIComponent(location.origin) + '" allow="autoplay; encrypted-media" allowfullscreen></iframe><p><a class="yt-link" href="https://www.youtube.com/watch?v=' + m[1] + '" target="_blank" rel="noopener">إذا ما اشتغل هنا، افتحه بيوتيوب ▶️</a></p>';
    });
    ov.append(input, play, frame);
    const stations = [
      ['🎵 راديو عربي', 'https://stream.zeno.fm/0r0xa792kwzuv'],
      ['🎶 أغاني عربية', 'https://stream.zeno.fm/f3wvbbqmdg8uv'],
    ];
    for (const [name, url] of stations) {
      const b = document.createElement('button'); b.textContent = name;
      b.style.cssText = 'display:block;width:100%;min-height:52px;margin-top:10px;border-radius:14px;background:#16204a;color:#fff';
      b.addEventListener('click', () => { frame.innerHTML = '<audio class="full-audio" controls src="' + url + '"></audio><p>اكبس ▶️ للتشغيل</p>'; const au = frame.querySelector('audio'); au.play().catch(() => {}); });
      ov.appendChild(b);
    }
    document.body.appendChild(ov);
  });
  document.body.appendChild(btn);
})();

(function games() {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = '🎮 ألعاب';
  btn.className = 'floatBtn'; btn.style.cssText = 'position:fixed;left:96px;top:448px;z-index:8;min-height:40px;border-radius:14px;background:#1b2447;color:#fff';
  btn.addEventListener('click', () => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:#0b1226;z-index:98;overflow-y:auto;padding:60px 14px 90px;color:#fff;text-align:center';
    const close = document.createElement('button'); close.textContent = '⬅️ رجوع';
    close.style.cssText = 'position:fixed;top:44px;left:14px;right:14px;z-index:999;min-height:56px;font-size:1.2rem;background:#7c3aed;color:#fff;border-radius:16px';
    close.addEventListener('click', () => ov.remove()); ov.appendChild(close);
    ov.insertAdjacentHTML('beforeend','<h2>🎮 ألعاب شاتي</h2>');
    const out = document.createElement('div'); out.style.cssText = 'font-size:1.3rem;margin:16px 0;min-height:40px';
    const mk = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.style.cssText = 'display:block;width:100%;min-height:56px;margin-top:10px;border-radius:14px;background:#16204a;color:#fff;font-size:1.1rem'; b.addEventListener('click', fn); ov.appendChild(b); };
    mk('🎲 ارمي النرد', () => { out.textContent = 'طلعلك: ' + (1 + Math.floor(Math.random() * 6)) + ' 🎲'; });
    mk('🪙 وجه ولا كتابة', () => { out.textContent = Math.random() < 0.5 ? 'وجه 👑' : 'كتابة ✍️'; });
    let secret = 1 + Math.floor(Math.random() * 100);
    mk('🔢 خمّن الرقم ١-١٠٠', () => { const g = Number(prompt('خمّن رقم من ١ إلى ١٠٠')); if (!g) return; out.textContent = g === secret ? '🎉 صح! الرقم ' + secret : (g < secret ? 'أعلى ⬆️' : 'أقل ⬇️'); if (g === secret) secret = 1 + Math.floor(Math.random() * 100); });
    mk('✊✋✌️ حجرة ورقة مقص', () => { const opts = ['حجرة ✊', 'ورقة ✋', 'مقص ✌️']; out.textContent = 'أنا اخترت: ' + opts[Math.floor(Math.random() * 3)]; });
    ov.appendChild(out);
    document.body.appendChild(ov);
  });
  document.body.appendChild(btn);
})();

(function hideFloatButtons() {
  const style = document.createElement('style');
  style.textContent = '.floatBtn{display:none!important}#installFloatBtn{display:block!important}';
  document.head.appendChild(style);
})();

(function homeOptions() {
  const box = document.getElementById('homeOptions');
  if (!box) return;
  const fill = () => {
    const items = [...document.querySelectorAll('.floatBtn')].filter((b) => b.id !== 'installFloatBtn');
    if (!items.length || box.childElementCount === items.length) return;
    box.innerHTML = '';
    for (const b of items) {
      const item = document.createElement('button');
      item.type = 'button'; item.textContent = b.textContent;
      item.addEventListener('click', () => b.click());
      box.appendChild(item);
    }
  };
  fill(); setInterval(fill, 2000);
})();

(function panelSwipe() {
  const sb = document.getElementById('sidebar');
  if (!sb) return;
  let startX = null, startY = null;
  sb.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; startX = t.clientX; startY = t.clientY; }, { passive: true });
  sb.addEventListener('touchend', (e) => {
    if (startX === null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - startX, dy = t.clientY - startY;
    startX = null;
    if (Math.abs(dx) < 70 || Math.abs(dy) > 60) return;
    if (dx > 0) { sb.classList.remove('open','full'); sb.style.display = 'none'; document.body.classList.add('panel-hidden'); }
    else { sb.classList.add('full'); }
  }, { passive: true });
})();

(function serverFailover() {
  if (location.hostname !== 'own-chat-server.onrender.com') return;
  let fails = 0;
  setInterval(async () => {
    try {
      const res = await fetch('/healthz', { cache: 'no-store' });
      if (!res.ok) throw new Error('down');
      fails = 0;
    } catch {
      fails += 1;
      if (fails >= 3) location.href = 'https://yons-chat-server.onrender.com' + location.pathname + location.search;
    }
  }, 20000);
})();
