'use strict';
const app = document.getElementById('app');
const authBar = document.getElementById('authBar');
let data = { me: null, owner: 'Yons', communities: [], posts: [], polls: [] };
let view = 'discover';
let currentComm = null;
let commTab = 'posts';
let openComments = {};
let chatTimer = null;
let pendingImage = '';

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const commById = (id) => data.communities.find((c) => c.id === id);
const PALETTE = ['#7c3aed', '#db2777', '#0891b2', '#16a34a', '#d97706', '#2563eb'];
function colorClass(c) {
  const i = PALETTE.indexOf(String(c.color || '').toLowerCase());
  if (i >= 0) return 'c' + i;
  let h = 0; const str = String(c.id || c.name || '');
  for (let k = 0; k < str.length; k++) h = (h * 31 + str.charCodeAt(k)) % 6;
  return 'c' + h;
}
const timeAgo = (at) => {
  const m = Math.floor((Date.now() - at) / 60000);
  if (m < 1) return 'هسه';
  if (m < 60) return 'قبل ' + m + ' دقيقة';
  const h = Math.floor(m / 60);
  if (h < 24) return 'قبل ' + h + ' ساعة';
  return 'قبل ' + Math.floor(h / 24) + ' يوم';
};
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  setTimeout(() => { t.hidden = true; }, 3200);
}
function guestIdentity() {
  try { return JSON.parse(localStorage.getItem('majtamaiGuest') || 'null'); }
  catch (e) { return null; }
}
function ensureGuest(name) {
  let g = guestIdentity();
  if (!g || !g.id) {
    const rand = (window.crypto && crypto.randomUUID)
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
    g = { id: rand.slice(0, 32), name: '' };
  }
  const clean = String(name || '').trim().slice(0, 24);
  if (clean) g.name = clean;
  if (!g.name) g.name = 'زائر ' + g.id.slice(0, 4).toUpperCase();
  try { localStorage.setItem('majtamaiGuest', JSON.stringify(g)); } catch (e) {}
  return g;
}
async function api(path, body) {
  const g = guestIdentity();
  const guestHeaders = g && g.id
    ? { 'X-Guest-Id': g.id, 'X-Guest-Name': encodeURIComponent(g.name || '') } : {};
  const res = await fetch(path, body === undefined
    ? { credentials: 'same-origin', headers: guestHeaders }
    : {
      method: 'POST', credentials: 'same-origin',
      headers: Object.assign({ 'Content-Type': 'application/json' }, guestHeaders),
      body: JSON.stringify(body),
    });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'صار خطأ، جرّب مرة ثانية.');
  return json;
}
async function load(commId) {
  data = await api('/api/community' + (commId ? '?comm=' + encodeURIComponent(commId) : ''));
  document.getElementById('ownerLine').textContent =
    '👑 المالك: ' + data.owner + ' — كل شي مجاني';
  renderAuth();
}
function renderAuth() {
  if (data.me && !data.me.isGuest) {
    authBar.innerHTML = '<div class="auth"><p>' +
      (data.me.isOwner ? '👑 أهلًا بالمالك ' : '👋 أهلًا ') + '<b>' + esc(data.me.username) + '</b></p>' +
      '<div class="row"><button class="btn ghost small" data-act="logout">تسجيل الخروج</button></div></div>';
  } else if (data.me && data.me.isGuest) {
    authBar.innerHTML = '<div class="auth"><p>🌟 أنت داخل كزائر: <b>' + esc(data.me.username) +
      '</b> — تقدر تفتح مجتمع وتنضم وتنشر مجانًا بلا حساب.</p>' +
      '<input id="authUser" placeholder="اسم المستخدم (اختياري: سوّي حساب)" autocomplete="username">' +
      '<input id="authPass" type="password" placeholder="كلمة السر" autocomplete="current-password">' +
      '<div class="row"><button class="btn" data-act="login">دخول بحسابي</button>' +
      '<button class="btn green" data-act="register">حساب جديد مجانًا</button>' +
      '<button class="btn ghost small" data-act="guestLogout">خروج الزائر</button></div></div>';
  } else {
    authBar.innerHTML = '<div class="auth"><p>🌟 ادخل كزائر وافتح مجتمعك مجانًا بلا حساب، أو سجّل دخولك بنفس اسم وكلمة سر الشات.</p>' +
      '<input id="guestName" placeholder="اسمك كزائر (اختياري)">' +
      '<div class="row"><button class="btn green" data-act="guestEnter">🚪 دخول كزائر مجانًا</button></div>' +
      '<input id="authUser" placeholder="اسم المستخدم" autocomplete="username">' +
      '<input id="authPass" type="password" placeholder="كلمة السر" autocomplete="current-password">' +
      '<div class="row"><button class="btn" data-act="login">دخول</button>' +
      '<button class="btn green" data-act="register">حساب جديد مجانًا</button></div></div>';
  }
}
function setNav() {
  document.querySelectorAll('.bar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.nav === view);
  });
}
function postHtml(p) {
  const c = commById(p.commId);
  const mine = data.me && (data.me.isOwner || data.me.username.toLowerCase() === p.author.toLowerCase());
  const comments = openComments[p.id]
    ? '<div class="comments">' +
      (p.comments.length ? p.comments.map((cm) =>
        '<div class="comment"><b>' + esc(cm.author) + '</b> ' + esc(cm.text) +
        ' <span class="time">' + timeAgo(cm.at) + '</span></div>').join('')
        : '<p>لسا ما في تعليقات، كن أول واحد 💬</p>') +
      (data.me
        ? '<input id="comment-' + p.id + '" placeholder="اكتب تعليقك">' +
          '<button class="btn small" data-act="comment" data-id="' + p.id + '">ابعت التعليق</button>'
        : '<p>سجّل دخولك حتى تعلّق.</p>') +
      '</div>'
    : '';
  return '<article class="post">' +
    '<div class="who"><button data-act="profile" data-user="' + esc(p.author) + '">' +
    (p.author === data.owner ? '👑 ' : '👤 ') + esc(p.author) + '</button> · ' +
    (c ? esc(c.icon) + ' ' + esc(c.name) + ' · ' : '') + timeAgo(p.at) +
    (p.pinned ? ' · 📌 مثبّت' : '') + '</div>' +
    '<h3>' + esc(p.title) + '</h3>' +
    (p.body ? '<p>' + esc(p.body) + '</p>' : '') +
    (p.image ? '<img alt="صورة المنشور" src="' + p.image + '">' : '') +
    '<div class="actions">' +
    '<button class="btn ghost small" data-act="like" data-id="' + p.id + '">' +
    (p.likedByMe ? '❤️' : '🤍') + ' ' + p.likes + '</button>' +
    '<button class="btn ghost small" data-act="toggleComments" data-id="' + p.id + '">💬 ' + p.comments.length + '</button>' +
    (mine ? '<button class="btn red small" data-act="deletePost" data-id="' + p.id + '">🗑️ حذف</button>' : '') +
    (data.me && data.me.isOwner ? '<button class="btn ghost small" data-act="pinPost" data-id="' + p.id + '">📌 تثبيت</button>' : '') +
    '</div>' + comments + '</article>';
}
function commCard(c) {
  return '<button type="button" class="card ' + colorClass(c) + '" data-act="openComm" data-id="' + c.id + '">' +
    '<b>' + esc(c.icon) + ' ' + esc(c.name) + '</b>' +
    '<p>' + esc(c.desc) + '</p>' +
    '<span class="meta">👥 ' + c.memberCount + ' عضو · 📝 ' + c.postsCount + ' منشور' +
    (c.joined ? ' · انضممت ✅' : '') + '</span><br>' +
    '<span class="enter">ادخل المجتمع ⬅️</span></button>';
}
function commRow(c, sub) {
  return '<button type="button" class="mrow" data-act="openComm" data-id="' + c.id + '">' +
    '<span class="ava">' + esc(c.icon) + '</span><span class="grow"><b>' + esc(c.name) + '</b>' +
    '<div class="sub">' + sub + '</div></span><span>⬅️</span></button>';
}
function renderHome() { renderDiscover(); }
function renderMine() {
  view = 'mine'; currentComm = null; setNav();
  const mine = data.communities.filter((c) => c.joined);
  app.innerHTML = '<h2 class="section">🏠 مجتمعاتي</h2>' +
    (data.me
      ? (mine.length
        ? mine.map((c) => commRow(c, '👥 ' + c.memberCount + ' عضو · 📝 ' + c.postsCount +
            ' منشور · 📊 ' + (c.pollsCount || 0) + ' استطلاع')).join('')
        : '<p class="empty">لسا ما انضممت لأي مجتمع. روح اكتشف وانضم 🌟</p>')
      : '<p class="empty">ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف مجتمعاتك.</p>') +
    '<h2 class="section">➕ سوّي مجتمعك مجانًا</h2>' + createCommHtml();
  bindCreateComm();
}
function renderChats() {
  view = 'chats'; currentComm = null; setNav();
  const mine = data.communities.filter((c) => c.joined);
  app.innerHTML = '<h2 class="section">💬 دردشاتي</h2>' +
    (data.me
      ? (mine.length
        ? mine.map((c) => '<button type="button" class="mrow" data-act="openChat" data-id="' + c.id + '">' +
            '<span class="ava">' + esc(c.icon) + '</span><span class="grow"><b>' + esc(c.name) + '</b>' +
            '<div class="sub">' + (c.lastChat
              ? esc(c.lastChat.author) + ': ' + esc(c.lastChat.text) + ' · ' + timeAgo(c.lastChat.at)
              : 'لسا ما في رسائل، ابدأ الدردشة') + '</div></span><span>⬅️</span></button>').join('')
        : '<p class="empty">انضم لمجتمع أولًا حتى تدردش فيه.</p>')
      : '<p class="empty">ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف دردشاتك.</p>');
}
function createCommHtml() {
  return (!data.me
      ? '<label>اسمك كزائر (اختياري)</label><input id="guestName2" placeholder="مثال: أبو فهد">'
      : '') +
    '<label>اسم المجتمع</label><input id="newName" placeholder="مثال: أهل العراق">' +
    '<label>وصف قصير</label><input id="newDesc" placeholder="عن شو هالمجتمع؟">' +
    '<label>أيقونة</label><select id="newIcon">' +
    ['🌟', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗']
      .map((i) => '<option>' + i + '</option>').join('') + '</select>' +
    '<button class="btn marginBtn" data-act="createComm">إنشاء المجتمع</button>';
}
function bindCreateComm() {}
function renderDiscoverHome() {
  view = 'discover'; currentComm = null; setNav();
  const mine = data.communities.filter((c) => c.joined);
  app.innerHTML =
    (mine.length ? '<h2 class="section">🏠 مجتمعاتي</h2><div class="strip">' +
      mine.map((c) => '<button type="button" class="chip ' + colorClass(c) + '" data-act="openComm" data-id="' + c.id +
        '">' + esc(c.icon) + ' ' + esc(c.name) + '</button>').join('') +
      '</div>' : '') +
    '<input class="search" id="search" placeholder="🔍 دوّر على مجتمع">' +
    '<h2 class="section">🧭 اكتشف المجتمعات</h2><div class="grid" id="discGrid">' +
    data.communities.map(commCard).join('') + '</div>' +
    '<h2 class="section">📰 آخر المنشورات</h2>' +
    (data.posts.length ? data.posts.map(postHtml).join('')
      : '<p class="empty">لسا ما في منشورات. انضم لمجتمع وانشر أول منشور 🌟</p>') +
    '<h2 class="section">➕ سوّي مجتمعك مجانًا</h2>' + createCommHtml();
  const search = document.getElementById('search');
  if (search) search.addEventListener('input', () => {
    const q = search.value.trim();
    const list = data.communities.filter((c) => !q || c.name.includes(q) || c.desc.includes(q));
    document.getElementById('discGrid').innerHTML =
      list.length ? list.map(commCard).join('') : '<p class="empty">ما لقينا مجتمع بهالاسم.</p>';
  });
}
function renderDiscover() { renderDiscoverHome(); }
async function renderComm(id, skipLoad) {
  view = 'comm'; currentComm = id; setNav();
  // افتح فورًا من البيانات المحمّلة حتى الكبسة تبين شغالة، بعدين حدّث من السيرفر
  let c = commById(id);
  if (c) paintComm(c);
  window.scrollTo(0, 0);
  if (!skipLoad) {
    try { await load(id); } catch (err) { if (!c) throw err; }
    c = commById(id);
    if (!c) { renderDiscover(); return; }
    if (view === 'comm' && currentComm === id) paintComm(c);
  }
}
function paintComm(c) {
  const id = c.id;
  const canDelete = data.me && (data.me.isOwner ||
    data.me.username.toLowerCase() === c.owner.toLowerCase());
  app.innerHTML =
    '<div class="commHead ' + colorClass(c) + '">' +
    '<h2>' + esc(c.icon) + ' ' + esc(c.name) + '</h2><p>' + esc(c.desc) + '</p>' +
    '<p>👥 ' + c.memberCount + ' عضو · قائد المجتمع: ' +
    (c.owner === data.owner ? '👑 ' : '⭐ ') + esc(c.owner) +
    ((c.mods && c.mods.length) ? ' · 🛡️ المشرفون: ' + c.mods.map(esc).join('، ') : '') + '</p>' +
    '<div class="actions">' +
    (c.joined
      ? '<span class="btn green small">انضممت ✅</span>' +
        (data.me && data.me.username.toLowerCase() !== c.owner.toLowerCase()
          ? '<button class="btn ghost small" data-act="leave" data-id="' + c.id + '">اترك المجتمع</button>' : '')
      : '<button class="btn" data-act="join" data-id="' + c.id + '">انضم مجانًا</button>') +
    (canDelete ? '<button class="btn red small" data-act="deleteComm" data-id="' + c.id + '">🗑️ حذف المجتمع</button>' : '') +
    '</div></div>' +
    '<div class="tabs">' +
    '<button class="btn ' + (commTab === 'posts' ? '' : 'ghost') + '" data-act="tab" data-tab="posts">📰 المنشورات</button>' +
    '<button class="btn ' + (commTab === 'chat' ? '' : 'ghost') + '" data-act="tab" data-tab="chat">💬 الدردشة</button>' +
    '<button class="btn ' + (commTab === 'members' ? '' : 'ghost') + '" data-act="tab" data-tab="members">👥 الأعضاء</button>' +
    '<button class="btn ' + (commTab === 'polls' ? '' : 'ghost') + '" data-act="tab" data-tab="polls">📊 استطلاعات</button>' +
    '<button class="btn ' + (commTab === 'wiki' ? '' : 'ghost') + '" data-act="tab" data-tab="wiki">📚 ويكي</button>' +
    '<button class="btn ghost" data-act="back">⬅️ رجوع</button></div>' +
    '<div id="commBody"></div>';
  if (commTab === 'posts') renderCommPosts(c);
  else if (commTab === 'chat') renderCommChat(c);
  else if (commTab === 'members') renderCommMembers(c);
  else if (commTab === 'polls') renderCommPolls(c);
  else renderCommWiki(c);
}
async function renderCommMembers(c) {
  const body = document.getElementById('commBody');
  body.innerHTML = '<p class="loading">جاري تحميل الأعضاء…</p>';
  try {
    const r = await api('/api/community/members?comm=' + encodeURIComponent(c.id));
    if (view !== 'comm' || currentComm !== c.id) return;
    const canMod = data.me && (data.me.isOwner || c.isLeader);
    body.innerHTML = '<h2 class="section">👥 أعضاء ' + esc(c.name) + '</h2>' +
      r.members.map((m) =>
        '<div class="mrow"><span class="ava">' + (m.isOwner ? '👑' : m.isLeader ? '⭐' : '👤') + '</span>' +
        '<span class="grow"><b>' + esc(m.username) + '</b> ' +
        (m.isOwner ? '<span class="badge">مالك المنصة</span> ' : '') +
        (m.isLeader ? '<span class="badge">قائد المجتمع</span> ' : '') +
        (m.isMod ? '<span class="badge mod">🛡️ مشرف</span> ' : '') +
        '<span class="badge lvl">⭐ مستوى ' + m.level + '</span></span>' +
        '<button class="btn ghost small" data-act="profile" data-user="' + esc(m.username) + '">ملفه</button>' +
        (canMod && !m.isOwner && !m.isLeader
          ? '<button class="btn small" data-act="toggleMod" data-id="' + c.id +
            '" data-user="' + esc(m.username) + '">' + (m.isMod ? 'إزالة إشراف' : 'تعيين مشرف') + '</button>'
          : '') +
        '</div>').join('');
  } catch (err) { body.innerHTML = '<p class="empty">' + esc(err.message) + '</p>'; }
}
function pollHtml(p) {
  return '<div class="poll"><h3>📊 ' + esc(p.question) + '</h3>' +
    '<div class="who">👤 ' + esc(p.author) + ' · ' + timeAgo(p.at) + ' · ' + p.total + ' صوت</div>' +
    p.options.map((o, i) =>
      '<button type="button" class="opt' + (o.votedByMe ? ' mine' : '') +
      '" data-act="pollVote" data-id="' + p.id + '" data-opt="' + i + '">' +
      '<span class="fill" data-pct="' + o.pct + '"></span>' +
      '<span class="lbl"><span>' + (o.votedByMe ? '✅ ' : '') + esc(o.text) + '</span>' +
      '<span>' + o.pct + '% (' + o.votes + ')</span></span></button>').join('') + '</div>';
}
function applyPollBars() {
  document.querySelectorAll('.opt .fill').forEach((el) => {
    el.style.width = (Number(el.dataset.pct) || 0) + '%';
  });
}
function renderCommPolls(c) {
  const body = document.getElementById('commBody');
  const polls = (data.polls || []).filter((p) => p.commId === c.id);
  body.innerHTML =
    (c.joined && data.me
      ? '<h2 class="section">📊 استطلاع جديد</h2>' +
        '<input id="pollQ" placeholder="سؤال الاستطلاع">' +
        '<textarea id="pollOpts" placeholder="كل خيار بسطر"></textarea>' +
        '<button class="btn marginBtn" data-act="createPoll" data-id="' + c.id + '">انشر الاستطلاع</button>'
      : '<p class="empty">' + (data.me ? 'انضم للمجتمع حتى تسوّي استطلاع.' : 'سجّل دخولك وانضم حتى تصوّت وتسوّي استطلاعات.') + '</p>') +
    (polls.length ? polls.map(pollHtml).join('') : '<p class="empty">لسا ما في استطلاعات بهالمجتمع.</p>');
  applyPollBars();
}
function renderCommWiki(c) {
  const body = document.getElementById('commBody');
  const canEdit = data.me && (data.me.isOwner || c.isLeader || c.isMod);
  body.innerHTML = '<h2 class="section">📚 ويكي ' + esc(c.name) + '</h2>' +
    '<div class="wiki">' + (c.wiki ? esc(c.wiki)
      : 'لسا ما في ويكي. القائد والمشرفون يقدرون يكتبون تعريف المجتمع وقوانينه هنا.') + '</div>' +
    (canEdit
      ? '<label>تعديل الويكي</label><textarea id="wikiText" placeholder="اكتب تعريف المجتمع وقوانينه">' +
        esc(c.wiki || '') + '</textarea>' +
        '<button class="btn marginBtn" data-act="saveWiki" data-id="' + c.id + '">حفظ الويكي</button>'
      : '');
}
function renderCommPosts(c) {
  const body = document.getElementById('commBody');
  body.innerHTML =
    (c.joined && data.me
      ? '<h2 class="section">➕ منشور جديد</h2>' +
        '<input id="postTitle" placeholder="عنوان المنشور">' +
        '<textarea id="postBody" placeholder="اكتب منشورك هنا"></textarea>' +
        '<label>📷 صورة (اختياري)</label><input type="file" id="postImage" accept="image/*">' +
        '<button class="btn marginBtn" data-act="publishHere" data-id="' + c.id + '">انشر</button>'
      : '<p class="empty">' + (data.me ? 'انضم للمجتمع حتى تنشر فيه.' : 'سجّل دخولك وانضم حتى تنشر.') + '</p>') +
    (data.posts.length ? data.posts.map(postHtml).join('')
      : '<p class="empty">لسا ما في منشورات بهالمجتمع.</p>');
  const file = document.getElementById('postImage');
  if (file) file.addEventListener('change', () => compressImage(file.files[0]));
}
function compressImage(file) {
  pendingImage = '';
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 900 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    pendingImage = canvas.toDataURL('image/jpeg', 0.72);
    if (pendingImage.length > 480000) pendingImage = canvas.toDataURL('image/jpeg', 0.45);
    toast('📷 الصورة جاهزة مع المنشور');
  };
  img.src = URL.createObjectURL(file);
}
async function renderCommChat(c) {
  const body = document.getElementById('commBody');
  body.innerHTML = '<div class="chatBox" id="chatBox"><p class="loading">جاري تحميل الدردشة…</p></div>' +
    (c.joined && data.me
      ? '<div class="chatSend"><input id="chatText" placeholder="اكتب رسالتك">' +
        '<button class="btn" data-act="sendChat" data-id="' + c.id + '">ابعت</button></div>'
      : '<p class="empty">' + (data.me ? 'انضم للمجتمع حتى تدردش.' : 'سجّل دخولك وانضم حتى تدردش.') + '</p>');
  await refreshChat(c.id);
  clearInterval(chatTimer);
  chatTimer = setInterval(() => {
    if (view === 'comm' && commTab === 'chat' && currentComm === c.id) refreshChat(c.id);
    else clearInterval(chatTimer);
  }, 4000);
  const input = document.getElementById('chatText');
  if (input) input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChat(c.id);
  });
}
async function refreshChat(id) {
  try {
    const r = await api('/api/community/chat?comm=' + encodeURIComponent(id));
    const box = document.getElementById('chatBox');
    if (!box) return;
    box.innerHTML = r.messages.length
      ? r.messages.map((m) => '<div class="msg"><b>' +
        (m.author === data.owner ? '👑 ' : '') + esc(m.author) + ':</b> ' + esc(m.text) +
        ' <span class="time">' + timeAgo(m.at) + '</span></div>').join('')
      : '<p class="empty">لسا ما في رسائل، ابدأ الدردشة 💬</p>';
  } catch (err) { /* تحديث صامت */ }
}
async function sendChat(id) {
  const input = document.getElementById('chatText');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  try {
    await api('/api/community/chat', { commId: id, text });
    await refreshChat(id);
  } catch (err) { toast(err.message); }
}
function renderPublish() {
  view = 'publish'; currentComm = null; setNav();
  if (!data.me) {
    app.innerHTML = '<p class="empty">ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تنشر.</p>';
    return;
  }
  const mine = data.communities.filter((c) => c.joined);
  if (!mine.length) {
    app.innerHTML = '<p class="empty">انضم لمجتمع أولًا من الرئيسية، بعدين انشر فيه 🌟</p>';
    return;
  }
  app.innerHTML = '<h2 class="section">➕ منشور جديد</h2>' +
    '<label>المجتمع</label><select id="pubComm">' +
    mine.map((c) => '<option value="' + c.id + '">' + esc(c.icon) + ' ' + esc(c.name) + '</option>').join('') +
    '</select>' +
    '<label>العنوان</label><input id="postTitle" placeholder="عنوان المنشور">' +
    '<label>النص</label><textarea id="postBody" placeholder="اكتب منشورك هنا"></textarea>' +
    '<label>📷 صورة (اختياري)</label><input type="file" id="postImage" accept="image/*">' +
    '<button class="btn marginBtn" data-act="publishPick">انشر</button>';
  document.getElementById('postImage').addEventListener('change', (e) => compressImage(e.target.files[0]));
}
async function renderProfile(username) {
  view = 'profile'; currentComm = null; setNav();
  if (!username && !data.me) {
    app.innerHTML = '<p class="empty">سجّل دخولك فوق حتى تشوف ملفك.</p>';
    return;
  }
  try {
    const r = await api('/api/community/profile' +
      (username ? '?u=' + encodeURIComponent(username) : ''));
    const p = r.profile;
    const joined = data.communities.filter((c) => p.joined.includes(c.id));
    app.innerHTML =
      '<div class="profileCard"><div class="avatar">' + (p.isOwner ? '👑' : '👤') + '</div>' +
      '<h2>' + esc(p.username) + (p.isOwner ? ' 👑 مالك مجتمعي' : '') + '</h2>' +
      '<p>' + esc(p.bio || '') + '</p><p>⭐ المستوى ' + p.level + '</p>' +
      '<div class="stats"><div><b>' + p.posts.length + '</b>منشور</div>' +
      '<div><b>' + p.followers + '</b>متابِع</div>' +
      '<div><b>' + p.following + '</b>يتابع</div>' +
      '<div><b>' + joined.length + '</b>مجتمع</div></div>' +
      (data.me && data.me.username.toLowerCase() !== p.username.toLowerCase()
        ? '<button class="btn" data-act="follow" data-user="' + esc(p.username) + '">' +
          (p.followedByMe ? 'إلغاء المتابعة' : '➕ متابعة') + '</button>' : '') +
      '</div>' +
      (joined.length ? '<h2 class="section">مجتمعاته</h2><div class="strip">' +
        joined.map((c) => '<button type="button" class="chip ' + colorClass(c) + '" data-act="openComm" data-id="' + c.id +
          '">' + esc(c.icon) + ' ' + esc(c.name) + '</button>').join('') +
        '</div>' : '') +
      '<h2 class="section">منشوراته</h2>' +
      (p.posts.length ? p.posts.map(postHtml).join('') : '<p class="empty">لسا ما نشر شي.</p>');
  } catch (err) {
    app.innerHTML = '<p class="empty">' + esc(err.message) + '</p>';
  }
}
async function refreshAndRender() {
  if (view === 'comm' && currentComm) return renderComm(currentComm);
  await load();
  if (view === 'discover') renderDiscover();
  else if (view === 'mine') renderMine();
  else if (view === 'chats') renderChats();
  else if (view === 'publish') renderPublish();
  else if (view === 'profile') renderProfile();
  else renderDiscover();
}
async function publishPost(commId) {
  const title = document.getElementById('postTitle').value.trim();
  const body = document.getElementById('postBody').value.trim();
  if (!title && !body) { toast('اكتب عنوان أو نص المنشور.'); return; }
  await api('/api/community/post', { commId, title, body, image: pendingImage });
  pendingImage = '';
  toast('✅ اننشر منشورك');
  commTab = 'posts';
  await renderComm(commId);
}
document.addEventListener('click', async (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) {
    clearInterval(chatTimer);
    try {
      await load();
      if (nav.dataset.nav === 'discover') renderDiscover();
      else if (nav.dataset.nav === 'mine') renderMine();
      else if (nav.dataset.nav === 'chats') renderChats();
      else if (nav.dataset.nav === 'publish') renderPublish();
      else renderProfile();
      window.scrollTo(0, 0);
    } catch (err) { toast(err.message); }
    return;
  }
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const act = t.dataset.act;
  try {
    if (act === 'guestEnter') {
      const nameEl = document.getElementById('guestName');
      ensureGuest(nameEl ? nameEl.value : '');
      toast('🌟 أهلًا بيك كزائر، كل شي مجاني');
      await refreshAndRender();
    } else if (act === 'guestLogout') {
      try { localStorage.removeItem('majtamaiGuest'); } catch (e) {}
      await load(); renderDiscover();
    } else if (act === 'login' || act === 'register') {
      const username = document.getElementById('authUser').value.trim();
      const password = document.getElementById('authPass').value;
      if (!username || !password) { toast('اكتب اسم المستخدم وكلمة السر.'); return; }
      await api(act === 'login' ? '/api/login' : '/api/register', { username, password });
      toast(act === 'login' ? '✅ أهلًا بيك' : '✅ صار عندك حساب، أهلًا بيك');
      await refreshAndRender();
    } else if (act === 'logout') {
      await api('/api/logout', {});
      await load(); renderDiscover();
    } else if (act === 'openComm') {
      commTab = 'posts';
      await renderComm(t.dataset.id);
    } else if (act === 'openChat') {
      commTab = 'chat';
      await renderComm(t.dataset.id);
    } else if (act === 'toggleMod') {
      await api('/api/community/mod', { id: t.dataset.id, username: t.dataset.user });
      toast('✅ تحدّثت صلاحيات الإشراف');
      await renderComm(t.dataset.id);
    } else if (act === 'createPoll') {
      const question = document.getElementById('pollQ').value.trim();
      const options = document.getElementById('pollOpts').value
        .split('\n').map((x) => x.trim()).filter(Boolean);
      if (!question || options.length < 2) { toast('اكتب سؤال وخيارين على الأقل، كل خيار بسطر.'); return; }
      await api('/api/community/poll', { commId: t.dataset.id, question, options });
      toast('✅ اننشر الاستطلاع');
      await renderComm(t.dataset.id);
    } else if (act === 'pollVote') {
      if (!data.me) { toast('ادخل كزائر مجانًا حتى تصوّت.'); return; }
      await api('/api/community/poll-vote', { pollId: t.dataset.id, option: Number(t.dataset.opt) });
      await renderComm(currentComm);
    } else if (act === 'saveWiki') {
      await api('/api/community/wiki', {
        id: t.dataset.id, text: document.getElementById('wikiText').value,
      });
      toast('✅ انحفظ الويكي');
      await renderComm(t.dataset.id);
    } else if (act === 'back') {
      clearInterval(chatTimer);
      await load(); renderDiscover();
    } else if (act === 'tab') {
      commTab = t.dataset.tab;
      await renderComm(currentComm);
    } else if (act === 'join') {
      if (!data.me) { toast('ادخل كزائر مجانًا من فوق أولًا.'); window.scrollTo(0, 0); return; }
      await api('/api/community/join', { id: t.dataset.id });
      toast('✅ انضممت للمجتمع');
      await renderComm(t.dataset.id);
    } else if (act === 'leave') {
      await api('/api/community/leave', { id: t.dataset.id });
      toast('تركت المجتمع.');
      await renderComm(t.dataset.id);
    } else if (act === 'createComm') {
      if (!data.me) {
        const gn = document.getElementById('guestName2');
        ensureGuest(gn ? gn.value : '');
      }
      const r = await api('/api/community/create', {
        name: document.getElementById('newName').value.trim(),
        desc: document.getElementById('newDesc').value.trim(),
        icon: document.getElementById('newIcon').value,
      });
      toast('✅ صار مجتمعك جاهز');
      commTab = 'posts';
      await renderComm(r.community.id);
    } else if (act === 'deleteComm') {
      if (!confirm('متأكد تحذف هالمجتمع وكل منشوراته؟')) return;
      await api('/api/community/delete', { id: t.dataset.id });
      toast('انحذف المجتمع.');
      await load(); renderDiscover();
    } else if (act === 'publishHere') {
      await publishPost(t.dataset.id);
    } else if (act === 'publishPick') {
      await publishPost(document.getElementById('pubComm').value);
    } else if (act === 'like') {
      if (!data.me) { toast('ادخل كزائر مجانًا حتى تحط لايك.'); return; }
      await api('/api/community/like', { postId: t.dataset.id });
      await refreshAndRender();
    } else if (act === 'toggleComments') {
      openComments[t.dataset.id] = !openComments[t.dataset.id];
      await refreshAndRender();
    } else if (act === 'comment') {
      const input = document.getElementById('comment-' + t.dataset.id);
      const text = input.value.trim();
      if (!text) { toast('اكتب تعليقك.'); return; }
      await api('/api/community/comment', { postId: t.dataset.id, text });
      openComments[t.dataset.id] = true;
      await refreshAndRender();
    } else if (act === 'deletePost') {
      if (!confirm('متأكد تحذف هالمنشور؟')) return;
      await api('/api/community/delete-post', { postId: t.dataset.id });
      toast('انحذف المنشور.');
      await refreshAndRender();
    } else if (act === 'pinPost') {
      await api('/api/community/pin-post', { postId: t.dataset.id });
      await refreshAndRender();
    } else if (act === 'sendChat') {
      await sendChat(t.dataset.id);
    } else if (act === 'profile') {
      clearInterval(chatTimer);
      await renderProfile(t.dataset.user);
    } else if (act === 'follow') {
      await api('/api/community/follow', { username: t.dataset.user });
      await renderProfile(t.dataset.user);
    }
  } catch (err) { toast(err.message); }
});
(async () => {
  try { await load(); renderDiscover(); }
  catch (err) {
    app.innerHTML = '<p class="empty">ما قدرنا نحمّل مجتمعي. حدّث الصفحة وجرّب مرة ثانية.</p>';
  }
})();
