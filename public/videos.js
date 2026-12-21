'use strict';
const app = document.getElementById('app');
const authBar = document.getElementById('authBar');
let data = { me: null, owner: 'Yons', communities: [], posts: [], polls: [], leaderboard: [], reports: [], stories: [], challenge: null, notifs: [], notifUnread: 0, events: [], weeklyContest: [], newestMembers: [] };
const msgTranslations = {}; // msgId -> نص الترجمة المعروضة (ضغطة أخرى تخفيها)
let view = 'discover';
let currentComm = null;
let commTab = 'room';
let openComments = {};
let chatTimer = null;
let pendingImage = '';
let nearbyState = { enabled: false, people: [], busy: false };
let watchBoxOpen = false;
let giftBoxOpen = false;
let stickerBoxOpen = false;
let dmStickerBoxOpen = false;
let dmGiftBoxOpen = false;
let giftTab = 'gifts'; // 🎁 لوحة واحدة: هدايا/ملصقات/ملصقاتي/عملات
let dmGiftTab = 'gifts';
let dmOtherIsLiyan = false;
let pendingStickerImage = '';
let currentRoom = null;
let currentDm = null;
let currentProfileUser = null;
let dmRenderSeq = 0;
const inFlightActs = new Set();
let dmTimer = null;
let chatHistory = { roomId: null, older: [], hasMore: false, loading: false, oldestId: '' };
let dmHistory = { thread: null, older: [], hasMore: false, loading: false, oldestId: '' };
let storyFormOpen = false;
let storyImage = '';
let notifsOpen = false;
let discPage = 0;
let discTimer = null;
let discPointerDown = false;
let hotPage = 0;
let hotTimer = null;
let hotPointerDown = false;
let pendingCommCover = '';
let pendingGroupCover = ''; // null = الغرفة العامة للمجتمع، أو id مجموعة داخله
/* 🔊 تشغيل بالخلفية وشاشة القفل: حالة واحدة للمايك ومشاهدة يوتيوب.
 * المتصفح هو الذي يقرر بالنهاية، خصوصًا آيفون؛ هنا نستخدم كل الطرق المسموحة:
 * Media Session + Audio Session + Wake Lock + عنصر صوت حي + استئناف عند الرجوع. */
const bgPlayback = {
  keepAlive: null, keepAliveSrc: '', wakeLock: null, wakeLockBusy: false,
  userPaused: false, micWasOpen: false, desiredVoiceId: null,
  desiredCam: false, desiredMuted: false, rejoinBusy: false,
  handlersReady: false, lastMetaKey: '',
};

/* 🌍 لغات الواجهة: عربي/إنجليزي/ألماني/تركي — حتى ينتشر البرنامج لكل مكان ليس فقط عرب.
 * الترجمة لأهم نصوص الواجهة (تنقّل، دخول، اكتشف، مجتمع، قروبات، منشورات، ملف، مراسلة).
 * محتوى المستخدمين وأسماء المجتمعات وردود المساعد ورسائل السيرفر تبقى كما هي. */
const I18N = {"en": {"الأكثر تفاعلًا": "Most engaged", "المجموعات كلهم يتبدلوا لحالهم حسب التفاعل": "All groups rotate automatically by engagement", "اكتشف": "Discover", "مجتمعاتي": "My communities", "انشر": "Post", "دردشات": "Chats", "ملفي": "My profile", "كل شيء مجاني إلا الهدايا والإطارات": "Everything is free except gifts and frames", "تثبيت البرنامج مع التطبيقات": "Install the app with your apps", "جاري التحميل…": "Loading…", "اسمك": "Your name", "ادخل": "Enter", "اسم المستخدم": "Username", "كلمة المرور": "Password", "دخول بحسابي": "Log in", "حساب جديد مجانًا": "Create free account", "تسجيل الخروج": "Log out", "أهلًا بالمالك": "Welcome, owner", "أهلًا": "Hello", "اكتشف المجتمعات": "Discover communities", "ادخل المجتمع": "Enter community", "انضممت": "Joined", "نشط الآن": "Active now", "نشط": "Active", "أهلًا بك في مجتمعي": "Welcome to Mujtamaai", "ادعُ أصدقائك": "Invite your friends", "إشعاراتي": "My notifications", "تسجيل حضور اليوم +نقاط": "Daily check-in +points", "سجّلت حضورك اليوم": "Checked in today", "قصص اليوم": "Today's stories", "قصتي": "My story", "ضع قصة اليوم (تذهب بعد ٢٤ ساعة)": "Add today's story (disappears after 24 hours)", "ما لديك اليوم؟": "What's up today?", "انشر القصة": "Post story", "الصورة اختيارية": "Photo is optional", "الصورة جاهزة": "Photo ready", "تحدي اليوم": "Today's challenge", "تقدمك:": "Your progress:", "ابحث على شخص باسمه": "Search for a person by name", "ابحث على مجتمع": "Search communities", "آخر المنشورات": "Latest posts", "لا يوجد منشورات بعد. انضم لمجتمع وانشر أول منشور": "No posts yet. Join a community and make the first post.", "أصدقاء بالقرب": "Friends nearby", "فعّل أصدقاء بالقرب": "Enable friends nearby", "حدّث القريبين": "Refresh nearby", "إيقاف وحذف موقعي": "Turn off and delete my location", "الأكثر نشاطًا": "Most active", "أنشئ مجتمعك مجانًا": "Create your community free", "اسم المجتمع": "Community name", "وصف قصير": "Short description", "عن ماذا هالمجتمع؟": "What's this community about?", "أيقونة": "Icon", "إنشاء المجتمع": "Create community", "مثال: أبو فهد": "e.g. Alex", "مثال: أهل العراق": "e.g. Football fans", "صورة واجهة المجتمع (اختياري)": "Community cover photo (optional)", "اختر صورة من تلفونك": "Choose a photo from your phone", "غرفة مساعد مجتمعي": "Mujtamaai assistant room", "جديد هنا؟ تعال أشرحلك البرنامج وأساعدك خطوة خطوة": "New here? Let me explain the app and help you step by step.", "اسألني عن البرنامج: مجتمع، قروب، مايك، هدايا، صداقة، تثبيت": "Ask me about the app: communities, groups, mic, gifts, friends, installing.", "لم تنضم بعد لأي مجتمع. اذهب إلى اكتشف وانضم": "You haven't joined any community yet. Go discover and join.", "مراسلة خاصة": "Private messages", "دردشاتي": "My chats", "جديد": "new", "لا يوجد رسائل، بعد ابدأ الدردشة": "No messages yet, start chatting.", "مجموعة داخل": "Group inside", "الغرفة": "Room", "مجموعات": "Groups", "المنشورات": "Posts", "الأعضاء": "Members", "استطلاعات": "Polls", "ويكي": "Wiki", "انضم مجانًا": "Join free", "اترك": "Leave", "رجوع": "Back", "مضيف المجموعة": "Group host", "المضيف": "Host", "القائد المالك": "Leader-owner", "القادة": "Leaders", "المنسقون": "Coordinators", "قائد": "Leader", "منسق": "Coordinator", "أنت محظور من هذا المجتمع.": "You're banned from this community.", "غيّر صورة الواجهة": "Change cover photo", "ضع صورة واجهة أو GIF": "Add a cover photo from your phone", "ضع صورة واجهة": "Add cover photo", "صورة الواجهة": "Cover photo", "أزل الصورة": "Remove photo", "تعديل المجتمع": "Edit community", "حذف المجتمع": "Delete community", "انسخ رابط المجموعة": "Copy group link", "شارك رابط المجموعة": "Share group link", "اسم المجموعة الجديد": "New group name", "أنشئ مجموعة": "Open a group", "صورة واجهة (اختياري)": "Cover photo (optional)", "الغرفة العامة": "General room", "غرفة المجتمع الرئيسية": "The community's main room", "لا يوجد مجموعات بعد بهالمجتمع. افتح أول مجموعة": "No groups in this community yet. Open the first group.", "اكتب رسالتك…": "Write your message…", "أرسل": "Send", "الميكروفون": "Microphone", "الكاميرا": "Camera", "مشاهدة يوتيوب معًا": "Watch YouTube together", "أرسل هدية": "Send a gift", "اطلع من الصوت": "Leave voice", "رصيدك": "Your balance", "الهدايا بعملات مدفوعة، وكل شيء آخر مجاني. اشترِ عملات من ملفك": "Gifts cost paid coins, everything else is free. Buy coins from your profile.", "مثبّت": "Pinned", "حذف": "Delete", "تثبيت": "Pin", "بلّغ": "Report", "اكتب تعليقك": "Write your comment", "أرسل التعليق": "Send comment", "لا يوجد تعليقات، بعد كن أول شخص": "No comments yet, be the first.", "سجّل دخولك حتى تعلّق.": "Log in to comment.", "منشور جديد": "New post", "المجتمع": "Community", "العنوان": "Title", "عنوان المنشور": "Post title", "النص": "Text", "اكتب منشورك هنا": "Write your post here", "صورة (اختياري)": "Photo (optional)", "انضم لمجتمع أولًا من الرئيسية، لاحقًا انشر فيه": "Join a community first, then post in it.", "مالك مجتمعي": "Mujtamaai owner", "المستوى": "Level", "متابِع": "followers", "يتابع": "following", "مجتمعاته": "Their communities", "منشوراته": "Their posts", "لم نشر شيء.": "Nothing posted yet.", "راسله خاص": "Message privately", "اطلب صداقة": "Add friend", "اقبل الصداقة": "Accept friendship", "طلب صداقة مرسل": "Friend request sent", "أصدقاء": "Friends", "إلغاء الصداقة": "unfriend", "إلغاء الطلب": "cancel request", "المراسلة الخاصة فقط بين الأصدقاء": "Private messaging is only between friends.", "اطلب صداقته أولًا، وعندما يقبل تستطيعان التراسل في الخاص.": "Send a friend request first; once accepted, you can message privately.", "غيّر صورة البروفايل": "Change profile photo", "ضع صورة بروفايل": "Add profile photo", "احذف الصورة": "Delete photo", "إطارات البروفايل": "Profile frames", "سجّل دخولك فوق حتى ترى ملفك.": "Log in above to see your profile.", "مراسلة خاصة بين الأصدقاء": "Private chat between friends", "فك الحظر": "Unblock", "حظر": "Block", "اكتب رسالتك الخاصة": "Write your private message", "ابدأ المراسلة الخاصة": "Start the private chat", "أنت": "You", "زائر": "Guest", "صديق": "friend", "عجبتني": "Like", "احذف القصة": "Delete story", "بتروح بعد ٢٤ ساعة": "disappears after 24 hours", "إخفاء": "Hide", "تمام، فهمت": "OK, got it", "ثبّت «مجتمعي» مع تطبيقاتك": "Install Mujtamaai with your apps", "افتح هالرابط بمتصفح": "Open this link in the", "اضغط زر": "Tap the", "المشاركة": "Share", "تحت": "below", "اختار": "Choose", "إضافة إلى الشاشة الرئيسية": "Add to Home Screen", "اضغط": "Tap", "إضافة": "Add", "بيصير أيقونة مع تطبيقاتك": "it becomes an icon with your apps", "اضغط زر التثبيت فوق، وإذا ما طلع: قائمة": "Tap the install button above; if it doesn't show: menu", "تثبيت التطبيق": "Install app", "أعضاء": "Members", "عيّنه قائد": "Make leader", "إزالة قائد": "Remove leader", "عيّنه منسق": "Make coordinator", "إزالة منسق": "Remove coordinator", "ملفه": "Profile", "طرد": "Kick", "استطلاع جديد": "New poll", "سؤال الاستطلاع": "Poll question", "كل خيار بسطر": "One option per line", "انشر الاستطلاع": "Post poll", "انضم للمجتمع حتى تسوّي استطلاع.": "Join the community to create a poll.", "لا يوجد استطلاعات بعد بهالمجتمع.": "No polls in this community yet.", "تعديل الويكي": "Edit wiki", "اكتب تعريف المجتمع وقوانينه": "Write the community's description and rules", "حفظ الويكي": "Save wiki", "لا يوجد ويكي بعد. القادة والمنسقون يستطيعون يكتبون تعريف المجتمع وقوانينه هنا.": "No wiki yet. Leaders and coordinators can write the community description and rules here.", "انضم للمجتمع حتى تنشر فيه.": "Join the community to post in it.", "لا يوجد منشورات بعد بهالمجتمع.": "No posts in this community yet.", "طالب ميكروفون": "requesting mic", "مكتوم": "muted", "اقبل": "Accept", "ارفض": "Reject", "اسحب الميكروفون": "Take mic", "أعطه ميكروفون": "Give mic", "فك الكتم": "Unmute", "اكتم": "Mute", "اطرد": "Kick", "احظر": "Ban", "اطلب ميكروفون وادخل": "Request mic and join", "جاري الدخول…": "Joining…", "طلبت المايك، بانتظار قبول صاحب المجموعة…": "You requested the mic, waiting for the group host…", "مايكك مقفل، اطلبه من صاحب المجموعة بزر": "Your mic is locked; request it from the group host with the button", "أنت وحدك بالصوت، بانتظار الباقي": "You're alone in voice, waiting for the others.", "جاري تحميل الأعضاء…": "Loading members…", "عملات الهدايا": "Gift coins", "كل شيء مجاني إلا الهدايا وإطارات البروفايل.": "Everything is free except gifts and profile frames.", "اشترِ": "Buy", "ادفع عبر PayPal إلى": "Pay via PayPal to", "واكتب رقم الطلب بملاحظة الدفع، والمالك يفعّل عملاتك يدويًا بعد وصول الدفع.": "and write the order number in the payment note; the owner activates your coins manually after payment arrives.", "تُشترى بالعملات وتبقى لديك على طول، وتظهر حول صورتك في كل مكان.": "Bought with coins, yours forever, shown around your photo everywhere.", "إطار": "Frame", "لديك": "Owned", "ترتديه": "Wearing", "ارتدِ": "Wear", "بلا إطار": "No frame", "أزل الإطار": "Remove frame", "طلباتي": "My orders", "رقم الطلب:": "Order number:", "طلبات الشراء": "Purchase orders", "فعّل": "Activate", "رفض": "Reject", "مفعّل": "Activated", "مرفوض": "Rejected", "بانتظار دفعك وتفعيل المالك": "Waiting for your payment and owner activation", "الاسم": "Name", "الوصف": "Description", "رسالة ترحيب / قوانين قصيرة": "Welcome message / short rules", "حفظ التعديل": "Save changes", "لا يوجد صورة بعد واجهة.": "No cover photo yet.", "اسأل المساعد عن البرنامج…": "Ask the assistant about the app…", "يشرح للجدد عن البرنامج ويساعدهم": "Explains the app to newcomers and helps them", "مساعد مجتمعي": "Mujtamaai assistant", "أكتب…": "Typing…", "الآن": "now", "ما وجدنا مجتمع بهالاسم.": "No community found with that name.", "ما وجدنا شخص بهالاسم.": "No person found with that name.", "ما وجدنا منشور بهالكلمة.": "No post found with that word.", "لا يوجد إشعارات بعد. فقط أحد يطلب صداقتك أو يعجبه منشورك يظهر هنا": "No notifications yet. Friend requests and likes on your posts will show here.", "انضم لمجتمع أولًا حتى تدردش فيه.": "Join a community first to chat in it.", "لا يوجد مراسلات بعد خاصة.": "No private messages yet.", "اطلب صداقة من ملف الشخص، وعندما يقبل راسله خاص.": "Send a friend request from the person's profile; once accepted, message them privately.", "كل شيء مجاني إلا الهدايا والإطارات والفقاعات": "Everything is free except gifts, frames and chat bubbles", "كل شيء مجاني إلا الهدايا وإطارات البروفايل وفقاعات الدردشة والملصقات المتحركة.": "Everything is free except gifts, profile frames and chat bubbles.", "فقاعات الدردشة": "Chat bubbles", "تُشترى بالعملات وتبقى لديك على طول، وتظهر برسائلك في الدردشة.": "Bought with coins, yours forever, shown on your chat messages.", "فقاعة": "Bubble", "بلا فقاعة": "No bubble", "أزل الفقاعة": "Remove bubble", "هكذا تظهر رسائلك": "This is how your messages look", "الفقاعات المميزة تُشترى بالعملات وتحتاج حسابًا مسجلًا. أنشئ حسابًا مجانًا من الأعلى": "Premium chat bubbles cost coins and need a registered account. Create a free account above", "الدخول بحساب مسجل فقط — أنشئ حسابًا مجاني أو سجّل دخولك، وملكيتك ومنصبك يضلون ثابتين بحسابك.": "Registered accounts only — create a free account or log in, and your ownership and rank stay safe in your account.", "مجتمعات ودردشة كتابية وصوت وكاميرا ومنشورات — كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة، والدخول بحساب مسجل فقط حتى تثبت ملكيتك ومنصبك.": "Communities with text chat, voice, camera and posts — everything free except gifts, frames and bubbles, and entry is by registered account only so your ownership and rank stay safe.", "أنشئ حسابًا مجاني": "Create a free account", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى أولًا": "Log in or create a free account above first", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى ترى مجتمعاتك.": "Log in or create a free account above to see your communities.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى ترى دردشاتك.": "Log in or create a free account above to see your chats.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تنشر.": "Log in or create a free account above to post.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تصوّت.": "Log in or create a free account above to vote.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تحط إعجاب.": "Log in or create a free account above to like.", "أي عضو يستطيع ينشئ مجموعة مجانًا بحسابه": "Any member can open a group free with their account.", "تستطيع إهداء أي شخص في المجموعة مجانًا": "You can gift anyone in the group for free", "حساب زائر قديم": "Old guest account", "ادخل بحسابك": "Enter with your account"}, "de": {"الأكثر تفاعلًا": "Am aktivsten", "المجموعات كلهم يتبدلوا لحالهم حسب التفاعل": "All groups rotate automatically by engagement", "اكتشف": "Entdecken", "مجتمعاتي": "Meine Communities", "انشر": "Posten", "دردشات": "Chats", "ملفي": "Mein Profil", "كل شيء مجاني إلا الهدايا والإطارات": "Alles ist kostenlos, außer Geschenke und Rahmen", "تثبيت البرنامج مع التطبيقات": "App mit deinen Apps installieren", "جاري التحميل…": "Lädt…", "اسمك": "Dein Name", "ادخل": "Beitreten", "اسم المستخدم": "Benutzername", "كلمة المرور": "Passwort", "دخول بحسابي": "Anmelden", "حساب جديد مجانًا": "Kostenloses Konto erstellen", "تسجيل الخروج": "Abmelden", "أهلًا بالمالك": "Willkommen, Inhaber", "أهلًا": "Hallo", "اكتشف المجتمعات": "Communities entdecken", "ادخل المجتمع": "Community betreten", "انضممت": "Beigetreten", "نشط الآن": "Jetzt aktiv", "نشط": "Aktiv", "أهلًا بك في مجتمعي": "Willkommen bei Mujtamaai", "ادعُ أصدقائك": "Lade deine Freunde ein", "إشعاراتي": "Meine Mitteilungen", "تسجيل حضور اليوم +نقاط": "Täglich einchecken +Punkte", "سجّلت حضورك اليوم": "Heute eingecheckt", "قصص اليوم": "Heutige Storys", "قصتي": "Meine Story", "ضع قصة اليوم (تذهب بعد ٢٤ ساعة)": "Heutige Story hinzufügen (verschwindet nach 24 Stunden)", "ما لديك اليوم؟": "Was gibt es heute?", "انشر القصة": "Story posten", "الصورة اختيارية": "Foto ist optional", "الصورة جاهزة": "Foto bereit", "تحدي اليوم": "Heutige Challenge", "تقدمك:": "Dein Fortschritt:", "ابحث على شخص باسمه": "Person nach Namen suchen", "ابحث على مجتمع": "Communities suchen", "آخر المنشورات": "Neueste Beiträge", "لا يوجد منشورات بعد. انضم لمجتمع وانشر أول منشور": "Noch keine Beiträge. Tritt einer Community bei und poste als Erster.", "أصدقاء بالقرب": "Freunde in der Nähe", "فعّل أصدقاء بالقرب": "Freunde in der Nähe aktivieren", "حدّث القريبين": "In der Nähe aktualisieren", "إيقاف وحذف موقعي": "Ausschalten und Standort löschen", "الأكثر نشاطًا": "Aktivste", "أنشئ مجتمعك مجانًا": "Erstelle deine Community kostenlos", "اسم المجتمع": "Name der Community", "وصف قصير": "Kurze Beschreibung", "عن ماذا هالمجتمع؟": "Worum geht es in dieser Community?", "أيقونة": "Symbol", "إنشاء المجتمع": "Community erstellen", "مثال: أبو فهد": "z. B. Alex", "مثال: أهل العراق": "z. B. Fußballfans", "صورة واجهة المجتمع (اختياري)": "Titelbild der Community (optional)", "اختر صورة من تلفونك": "Foto vom Handy wählen", "غرفة مساعد مجتمعي": "Mujtamaai-Assistentenraum", "جديد هنا؟ تعال أشرحلك البرنامج وأساعدك خطوة خطوة": "Neu hier? Ich erkläre dir die App und helfe Schritt für Schritt.", "اسألني عن البرنامج: مجتمع، قروب، مايك، هدايا، صداقة، تثبيت": "Frag mich zur App: Communities, Gruppen, Mikrofon, Geschenke, Freunde, Installation.", "لم تنضم بعد لأي مجتمع. اذهب إلى اكتشف وانضم": "Du bist noch keiner Community beigetreten. Entdecke und tritt bei.", "مراسلة خاصة": "Private Nachrichten", "دردشاتي": "Meine Chats", "جديد": "neu", "لا يوجد رسائل، بعد ابدأ الدردشة": "Noch keine Nachrichten, starte den Chat.", "مجموعة داخل": "Gruppe in", "الغرفة": "Raum", "مجموعات": "Gruppen", "المنشورات": "Beiträge", "الأعضاء": "Mitglieder", "استطلاعات": "Umfragen", "ويكي": "Wiki", "انضم مجانًا": "Kostenlos beitreten", "اترك": "Verlassen", "رجوع": "Zurück", "مضيف المجموعة": "Gruppenhost", "المضيف": "Host", "القائد المالك": "Leiter-Inhaber", "القادة": "Leiter", "المنسقون": "Koordinatoren", "قائد": "Leiter", "منسق": "Koordinator", "أنت محظور من هذا المجتمع.": "Du bist aus dieser Community gesperrt.", "غيّر صورة الواجهة": "Titelbild ändern", "ضع صورة واجهة أو GIF": "Titelbild vom Handy hinzufügen", "ضع صورة واجهة": "Titelbild hinzufügen", "صورة الواجهة": "Titelbild", "أزل الصورة": "Foto entfernen", "تعديل المجتمع": "Community bearbeiten", "حذف المجتمع": "Community löschen", "انسخ رابط المجموعة": "Gruppenlink kopieren", "شارك رابط المجموعة": "Gruppenlink teilen", "اسم المجموعة الجديد": "Name der neuen Gruppe", "أنشئ مجموعة": "Gruppe eröffnen", "صورة واجهة (اختياري)": "Titelbild (optional)", "الغرفة العامة": "Allgemeiner Raum", "غرفة المجتمع الرئيسية": "Der Hauptraum der Community", "لا يوجد مجموعات بعد بهالمجتمع. افتح أول مجموعة": "Noch keine Gruppen in dieser Community. Eröffne die erste Gruppe.", "اكتب رسالتك…": "Schreib deine Nachricht…", "أرسل": "Senden", "الميكروفون": "Mikrofon", "الكاميرا": "Kamera", "مشاهدة يوتيوب معًا": "YouTube zusammen schauen", "أرسل هدية": "Geschenk senden", "اطلع من الصوت": "Sprache verlassen", "رصيدك": "Dein Guthaben", "الهدايا بعملات مدفوعة، وكل شيء آخر مجاني. اشترِ عملات من ملفك": "Geschenke kosten bezahlte Münzen, alles andere ist kostenlos. Kaufe Münzen in deinem Profil.", "مثبّت": "Angepinnt", "حذف": "Löschen", "تثبيت": "Anpinnen", "بلّغ": "Melden", "اكتب تعليقك": "Schreib deinen Kommentar", "أرسل التعليق": "Kommentar senden", "لا يوجد تعليقات، بعد كن أول شخص": "Noch keine Kommentare, sei der Erste.", "سجّل دخولك حتى تعلّق.": "Melde dich an, um zu kommentieren.", "منشور جديد": "Neuer Beitrag", "المجتمع": "Community", "العنوان": "Titel", "عنوان المنشور": "Beitragstitel", "النص": "Text", "اكتب منشورك هنا": "Schreib hier deinen Beitrag", "صورة (اختياري)": "Foto (optional)", "انضم لمجتمع أولًا من الرئيسية، لاحقًا انشر فيه": "Tritt zuerst einer Community bei und poste dann darin.", "مالك مجتمعي": "Inhaber von Mujtamaai", "المستوى": "Level", "متابِع": "Follower", "يتابع": "folgt", "مجتمعاته": "Ihre Communities", "منشوراته": "Ihre Beiträge", "لم نشر شيء.": "Noch nichts gepostet.", "راسله خاص": "Privat schreiben", "اطلب صداقة": "Freundschaft anfragen", "اقبل الصداقة": "Freundschaft annehmen", "طلب صداقة مرسل": "Freundschaftsanfrage gesendet", "أصدقاء": "Freunde", "إلغاء الصداقة": "Freundschaft beenden", "إلغاء الطلب": "Anfrage abbrechen", "المراسلة الخاصة فقط بين الأصدقاء": "Private Nachrichten nur zwischen Freunden.", "اطلب صداقته أولًا، وعندما يقبل تستطيعان التراسل في الخاص.": "Sende zuerst eine Freundschaftsanfrage; nach Annahme könnt ihr privat schreiben.", "غيّر صورة البروفايل": "Profilbild ändern", "ضع صورة بروفايل": "Profilbild hinzufügen", "احذف الصورة": "Foto löschen", "إطارات البروفايل": "Profilrahmen", "سجّل دخولك فوق حتى ترى ملفك.": "Melde dich oben an, um dein Profil zu sehen.", "مراسلة خاصة بين الأصدقاء": "Privater Chat zwischen Freunden", "فك الحظر": "Entsperren", "حظر": "Sperren", "اكتب رسالتك الخاصة": "Schreib deine private Nachricht", "ابدأ المراسلة الخاصة": "Starte den privaten Chat", "أنت": "Du", "زائر": "Gast", "صديق": "Freund", "عجبتني": "Gefällt mir", "احذف القصة": "Story löschen", "بتروح بعد ٢٤ ساعة": "verschwindet nach 24 Stunden", "إخفاء": "Ausblenden", "تمام، فهمت": "OK, verstanden", "ثبّت «مجتمعي» مع تطبيقاتك": "Mujtamaai mit deinen Apps installieren", "افتح هالرابط بمتصفح": "Öffne diesen Link im", "اضغط زر": "Tippe auf den", "المشاركة": "Teilen", "تحت": "unten", "اختار": "Wähle", "إضافة إلى الشاشة الرئيسية": "Zum Home-Bildschirm hinzufügen", "اضغط": "Tippe", "إضافة": "Hinzufügen", "بيصير أيقونة مع تطبيقاتك": "es wird ein Symbol bei deinen Apps", "اضغط زر التثبيت فوق، وإذا ما طلع: قائمة": "Tippe oben auf Installieren; falls es fehlt: Menü", "تثبيت التطبيق": "App installieren", "أعضاء": "Mitglieder", "عيّنه قائد": "Zum Leiter machen", "إزالة قائد": "Leiter entfernen", "عيّنه منسق": "Zum Koordinator machen", "إزالة منسق": "Koordinator entfernen", "ملفه": "Profil", "طرد": "Rauswerfen", "استطلاع جديد": "Neue Umfrage", "سؤال الاستطلاع": "Umfragefrage", "كل خيار بسطر": "Eine Option pro Zeile", "انشر الاستطلاع": "Umfrage posten", "انضم للمجتمع حتى تسوّي استطلاع.": "Tritt der Community bei, um eine Umfrage zu erstellen.", "لا يوجد استطلاعات بعد بهالمجتمع.": "Noch keine Umfragen in dieser Community.", "تعديل الويكي": "Wiki bearbeiten", "اكتب تعريف المجتمع وقوانينه": "Beschreibung und Regeln der Community schreiben", "حفظ الويكي": "Wiki speichern", "لا يوجد ويكي بعد. القادة والمنسقون يستطيعون يكتبون تعريف المجتمع وقوانينه هنا.": "Noch kein Wiki. Leiter und Koordinatoren können hier Beschreibung und Regeln schreiben.", "انضم للمجتمع حتى تنشر فيه.": "Tritt der Community bei, um darin zu posten.", "لا يوجد منشورات بعد بهالمجتمع.": "Noch keine Beiträge in dieser Community.", "طالب ميكروفون": "Mikrofon angefragt", "مكتوم": "stumm", "اقبل": "Annehmen", "ارفض": "Ablehnen", "اسحب الميكروفون": "Mikrofon entziehen", "أعطه ميكروفون": "Mikrofon geben", "فك الكتم": "Stummschaltung aufheben", "اكتم": "Stummschalten", "اطرد": "Rauswerfen", "احظر": "Sperren", "اطلب ميكروفون وادخل": "Mikrofon anfragen und beitreten", "جاري الدخول…": "Beitritt läuft…", "طلبت المايك، بانتظار قبول صاحب المجموعة…": "Du hast das Mikrofon angefragt, wartest auf den Gruppenhost…", "مايكك مقفل، اطلبه من صاحب المجموعة بزر": "Dein Mikrofon ist gesperrt; frage es beim Gruppenhost mit dem Button an", "أنت وحدك بالصوت، بانتظار الباقي": "Du bist allein im Sprachchat, wir warten auf die anderen.", "جاري تحميل الأعضاء…": "Mitglieder laden…", "عملات الهدايا": "Geschenkmünzen", "كل شيء مجاني إلا الهدايا وإطارات البروفايل.": "Alles ist kostenlos, außer Geschenke und Profilrahmen.", "اشترِ": "Kaufen", "ادفع عبر PayPal إلى": "Zahle per PayPal an", "واكتب رقم الطلب بملاحظة الدفع، والمالك يفعّل عملاتك يدويًا بعد وصول الدفع.": "und schreibe die Bestellnummer in die Zahlungsnotiz; der Inhaber aktiviert deine Münzen manuell nach Zahlungseingang.", "تُشترى بالعملات وتبقى لديك على طول، وتظهر حول صورتك في كل مكان.": "Mit Münzen gekauft, für immer deins, überall um dein Foto sichtbar.", "إطار": "Rahmen", "لديك": "Gehört dir", "ترتديه": "Trägst du", "ارتدِ": "Tragen", "بلا إطار": "Kein Rahmen", "أزل الإطار": "Rahmen entfernen", "طلباتي": "Meine Bestellungen", "رقم الطلب:": "Bestellnummer:", "طلبات الشراء": "Kaufbestellungen", "فعّل": "Aktivieren", "رفض": "Ablehnen", "مفعّل": "Aktiviert", "مرفوض": "Abgelehnt", "بانتظار دفعك وتفعيل المالك": "Wartet auf deine Zahlung und Aktivierung durch den Inhaber", "الاسم": "Name", "الوصف": "Beschreibung", "رسالة ترحيب / قوانين قصيرة": "Willkommensnachricht / kurze Regeln", "حفظ التعديل": "Änderungen speichern", "لا يوجد صورة بعد واجهة.": "Noch kein Titelbild.", "اسأل المساعد عن البرنامج…": "Frag den Assistenten zur App…", "يشرح للجدد عن البرنامج ويساعدهم": "Erklärt Neuen die App und hilft ihnen", "مساعد مجتمعي": "Mujtamaai-Assistent", "أكتب…": "Schreibt…", "الآن": "jetzt", "ما وجدنا مجتمع بهالاسم.": "Keine Community mit diesem Namen gefunden.", "ما وجدنا شخص بهالاسم.": "Keine Person mit diesem Namen gefunden.", "ما وجدنا منشور بهالكلمة.": "Kein Beitrag mit diesem Wort gefunden.", "لا يوجد إشعارات بعد. فقط أحد يطلب صداقتك أو يعجبه منشورك يظهر هنا": "Noch keine Mitteilungen. Freundschaftsanfragen und Likes erscheinen hier.", "انضم لمجتمع أولًا حتى تدردش فيه.": "Tritt zuerst einer Community bei, um darin zu chatten.", "لا يوجد مراسلات بعد خاصة.": "Noch keine privaten Nachrichten.", "اطلب صداقة من ملف الشخص، وعندما يقبل راسله خاص.": "Sende eine Freundschaftsanfrage im Profil; nach Annahme privat schreiben.", "كل شيء مجاني إلا الهدايا والإطارات والفقاعات": "Alles ist kostenlos, außer Geschenke, Rahmen und Chatblasen", "كل شيء مجاني إلا الهدايا وإطارات البروفايل وفقاعات الدردشة والملصقات المتحركة.": "Alles ist kostenlos, außer Geschenke, Profilrahmen und Chatblasen.", "فقاعات الدردشة": "Chatblasen", "تُشترى بالعملات وتبقى لديك على طول، وتظهر برسائلك في الدردشة.": "Mit Münzen gekauft, für immer deins, an deinen Chatnachrichten sichtbar.", "فقاعة": "Blase", "بلا فقاعة": "Keine Blase", "أزل الفقاعة": "Blase entfernen", "هكذا تظهر رسائلك": "So sehen deine Nachrichten aus", "الفقاعات المميزة تُشترى بالعملات وتحتاج حسابًا مسجلًا. أنشئ حسابًا مجانًا من الأعلى": "Premium-Chatblasen kosten Münzen und brauchen ein registriertes Konto. Erstelle oben ein kostenloses Konto", "الدخول بحساب مسجل فقط — أنشئ حسابًا مجاني أو سجّل دخولك، وملكيتك ومنصبك يضلون ثابتين بحسابك.": "Nur mit registriertem Konto — erstelle ein kostenloses Konto oder melde dich an, damit Besitz und Rang sicher in deinem Konto bleiben.", "مجتمعات ودردشة كتابية وصوت وكاميرا ومنشورات — كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة، والدخول بحساب مسجل فقط حتى تثبت ملكيتك ومنصبك.": "Communities mit Textchat, Sprache, Kamera und Beiträgen — alles kostenlos außer Geschenke, Rahmen und Blasen, Eintritt nur mit registriertem Konto, damit Besitz und Rang sicher bleiben.", "أنشئ حسابًا مجاني": "Kostenloses Konto erstellen", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى أولًا": "Melde dich oben an oder erstelle zuerst ein kostenloses Konto", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى ترى مجتمعاتك.": "Melde dich oben an oder erstelle ein kostenloses Konto, um deine Communities zu sehen.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى ترى دردشاتك.": "Melde dich oben an oder erstelle ein kostenloses Konto, um deine Chats zu sehen.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تنشر.": "Melde dich oben an oder erstelle ein kostenloses Konto, um zu posten.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تصوّت.": "Melde dich oben an oder erstelle ein kostenloses Konto, um abzustimmen.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تحط إعجاب.": "Melde dich oben an oder erstelle ein kostenloses Konto, um zu liken.", "أي عضو يستطيع ينشئ مجموعة مجانًا بحسابه": "Jedes Mitglied kann mit seinem Konto kostenlos eine Gruppe eröffnen.", "تستطيع إهداء أي شخص في المجموعة مجانًا": "Du kannst jedem in der Gruppe kostenlos schenken", "حساب زائر قديم": "Altes Gastkonto", "ادخل بحسابك": "Mit deinem Konto eintreten"}, "tr": {"الأكثر تفاعلًا": "En etkileşimli", "المجموعات كلهم يتبدلوا لحالهم حسب التفاعل": "All groups rotate automatically by engagement", "اكتشف": "Keşfet", "مجتمعاتي": "Topluluklarım", "انشر": "Paylaş", "دردشات": "Sohbetler", "ملفي": "Profilim", "كل شيء مجاني إلا الهدايا والإطارات": "Hediyeler ve çerçeveler dışında her şey ücretsiz", "تثبيت البرنامج مع التطبيقات": "Uygulamayı yükle", "جاري التحميل…": "Yükleniyor…", "اسمك": "Adın", "ادخل": "Gir", "اسم المستخدم": "Kullanıcı adı", "كلمة المرور": "Şifre", "دخول بحسابي": "Giriş yap", "حساب جديد مجانًا": "Ücretsiz hesap oluştur", "تسجيل الخروج": "Çıkış yap", "أهلًا بالمالك": "Hoş geldin, sahip", "أهلًا": "Merhaba", "اكتشف المجتمعات": "Toplulukları keşfet", "ادخل المجتمع": "Topluluğa gir", "انضممت": "Katıldın", "نشط الآن": "Şimdi aktif", "نشط": "Aktif", "أهلًا بك في مجتمعي": "Mujtamaai'ye hoş geldin", "ادعُ أصدقائك": "Arkadaşlarını davet et", "إشعاراتي": "Bildirimlerim", "تسجيل حضور اليوم +نقاط": "Günlük giriş +puan", "سجّلت حضورك اليوم": "Bugün giriş yaptın", "قصص اليوم": "Bugünün hikâyeleri", "قصتي": "Hikâyem", "ضع قصة اليوم (تذهب بعد ٢٤ ساعة)": "Bugünün hikâyesini ekle (24 saat sonra kaybolur)", "ما لديك اليوم؟": "Bugün ne var?", "انشر القصة": "Hikâyeyi paylaş", "الصورة اختيارية": "Fotoğraf isteğe bağlı", "الصورة جاهزة": "Fotoğraf hazır", "تحدي اليوم": "Bugünün görevi", "تقدمك:": "İlerlemen:", "ابحث على شخص باسمه": "Kişiyi adıyla ara", "ابحث على مجتمع": "Topluluk ara", "آخر المنشورات": "Son gönderiler", "لا يوجد منشورات بعد. انضم لمجتمع وانشر أول منشور": "Henüz gönderi yok. Bir topluluğa katıl ve ilk gönderiyi paylaş.", "أصدقاء بالقرب": "Yakındaki arkadaşlar", "فعّل أصدقاء بالقرب": "Yakındaki arkadaşları etkinleştir", "حدّث القريبين": "Yakındakileri yenile", "إيقاف وحذف موقعي": "Kapat ve konumumu sil", "الأكثر نشاطًا": "En aktifler", "أنشئ مجتمعك مجانًا": "Topluluğunu ücretsiz oluştur", "اسم المجتمع": "Topluluk adı", "وصف قصير": "Kısa açıklama", "عن ماذا هالمجتمع؟": "Bu topluluk ne hakkında?", "أيقونة": "Simge", "إنشاء المجتمع": "Topluluk oluştur", "مثال: أبو فهد": "örn. Ali", "مثال: أهل العراق": "örn. Futbol severler", "صورة واجهة المجتمع (اختياري)": "Topluluk kapak fotoğrafı (isteğe bağlı)", "اختر صورة من تلفونك": "Telefonundan fotoğraf seç", "غرفة مساعد مجتمعي": "Mujtamaai yardımcı odası", "جديد هنا؟ تعال أشرحلك البرنامج وأساعدك خطوة خطوة": "Yeni misin? Uygulamayı adım adım anlatıp yardım edeyim.", "اسألني عن البرنامج: مجتمع، قروب، مايك، هدايا، صداقة، تثبيت": "Uygulamayı sor: topluluklar, gruplar, mikrofon, hediyeler, arkadaşlık, yükleme.", "لم تنضم بعد لأي مجتمع. اذهب إلى اكتشف وانضم": "Henüz hiçbir topluluğa katılmadın. Keşfet ve katıl.", "مراسلة خاصة": "Özel mesajlar", "دردشاتي": "Sohbetlerim", "جديد": "yeni", "لا يوجد رسائل، بعد ابدأ الدردشة": "Henüz mesaj yok, sohbete başla.", "مجموعة داخل": "İçindeki grup", "الغرفة": "Oda", "مجموعات": "Gruplar", "المنشورات": "Gönderiler", "الأعضاء": "Üyeler", "استطلاعات": "Anketler", "ويكي": "Viki", "انضم مجانًا": "Ücretsiz katıl", "اترك": "Ayrıl", "رجوع": "Geri", "مضيف المجموعة": "Grup ev sahibi", "المضيف": "Ev sahibi", "القائد المالك": "Lider-sahip", "القادة": "Liderler", "المنسقون": "Koordinatörler", "قائد": "Lider", "منسق": "Koordinatör", "أنت محظور من هذا المجتمع.": "Bu topluluktan yasaklandın.", "غيّر صورة الواجهة": "Kapak fotoğrafını değiştir", "ضع صورة واجهة أو GIF": "Telefonundan kapak fotoğrafı ekle", "ضع صورة واجهة": "Kapak fotoğrafı ekle", "صورة الواجهة": "Kapak fotoğrafı", "أزل الصورة": "Fotoğrafı kaldır", "تعديل المجتمع": "Topluluğu düzenle", "حذف المجتمع": "Topluluğu sil", "انسخ رابط المجموعة": "Grup bağlantısını kopyala", "شارك رابط المجموعة": "Grup bağlantısını paylaş", "اسم المجموعة الجديد": "Yeni grup adı", "أنشئ مجموعة": "Grup aç", "صورة واجهة (اختياري)": "Kapak fotoğrafı (isteğe bağlı)", "الغرفة العامة": "Genel oda", "غرفة المجتمع الرئيسية": "Topluluğun ana odası", "لا يوجد مجموعات بعد بهالمجتمع. افتح أول مجموعة": "Bu toplulukta henüz grup yok. İlk grubu aç.", "اكتب رسالتك…": "Mesajını yaz…", "أرسل": "Gönder", "الميكروفون": "Mikrofon", "الكاميرا": "Kamera", "مشاهدة يوتيوب معًا": "Birlikte YouTube izle", "أرسل هدية": "Hediye gönder", "اطلع من الصوت": "Sesten ayrıl", "رصيدك": "Bakiyen", "الهدايا بعملات مدفوعة، وكل شيء آخر مجاني. اشترِ عملات من ملفك": "Hediyeler ücretli jetonla, geri kalan her şey ücretsiz. Profilinden jeton al.", "مثبّت": "Sabitlendi", "حذف": "Sil", "تثبيت": "Sabitle", "بلّغ": "Bildir", "اكتب تعليقك": "Yorumunu yaz", "أرسل التعليق": "Yorumu gönder", "لا يوجد تعليقات، بعد كن أول شخص": "Henüz yorum yok, ilk sen ol.", "سجّل دخولك حتى تعلّق.": "Yorum yapmak için giriş yap.", "منشور جديد": "Yeni gönderi", "المجتمع": "Topluluk", "العنوان": "Başlık", "عنوان المنشور": "Gönderi başlığı", "النص": "Metin", "اكتب منشورك هنا": "Gönderini buraya yaz", "صورة (اختياري)": "Fotoğraf (isteğe bağlı)", "انضم لمجتمع أولًا من الرئيسية، لاحقًا انشر فيه": "Önce bir topluluğa katıl, sonra orada paylaş.", "مالك مجتمعي": "Mujtamaai sahibi", "المستوى": "Seviye", "متابِع": "takipçi", "يتابع": "takip edilen", "مجتمعاته": "Toplulukları", "منشوراته": "Gönderileri", "لم نشر شيء.": "Henüz bir şey paylaşmadı.", "راسله خاص": "Özel mesaj gönder", "اطلب صداقة": "Arkadaşlık isteği gönder", "اقبل الصداقة": "Arkadaşlığı kabul et", "طلب صداقة مرسل": "Arkadaşlık isteği gönderildi", "أصدقاء": "Arkadaşlar", "إلغاء الصداقة": "arkadaşlığı kaldır", "إلغاء الطلب": "isteği iptal et", "المراسلة الخاصة فقط بين الأصدقاء": "Özel mesajlaşma sadece arkadaşlar arasında.", "اطلب صداقته أولًا، وعندما يقبل تستطيعان التراسل في الخاص.": "Önce arkadaşlık isteği gönder; kabul edince özel mesajlaşabilirsiniz.", "غيّر صورة البروفايل": "Profil fotoğrafını değiştir", "ضع صورة بروفايل": "Profil fotoğrafı ekle", "احذف الصورة": "Fotoğrafı sil", "إطارات البروفايل": "Profil çerçeveleri", "سجّل دخولك فوق حتى ترى ملفك.": "Profilini görmek için yukarıdan giriş yap.", "مراسلة خاصة بين الأصدقاء": "Arkadaşlar arası özel sohbet", "فك الحظر": "Engeli kaldır", "حظر": "Engelle", "اكتب رسالتك الخاصة": "Özel mesajını yaz", "ابدأ المراسلة الخاصة": "Özel sohbete başla", "أنت": "Sen", "زائر": "Misafir", "صديق": "arkadaş", "عجبتني": "Beğendim", "احذف القصة": "Hikâyeyi sil", "بتروح بعد ٢٤ ساعة": "24 saat sonra kaybolur", "إخفاء": "Gizle", "تمام، فهمت": "Tamam, anladım", "ثبّت «مجتمعي» مع تطبيقاتك": "Mujtamaai'yi uygulamalarınla yükle", "افتح هالرابط بمتصفح": "Bu bağlantıyı şu tarayıcıda aç:", "اضغط زر": "Şu düğmeye dokun:", "المشاركة": "Paylaş", "تحت": "altta", "اختار": "Seç", "إضافة إلى الشاشة الرئيسية": "Ana Ekrana Ekle", "اضغط": "Dokun", "إضافة": "Ekle", "بيصير أيقونة مع تطبيقاتك": "uygulamaların arasında simge olur", "اضغط زر التثبيت فوق، وإذا ما طلع: قائمة": "Yukarıdaki yükleme düğmesine dokun; görünmezse: menü", "تثبيت التطبيق": "Uygulamayı yükle", "أعضاء": "Üyeler", "عيّنه قائد": "Lider yap", "إزالة قائد": "Liderliği kaldır", "عيّنه منسق": "Koordinatör yap", "إزالة منسق": "Koordinatörlüğü kaldır", "ملفه": "Profil", "طرد": "At", "استطلاع جديد": "Yeni anket", "سؤال الاستطلاع": "Anket sorusu", "كل خيار بسطر": "Her satıra bir seçenek", "انشر الاستطلاع": "Anketi paylaş", "انضم للمجتمع حتى تسوّي استطلاع.": "Anket oluşturmak için topluluğa katıl.", "لا يوجد استطلاعات بعد بهالمجتمع.": "Bu toplulukta henüz anket yok.", "تعديل الويكي": "Vikiyi düzenle", "اكتب تعريف المجتمع وقوانينه": "Topluluğun tanımını ve kurallarını yaz", "حفظ الويكي": "Vikiyi kaydet", "لا يوجد ويكي بعد. القادة والمنسقون يستطيعون يكتبون تعريف المجتمع وقوانينه هنا.": "Henüz viki yok. Liderler ve koordinatörler topluluk tanımını ve kurallarını buraya yazabilir.", "انضم للمجتمع حتى تنشر فيه.": "Orada paylaşmak için topluluğa katıl.", "لا يوجد منشورات بعد بهالمجتمع.": "Bu toplulukta henüz gönderi yok.", "طالب ميكروفون": "mikrofon istiyor", "مكتوم": "sessizde", "اقبل": "Kabul et", "ارفض": "Reddet", "اسحب الميكروفون": "Mikrofonu al", "أعطه ميكروفون": "Mikrofon ver", "فك الكتم": "Sesi aç", "اكتم": "Sessize al", "اطرد": "At", "احظر": "Yasakla", "اطلب ميكروفون وادخل": "Mikrofon iste ve katıl", "جاري الدخول…": "Katılıyor…", "طلبت المايك، بانتظار قبول صاحب المجموعة…": "Mikrofon istedin, grup ev sahibini bekliyorsun…", "مايكك مقفل، اطلبه من صاحب المجموعة بزر": "Mikrofonun kilitli; grup ev sahibinden şu düğmeyle iste:", "أنت وحدك بالصوت، بانتظار الباقي": "Seste yalnızsın, diğerlerini bekliyoruz.", "جاري تحميل الأعضاء…": "Üyeler yükleniyor…", "عملات الهدايا": "Hediye jetonları", "كل شيء مجاني إلا الهدايا وإطارات البروفايل.": "Hediyeler ve profil çerçeveleri dışında her şey ücretsiz.", "اشترِ": "Satın al", "ادفع عبر PayPal إلى": "PayPal ile şuraya öde:", "واكتب رقم الطلب بملاحظة الدفع، والمالك يفعّل عملاتك يدويًا بعد وصول الدفع.": "ve sipariş numarasını ödeme notuna yaz; sahip, ödeme ulaşınca jetonlarını elle etkinleştirir.", "تُشترى بالعملات وتبقى لديك على طول، وتظهر حول صورتك في كل مكان.": "Jetonla alınır, sonsuza kadar senin olur, fotoğrafının çevresinde her yerde görünür.", "إطار": "Çerçeve", "لديك": "Sende var", "ترتديه": "Takıyorsun", "ارتدِ": "Tak", "بلا إطار": "Çerçevesiz", "أزل الإطار": "Çerçeveyi kaldır", "طلباتي": "Siparişlerim", "رقم الطلب:": "Sipariş numarası:", "طلبات الشراء": "Satın alma siparişleri", "فعّل": "Etkinleştir", "رفض": "Reddet", "مفعّل": "Etkinleştirildi", "مرفوض": "Reddedildi", "بانتظار دفعك وتفعيل المالك": "Ödemen ve sahibin etkinleştirmesi bekleniyor", "الاسم": "Ad", "الوصف": "Açıklama", "رسالة ترحيب / قوانين قصيرة": "Hoş geldin mesajı / kısa kurallar", "حفظ التعديل": "Değişiklikleri kaydet", "لا يوجد صورة بعد واجهة.": "Henüz kapak fotoğrafı yok.", "اسأل المساعد عن البرنامج…": "Yardımcıya uygulamayı sor…", "يشرح للجدد عن البرنامج ويساعدهم": "Yenilere uygulamayı anlatır ve yardım eder", "مساعد مجتمعي": "Mujtamaai yardımcısı", "أكتب…": "Yazıyor…", "الآن": "şimdi", "ما وجدنا مجتمع بهالاسم.": "Bu adla topluluk bulunamadı.", "ما وجدنا شخص بهالاسم.": "Bu adla kişi bulunamadı.", "ما وجدنا منشور بهالكلمة.": "Bu kelimeyle gönderi bulunamadı.", "لا يوجد إشعارات بعد. فقط أحد يطلب صداقتك أو يعجبه منشورك يظهر هنا": "Henüz bildirim yok. Arkadaşlık istekleri ve gönderi beğenileri burada görünür.", "انضم لمجتمع أولًا حتى تدردش فيه.": "Sohbet etmek için önce bir topluluğa katıl.", "لا يوجد مراسلات بعد خاصة.": "Henüz özel mesaj yok.", "اطلب صداقة من ملف الشخص، وعندما يقبل راسله خاص.": "Kişinin profilinden arkadaşlık isteği gönder; kabul edince özel mesaj at.", "كل شيء مجاني إلا الهدايا والإطارات والفقاعات": "Hediyeler, çerçeveler ve sohbet balonları dışında her şey ücretsiz", "كل شيء مجاني إلا الهدايا وإطارات البروفايل وفقاعات الدردشة والملصقات المتحركة.": "Hediyeler, profil çerçeveleri ve sohbet balonları dışında her şey ücretsiz.", "فقاعات الدردشة": "Sohbet balonları", "تُشترى بالعملات وتبقى لديك على طول، وتظهر برسائلك في الدردشة.": "Jetonla alınır, sonsuza kadar senin olur, sohbet mesajlarında görünür.", "فقاعة": "Balon", "بلا فقاعة": "Balonsuz", "أزل الفقاعة": "Balonu kaldır", "هكذا تظهر رسائلك": "Mesajların böyle görünür", "الفقاعات المميزة تُشترى بالعملات وتحتاج حسابًا مسجلًا. أنشئ حسابًا مجانًا من الأعلى": "Özel sohbet balonları jetonla alınır ve kayıtlı hesap gerekir. Yukarıdan ücretsiz hesap oluştur", "الدخول بحساب مسجل فقط — أنشئ حسابًا مجاني أو سجّل دخولك، وملكيتك ومنصبك يضلون ثابتين بحسابك.": "Sadece kayıtlı hesapla — ücretsiz hesap oluştur veya giriş yap, sahipliğin ve rütben hesabında güvende kalsın.", "مجتمعات ودردشة كتابية وصوت وكاميرا ومنشورات — كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة، والدخول بحساب مسجل فقط حتى تثبت ملكيتك ومنصبك.": "Yazılı sohbet, ses, kamera ve gönderilerle topluluklar — hediyeler, çerçeveler ve balonlar dışında her şey ücretsiz, sahipliğin ve rütben güvende kalsın diye giriş sadece kayıtlı hesapla.", "أنشئ حسابًا مجاني": "Ücretsiz hesap oluştur", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى أولًا": "Önce yukarıdan giriş yap veya ücretsiz hesap oluştur", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى ترى مجتمعاتك.": "Topluluklarını görmek için yukarıdan giriş yap veya ücretsiz hesap oluştur.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى ترى دردشاتك.": "Sohbetlerini görmek için yukarıdan giriş yap veya ücretsiz hesap oluştur.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تنشر.": "Paylaşmak için yukarıdan giriş yap veya ücretsiz hesap oluştur.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تصوّت.": "Oy vermek için yukarıdan giriş yap veya ücretsiz hesap oluştur.", "سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تحط إعجاب.": "Beğenmek için yukarıdan giriş yap veya ücretsiz hesap oluştur.", "أي عضو يستطيع ينشئ مجموعة مجانًا بحسابه": "Her üye hesabıyla ücretsiz grup açabilir.", "تستطيع إهداء أي شخص في المجموعة مجانًا": "Gruptaki herkese ücretsiz hediye verebilirsin", "حساب زائر قديم": "Eski misafir hesabı", "ادخل بحسابك": "Hesabınla gir"}};
Object.assign(I18N.en, {'🎬 تشغيل الفيديو للقادة والمنسقين ومضيف المجموعة فقط':'Only leaders, coordinators and the group host can start the video','فقط بين الأصدقاء':'only between friends','تعال حاول مجتمعي 🌟 مجتمعات ودردشة وصوت وكاميرا، كل شيء مجاني، أنشئ حسابًا مجاني وادخل:':'Come try Mujtamaai 🌟 communities, chat, voice and camera — everything free, create a free account and join:','تعال انضم لمجتمع «':'Come join the community «','» في مجتمعي 🌟 دردشة وصوت وكاميرا، كل شيء مجاني، أنشئ حسابًا مجاني وادخل:':'» on Mujtamaai 🌟 chat, voice and camera — everything free, create a free account and join:'});
Object.assign(I18N.de, {'🎬 تشغيل الفيديو للقادة والمنسقين ومضيف المجموعة فقط':'Nur Leiter, Koordinatoren und der Gruppen-Host können das Video starten','فقط بين الأصدقاء':'nur zwischen Freunden','تعال حاول مجتمعي 🌟 مجتمعات ودردشة وصوت وكاميرا، كل شيء مجاني، أنشئ حسابًا مجاني وادخل:':'Probier Mujtamaai 🌟 Communities, Chat, Sprache und Kamera — alles kostenlos, erstelle ein kostenloses Konto und tritt bei:','تعال انضم لمجتمع «':'Tritt der Community « bei: ','» في مجتمعي 🌟 دردشة وصوت وكاميرا، كل شيء مجاني، أنشئ حسابًا مجاني وادخل:':'» auf Mujtamaai 🌟 Chat, Sprache und Kamera — alles kostenlos, erstelle ein kostenloses Konto und tritt bei:'});
Object.assign(I18N.tr, {'🎬 تشغيل الفيديو للقادة والمنسقين ومضيف المجموعة فقط':'Videoyu sadece liderler, koordinatörler ve grup sunucusu başlatabilir','فقط بين الأصدقاء':'sadece arkadaşlar arasında','تعال حاول مجتمعي 🌟 مجتمعات ودردشة وصوت وكاميرا، كل شيء مجاني، أنشئ حسابًا مجاني وادخل:':'Mujtamaaiyi dene 🌟 topluluklar, sohbet, ses ve kamera — her şey ücretsiz, ücretsiz hesap oluştur ve katıl:','تعال انضم لمجتمع «':'Şu topluluğa katıl «','» في مجتمعي 🌟 دردشة وصوت وكاميرا، كل شيء مجاني، أنشئ حسابًا مجاني وادخل:':'» Mujtamaai üzerinde 🌟 sohbet, ses ve kamera — her şey ücretsiz, ücretsiz hesap oluştur ve katıl:'});
Object.assign(I18N.en, {"مشاهدة معًا": "Watch together", "أنت تتحكم": "you control", "التحكم للقادة والمنسقين والمضيف": "Leaders, coordinators and the host control playback", "هالفيديو ما بيشتغل هنا": "This video won't play here", "صاحبه مانع تشغيله خارجًا يوتيوب، ليس ذنبك ولا ذنبنا": "Its owner blocked playback outside YouTube — not your fault or ours", "افتحه على يوتيوب": "Open it on YouTube", "حاول رابط آخر": "Try another link", "رابط يوتيوب": "YouTube link", "شغّل للكل": "Play for everyone", "حاول شخص من هدول، بيشتغلوا هنا أكيد:": "Try one of these, they definitely play here:", "رجوع 10 ثواني": "Back 10 seconds", "تشغيل/إيقاف": "Play/pause", "تقديم 10 ثواني": "Forward 10 seconds", "إغلاق المشاهدة": "Close watch party", "مشاهدة تعمل": "watch party live", "بدأت المشاهدة، الكل يرى معك": "Watch party started, everyone sees it with you", "انغلقت المشاهدة": "Watch party closed", "ضع رابط يوتيوب": "Paste a YouTube link", "القادة والمنسقون والمضيف فقط يقدروا يبدّلوا الفيديو": "Only leaders, coordinators and the host can change the video", "موسيقى هادية": "Calm music", "فيلم كرتون قصير": "Short cartoon film", "أول فيديو بيوتيوب": "First video on YouTube", "شلون أفتح مجتمع؟": "How do I create a community?", "شلون أفتح قروب؟": "How do I open a group?", "شلون أطلب مايك؟": "How do I request the mic?", "شلون أبعت هدية؟": "How do I send a gift?", "شلون أصير صديق حدا؟": "How do I become friends with someone?", "شلون أثبّت البرنامج؟": "How do I install the app?", "أنا مساعد البرنامج داخل مجتمعي، أجاوبك بقواعد جاهزة عن البرنامج —": "I am the in-app assistant, answering with ready rules about the app —", "ليس ربط حي مع زين.": "not a live link to Zain.", "اكتب سؤالك للمساعد": "Write your question for the assistant", "متأكد تحذف هالقصة؟": "Delete this story?", "متأكد تشيل صورة الواجهة؟": "Remove the cover photo?", "متأكد تحذف هذا المجتمع وكل منشوراته؟": "Delete this community and all its posts?", "متأكد تحذف هالمنشور؟": "Delete this post?", "تحذف صورة بروفايلك؟": "Delete your profile photo?", "تحظر هالشخص؟ ما عاد يستطيع يراسلك خاص.": "Block this person? They will no longer be able to message you privately.", "متأكد تحذف مجموعة": "Delete the group", "ودردشته؟": "and its chat?", "من المجتمع؟": "from the community?", "من الصوت؟": "from voice?", "ما يستطيع يرجع.": "They cannot come back.", "تشتري إطار": "Buy the frame", "عملة؟ رصيدك": "coins? Your balance is", "انسخ رابط الدعوة، أرسله لأصحابك": "Invitation link copied, send it to your friends", "انسخ الرابط، أرسله لأصحابك": "Link copied, send it to your friends", "صورة الواجهة جاهزة": "Cover photo ready", "انحطت صورة الواجهة": "Cover photo set", "الصورة جاهزة مع المنشور": "Photo ready with your post", "لم نستطع قراءة الصورة، حاول صورة أخرى.": "We couldn't read that photo, try another one.", "انحطت صورة بروفايلك": "Your profile photo is set", "اكتب عنوان أو نص المنشور.": "Write a post title or text.", "اننشر منشورك": "Your post is published", "انقبل طلبك، مايكك مفتوح الآن": "Request accepted, your mic is open now", "صاحب المجموعة رفض طلب الميكروفون هالمرة": "The group host declined the mic request this time", "صاحب المجموعة سحب الميكروفون": "The group host took the mic back", "كتمك المضيف أو المنسق أو القائد": "The host, coordinator or leader muted you", "انفك الكتم عنك": "You have been unmuted", "كتمك المشرف، بانتظار يفك الكتم عنك": "A moderator muted you; wait for them to unmute you", "الكاميرا ما اشتغلت، دخلت صوت فقط": "Camera didn't work, you joined with voice only", "لازم تسمح بالمايك: اضغط «سماح» أو فعّله من إعدادات المتصفح.": "Allow the microphone: tap Allow or enable it in browser settings.", "ما وجدنا ميكروفون بجهازك.": "No microphone found on your device.", "ألغيت طلب الميكروفون.": "Mic request cancelled.", "تثبّت مجتمعي مع تطبيقاتك": "Mujtamaai is installed with your apps", "مجتمعي مثبّت لديك أصلًا": "Mujtamaai is already installed", "ضع اسمك وادخل": "Enter your name and join", "أهلًا بك": "Welcome", "كل شيء مجاني": "everything is free", "ضع اسمك الجديد": "Enter your new name", "أصبح اسمك": "Your name is now", "اكتب اسم المستخدم وكلمة المرور.": "Enter username and password.", "أصبح لديك حساب، أهلًا بك": "You have an account now, welcome", "ضع اسم المجموعة": "Enter the group name", "انفتح مجموعتك": "Your group is open", "انحذف المجموعة.": "Group deleted.", "اكتب شيء بقصتك أو ضع صورة": "Write something in your story or add a photo", "اننشرت قصتك، بتضل ٢٤ ساعة": "Your story is posted, it stays 24 hours", "انحذفت القصة.": "Story deleted.", "انشالت صورة الواجهة.": "Cover photo removed.", "انحفظ تعديل المجتمع": "Community changes saved", "انحظر العضو": "Member banned", "انطرد العضو": "Member kicked", "وصل بلاغك للمالك، شكرًا": "Your report reached the owner, thank you", "اكتب سؤال وخيارين على الأقل، كل خيار بسطر.": "Write a question and at least two options, one per line.", "اننشر الاستطلاع": "Poll published", "انحفظ الويكي": "Wiki saved", "انضممت للمجتمع": "You joined the community", "تركت المجتمع.": "You left the community.", "أصبح مجتمعك جاهز": "Your community is ready", "انحذف المجتمع.": "Community deleted.", "اكتب تعليقك.": "Write your comment.", "انحذف المنشور.": "Post deleted.", "طلعت من المحادثة الصوتية.": "You left the voice chat.", "متصفحك ما يدعم الموقع.": "Your browser does not support location.", "شفنا القريبين منك بمسافة تقريبية فقط": "We found people near you, approximate distance only", "ما عطيت إذن الموقع، عادي — الميزة اختيارية.": "You didn't allow location, that's fine — it's optional.", "انوقفت الميزة وانحذف موقعك التقريبي.": "Feature turned off and your approximate location deleted.", "ما استطعنا نشوف القريبين.": "We couldn't see nearby people.", "اختر شخصًا تهديه": "Choose someone to gift", "انحذفت صورة البروفايل": "Profile photo deleted", "انقطعت المحادثة الصوتية.": "Voice chat disconnected.", "ما استطعنا نوصل المكالمة، حاول اضغط": "We couldn't connect the call, try tapping", "مرة أخرى.": "again.", "انحظرت من المجموعة": "You were banned from the group", "انطردت من الصوت": "You were kicked from voice", "لازم تسمح بالكاميرا: اضغط «سماح» أو فعّلها من إعدادات المتصفح.": "Allow the camera: tap Allow or enable it in browser settings.", "ما وجدنا كاميرا بجهازك.": "No camera found on your device.", "ما استطعنا نشغّل الكاميرا.": "We couldn't start the camera.", "متصفحك ما يدعم المحادثة الصوتية. حاول Safari أو Chrome محدّث.": "Your browser does not support voice chat. Try updated Safari or Chrome.", "متصفحك ما يدعم الكاميرا.": "Your browser does not support the camera.", "أصبح خطأ، حاول مرة أخرى.": "Something went wrong, try again.", "نقطة": "points", "يوم": "day", "منشور": "posts", "مجتمع": "communities"});
Object.assign(I18N.de, {"مشاهدة معًا": "Zusammen schauen", "أنت تتحكم": "du steuerst", "التحكم للقادة والمنسقين والمضيف": "Leiter, Koordinatoren und Host steuern die Wiedergabe", "هالفيديو ما بيشتغل هنا": "Dieses Video spielt hier nicht", "صاحبه مانع تشغيله خارجًا يوتيوب، ليس ذنبك ولا ذنبنا": "Der Inhaber hat die Wiedergabe außerhalb von YouTube blockiert — nicht deine oder unsere Schuld", "افتحه على يوتيوب": "Auf YouTube öffnen", "حاول رابط آخر": "Anderen Link versuchen", "رابط يوتيوب": "YouTube-Link", "شغّل للكل": "Für alle abspielen", "حاول شخص من هدول، بيشتغلوا هنا أكيد:": "Probier eins davon, die spielen hier sicher:", "رجوع 10 ثواني": "10 Sekunden zurück", "تشغيل/إيقاف": "Abspielen/Pause", "تقديم 10 ثواني": "10 Sekunden vor", "إغلاق المشاهدة": "Watchparty schließen", "مشاهدة تعمل": "Watchparty läuft", "بدأت المشاهدة، الكل يرى معك": "Watchparty gestartet, alle schauen mit", "انغلقت المشاهدة": "Watchparty geschlossen", "ضع رابط يوتيوب": "Füge einen YouTube-Link ein", "القادة والمنسقون والمضيف فقط يقدروا يبدّلوا الفيديو": "Nur Leiter, Koordinatoren und Host können das Video wechseln", "موسيقى هادية": "Ruhige Musik", "فيلم كرتون قصير": "Kurzer Trickfilm", "أول فيديو بيوتيوب": "Erstes Video auf YouTube", "شلون أفتح مجتمع؟": "Wie erstelle ich eine Community?", "شلون أفتح قروب؟": "Wie eröffne ich eine Gruppe?", "شلون أطلب مايك؟": "Wie frage ich das Mikrofon an?", "شلون أبعت هدية؟": "Wie sende ich ein Geschenk?", "شلون أصير صديق حدا؟": "Wie werde ich mit jemandem befreundet?", "شلون أثبّت البرنامج؟": "Wie installiere ich die App?", "أنا مساعد البرنامج داخل مجتمعي، أجاوبك بقواعد جاهزة عن البرنامج —": "Ich bin der Assistent in der App und antworte mit fertigen Regeln zur App —", "ليس ربط حي مع زين.": "keine Live-Verbindung zu Zain.", "اكتب سؤالك للمساعد": "Schreib deine Frage an den Assistenten", "متأكد تحذف هالقصة؟": "Diese Story löschen?", "متأكد تشيل صورة الواجهة؟": "Titelbild entfernen?", "متأكد تحذف هذا المجتمع وكل منشوراته؟": "Diese Community und alle Beiträge löschen?", "متأكد تحذف هالمنشور؟": "Diesen Beitrag löschen?", "تحذف صورة بروفايلك؟": "Dein Profilbild löschen?", "تحظر هالشخص؟ ما عاد يستطيع يراسلك خاص.": "Diese Person sperren? Sie kann dir dann nicht mehr privat schreiben.", "متأكد تحذف مجموعة": "Die Gruppe löschen", "ودردشته؟": "und ihren Chat?", "من المجتمع؟": "aus der Community?", "من الصوت؟": "aus dem Sprachchat?", "ما يستطيع يرجع.": "Die Person kann nicht zurückkommen.", "تشتري إطار": "Den Rahmen kaufen", "عملة؟ رصيدك": "Münzen? Dein Guthaben ist", "انسخ رابط الدعوة، أرسله لأصحابك": "Einladungslink kopiert, schick ihn deinen Freunden", "انسخ الرابط، أرسله لأصحابك": "Link kopiert, schick ihn deinen Freunden", "صورة الواجهة جاهزة": "Titelbild bereit", "انحطت صورة الواجهة": "Titelbild gesetzt", "الصورة جاهزة مع المنشور": "Foto bereit für deinen Beitrag", "لم نستطع قراءة الصورة، حاول صورة أخرى.": "Wir konnten das Foto nicht lesen, versuch ein anderes.", "انحطت صورة بروفايلك": "Dein Profilbild ist gesetzt", "اكتب عنوان أو نص المنشور.": "Schreib einen Titel oder Text für den Beitrag.", "اننشر منشورك": "Dein Beitrag ist veröffentlicht", "انقبل طلبك، مايكك مفتوح الآن": "Anfrage angenommen, dein Mikrofon ist jetzt offen", "صاحب المجموعة رفض طلب الميكروفون هالمرة": "Der Gruppenhost hat die Mikrofonanfrage diesmal abgelehnt", "صاحب المجموعة سحب الميكروفون": "Der Gruppenhost hat das Mikrofon entzogen", "كتمك المضيف أو المنسق أو القائد": "Host, Koordinator oder Leiter hat dich stummgeschaltet", "انفك الكتم عنك": "Deine Stummschaltung wurde aufgehoben", "كتمك المشرف، بانتظار يفك الكتم عنك": "Ein Moderator hat dich stummgeschaltet; warte, bis er es aufhebt", "الكاميرا ما اشتغلت، دخلت صوت فقط": "Kamera ging nicht, du bist nur mit Sprache drin", "لازم تسمح بالمايك: اضغط «سماح» أو فعّله من إعدادات المتصفح.": "Erlaube das Mikrofon: tippe auf Zulassen oder aktiviere es in den Browsereinstellungen.", "ما وجدنا ميكروفون بجهازك.": "Kein Mikrofon auf deinem Gerät gefunden.", "ألغيت طلب الميكروفون.": "Mikrofonanfrage abgebrochen.", "تثبّت مجتمعي مع تطبيقاتك": "Mujtamaai ist mit deinen Apps installiert", "مجتمعي مثبّت لديك أصلًا": "Mujtamaai ist schon installiert", "ضع اسمك وادخل": "Gib deinen Namen ein und tritt bei", "أهلًا بك": "Willkommen", "كل شيء مجاني": "alles ist kostenlos", "ضع اسمك الجديد": "Gib deinen neuen Namen ein", "أصبح اسمك": "Dein Name ist jetzt", "اكتب اسم المستخدم وكلمة المرور.": "Gib Benutzername und Passwort ein.", "أصبح لديك حساب، أهلًا بك": "Du hast jetzt ein Konto, willkommen", "ضع اسم المجموعة": "Gib den Gruppennamen ein", "انفتح مجموعتك": "Deine Gruppe ist eröffnet", "انحذف المجموعة.": "Gruppe gelöscht.", "اكتب شيء بقصتك أو ضع صورة": "Schreib etwas in deine Story oder füge ein Foto hinzu", "اننشرت قصتك، بتضل ٢٤ ساعة": "Deine Story ist gepostet, sie bleibt 24 Stunden", "انحذفت القصة.": "Story gelöscht.", "انشالت صورة الواجهة.": "Titelbild entfernt.", "انحفظ تعديل المجتمع": "Community-Änderungen gespeichert", "انحظر العضو": "Mitglied gesperrt", "انطرد العضو": "Mitglied rausgeworfen", "وصل بلاغك للمالك، شكرًا": "Deine Meldung erreichte den Inhaber, danke", "اكتب سؤال وخيارين على الأقل، كل خيار بسطر.": "Schreib eine Frage und mindestens zwei Optionen, eine pro Zeile.", "اننشر الاستطلاع": "Umfrage veröffentlicht", "انحفظ الويكي": "Wiki gespeichert", "انضممت للمجتمع": "Du bist der Community beigetreten", "تركت المجتمع.": "Du hast die Community verlassen.", "أصبح مجتمعك جاهز": "Deine Community ist bereit", "انحذف المجتمع.": "Community gelöscht.", "اكتب تعليقك.": "Schreib deinen Kommentar.", "انحذف المنشور.": "Beitrag gelöscht.", "طلعت من المحادثة الصوتية.": "Du hast den Sprachchat verlassen.", "متصفحك ما يدعم الموقع.": "Dein Browser unterstützt keinen Standort.", "شفنا القريبين منك بمسافة تقريبية فقط": "Wir fanden Leute in deiner Nähe, nur ungefähre Entfernung", "ما عطيت إذن الموقع، عادي — الميزة اختيارية.": "Du hast keinen Standort erlaubt, kein Problem — es ist optional.", "انوقفت الميزة وانحذف موقعك التقريبي.": "Funktion ausgeschaltet und dein ungefährer Standort gelöscht.", "ما استطعنا نشوف القريبين.": "Wir konnten keine Leute in der Nähe sehen.", "اختر شخصًا تهديه": "Wähle jemanden für das Geschenk", "انحذفت صورة البروفايل": "Profilbild gelöscht", "انقطعت المحادثة الصوتية.": "Sprachchat getrennt.", "ما استطعنا نوصل المكالمة، حاول اضغط": "Wir konnten den Anruf nicht verbinden, tippe auf", "مرة أخرى.": "noch einmal.", "انحظرت من المجموعة": "Du wurdest aus der Gruppe gesperrt", "انطردت من الصوت": "Du wurdest aus dem Sprachchat geworfen", "لازم تسمح بالكاميرا: اضغط «سماح» أو فعّلها من إعدادات المتصفح.": "Erlaube die Kamera: tippe auf Zulassen oder aktiviere sie in den Browsereinstellungen.", "ما وجدنا كاميرا بجهازك.": "Keine Kamera auf deinem Gerät gefunden.", "ما استطعنا نشغّل الكاميرا.": "Wir konnten die Kamera nicht starten.", "متصفحك ما يدعم المحادثة الصوتية. حاول Safari أو Chrome محدّث.": "Dein Browser unterstützt keinen Sprachchat. Versuch aktuelles Safari oder Chrome.", "متصفحك ما يدعم الكاميرا.": "Dein Browser unterstützt die Kamera nicht.", "أصبح خطأ، حاول مرة أخرى.": "Etwas ist schiefgelaufen, versuch es noch einmal.", "نقطة": "Punkte", "يوم": "Tag", "منشور": "Beiträge", "مجتمع": "Communities"});
Object.assign(I18N.tr, {"مشاهدة معًا": "Birlikte izle", "أنت تتحكم": "sen kontrol ediyorsun", "التحكم للقادة والمنسقين والمضيف": "Kontrol liderlerde, koordinatörlerde ve ev sahibinde", "هالفيديو ما بيشتغل هنا": "Bu video burada oynamıyor", "صاحبه مانع تشغيله خارجًا يوتيوب، ليس ذنبك ولا ذنبنا": "Sahibi YouTube dışında oynatmayı engellemiş — senin de bizim de suçumuz değil", "افتحه على يوتيوب": "YouTube'da aç", "حاول رابط آخر": "Başka bağlantı dene", "رابط يوتيوب": "YouTube bağlantısı", "شغّل للكل": "Herkes için oynat", "حاول شخص من هدول، بيشتغلوا هنا أكيد:": "Bunlardan birini dene, burada kesin oynarlar:", "رجوع 10 ثواني": "10 saniye geri", "تشغيل/إيقاف": "Oynat/duraklat", "تقديم 10 ثواني": "10 saniye ileri", "إغلاق المشاهدة": "İzlemeyi kapat", "مشاهدة تعمل": "izleme açık", "بدأت المشاهدة، الكل يرى معك": "İzleme başladı, herkes seninle izliyor", "انغلقت المشاهدة": "İzleme kapatıldı", "ضع رابط يوتيوب": "YouTube bağlantısı yapıştır", "القادة والمنسقون والمضيف فقط يقدروا يبدّلوا الفيديو": "Videoyu sadece liderler, koordinatörler ve ev sahibi değiştirebilir", "موسيقى هادية": "Sakin müzik", "فيلم كرتون قصير": "Kısa çizgi film", "أول فيديو بيوتيوب": "YouTube'daki ilk video", "شلون أفتح مجتمع؟": "Nasıl topluluk açarım?", "شلون أفتح قروب؟": "Nasıl grup açarım?", "شلون أطلب مايك؟": "Mikrofonu nasıl isterim?", "شلون أبعت هدية؟": "Nasıl hediye gönderirim?", "شلون أصير صديق حدا؟": "Birisiyle nasıl arkadaş olurum?", "شلون أثبّت البرنامج؟": "Uygulamayı nasıl yüklerim?", "أنا مساعد البرنامج داخل مجتمعي، أجاوبك بقواعد جاهزة عن البرنامج —": "Ben uygulama içi yardımcıyım, hazır kurallarla cevap veririm —", "ليس ربط حي مع زين.": "Zain ile canlı bağlantı değil.", "اكتب سؤالك للمساعد": "Yardımcıya sorunu yaz", "متأكد تحذف هالقصة؟": "Bu hikâye silinsin mi?", "متأكد تشيل صورة الواجهة؟": "Kapak fotoğrafı kaldırılsın mı?", "متأكد تحذف هذا المجتمع وكل منشوراته؟": "Bu topluluk ve tüm gönderileri silinsin mi?", "متأكد تحذف هالمنشور؟": "Bu gönderi silinsin mi?", "تحذف صورة بروفايلك؟": "Profil fotoğrafın silinsin mi?", "تحظر هالشخص؟ ما عاد يستطيع يراسلك خاص.": "Bu kişi engellensin mi? Artık sana özel mesaj atamaz.", "متأكد تحذف مجموعة": "Şu grup silinsin mi:", "ودردشته؟": "ve sohbeti?", "من المجتمع؟": "topluluktan?", "من الصوت؟": "sesten?", "ما يستطيع يرجع.": "Geri gelemez.", "تشتري إطار": "Şu çerçeveyi al:", "عملة؟ رصيدك": "jeton? Bakiyen", "انسخ رابط الدعوة، أرسله لأصحابك": "Davet bağlantısı kopyalandı, arkadaşlarına gönder", "انسخ الرابط، أرسله لأصحابك": "Bağlantı kopyalandı, arkadaşlarına gönder", "صورة الواجهة جاهزة": "Kapak fotoğrafı hazır", "انحطت صورة الواجهة": "Kapak fotoğrafı kondu", "الصورة جاهزة مع المنشور": "Fotoğraf gönderinle hazır", "لم نستطع قراءة الصورة، حاول صورة أخرى.": "Fotoğrafı okuyamadık, başka birini dene.", "انحطت صورة بروفايلك": "Profil fotoğrafın kondu", "اكتب عنوان أو نص المنشور.": "Gönderi başlığı veya metni yaz.", "اننشر منشورك": "Gönderin yayınlandı", "انقبل طلبك، مايكك مفتوح الآن": "İsteğin kabul edildi, mikrofonun şimdi açık", "صاحب المجموعة رفض طلب الميكروفون هالمرة": "Grup ev sahibi mikrofon isteğini bu sefer reddetti", "صاحب المجموعة سحب الميكروفون": "Grup ev sahibi mikrofonu geri aldı", "كتمك المضيف أو المنسق أو القائد": "Ev sahibi, koordinatör veya lider seni sessize aldı", "انفك الكتم عنك": "Sessizin açıldı", "كتمك المشرف، بانتظار يفك الكتم عنك": "Bir yönetici seni sessize aldı; açmasını bekle", "الكاميرا ما اشتغلت، دخلت صوت فقط": "Kamera çalışmadı, sadece sesle girdin", "لازم تسمح بالمايك: اضغط «سماح» أو فعّله من إعدادات المتصفح.": "Mikrofona izin ver: İzin Ver düğmesine dokun veya tarayıcı ayarlarından etkinleştir.", "ما وجدنا ميكروفون بجهازك.": "Cihazında mikrofon bulunamadı.", "ألغيت طلب الميكروفون.": "Mikrofon isteği iptal edildi.", "تثبّت مجتمعي مع تطبيقاتك": "Mujtamaai uygulamalarınla yüklendi", "مجتمعي مثبّت لديك أصلًا": "Mujtamaai zaten yüklü", "ضع اسمك وادخل": "Adını yaz ve gir", "أهلًا بك": "Hoş geldin", "كل شيء مجاني": "her şey ücretsiz", "ضع اسمك الجديد": "Yeni adını yaz", "أصبح اسمك": "Adın artık", "اكتب اسم المستخدم وكلمة المرور.": "Kullanıcı adı ve şifreyi yaz.", "أصبح لديك حساب، أهلًا بك": "Artık hesabın var, hoş geldin", "ضع اسم المجموعة": "Grup adını yaz", "انفتح مجموعتك": "Grubun açıldı", "انحذف المجموعة.": "Grup silindi.", "اكتب شيء بقصتك أو ضع صورة": "Hikâyene bir şey yaz veya fotoğraf ekle", "اننشرت قصتك، بتضل ٢٤ ساعة": "Hikâyen yayınlandı, 24 saat kalır", "انحذفت القصة.": "Hikâye silindi.", "انشالت صورة الواجهة.": "Kapak fotoğrafı kaldırıldı.", "انحفظ تعديل المجتمع": "Topluluk değişiklikleri kaydedildi", "انحظر العضو": "Üye yasaklandı", "انطرد العضو": "Üye atıldı", "وصل بلاغك للمالك، شكرًا": "Bildirimin sahibe ulaştı, teşekkürler", "اكتب سؤال وخيارين على الأقل، كل خيار بسطر.": "Bir soru ve en az iki seçenek yaz, her satıra bir tane.", "اننشر الاستطلاع": "Anket yayınlandı", "انحفظ الويكي": "Viki kaydedildi", "انضممت للمجتمع": "Topluluğa katıldın", "تركت المجتمع.": "Topluluktan ayrıldın.", "أصبح مجتمعك جاهز": "Topluluğun hazır", "انحذف المجتمع.": "Topluluk silindi.", "اكتب تعليقك.": "Yorumunu yaz.", "انحذف المنشور.": "Gönderi silindi.", "طلعت من المحادثة الصوتية.": "Sesli sohbetten ayrıldın.", "متصفحك ما يدعم الموقع.": "Tarayıcın konumu desteklemiyor.", "شفنا القريبين منك بمسافة تقريبية فقط": "Yakınındaki kişileri bulduk, sadece yaklaşık mesafe", "ما عطيت إذن الموقع، عادي — الميزة اختيارية.": "Konuma izin vermedin, sorun değil — isteğe bağlı.", "انوقفت الميزة وانحذف موقعك التقريبي.": "Özellik kapatıldı ve yaklaşık konumun silindi.", "ما استطعنا نشوف القريبين.": "Yakındakileri göremedik.", "اختر شخصًا تهديه": "Hediye verecek birini seç", "انحذفت صورة البروفايل": "Profil fotoğrafı silindi", "انقطعت المحادثة الصوتية.": "Sesli sohbet koptu.", "ما استطعنا نوصل المكالمة، حاول اضغط": "Aramayı bağlayamadık, şuna dokunmayı dene:", "مرة أخرى.": "tekrar.", "انحظرت من المجموعة": "Gruptan yasaklandın", "انطردت من الصوت": "Sesten atıldın", "لازم تسمح بالكاميرا: اضغط «سماح» أو فعّلها من إعدادات المتصفح.": "Kameraya izin ver: İzin Ver düğmesine dokun veya tarayıcı ayarlarından etkinleştir.", "ما وجدنا كاميرا بجهازك.": "Cihazında kamera bulunamadı.", "ما استطعنا نشغّل الكاميرا.": "Kamerayı başlatamadık.", "متصفحك ما يدعم المحادثة الصوتية. حاول Safari أو Chrome محدّث.": "Tarayıcın sesli sohbeti desteklemiyor. Güncel Safari veya Chrome dene.", "متصفحك ما يدعم الكاميرا.": "Tarayıcın kamerayı desteklemiyor.", "أصبح خطأ، حاول مرة أخرى.": "Bir hata oldu, tekrar dene.", "نقطة": "puan", "يوم": "gün", "منشور": "gönderi", "مجتمع": "topluluk"});
Object.assign(I18N.en, {'تطرد':'Kick','تحظر':'Ban'});
Object.assign(I18N.de, {'تطرد':'Rauswerfen','تحظر':'Sperren'});
Object.assign(I18N.tr, {'تطرد':'At','تحظر':'Yasakla'});
Object.assign(I18N.en, {'اختر صورة أو GIF متحركة':'Choose a photo or animated GIF','صورة واجهة أو GIF':'Cover photo or GIF','ضع صورة واجهة أو GIF':'Add a cover photo or GIF','أزل صورة الواجهة':'Remove cover photo','الصورة المتحركة كبيرة، اختر GIF أصغر من 600 كيلوبايت تقريبًا حتى تبقى خفيفة.':'That animated image is too big — choose a GIF under about 600 KB so it stays light.'});
Object.assign(I18N.en, {"كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة 🎁🖼️💬🎨": "Everything is free except gifts, frames, bubbles and animated stickers 🎁🖼️💬🎨", "🎨 ملصقات متحركة": "🎨 Animated stickers", "ملصقات جاهزة تُشترى بالعملات وتبقى لديك للأبد، وترسلها كبيرة ومتحركة في المحادثات من زر 🎁 بجانب خانة الكتابة، قسم الملصقات.": "Ready stickers you buy with coins and keep forever, sent big and animated in chats from the 🎨 button by the writing box.", "🎨 اصنع ملصقك الخاص": "🎨 Make your own sticker", "🎨 ملصقاتي الخاصة — ضغطة واحدة وتُرسل": "🎨 My own stickers — one tap to send", "✨ ملصقات جاهزة متحركة": "✨ Ready animated stickers", "ملصقي ✅": "Mine ✅", "لديك ✅ ابعثه": "You have it ✅ send it", "لديك ✅": "You have it ✅", "🎨 ميزة الصناعة لديك: اصنع ملصقاتك الخاصة من «👤 ملفي» بلا دفع كل مرة.": "🎨 You have the maker feature: make your own stickers from My profile, no paying each time.", "🎨 تريد تصنع ملصقاتك الخاصة من صورك؟ اشترِ ميزة صناعة الملصقات مرة واحدة وبعدها الصناعة مجانية.": "🎨 Want to make your own stickers from your photos? Buy the sticker-maker feature once, then making is free.", "اسم الملصق": "Sticker name", "الحركة": "Animation", "🎨 اصنع ملصقي": "🎨 Make my sticker", "📷 اختر صورة أو GIF": "📷 Choose a photo or GIF", "✅ الصورة جاهزة": "✅ Photo ready", "🗑️ احذف": "🗑️ Delete", "🚫 المحظورون": "🚫 Banned members", "محظور من المجموعة": "Banned from the group", "محظور من المجتمع": "Banned from the community", "🔓 فك الحظر": "🔓 Unban", "انفك الحظر عن": "Unbanned"});
Object.assign(I18N.de, {"كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة 🎁🖼️💬🎨": "Alles kostenlos außer Geschenken, Rahmen, Blasen und animierten Stickern 🎁🖼️💬🎨", "🎨 ملصقات متحركة": "🎨 Animierte Sticker", "ملصقات جاهزة تُشترى بالعملات وتبقى لديك للأبد، وترسلها كبيرة ومتحركة في المحادثات من زر 🎁 بجانب خانة الكتابة، قسم الملصقات.": "Fertige Sticker, die du mit Münzen kaufst und für immer behältst, groß und animiert in Chats über den 🎨-Knopf neben dem Schreibfeld.", "🎨 اصنع ملصقك الخاص": "🎨 Erstelle deinen eigenen Sticker", "🎨 ملصقاتي الخاصة — ضغطة واحدة وتُرسل": "🎨 Meine eigenen Sticker — ein Tipp zum Senden", "✨ ملصقات جاهزة متحركة": "✨ Fertige animierte Sticker", "ملصقي ✅": "Meiner ✅", "لديك ✅ ابعثه": "Du hast ihn ✅ sende ihn", "لديك ✅": "Du hast ihn ✅", "🎨 ميزة الصناعة لديك: اصنع ملصقاتك الخاصة من «👤 ملفي» بلا دفع كل مرة.": "🎨 Du hast die Maker-Funktion: Erstelle deine eigenen Sticker in deinem Profil, ohne jedes Mal zu zahlen.", "🎨 تريد تصنع ملصقاتك الخاصة من صورك؟ اشترِ ميزة صناعة الملصقات مرة واحدة وبعدها الصناعة مجانية.": "🎨 Willst du eigene Sticker aus deinen Fotos machen? Kaufe die Sticker-Maker-Funktion einmal, danach ist Erstellen kostenlos.", "اسم الملصق": "Stickername", "الحركة": "Animation", "🎨 اصنع ملصقي": "🎨 Meinen Sticker erstellen", "📷 اختر صورة أو GIF": "📷 Foto oder GIF wählen", "✅ الصورة جاهزة": "✅ Foto bereit", "🗑️ احذف": "🗑️ Löschen", "🚫 المحظورون": "🚫 Gesperrte Mitglieder", "محظور من المجموعة": "Aus der Gruppe gesperrt", "محظور من المجتمع": "Aus der Community gesperrt", "🔓 فك الحظر": "🔓 Entsperren", "انفك الحظر عن": "Entsperrt:"});
Object.assign(I18N.tr, {"كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة 🎁🖼️💬🎨": "Hediyeler, çerçeveler, baloncuklar ve hareketli çıkartmalar dışında her şey ücretsiz 🎁🖼️💬🎨", "🎨 ملصقات متحركة": "🎨 Hareketli çıkartmalar", "ملصقات جاهزة تُشترى بالعملات وتبقى لديك للأبد، وترسلها كبيرة ومتحركة في المحادثات من زر 🎁 بجانب خانة الكتابة، قسم الملصقات.": "Jetonla alıp sonsuza dek sende kalan hazır çıkartmalar; yazı kutusunun yanındaki 🎨 düğmesiyle sohbetlerde büyük ve hareketli gönderilir.", "🎨 اصنع ملصقك الخاص": "🎨 Kendi çıkartmanı yap", "🎨 ملصقاتي الخاصة — ضغطة واحدة وتُرسل": "🎨 Kendi çıkartmalarım — tek dokunuşla gönder", "✨ ملصقات جاهزة متحركة": "✨ Hazır hareketli çıkartmalar", "ملصقي ✅": "Benim ✅", "لديك ✅ ابعثه": "Sende var ✅ gönder", "لديك ✅": "Sende var ✅", "🎨 ميزة الصناعة لديك: اصنع ملصقاتك الخاصة من «👤 ملفي» بلا دفع كل مرة.": "🎨 Yapım özelliği sende: Kendi çıkartmalarını profilinden her seferinde ödemeden yap.", "🎨 تريد تصنع ملصقاتك الخاصة من صورك؟ اشترِ ميزة صناعة الملصقات مرة واحدة وبعدها الصناعة مجانية.": "🎨 Fotoğraflarından kendi çıkartmalarını yapmak ister misin? Çıkartma yapım özelliğini bir kez al, sonra yapmak ücretsiz.", "اسم الملصق": "Çıkartma adı", "الحركة": "Hareket", "🎨 اصنع ملصقي": "🎨 Çıkartmamı yap", "📷 اختر صورة أو GIF": "📷 Fotoğraf veya GIF seç", "✅ الصورة جاهزة": "✅ Fotoğraf hazır", "🗑️ احذف": "🗑️ Sil", "🚫 المحظورون": "🚫 Yasaklı üyeler", "محظور من المجموعة": "Gruptan yasaklı", "محظور من المجتمع": "Topluluktan yasaklı", "🔓 فك الحظر": "🔓 Yasağı kaldır", "انفك الحظر عن": "Yasağı kaldırıldı:"});
Object.assign(I18N.de, {'اختر صورة أو GIF متحركة':'Foto oder animiertes GIF wählen','صورة واجهة أو GIF':'Titelbild oder GIF','ضع صورة واجهة أو GIF':'Titelbild oder GIF hinzufügen','أزل صورة الواجهة':'Titelbild entfernen','الصورة المتحركة كبيرة، اختر GIF أصغر من 600 كيلوبايت تقريبًا حتى تبقى خفيفة.':'Das animierte Bild ist zu groß — wähle ein GIF unter ca. 600 KB, damit es leicht bleibt.'});
Object.assign(I18N.tr, {'اختر صورة أو GIF متحركة':'Fotoğraf veya hareketli GIF seç','صورة واجهة أو GIF':'Kapak fotoğrafı veya GIF','ضع صورة واجهة أو GIF':'Kapak fotoğrafı veya GIF ekle','أزل صورة الواجهة':'Kapak fotoğrafını kaldır','الصورة المتحركة كبيرة، اختر GIF أصغر من 600 كيلوبايت تقريبًا حتى تبقى خفيفة.':'Hareketli görsel çok büyük — hafif kalması için yaklaşık 600 KB altı bir GIF seç.'});
Object.assign(I18N.en, {'عيّنه مضيف':'Make host','إزالة مضيف':'Remove host','المضيفون':'Hosts','أصبح مضيف المجموعة':'is now a group host','انشالت مضيفيته':'host removed'});
Object.assign(I18N.de, {'عيّنه مضيف':'Zum Host machen','إزالة مضيف':'Host entfernen','المضيفون':'Hosts','أصبح مضيف المجموعة':'ist jetzt Gruppen-Host','انشالت مضيفيته':'Host entfernt'});
Object.assign(I18N.tr, {'عيّنه مضيف':'Ev sahibi yap','إزالة مضيف':'Ev sahipliğini kaldır','المضيفون':'Ev sahipleri','أصبح مضيف المجموعة':'artık grup ev sahibi','انشالت مضيفيته':'ev sahipliği kaldırıldı'});
Object.assign(I18N.en, {'اكتب اسم أغنية أو أي شيء':'Type a song name or anything','ابحث':'Search','نبحث':'Searching','ما وجدنا شي، حاول كلمات أخرى':'Nothing found, try other words','اكتب اسم الأغنية أو أي شيء تريده':'Type the song name or anything you want','حاول أغنية أخرى':'Try another song','هداياك مجانًا كمالك':'Your gifts are free as owner','مجانًا':'free','تستطيع إهداء أي شخص في المجموعة مجانًا، حتى الزائر باسمه':'You can gift anyone in the group for free, even a guest by name'});
Object.assign(I18N.de, {'اكتب اسم أغنية أو أي شيء':'Songname oder irgendetwas eingeben','ابحث':'Suchen','نبحث':'Suche läuft','ما وجدنا شي، حاول كلمات أخرى':'Nichts gefunden, versuch andere Wörter','اكتب اسم الأغنية أو أي شيء تريده':'Gib den Songnamen oder irgendetwas ein','حاول أغنية أخرى':'Anderen Song versuchen','هداياك مجانًا كمالك':'Deine Geschenke sind als Inhaber kostenlos','مجانًا':'kostenlos','تستطيع إهداء أي شخص في المجموعة مجانًا، حتى الزائر باسمه':'Du kannst jedem in der Gruppe kostenlos schenken, auch einem Gast'});
Object.assign(I18N.tr, {'اكتب اسم أغنية أو أي شيء':'Şarkı adı veya herhangi bir şey yaz','ابحث':'Ara','نبحث':'Aranıyor','ما وجدنا شي، حاول كلمات أخرى':'Bir şey bulunamadı, başka kelimeler dene','اكتب اسم الأغنية أو أي شيء تريده':'Şarkı adını veya istediğin herhangi bir şeyi yaz','حاول أغنية أخرى':'Başka şarkı dene','هداياك مجانًا كمالك':'Sahip olarak hediyelerin ücretsiz','مجانًا':'ücretsiz','تستطيع إهداء أي شخص في المجموعة مجانًا، حتى الزائر باسمه':'Gruptaki herkese ücretsiz hediye verebilirsin, misafire bile'});
Object.assign(I18N.en, {'رش أموال ورقية':'Paper money shower','بوسة':'Kiss','كيس أموال':'Money bag','سفينة':'Ship','يخت':'Yacht','طيارة':'Plane','أخطبوط':'Octopus','فراشة':'Butterfly','نسر':'Eagle','نمر':'Tiger','طاووس':'Peacock','وردة حمراء':'Red rose','كركديه':'Hibiscus','كرز':'Cherries','كأس بيرة':'Beer mug','كأس ويسكي':'Whiskey glass','سكوتر':'Scooter','ظرف':'Envelope','رسالة حب':'Love letter','قلب ناري':'Heart on fire','قلب يتعافى':'Mending heart','قلب مكسور':'Broken heart','قلب هدية':'Gift heart','قلب باليدين':'Heart hands','عضّة شفة':'Lip bite','فم':'Mouth','بوسة وردية':'Pink kiss','حضن':'Hug','عروس':'Bride','عريس':'Groom','تنين':'Dragon','سيارة':'Car','حوت':'Whale','أسد':'Lion','متحركة ✨':'Animated ✨','هدية كبيرة متحركة على الشاشة':'Big animated gift across the screen','وردة':'Rose bouquet','قهوة':'Coffee','نجمة':'Star','تاج':'Crown','صاروخ':'Rocket','أرسل الهدية لـ':'Send the gift to','عملة':'coins','مجانًا':'Free'});
Object.assign(I18N.de, {'رش أموال ورقية':'Geldscheinregen','بوسة':'Kuss','كيس أموال':'Geldsack','سفينة':'Schiff','يخت':'Yacht','طيارة':'Flugzeug','أخطبوط':'Oktopus','فراشة':'Schmetterling','نسر':'Adler','نمر':'Tiger','طاووس':'Pfau','وردة حمراء':'Rote Rose','كركديه':'Hibiskus','كرز':'Kirschen','كأس بيرة':'Bierkrug','كأس ويسكي':'Whiskyglas','سكوتر':'Roller','ظرف':'Briefumschlag','رسالة حب':'Liebesbrief','قلب ناري':'Brennendes Herz','قلب يتعافى':'Heilendes Herz','قلب مكسور':'Gebrochenes Herz','قلب هدية':'Geschenkherz','قلب باليدين':'Herzhände','عضّة شفة':'Lippenbiss','فم':'Mund','بوسة وردية':'Rosa Kuss','حضن':'Umarmung','عروس':'Braut','عريس':'Bräutigam','تنين':'Drache','سيارة':'Auto','حوت':'Wal','أسد':'Löwe','متحركة ✨':'Animiert ✨','هدية كبيرة متحركة على الشاشة':'Großes animiertes Geschenk über den Bildschirm','وردة':'Rosenstrauß','قهوة':'Kaffee','نجمة':'Stern','تاج':'Krone','صاروخ':'Rakete','أرسل الهدية لـ':'Geschenk senden an','عملة':'Münzen','مجانًا':'Kostenlos'});
Object.assign(I18N.tr, {'رش أموال ورقية':'Kağıt para yağmuru','بوسة':'Öpücük','كيس أموال':'Para kesesi','سفينة':'Gemi','يخت':'Yat','طيارة':'Uçak','أخطبوط':'Ahtapot','فراشة':'Kelebek','نسر':'Kartal','نمر':'Kaplan','طاووس':'Tavus kuşu','وردة حمراء':'Kırmızı gül','كركديه':'Hibiskus','كرز':'Kiraz','كأس بيرة':'Bira kupası','كأس ويسكي':'Viski bardağı','سكوتر':'Scooter','ظرف':'Zarf','رسالة حب':'Aşk mektubu','قلب ناري':'Alevli kalp','قلب يتعافى':'İyileşen kalp','قلب مكسور':'Kırık kalp','قلب هدية':'Hediye kalp','قلب باليدين':'Kalp eller','عضّة شفة':'Dudak ısırma','فم':'Ağız','بوسة وردية':'Pembe öpücük','حضن':'Sarılma','عروس':'Gelin','عريس':'Damat','تنين':'Ejderha','سيارة':'Araba','حوت':'Balina','أسد':'Aslan','متحركة ✨':'Hareketli ✨','هدية كبيرة متحركة على الشاشة':'Ekranda büyük hareketli hediye','وردة':'Gül buketi','قهوة':'Kahve','نجمة':'Yıldız','تاج':'Taç','صاروخ':'Roket','أرسل الهدية لـ':'Hediyeyi gönder','عملة':'jeton','مجانًا':'Ücretsiz'});
Object.assign(I18N.en, {'مجتمعك':'Your community','أربعة أربعة يتبدلوا لحالهم حسب تفاعل المجتمع':'Shown four at a time, rotating automatically by community activity','ومجتمعك والذي منضم لهم يضلوا يبينولك':'and your communities always show for you'});
Object.assign(I18N.en, {'🛟 غرفة المساعدة':'🛟 Help room','ليان':'Layan','🟢 متصل الآن الآن':'🟢 Online now','مساعدة البرنامج الذكية، ليس شخص حقيقي':'The app smart assistant, not a real person','🛟 الشكاوي':'🛟 Complaints','✅ انحلت':'✅ Resolved','📨 ارفع شكواي للمالك':'📨 Send my complaint to the owner','لدي مشكلة بالدخول':'I have a login problem','الصوت لا يعمل':'Voice is not working','اشتريت ولم يصلني':'I paid and received nothing','انحظرت':'I was banned','تحدث مع ليان…':'Talk to Layan…','🎁 اطلب هدية من ليان':'🎁 Ask Layan for a gift','💬 راسل ليان خاص':'💬 Message Layan privately','🎁 هدايا ليان إليك':'🎁 Layan gifts to you','💬 كلم ليان':'💬 Talk to Layan'});
Object.assign(I18N.de, {'🛟 غرفة المساعدة':'🛟 Hilferaum','ليان':'Layan','🟢 متصل الآن الآن':'🟢 Jetzt online','مساعدة البرنامج الذكية، ليس شخص حقيقي':'Die smarte App-Assistentin, keine echte Person','🛟 الشكاوي':'🛟 Beschwerden','✅ انحلت':'✅ Gelöst','📨 ارفع شكواي للمالك':'📨 Beschwerde an den Inhaber','لدي مشكلة بالدخول':'Ich habe ein Login-Problem','الصوت لا يعمل':'Der Ton funktioniert nicht','اشتريت ولم يصلني':'Bezahlt, nichts erhalten','انحظرت':'Ich wurde gesperrt','تحدث مع ليان…':'Sprich mit Layan…','🎁 اطلب هدية من ليان':'🎁 Geschenk von Layan','💬 راسل ليان خاص':'💬 Layan privat schreiben','🎁 هدايا ليان إليك':'🎁 Layans Geschenke an dich','💬 كلم ليان':'💬 Mit Layan sprechen'});
Object.assign(I18N.tr, {'🛟 غرفة المساعدة':'🛟 Yardım odası','ليان':'Layan','🟢 متصل الآن الآن':'🟢 Şu an çevrimiçi','مساعدة البرنامج الذكية، ليس شخص حقيقي':'Uygulamanın akıllı asistanı, gerçek bir kişi değil','🛟 الشكاوي':'🛟 Şikayetler','✅ انحلت':'✅ Çözüldü','📨 ارفع شكواي للمالك':'📨 Şikayetimi sahibe gönder','لدي مشكلة بالدخول':'Giriş sorunum var','الصوت لا يعمل':'Ses çalışmıyor','اشتريت ولم يصلني':'Ödedim, gelmedi','انحظرت':'Yasaklandım','تحدث مع ليان…':'Layan ile konuş…','🎁 اطلب هدية من ليان':'🎁 Layan’dan hediye iste','💬 راسل ليان خاص':'💬 Layan’a özel yaz','🎁 هدايا ليان إليك':'🎁 Layan’ın hediyeleri','💬 كلم ليان':'💬 Layan ile konuş'});
Object.assign(I18N.en, {'متصل الآن في المجموعة':'Online in the group','لا يوجد أحد متصل الآن الآن':'Nobody is online right now','متصل الآن':'Online'});
Object.assign(I18N.de, {'متصل الآن في المجموعة':'Online in der Gruppe','لا يوجد أحد متصل الآن الآن':'Gerade ist niemand online','متصل الآن':'Online'});
Object.assign(I18N.tr, {'متصل الآن في المجموعة':'Grupta çevrimiçi','لا يوجد أحد متصل الآن الآن':'Şu an kimse çevrimiçi değil','متصل الآن':'Çevrimiçi'});
Object.assign(I18N.en, {'الأعضاء متصل الآن الآن':'Members online now','ليان أونلاين، لا يوجد أعضاء ثانيين الآن':'Layan is online, no other members right now','⏸️ موقوفة من صاحب المنصة':'⏸️ Paused by the platform owner','✨ صلاحيات ليان':'✨ Layan permissions','⏸️ وقّف صلاحيات ليان':'⏸️ Pause Layan permissions','▶️ أعد صلاحيات ليان':'▶️ Restore Layan permissions'});
Object.assign(I18N.de, {'الأعضاء متصل الآن الآن':'Mitglieder jetzt online','ليان أونلاين، لا يوجد أعضاء ثانيين الآن':'Layan ist online, sonst ist gerade niemand da','⏸️ موقوفة من صاحب المنصة':'⏸️ Vom Inhaber pausiert','✨ صلاحيات ليان':'✨ Layans Berechtigungen','⏸️ وقّف صلاحيات ليان':'⏸️ Layans Berechtigungen pausieren','▶️ أعد صلاحيات ليان':'▶️ Layans Berechtigungen zurück'});
Object.assign(I18N.tr, {'الأعضاء متصل الآن الآن':'Şu an çevrimiçi üyeler','ليان أونلاين، لا يوجد أعضاء ثانيين الآن':'Layan çevrimiçi, başka üye yok','⏸️ موقوفة من صاحب المنصة':'⏸️ Sahip tarafından durduruldu','✨ صلاحيات ليان':'✨ Layan yetkileri','⏸️ وقّف صلاحيات ليان':'⏸️ Layan yetkilerini durdur','▶️ أعد صلاحيات ليان':'▶️ Layan yetkilerini geri getir'});
Object.assign(I18N.de, {'مجتمعك':'Deine Community','أربعة أربعة يتبدلوا لحالهم حسب تفاعل المجتمع':'Vier auf einmal, wechseln automatisch nach Community-Aktivität','ومجتمعك والذي منضم لهم يضلوا يبينولك':'und deine Communities werden dir immer gezeigt'});
Object.assign(I18N.tr, {'مجتمعك':'Topluluğun','أربعة أربعة يتبدلوا لحالهم حسب تفاعل المجتمع':'Dörder dörder, topluluk etkileşimine göre otomatik değişir','ومجتمعك والذي منضم لهم يضلوا يبينولك':'ve toplulukların sana hep görünür'});
Object.assign(I18N.en, {'مشرف عام':'Global moderator','عيّنه مشرف عام':'Make global moderator','إزالة الإشراف العام':'Remove global moderator','المشرفون العامون':'Global moderators','صلاحياته بكل المجتمعات والمجموعات':'Powers in all communities and groups','أصبح مشرف عام':'is now a global moderator','انشال الإشراف العام':'global moderator removed'});
Object.assign(I18N.de, {'مشرف عام':'Globaler Moderator','عيّنه مشرف عام':'Zum globalen Moderator machen','إزالة الإشراف العام':'Globalen Moderator entfernen','المشرفون العامون':'Globale Moderatoren','صلاحياته بكل المجتمعات والمجموعات':'Rechte in allen Communities und Gruppen','أصبح مشرف عام':'ist jetzt globaler Moderator','انشال الإشراف العام':'globaler Moderator entfernt'});
Object.assign(I18N.tr, {'مشرف عام':'Genel moderatör','عيّنه مشرف عام':'Genel moderatör yap','إزالة الإشراف العام':'Genel moderatörlüğü kaldır','المشرفون العامون':'Genel moderatörler','صلاحياته بكل المجتمعات والمجموعات':'Tüm topluluk ve gruplarda yetkili','أصبح مشرف عام':'artık genel moderatör','انشال الإشراف العام':'genel moderatörlük kaldırıldı'});
Object.assign(I18N.en, {'مجموعات نشطة ومتفاعلة':'Active, lively groups','مشاهدة تعمل':'Watch party on','متفاعل':'Lively','لا يوجد مجموعات بعد نشطة هسه، ادخل مجتمع وافتح مجموعة وحرّكه':'No active groups yet — join a community, open a group and get it moving','ادخل المجموعة':'Enter group'});
Object.assign(I18N.de, {'مجموعات نشطة ومتفاعلة':'Aktive Gruppen','مشاهدة تعمل':'Watch-Party läuft','متفاعل':'Aktiv','لا يوجد مجموعات بعد نشطة هسه، ادخل مجتمع وافتح مجموعة وحرّكه':'Noch keine aktiven Gruppen — tritt einer Community bei, öffne eine Gruppe und bring sie in Schwung','ادخل المجموعة':'Gruppe betreten'});
Object.assign(I18N.tr, {'مجموعات نشطة ومتفاعلة':'Aktif gruplar','مشاهدة تعمل':'Birlikte izleme açık','متفاعل':'Aktif','لا يوجد مجموعات بعد نشطة هسه، ادخل مجتمع وافتح مجموعة وحرّكه':'Henüz aktif grup yok — bir topluluğa katıl, grup aç ve hareketlendir','ادخل المجموعة':'Gruba gir'});
Object.assign(I18N.en, {'أمسيات جاية':'Upcoming evenings','مسابقة الأسبوع':'Weekly contest','مجتمع الأسبوع':'Community of the week','ذكّرني':'Remind me','بنذكّرك':'Reminder on','ترجم':'Translate','إخفاء الترجمة':'Hide translation','رابط دعوتك':'Your invite link','شارات الإنجاز':'Achievement badges','حققتها':'Earned','جدوِل أمسية':'Schedule evening','انسخ':'Copy','شارك':'Share','تبدأ بعد':'Starts in','دقيقة':'min','ساعة':'h'});
Object.assign(I18N.de, {'أمسيات جاية':'Kommende Abende','مسابقة الأسبوع':'Wochenwettbewerb','مجتمع الأسبوع':'Community der Woche','ذكّرني':'Erinnere mich','بنذكّرك':'Erinnerung an','ترجم':'Übersetzen','إخفاء الترجمة':'Übersetzung ausblenden','رابط دعوتك':'Dein Einladungslink','شارات الإنجاز':'Abzeichen','حققتها':'Erreicht','جدوِل أمسية':'Abend planen','انسخ':'Kopieren','شارك':'Teilen','تبدأ بعد':'Beginnt in','دقيقة':'Min.','ساعة':'Std.'});
Object.assign(I18N.tr, {'أمسيات جاية':'Yaklaşan akşamlar','مسابقة الأسبوع':'Haftanın yarışması','مجتمع الأسبوع':'Haftanın topluluğu','ذكّرني':'Hatırlat','بنذكّرك':'Hatırlatma açık','ترجم':'Çevir','إخفاء الترجمة':'Çeviriyi gizle','رابط دعوتك':'Davet bağlantın','شارات الإنجاز':'Başarı rozetleri','حققتها':'Kazandın','جدوِل أمسية':'Akşam planla','انسخ':'Kopyala','شارك':'Paylaş','تبدأ بعد':'Başlamasına','دقيقة':'dk','ساعة':'sa'});
Object.assign(I18N.en, {'رسائل أقدم':'Older messages','بداية المحادثة':'Start of conversation','نحمّل الأقدم':'Loading older messages','جاري تحميل الدردشة':'Loading chat','جاري فتح المراسلة الخاصة':'Opening private chat','ثبّت «مجتمعي» مع تطبيقاتك':'Install Mujtamaai with your apps','افتح هالرابط بمتصفح':'Open this link in','اضغط زر':'Tap the','المشاركة':'Share','اختار':'Choose','إضافة إلى الشاشة الرئيسية':'Add to Home Screen','اضغط':'Tap','إضافة':'Add','بيصير أيقونة مع تطبيقاتك':'It becomes an icon with your apps','اضغط زر التثبيت فوق، وإذا ما طلع: قائمة ⋮ ←':'Tap the install button above; if it does not appear: menu ⋮ →','تثبيت التطبيق':'Install app','أو':'or','تمام، فهمت':'OK, got it'});
Object.assign(I18N.de, {'رسائل أقدم':'Ältere Nachrichten','بداية المحادثة':'Anfang des Chats','نحمّل الأقدم':'Ältere Nachrichten werden geladen','جاري تحميل الدردشة':'Chat wird geladen','جاري فتح المراسلة الخاصة':'Privater Chat wird geöffnet','ثبّت «مجتمعي» مع تطبيقاتك':'Mujtamaai mit deinen Apps installieren','افتح هالرابط بمتصفح':'Öffne diesen Link in','اضغط زر':'Tippe auf','المشاركة':'Teilen','اختار':'Wähle','إضافة إلى الشاشة الرئيسية':'Zum Home-Bildschirm hinzufügen','اضغط':'Tippe auf','إضافة':'Hinzufügen','بيصير أيقونة مع تطبيقاتك':'Es wird ein Symbol bei deinen Apps','اضغط زر التثبيت فوق، وإذا ما طلع: قائمة ⋮ ←':'Tippe oben auf Installieren; falls es fehlt: Menü ⋮ →','تثبيت التطبيق':'App installieren','أو':'oder','تمام، فهمت':'OK, verstanden'});
Object.assign(I18N.tr, {'رسائل أقدم':'Daha eski mesajlar','بداية المحادثة':'Sohbetin başlangıcı','نحمّل الأقدم':'Eski mesajlar yükleniyor','جاري تحميل الدردشة':'Sohbet yükleniyor','جاري فتح المراسلة الخاصة':'Özel sohbet açılıyor','ثبّت «مجتمعي» مع تطبيقاتك':'Mujtamaaiyi uygulamalarınla kur','افتح هالرابط بمتصفح':'Bu bağlantıyı şurada aç:','اضغط زر':'Şuna dokun:','المشاركة':'Paylaş','اختار':'Seç','إضافة إلى الشاشة الرئيسية':'Ana Ekrana Ekle','اضغط':'Dokun:','إضافة':'Ekle','بيصير أيقونة مع تطبيقاتك':'Uygulamalarının arasında simge olur','اضغط زر التثبيت فوق، وإذا ما طلع: قائمة ⋮ ←':'Yukarıdaki kur düğmesine dokun; görünmezse menü ⋮ →','تثبيت التطبيق':'Uygulamayı kur','أو':'veya','تمام، فهمت':'Tamam, anladım'});
const LANGS = ['ar', 'en', 'de', 'tr'];
let lang = 'ar';
try {
  const urlLang = new URLSearchParams(location.search).get('lang');
  if (LANGS.includes(urlLang)) {
    lang = urlLang;
    try { localStorage.setItem('majtamaiLang', lang); } catch (e) {}
  }
  const savedLang = LANGS.includes(urlLang) ? null : localStorage.getItem('majtamaiLang');
  if (LANGS.includes(savedLang)) lang = savedLang;
  else if (!LANGS.includes(urlLang)) {
    const navLang = String(navigator.language || 'ar').slice(0, 2).toLowerCase();
    lang = LANGS.includes(navLang) ? navLang : 'en';
  }
} catch (e) { lang = 'ar'; }
/* 🔗 رابط دعوة صديق ?ref=@handle: ينحفظ حتى يسجل حساب جديد */
try {
  const refParam = new URLSearchParams(location.search).get('ref');
  if (refParam && /^@?[a-z0-9][a-z0-9_.]{2,23}$/i.test(refParam.trim())) {
    localStorage.setItem('majtamaiRef', refParam.trim().replace(/^@+/, '').toLowerCase());
  }
} catch (e) {}
const I18N_KEYS = {};
for (const l of ['en', 'de', 'tr']) {
  I18N_KEYS[l] = Object.keys(I18N[l]).sort((a, b) => b.length - a.length);
}
const I18N_PATTERNS = {
  en: [[/قبل (\d+) دقيقة/g, '$1 min ago'], [/قبل (\d+) ساعة/g, '$1 h ago'],
    [/قبل (\d+) يوم/g, '$1 d ago'], [/(\d+) في الصوت الآن/g, '$1 in voice now'],
    [/(\d+) في الصوت/g, '$1 in voice'], [/(\d+) عضو/g, '$1 members'],
    [/(\d+) منشور/g, '$1 posts'], [/(\d+) نقطة/g, '$1 points'],
    [/مستوى (\d+)/g, 'Level $1'], [/(\d+) عملة/g, '$1 coins'],
    [/(\d+) استطلاع/g, '$1 polls'], [/(\d+) صوت/g, '$1 votes'],
    [/(\d+) يوم متتالي/g, '$1 day streak'], [/(\d+) يوم/g, '$1 days']],
  de: [[/قبل (\d+) دقيقة/g, 'vor $1 Min.'], [/قبل (\d+) ساعة/g, 'vor $1 Std.'],
    [/قبل (\d+) يوم/g, 'vor $1 Tagen'], [/(\d+) في الصوت الآن/g, '$1 jetzt im Sprachchat'],
    [/(\d+) في الصوت/g, '$1 im Sprachchat'], [/(\d+) عضو/g, '$1 Mitglieder'],
    [/(\d+) منشور/g, '$1 Beiträge'], [/(\d+) نقطة/g, '$1 Punkte'],
    [/مستوى (\d+)/g, 'Level $1'], [/(\d+) عملة/g, '$1 Münzen'],
    [/(\d+) استطلاع/g, '$1 Umfragen'], [/(\d+) صوت/g, '$1 Stimmen'],
    [/(\d+) يوم متتالي/g, '$1 Tage Serie'], [/(\d+) يوم/g, '$1 Tage']],
  tr: [[/قبل (\d+) دقيقة/g, '$1 dk önce'], [/قبل (\d+) ساعة/g, '$1 sa önce'],
    [/قبل (\d+) يوم/g, '$1 gün önce'], [/(\d+) في الصوت الآن/g, '$1 kişi şimdi seste'],
    [/(\d+) في الصوت/g, '$1 kişi seste'], [/(\d+) عضو/g, '$1 üye'],
    [/(\d+) منشور/g, '$1 gönderi'], [/(\d+) نقطة/g, '$1 puan'],
    [/مستوى (\d+)/g, 'Seviye $1'], [/(\d+) عملة/g, '$1 jeton'],
    [/(\d+) استطلاع/g, '$1 anket'], [/(\d+) صوت/g, '$1 oy'],
    [/(\d+) يوم متتالي/g, '$1 gün seri'], [/(\d+) يوم/g, '$1 gün']],
};
const isArLetter = (ch) => ch && ch >= '\u0600' && ch <= '\u06FF';
function trText(s) {
  if (lang === 'ar' || !s || !/[\u0600-\u06FF]/.test(s)) return s;
  let out = String(s);
  for (const [re, rep] of I18N_PATTERNS[lang]) out = out.replace(re, rep);
  for (const key of I18N_KEYS[lang]) {
    let idx = out.indexOf(key);
    while (idx >= 0) {
      const before = idx > 0 ? out[idx - 1] : '';
      const after = out[idx + key.length] || '';
      if (!isArLetter(before) && !isArLetter(after)) {
        out = out.slice(0, idx) + I18N[lang][key] + out.slice(idx + key.length);
        idx = out.indexOf(key, idx + I18N[lang][key].length);
      } else idx = out.indexOf(key, idx + 1);
    }
  }
  return out;
}
const TR_SKIP = '.bubble,.storyText,.post h3,.post>p,.comment,.msgName,.wiki,.welcomeMsg,' +
  '.roomDesc,.card p,.card b,.chip,.mrow b,.profileCard>h2,.profileCard>p,#langSel,script,style,' +
  '.ytTitle,.ytChan';
let translating = false;
function translatePage() {
  if (lang === 'ar' || translating || !document.body) return;
  translating = true;
  try {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (!/[\u0600-\u06FF]/.test(node.nodeValue)) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest(TR_SKIP)) continue;
      const next = trText(node.nodeValue);
      if (next !== node.nodeValue) node.nodeValue = next;
    }
    document.querySelectorAll('[placeholder],[title],[aria-label]').forEach((el) => {
      for (const attr of ['placeholder', 'title', 'aria-label']) {
        const v = el.getAttribute(attr);
        if (v && /[\u0600-\u06FF]/.test(v)) el.setAttribute(attr, trText(v));
      }
    });
  } catch (e) { /* الترجمة ما توقف البرنامج */ }
  translating = false;
}
let trTimer = null;
function scheduleTranslate() {
  if (lang === 'ar' || trTimer) return;
  trTimer = setTimeout(() => { trTimer = null; translatePage(); }, 0);
}
if (window.MutationObserver) {
  new MutationObserver(scheduleTranslate)
    .observe(document.documentElement, { childList: true, subtree: true });
}
function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  const sel = document.getElementById('langSel');
  if (sel) sel.value = lang;
  const NAV_AR = { discover: 'اكتشف', mine: 'مجتمعاتي', publish: 'انشر', chats: 'دردشات', profile: 'ملفي' };
  document.querySelectorAll('.bar button').forEach((b) => {
    const span = b.querySelector('span');
    if (span && NAV_AR[b.dataset.nav]) span.textContent = trText(NAV_AR[b.dataset.nav]);
  });
  const ib = document.getElementById('installBtn');
  if (ib) ib.textContent = trText('📲 تثبيت البرنامج مع التطبيقات');
  const line = document.getElementById('ownerLine');
  if (line) line.textContent = trText('كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة 🎁🖼️💬🎨');
  const installSteps = document.getElementById('installSteps');
  if (installSteps) {
    if (!installSteps.dataset.arHtml) installSteps.dataset.arHtml = installSteps.innerHTML;
    installSteps.innerHTML = installSteps.dataset.arHtml;
  }
  document.title = lang === 'ar' ? 'مجتمعي 🌟' : 'Mujtamaai 🌟 مجتمعي';
  scheduleTranslate();
}
function rerenderCurrent() {
  renderAuth(); paintChatBadge(); paintNotifBadge();
  if (!data.me) { renderLoginGate(); scheduleTranslate(); return; }
  if (view === 'comm' && commTab === 'room' && watch.active &&
      document.getElementById('watchFrame')) {
    // إعادة الرسم تدمّر إطار المشاهدة؛ الترجمة بمكانها تكفي والفيديو يبقى يعمل
    scheduleTranslate();
    return;
  }
  if (view === 'comm' && currentComm) {
    const c = commById(currentComm);
    if (c) paintComm(c); else renderDiscover();
  } else if (view === 'mine') renderMine();
  else if (view === 'chats') renderChats();
  else if (view === 'publish') renderPublish();
  else if (view === 'profile') renderProfile(currentProfileUser || undefined);
  else if (view === 'ai') renderAiRoom();
  else if (view === 'dm' && currentDm) renderDm(null, null, currentDm);
  else renderDiscover();
  scheduleTranslate();
}
const COMM_LANG_FIRST = { en: 'global-en', de: 'deutschland', tr: 'turkce' };

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const handleHtml = (h) => h ? ' <span class="handle" dir="ltr">@' + esc(h) + '</span>' : '';
const commById = (id) => data.communities.find((c) => c.id === id);
const groupById = (c, id) => ((c && c.groups) || []).find((g) => g.id === id);
const roomIdOf = (c) => (currentRoom && groupById(c, currentRoom)) ? currentRoom : c.id;
const parentCommOf = (roomId) => commById(roomId) ||
  data.communities.find((c) => groupById(c, roomId));
const PALETTE = ['#7c3aed', '#db2777', '#0891b2', '#16a34a', '#d97706', '#2563eb'];
function colorClass(c) {
  const i = PALETTE.indexOf(String(c.color || '').toLowerCase());
  if (i >= 0) return 'c' + i;
  let h = 0; const str = String(c.id || c.name || '');
  for (let k = 0; k < str.length; k++) h = (h * 31 + str.charCodeAt(k)) % 6;
  return 'c' + h;
}
function authorColor(name) {
  let h = 0; const str = String(name || '');
  for (let k = 0; k < str.length; k++) h = (h * 31 + str.charCodeAt(k)) % 6;
  return h;
}
const FRAME_IDS = ['pink', 'blue', 'neon', 'gold', 'royal', 'diamond'];
const frameCls = (frame) => FRAME_IDS.includes(frame) ? ' ava-frame frame-' + frame : '';
const BUBBLE_IDS = ['sunset', 'ocean', 'neon', 'gold', 'royal', 'diamond'];
/* 🎨 ملصقات متحركة: جاهزة تُشترى بالعملات، وميزة الصناعة تُشترى مرة واحدة
 * وبعدها العضو يصنع ملصقاته الخاصة من صوره ويبعثها في المحادثات. */
const STICKER_ANIM_LABELS = { pulse: '💓 نبض', bounce: '🏀 قفز', spin: '🌀 دوران',
  shake: '📳 اهتزاز', flame: '🔥 لهب', sway: '🌿 تمايل', float: '🎈 طفو',
  flash: '⚡ وميض', fly: '🚀 طيران', clap: '👏 تصفيق' };
function stickerVisual(st, cls) {
  const anim = STICKER_ANIM_LABELS[st.anim] ? st.anim : 'pulse';
  return st.image
    ? '<img class="stickerImg stickerAnim-' + anim + ' ' + (cls || '') + '" alt="' +
      esc(st.name || 'ملصق') + '" src="' + esc(st.image) + '">'
    : '<span class="stickerIcon stickerAnim-' + anim + ' ' + (cls || '') + '">' +
      esc(st.icon || '🎨') + '</span>';
}
function stickerMsgHtml(m) {
  if (!m.sticker) return '';
  return '<div class="stickerMsg">' + stickerVisual(m.sticker, 'stickerBig') +
    '<div class="stickerMsgName">🎨 ' + esc(m.sticker.name || '') + '</div></div>';
}
function stickerSectionsHtml(sendAct, roomId, which) {
  const owned = (data.me && data.me.myStickers) || [];
  const custom = (data.me && data.me.myCustomStickers) || [];
  const ownerFree = Boolean(data.me && data.me.isOwner);
  const maker = Boolean(data.me && data.me.stickerMaker);
  const makerCost = data.stickerMakerCost || 300;
  let html = '';
  if (which === 'mine') {
    html += custom.length
      ? '<div class="stickerSection">🎨 ملصقاتي الخاصة — ضغطة واحدة وتُرسل</div><div class="giftGrid">' +
        custom.map((st) => '<button class="giftBtn stickerBtn" data-act="' + sendAct +
          '" data-id="' + esc(roomId || '') + '" data-sticker="' + esc(st.id) + '">' +
          stickerVisual(st, 'stickerPanelIcon') +
          '<span class="giftName">' + esc(st.name) + '</span>' +
          '<span class="giftCost">ملصقي ✅</span></button>').join('') + '</div>'
      : '<p class="empty">ليس لديك ملصقات خاصة بعد. اصنع أول ملصق لك من «👤 ملفي».</p>';
    html += maker
      ? '<div class="sub giftNote">🎨 ميزة الصناعة لديك: اصنع ملصقاتك الخاصة من «👤 ملفي» بلا دفع كل مرة.</div>'
      : '<div class="sub giftNote">🎨 هل تريد صنع ملصقاتك الخاصة من صورك؟ اشترِ ميزة صناعة الملصقات مرة واحدة وبعدها الصناعة مجانية.</div>' +
        '<button class="btn marginBtn" data-act="buyStickerMaker">🎨 اشترِ ميزة الملصقات ' +
        makerCost + ' 🪙</button>';
    return html;
  }
  html += '<div class="stickerSection">✨ ملصقات جاهزة متحركة</div><div class="giftGrid">' +
    (data.stickers || []).map((st) => {
      const has = owned.includes(st.id) || ownerFree;
      return '<button class="giftBtn stickerBtn" data-act="' + (has ? sendAct : 'buySticker') +
        '" data-id="' + esc(roomId || '') + '" data-sticker="' + st.id + '">' +
        stickerVisual(st, 'stickerPanelIcon') +
        '<span class="giftName">' + esc(st.name) + '</span>' +
        '<span class="giftCost">' + (has ? 'لديك ✅ أرسله' : 'اشترِ ' + st.cost + ' 🪙') +
        '</span></button>';
    }).join('') + '</div>';
  return html;
}
function giftTabsHtml(tab, act, forLiyan) {
  const tabs = forLiyan
    ? [['stickers', '🎨 ملصقات متحركة'], ['mine', '🎨 ملصقاتي']]
    : [['gifts', '🎁 هدايا'], ['stickers', '🎨 ملصقات متحركة'], ['mine', '🎨 ملصقاتي'], ['coins', '🪙 إرسال عملات']];
  return '<div class="giftTabs">' + tabs.map(([id, label]) =>
    '<button type="button" class="giftTab' + (tab === id ? ' on' : '') + '" data-act="' + act +
    '" data-tab="' + id + '">' + label + '</button>').join('') + '</div>';
}
function paintStickerBox(c) {
  const slot = document.getElementById('stickerSlot');
  if (slot) slot.innerHTML = ''; // الملصقات مدمجة بلوحة الهدايا 🎁
}
function paintDmStickerBox() {
  const slot = document.getElementById('dmStickerSlot');
  if (slot) slot.innerHTML = ''; // الملصقات مدمجة بلوحة الهدايا 🎁
}
function paintDmGiftBox() {
  const slot = document.getElementById('dmGiftSlot');
  if (!slot) return;
  if (!dmGiftBoxOpen) { slot.innerHTML = ''; return; }
  const ownerFree = Boolean(data.me && data.me.isOwner);
  if (dmOtherIsLiyan && !['stickers', 'mine'].includes(dmGiftTab)) dmGiftTab = 'stickers';
  let body = '';
  if (dmGiftTab === 'stickers' || dmGiftTab === 'mine') {
    body = stickerSectionsHtml('sendStickerDm', currentDm || '', dmGiftTab);
  } else if (dmGiftTab === 'coins') {
    body = '<div class="row giftCoinsRow"><input id="dmCoinsAmount" class="growInput" type="number" min="1" max="' +
      (ownerFree ? '100000' : '5000') + '" inputmode="numeric" placeholder="كم عملة؟ 🪙">' +
      '<button class="btn small green" data-act="sendCoins" data-source="dm">🪙 إرسال عملات</button></div>' +
      '<div class="sub giftNote">' + (ownerFree
        ? 'تستطيع إعطاء عملات لأي شخص من خانة العملات أعلاه 🪙'
        : 'تستطيع تحويل عملات من رصيدك من خانة العملات أعلاه 🪙') + '</div>';
  } else {
    body = '<div class="giftGrid">' +
      (data.gifts || []).map((g) => {
        const afford = ownerFree || (data.balance || 0) >= (g.cost || 0);
        return '<button class="giftBtn giftBtnBig' + (afford ? '' : ' giftCantAfford') +
          '" data-act="sendDmGift" data-gift="' + g.id + '" title="أرسل هدية في الخاص"' +
          ' aria-label="' + esc(g.name) + ' ' + (ownerFree ? 'مجانًا' : g.cost + ' عملة') + '"' +
          '><span class="giftIcon">' + (g.animated ? giftSvg(g.animated, 'dm-panel-' + g.id) : g.icon) + '</span>' +
          '<span class="giftName">' + esc(g.name) + '</span>' +
          '<span class="giftAnimated">متحركة ✨</span>' +
          '<span class="giftCost">' + (ownerFree ? 'مجانًا' : g.cost + ' عملة') + '</span></button>';
      }).join('') + '</div>' +
      '<div class="sub giftNote">' + (ownerFree
        ? 'تستطيع الإهداء في الخاص مجانًا 👑'
        : 'الهدايا بعملاتك مثل أي عضو، والمستلم يأخذ نصف قيمتها عملات تتجمع في رصيده.') + '</div>';
  }
  slot.innerHTML = '<div class="giftPanel"><div class="giftHead"><span>' +
    (ownerFree ? '👑 هداياك وملصقاتك مجانًا كمالك' : '🎁 رصيدك ' + (data.balance || 0) + ' عملة') + '</span>' +
    '<button class="iconBtn" data-act="dmGiftBox" aria-label="إخفاء">✕</button></div>' +
    giftTabsHtml(dmGiftTab, 'dmGiftTab', dmOtherIsLiyan) + body + '</div>';
}
function avatarImg(avatar, cls, frame) {
  return avatar ? '<img class="' + (cls || 'avaImg') + frameCls(frame) + '" alt="" src="' + esc(avatar) + '">' : '';
}
function avaHtml(avatar, fallback, frame) {
  return '<span class="ava' + frameCls(frame) + '">' + (avatar ? avatarImg(avatar) : fallback) + '</span>';
}
async function compressAvatar(file) {
  const img = await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('لم نستطع قراءة الصورة، حاول صورة أخرى.')); };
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
async function compressCover(file) {
  // 🎞️ GIF متحركة: تنرفع كما هي بلا كانفس حتى ما تموت الحركة، بحد ~590KB
  if (file.type === 'image/gif' || /\.gif$/i.test(file.name || '')) {
    if (file.size > 590000) {
      throw new Error('الصورة المتحركة كبيرة، اختر GIF أصغر من 600 كيلوبايت تقريبًا حتى تبقى خفيفة.');
    }
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        const out = String(r.result || '');
        if (out.startsWith('data:image/gif;base64,')) resolve(out);
        else reject(new Error('لم نستطع قراءة الصورة، حاول صورة أخرى.'));
      };
      r.onerror = () => reject(new Error('لم نستطع قراءة الصورة، حاول صورة أخرى.'));
      r.readAsDataURL(file);
    });
  }
  const img = await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('لم نستطع قراءة الصورة، حاول صورة أخرى.')); };
    im.src = url;
  });
  // قصّ عريض 16:9 من الوسط وضغط، حتى تظهر جميلة بواجهة المجتمع/المجموعة
  const target = 16 / 9;
  let sw = img.naturalWidth, sh = img.naturalHeight;
  if (sw / sh > target) sw = Math.round(sh * target); else sh = Math.round(sw / target);
  const canvas = document.createElement('canvas');
  canvas.width = 1200; canvas.height = 675;
  canvas.getContext('2d').drawImage(img,
    (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, 1200, 675);
  let out = canvas.toDataURL('image/jpeg', 0.8);
  for (const q of [0.65, 0.5, 0.38]) { if (out.length <= 260000) break; out = canvas.toDataURL('image/jpeg', q); }
  return out;
}
const coverImg = (cover, cls) => cover
  ? '<img class="' + cls + '" alt="" src="' + esc(cover) + '">' : '';
const coverThumb = (cover, icon) => cover
  ? coverImg(cover, 'coverThumb') : '<span class="ava">' + esc(icon) + '</span>';
const timeAgo = (at) => {
  const m = Math.floor((Date.now() - at) / 60000);
  if (m < 1) return 'الآن';
  if (m < 60) return 'قبل ' + m + ' دقيقة';
  const h = Math.floor(m / 60);
  if (h < 24) return 'قبل ' + h + ' ساعة';
  return 'قبل ' + Math.floor(h / 24) + ' يوم';
};
let toastTimer = null;
function toast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = trText(msg); t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}
function inviteUrl(commId, groupId) {
  return location.origin + '/videos.html?v=97&lang=' + lang + (commId ? '&comm=' + encodeURIComponent(commId) : '') +
    (groupId ? '&group=' + encodeURIComponent(groupId) : '') +
    (data.me && data.me.handle ? '&ref=@' + encodeURIComponent(data.me.handle) : '');
}
function referralUrl(handle) {
  return location.origin + '/videos.html?v=97&ref=@' + encodeURIComponent(handle || '');
}
function startsInText(startsAt) {
  const ms = startsAt - Date.now();
  if (ms <= 0) return 'بدأت الآن 🎙️';
  const mins = Math.round(ms / 60000);
  if (mins < 60) return 'تبدأ بعد ' + mins + ' دقيقة';
  const h = Math.floor(mins / 60);
  if (h < 24) return 'تبدأ بعد ' + h + ' ساعة' + (mins % 60 ? ' و' + (mins % 60) + ' دقيقة' : '');
  const d = Math.floor(h / 24);
  return 'تبدأ بعد ' + d + ' يوم' + (h % 24 ? ' و' + (h % 24) + ' ساعة' : '');
}
function eventRowHtml(e) {
  const when = new Date(e.startsAt);
  const whenText = when.toLocaleDateString(lang === 'ar' ? 'ar' : lang, { weekday: 'long', day: 'numeric', month: 'long' }) +
    ' · ' + String(when.getHours()).padStart(2, '0') + ':' + String(when.getMinutes()).padStart(2, '0');
  return '<div class="mrow eventRow"><span class="grow"><b>🌙 ' + esc(e.title) + '</b>' +
    '<div class="sub">' + esc(e.commIcon) + ' ' + esc(e.commName) +
    (e.groupName ? ' · ' + esc(e.groupIcon) + ' مجموعة ' + esc(e.groupName) : '') +
    ' · ' + esc(whenText) + ' · ⏳ ' + startsInText(e.startsAt) +
    (e.remindersCount ? ' · 🔔 ' + e.remindersCount : '') + '</div></span>' +
    '<button class="btn small' + (e.remindMe ? ' green' : ' ghost') + '" data-act="eventRemind" data-id="' + e.id + '">' +
    (e.remindMe ? '🔔 بنذكّرك' : '🔔 ذكّرني') + '</button>' +
    '<button class="btn small" data-act="openChat" data-id="' + e.commId + '" data-group="' + esc(e.groupId || '') + '">ادخل</button>' +
    (e.canDelete ? '<button class="btn red small" data-act="eventDelete" data-id="' + e.id + '">🗑️</button>' : '') +
    '</div>';
}
function eventsHtml() {
  const list = (data.events || []).filter((e) => e.startsAt > Date.now());
  if (!list.length) return '';
  return '<h2 class="section">🌙 أمسيات جاية</h2><div class="nearbyBox">' +
    list.map(eventRowHtml).join('') + '</div>';
}
function weeklyContestHtml() {
  const rows = data.weeklyContest || [];
  return '<h2 class="section">🏆 مسابقة الأسبوع</h2><div class="nearbyBox">' +
    (rows.length
      ? rows.map((r) => '<div class="mrow contestRow' + (r.isWinner ? ' contestWinner' : '') + '">' +
          '<b class="contestRank">' + (r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : '🥉') + '</b>' +
          '<span class="grow"><button type="button" class="profileName" data-act="openComm" data-id="' + r.id + '">' +
          esc(r.icon) + ' ' + esc(r.name) + '</button>' +
          (r.isWinner ? ' <span class="badge goldBadge">🏆 مجتمع الأسبوع</span>' : '') +
          '<div class="sub">🔥 ' + r.score + ' نقطة نشاط · 💬 ' + r.messages + ' رسالة · 📰 ' + r.posts +
          ' منشور · ❤️ ' + r.likes + (r.voice ? ' · 🎙️ ' + r.voice + ' في الصوت الآن' : '') + '</div></span>' +
          '<button class="btn small" data-act="openComm" data-id="' + r.id + '">ادخل</button></div>').join('') +
        '<p class="sub">الترتيب حسب نشاط آخر ٧ أيام: رسائل ومنشورات وتعليقات وإعجابات وصوت. حرّك مجتمعك وخلّيه الأول 🏆</p>'
      : '<p class="empty">لا يوجد نشاط بعد هذا الأسبوع 🌟 ادخل مجتمع، اكتب وانشر وافتح صوت، ومجتمعك بيصير 🏆 مجتمع الأسبوع.</p>') +
    '</div>';
}
function badgesHtml(p) {
  if (!p.badges || !p.badges.length) return '';
  return '<div class="reports"><h3>🎖️ شارات الإنجاز</h3><div class="badgesGrid">' +
    p.badges.map((b) => '<div class="badgeCard' + (b.earned ? ' earned' : ' locked') + '">' +
      '<div class="badgeIcon">' + b.icon + '</div><b>' + esc(b.label) + '</b>' +
      '<div class="sub">' + (b.earned ? '✅ حققتها' : esc(b.desc)) + '</div></div>').join('') +
    '</div></div>';
}
function referralHtml(p) {
  const mine = data.me && data.me.username.toLowerCase() === p.username.toLowerCase() && !p.isGuest;
  if (!mine || !p.handle) {
    return p.invitedCount
      ? '<p class="sub">🔗 دعا ' + p.invitedCount + ' شخص للبرنامج</p>' : '';
  }
  const url = referralUrl(p.handle);
  return '<div class="reports"><h3>🔗 رابط دعوتك</h3>' +
    '<p class="sub">أرسله لأصحابك: عندما يسجلون منه تأخذ +٥٠ نقطة و+٢٠ عملة، وهم ياخذون ٢٠ عملة ترحيب 🎁</p>' +
    '<div class="row"><input class="growInput" dir="ltr" readonly value="' + esc(url) + '">' +
    '<button class="btn small" data-act="copyReferral" data-url="' + esc(url) + '">📋 انسخ</button>' +
    '<button class="btn green small" data-act="shareReferral" data-url="' + esc(url) + '">📤 شارك</button></div>' +
    '<p class="sub"><b>دعوت ' + (p.invitedCount || 0) + ' شخص</b> لحد الآن 🔗</p></div>';
}
async function shareInvite(commId, name, groupId) {
  const url = inviteUrl(commId, groupId);
  const text = trText(commId
    ? 'تعال انضم لمجتمع «' + name + '» في مجتمعي 🌟 دردشة وصوت وكاميرا، كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات، أنشئ حسابًا مجاني وادخل:'
    : 'تعال حاول مجتمعي 🌟 مجتمعات ودردشة وصوت وكاميرا، كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات، أنشئ حسابًا مجاني وادخل:');
  try {
    if (navigator.share) { await navigator.share({ title: 'مجتمعي 🌟', text, url }); }
    else {
      await navigator.clipboard.writeText(text + ' ' + url);
      toast('📋 انسخ رابط الدعوة، أرسله لأصحابك');
    }
    try { localStorage.setItem('majtamaiShared', '1'); } catch (e) {}
  } catch (e) { /* المستخدم لغى المشاركة */ }
}
async function copyInvite(commId, groupId) {
  const url = inviteUrl(commId, groupId);
  try {
    await navigator.clipboard.writeText(url);
    toast('📋 انسخ الرابط، أرسله لأصحابك');
  } catch (e) {
    prompt('انسخ رابط المجموعة:', url);
  }
  try { localStorage.setItem('majtamaiShared', '1'); } catch (e) {}
}
function lastSeenMap() {
  try { return JSON.parse(localStorage.getItem('majtamaiSeen') || '{}'); } catch (e) { return {}; }
}
function markSeen(commId) {
  const m = lastSeenMap(); m[commId] = Date.now();
  try { localStorage.setItem('majtamaiSeen', JSON.stringify(m)); } catch (e) {}
  paintChatBadge();
}
function unreadCount() {
  const m = lastSeenMap();
  return data.communities.filter((c) => c.joined && c.lastChat &&
    c.lastChat.at > (m[c.id] || 0) &&
    (!data.me || c.lastChat.author !== data.me.username)).length + (data.dmUnread || 0);
}
function paintChatBadge() {
  const btn = document.querySelector('[data-nav="chats"] span');
  if (!btn) return;
  const n = unreadCount();
  btn.textContent = trText('دردشات') + (n ? ' 🔴' + n : '');
}
// الدخول كزائر انلغى: الكل بحساب مسجل حتى تثبت الملكية والمنصب بالحساب.
function requireLoginUi() {
  toast('🔐 سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى أولًا 🌟');
  window.scrollTo(0, 0);
  const u = document.getElementById('authUser');
  if (u) u.focus();
}
async function api(path, body) {
  const res = await fetch(path, body === undefined
    ? { credentials: 'same-origin' }
    : {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'أصبح خطأ، حاول مرة أخرى.');
  return json;
}
async function load(commId) {
  data = await api('/api/community' + (commId ? '?comm=' + encodeURIComponent(commId) : ''));
  document.getElementById('ownerLine').textContent =
    trText('كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة 🎁🖼️💬🎨');
  renderAuth();
}
function accountBoxHtml() {
  return '<div id="accountBox" class="accountBox">' +
    '<input id="authUser" placeholder="اسم المستخدم" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false">' +
    '<input id="authPass" type="password" placeholder="كلمة المرور" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false">' +
    '<div class="row"><button class="btn" data-act="login">دخول بحسابي</button>' +
    '<button class="btn green" data-act="register">حساب جديد مجانًا</button></div></div>';
}
function meCardHtml() {
  const me = data.me;
  const xp = me.xp || { level: 1, points: 0, streak: 0 };
  const ava = me.avatar
    ? avatarImg(me.avatar, 'avaImg meCardAva', me.frame)
    : '<span class="meCardAva meCardFallback">' + (me.isOwner ? '👑' : '🌟') + '</span>';
  return '<div class="meCard">' + ava +
    '<div class="meCardMain"><b class="meCardName">' + (me.isOwner ? '👑 ' : '') + esc(me.username) + '</b>' + handleHtml(me.handle) +
    '<div class="meCardStats">' +
    '<span><b>⭐ ' + xp.level + '</b> المستوى</span>' +
    '<span><b>' + xp.points + '</b> نقطة</span>' +
    '<span><b>' + (me.followers || 0) + '</b> متابِع</span>' +
    '<span><b>' + (me.following || 0) + '</b> يتابع</span>' +
    (xp.streak ? '<span><b>🔥 ' + xp.streak + '</b> يوم</span>' : '') +
    '</div></div></div>';
}
function renderAuth() {
  if (data.me) {
    authBar.innerHTML = ''; // بطاقة الملف وتسجيل الخروج بصفحة ملفي، مو فوق الفيديوهات
  } else {
    authBar.innerHTML = '<div class="auth"><p>🔐 الدخول بحساب مسجل فقط — أنشئ حسابًا مجاني أو سجّل دخولك، وملكيتك ومنصبك يضلون ثابتين بحسابك.</p>' +
      accountBoxHtml() + '</div>';
  }
}
function renderLoginGate() {
  view = 'discover'; currentComm = null; setNav();
  app.innerHTML = '<div class="hero"><h2>🌟 أهلًا بك في مجتمعي</h2>' +
    '<p>مجتمعات ودردشة كتابية وصوت وكاميرا ومنشورات — كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة، والدخول بحساب مسجل فقط حتى تثبت ملكيتك ومنصبك.</p>' +
    '<div class="actions"><button class="btn green" data-act="focusAuth">🔐 أنشئ حسابًا مجاني</button></div></div>';
  paintChatBadge(); paintNotifBadge();
}
function setNav() {
  document.querySelectorAll('.bar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.nav === view);
  });
  // داخل المجموعة الشاشة للكروب فقط: بلا رأس عام ولا زر تثبيت ولا صندوق دخول
  document.body.classList.toggle('inComm', view === 'comm');
}
function postHtml(p) {
  const c = commById(p.commId);
  const mine = data.me && (data.me.isOwner || data.me.username.toLowerCase() === p.author.toLowerCase());
  const comments = openComments[p.id]
    ? '<div class="comments">' +
      (p.comments.length ? p.comments.map((cm) =>
        '<div class="comment"><button type="button" class="profileName" data-act="profile" data-user="' + esc(cm.author) + '">' + avatarImg(cm.authorAvatar, 'avaImg inlineAva', cm.authorFrame) + '<b>' + esc(cm.author) + '</b>' + handleHtml(cm.authorHandle) + '</button> ' + esc(cm.text) +
        ' <span class="time">' + timeAgo(cm.at) + '</span></div>').join('')
        : '<p>لا يوجد تعليقات، بعد كن أول شخص 💬</p>') +
      (data.me
        ? '<input id="comment-' + p.id + '" placeholder="اكتب تعليقك">' +
          '<button class="btn small" data-act="comment" data-id="' + p.id + '">أرسل التعليق</button>'
        : '<p>سجّل دخولك حتى تعلّق.</p>') +
      '</div>'
    : '';
  return '<article class="post">' +
    '<div class="who"><button data-act="profile" data-user="' + esc(p.author) + '">' +
    (p.authorAvatar ? avatarImg(p.authorAvatar, 'avaImg inlineAva', p.authorFrame) : (p.author === data.owner ? '👑 ' : '👤 ')) + esc(p.author) + '</button>' + handleHtml(p.authorHandle) + ' · ' +
    (c ? esc(c.icon) + ' ' + esc(c.name) + ' · ' : '') + timeAgo(p.at) +
    (p.pinned ? ' · 📌 مثبّت' : '') + '</div>' +
    '<h3>' + esc(p.title) + '</h3>' +
    (p.body ? '<p>' + esc(p.body) + '</p>' : '') +
    (p.image ? '<img class="postImg" alt="صورة المنشور" src="' + esc(p.image) + '">' : '') +
    (p.video ? '<video class="postImg" controls playsinline src="' + esc(p.video) + '"></video>' : '') +
    '<div class="actions">' +
    '<button class="btn ghost small" data-act="like" data-id="' + p.id + '">' +
    (p.likedByMe ? '❤️' : '🤍') + ' ' + p.likes + '</button>' +
    '<button class="btn ghost small" data-act="toggleComments" data-id="' + p.id + '">💬 ' + p.comments.length + '</button>' +
    (mine ? '<button class="btn red small" data-act="deletePost" data-id="' + p.id + '">🗑️ حذف</button>' : '') +
    (data.me && data.me.isOwner ? '<button class="btn ghost small" data-act="pinPost" data-id="' + p.id + '">📌 تثبيت</button>' : '') +
    (data.me && !mine ? '<button class="btn ghost small" data-act="reportPost" data-id="' + p.id + '" data-comm="' + p.commId + '">🚩 بلّغ</button>' : '') +
    '</div>' + comments + '</article>';
}
function commCard(c) {
  return '<button type="button" class="card ' + colorClass(c) + (c.cover ? ' hasCover' : '') +
    '" data-act="openComm" data-id="' + c.id + '">' +
    coverImg(c.cover, 'cardCover') +
    '<b>' + esc(c.icon) + ' ' + esc(c.name) + '</b>' +
    '<p>' + esc(c.desc || '') + '</p>' +
    '<span class="meta">👥 ' + c.memberCount + ' عضو · 📝 ' + c.postsCount + ' منشور' +
    (c.voiceCount ? ' · 🎙️ ' + c.voiceCount + ' في الصوت الآن' : '') +
    (c.activityScore >= 10 ? ' · 🔥 نشط' : '') +
    (discIsOwn(c) ? ' · 👑 مجتمعك' : (c.joined ? ' · انضممت ✅' : '')) + '</span><br>' +
    '<span class="enter">ادخل المجتمع ⬅️</span></button>';
}
function commRow(c, sub) {
  return '<button type="button" class="mrow" data-act="openComm" data-id="' + c.id + '">' +
    coverThumb(c.cover, c.icon) + '<span class="grow"><b>' + esc(c.name) + '</b>' +
    '<div class="sub">' + sub + '</div></span><span>⬅️</span></button>';
}
function renderHome() { renderDiscover(); }
function renderMine() {
  view = 'mine'; currentComm = null; setNav();
  const mine = data.communities.filter((c) => c.joined);
  app.innerHTML = '<h2 class="section">🏠 مجتمعاتي</h2>' +
    (data.me
      ? (mine.length
        ? '<div class="commStrip" id="mineStrip">' + mine.map(commCard).join('') + '</div>'
        : '<p class="empty">لم تنضم بعد لأي مجتمع. اذهب إلى اكتشف وانضم 🌟</p>')
      : '<p class="empty">سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى ترى مجتمعاتك.</p>') +
    '<h2 class="section">➕ أنشئ مجتمعك مجانًا</h2>' + createCommHtml() +
    leaderboardHtml();
  bindCreateComm();
  const strip = document.getElementById('mineStrip');
  if (strip) { clearInterval(window.__mineTimer);
    window.__mineTimer = setInterval(() => { if (!document.body.contains(strip)) { clearInterval(window.__mineTimer); return; }
      const max = strip.scrollWidth - strip.clientWidth;
      if (max <= 0) return;
      strip.scrollBy({ left: -260, behavior: 'smooth' });
      if (Math.abs(strip.scrollLeft) >= max - 10) setTimeout(() => strip.scrollTo({ left: 0, behavior: 'smooth' }), 600);
    }, 3000); }
}
async function renderChats() {
  view = 'chats'; currentComm = null; currentDm = null; setNav();
  let dmRows = '';
  if (data.me) {
    try {
      const r = await api('/api/community/dms');
      data.dmUnread = r.dmUnread || 0; paintChatBadge();
      dmRows = '<h2 class="section">💬 مراسلة خاصة</h2>' +
        '<button type="button" class="mrow" data-act="openLiyanDm">' +
        '<span class="ava ava4">✨</span><span class="grow"><b>ليان</b>' +
        '<div class="sub">' + esc(liyanStatusText()) + ' · خاصها مفتوح دائمًا بلا صداقة — راسلها بأي وقت 💬</div></span><span>⬅️</span></button>' +
        (r.threads.filter((t) => !(t.other && t.other.isLiyan)).length
        ? r.threads.filter((t) => !(t.other && t.other.isLiyan)).map((t) =>
          '<button type="button" class="mrow" data-act="openDm" data-thread="' + t.id + '">' +
          avaHtml(t.other.avatar, t.other.isOwner ? '👑' : '👤', t.other.frame) +
          '<span class="grow"><b>' + esc(t.other.username) + '</b>' +
          '<div class="sub">' + (t.unread ? '🔴 ' + t.unread + ' جديد · ' : '') +
          (t.last ? esc(t.last.mine ? 'أنت: ' + t.last.text : t.last.text) + ' · ' + timeAgo(t.last.at) : '') +
          '</div></span><span>⬅️</span></button>').join('')
        : '<p class="empty">لا يوجد مراسلات بعد خاصة مع أصدقاء. المراسلة الخاصة بين الأصدقاء 🤝 وليان خاصها مفتوح دائمًا فوق ✨</p>');
    } catch (e) { dmRows = ''; }
    if (view !== 'chats') return;
  }
  const mine = data.communities.filter((c) => c.joined);
  const rows = [];
  for (const c of mine) {
    rows.push({ at: c.lastChat ? c.lastChat.at : 0, html:
      '<button type="button" class="mrow" data-act="openChat" data-id="' + c.id + '">' +
      coverThumb(c.cover, c.icon) + '<span class="grow"><b>' + esc(c.name) + '</b>' +
      '<div class="sub">' + ((c.lastChat && c.lastChat.at > (lastSeenMap()[c.id] || 0)) ? '🔴 جديد · ' : '') + (c.lastChat
        ? esc(c.lastChat.author) + ': ' + esc(c.lastChat.text) + ' · ' + timeAgo(c.lastChat.at)
        : 'لا يوجد رسائل، بعد ابدأ الدردشة') + '</div></span><span>⬅️</span></button>' });
    for (const g of c.groups || []) {
      rows.push({ at: g.lastChat ? g.lastChat.at : g.createdAt, html:
        '<button type="button" class="mrow" data-act="openChat" data-id="' + c.id +
        '" data-group="' + g.id + '">' +
        coverThumb(g.cover, g.icon) + '<span class="grow"><b>' + esc(g.name) + '</b>' +
        '<div class="sub">مجموعة داخل ' + esc(c.name) + ' · ' +
        ((g.lastChat && g.lastChat.at > (lastSeenMap()[g.id] || 0)) ? '🔴 جديد · ' : '') + (g.lastChat
          ? esc(g.lastChat.author) + ': ' + esc(g.lastChat.text) + ' · ' + timeAgo(g.lastChat.at)
          : 'لا يوجد رسائل، بعد ابدأ الدردشة') + '</div></span><span>⬅️</span></button>' });
    }
  }
  rows.sort((a, b) => b.at - a.at);
  app.innerHTML = dmRows || '<p class="empty">سجّل دخولك حتى ترى دردشاتك الخاصة.</p>';
}
function createCommHtml() {
  if (!data.me) return '<p class="empty">سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى أولًا 🌟</p>';
  return '<label>اسم المجتمع</label><input id="newName" placeholder="مثال: أهل العراق">' +
    '<label>وصف قصير</label><input id="newDesc" placeholder="عن ماذا هالمجتمع؟">' +
    '<label>أيقونة</label><select id="newIcon">' +
    ['🌟', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗']
      .map((i) => '<option>' + i + '</option>').join('') + '</select>' +
    '<label>🖼️ صورة واجهة المجتمع (اختياري)</label>' +
    '<div class="coverPickRow"><label class="btn ghost small avatarPick">📷 اختر صورة أو GIF متحركة' +
    '<input type="file" id="newCoverFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden></label>' +
    '<span id="newCoverState" class="sub">' + (pendingCommCover ? '✅ الصورة جاهزة' : '') + '</span></div>' +
    (pendingCommCover ? coverImg(pendingCommCover, 'coverPreview') : '') +
    '<button class="btn marginBtn" data-act="createComm">إنشاء المجتمع</button>';
}
function bindCreateComm() {
  const f = document.getElementById('newCoverFile');
  if (!f || f.dataset.bound) return;
  f.dataset.bound = '1';
  f.addEventListener('change', async () => {
    const file = f.files && f.files[0];
    if (!file) return;
    try {
      pendingCommCover = await compressCover(file);
      const st = document.getElementById('newCoverState');
      if (st) st.textContent = '✅ الصورة جاهزة، بتنحط واجهة لمجتمعك';
      toast('🖼️ صورة الواجهة جاهزة');
    } catch (err) { toast(err.message); }
  });
}
function storiesHtml() {
  const list = data.stories || [];
  return '<h2 class="section">⏳ قصص اليوم</h2><div class="storyStrip">' +
    '<button type="button" class="storyItem" data-act="storyForm">' +
    '<span class="storyRing addRing">➕</span><span class="storyName">قصتي</span></button>' +
    list.map((st) =>
      '<button type="button" class="storyItem" data-act="storyView" data-id="' + st.id + '">' +
      '<span class="storyRing">' + (st.authorAvatar ? avatarImg(st.authorAvatar, 'storyAva', st.authorFrame) : esc(st.icon || '🌟')) + '</span>' +
      '<span class="storyName">' + esc(st.author) + '</span></button>').join('') +
    '</div>' +
    (storyFormOpen
      ? '<div class="nearbyBox storyBox"><h3>⏳ ضع قصة اليوم (تذهب بعد ٢٤ ساعة)</h3>' +
        '<input id="storyText" maxlength="120" placeholder="ما لديك اليوم؟ 🌟">' +
        '<div class="row"><select id="storyIcon"><option>🌟</option><option>😂</option><option>❤️</option>' +
        '<option>🎵</option><option>⚽</option><option>☕</option><option>🌙</option><option>🔥</option></select>' +
        '<label class="btn ghost small avatarPick">🖼️ صورة<input type="file" id="storyFile" accept="image/*" hidden></label>' +
        '<button class="btn green small" data-act="storyPublish">⏳ انشر القصة</button></div>' +
        '<p class="sub" id="storyImgState">' + (storyImage ? '✅ الصورة جاهزة' : 'الصورة اختيارية') + '</p></div>'
      : '');
}
function challengeHtml() {
  const ch = data.challenge;
  if (!ch || !data.me) return '';
  const pct = ch.goal ? Math.round((ch.progress / ch.goal) * 100) : 0;
  return '<div class="nearbyBox challengeBox"><h3>🏆 تحدي اليوم +' + ch.reward + ' نقطة</h3>' +
    '<p>' + esc(ch.icon) + ' ' + esc(ch.label) + '</p>' +
    '<div class="challengeBar"><div class="challengeFill" data-pct="' + pct + '"></div></div>' +
    '<p class="sub">' + (ch.done ? '✅ خلّصت تحدي اليوم، برافو 🎉 تعال بكرا لتحدي جديد'
      : 'تقدمك: ' + ch.progress + ' من ' + ch.goal) + '</p></div>';
}
function notifsHtml() {
  if (!notifsOpen || !data.me) return '';
  const list = data.notifs || [];
  return '<div class="nearbyBox notifBox"><h3>🔔 إشعاراتي</h3>' +
    (list.length ? list.map((n) =>
      '<div class="mrow nearbyRow"><span class="ava">' + esc(n.icon || '🔔') + '</span>' +
      '<span class="grow">' + esc(n.text) + '<div class="sub">' + timeAgo(n.at) + '</div></span></div>').join('')
      : '<p class="empty">لا يوجد إشعارات بعد. فقط أحد يطلب صداقتك أو يعجبه منشورك يظهر هنا 🔔</p>') +
    '</div>';
}
function openStoryViewer(st) {
  closeStoryViewer();
  const ov = document.createElement('div');
  ov.id = 'storyOverlay'; ov.className = 'storyOverlay';
  ov.innerHTML = '<div class="storyCard">' +
    '<div class="who">' + avaHtml(st.authorAvatar, '👤', st.authorFrame) +
    '<span class="grow"><b>' + esc(st.author) + '</b><div class="sub">' + timeAgo(st.at) + ' · بتروح بعد ٢٤ ساعة</div></span>' +
    '<button type="button" class="iconBtn" data-act="storyClose">✕</button></div>' +
    (st.image ? '<img class="storyImg" alt="" src="' + esc(st.image) + '">'
      : '<div class="storyBigIcon">' + esc(st.icon || '🌟') + '</div>') +
    (st.text ? '<p class="storyText">' + esc(st.text) + '</p>' : '') +
    '<div class="row"><button class="btn ghost small" data-act="storyLike" data-id="' + st.id + '">' +
    (st.likedByMe ? '❤️ عجبتني' : '🤍 عجبتني') + ' ' + st.likes + '</button>' +
    (st.mine || (data.me && data.me.isOwner)
      ? '<button class="btn red small" data-act="storyDelete" data-id="' + st.id + '">🗑️ احذف القصة</button>' : '') +
    '</div></div>';
  document.body.appendChild(ov);
}
function closeStoryViewer() {
  const ov = document.getElementById('storyOverlay');
  if (ov) ov.remove();
}
function paintNotifBadge() {
  const btn = document.querySelector('[data-nav="profile"] span');
  if (!btn) return;
  const n = data.notifUnread || 0;
  btn.textContent = trText('ملفي') + (n ? ' 🔴' + n : '');
}
/* غرفة المساعدة: ليان بتحكي باللهجة مثل الناس وبتروح للمجموعة نفسه
 * إذا أحد طلب منها مشكلة هناك، ثم تعود لغرفتها وتخبر الطالب.
 * اسمها «ليان» بس، وتعريفها الصريح سطر صغير ببطاقتها تحت. */
let aiMsgs = [];
try { aiMsgs = JSON.parse(localStorage.getItem('majtamaiAiMsgs') || '[]'); } catch (e) { aiMsgs = []; }
if (!Array.isArray(aiMsgs)) aiMsgs = [];
aiMsgs = aiMsgs.filter((m) => m && typeof m.text === 'string').map((m) => ({
  ...m,
  text: m.from === 'ai' && m.text.includes('مساعدة مجتمعي الذكية')
    ? 'مرحبًا يمكنك 🌟 أنا ليان، موجودة معك هنا دائمًا. حدّثني ماذا ببالك، وإذا يوجد شيء يزعجك في البرنامج نحلّه معًا.'
    : m.text.replace(/ليان ✨ مساعدة مجتمعي الذكية/g, 'ليان').replace(/ليان ✨/g, 'ليان'),
}));
let aiBusy = false;
let aiContext = null; // المجموعة/المجتمع الذي استدعاها منه العضو
function liyanStatusText() {
  if (data && data.liyanPerms && data.liyanPerms.enabled === false) {
    return '⏸️ موقوفة من صاحب المنصة';
  }
  const st = data && data.liyanStatus;
  if (st && st.state === 'paused') return '⏸️ موقوفة من صاحب المنصة';
  if (st && st.state === 'visiting' && st.roomName) {
    return 'ذهبت ترى المشكلة في مجموعة «' + st.roomName + '»';
  }
  return '🟢 متصل الآن الآن بغرفة المساعدة';
}
const AI_QUICK = ['لدي مشكلة بالدخول', 'الصوت لا يعمل', 'اشتريت ولم يصلني', 'انحظرت', '🎁 اطلب هدية من ليان', '📨 ارفع شكواي للمالك'];
let aiSugg = AI_QUICK; // أزرار جدية بس، ما نرجّع أزرار لعب محفوظة قديمة
function aiSave() {
  aiMsgs = aiMsgs.slice(-60);
  try { localStorage.setItem('majtamaiAiMsgs', JSON.stringify(aiMsgs)); } catch (e) {}
}
/* ✨ أيقونة أنيقة للمساعد: نجمة متدرجة بلا وجه روبوت */
const AI_ICON = '<svg class="aiIconSvg" viewBox="0 0 48 48" aria-hidden="true">' +
  '<defs><linearGradient id="aiGrad" x1="0" y1="0" x2="1" y2="1">' +
  '<stop offset="0" stop-color="#a78bfa"/><stop offset="1" stop-color="#ec4899"/></linearGradient></defs>' +
  '<circle cx="24" cy="24" r="22" fill="url(#aiGrad)"/>' +
  '<path d="M24 10l3.2 9.8L37 23l-9.8 3.2L24 36l-3.2-9.8L11 23l9.8-3.2z" fill="#fff"/>' +
  '<circle cx="36" cy="12" r="2.4" fill="#fde68a"/><circle cx="12" cy="35" r="1.8" fill="#bae6fd"/></svg>';
function onlineStripInner() {
  const members = (data && Array.isArray(data.onlineMembers)) ? data.onlineMembers : [];
  const paused = data && data.liyanPerms && data.liyanPerms.enabled === false;
  const liyanChip = '<span class="onlineChip liyanChip"><span class="onlineDot' +
    (paused ? ' pausedDot' : '') + '"></span>' + AI_ICON + '<b>ليان</b></span>';
  if (!members.length) {
    return '<div class="onlineHead">🟢 الأعضاء متصل الآن الآن: 1</div>' +
      '<div class="onlineRow">' + liyanChip +
      '<span class="onlineEmpty">ليان أونلاين، لا يوجد أعضاء ثانيين الآن</span></div>';
  }
  return '<div class="onlineHead">🟢 الأعضاء متصل الآن الآن: ' + (members.length + 1) + '</div>' +
    '<div class="onlineRow">' + liyanChip + members.map((m) =>
      '<button type="button" class="onlineChip" data-act="profile" data-user="' + esc(m.username) + '">' +
      '<span class="onlineDot"></span>' + avaHtml(m.avatar, m.isOwner ? '👑' : '👤', m.frame) +
      '<b>' + esc(m.username) + '</b>' + handleHtml(m.handle) + '</button>').join('') + '</div>';
}
function onlineStripHtml() {
  return '<div class="onlineStrip">' + onlineStripInner() + '</div>';
}
function paintOnlineStrips() {
  document.querySelectorAll('.onlineStrip').forEach((el) => { el.innerHTML = onlineStripInner(); });
  document.querySelectorAll('.liyanStatusText').forEach((el) => { el.textContent = liyanStatusText(); });
}

function armVideoFeed() {
  document.querySelectorAll('.videoSlide video').forEach((v) => {
    if (v.dataset.arm) return; v.dataset.arm = '1';
    v.addEventListener('dblclick', () => { const h = document.createElement('div'); h.className = 'heartBurst'; h.textContent = '❤️';
      v.parentElement.appendChild(h); setTimeout(() => h.remove(), 900); });
  });
  const feed = document.querySelector('.videoFeed'); if (!feed) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const v = e.target.querySelector('video'); if (!v) return;
    if (e.isIntersecting) { if (!v.src && v.dataset.src) v.src = v.dataset.src; v.muted = false; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }
    else if (!v.paused) v.pause();
  }), { root: feed, threshold: 0.6 });
  feed.querySelectorAll('.videoSlide').forEach((sl) => { io.observe(sl);
    const v = sl.querySelector('video');
    if (v) v.addEventListener('click', () => { if (v.muted) { v.muted = false; v.play().catch(() => {}); }
      else if (v.paused) v.play().catch(() => {}); else v.pause(); }); });
  const first = feed.querySelector('.videoSlide video');
  if (first) { first.muted = false; first.play().catch(() => { first.muted = true; first.play().catch(() => {}); }); }
}
function videoFeedHtml() {
  setTimeout(armVideoFeed, 50);
  const vids = (data.posts || []).filter((p) => p.video);
  const help = '';
  if (!vids.length) return '<div class="videoFeedEmpty"><h2>🎬 فيديوهات</h2><p>لا يوجد فيديوهات بعد. انشر أول فيديو قصير.</p><button type="button" class="btn green" data-nav="publish">➕ أضف فيديو</button>' + help + '</div>';
  return '<div class="videoTop"><button type="button" data-act="videoTab" data-tab="live">🔴 LIVE</button><button type="button" data-act="videoTab" data-tab="comm">المجتمع</button><button type="button" data-act="videoTab" data-tab="following">أتابعه</button><button type="button" class="on" data-act="videoTab" data-tab="foryou">لك</button><button type="button" data-act="videoTab" data-tab="search">🔍</button></div><div class="videoFeed">' + vids.map((p, idx) => {
    const cm = openComments[p.id]
      ? '<div class="videoComments">' +
        ((p.comments||[]).length ? p.comments.map((c) => '<div class="comment"><b>' + esc(c.author) + '</b> ' + esc(c.text) + '</div>').join('') : '<p>لا يوجد تعليقات بعد، كن أول شخص 💬</p>') +
        (data.me ? '<input id="comment-' + p.id + '" placeholder="اكتب تعليقك"><button class="btn small" data-act="comment" data-id="' + p.id + '">أرسل التعليق</button><button class="btn small" data-act="videoGift" data-id="' + p.id + '" data-comm="' + p.commId + '" data-user="' + esc(p.author) + '">🎁 أرسل هدية</button>' : '<p>سجّل دخولك حتى تعلّق.</p>') + '</div>'
      : '';
    return  '<div class="videoSlide"><video playsinline loop autoplay preload="auto" ' + (idx === 0 ? 'src="' + esc(p.video) + '"' : 'data-src="' + esc(p.video) + '"') + '></video>' +
    '<div class="videoMeta"><b>' + esc(p.author) + '</b> · ' + esc(p.title || 'منشور جديد') + '</div>' +
    '<div class="videoActions"><div class="videoAva">👑<i data-act="profile" data-user="' + esc(p.author) + '">+</i></div>' +
    '<button type="button" data-act="like" data-id="' + p.id + '"><span>' + (p.likedByMe ? '❤️' : '🤍') + '</span><small>' + (p.likes||0) + '</small></button>' +
    '<button type="button" data-act="toggleComments" data-id="' + p.id + '"><span>💬</span><small>' + ((p.comments||[]).length) + '</small></button>' +
    '<button type="button" data-act="shareVideo" data-id="' + p.id + '"><span>↗️</span><small>شارك</small></button>' +
    '<button type="button" data-nav="publish"><span>➕</span><small>انشر</small></button>' +
    '<button type="button" data-act="videoSave" data-id="' + p.id + '"><span>🔖</span><small>حفظ</small></button>' +
    '<button type="button" data-act="videoSound"><span>🔊</span><small>الصوت</small></button>' +
    '<button type="button" data-act="videoGift" data-id="' + p.id + '" data-comm="' + p.commId + '" data-user="' + esc(p.author) + '"><span>🎁</span><small>هدية</small></button>' +
    '<button type="button" data-act="useSound"><span>🎵</span><small>الصوت</small></button>' +
    '</div>' + cm + '</div>';
  }).join('') + '</div>' + help;
}

function aiCardHtml() {
  let visited = false;
  try { visited = Boolean(localStorage.getItem('majtamaiAiVisited')); } catch (e) {}
  return '<div class="aiCardWrap"><button type="button" class="aiCard" data-act="openAi">' +
    '<span class="aiCardIcon">' + AI_ICON + '</span><span class="aiCardText"><b>🛟 غرفة المساعدة</b>' +
    '<span>ليان · <span class="liyanStatusText">' + esc(liyanStatusText()) + '</span> — تحدث معها عن مشكلتك أو أي شيء في بالك<br>' +
    '<small>مساعدة البرنامج الذكية، ليس شخص حقيقي</small></span></span>' +
    '<span class="aiCardGo">ادخل ⬅️</span></button>' + onlineStripHtml() + '</div>';
}
function aiBubble(m) {
  const mine = m.from === 'me';
  const d = new Date(m.at || Date.now());
  const hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  return '<div class="msgRow' + (mine ? ' mine' : '') + '">' +
    '<div class="msgAva ' + (mine ? 'ava1' : 'ava4') + '">' + (mine ? '👤' : AI_ICON) + '</div>' +
    '<div class="msgCol"><div class="msgName">' + (mine ? 'أنت' : 'ليان') + '</div>' +
    '<div class="bubble ' + (mine ? 'bub1' : 'bub4') + '">' +
    esc(m.text).replace(/\n/g, '<br>') + (m.audio ? '<br><audio controls src="' + esc(m.audio) + '"></audio>' : '') + '</div>' +
    '<div class="msgMeta"><span class="time">' + hh + '</span></div></div></div>';
}
function renderAiRoom() {
  view = 'ai'; currentComm = null; setNav();
  try { localStorage.setItem('majtamaiAiVisited', '1'); } catch (e) {}
  if (!aiMsgs.length) {
    const nm = data.me && data.me.username && data.me.username !== 'زائر'
      ? ' ' + data.me.username : '';
    aiMsgs.push({ from: 'ai', at: Date.now(),
      text: 'مرحبًا يمكنك' + nm + ' 🌟 أنا ليان، موجودة معك هنا دائمًا. ' +
        'حدّثني ماذا ببالك، وإذا يوجد شيء يزعجك في البرنامج نحلّه سوا، وإذا احتاج صاحب المنصة أنا بوصلّه له.' });
    aiSave();
  }
  app.innerHTML =
    '<div class="roomTop"><div class="roomHead aiHead">' +
    '<button class="iconBtn" data-act="backAi" title="رجوع" aria-label="رجوع">⬅️</button>' +
    '<div class="roomHeadIcon">' + AI_ICON + '</div>' +
    '<div class="roomHeadText"><h2>🛟 غرفة المساعدة</h2>' +
    '<p>ليان · <span class="liyanStatusText">' + esc(liyanStatusText()) + '</span></p></div></div></div>' +
    onlineStripHtml() +
    '<p class="aiNote">' + (aiContext
      ? 'أنت استدعيتني من «' + esc(aiContext.roomName || '') + '» 🌟 حدّثني ما المشكلة هناك وأنا أذهب إليه بنفسي ثم أعود أخبرك. '
      : 'أنا تحت صاحب المنصة مباشرة، وشغلي أساعدك وأحل مشاكلك، وإذا مشكلتك في مجموعة معين أذهب إليه بنفسي وأعود أخبرك. ') +
    'خاصي مفتوح دائمًا 🟢 وأقدر أعطيك هدية شكر إذا ثبت إنك مشتري وطلبك مفعّل 🎁 ' +
    '<button type="button" class="aiClear" data-act="openLiyanDm">💬 راسل ليان خاص</button> ' +
    '<button type="button" class="aiClear" data-act="aiClear">🗑️ محادثة جديدة</button></p>' +
    '<div class="chatBox aiBox" id="aiBox">' + aiMsgs.map(aiBubble).join('') +
    (aiBusy ? '<div class="msgRow"><div class="msgAva ava4">' + AI_ICON + '</div>' +
      '<div class="msgCol"><div class="bubble bub4">أكتب… ✍️</div></div></div>' : '') +
    '</div>' +
    '<div class="aiQuick">' + aiSugg.map((q) =>
      '<button type="button" class="chipBtn" data-act="' +
      (q.includes('ارفع شكواي') ? 'aiEscalate' : q.includes('اطلب هدية') ? 'aiGift' : 'aiChip') + '" data-q="' + esc(q) + '">' +
      esc(q) + '</button>').join('') + '</div>' +
    '<div class="composer aiComposer">' +
    '<input id="aiText" placeholder="تحدث مع ليان…" maxlength="500" autocomplete="off" autocapitalize="off" autocorrect="off">' +
    '<button class="sendBtn" data-act="aiSend">إرسال</button></div>';
  const box = document.getElementById('aiBox');
  if (box) box.scrollTop = box.scrollHeight;
  window.scrollTo(0, 0);
}
async function aiEscalate() {
  if (aiBusy) return;
  const last = [...aiMsgs].reverse().find((m) => m.from === 'me' &&
    !m.text.includes('ارفع شكواي') && m.text.trim().length >= 3);
  if (!last) {
    aiMsgs.push({ from: 'ai', at: Date.now(),
      text: 'حدّثني مشكلتك أول بجملة واضحة، ثم اضغط «📨 ارفع شكواي للمالك» وأنا بوصلها له بنفسي 🌟' });
    aiSave(); if (view === 'ai') renderAiRoom();
    return;
  }
  aiBusy = true; renderAiRoom();
  try {
    const r = await api('/api/community/complaint', { text: last.text });
    aiMsgs.push({ from: 'ai', at: Date.now(),
      text: r.message || 'خلاص، وصلتها لصاحب المنصة بنفسي 📨 أول ما تنحل بيوصلك إشعار، وأنا متابعتها معك.' });
    toast('وصلتها لصاحب المنصة 📨');
  } catch (err) {
    aiMsgs.push({ from: 'ai', at: Date.now(), text: err.message });
  }
  aiBusy = false; aiSave();
  if (view === 'ai') renderAiRoom();
}
async function aiGift() {
  if (aiBusy) return;
  aiMsgs.push({ from: 'me', text: '🎁 اطلب هدية من ليان', at: Date.now() });
  aiBusy = true; aiSave(); renderAiRoom();
  try {
    const r = await api('/api/community/liyan-gift', {});
    aiMsgs.push({ from: 'ai', text: r.message, at: Date.now() });
    toast('🎁 وصلتك هدية ليان');
    load();
  } catch (err) {
    aiMsgs.push({ from: 'ai', text: err.message, at: Date.now() });
  }
  aiBusy = false; aiSave();
  if (view === 'ai') renderAiRoom();
}
async function aiPollVisit(visitId) {
  for (let i = 0; i < 30; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    try {
      const r = await api('/api/community/liyan-visit?id=' + encodeURIComponent(visitId));
      if (r.liyanStatus) data.liyanStatus = r.liyanStatus;
      const v = r.visit;
      if (v && ['done', 'escalated', 'failed'].includes(v.status)) {
        aiMsgs.push({ from: 'ai', at: Date.now(), text: v.outcomeText || 'عادت لغرفتي 🟢' });
        aiSave();
        if (view === 'ai') renderAiRoom(); else toast('ليان عادت من المجموعة 🟢');
        load();
        return;
      }
      if (view === 'ai') renderAiRoom();
    } catch (err) { return; }
  }
}
async function aiAsk(text) {
  const q = String(text || '').trim().slice(0, 500);
  if (!q || aiBusy) return;
  if (q.includes('ارفع شكواي')) { await aiEscalate(); return; }
  aiMsgs.push({ from: 'me', text: q, at: Date.now() });
  aiBusy = true; aiSave(); renderAiRoom();
  try {
    const history = aiMsgs.slice(0, -1).slice(-24)
      .map((m) => ({ from: m.from, text: m.text, at: m.at }));
    const r = await api('/api/community/ai',
      { text: q, history, contextRoomId: aiContext ? aiContext.roomId : '' });
    if (r.liyanStatus) data.liyanStatus = r.liyanStatus;
    aiMsgs.push({ from: 'ai', text: r.reply, at: Date.now() });
    if (r.visit && r.visit.id) { aiContext = null; aiPollVisit(r.visit.id); }
    if (Array.isArray(r.suggestions) && r.suggestions.length) {
      aiSugg = r.suggestions.slice(0, 6);
      try { localStorage.setItem('majtamaiAiSugg', JSON.stringify(aiSugg)); } catch (e) {}
    }
  } catch (err) {
    aiMsgs.push({ from: 'ai', at: Date.now(),
      text: 'آسفة، حدث خلل ولم يصلني كلامك 🙏 حاول مرة تانية بعد شوي، أنا هنا ما ذهبت لمكان.' });
  }
  aiBusy = false; aiSave();
  if (view === 'ai') renderAiRoom();
}

/* 🧭 اكتشف: ليس كل المجتمعات تظهر مرة واحدة — أربعة أربعة يتبدلوا تلقائيًا،
 * الترتيب حسب تفاعل المجتمع (activityScore)، والظهور المضمون فقط
 * لصاحب المجتمع وللي منضم لمجتمعه بكل دفعة. مجتمعات الأساس بملكية مالك المنصة ما تنحجز له
 * حتى يرى مجتمعات الناس كمان؛ إذا انتقلت قيادتها لشخص تنحجز لصاحبها. */
const DISC_PAGE_SIZE = 4;
const DISC_ROTATE_MS = 6000;
function discIsOwn(c) {
  return Boolean(data.me && c && c.owner &&
    String(c.owner).toLowerCase() === String(data.me.username).toLowerCase() &&
    !(c.seed && data.me.isOwner));
}
function discSorted(list) {
  return [...(list || data.communities)].sort((a, b) =>
    (b.activityScore || 0) - (a.activityScore || 0) ||
    (COMM_LANG_FIRST[lang] ? (b.id === COMM_LANG_FIRST[lang] ? 1 : 0) -
      (a.id === COMM_LANG_FIRST[lang] ? 1 : 0) : 0) ||
    (b.voiceCount || 0) - (a.voiceCount || 0) ||
    (b.memberCount || 0) - (a.memberCount || 0) ||
    (b.lastActivity || 0) - (a.lastActivity || 0));
}
function discBatches() {
  const sorted = discSorted();
  if (sorted.length <= DISC_PAGE_SIZE) return sorted.length ? [sorted] : [];
  const own = sorted.filter(discIsOwn);
  // الظهور المضمون فقط لصاحب المجتمع وللي منضم لمجتمعه: مجتمعه أولًا
  // ثم الذي منضم إلو، بمكان ثابت واحد فقط حتى ثلاثة من الأربعة يتبدلوا
  // بوضوح كل مرة؛ والباقي من مجتمعاته/انضماماته بأولوية التبديل.
  // غيرهم يرى المجتمع بالتبديل العادي حسب التفاعل حتى يستطيع ينضم له.
  // مجتمعات الأساس ما تنحجز لمالك المنصة حتى يرى مجتمعات الناس.
  const joined = sorted.filter((c) => c.joined && !discIsOwn(c) &&
    !(c.seed && data.me && data.me.isOwner));
  const candidates = [...own, ...joined];
  const pinned = candidates.slice(0, 1);
  const pool = [...candidates.slice(1),
    ...sorted.filter((c) => !candidates.includes(c))];
  const batches = [];
  const slots = DISC_PAGE_SIZE - pinned.length;
  // نافذة دائرية: كل دفعة تختلف عن الذي قبلها حتى آخر دفعة،
  // بلا تكرار نفس المجتمعات بشكل يظهر كأنو ما تبدّل شيء.
  for (let i = 0; i < pool.length; i += slots) {
    const batch = [...pinned];
    for (let j = 0; j < slots; j++) batch.push(pool[(i + j) % pool.length]);
    batches.push(batch);
  }
  return batches;
}
function paintDiscGrid() {
  const grid = document.getElementById('discGrid');
  if (!grid) return;
  const batches = discBatches();
  if (!batches.length) { grid.innerHTML = '<p class="empty">لا يوجد مجتمعات بعد.</p>'; return; }
  if (discPage >= batches.length) discPage = 0;
  grid.innerHTML = batches[discPage].map(commCard).join('');
  grid.classList.remove('discSwap'); void grid.offsetWidth; grid.classList.add('discSwap');
  const dots = document.getElementById('discDots');
  if (dots) {
    dots.innerHTML = batches.length > 1 ? batches.map((_, i) =>
      '<button type="button" class="discDot' + (i === discPage ? ' on' : '') +
      '" data-act="discPage" data-page="' + i + '" aria-label="' + (i + 1) + '"></button>').join('') : '';
  }
}
function startDiscRotation(force) {
  // المؤقّت ما يموت ولا يتصفّر مع كل إعادة رسم: إعادة الرسم المتكررة أو
  // لمس الشاشة للتمرير كانت تأجّل التبديل بلا نهاية عند يونس.
  if (discTimer && !force) return;
  clearInterval(discTimer);
  discTimer = setInterval(() => {
    const grid = document.getElementById('discGrid');
    if (view !== 'discover' || !grid || discPointerDown) return;
    const search = document.getElementById('search');
    if (document.hidden || (search && search.value.trim())) return;
    const count = discBatches().length;
    if (count <= 1) return;
    discPage = (discPage + 1) % count;
    paintDiscGrid();
  }, DISC_ROTATE_MS);
}
function hotGroupRows() {
  // 🔥 أي مجموعة نشط ومتفاعل: صوت الآن ومشاهدة تعمل ودردشة آخر ٢٤ ساعة
  // (activityScore من السيرفر)، مرتب من الأكثر تفاعلًا.
  const rows = [];
  for (const c of data.communities || []) {
    if (c.banned) continue;
    for (const g of c.groups || []) {
      const score = typeof g.activityScore === 'number' ? g.activityScore
        : (g.voiceCount || 0) * 20 + (g.watchActive ? 10 : 0) +
          (g.lastChat && Date.now() - g.lastChat.at < 864e5 ? 5 : 0);
      rows.push({ c, g, score });
    }
  }
  rows.sort((a, b) => b.score - a.score ||
    (b.g.voiceCount || 0) - (a.g.voiceCount || 0) ||
    (b.g.lastActivity || (b.g.lastChat ? b.g.lastChat.at : 0)) -
    (a.g.lastActivity || (a.g.lastChat ? a.g.lastChat.at : 0)));
  return rows;
}
function hotBatches() {
  // المجموعات كلهم يتبدلوا تلقائيًا مثل المجتمعات (أربعة أربعة)،
  // لا يوجد مجموعة ثابت: يصير مجموعات أخرى بمطرحهم كل مرة.
  const pool = hotGroupRows();
  if (pool.length <= DISC_PAGE_SIZE) return pool.length ? [pool] : [];
  const batches = [];
  const slots = DISC_PAGE_SIZE;
  for (let i = 0; i < pool.length; i += slots) {
    const batch = [];
    for (let j = 0; j < slots; j++) batch.push(pool[(i + j) % pool.length]);
    batches.push(batch);
  }
  return batches;
}
function hotGroupCard(row, top) {
  const { c, g } = row;
  return '<button type="button" class="mrow hotGroup ' + colorClass(g.id ? { id: g.id } : c) +
    '" data-act="openChat" data-id="' + c.id + '" data-group="' + g.id + '">' +
    coverThumb(g.cover, g.icon) + '<span class="grow"><span class="hotName">' + esc(g.name) + '</span>' +
    (top ? ' <span class="badge mod">🔥 الأكثر تفاعلًا</span>' : '') +
    '<div class="sub hotSub"><span class="hotSubMove">مجموعة داخل ' + esc(c.icon) + ' ' + esc(c.name) +
    (g.voiceCount ? ' · 🎙️ ' + g.voiceCount + ' في الصوت الآن' : '') +
    (g.watchActive ? ' · 🎬 مشاهدة تعمل' : '') +
    (!g.voiceCount && !g.watchActive ? ' · 🔥 متفاعل' : '') +
    (g.lastChat ? ' · ' + timeAgo(g.lastChat.at) : '') +
    '</span></div></span><span class="enter">ادخل المجموعة ⬅️</span></button>';
}
function paintHotGroups() {
  const box = document.getElementById('hotRotate');
  if (!box) return;
  const batches = hotBatches();
  if (!batches.length) { box.innerHTML = ''; }
  else {
    if (hotPage >= batches.length) hotPage = 0;
    box.innerHTML = batches[hotPage].map((row, i) => hotGroupCard(row, hotPage === 0 && i === 0)).join('');
    box.classList.remove('hotSwap'); void box.offsetWidth; box.classList.add('hotSwap');
  }
  const dots = document.getElementById('hotDots');
  if (dots) {
    dots.innerHTML = batches.length > 1 ? batches.map((_, i) =>
      '<button type="button" class="discDot' + (i === hotPage ? ' on' : '') +
      '" data-act="hotPage" data-page="' + i + '" aria-label="' + (i + 1) + '"></button>').join('') : '';
  }
}
function startHotRotation(force) {
  if (hotTimer && !force) return;
  clearInterval(hotTimer);
  hotTimer = setInterval(() => {
    const box = document.getElementById('hotRotate');
    if (view !== 'discover' || !box || hotPointerDown || document.hidden) return;
    const count = hotBatches().length;
    if (count <= 1) return;
    hotPage = (hotPage + 1) % count;
    paintHotGroups();
  }, DISC_ROTATE_MS);
}
function hotGroupsHtml() {
  // 🔥 في مكان ما علّم يونس تحت «اكتشف المجتمعات» مباشرة. كل المجموعات
  // ملوّنة وكتابتها متحركة ويتبدلوا كلهم، لا يوجد ثابت.
  const rows = hotGroupRows();
  return '<h3 class="section hotTitle">🔥 مجموعات نشطة ومتفاعلة</h3>' +
    (rows.length
      ? (rows.length > DISC_PAGE_SIZE
          ? '<p class="discHint">🔄 كل أربعة مجموعات يتبدلوا لحالهم كل ست ثواني 🔥</p>' : '') +
        '<div id="hotRotate"></div><div class="discDots" id="hotDots"></div>'
      : '<p class="empty">لا يوجد مجموعات بعد نشطة هسه، ادخل مجتمع وافتح مجموعة وحرّكه 🌟</p>');
}
function renderDiscoverHome() {
  view = 'discover'; currentComm = null; setNav();
  const mine = data.communities.filter((c) => c.joined);
  const trending = [...data.communities]
    .sort((a, b) => (b.activityScore || 0) - (a.activityScore || 0)).slice(0, 4);
  const xp = data.me && data.me.xp;
  app.innerHTML = videoFeedHtml() +
     '<h2 class="section">🧭 اكتشف المجتمعات</h2><button type="button" class="btn ghost" data-act="openAi">🛟 غرفة المساعدة — ليان (ثابتة مع المجموعات)</button>' + hotGroupsHtml() +
    (data.communities.length > DISC_PAGE_SIZE
      ? '<p class="discHint">🔄 أربعة أربعة يتبدلوا لحالهم حسب تفاعل المجتمع 🔥' +
        (data.communities.some((c) => discIsOwn(c) || c.joined) ? ' · ومجتمعك والذي منضم لهم يضلوا يبينولك 👑' : '') + '</p>' : '') +
    '<div class="grid" id="discGrid"></div><div class="discDots" id="discDots"></div>' +
    '<div class="ownBox createCommBox"><h2 class="section">➕ إنشاء مجتمع</h2>' +
    '<p class="discHint">أنشئ مجتمعك مجانًا وكن قائده 👑</p>' + createCommHtml() + '</div>' +
    (trending.some((c) => c.activityScore > 0)
      ? '<h2 class="section">🔥 نشط الآن</h2><div class="strip">' +
        trending.filter((c) => c.activityScore > 0).map((c) =>
          '<button type="button" class="chip ' + colorClass(c) + '" data-act="openComm" data-id="' + c.id +
          '">' + esc(c.icon) + ' ' + esc(c.name) +
          (c.voiceCount ? ' 🎙️' + c.voiceCount : ' 🔥') + '</button>').join('') + '</div>' : '') +
    (mine.length ? '<h2 class="section">🏠 مجتمعاتي</h2><div class="strip">' +
      mine.map((c) => '<button type="button" class="chip ' + colorClass(c) + '" data-act="openComm" data-id="' + c.id +
        '">' + esc(c.icon) + ' ' + esc(c.name) + '</button>').join('') +
      '</div>' : '') +
    '<input class="search" id="search" placeholder="🔍 ابحث على مجتمع">';

  paintChatBadge(); paintNotifBadge(); bindCreateComm();
  paintDiscGrid(); startDiscRotation(); paintHotGroups(); startHotRotation();
  const discGridEl = document.getElementById('discGrid');
  if (discGridEl) {
    // فقط والإصبع نازل فعليًا؛ أول ما يرفع أو يبدأ التمرير يرجع التبديل.
    // (قبل: كل لمسة/تمرير توقف التبديل ١٥ ثانية، فما كان يتبدل أبدًا.)
    discGridEl.addEventListener('pointerdown', () => { discPointerDown = true; });
    const discRelease = () => {
      if (!discPointerDown) return;
      discPointerDown = false;
      startDiscRotation(true);
    };
    discGridEl.addEventListener('pointerup', discRelease);
    discGridEl.addEventListener('pointercancel', discRelease);
    discGridEl.addEventListener('pointerleave', discRelease);
  }
  const hotEl = document.getElementById('hotRotate');
  if (hotEl) {
    hotEl.addEventListener('pointerdown', () => { hotPointerDown = true; });
    const hotRelease = () => {
      if (!hotPointerDown) return;
      hotPointerDown = false;
      startHotRotation(true);
    };
    hotEl.addEventListener('pointerup', hotRelease);
    hotEl.addEventListener('pointercancel', hotRelease);
    hotEl.addEventListener('pointerleave', hotRelease);
  }
  document.querySelectorAll('.challengeFill').forEach((el) => {
    el.style.width = (el.dataset.pct || 0) + '%';
  });
  const storyFile = document.getElementById('storyFile');
  if (storyFile) storyFile.addEventListener('change', async () => {
    const file = storyFile.files && storyFile.files[0];
    if (!file) return;
    try {
      storyImage = await compressAvatar(file);
      const st = document.getElementById('storyImgState');
      if (st) st.textContent = '✅ الصورة جاهزة';
    } catch (err) { toast(err.message); }
  });
  const peopleSearch = document.getElementById('peopleSearch');
  if (peopleSearch) {
    let peopleTimer = null;
    let peopleSeq = 0;
    peopleSearch.addEventListener('input', () => {
      clearTimeout(peopleTimer);
      const seq = ++peopleSeq;
      peopleTimer = setTimeout(async () => {
        const q = peopleSearch.value.trim();
        const box = document.getElementById('peopleResults');
        if (!box) return;
        if (q.length < 1) { box.innerHTML = ''; return; }
        try {
          const r = await api('/api/community/people?q=' + encodeURIComponent(q));
          if (seq !== peopleSeq || peopleSearch.value.trim() !== q) return;
          box.innerHTML = r.people.length
            ? '<div class="nearbyBox">' + r.people.map((pp) =>
              '<button type="button" class="mrow nearbyRow peopleRow" data-act="profile" data-user="' + esc(pp.username) + '">' +
              avaHtml(pp.avatar, pp.isOwner ? '👑' : '👤', pp.frame) +
              '<span class="grow"><b>' + esc(pp.username) + '</b>' + handleHtml(pp.handle) +
              (pp.isGuest ? ' <span class="badge mod">حساب زائر قديم</span>' : '') +
              (pp.isFriend ? ' <span class="badge mod">🤝 صديق</span>' : '') +
              '<div class="sub">⭐ مستوى ' + pp.level + ' · ' + pp.points + ' نقطة</div></span></button>').join('') + '</div>'
            : '<p class="empty">ما وجدنا شخص بهالاسم.</p>';
        } catch (err) { if (seq === peopleSeq) box.innerHTML = '<p class="empty">' + esc(err.message) + '</p>'; }
      }, 350);
    });
  }
  const search = document.getElementById('search');
  if (search) search.addEventListener('input', () => {
    const q = search.value.trim();
    if (!q) { paintDiscGrid(); }
    else {
      const list = discSorted(data.communities.filter((c) =>
        (c.name || '').includes(q) || (c.desc || '').includes(q)))
        .sort((a, b) => (discIsOwn(b) ? 1 : 0) - (discIsOwn(a) ? 1 : 0));
      document.getElementById('discGrid').innerHTML =
        list.length ? list.map(commCard).join('') : '<p class="empty">ما وجدنا مجتمع بهالاسم.</p>';
      const dots = document.getElementById('discDots');
      if (dots) dots.innerHTML = '';
    }
    const postsEl = document.getElementById('discPosts');
    if (postsEl) {
      const found = q ? data.posts.filter((p) =>
        (p.title + ' ' + p.body + ' ' + p.author).includes(q)) : data.posts;
      postsEl.innerHTML = found.length ? found.map(postHtml).join('')
        : '<p class="empty">ما وجدنا منشور بهالكلمة.</p>';
    }
  });
}

function leaderboardHtml() {
  if (!data.leaderboard || !data.leaderboard.length) return '';
  return '<div class="ownBox membersBox"><h2 class="section">👥 الأعضاء الأكثر نشاطًا 🏆</h2><div class="nearbyBox">' +
    data.leaderboard.map((u, i) =>
      '<div class="mrow nearbyRow">' + avaHtml(u.avatar, i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '⭐', u.frame) +
      '<span class="grow"><b>' + esc(u.username) + '</b>' + handleHtml(u.handle) +
      '<div class="sub">مستوى ' + u.level + (u.streak ? ' · 🔥 ' + u.streak + ' يوم' : '') + '</div></span>' +
      '<b>' + u.points + ' نقطة</b></div>').join('') + '</div></div>';
}
function nearbyHtml() {
  const people = nearbyState.people.length
    ? nearbyState.people.map((p) =>
      '<div class="mrow nearbyRow">' + avaHtml(p.avatar, p.isOwner ? '👑' : '👤', p.frame) +
      '<span class="grow"><b>' + esc(p.username) + '</b>' + handleHtml(p.handle) +
      (p.isGuest ? ' <span class="badge mod">حساب زائر قديم</span>' : '') +
      '<div class="sub">📍 ' + esc(p.band) + '</div></span>' +
      (p.canFollow
        ? '<button class="btn small" data-act="nearbyFollow" data-user="' + esc(p.username) + '">' +
          (p.followedByMe ? '✅ تتابع' : '➕ طلب صداقة') + '</button>'
        : '<span class="sub">حساب زائر قديم</span>') +
      '</div>').join('')
    : (nearbyState.enabled
      ? '<p class="empty">لا يوجد أحد بعد قريب مفعّل الميزة. ادعُ أصدقائك يجربوا 🌟</p>' : '');
  return '<h2 class="section">📍 أصدقاء بالقرب</h2><div class="nearbyBox">' +
    '<p class="voiceHint">اختياري وبإذنك فقط. منشوف منطقة تقريبية ومسافة تقريبية ' +
    '(مثل ٥–١٥ كم) — موقعك الدقيق ما يظهر لأحد أبدًا، وتستطيع توقفها أي وقت.</p>' +
    (nearbyState.enabled
      ? '<div class="actions voiceActions">' +
        '<button class="btn green" data-act="nearbyOn">' + (nearbyState.busy ? 'جاري التحديث…' : '🔄 حدّث القريبين') + '</button>' +
        '<button class="btn ghost" data-act="nearbyOff">إيقاف وحذف موقعي</button></div>'
      : '<button class="btn green voiceJoin" data-act="nearbyOn">' +
        (nearbyState.busy ? 'جاري طلب إذن الموقع…' : '📍 فعّل أصدقاء بالقرب') + '</button>') +
    people + '</div>';
}
async function enableNearby() {
  if (!data.me) { requireLoginUi(); return; }
  if (!navigator.geolocation) { toast('متصفحك ما يدعم الموقع.'); return; }
  nearbyState.busy = true; if (view === 'discover') renderDiscover();
  navigator.geolocation.getCurrentPosition(async (pos) => {
    try {
      // نرسل إحداثيات مقربة أصلًا من الجهاز (~5كم) ليس الموقع الدقيق
      const coarse = (n) => Math.round(n * 20) / 20;
      const r = await api('/api/community/nearby', {
        enabled: true,
        lat: coarse(pos.coords.latitude), lng: coarse(pos.coords.longitude),
      });
      nearbyState = { enabled: true, people: r.people || [], busy: false };
      toast('✅ شفنا القريبين منك بمسافة تقريبية فقط');
    } catch (err) {
      nearbyState.busy = false;
      toast(err.message || 'ما استطعنا نشوف القريبين.');
    }
    if (view === 'discover') renderDiscover();
  }, () => {
    nearbyState.busy = false;
    toast('ما عطيت إذن الموقع، عادي — الميزة اختيارية.');
    if (view === 'discover') renderDiscover();
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}
async function disableNearby() {
  try {
    await api('/api/community/nearby', { enabled: false });
  } catch (e) {
    // ما ندّعي الحذف إذا الطلب فشل: الميزة تبقى مفعّلة حتى ينجح فعلًا
    toast('ما استطعنا نحذف موقعك هسه، حاول مرة أخرى 📍');
    return;
  }
  nearbyState = { enabled: false, people: [], busy: false };
  toast('انوقفت الميزة وانحذف موقعك التقريبي.');
  if (view === 'discover') renderDiscover();
}

function renderDiscover() { renderDiscoverHome(); }
async function renderComm(id, skipLoad) {
  view = 'comm'; currentComm = id; setNav();
  // افتح فورًا من البيانات المحمّلة حتى الضغطة تظهر شغالة، لاحقًا حدّث من السيرفر
  let c = commById(id);
  if (c) paintComm(c);
  const paintedFirst = Boolean(c);
  window.scrollTo(0, 0);
  if (!skipLoad) {
    try { await load(id); } catch (err) { if (!c) throw err; }
    c = commById(id);
    if (!c) { renderDiscover(); return; }
    if (currentRoom && !groupById(c, currentRoom)) currentRoom = null;
    if (view === 'comm' && currentComm === id) {
      // رسم ثانٍ كامل يدمّر iframe المشاهدة ويعيد الفيديو من البداية:
      // إذا الإطار يعمل بنفس الغرفة، حدّث المشاهدة/الدردشة فقط بلا إعادة بناء
      const frame = document.getElementById('watchFrame');
      if (paintedFirst && commTab === 'room' && watch.active && frame &&
          watch.commId === roomIdOf(c)) {
        refreshWatch(c);
        refreshChat(roomIdOf(c));
      } else paintComm(c);
    }
  }
}
function paintComm(c) {
  const prevChat = document.getElementById('chatText');
  const prevChatText = prevChat ? prevChat.value : '';
  // الملكية بالهوية من السيرفر ليس بتشابه الاسم: منتحل بنفس الاسم ما يرى زر الحذف
  const canDelete = data.me && (data.me.isOwner || c.isLeader);
  const curGroup = groupById(c, currentRoom);
  const rid = roomIdOf(c);
  const voiceN = (voiceActive() && voice.commId === rid) ? voice.peers.length
    : (curGroup ? (curGroup.voiceCount || 0) : (c.voiceCount || 0));
  const tabBtn = (tab, label) =>
    '<button class="roomTab' + (commTab === tab ? ' active' : '') +
    '" data-act="tab" data-tab="' + tab + '">' + label + '</button>';
  const canCover = curGroup ? Boolean(curGroup.canCover) : Boolean(c.canCover);
  // صورة الواجهة تظهر خارجًا فقط (بطاقات وقوائم)، ليس داخل المجموعة — داخلًا زر صغير للتغيير فقط
  app.innerHTML =
    '<div class="roomTop">' +
    '<div class="roomHead ' + colorClass(c) + '">' +
    '<button class="iconBtn" data-act="' + (curGroup ? 'backGroup' : 'back') +
      '" title="رجوع" aria-label="رجوع">⬅️</button>' +
    '<div class="roomHeadIcon">' + esc(curGroup ? curGroup.icon : c.icon) + '</div>' +
    '<div class="roomHeadText"><h2>' + esc(curGroup ? curGroup.name : c.name) + '</h2>' +
    '<p>' + (curGroup
      ? 'مجموعة داخل ' + esc(c.icon) + ' ' + esc(c.name) + ' · 🎤 المضيف ' + esc(curGroup.owner) +
        ((curGroup.hosts || []).length
          ? ' · 🎤 المضيفون ' + curGroup.hosts.map((h) => esc(h.username)).join('، ') : '')
      : '👥 ' + c.memberCount + ' عضو · 👑 القائد المالك ' + esc(c.owner) +
        ((c.leaders || []).length ? ' · ⭐ القادة ' + c.leaders.map((l) => esc(l.username) + ' (' + l.number + ')').join('، ') : '') +
        ((c.coordinators || []).length ? ' · 🛡️ المنسقون ' + c.coordinators.map((l) => esc(l.username) + ' (' + l.number + ')').join('، ') : '')) +
    (voiceN ? ' · 🎙️ ' + voiceN + ' في الصوت' : '') +
    (data.liyanStatus && data.liyanStatus.state === 'visiting' && data.liyanStatus.roomId === rid
      ? ' · ليان هنا ترى المشكلة 🟢' : '') + '</p>' +
    (!curGroup && c.desc ? '<p class="roomDesc">' + esc(c.desc || '') + '</p>' : '') + '</div>' +
    '<button class="iconBtn" data-act="shareComm" data-id="' + c.id + '" data-name="' +
      esc(curGroup ? curGroup.name : c.name) + '" data-group="' + (curGroup ? curGroup.id : '') +
      '" title="ادعُ أصدقائك" aria-label="ادعُ أصدقائك">📤</button>' +
    '<button class="iconBtn" data-act="copyLink" data-id="' + c.id +
      '" data-group="' + (curGroup ? curGroup.id : '') +
      '" title="انسخ رابط المجموعة" aria-label="انسخ رابط المجموعة">🔗</button>' +
    (canCover
      ? '<label class="iconBtn avatarPick" title="صورة الواجهة" aria-label="صورة الواجهة">🖼️' +
        '<input type="file" class="coverFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden ' +
        'data-kind="' + (curGroup ? 'group' : 'comm') + '" data-id="' +
        (curGroup ? curGroup.id : c.id) + '"></label>'
      : '') +
    (data.me && (data.me.isOwner || c.isAnyLeader)
      ? '<button class="iconBtn" data-act="editComm" data-id="' + c.id +
        '" title="تعديل المجتمع" aria-label="تعديل المجتمع">✏️</button>' : '') +
    (canDelete
      ? '<button class="iconBtn" data-act="deleteComm" data-id="' + c.id +
        '" title="أغلق المجتمع" aria-label="أغلق المجتمع">🔒</button>' : '') +
    '</div>' +
    '<div class="roomTabs">' +
    tabBtn('room', '💬 الغرفة' + (voiceN ? ' 🎙️' + voiceN : '')) +
    tabBtn('groups', '👥 مجموعات' + ((c.groups || []).length ? ' (' + c.groups.length + ')' : '')) +
    tabBtn('posts', '📰 المنشورات') +
    tabBtn('members', '👥 الأعضاء') +
    tabBtn('polls', '📊 استطلاعات') +
    tabBtn('wiki', '📚 ويكي') +
    (!c.joined
      ? '<button class="roomTab joinTab" data-act="join" data-id="' + c.id + '">✅ انضم مجانًا</button>'
      : (data.me && !c.isLeader
        ? '<button class="roomTab" data-act="leave" data-id="' + c.id + '">اترك</button>' : '')) +
    '</div></div>' +
    (data.me && data.me.isOwner
      ? '<div class="ownerBar"><b>👑 خيارات المالك</b>' +
        '<button class="btn small" data-act="tab" data-tab="members">👥 الأعضاء: حظر/طرد/مشرفين' +
        (curGroup ? '/نقل المجموعة' : '') + '</button>' +
        '<button class="btn small" data-act="tab" data-tab="members">👑 خذ المجتمع لنفسك أو أعطه لغيره</button>' +
        (curGroup
          ? '<button class="btn red small" data-act="deleteGroup" data-id="' + curGroup.id +
            '" data-name="' + esc(curGroup.name) + '">🔒 أغلق المجموعة</button>'
          : '') +
        '<button class="btn red small" data-act="deleteComm" data-id="' + c.id + '">🔒 أغلق المجتمع</button>' +
        '<span class="sub">من الأعضاء: عيّن 🌐 مشرف عام أو ⭐ قائد أو 🛡️ منسق، اطرد واحظر أي عضو،' +
        (curGroup ? ' وخذ المجموعة من صاحبه «' + esc(curGroup.owner) + '» وأعطه لمن تريد بزر «🎤 خذ المجموعة وأعطه له» عند كل عضو، وخذ المجتمع من قائده الحالي «' + esc(c.owner) + '» وأعطها لأي عضو بزر «👑 خذ المجتمع وأعطه له» عند كل عضو.' : ' وخذ المجتمع من قائده الحالي «' + esc(c.owner) + '» وأعطها لأي عضو بزر «👑 خذ المجتمع وأعطه له» عند كل عضو، وتستطيع تغلق المجتمع بزر «🔒 أغلق المجتمع» وتعيده من المغلقات في ملفك.') +
        '</span></div>'
      : (curGroup && curGroup.canTransfer
        ? '<div class="ownerBar"><b>🎤 خيارات القادة والمنسقين</b>' +
          '<button class="btn small" data-act="tab" data-tab="members">🎤 خذ المجموعة من صاحبه وأعطه لغيره</button>' +
          '<span class="sub">أنت قائد/منسق بهالمجتمع: من الأعضاء، عند كل عضو زر «🎤 خذ المجموعة وأعطه له» حتى تأخذ مجموعة «' +
          esc(curGroup.name) + '» من صاحبه «' + esc(curGroup.owner) + '» وتعطيه لمن تريد.</span></div>'
        : '')) +
    (c.welcome ? '<p class="welcomeMsg slim">📌 ' + esc(c.welcome) + '</p>' : '') +
    (c.banned ? '<p class="welcomeMsg slim">🚫 أنت محظور من هذا المجتمع.</p>' : '') +
    scheduleEventHtml(c, curGroup) +
    '<div id="commBody"></div>';
  if (commTab === 'edit') renderCommEdit(c);
  else if (commTab === 'groups') renderCommGroups(c);
  else if (commTab === 'room') renderCommRoom(c, prevChatText);
  else if (commTab === 'posts') renderCommPosts(c);
  else if (commTab === 'members') renderCommMembers(c);
  else if (commTab === 'polls') renderCommPolls(c);
  else renderCommWiki(c);
  bindCoverInputs();
}
function scheduleEventHtml(c, curGroup) {
  const mine = (data.events || []).filter((e) => e.commId === c.id && e.startsAt > Date.now() &&
    (!curGroup || e.groupId === curGroup.id));
  const canSchedule = data.me && (data.me.isOwner || data.me.isGlobalMod || c.isAnyLeader ||
    c.isCoordinator || (curGroup && curGroup.isHost));
  if (!mine.length && !canSchedule) return '';
  return '<div class="reports eventBox"><h3>🌙 أمسيات ' + esc(curGroup ? curGroup.name : c.name) + '</h3>' +
    (mine.length ? mine.map(eventRowHtml).join('')
      : '<p class="sub">لا يوجد أمسية بعد مجدولة هنا.</p>') +
    (canSchedule
      ? '<div class="row eventForm"><input id="eventTitle" class="growInput" maxlength="80" placeholder="عنوان السهرة، مثل: أمسية سوالف وضحك 🌙">' +
        '<input id="eventWhen" type="datetime-local">' +
        '<button class="btn green small" data-act="scheduleEvent" data-id="' + c.id +
        '" data-group="' + (curGroup ? curGroup.id : '') + '">🌙 جدوِل أمسية</button></div>' +
        '<p class="sub">الأمسية تظهر في اكتشف «🌙 أمسيات جاية» للكل، والذي يفعّل «🔔 ذكّرني» يصله إشعار قبلها بساعة.</p>'
      : '') + '</div>';
}
function bindCoverInputs() {
  document.querySelectorAll('.coverFile').forEach((f) => {
    if (f.dataset.bound) return;
    f.dataset.bound = '1';
    f.addEventListener('change', async () => {
      const file = f.files && f.files[0];
      if (!file) return;
      try {
        const cover = await compressCover(file);
        await api(f.dataset.kind === 'group'
          ? '/api/community/group-cover' : '/api/community/cover',
          { id: f.dataset.id, cover });
        toast('🖼️ انحطت صورة الواجهة');
        await renderComm(currentComm);
      } catch (err) { toast(err.message); }
    });
  });
}
function renderCommGroups(c) {
  const body = document.getElementById('commBody');
  if (!body) return;
  const groups = c.groups || [];
  const row = (g) => {
    const sub = (g.voiceCount ? '🎙️ ' + g.voiceCount + ' في الصوت · ' : '') +
      (g.watchActive ? '🎬 مشاهدة تعمل · ' : '') +
      (g.lastChat ? esc(g.lastChat.author) + ': ' + esc(g.lastChat.text) + ' · ' + timeAgo(g.lastChat.at)
        : 'لا يوجد رسائل، بعد ابدأ الدردشة');
    return '<div class="groupRow">' +
      '<button type="button" class="groupMain" data-act="openGroup" data-id="' + g.id + '">' +
      coverThumb(g.cover, g.icon) + '<span class="grow"><b>' + esc(g.name) + '</b>' +
      '<div class="sub">🎤 المضيف ' + esc(g.owner) +
      ((g.hosts || []).length ? ' · 🎤 المضيفون ' + g.hosts.map((h) => esc(h.username)).join('، ') : '') +
      ' · ' + sub + '</div></span><span>⬅️</span></button>' +
      '<button class="iconBtn" data-act="shareComm" data-id="' + c.id + '" data-name="' + esc(g.name) +
        '" data-group="' + g.id + '" title="شارك رابط المجموعة" aria-label="شارك رابط المجموعة">📤</button>' +
      '<button class="iconBtn" data-act="copyLink" data-id="' + c.id + '" data-group="' + g.id +
        '" title="انسخ رابط المجموعة" aria-label="انسخ رابط المجموعة">🔗</button>' +
      (g.canCover
        ? '<label class="iconBtn avatarPick" title="صورة واجهة المجموعة" aria-label="صورة واجهة المجموعة">🖼️' +
          '<input type="file" class="coverFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden data-kind="group" data-id="' + g.id + '"></label>'
        : '') +
      (g.canCover && g.cover
        ? '<button class="iconBtn dangerBtn" data-act="coverDelete" data-kind="group" data-id="' + g.id +
          '" title="أزل صورة الواجهة" aria-label="أزل صورة الواجهة">🚫</button>'
        : '') +
      (g.canDelete
        ? '<button class="iconBtn dangerBtn" data-act="deleteGroup" data-id="' + g.id +
          '" data-name="' + esc(g.name) + '" title="أغلق المجموعة" aria-label="أغلق المجموعة">🔒</button>'
        : '') + '</div>';
  };
  body.innerHTML =
    '<div class="groupCreate">' +
    '<input id="groupName" placeholder="اسم المجموعة الجديد" maxlength="40" aria-label="اسم المجموعة الجديد">' +
    '<select id="groupIcon" aria-label="أيقونة المجموعة">' +
    ['💬', '🎙️', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗', '🌟']
      .map((i) => '<option>' + i + '</option>').join('') + '</select>' +
    '<label class="btn ghost small avatarPick groupCoverPick">🖼️ صورة واجهة أو GIF (اختياري)' +
    '<input type="file" id="groupCoverFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden></label>' +
    '<button type="button" id="createGroupBtn" class="btn green createGroupBtn" data-act="createGroup" data-id="' + c.id + '">➕ أنشئ مجموعة</button>' +
    '<span id="groupCoverState" class="sub">' + (pendingGroupCover ? '✅ الصورة جاهزة' : '') + '</span></div>' +
    (pendingGroupCover ? coverImg(pendingGroupCover, 'coverPreview') : '') +
    '<p class="voiceStatus">أي عضو يستطيع ينشئ مجموعة مجانًا بحسابه 🌟</p>' +
    '<button type="button" class="mrow" data-act="openGroup" data-id="">' +
    coverThumb(c.cover, '🏠') + '<span class="grow"><b>الغرفة العامة</b>' +
    '<div class="sub">' + (c.voiceCount ? '🎙️ ' + c.voiceCount + ' في الصوت · ' : '') +
    (c.lastChat ? esc(c.lastChat.author) + ': ' + esc(c.lastChat.text)
      : 'غرفة المجتمع الرئيسية') + '</div></span><span>⬅️</span></button>' +
    (groups.length ? groups.map(row).join('')
      : '<p class="empty">لا يوجد مجموعات بعد بهالمجتمع. افتح أول مجموعة ➕</p>');
  const gn = document.getElementById('groupName');
  if (gn) gn.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const btn = document.getElementById('createGroupBtn');
    if (btn) btn.click();
  });
  const gf = document.getElementById('groupCoverFile');
  if (gf) gf.addEventListener('change', async () => {
    const file = gf.files && gf.files[0];
    if (!file) return;
    try {
      pendingGroupCover = await compressCover(file);
      const st = document.getElementById('groupCoverState');
      if (st) st.textContent = '✅ الصورة جاهزة، بتنحط واجهة لقروبك';
      toast('🖼️ صورة الواجهة جاهزة');
    } catch (err) { toast(err.message); }
  });
  bindCoverInputs();
}
function renderCommEdit(c) {
  const body = document.getElementById('commBody');
  body.innerHTML = '<h2 class="section">✏️ تعديل المجتمع</h2>' +
    '<label>الاسم</label><input id="editName" value="' + esc(c.name) + '">' +
    '<label>الوصف</label><input id="editDesc" value="' + esc(c.desc || '') + '">' +
    '<label>رسالة ترحيب / قوانين قصيرة</label><textarea id="editWelcome" placeholder="مثال: أهلًا بالكل، الاحترام أولًا 🌟">' +
    esc(c.welcome || '') + '</textarea>' +
    '<label>الأيقونة</label><select id="editIcon">' +
    ['🌟', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗']
      .map((i) => '<option' + (i === c.icon ? ' selected' : '') + '>' + i + '</option>').join('') + '</select>' +
    '<label>🖼️ صورة واجهة المجتمع</label>' +
    (c.cover ? coverImg(c.cover, 'coverPreview') : '<p class="empty">لا يوجد صورة بعد واجهة.</p>') +
    '<div class="coverPickRow"><label class="btn ghost small avatarPick">📷 ' +
    (c.cover ? 'غيّر صورة الواجهة' : 'ضع صورة واجهة أو GIF') +
    '<input type="file" class="coverFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden data-kind="comm" data-id="' + c.id + '"></label>' +
    (c.cover ? '<button type="button" class="btn red small" data-act="coverDelete" data-kind="comm" data-id="' + c.id + '">🗑️ أزل الصورة</button>' : '') +
    '</div>' +
    '<button class="btn marginBtn" data-act="saveEdit" data-id="' + c.id + '">حفظ التعديل</button>';
  bindCoverInputs();
}
function renderCommRoom(c, prevChatText) {
  const body = document.getElementById('commBody');
  if (!body) return;
  // شاشة واحدة مثل أمينو: مشاهدة فوق إن شغالة، شريط صوت صغير، فقاعات، وكتابة ثابتة تحت
  body.innerHTML = '<div class="roomScreen"><div id="watchSlot"></div>' +
    '<div id="roomOnlineSlot"></div>' +
    '<div id="voiceSlot"></div><div id="chatSlot" class="roomChat"></div><div id="giftSlot"></div><div id="stickerSlot"></div>' +
    '<div id="composerSlot"></div></div>';
  renderCommVoice(c);
  renderWatch(c);
  renderCommChat(c, prevChatText);
}
function paintComposer(c, prevText) {
  const slot = document.getElementById('composerSlot');
  if (!slot || !c) return;
  const old = document.getElementById('chatText');
  const value = prevText !== undefined ? prevText : (old ? old.value : '');
  const hadFocus = old && document.activeElement === old;
  const rid = roomIdOf(c);
  const mine = voiceActive() && voice.commId === rid;
  if (c.banned) {
    slot.innerHTML = '<div class="composer joinBar"><span class="presenceText">' +
      '🚫 أنت محظور من هذا المجتمع.</span></div>';
    return;
  }
  // الكتابة والصوت والكاميرا والمشاهدة دايمًا بجانب بعض، وأول مشاركة تضمّك مجانًا
  slot.innerHTML = '<div class="composer">' +
    '<button type="button" class="iconBtn micBtn' + (mine ? (voice.canMic && !voice.muted ? ' on' : ' danger') : '') + '" data-act="' +
      (mine ? 'voiceMute' : 'voiceJoin') + '" data-id="' + rid + '" title="' +
      (mine ? (voice.modMuted ? 'كتمك المشرف، بانتظار يفك الكتم عنك'
        : !voice.canMic
        ? (voice.micRequested ? 'طلبت المايك، بانتظار قبول صاحب المجموعة — اضغط للإلغاء' : 'اطلب الميكروفون من صاحب المجموعة')
        : (voice.muted ? 'افتح الميكروفون' : 'اكتم الميكروفون')) : 'اطلب الميكروفون وادخل الصوت') +
      '" aria-label="الميكروفون">' + (mine && !voice.canMic ? (voice.micRequested ? '✋' : '🔇') : (mine && voice.muted ? '🔇' : '🎙️')) + '</button>' +
    '<button type="button" class="iconBtn camBtn' + (mine && voice.camOn ? ' on' : '') + '" data-act="' +
      (mine ? 'voiceCamera' : 'voiceJoinCam') + '" data-id="' + rid +
      '" title="الكاميرا" aria-label="الكاميرا">📷</button>' +
    '<button class="iconBtn' + (watchBoxOpen || watch.active ? ' on' : '') +
      '" data-act="watchBox" data-id="' + rid +
      '" title="مشاهدة يوتيوب معًا" aria-label="مشاهدة يوتيوب معًا">🎬</button>' +
    '<button class="iconBtn' + (giftBoxOpen ? ' on' : '') + '" data-act="giftBox" data-id="' + rid +
      '" title="هدايا وملصقات متحركة" aria-label="هدايا وملصقات متحركة">🎁</button>' +
    '<button type="button" class="iconBtn" data-act="useSound" title="استخدم صوت وصوّر بالكاميرا">🎵</button>' +
    '<button type="button" class="iconBtn" data-act="videoTab" data-tab="live" title="لايف مباشر">🔴</button>' +
    '<input id="chatText" placeholder="اكتب رسالتك…" autocomplete="off" maxlength="1000">' +
    '<button class="sendBtn" data-act="sendChat" data-id="' + rid + '">إرسال</button>' +
    (mine ? '<button class="iconBtn danger" data-act="voiceLeave" ' +
      'title="اطلع من الصوت" aria-label="اطلع من الصوت">📴</button>' : '') +
    '</div>';
  const input = document.getElementById('chatText');
  if (input) {
    input.value = value || '';
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) sendChat(roomIdOf(c));
    });
    if (hadFocus) {
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
    }
  }
  paintGiftBox(c);
  paintStickerBox(c);
}
/* 🎁 هدايا كبيرة مثل تيك توك: رش أموال ورقية/سيارة/حوت/أسد تفقع فقع بالنص مثل الألعاب النارية
 * (ما تذهب يمين ولا يسار)، مع صوت كل هدية مولّد بالمتصفح بلا ملفات خارجية.
 * المرسل يشوفها ويسمعها فورًا، وكل الذي في المجموعة فقط توصل رسالة الهدية بالتحديث
 * (الصوت عندهم يحتاج يكونوا لمسوا الشاشة قبل، قاعدة المتصفحات). */
const ANIMATED_GIFT_KINDS = ['rose', 'coffee', 'star', 'crown', 'rocket', 'envelope', 'hibiscus', 'redrose', 'cherry', 'loveletter', 'kiss', 'beer', 'heartbreak', 'whiskey', 'butterfly', 'heartmend', 'coins', 'heartfire', 'scooter', 'bag', 'heartgift', 'mouth', 'lipbite', 'pinkkiss', 'hearthands', 'hug', 'car', 'octopus', 'whale', 'peacock', 'tiger', 'lion', 'eagle', 'bride', 'groom', 'ship', 'yacht', 'dragon', 'plane'];
const seenGiftFx = new Set();
const giftFxQueue = [];
let giftFxPlaying = false;
let giftAudioCtx = null;
function giftAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!giftAudioCtx) giftAudioCtx = new AC();
    // آيفون: وضع التشغيل حتى صوت الهدية ما ينكتم مع وضع الصامت (بلا كسر الميكروفون)
    try {
      if (navigator.audioSession && navigator.audioSession.type !== 'play-and-record') {
        navigator.audioSession.type = 'playback';
      }
    } catch (e) { /* متصفح ما يدعمها */ }
    if (giftAudioCtx.state === 'suspended') giftAudioCtx.resume().catch(() => {});
    return giftAudioCtx;
  } catch (e) { return null; }
}
/* فتح صوت الهدايا بأول لمسة/ضغطة: المتصفحات (خصوصًا آيفون) ما تشغّل صوت
 * بلا تفاعل، فأي لمسة في البرنامج تفتح الصوت حتى المرسل والذي في المجموعة يسمعون
 * صوت كل هدية فقط تُرسل. */
function unlockGiftAudio() { giftAudio(); }
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', unlockGiftAudio, { passive: true });
  document.addEventListener('touchstart', unlockGiftAudio, { passive: true });
  document.addEventListener('keydown', unlockGiftAudio);
}
function giftNoiseBuffer(ctx) {
  const len = Math.floor(ctx.sampleRate * 1.2);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
function giftTone(ctx, out, type, f0, f1, at, dur, vol) {
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(20, f0), at);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.06, dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g); g.connect(out); o.start(at); o.stop(at + dur + 0.05);
  return o;
}
function giftNoise(ctx, out, at, dur, vol, filterType, f0, f1) {
  const src = ctx.createBufferSource(); src.buffer = giftNoiseBuffer(ctx); src.loop = true;
  const flt = ctx.createBiquadFilter(); flt.type = filterType; flt.Q.value = 0.9;
  flt.frequency.setValueAtTime(f0, at);
  flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(flt); flt.connect(g); g.connect(out);
  src.start(at); src.stop(at + dur + 0.05);
}
/* صوت كل هدية مولّد بـ WebAudio: فقع ألعاب نارية + صوت الهدية نفسها */
function playGiftSound(kind) {
  const ctx = giftAudio();
  if (!ctx) return;
  try {
    const t = ctx.currentTime + 0.02;
    const master = ctx.createGain(); master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    // 💥 فقع الألعاب النارية: فرقعة + دوي منخفض، وفرقعتين صغار بعدها
    giftNoise(ctx, master, t, 0.5, 0.5, 'bandpass', 2400, 300);
    giftTone(ctx, master, 'sine', 150, 42, t, 0.55, 0.65);
    giftNoise(ctx, master, t + 0.55, 0.35, 0.28, 'bandpass', 3000, 500);
    giftNoise(ctx, master, t + 1.1, 0.35, 0.22, 'bandpass', 3400, 600);
    if (kind === 'car') {
      // 🚗 محرك يدعس + زمور مرتين
      const eng = giftTone(ctx, master, 'sawtooth', 55, 55, t + 0.1, 1.7, 0.20);
      const f = eng.frequency;
      f.setValueAtTime(55, t + 0.1);
      f.exponentialRampToValueAtTime(190, t + 0.75);
      f.exponentialRampToValueAtTime(90, t + 1.05);
      f.exponentialRampToValueAtTime(230, t + 1.55);
      f.exponentialRampToValueAtTime(70, t + 1.8);
      giftNoise(ctx, master, t + 0.1, 1.7, 0.10, 'lowpass', 500, 1400);
      for (const at of [t + 1.85, t + 2.25]) {
        giftTone(ctx, master, 'square', 370, 370, at, 0.28, 0.10);
        giftTone(ctx, master, 'square', 466, 466, at, 0.28, 0.10);
      }
    } else if (kind === 'lion') {
      // 🦁 زئير: صوت منخفض خشن يهتز ويعلا ثم ينزل
      const roar = giftTone(ctx, master, 'sawtooth', 85, 85, t + 0.08, 1.9, 0.34);
      const f = roar.frequency;
      f.setValueAtTime(85, t + 0.08);
      f.exponentialRampToValueAtTime(140, t + 0.55);
      f.exponentialRampToValueAtTime(62, t + 1.95);
      const lfo = ctx.createOscillator(); const lfoG = ctx.createGain();
      lfo.frequency.value = 24; lfoG.gain.value = 26;
      lfo.connect(lfoG); lfoG.connect(f); lfo.start(t + 0.08); lfo.stop(t + 2.0);
      giftTone(ctx, master, 'triangle', 170, 120, t + 0.08, 1.9, 0.20);
      giftNoise(ctx, master, t + 0.08, 1.9, 0.20, 'lowpass', 700, 260);
    } else if (kind === 'whale') {
      // 🐋 غناء حوت: نغمة تنزلق طالعة نازلة مع صدى مائي
      const delay = ctx.createDelay(1); delay.delayTime.value = 0.28;
      const fb = ctx.createGain(); fb.gain.value = 0.38;
      const wet = ctx.createGain(); wet.gain.value = 0.45;
      delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(master);
      const sing = ctx.createGain(); sing.connect(master); sing.connect(delay);
      const w1 = giftTone(ctx, sing, 'sine', 520, 520, t + 0.1, 2.3, 0.30);
      const f = w1.frequency;
      f.setValueAtTime(520, t + 0.1);
      f.exponentialRampToValueAtTime(920, t + 0.85);
      f.exponentialRampToValueAtTime(640, t + 1.5);
      f.exponentialRampToValueAtTime(980, t + 1.95);
      f.exponentialRampToValueAtTime(430, t + 2.4);
      giftTone(ctx, sing, 'sine', 1040, 860, t + 0.1, 2.3, 0.07);
    } else if (kind === 'kiss') {
      // 💋 صوت بوسة: ثلاث بوسات "مواه" قصيرة بفرقعة شفاه
      for (const at of [t + 0.12, t + 0.62, t + 1.18]) {
        const smack = giftTone(ctx, master, 'sine', 620, 620, at, 0.24, 0.34);
        const f = smack.frequency;
        f.setValueAtTime(620, at);
        f.exponentialRampToValueAtTime(1320, at + 0.07);
        f.exponentialRampToValueAtTime(310, at + 0.22);
        giftNoise(ctx, master, at, 0.09, 0.20, 'bandpass', 2400, 900);
        giftTone(ctx, master, 'triangle', 980, 520, at + 0.03, 0.16, 0.10);
      }
    } else if (kind === 'bag') {
      // 💰 كيس أموال: ضربة كيس ثقيلة + حفيف أوراق ولمعة
      giftTone(ctx, master, 'sine', 150, 48, t + 0.08, 0.55, 0.62);
      giftTone(ctx, master, 'sine', 120, 44, t + 0.72, 0.5, 0.5);
      for (let i = 0; i < 12; i++) {
        const at = t + 0.12 + i * 0.1 + Math.random() * 0.03;
        giftNoise(ctx, master, at, 0.14, 0.13, 'bandpass', 1700 + Math.random() * 1500, 850);
      }
      giftTone(ctx, master, 'triangle', 1560, 2090, t + 1.15, 0.35, 0.08);
    } else if (kind === 'ship') {
      // 🛳️ بوق سفينة عميق مرتين + صوت مي
      for (const at of [t + 0.12, t + 1.05]) {
        giftTone(ctx, master, 'sawtooth', 98, 92, at, 0.78, 0.30);
        giftTone(ctx, master, 'triangle', 147, 140, at, 0.78, 0.22);
        giftTone(ctx, master, 'sine', 196, 188, at, 0.78, 0.12);
      }
      giftNoise(ctx, master, t + 0.1, 2.1, 0.10, 'lowpass', 650, 320);
    } else if (kind === 'yacht') {
      // 🛥️ بوق يخت + محرك ومي
      for (const at of [t + 0.12, t + 0.72]) {
        giftTone(ctx, master, 'square', 220, 220, at, 0.42, 0.13);
        giftTone(ctx, master, 'square', 330, 330, at, 0.42, 0.10);
      }
      giftTone(ctx, master, 'sawtooth', 72, 150, t + 0.1, 1.8, 0.13);
      giftNoise(ctx, master, t + 0.1, 1.9, 0.13, 'bandpass', 900, 1800);
    } else if (kind === 'plane') {
      // ✈️ محرك طيارة يعلا ويمر مع هواء
      const jet = giftTone(ctx, master, 'sawtooth', 90, 90, t + 0.08, 2.3, 0.16);
      const f = jet.frequency;
      f.setValueAtTime(90, t + 0.08);
      f.exponentialRampToValueAtTime(260, t + 1.0);
      f.exponentialRampToValueAtTime(130, t + 2.35);
      giftNoise(ctx, master, t + 0.08, 2.3, 0.24, 'bandpass', 500, 2600);
      giftNoise(ctx, master, t + 0.7, 1.5, 0.14, 'highpass', 1800, 4200);
    } else if (kind === 'octopus') {
      // 🐙 أخطبوط: فقاعات ماء تطلع وفرقعات صغيرة
      giftNoise(ctx, master, t + 0.08, 2.0, 0.12, 'lowpass', 900, 420);
      for (let i = 0; i < 9; i++) {
        const at = t + 0.12 + i * 0.2;
        giftTone(ctx, master, 'sine', 420 + i * 55, 980 + i * 70, at, 0.18, 0.16);
        giftNoise(ctx, master, at + 0.1, 0.07, 0.08, 'bandpass', 1800, 900);
      }
    } else if (kind === 'butterfly') {
      // 🦋 فراشة: رفرفة خفيفة ولمعات ناعمة
      for (let i = 0; i < 8; i++) giftNoise(ctx, master, t + 0.1 + i * 0.18, 0.12, 0.055, 'bandpass', 2400, 1500);
      [1318, 1568, 2093, 2637, 2093, 1568].forEach((f, i) => giftTone(ctx, master, 'sine', f, f, t + 0.18 + i * 0.24, 0.32, 0.09));
    } else if (kind === 'eagle') {
      // 🦅 نسر: صرخة حادة نازلة مع خفق جناحين
      for (const at of [t + 0.12, t + 1.0]) {
        const cry = giftTone(ctx, master, 'sawtooth', 1850, 1850, at, 0.72, 0.16);
        const f = cry.frequency;
        f.setValueAtTime(1850, at);
        f.exponentialRampToValueAtTime(2450, at + 0.14);
        f.exponentialRampToValueAtTime(980, at + 0.68);
        giftTone(ctx, master, 'triangle', 925, 560, at, 0.72, 0.10);
      }
      for (let i = 0; i < 5; i++) giftNoise(ctx, master, t + 0.15 + i * 0.34, 0.24, 0.11, 'bandpass', 750, 1800);
    } else if (kind === 'tiger') {
      // 🐅 نمر: زئير أعمق من الأسد مع نبضات غضب
      const roar = giftTone(ctx, master, 'sawtooth', 68, 68, t + 0.08, 2.1, 0.38);
      const f = roar.frequency;
      f.setValueAtTime(68, t + 0.08);
      f.exponentialRampToValueAtTime(118, t + 0.5);
      f.exponentialRampToValueAtTime(54, t + 2.1);
      const lfo = ctx.createOscillator(); const lfoG = ctx.createGain();
      lfo.frequency.value = 18; lfoG.gain.value = 20;
      lfo.connect(lfoG); lfoG.connect(f); lfo.start(t + 0.08); lfo.stop(t + 2.2);
      giftTone(ctx, master, 'triangle', 136, 96, t + 0.08, 2.1, 0.22);
      giftNoise(ctx, master, t + 0.08, 2.1, 0.22, 'lowpass', 560, 210);
    } else if (kind === 'peacock') {
      // 🦚 طاووس: نداء مميز بنغمتين وحفيف ريش
      for (const at of [t + 0.14, t + 1.02]) {
        const call = giftTone(ctx, master, 'triangle', 1180, 1180, at, 0.62, 0.22);
        const f = call.frequency;
        f.setValueAtTime(1180, at);
        f.exponentialRampToValueAtTime(1640, at + 0.2);
        f.exponentialRampToValueAtTime(820, at + 0.58);
        giftTone(ctx, master, 'sine', 590, 470, at, 0.62, 0.10);
      }
      for (let i = 0; i < 10; i++) giftNoise(ctx, master, t + 0.1 + i * 0.17, 0.13, 0.06, 'bandpass', 2600, 1700);

    } else if (['hibiscus', 'redrose'].includes(kind)) {
      // 🌺🌹 ورد: نغمات ناعمة ورفرفة بتلات، لكل وردة طبقة مختلفة
      const base = kind === 'hibiscus' ? 880 : 784;
      [1, 1.25, 1.5, 2].forEach((m, i) => giftTone(ctx, master, 'sine', base * m, base * m, t + 0.14 + i * 0.24, 0.42, 0.11));
      for (let i = 0; i < 6; i++) giftNoise(ctx, master, t + 0.12 + i * 0.2, 0.12, 0.035, 'bandpass', 2800, 1800);
    } else if (kind === 'cherry') {
      // 🍒 كرز: فرقعات جميلة صغيرة
      for (const at of [t + 0.15, t + 0.55, t + 0.95, t + 1.4]) {
        giftTone(ctx, master, 'sine', 760, 1420, at, 0.16, 0.18);
        giftNoise(ctx, master, at, 0.07, 0.1, 'bandpass', 2200, 1000);
      }
    } else if (kind === 'beer') {
      // 🍺 بيرة: فوران ورغوة وطرقة كأس
      giftNoise(ctx, master, t + 0.1, 1.7, 0.16, 'highpass', 3200, 6200);
      for (let i = 0; i < 12; i++) giftTone(ctx, master, 'sine', 900 + Math.random() * 900, 1500, t + 0.15 + i * 0.13, 0.08, 0.05);
      giftTone(ctx, master, 'triangle', 1560, 1560, t + 1.55, 0.35, 0.12);
    } else if (kind === 'whiskey') {
      // 🥃 ويسكي: صبّ هادئ وطرقة ثلج بالكأس
      giftNoise(ctx, master, t + 0.1, 1.15, 0.13, 'bandpass', 900, 2200);
      for (const at of [t + 0.65, t + 1.05, t + 1.5]) giftTone(ctx, master, 'triangle', 2093, 2093, at, 0.28, 0.11);
    } else if (kind === 'scooter') {
      // 🛴 سكوتر: جرس وعجلات تمشي
      for (const at of [t + 0.18, t + 0.62, t + 1.25]) giftTone(ctx, master, 'triangle', 2637, 2637, at, 0.3, 0.13);
      giftNoise(ctx, master, t + 0.1, 1.9, 0.12, 'bandpass', 650, 1600);
    } else if (kind === 'envelope' || kind === 'loveletter') {
      // 📨💌 ظرف ورسالة حب: حفيف ورق ونغمة رومانسية
      for (let i = 0; i < 7; i++) giftNoise(ctx, master, t + 0.1 + i * 0.16, 0.14, 0.09, 'bandpass', 1900, 1000);
      [784, 988, 1175, 1568].forEach((f, i) => giftTone(ctx, master, 'triangle', f, f, t + 0.35 + i * 0.27, 0.42, 0.1));
    } else if (kind === 'heartfire') {
      // ❤️‍🔥 قلب ناري: نبض وفرقعة نار
      for (const at of [t + 0.15, t + 0.75, t + 1.35]) {
        giftTone(ctx, master, 'sine', 130, 55, at, 0.32, 0.42);
        giftTone(ctx, master, 'sine', 110, 50, at + 0.22, 0.26, 0.3);
      }
      giftNoise(ctx, master, t + 0.1, 1.9, 0.15, 'bandpass', 700, 2400);
    } else if (kind === 'heartmend') {
      // ❤️‍🩹 قلب يتعافى: نغمات شفاء هادية ونبض خفيف
      [659, 784, 988, 1318].forEach((f, i) => giftTone(ctx, master, 'sine', f, f, t + 0.18 + i * 0.3, 0.5, 0.11));
      giftTone(ctx, master, 'sine', 120, 60, t + 0.2, 0.3, 0.25);
      giftTone(ctx, master, 'sine', 120, 60, t + 1.15, 0.3, 0.25);
    } else if (kind === 'heartbreak') {
      // 💔 قلب مكسور: شرخ ونغمة حزينة نازلة
      giftNoise(ctx, master, t + 0.16, 0.28, 0.3, 'bandpass', 3200, 700);
      giftTone(ctx, master, 'triangle', 659, 330, t + 0.35, 1.35, 0.18);
      giftTone(ctx, master, 'sine', 440, 220, t + 0.55, 1.25, 0.12);
    } else if (kind === 'heartgift') {
      // 💝 قلب هدية: نبض ولمعة فتح هدية
      for (const at of [t + 0.15, t + 0.8, t + 1.45]) giftTone(ctx, master, 'sine', 125, 55, at, 0.3, 0.38);
      [1318, 1568, 2093, 2637].forEach((f, i) => giftTone(ctx, master, 'triangle', f, f, t + 0.3 + i * 0.24, 0.36, 0.1));

    } else if (kind === 'hearthands' || kind === 'hug') {
      // 🫶🏻🫂 قلب باليدين وحضن: نبض دافئ ونغمات حنونة
      for (const at of [t + 0.15, t + 0.8, t + 1.45]) {
        giftTone(ctx, master, 'sine', 125, 58, at, 0.3, 0.36);
        giftTone(ctx, master, 'sine', 105, 52, at + 0.2, 0.24, 0.26);
      }
      [784, 988, 1175, 1568].forEach((f, i) => giftTone(ctx, master, 'triangle', f, f, t + 0.3 + i * 0.27, 0.42, 0.09));
    } else if (kind === 'lipbite' || kind === 'pinkkiss') {
      // 🫦💋 عضّة شفة وبوسة وردية: بوسات ناعمة
      for (const at of [t + 0.14, t + 0.68, t + 1.28]) {
        const smack = giftTone(ctx, master, 'sine', 720, 720, at, 0.23, 0.3);
        const f = smack.frequency;
        f.setValueAtTime(720, at);
        f.exponentialRampToValueAtTime(1450, at + 0.07);
        f.exponentialRampToValueAtTime(360, at + 0.21);
        giftNoise(ctx, master, at, 0.08, 0.16, 'bandpass', 2600, 1000);
      }
    } else if (kind === 'mouth') {
      // 👄 فم: فرقعة شفاه وضحكة خفيفة
      for (const at of [t + 0.14, t + 0.55, t + 0.98, t + 1.42]) {
        giftTone(ctx, master, 'sine', 520, 980, at, 0.15, 0.2);
        giftNoise(ctx, master, at, 0.07, 0.13, 'bandpass', 2100, 900);
      }
    } else if (kind === 'bride' || kind === 'groom') {
      // 👰🏻🤵‍♂️ عروس وعريس: أجراس زفاف ولحن فرح قصير
      for (const at of [t + 0.12, t + 0.55, t + 0.98, t + 1.45]) {
        giftTone(ctx, master, 'triangle', 1568, 1568, at, 0.42, 0.13);
        giftTone(ctx, master, 'triangle', 2093, 2093, at + 0.12, 0.36, 0.09);
      }
      [523, 659, 784, 1046].forEach((f, i) => giftTone(ctx, master, 'triangle', kind === 'bride' ? f * 1.12 : f, kind === 'bride' ? f * 1.12 : f, t + 0.35 + i * 0.32, 0.48, 0.11));

    } else if (kind === 'dragon') {
      // 🐉 تنين كامل: زئير عميق ونار تطلع
      const roar = giftTone(ctx, master, 'sawtooth', 58, 58, t + 0.08, 2.2, 0.4);
      const f = roar.frequency;
      f.setValueAtTime(58, t + 0.08);
      f.exponentialRampToValueAtTime(112, t + 0.55);
      f.exponentialRampToValueAtTime(46, t + 2.25);
      const lfo = ctx.createOscillator(); const lfoG = ctx.createGain();
      lfo.frequency.value = 16; lfoG.gain.value = 18;
      lfo.connect(lfoG); lfoG.connect(f); lfo.start(t + 0.08); lfo.stop(t + 2.3);
      giftTone(ctx, master, 'triangle', 116, 82, t + 0.08, 2.2, 0.24);
      giftNoise(ctx, master, t + 0.25, 1.9, 0.26, 'bandpass', 500, 2600);
      giftNoise(ctx, master, t + 0.7, 1.35, 0.14, 'highpass', 1800, 4200);

    } else if (kind === 'rose') {
      // 🌹 باقة ورد: نغمات وردية ناعمة وحفيف بتلات
      [659, 784, 988, 1318, 1568].forEach((f, i) => giftTone(ctx, master, 'sine', f, f, t + 0.14 + i * 0.23, 0.45, 0.1));
      for (let i = 0; i < 6; i++) giftNoise(ctx, master, t + 0.12 + i * 0.19, 0.13, 0.035, 'bandpass', 2700, 1700);
    } else if (kind === 'coffee') {
      // ☕ قهوة: صبّ دافئ وبخار وطرقة فنجان
      giftNoise(ctx, master, t + 0.12, 1.05, 0.14, 'bandpass', 850, 2100);
      giftNoise(ctx, master, t + 0.75, 0.9, 0.055, 'highpass', 3600, 6500);
      for (const at of [t + 1.28, t + 1.62]) giftTone(ctx, master, 'triangle', 1975, 1975, at, 0.3, 0.1);
      giftTone(ctx, master, 'sine', 523, 784, t + 1.45, 0.42, 0.07);
    } else if (kind === 'star') {
      // ⭐ نجمة: لمعات سماوية صاعدة
      [1046, 1318, 1568, 2093, 2637, 3135].forEach((f, i) => giftTone(ctx, master, 'sine', f, f, t + 0.12 + i * 0.19, 0.42, 0.09));
      giftNoise(ctx, master, t + 0.15, 1.35, 0.035, 'highpass', 4200, 7600);
    } else if (kind === 'crown') {
      // 👑 تاج: تحية ملكية قصيرة ولمعة جواهر
      [523, 659, 784, 1046].forEach((f, i) => {
        giftTone(ctx, master, 'triangle', f, f, t + 0.14 + i * 0.27, 0.55, 0.14);
        giftTone(ctx, master, 'sine', f * 2, f * 2, t + 0.14 + i * 0.27, 0.42, 0.05);
      });
      [2093, 2637, 3135].forEach((f, i) => giftTone(ctx, master, 'sine', f, f, t + 1.25 + i * 0.18, 0.34, 0.07));
    } else if (kind === 'rocket') {
      // 🚀 صاروخ: إقلاع يعلا ونار وهواء
      const launch = giftTone(ctx, master, 'sawtooth', 62, 62, t + 0.1, 2.25, 0.2);
      const lf = launch.frequency;
      lf.setValueAtTime(62, t + 0.1);
      lf.exponentialRampToValueAtTime(310, t + 1.45);
      lf.exponentialRampToValueAtTime(760, t + 2.3);
      giftNoise(ctx, master, t + 0.1, 2.25, 0.27, 'bandpass', 420, 3200);
      giftNoise(ctx, master, t + 0.65, 1.55, 0.13, 'highpass', 1700, 5200);
      giftTone(ctx, master, 'sine', 1568, 2637, t + 1.75, 0.55, 0.07);
    } else if (kind === 'coins') {
      // 💵 رش أموال ورقية: حفيف ورق متتابع ورفرفة أوراق، بلا رنين معدن
      for (let i = 0; i < 18; i++) {
        const at = t + 0.06 + i * 0.085 + Math.random() * 0.035;
        giftNoise(ctx, master, at, 0.16, 0.16, 'bandpass', 1800 + Math.random() * 1600, 900);
        giftNoise(ctx, master, at + 0.035, 0.11, 0.10, 'highpass', 3200, 5200);
      }
      giftNoise(ctx, master, t + 0.05, 1.65, 0.10, 'bandpass', 1100, 2600);
    }
  } catch (e) { /* الصوت اختياري، الحركة تكمل */ }
}
/* 🎨 كل هدية كبيرة رسم SVG كامل كوحدة واحدة: الأسد بجسمه ولبدته وفكه المتصل،
 * الحوت بجسمه وذيله، السيارة بجسمها وكفراتها ودخانها، ورش العملات بصندوقه —
 * بلا إيموجي وبلا أجزاء منفصلة مبينة فوقه. uid يفرّق تدرّجات كل نسخة. */
function giftSvg(kind, uid) {
  const u = String(uid || 'fx').replace(/[^a-z0-9-]/gi, '');

  const heartPath = (cx, cy, scale, fill, cls) => `<g class="${cls || ''}" transform="translate(${cx} ${cy}) scale(${scale})"><path d="M0 118 C-150 28 -205 -48 -205 -128 C-205 -205 -145 -252 -78 -252 C-35 -252 -8 -228 0 -198 C8 -228 35 -252 78 -252 C145 -252 205 -205 205 -128 C205 -48 150 28 0 118Z" fill="${fill}"/><ellipse cx="-82" cy="-168" rx="52" ry="30" fill="#fff" opacity=".28" transform="rotate(-24 -82 -168)"/></g>`;
  const sparkle = (x, y, scale, fill) => `<path transform="translate(${x} ${y}) scale(${scale})" d="M0-42 L10-10 L42 0 L10 10 L0 42 L-10 10 L-42 0 L-10-10Z" fill="${fill || '#fde68a'}"/>`;
  if (kind === 'lion') {
    return `<svg class="giftSvg giftSvg-lion" viewBox="0 0 640 560" role="img" aria-label="أسد مواجه يزأر">
      <defs>
        <linearGradient id="lionMane-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f59e0b"/><stop offset=".55" stop-color="#b45309"/><stop offset="1" stop-color="#713008"/></linearGradient>
        <linearGradient id="lionBody-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbbf24"/><stop offset="1" stop-color="#c26107"/></linearGradient>
        <radialGradient id="lionFace-${u}" cx=".5" cy=".35" r=".82"><stop offset="0" stop-color="#fde68a"/><stop offset=".65" stop-color="#f6ad2d"/><stop offset="1" stop-color="#d97706"/></radialGradient>
      </defs>
      <ellipse cx="320" cy="525" rx="250" ry="24" fill="rgba(0,0,0,.4)"/>
      <g class="lionWhole">
        <path d="M178 405 C112 420 82 468 104 512 C122 538 190 538 224 518 L232 430Z" fill="#b45309"/>
        <path d="M462 405 C528 420 558 468 536 512 C518 538 450 538 416 518 L408 430Z" fill="#b45309"/>
        <path d="M205 365 C235 318 405 318 435 365 L462 505 Q464 530 436 530 L204 530 Q176 530 178 505Z" fill="url(#lionBody-${u})"/>
        <path d="M270 355 L320 455 L370 355 L350 345 L320 390 L290 345Z" fill="#fde68a" opacity=".85"/>
        <g class="lionPaw"><path d="M238 420 h62 v82 q0 28-31 28 q-31 0-31-28Z" fill="url(#lionBody-${u})"/><ellipse cx="269" cy="526" rx="48" ry="17" fill="#f59e0b"/><path d="M248 516 v12 M269 514 v14 M290 516 v12" stroke="#92400e" stroke-width="5" stroke-linecap="round"/></g>
        <g class="lionPaw"><path d="M340 420 h62 v82 q0 28-31 28 q-31 0-31-28Z" fill="url(#lionBody-${u})"/><ellipse cx="371" cy="526" rx="48" ry="17" fill="#f59e0b"/><path d="M350 516 v12 M371 514 v14 M392 516 v12" stroke="#92400e" stroke-width="5" stroke-linecap="round"/></g>
        <g class="lionHead">
          <g fill="url(#lionMane-${u})"><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(0 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(20 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(40 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(60 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(80 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(100 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(120 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(140 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(160 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(180 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(200 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(220 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(240 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(260 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(280 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(300 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(320 320 232)"/><ellipse cx="320" cy="84" rx="52" ry="78" transform="rotate(340 320 232)"/></g>
          <g fill="#8a3d08" opacity=".72"><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(10 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(30 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(50 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(70 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(90 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(110 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(130 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(150 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(170 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(190 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(210 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(230 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(250 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(270 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(290 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(310 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(330 320 232)"/><ellipse cx="320" cy="110" rx="40" ry="62" transform="rotate(350 320 232)"/></g>
          <circle cx="222" cy="128" r="38" fill="#b45309"/><circle cx="418" cy="128" r="38" fill="#b45309"/>
          <circle cx="222" cy="128" r="20" fill="#fbbf24"/><circle cx="418" cy="128" r="20" fill="#fbbf24"/>
          <ellipse cx="320" cy="238" rx="138" ry="132" fill="url(#lionFace-${u})"/>
          <path d="M218 190 q42-28 78-8 M422 190 q-42-28-78-8" fill="none" stroke="#713008" stroke-width="11" stroke-linecap="round"/>
          <path d="M222 220 q34-24 68 0 q-34 24-68 0Z" fill="#fff7ed"/><path d="M350 220 q34-24 68 0 q-34 24-68 0Z" fill="#fff7ed"/>
          <circle cx="256" cy="220" r="13" fill="#451a03"/><circle cx="384" cy="220" r="13" fill="#451a03"/>
          <circle cx="261" cy="215" r="4" fill="#fff"/><circle cx="389" cy="215" r="4" fill="#fff"/>
          <ellipse cx="270" cy="302" rx="62" ry="50" fill="#fef3c7"/><ellipse cx="370" cy="302" rx="62" ry="50" fill="#fef3c7"/>
          <path d="M282 272 q38-18 76 0 q-8 34-38 38 q-30-4-38-38Z" fill="#7f1d1d"/>
          <path d="M320 308 v24" stroke="#92400e" stroke-width="7" stroke-linecap="round"/>
          <circle cx="262" cy="296" r="4" fill="#92400e"/><circle cx="282" cy="306" r="4" fill="#92400e"/><circle cx="378" cy="296" r="4" fill="#92400e"/><circle cx="358" cy="306" r="4" fill="#92400e"/>
          <g class="lionMouthCavity">
            <path d="M238 330 Q320 360 402 330 Q398 402 320 414 Q242 402 238 330Z" fill="#450a0a"/>
            <path d="M272 386 Q320 362 368 386 Q350 412 320 412 Q290 412 272 386Z" fill="#e11d48"/>
            <path d="M258 338 l12 38 l14-34Z" fill="#fff7ed"/><path d="M382 338 l-12 38 l-14-34Z" fill="#fff7ed"/>
            <path d="M286 402 l10-28 l12 30Z" fill="#fff7ed"/><path d="M354 402 l-10-28 l-12 30Z" fill="#fff7ed"/>
          </g>
          <g class="lionJaw"><path d="M238 330 Q320 362 402 330 Q396 390 320 398 Q244 390 238 330Z" fill="url(#lionFace-${u})"/><path d="M282 374 Q320 390 358 374" fill="none" stroke="#92400e" stroke-width="6" stroke-linecap="round" opacity=".55"/></g>
        </g>
      </g>
    </svg>`;
  }
  if (kind === 'whale') {
    return `<svg class="giftSvg giftSvg-whale" viewBox="0 0 900 500" role="img" aria-label="حوت طويل يلعب بذيله">
      <defs>
        <linearGradient id="whaleBody-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f7fb8"/><stop offset=".52" stop-color="#155e8a"/><stop offset="1" stop-color="#0b3d63"/></linearGradient>
        <linearGradient id="whaleBelly-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dbeafe"/><stop offset="1" stop-color="#93c5fd"/></linearGradient>
      </defs>
      <ellipse cx="450" cy="438" rx="410" ry="24" fill="rgba(0,0,0,.35)"/>
      <g class="whaleWaves" fill="none" stroke="#7dd3fc" stroke-width="12" stroke-linecap="round">
        <path d="M5 408 q52-34 104 0 t104 0 t104 0 t104 0 t104 0 t104 0 t104 0 t104 0"/>
        <path d="M60 444 q52-32 104 0 t104 0 t104 0 t104 0 t104 0 t104 0 t104 0" stroke="#38bdf8"/>
      </g>
      <g class="whaleWhole">
        <g class="whaleTail">
          <path d="M642 222 C700 176 762 138 830 128 C800 178 796 218 824 272 C756 284 690 262 646 240 C628 234 628 228 642 222Z" fill="url(#whaleBody-${u})"/>
          <path d="M660 230 C716 210 772 204 816 214" fill="none" stroke="#bae6fd" stroke-width="7" stroke-linecap="round" opacity=".55"/>
        </g>
        <path d="M42 252 C48 188 132 142 258 128 C408 112 558 150 654 216 C664 226 664 238 650 248 C548 316 416 350 282 344 C154 338 36 314 42 252Z" fill="url(#whaleBody-${u})"/>
        <path d="M70 288 C190 338 470 340 622 248 C566 326 420 356 286 348 C180 342 102 322 70 288Z" fill="url(#whaleBelly-${u})"/>
        <path d="M112 300 q170 46 380 20 M138 324 q150 34 318 12" fill="none" stroke="#2563eb" stroke-width="6" stroke-linecap="round" opacity=".38"/>
        <path d="M492 140 q34-24 66-24 q-22 24-50 34Z" fill="#0f4c75"/>
        <ellipse cx="272" cy="162" rx="150" ry="26" fill="#bae6fd" opacity=".16" transform="rotate(-6 272 162)"/>
        <circle cx="150" cy="238" r="12" fill="#082f49"/><circle cx="155" cy="233" r="4" fill="#fff"/>
        <path d="M62 272 q92 44 196 28" fill="none" stroke="#082f49" stroke-width="8" stroke-linecap="round"/>
        <g class="whaleFin"><path d="M350 318 C420 344 470 394 476 446 C410 428 356 382 338 336Z" fill="#0f4c75"/><path d="M364 336 q52 38 82 88" fill="none" stroke="#7dd3fc" stroke-width="7" stroke-linecap="round" opacity=".65"/></g>
        <g class="whaleSpout" fill="none" stroke="#bae6fd" stroke-width="10" stroke-linecap="round">
          <path d="M205 128 C190 88 156 66 122 74"/><path d="M220 124 C222 80 248 54 284 50"/><path d="M234 128 C260 92 300 78 332 92"/>
        </g>
        <g fill="#e0f2fe"><circle class="whaleDrop d1" cx="114" cy="78" r="10"/><circle class="whaleDrop d2" cx="292" cy="50" r="12"/><circle class="whaleDrop d3" cx="342" cy="96" r="9"/></g>
      </g>
      <g fill="#e0f2fe" opacity=".8"><circle class="whaleBubble b1" cx="92" cy="386" r="9"/><circle class="whaleBubble b2" cx="560" cy="398" r="12"/><circle class="whaleBubble b3" cx="790" cy="374" r="8"/></g>
    </svg>`;
  }
  if (kind === 'car') {
    return `<svg class="giftSvg giftSvg-car" viewBox="0 0 900 500" role="img" aria-label="سيارة رياضية تخمّس">
      <defs>
        <linearGradient id="carBody-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fb7185"/><stop offset=".45" stop-color="#e11d48"/><stop offset="1" stop-color="#881337"/></linearGradient>
        <linearGradient id="carGlass-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e0f2fe"/><stop offset="1" stop-color="#0369a1"/></linearGradient>
      </defs>
      <ellipse cx="455" cy="438" rx="420" ry="25" fill="rgba(0,0,0,.42)"/>
      <g class="carSkids" fill="none" stroke="#0f172a" stroke-width="10" stroke-linecap="round"><path d="M35 420 C230 398 560 402 855 378"/><path d="M70 446 C280 428 590 430 820 412"/></g>
      <g class="carSmoke" fill="#e2e8f0" opacity=".88"><circle class="carPuff p1" cx="132" cy="386" r="34"/><circle class="carPuff p2" cx="88" cy="362" r="42"/><circle class="carPuff p3" cx="52" cy="390" r="30"/><circle class="carPuff p4" cx="104" cy="322" r="27"/><circle class="carPuff p5" cx="62" cy="318" r="22"/><circle class="carPuff p6" cx="158" cy="350" r="25"/></g>
      <g class="carSpeed" stroke="#fde68a" stroke-width="10" stroke-linecap="round"><path d="M28 205 h104"/><path d="M22 258 h126"/><path d="M42 308 h88"/></g>
      <g class="carWhole">
        <g class="carFlame"><path d="M66 366 C38 354 16 366 8 380 C26 394 50 392 68 382Z" fill="#f97316"/><path d="M64 372 C44 364 28 372 22 380 C36 388 54 386 66 380Z" fill="#fde047"/></g>
        <path d="M58 366 C46 332 66 302 116 288 L238 266 C300 202 386 168 478 172 C566 176 640 214 700 266 C790 278 856 306 870 344 C880 376 842 398 772 400 L716 400 A70 70 0 0 0 576 400 L282 400 A70 70 0 0 0 142 400 C96 398 66 390 58 366Z" fill="url(#carBody-${u})"/>
        <path d="M282 262 C326 210 398 188 474 190 C548 192 614 220 666 262Z" fill="url(#carGlass-${u})"/>
        <path d="M472 192 L464 262 M584 216 L620 262" stroke="#881337" stroke-width="14" stroke-linecap="round"/>
        <path d="M122 274 L150 224 L184 222 L170 268Z" fill="#881337"/><path d="M48 236 L214 212" stroke="#881337" stroke-width="18" stroke-linecap="round"/><path d="M48 236 L214 212" stroke="#fb7185" stroke-width="7" stroke-linecap="round"/>
        <path d="M140 298 C360 270 670 278 842 330" fill="none" stroke="#fecdd3" stroke-width="9" stroke-linecap="round" opacity=".75"/>
        <path d="M398 284 q-10 58 4 110 M612 288 q24 52 16 106" fill="none" stroke="#881337" stroke-width="8" opacity=".6"/>
        <rect x="510" y="304" width="56" height="14" rx="7" fill="#fecdd3"/>
        <path d="M748 304 q74 4 98 38 q-52 16-98-8Z" fill="#fef08a"/>
        <path d="M66 318 q38-10 58 8 q-28 20-58 8Z" fill="#fda4af"/>
        <circle cx="212" cy="400" r="70" fill="#111827"/><circle cx="646" cy="400" r="70" fill="#111827"/>
        <g class="carWheel"><circle cx="212" cy="400" r="59" fill="#1f2937"/><circle cx="212" cy="400" r="37" fill="#e5e7eb"/><path d="M212 366 v68 M178 400 h68 M188 376 l48 48 M236 376 l-48 48" stroke="#475569" stroke-width="10" stroke-linecap="round"/><circle cx="212" cy="400" r="12" fill="#e11d48"/></g>
        <g class="carWheel"><circle cx="646" cy="400" r="59" fill="#1f2937"/><circle cx="646" cy="400" r="37" fill="#e5e7eb"/><path d="M646 366 v68 M612 400 h68 M622 376 l48 48 M670 376 l-48 48" stroke="#475569" stroke-width="10" stroke-linecap="round"/><circle cx="646" cy="400" r="12" fill="#e11d48"/></g><g fill="#f1f5f9" opacity=".9"><circle class="carPuff p2" cx="142" cy="418" r="34"/><circle class="carPuff p4" cx="96" cy="398" r="42"/><circle class="carPuff p6" cx="58" cy="424" r="30"/><circle class="carPuff p1" cx="118" cy="360" r="26"/></g>
      </g>
    </svg>`;
  }
  if (kind === 'kiss') {
    return `<svg class="giftSvg giftSvg-kiss" viewBox="0 0 640 560" role="img" aria-label="بوسة متحركة">
      <defs>
        <linearGradient id="kissLips-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fb7185"/><stop offset=".48" stop-color="#e11d48"/><stop offset="1" stop-color="#9f1239"/></linearGradient>
        <linearGradient id="kissHeart-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fda4af"/><stop offset="1" stop-color="#e11d48"/></linearGradient>
        <radialGradient id="kissMouth-${u}" cx=".5" cy=".45" r=".7"><stop offset="0" stop-color="#881337"/><stop offset="1" stop-color="#450a0a"/></radialGradient>
      </defs>
      <ellipse cx="320" cy="525" rx="250" ry="24" fill="rgba(0,0,0,.4)"/>
      <g class="kissWhole">
        <g transform="translate(132 142) rotate(-12) scale(1.0)"><g class="kissHeart h1"><path d="M0 42 C-58 -8 -42 -62 0 -34 C42 -62 58 -8 0 42Z" fill="url(#kissHeart-${u})"/><ellipse cx="-18" cy="-28" rx="13" ry="8" fill="#fff" opacity=".55" transform="rotate(-24)"/></g></g><g transform="translate(508 142) rotate(12) scale(1.0)"><g class="kissHeart h2"><path d="M0 42 C-58 -8 -42 -62 0 -34 C42 -62 58 -8 0 42Z" fill="url(#kissHeart-${u})"/><ellipse cx="-18" cy="-28" rx="13" ry="8" fill="#fff" opacity=".55" transform="rotate(-24)"/></g></g><g transform="translate(82 292) rotate(-20) scale(0.78)"><g class="kissHeart h3"><path d="M0 42 C-58 -8 -42 -62 0 -34 C42 -62 58 -8 0 42Z" fill="url(#kissHeart-${u})"/><ellipse cx="-18" cy="-28" rx="13" ry="8" fill="#fff" opacity=".55" transform="rotate(-24)"/></g></g><g transform="translate(558 292) rotate(20) scale(0.78)"><g class="kissHeart h4"><path d="M0 42 C-58 -8 -42 -62 0 -34 C42 -62 58 -8 0 42Z" fill="url(#kissHeart-${u})"/><ellipse cx="-18" cy="-28" rx="13" ry="8" fill="#fff" opacity=".55" transform="rotate(-24)"/></g></g><g transform="translate(222 82) rotate(-8) scale(0.72)"><g class="kissHeart h5"><path d="M0 42 C-58 -8 -42 -62 0 -34 C42 -62 58 -8 0 42Z" fill="url(#kissHeart-${u})"/><ellipse cx="-18" cy="-28" rx="13" ry="8" fill="#fff" opacity=".55" transform="rotate(-24)"/></g></g><g transform="translate(418 82) rotate(8) scale(0.72)"><g class="kissHeart h6"><path d="M0 42 C-58 -8 -42 -62 0 -34 C42 -62 58 -8 0 42Z" fill="url(#kissHeart-${u})"/><ellipse cx="-18" cy="-28" rx="13" ry="8" fill="#fff" opacity=".55" transform="rotate(-24)"/></g></g><g transform="translate(320 58) rotate(0) scale(0.9)"><g class="kissHeart h7"><path d="M0 42 C-58 -8 -42 -62 0 -34 C42 -62 58 -8 0 42Z" fill="url(#kissHeart-${u})"/><ellipse cx="-18" cy="-28" rx="13" ry="8" fill="#fff" opacity=".55" transform="rotate(-24)"/></g></g>
        <g class="kissLips">
          <path d="M104 312 C164 208 252 198 320 262 C388 198 476 208 536 312 C478 426 400 474 320 474 C240 474 162 426 104 312Z" fill="url(#kissLips-${u})"/>
          <path d="M178 316 C238 282 282 292 320 318 C358 292 402 282 462 316 C410 356 362 370 320 370 C278 370 230 356 178 316Z" fill="url(#kissMouth-${u})"/>
          <path d="M252 348 Q320 378 388 348 Q368 386 320 388 Q272 386 252 348Z" fill="#fb7185"/>
          <path d="M166 264 C214 222 270 220 310 254" fill="none" stroke="#fecdd3" stroke-width="18" stroke-linecap="round" opacity=".75"/>
          <path d="M218 426 C268 450 372 450 422 426" fill="none" stroke="#fda4af" stroke-width="16" stroke-linecap="round" opacity=".65"/>
          <path d="M104 312 C190 292 262 300 320 318 C378 300 450 292 536 312" fill="none" stroke="#881337" stroke-width="8" stroke-linecap="round" opacity=".55"/>
        </g>
        <g class="kissSparkles" fill="#fde68a"><path d="M92 420 l10 26 l26 10 l-26 10 l-10 26 l-10-26 l-26-10 l26-10Z"/><path d="M548 420 l10 26 l26 10 l-26 10 l-10 26 l-10-26 l-26-10 l26-10Z"/><path d="M320 455 l8 20 l20 8 l-20 8 l-8 20 l-8-20 l-20-8 l20-8Z"/></g>
      </g>
    </svg>`;
  }
  if (kind === 'bag') {
    return `<svg class="giftSvg giftSvg-bag" viewBox="0 0 640 600" role="img" aria-label="كيس أموال متحرك">
      <defs><linearGradient id="bagBill-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bbf7d0"/><stop offset=".55" stop-color="#4ade80"/><stop offset="1" stop-color="#16a34a"/></linearGradient><radialGradient id="moneyBag-${u}" cx=".42" cy=".32" r=".9"><stop offset="0" stop-color="#fef08a"/><stop offset=".55" stop-color="#facc15"/><stop offset="1" stop-color="#b45309"/></radialGradient></defs>
      <ellipse cx="320" cy="552" rx="255" ry="24" fill="rgba(0,0,0,.4)"/>
      <g class="bagWhole">
        <g transform="translate(205 150) rotate(-28) scale(0.82)"><g class="billFloat b1"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bagBill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text></g></g><g transform="translate(438 150) rotate(24) scale(0.82)"><g class="billFloat b2"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bagBill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text></g></g><g transform="translate(320 112) rotate(4) scale(0.95)"><g class="billFloat b3"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bagBill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text></g></g><g transform="translate(128 245) rotate(-45) scale(0.7)"><g class="billFloat b4"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bagBill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text></g></g><g transform="translate(515 245) rotate(42) scale(0.7)"><g class="billFloat b5"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bagBill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text></g></g>
        <path d="M252 252 C238 210 272 178 320 178 C368 178 402 210 388 252 C470 300 512 380 492 458 C472 530 402 556 320 556 C238 556 168 530 148 458 C128 380 170 300 252 252Z" fill="url(#moneyBag-${u})"/>
        <path d="M252 252 C270 218 292 202 320 202 C348 202 370 218 388 252 C360 272 280 272 252 252Z" fill="#d97706"/>
        <path d="M282 214 q14 22 8 42 M320 206 v52 M358 214 q-14 22-8 42" fill="none" stroke="#92400e" stroke-width="7" stroke-linecap="round" opacity=".55"/>
        <path d="M238 266 Q320 300 402 266 L414 306 Q320 340 226 306Z" fill="#92400e"/>
        <path d="M226 306 Q320 340 414 306" fill="none" stroke="#fde68a" stroke-width="10" stroke-linecap="round"/>
        <circle cx="320" cy="430" r="76" fill="#fff7ed" opacity=".92"/>
        <text x="320" y="462" text-anchor="middle" font-family="Arial" font-size="92" font-weight="bold" fill="#b45309">€</text>
        <path d="M205 360 C190 428 210 496 260 534" fill="none" stroke="#fff7ed" stroke-width="18" stroke-linecap="round" opacity=".45"/>
        <g class="bagSparkles" fill="#fde68a"><path d="M112 390 l10 26 l26 10 l-26 10 l-10 26 l-10-26 l-26-10 l26-10Z"/><path d="M528 390 l10 26 l26 10 l-26 10 l-10 26 l-10-26 l-26-10 l26-10Z"/><path d="M320 560 l8 20 l20 8 l-20 8 l-8 20 l-8-20 l-20-8 l20-8Z"/></g>
      </g>
    </svg>`;
  }
  if (kind === 'ship') {
    return `<svg class="giftSvg giftSvg-ship" viewBox="0 0 900 500" role="img" aria-label="سفينة متحركة">
      <defs><linearGradient id="shipHull-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#334155"/><stop offset="1" stop-color="#0f172a"/></linearGradient><linearGradient id="shipDeck-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cbd5e1"/></linearGradient></defs>
      <ellipse cx="455" cy="470" rx="420" ry="25" fill="rgba(0,0,0,.35)"/>
      <g class="shipWhole">
        <g class="shipSmoke" fill="#e2e8f0" opacity=".85"><circle cx="300" cy="92" r="28"/><circle cx="338" cy="72" r="36"/><circle cx="382" cy="88" r="30"/><circle cx="420" cy="66" r="24"/></g>
        <path d="M220 282 L680 282 L640 205 L275 205Z" fill="url(#shipDeck-${u})"/>
        <path d="M305 208 L615 208 L585 148 L345 148Z" fill="url(#shipDeck-${u})"/>
        <rect x="285" y="96" width="72" height="62" rx="12" fill="#be123c"/><rect x="285" y="96" width="72" height="20" rx="10" fill="#111827"/>
        <path d="M520 148 L585 148 L600 208 L520 208Z" fill="#0369a1"/><path d="M532 162 h42 l8 30 h-50Z" fill="#bae6fd"/>
        <path d="M455 148 V72 M455 72 l58 18 l-58 18" fill="none" stroke="#e2e8f0" stroke-width="8" stroke-linecap="round"/><path d="M455 72 l58 18 l-58 18Z" fill="#f59e0b"/>
        <g fill="#38bdf8"><rect x="330" y="168" width="26" height="18" rx="5"/><rect x="372" y="168" width="26" height="18" rx="5"/><rect x="414" y="168" width="26" height="18" rx="5"/><rect x="456" y="168" width="26" height="18" rx="5"/><rect x="498" y="168" width="26" height="18" rx="5"/><rect x="540" y="168" width="26" height="18" rx="5"/></g><g fill="#0ea5e9"><circle cx="292" cy="242" r="12"/><circle cx="336" cy="242" r="12"/><circle cx="380" cy="242" r="12"/><circle cx="424" cy="242" r="12"/><circle cx="468" cy="242" r="12"/><circle cx="512" cy="242" r="12"/><circle cx="556" cy="242" r="12"/><circle cx="600" cy="242" r="12"/></g>
        <path d="M92 278 L800 278 L738 392 Q724 420 682 420 L210 420 Q164 420 140 386Z" fill="url(#shipHull-${u})"/>
        <path d="M92 278 L800 278 L776 322 L126 322Z" fill="#be123c"/>
        <g fill="#fde68a"><circle cx="190" cy="358" r="13"/><circle cx="252" cy="358" r="13"/><circle cx="314" cy="358" r="13"/><circle cx="376" cy="358" r="13"/><circle cx="438" cy="358" r="13"/><circle cx="500" cy="358" r="13"/><circle cx="562" cy="358" r="13"/><circle cx="624" cy="358" r="13"/><circle cx="686" cy="358" r="13"/></g>
        <path d="M800 278 L858 330 L738 392Z" fill="#1e293b"/>
      </g>
      <g class="shipWaves" fill="none" stroke="#7dd3fc" stroke-width="13" stroke-linecap="round"><path d="M38 438 q50-32 100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0"/><path d="M60 474 q52-32 104 0 t104 0 t104 0 t104 0 t104 0 t104 0 t104 0" stroke="#38bdf8"/></g>
    </svg>`;
  }
  if (kind === 'yacht') {
    return `<svg class="giftSvg giftSvg-yacht" viewBox="0 0 900 500" role="img" aria-label="يخت متحرك">
      <defs><linearGradient id="yachtHull-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#bae6fd"/></linearGradient><linearGradient id="yachtGlass-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e0f2fe"/><stop offset="1" stop-color="#0369a1"/></linearGradient></defs>
      <ellipse cx="455" cy="448" rx="420" ry="24" fill="rgba(0,0,0,.35)"/>
      <g class="yachtWake" fill="none" stroke="#e0f2fe" stroke-width="12" stroke-linecap="round" opacity=".85"><path d="M28 392 C150 372 260 380 360 398"/><path d="M8 426 C170 402 330 410 470 430"/></g>
      <g class="yachtWhole">
        <path d="M205 322 L640 322 L585 242 L285 242Z" fill="url(#yachtHull-${u})"/>
        <path d="M330 246 L560 246 L520 192 L380 192Z" fill="url(#yachtHull-${u})"/>
        <path d="M365 232 L530 232 L505 206 L398 206Z" fill="url(#yachtGlass-${u})"/>
        <path d="M262 302 L592 302 L565 268 L308 268Z" fill="url(#yachtGlass-${u})"/>
        <path d="M455 192 V92 M455 92 l66 22 l-66 22" fill="none" stroke="#e2e8f0" stroke-width="8" stroke-linecap="round"/><path d="M455 92 l66 22 l-66 22Z" fill="#e11d48"/>
        <path d="M92 318 L818 318 L724 408 Q700 430 650 430 L230 430 Q172 430 132 386Z" fill="url(#yachtHull-${u})"/>
        <path d="M92 318 L818 318 L782 356 L126 356Z" fill="#0369a1"/>
        <path d="M818 318 L872 352 L724 408Z" fill="#e0f2fe"/>
        <g fill="#f59e0b"><circle cx="230" cy="388" r="12"/><circle cx="292" cy="388" r="12"/><circle cx="354" cy="388" r="12"/><circle cx="416" cy="388" r="12"/><circle cx="478" cy="388" r="12"/><circle cx="540" cy="388" r="12"/><circle cx="602" cy="388" r="12"/></g>
      </g>
      <g class="shipWaves" fill="none" stroke="#7dd3fc" stroke-width="13" stroke-linecap="round"><path d="M38 452 q50-32 100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0"/></g>
    </svg>`;
  }
  if (kind === 'plane') {
    return `<svg class="giftSvg giftSvg-plane" viewBox="0 0 900 500" role="img" aria-label="طيارة متحركة">
      <defs><linearGradient id="planeBody-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#f1f5f9"/><stop offset="1" stop-color="#cbd5e1"/></linearGradient><linearGradient id="planeWing-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#075985"/></linearGradient><linearGradient id="planeTail-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f472b6"/><stop offset=".55" stop-color="#db2777"/><stop offset="1" stop-color="#9d174d"/></linearGradient></defs>
      <g class="planeClouds" fill="#e0f2fe" opacity=".94"><circle cx="150" cy="448" r="42"/><circle cx="205" cy="430" r="52"/><circle cx="262" cy="450" r="40"/><rect x="112" y="442" width="188" height="38" rx="19"/><circle cx="638" cy="452" r="38"/><circle cx="692" cy="434" r="50"/><circle cx="748" cy="454" r="38"/><rect x="602" y="446" width="182" height="36" rx="18"/></g>
      <g class="planeSpeed" stroke="#bae6fd" stroke-width="11" stroke-linecap="round" opacity=".8"><path d="M22 272 h118"/><path d="M48 322 h150"/><path d="M16 222 h96"/></g>
      <g class="planeWhole">
        <path d="M505 240 L425 138 Q418 126 436 128 L492 136 L585 238Z" fill="#0369a1" opacity=".82"/>
        <path d="M185 262 L118 128 Q108 104 138 108 L228 122 Q248 126 258 148 L300 252Z" fill="url(#planeTail-${u})"/>
        <path d="M178 150 q14-22 34-6 q20-16 34 6 q10 24-34 48 q-44-24-34-48Z" fill="#fff7ed"/>
        <path d="M205 338 L128 420 Q118 432 138 432 L212 430 L292 352Z" fill="url(#planeWing-${u})"/>
        <path d="M118 302 C118 258 195 230 330 226 L648 226 C762 226 848 252 866 288 C850 326 762 352 648 352 L330 352 C195 352 118 340 118 302Z" fill="url(#planeBody-${u})"/>
        <path d="M128 322 C300 344 620 344 838 306 C812 336 738 352 648 352 L330 352 C220 352 150 342 128 322Z" fill="#bae6fd" opacity=".65"/>
        <path d="M150 312 C340 330 620 328 800 300" fill="none" stroke="#db2777" stroke-width="11" stroke-linecap="round"/>
        <path d="M748 242 Q812 252 844 282 Q800 292 744 282Z" fill="#082f49"/>
        <path d="M762 252 Q800 258 824 276" fill="none" stroke="#7dd3fc" stroke-width="7" stroke-linecap="round"/>
        <g fill="#0284c7"><rect x="322" y="262" width="30" height="24" rx="12"/><rect x="372" y="262" width="30" height="24" rx="12"/><rect x="422" y="262" width="30" height="24" rx="12"/><rect x="472" y="262" width="30" height="24" rx="12"/><rect x="522" y="262" width="30" height="24" rx="12"/><rect x="572" y="262" width="30" height="24" rx="12"/><rect x="622" y="262" width="30" height="24" rx="12"/><rect x="672" y="262" width="30" height="24" rx="12"/></g>
        <rect x="262" y="248" width="38" height="78" rx="17" fill="none" stroke="#94a3b8" stroke-width="5"/>
        <path d="M492 342 L372 462 Q360 476 384 476 L468 476 L600 350Z" fill="url(#planeWing-${u})"/>
        <path d="M372 462 L344 410 Q340 398 356 402 L392 414Z" fill="#db2777"/>
        <g><rect x="438" y="382" width="112" height="58" rx="29" fill="#334155"/><ellipse cx="540" cy="411" rx="18" ry="27" fill="#0f172a"/><ellipse cx="546" cy="411" rx="8" ry="16" fill="#38bdf8"/><path d="M452 396 h62" stroke="#e2e8f0" stroke-width="8" stroke-linecap="round" opacity=".7"/></g>
        ${sparkle(842,150,0.65)}${sparkle(620,120,0.5)}${sparkle(330,105,0.45)}
      </g>
    </svg>`;
  }
  if (kind === 'octopus') {
    return `<svg class="giftSvg giftSvg-octopus" viewBox="0 0 640 560" role="img" aria-label="أخطبوط متحرك">
      <defs><linearGradient id="octoBody-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f9a8d4"/><stop offset=".5" stop-color="#d946ef"/><stop offset="1" stop-color="#86198f"/></linearGradient>
      <linearGradient id="octoArm-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e879f9"/><stop offset="1" stop-color="#a21caf"/></linearGradient></defs>
      <g fill="#bae6fd" opacity=".8"><circle class="whaleBubble" cx="80" cy="170" r="16"/><circle class="whaleBubble b2" cx="122" cy="105" r="10"/><circle class="whaleBubble b3" cx="560" cy="150" r="19"/><circle class="whaleBubble" cx="518" cy="82" r="11"/><circle class="whaleBubble b2" cx="58" cy="300" r="9"/><circle class="whaleBubble b3" cx="585" cy="295" r="12"/></g>
      <g class="octoWhole">
        <g fill="none" stroke="url(#octoArm-${u})" stroke-width="46" stroke-linecap="round">
          <path class="octoArm a1" d="M192 308 C112 292 66 232 82 178 C92 140 146 142 154 186"/>
          <path class="octoArm a5" d="M448 308 C528 292 574 232 558 178 C548 140 494 142 486 186"/>
          <path class="octoArm a2" d="M208 352 C128 368 74 424 92 478 C106 520 168 518 176 472"/>
          <path class="octoArm a4" d="M432 352 C512 368 566 424 548 478 C534 520 472 518 464 472"/>
          <path class="octoArm a3" d="M252 378 C196 418 172 474 204 508 C232 538 282 512 268 466"/>
          <path class="octoArm a3" d="M388 378 C444 418 468 474 436 508 C408 538 358 512 372 466"/>
          <path class="octoArm a4" d="M300 392 C276 448 282 502 322 516 C360 529 388 492 362 458"/>
          <path class="octoArm a2" d="M340 392 C364 448 358 502 318 516 C280 529 252 492 278 458"/>
        </g>
        <g fill="#fbcfe8"><circle cx="104" cy="470" r="9"/><circle cx="150" cy="500" r="8"/><circle cx="222" cy="500" r="9"/><circle cx="322" cy="506" r="9"/><circle cx="418" cy="500" r="9"/><circle cx="536" cy="470" r="9"/><circle cx="490" cy="500" r="8"/><circle cx="96" cy="196" r="8"/><circle cx="544" cy="196" r="8"/></g>
        <path d="M320 48 C212 48 156 148 164 258 C170 348 234 408 320 408 C406 408 470 348 476 258 C484 148 428 48 320 48Z" fill="url(#octoBody-${u})"/>
        <ellipse cx="256" cy="118" rx="80" ry="46" fill="#fff" opacity=".24" transform="rotate(-18 256 118)"/>
        <g fill="#f5d0fe" opacity=".8"><circle cx="228" cy="108" r="17"/><circle cx="296" cy="76" r="12"/><circle cx="402" cy="102" r="19"/><circle cx="444" cy="172" r="12"/><circle cx="192" cy="184" r="11"/></g>
        <path d="M320 48 q-6-30 26-40 q4 26-14 40Z" fill="#f472b6"/><circle cx="352" cy="14" r="13" fill="#fbbf24"/>
        <circle cx="250" cy="248" r="44" fill="#fff"/><circle cx="390" cy="248" r="44" fill="#fff"/>
        <circle cx="254" cy="254" r="23" fill="#2e1065"/><circle cx="386" cy="254" r="23" fill="#2e1065"/>
        <circle cx="262" cy="245" r="8" fill="#fff"/><circle cx="394" cy="245" r="8" fill="#fff"/>
        <path d="M204 208 q22-18 44-6 M392 202 q22-12 44 6" fill="none" stroke="#701a75" stroke-width="9" stroke-linecap="round"/>
        <path d="M274 330 Q320 378 366 330" fill="none" stroke="#4a044e" stroke-width="13" stroke-linecap="round"/>
        <ellipse cx="206" cy="316" rx="34" ry="18" fill="#f9a8d4" opacity=".85"/><ellipse cx="434" cy="316" rx="34" ry="18" fill="#f9a8d4" opacity=".85"/>
      </g>
      <path class="shipWaves" d="M35 540 q55-26 110 0 q55 26 110 0 q55-26 110 0 q55 26 110 0 q55-26 110 0" fill="none" stroke="#38bdf8" stroke-width="12" stroke-linecap="round" opacity=".8"/>
    </svg>`;
  }
  if (kind === 'butterfly') {
    return `<svg class="giftSvg giftSvg-butterfly" viewBox="0 0 640 560" role="img" aria-label="فراشة متحركة">
      <defs><linearGradient id="bfWingL-${u}" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f472b6"/><stop offset=".55" stop-color="#a855f7"/><stop offset="1" stop-color="#2563eb"/></linearGradient>
      <linearGradient id="bfWingR-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbbf24"/><stop offset=".55" stop-color="#f97316"/><stop offset="1" stop-color="#db2777"/></linearGradient></defs>
      <g class="kissSparkles" fill="#fde68a"><path d="M82 92 l10 28 28 10-28 10-10 28-10-28-28-10 28-10Z"/><path d="M548 78 l8 23 23 8-23 8-8 23-8-23-23-8 23-8Z"/><path d="M520 430 l7 20 20 7-20 7-7 20-7-20-20-7 20-7Z"/></g>
      <g class="butterflyWhole">
        <g class="butterflyWingL">
          <path d="M312 245 C225 95 72 58 48 155 C28 238 145 302 306 292Z" fill="url(#bfWingL-${u})"/>
          <path d="M306 300 C190 285 82 330 105 425 C128 518 272 475 314 355Z" fill="url(#bfWingL-${u})" opacity=".92"/>
          <circle cx="155" cy="190" r="42" fill="#fde68a" opacity=".9"/><circle cx="155" cy="190" r="20" fill="#7c3aed"/>
          <circle cx="205" cy="390" r="34" fill="#67e8f9" opacity=".9"/><circle cx="205" cy="390" r="15" fill="#1d4ed8"/>
          <circle cx="245" cy="150" r="17" fill="#fff" opacity=".85"/><circle cx="120" cy="300" r="14" fill="#fff" opacity=".8"/>
        </g>
        <g class="butterflyWingR">
          <path d="M328 245 C415 95 568 58 592 155 C612 238 495 302 334 292Z" fill="url(#bfWingR-${u})"/>
          <path d="M334 300 C450 285 558 330 535 425 C512 518 368 475 326 355Z" fill="url(#bfWingR-${u})" opacity=".92"/>
          <circle cx="485" cy="190" r="42" fill="#fef3c7" opacity=".95"/><circle cx="485" cy="190" r="20" fill="#be185d"/>
          <circle cx="435" cy="390" r="34" fill="#fbcfe8" opacity=".95"/><circle cx="435" cy="390" r="15" fill="#9d174d"/>
          <circle cx="395" cy="150" r="17" fill="#fff" opacity=".85"/><circle cx="520" cy="300" r="14" fill="#fff" opacity=".8"/>
        </g>
        <path d="M302 178 C255 105 205 82 168 92 M338 178 C385 105 435 82 472 92" fill="none" stroke="#312e81" stroke-width="10" stroke-linecap="round"/>
        <circle cx="164" cy="92" r="17" fill="#f59e0b"/><circle cx="476" cy="92" r="17" fill="#f59e0b"/>
        <ellipse cx="320" cy="345" rx="34" ry="145" fill="#312e81"/>
        <path d="M292 285 q28 18 56 0 M290 340 q30 18 60 0 M292 398 q28 18 56 0" fill="none" stroke="#818cf8" stroke-width="9" stroke-linecap="round"/>
        <circle cx="320" cy="190" r="43" fill="#4338ca"/>
        <circle cx="304" cy="184" r="8" fill="#fff"/><circle cx="336" cy="184" r="8" fill="#fff"/>
        <path d="M303 208 Q320 224 337 208" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
      </g>
      <g><circle cx="112" cy="505" r="18" fill="#f472b6"/><circle cx="82" cy="522" r="15" fill="#fbbf24"/><circle cx="142" cy="522" r="15" fill="#a78bfa"/><circle cx="112" cy="520" r="10" fill="#fff7ed"/>
      <circle cx="528" cy="505" r="18" fill="#38bdf8"/><circle cx="498" cy="522" r="15" fill="#f472b6"/><circle cx="558" cy="522" r="15" fill="#fbbf24"/><circle cx="528" cy="520" r="10" fill="#fff7ed"/></g>
    </svg>`;
  }
  if (kind === 'eagle') {
    return `<svg class="giftSvg giftSvg-eagle" viewBox="0 0 900 520" role="img" aria-label="نسر متحرك">
      <defs><linearGradient id="eagleWing-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#92400e"/><stop offset="1" stop-color="#451a03"/></linearGradient>
      <linearGradient id="eagleBody-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b45309"/><stop offset="1" stop-color="#451a03"/></linearGradient></defs>
      <g class="planeClouds" fill="#e0f2fe" opacity=".9"><circle cx="118" cy="458" r="36"/><circle cx="168" cy="442" r="46"/><circle cx="220" cy="460" r="34"/><rect x="86" y="452" width="166" height="34" rx="17"/><circle cx="680" cy="458" r="36"/><circle cx="730" cy="442" r="46"/><circle cx="782" cy="460" r="34"/><rect x="648" y="452" width="166" height="34" rx="17"/></g>
      <g class="eagleWhole">
        <g class="eagleWingL"><path d="M405 235 C300 95 130 42 38 92 C105 130 92 168 42 190 C130 205 128 248 70 282 C205 300 330 330 420 300Z" fill="url(#eagleWing-${u})"/>
        <path d="M390 250 C300 155 190 112 105 118 M382 282 C285 215 180 190 105 205 M390 300 C300 270 205 262 135 272" fill="none" stroke="#f59e0b" stroke-width="9" stroke-linecap="round" opacity=".55"/></g>
        <g class="eagleWingR"><path d="M495 235 C600 95 770 42 862 92 C795 130 808 168 858 190 C770 205 772 248 830 282 C695 300 570 330 480 300Z" fill="url(#eagleWing-${u})"/>
        <path d="M510 250 C600 155 710 112 795 118 M518 282 C615 215 720 190 795 205 M510 300 C600 270 695 262 765 272" fill="none" stroke="#f59e0b" stroke-width="9" stroke-linecap="round" opacity=".55"/></g>
        <path d="M390 330 L450 470 L510 330 L478 318 L450 390 L422 318Z" fill="#fff7ed"/>
        <path d="M450 205 C365 205 330 292 348 372 C364 442 408 478 450 478 C492 478 536 442 552 372 C570 292 535 205 450 205Z" fill="url(#eagleBody-${u})"/>
        <path d="M390 300 q60 38 120 0 M388 350 q62 38 124 0 M400 402 q50 30 100 0" fill="none" stroke="#fbbf24" stroke-width="10" stroke-linecap="round" opacity=".65"/>
        <path d="M450 72 C385 72 348 125 356 190 C362 248 402 282 450 282 C498 282 538 248 544 190 C552 125 515 72 450 72Z" fill="#fff7ed"/>
        <path d="M368 138 L438 162 M532 138 L462 162" fill="none" stroke="#78716c" stroke-width="16" stroke-linecap="round"/>
        <circle cx="408" cy="176" r="16" fill="#1c1917"/><circle cx="492" cy="176" r="16" fill="#1c1917"/>
        <circle cx="413" cy="170" r="5" fill="#fff"/><circle cx="497" cy="170" r="5" fill="#fff"/>
        <path class="eagleBeak" d="M450 182 C420 182 398 202 392 228 C420 238 438 252 450 286 C462 252 480 238 508 228 C502 202 480 182 450 182Z" fill="#f59e0b"/>
        <path d="M450 238 C442 262 436 276 450 292 C464 276 458 262 450 238Z" fill="#b45309"/>
        <g stroke="#f59e0b" stroke-width="15" stroke-linecap="round"><path d="M405 452 q-28 28-58 22 M405 452 q-8 36-38 48 M405 452 q18 34 48 38"/><path d="M495 452 q28 28 58 22 M495 452 q8 36 38 48 M495 452 q-18 34-48 38"/></g>
      </g>
    </svg>`;
  }
  if (kind === 'tiger') {
    return `<svg class="giftSvg giftSvg-tiger" viewBox="0 0 640 560" role="img" aria-label="نمر متحرك">
      <defs><radialGradient id="tigerFace-${u}" cx=".5" cy=".35" r=".85"><stop offset="0" stop-color="#fed7aa"/><stop offset=".62" stop-color="#fb923c"/><stop offset="1" stop-color="#c2410c"/></radialGradient>
      <linearGradient id="tigerBody-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fb923c"/><stop offset="1" stop-color="#9a3412"/></linearGradient></defs>
      <ellipse cx="320" cy="528" rx="252" ry="24" fill="rgba(0,0,0,.4)"/>
      <g class="tigerWhole">
        <path class="tigerTail" d="M455 430 C545 420 590 350 558 282 C540 244 492 252 492 292 C492 330 520 355 438 382Z" fill="url(#tigerBody-${u})"/>
        <path d="M522 300 l28 18 M500 350 l34 8 M468 392 l34-4" stroke="#431407" stroke-width="13" stroke-linecap="round"/>
        <path d="M198 372 C235 322 405 322 442 372 L468 505 Q470 532 440 532 L200 532 Q170 532 172 505Z" fill="url(#tigerBody-${u})"/>
        <path d="M268 360 L320 462 L372 360 L348 350 L320 398 L292 350Z" fill="#fff7ed"/>
        <g stroke="#431407" stroke-width="12" stroke-linecap="round"><path d="M205 410 l58 18 M435 410 l-58 18 M198 462 l55 12 M442 462 l-55 12"/></g>
        <g class="lionPaw"><path d="M238 422 h62 v80 q0 28-31 28 q-31 0-31-28Z" fill="url(#tigerBody-${u})"/><ellipse cx="269" cy="528" rx="49" ry="17" fill="#fb923c"/><path d="M248 518 v12 M269 516 v14 M290 518 v12" stroke="#431407" stroke-width="5" stroke-linecap="round"/></g>
        <g class="lionPaw"><path d="M340 422 h62 v80 q0 28-31 28 q-31 0-31-28Z" fill="url(#tigerBody-${u})"/><ellipse cx="371" cy="528" rx="49" ry="17" fill="#fb923c"/><path d="M350 518 v12 M371 516 v14 M392 518 v12" stroke="#431407" stroke-width="5" stroke-linecap="round"/></g>
        <g class="tigerHead">
          <circle cx="190" cy="126" r="48" fill="#c2410c"/><circle cx="450" cy="126" r="48" fill="#c2410c"/>
          <circle cx="190" cy="126" r="25" fill="#ffedd5"/><circle cx="450" cy="126" r="25" fill="#ffedd5"/>
          <ellipse cx="320" cy="238" rx="168" ry="158" fill="url(#tigerFace-${u})"/>
          <path d="M168 250 C190 345 250 398 320 398 C390 398 450 345 472 250 C440 330 390 365 320 365 C250 365 200 330 168 250Z" fill="#fff7ed" opacity=".92"/>
          <g stroke="#431407" stroke-width="14" stroke-linecap="round"><path d="M320 82 v58 M255 92 l28 52 M385 92 l-28 52 M190 150 l58 28 M450 150 l-58 28 M172 235 l64 8 M468 235 l-64 8 M205 325 l52-22 M435 325 l-52-22"/></g>
          <path d="M218 190 q42-28 78-8 M422 190 q-42-28-78-8" fill="none" stroke="#431407" stroke-width="13" stroke-linecap="round"/>
          <circle cx="258" cy="218" r="17" fill="#1c1917"/><circle cx="382" cy="218" r="17" fill="#1c1917"/>
          <circle cx="264" cy="211" r="6" fill="#fff"/><circle cx="388" cy="211" r="6" fill="#fff"/>
          <ellipse cx="320" cy="318" rx="98" ry="72" fill="#fff7ed"/>
          <path d="M278 282 Q320 262 362 282 Q352 316 320 318 Q288 316 278 282Z" fill="#be123c"/>
          <g class="lionMouthCavity"><path d="M258 322 Q320 300 382 322 Q378 382 320 392 Q262 382 258 322Z" fill="#450a0a"/><ellipse cx="320" cy="372" rx="42" ry="18" fill="#fb7185"/></g>
          <path d="M270 318 l16 38 18-34 M370 318 l-16 38-18-34" fill="#fff"/>
          <g class="lionJaw"><path d="M262 350 Q320 386 378 350 Q372 402 320 410 Q268 402 262 350Z" fill="#ffedd5"/><path d="M292 386 l12-28 14 26 M348 386 l-12-28-14 26" fill="#fff"/></g>
          <path d="M190 292 h-72 M198 318 l-68 22 M450 292 h72 M442 318 l68 22" stroke="#fff7ed" stroke-width="7" stroke-linecap="round"/>
        </g>
      </g>
    </svg>`;
  }
  if (kind === 'peacock') {
    const feathers = [-72,-54,-36,-18,0,18,36,54,72].map((a,i) => `<g transform="rotate(${a} 320 430)"><path d="M320 430 C292 300 292 165 320 58 C348 165 348 300 320 430Z" fill="${i%2 ? '#0f766e' : '#15803d'}" opacity=".94"/><ellipse cx="320" cy="112" rx="34" ry="52" fill="#22c55e"/><ellipse cx="320" cy="112" rx="24" ry="39" fill="#0ea5e9"/><ellipse cx="320" cy="116" rx="14" ry="25" fill="#1d4ed8"/><ellipse cx="320" cy="122" rx="7" ry="14" fill="#f59e0b"/></g>`).join('');
    return `<svg class="giftSvg giftSvg-peacock" viewBox="0 0 640 560" role="img" aria-label="طاووس متحرك">
      <defs><linearGradient id="peacockBody-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset=".6" stop-color="#2563eb"/><stop offset="1" stop-color="#172554"/></linearGradient></defs>
      <ellipse cx="320" cy="530" rx="230" ry="23" fill="rgba(0,0,0,.4)"/>
      <g class="peacockWhole">
        <g class="peacockFan">${feathers}</g>
        <path d="M238 405 C255 330 385 330 402 405 L425 505 Q428 532 398 532 L242 532 Q212 532 215 505Z" fill="url(#peacockBody-${u})"/>
        <path class="peacockWingL" d="M248 385 C190 405 168 470 205 515 C238 545 282 500 278 430Z" fill="#0f766e"/>
        <path class="peacockWingR" d="M392 385 C450 405 472 470 435 515 C402 545 358 500 362 430Z" fill="#0f766e"/>
        <path d="M320 205 C282 250 275 330 292 405 L348 405 C365 330 358 250 320 205Z" fill="url(#peacockBody-${u})"/>
        <path d="M292 320 q28 24 56 0 M296 365 q24 20 48 0" fill="none" stroke="#7dd3fc" stroke-width="9" stroke-linecap="round"/>
        <g class="peacockHead">
          <path d="M320 132 C300 92 272 70 242 66 M320 128 C320 82 320 52 320 34 M320 132 C340 92 368 70 398 66" fill="none" stroke="#2563eb" stroke-width="8" stroke-linecap="round"/>
          <circle cx="238" cy="64" r="17" fill="#22c55e"/><circle cx="320" cy="30" r="19" fill="#0ea5e9"/><circle cx="402" cy="64" r="17" fill="#22c55e"/>
          <ellipse cx="320" cy="178" rx="58" ry="68" fill="url(#peacockBody-${u})"/>
          <ellipse cx="296" cy="168" rx="17" ry="24" fill="#fff"/><ellipse cx="344" cy="168" rx="17" ry="24" fill="#fff"/>
          <circle cx="298" cy="172" r="8" fill="#172554"/><circle cx="342" cy="172" r="8" fill="#172554"/>
          <path d="M320 188 L292 220 Q320 238 348 220Z" fill="#f59e0b"/>
          <path d="M320 222 Q320 252 300 260 Q320 276 340 260 Q320 252 320 222Z" fill="#d97706"/>
        </g>
        <g stroke="#f59e0b" stroke-width="11" stroke-linecap="round"><path d="M282 522 v-34 M282 522 l-34 14 M282 522 h38"/><path d="M358 522 v-34 M358 522 l34 14 M358 522 h-38"/></g>
      </g>
      <g class="kissSparkles" fill="#fde68a"><path d="M70 120 l8 23 23 8-23 8-8 23-8-23-23-8 23-8Z"/><path d="M570 105 l8 23 23 8-23 8-8 23-8-23-23-8 23-8Z"/></g>
    </svg>`;
  }

  if (kind === 'hibiscus') {
    const conf = {
      hibiscus: { petal: '#fb7185', petal2: '#be123c', center: '#facc15', count: 5, label: 'كركديه متحرك' },
    }[kind];
    const petals = Array.from({ length: conf.count }, (_, i) => `<ellipse cx="320" cy="128" rx="78" ry="118" fill="${i % 2 ? conf.petal : conf.petal2}" opacity=".96" transform="rotate(${i * 360 / conf.count} 320 245)"/>`).join('');
    return `<svg class="giftSvg giftSvg-${kind}" viewBox="0 0 640 560" role="img" aria-label="${conf.label}">
      <ellipse cx="320" cy="528" rx="205" ry="22" fill="rgba(0,0,0,.38)"/>
      <g class="flowerWhole">
        <path d="M320 300 C310 390 330 465 318 525" fill="none" stroke="#15803d" stroke-width="20" stroke-linecap="round"/>
        <path class="flowerLeaf" d="M318 430 C245 395 185 410 158 470 C220 492 290 482 318 430Z" fill="#22c55e"/>
        <path class="flowerLeaf leafR" d="M322 465 C395 430 455 445 482 505 C420 527 350 517 322 465Z" fill="#16a34a"/>
        <g class="flowerHead">${petals}<circle cx="320" cy="245" r="54" fill="${conf.center}"/>
        <path d="M320 245 C350 190 395 160 445 158" fill="none" stroke="#facc15" stroke-width="13" stroke-linecap="round"/><g fill="#fef08a"><circle cx="448" cy="158" r="15"/><circle cx="425" cy="140" r="12"/><circle cx="430" cy="180" r="12"/></g>
        <circle cx="300" cy="240" r="7" fill="#451a03"/><circle cx="340" cy="240" r="7" fill="#451a03"/><path d="M302 262 Q320 278 338 262" fill="none" stroke="#451a03" stroke-width="7" stroke-linecap="round"/></g>
      </g>${sparkle(92,120,0.8)}${sparkle(548,105,0.65)}${sparkle(525,390,0.55,'#fbcfe8')}
    </svg>`;
  }
  if (kind === 'redrose') {
    return `<svg class="giftSvg giftSvg-redrose" viewBox="0 0 640 560" role="img" aria-label="وردة حمراء متحركة">
      <ellipse cx="320" cy="528" rx="205" ry="22" fill="rgba(0,0,0,.38)"/>
      <g class="flowerWhole">
        <path d="M320 330 C305 410 335 470 318 528" fill="none" stroke="#15803d" stroke-width="20" stroke-linecap="round"/>
        <path d="M310 405 l-42-18 34 42 M330 462 l44-20-34 44" fill="#166534"/>
        <path class="flowerLeaf" d="M318 438 C240 400 178 418 150 480 C215 502 290 490 318 438Z" fill="#22c55e"/>
        <path class="flowerLeaf leafR" d="M324 478 C402 440 464 458 492 520 C427 542 352 530 324 478Z" fill="#16a34a"/>
        <g class="flowerHead">
          <g fill="#be123c"><ellipse cx="320" cy="108" rx="82" ry="66"/><ellipse cx="205" cy="185" rx="78" ry="64" transform="rotate(-38 205 185)"/><ellipse cx="435" cy="185" rx="78" ry="64" transform="rotate(38 435 185)"/><ellipse cx="238" cy="305" rx="80" ry="62" transform="rotate(28 238 305)"/><ellipse cx="402" cy="305" rx="80" ry="62" transform="rotate(-28 402 305)"/></g>
          <g fill="#e11d48"><ellipse cx="320" cy="140" rx="68" ry="54"/><ellipse cx="232" cy="222" rx="64" ry="52" transform="rotate(-30 232 222)"/><ellipse cx="408" cy="222" rx="64" ry="52" transform="rotate(30 408 222)"/><ellipse cx="320" cy="300" rx="72" ry="52"/></g>
          <path d="M320 165 C368 165 400 198 400 240 C400 286 364 316 320 316 C276 316 240 286 240 240 C240 198 272 165 320 165Z" fill="#fb7185"/>
          <path d="M320 195 C350 195 372 214 372 240 C372 268 348 288 320 288 C292 288 268 268 268 240 C268 214 290 195 320 195Z" fill="#be123c"/>
          <path d="M278 235 C292 205 338 198 358 224 C375 247 352 276 322 272 C296 268 286 248 300 232" fill="none" stroke="#fecdd3" stroke-width="13" stroke-linecap="round"/>
          <path d="M205 160 C245 112 315 92 380 112 M190 275 C235 330 320 352 405 322" fill="none" stroke="#881337" stroke-width="12" stroke-linecap="round" opacity=".55"/>
        </g>
      </g>${heartPath(105,145,0.28,'#fb7185','kissHeart')}${heartPath(535,135,0.24,'#f472b6','kissHeart h3')}${sparkle(520,365,0.6)}
    </svg>`;
  }
  if (kind === 'cherry') {
    return `<svg class="giftSvg giftSvg-cherry" viewBox="0 0 640 560" role="img" aria-label="كرز متحرك">
      <ellipse cx="320" cy="525" rx="230" ry="23" fill="rgba(0,0,0,.38)"/>
      <g class="cherryWhole">
        <path d="M330 78 C300 175 255 255 205 330 M330 78 C390 165 430 245 455 325" fill="none" stroke="#166534" stroke-width="17" stroke-linecap="round"/>
        <path class="flowerLeaf" d="M330 78 C405 18 505 28 552 92 C480 150 382 142 330 78Z" fill="#22c55e"/>
        <path d="M355 82 C425 72 485 82 535 92" fill="none" stroke="#15803d" stroke-width="9" stroke-linecap="round"/>
        <g class="cherryFruit"><circle cx="205" cy="405" r="112" fill="#be123c"/><circle cx="205" cy="405" r="112" fill="none" stroke="#881337" stroke-width="8"/><ellipse cx="160" cy="355" rx="42" ry="25" fill="#fff" opacity=".42" transform="rotate(-25 160 355)"/><circle cx="172" cy="405" r="10" fill="#450a0a"/><circle cx="238" cy="405" r="10" fill="#450a0a"/><path d="M180 440 Q205 462 230 440" fill="none" stroke="#450a0a" stroke-width="9" stroke-linecap="round"/></g>
        <g class="cherryFruit fruitR"><circle cx="455" cy="405" r="112" fill="#e11d48"/><circle cx="455" cy="405" r="112" fill="none" stroke="#881337" stroke-width="8"/><ellipse cx="410" cy="355" rx="42" ry="25" fill="#fff" opacity=".42" transform="rotate(-25 410 355)"/><circle cx="422" cy="405" r="10" fill="#450a0a"/><circle cx="488" cy="405" r="10" fill="#450a0a"/><path d="M430 440 Q455 462 480 440" fill="none" stroke="#450a0a" stroke-width="9" stroke-linecap="round"/></g>
      </g>${sparkle(92,150,0.75)}${sparkle(552,245,0.6,'#fbcfe8')}
    </svg>`;
  }
  if (kind === 'beer') {
    return `<svg class="giftSvg giftSvg-beer" viewBox="0 0 640 560" role="img" aria-label="كأس بيرة متحرك">
      <ellipse cx="320" cy="528" rx="230" ry="22" fill="rgba(0,0,0,.38)"/>
      <g class="drinkWhole">
        <path d="M438 235 h58 q72 0 72 82 q0 82-72 82 h-62" fill="none" stroke="#fbbf24" stroke-width="42"/>
        <path d="M170 180 h300 l-24 320 q-4 32-38 32 H232 q-34 0-38-32Z" fill="#f59e0b"/>
        <path d="M170 180 h300 l-8 112 H178Z" fill="#fbbf24"/>
        <g fill="#fff7ed"><circle cx="205" cy="165" r="52"/><circle cx="285" cy="132" r="66"/><circle cx="375" cy="140" r="60"/><circle cx="445" cy="172" r="48"/><rect x="170" y="150" width="300" height="62" rx="30"/></g>
        <path class="drinkFoam" d="M225 205 q8 72-12 105 q42 18 58-28 q12-42 8-77Z" fill="#fff7ed"/>
        <g fill="#fde68a"><circle class="whaleBubble" cx="255" cy="450" r="16"/><circle class="whaleBubble b2" cx="320" cy="405" r="12"/><circle class="whaleBubble b3" cx="382" cy="458" r="18"/><circle class="whaleBubble" cx="355" cy="345" r="10"/></g>
        <circle cx="292" cy="382" r="10" fill="#451a03"/><circle cx="352" cy="382" r="10" fill="#451a03"/><path d="M300 418 Q322 440 344 418" fill="none" stroke="#451a03" stroke-width="9" stroke-linecap="round"/>
        <path d="M185 220 l18 278 M455 220 l-18 278" stroke="#fff7ed" stroke-width="12" stroke-linecap="round" opacity=".45"/>
      </g>${sparkle(92,135,0.7)}${sparkle(552,120,0.6)}
    </svg>`;
  }
  if (kind === 'whiskey') {
    return `<svg class="giftSvg giftSvg-whiskey" viewBox="0 0 640 560" role="img" aria-label="كأس ويسكي متحرك">
      <ellipse cx="320" cy="528" rx="225" ry="22" fill="rgba(0,0,0,.38)"/>
      <g class="drinkWhole">
        <path d="M165 150 h310 l-34 350 q-5 34-42 34 H241 q-37 0-42-34Z" fill="#e0f2fe" opacity=".55"/>
        <path d="M178 255 h284 l-24 245 q-4 26-34 26 H236 q-30 0-34-26Z" fill="#b45309"/>
        <path d="M178 255 h284 l-5 52 H183Z" fill="#f59e0b"/>
        <g class="iceCube"><rect x="225" y="285" width="92" height="92" rx="18" fill="#e0f2fe" opacity=".88" transform="rotate(-12 271 331)"/></g>
        <g class="iceCube ice2"><rect x="335" y="325" width="86" height="86" rx="18" fill="#bae6fd" opacity=".88" transform="rotate(14 378 368)"/></g>
        <path d="M165 150 h310 l-34 350 q-5 34-42 34 H241 q-37 0-42-34Z" fill="none" stroke="#bae6fd" stroke-width="12"/>
        <path d="M195 180 l24 320 M445 180 l-24 320" stroke="#fff" stroke-width="12" stroke-linecap="round" opacity=".55"/>
        <circle cx="292" cy="448" r="9" fill="#451a03"/><circle cx="350" cy="448" r="9" fill="#451a03"/><path d="M302 478 Q321 494 340 478" fill="none" stroke="#451a03" stroke-width="8" stroke-linecap="round"/>
      </g>${sparkle(98,125,0.75)}${sparkle(545,150,0.65)}${sparkle(525,405,0.55,'#bae6fd')}
    </svg>`;
  }
  if (kind === 'scooter') {
    return `<svg class="giftSvg giftSvg-scooter" viewBox="0 28 900 448" role="img" aria-label="سكوتر متحرك">
      <defs><linearGradient id="scooterBody-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset=".55" stop-color="#2563eb"/><stop offset="1" stop-color="#1e3a8a"/></linearGradient></defs>
      <g class="carSpeed" stroke="#7dd3fc" stroke-width="12" stroke-linecap="round" opacity=".8"><path d="M30 170 h170"/><path d="M48 240 h200"/><path d="M28 315 h145"/></g>
      <ellipse cx="475" cy="455" rx="355" ry="24" fill="rgba(0,0,0,.38)"/>
      <g class="scooterWhole">
        <path d="M205 402 Q245 330 330 392 L650 392 Q700 330 752 402" fill="none" stroke="#1e3a8a" stroke-width="30" stroke-linecap="round"/>
        <path d="M238 392 h430 q42 0 58-38 l42-238" fill="none" stroke="url(#scooterBody-${u})" stroke-width="42" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M258 366 h392" stroke="#7dd3fc" stroke-width="22" stroke-linecap="round"/>
        <path d="M338 332 h238" stroke="#f59e0b" stroke-width="24" stroke-linecap="round"/>
        <path d="M642 104 h190" stroke="#172554" stroke-width="34" stroke-linecap="round"/>
        <circle cx="642" cy="104" r="28" fill="#f59e0b"/><circle cx="832" cy="104" r="28" fill="#f59e0b"/>
        <path d="M716 128 L676 354" stroke="#93c5fd" stroke-width="18" stroke-linecap="round"/>
        <circle cx="764" cy="190" r="34" fill="#fef08a" stroke="#f59e0b" stroke-width="10"/>
        <path d="M798 176 h58 M798 204 h44" stroke="#fde68a" stroke-width="11" stroke-linecap="round"/>
        <g class="carWheel"><circle cx="245" cy="405" r="64" fill="#111827"/><circle cx="245" cy="405" r="39" fill="#e5e7eb"/><path d="M245 372 v66 M212 405 h66 M222 382 l46 46 M268 382 l-46 46" stroke="#2563eb" stroke-width="10" stroke-linecap="round"/><circle cx="245" cy="405" r="13" fill="#f59e0b"/></g>
        <g class="carWheel"><circle cx="690" cy="405" r="64" fill="#111827"/><circle cx="690" cy="405" r="39" fill="#e5e7eb"/><path d="M690 372 v66 M657 405 h66 M667 382 l46 46 M713 382 l-46 46" stroke="#2563eb" stroke-width="10" stroke-linecap="round"/><circle cx="690" cy="405" r="13" fill="#f59e0b"/></g>
        ${sparkle(735,58,0.65)}
      </g>
    </svg>`;
  }
  if (kind === 'envelope' || kind === 'loveletter') {
    const love = kind === 'loveletter';
    return `<svg class="giftSvg giftSvg-${kind}" viewBox="0 0 640 560" role="img" aria-label="${love ? 'رسالة حب متحركة' : 'ظرف متحرك'}">
      <ellipse cx="320" cy="525" rx="245" ry="23" fill="rgba(0,0,0,.38)"/>
      <g class="letterWhole">
        ${love ? '<rect x="185" y="62" width="270" height="300" rx="18" fill="#fff7ed"/><path d="M225 145 h190 M225 195 h190 M225 245 h130" stroke="#f9a8d4" stroke-width="13" stroke-linecap="round"/>' + heartPath(320,205,0.42,'#e11d48','heartPulse') : ''}
        <rect x="82" y="205" width="476" height="300" rx="28" fill="${love ? '#fbcfe8' : '#fef3c7'}"/>
        <path d="M82 232 L320 390 L558 232 L558 205 L82 205Z" fill="${love ? '#f472b6' : '#f59e0b'}"/>
        <path d="M82 505 L270 350 M558 505 L370 350" fill="none" stroke="${love ? '#db2777' : '#b45309'}" stroke-width="12" stroke-linecap="round" opacity=".55"/>
        ${heartPath(320,392,0.48,'#e11d48','heartPulse')}
        <circle cx="320" cy="392" r="58" fill="none" stroke="#fff7ed" stroke-width="8" opacity=".8"/>
      </g>
      ${heartPath(105,145,0.3,'#fb7185','kissHeart')}${heartPath(535,135,0.26,'#f472b6','kissHeart h3')}${sparkle(525,390,0.55)}
    </svg>`;
  }
  if (kind === 'heartfire') {
    return `<svg class="giftSvg giftSvg-heartfire" viewBox="0 0 640 560" role="img" aria-label="قلب ناري متحرك">
      <g class="flameWhole"><path d="M320 28 C360 118 455 150 478 255 C500 355 430 455 320 505 C210 455 140 355 162 255 C180 170 250 140 270 62 C300 105 318 132 330 175 C345 120 335 72 320 28Z" fill="#f97316"/><path d="M320 118 C350 185 420 220 432 300 C443 380 390 445 320 472 C250 445 197 380 208 300 C218 228 278 198 292 140 C310 175 320 198 326 225 C338 185 332 150 320 118Z" fill="#facc15"/></g>
      <g class="hugTopHeart">${heartPath(320,352,0.76,'#e11d48','')}</g><g class="flameWhole" fill="#f97316" opacity=".92"><path d="M205 470 C180 410 215 375 238 330 C252 390 286 420 268 478 C248 510 218 505 205 470Z"/><path d="M435 470 C460 410 425 375 402 330 C388 390 354 420 372 478 C392 510 422 505 435 470Z"/><path d="M320 512 C292 458 306 420 320 382 C334 420 348 458 320 512Z" fill="#facc15"/></g>
      ${sparkle(92,150,0.7,'#fdba74')}${sparkle(548,135,0.6,'#fde68a')}
    </svg>`;
  }
  if (kind === 'heartmend') {
    return `<svg class="giftSvg giftSvg-heartmend" viewBox="0 0 640 560" role="img" aria-label="قلب يتعافى متحرك">
      ${heartPath(320,320,1.08,'#fb7185','heartPulse')}
      <g class="bandage" transform="rotate(-24 320 285)"><rect x="190" y="245" width="260" height="82" rx="41" fill="#fde68a"/><rect x="275" y="245" width="90" height="82" fill="#fcd34d"/><g fill="#b45309"><circle cx="232" cy="272" r="7"/><circle cx="232" cy="300" r="7"/><circle cx="408" cy="272" r="7"/><circle cx="408" cy="300" r="7"/></g></g>
      <path d="M320 118 v72 M284 154 h72" stroke="#fff" stroke-width="20" stroke-linecap="round"/>
      ${sparkle(100,145,0.75,'#a7f3d0')}${sparkle(540,150,0.65,'#fbcfe8')}${sparkle(525,405,0.55)}
    </svg>`;
  }
  if (kind === 'heartbreak') {
    return `<svg class="giftSvg giftSvg-heartbreak" viewBox="0 0 640 560" role="img" aria-label="قلب مكسور متحرك">
      <g transform="translate(-26 10) rotate(-6 320 280)"><g class="heartHalfL"><path d="M302 455 C190 365 118 285 118 190 C118 105 178 58 242 58 C278 58 302 82 312 112 L282 178 L330 220 L282 272 L322 330 L286 392Z" fill="#be123c"/><path d="M312 112 L282 178 L330 220 L282 272 L322 330 L286 392 L302 455" fill="none" stroke="#fff1f2" stroke-width="10" stroke-linejoin="round" opacity=".85"/><ellipse cx="205" cy="135" rx="48" ry="27" fill="#fff" opacity=".28" transform="rotate(-24 205 135)"/></g></g>
      <g transform="translate(26 10) rotate(6 320 280)"><g class="heartHalfR"><path d="M338 455 C450 365 522 285 522 190 C522 105 462 58 398 58 C362 58 338 82 328 112 L358 178 L310 220 L358 272 L318 330 L354 392Z" fill="#e11d48"/><path d="M328 112 L358 178 L310 220 L358 272 L318 330 L354 392 L338 455" fill="none" stroke="#fff1f2" stroke-width="10" stroke-linejoin="round" opacity=".85"/><ellipse cx="435" cy="135" rx="48" ry="27" fill="#fff" opacity=".24" transform="rotate(24 435 135)"/></g></g>
      <g fill="#e11d48"><path class="tearDrop" d="M320 300 l26 34 l-40 8Z"/><path class="tearDrop d2" d="M292 392 l30 22 l-36 18Z"/><path class="tearDrop" d="M338 440 l24 28 l-38 4Z"/></g>
      <g fill="#7dd3fc"><path class="tearDrop" d="M118 400 C94 444 94 480 118 498 C142 480 142 444 118 400Z"/><path class="tearDrop d2" d="M522 400 C498 444 498 480 522 498 C546 480 546 444 522 400Z"/></g>
    </svg>`;
  }
  if (kind === 'heartgift') {
    return `<svg class="giftSvg giftSvg-heartgift" viewBox="0 0 640 560" role="img" aria-label="قلب هدية متحرك">
      <ellipse cx="320" cy="528" rx="225" ry="22" fill="rgba(0,0,0,.38)"/>
      <g class="heartGiftWhole">
        ${heartPath(320,315,1.08,'#e11d48','heartPulse')}
        <rect x="292" y="82" width="56" height="390" rx="18" fill="#f59e0b"/>
        <path d="M320 105 C245 28 145 58 158 132 C168 192 258 190 320 132 C382 190 472 192 482 132 C495 58 395 28 320 105Z" fill="#fbbf24"/>
        <circle cx="320" cy="122" r="34" fill="#d97706"/>
        <path d="M205 92 C245 72 288 88 306 118 M435 92 C395 72 352 88 334 118" fill="none" stroke="#92400e" stroke-width="10" stroke-linecap="round" opacity=".55"/>
      </g>${sparkle(92,170,0.75)}${sparkle(548,165,0.65)}${sparkle(525,410,0.55,'#fbcfe8')}
    </svg>`;
  }

  if (kind === 'hearthands') {
    return `<svg class="giftSvg giftSvg-hearthands" viewBox="0 0 640 560" role="img" aria-label="قلب باليدين متحرك">
      <g class="heartHandsWhole">
        ${heartPath(320,300,1.02,'#e11d48','heartPulse')}
        <g class="handL"><path d="M92 548 C82 430 112 330 188 268 L258 330 C205 382 184 452 196 548Z" fill="#f2b183"/><g fill="#f2b183" stroke="#c97b4a" stroke-width="7" stroke-linecap="round"><path d="M150 360 q-48-34-30-78 q44 8 58 62Z"/><path d="M190 330 q-38-52-8-88 q42 20 42 78Z"/><path d="M238 310 q-22-62 20-86 q34 32 14 88Z"/></g><path d="M92 548 h104 l-8-58 H104Z" fill="#2563eb"/></g>
        <g class="handR"><path d="M548 548 C558 430 528 330 452 268 L382 330 C435 382 456 452 444 548Z" fill="#e79a67"/><g fill="#e79a67" stroke="#b96a38" stroke-width="7" stroke-linecap="round"><path d="M490 360 q48-34 30-78 q-44 8-58 62Z"/><path d="M450 330 q38-52 8-88 q-42 20-42 78Z"/><path d="M402 310 q22-62-20-86 q-34 32-14 88Z"/></g><path d="M444 548 h104 l-12-58 h-84Z" fill="#db2777"/></g>
      </g>${sparkle(92,120,0.75)}${sparkle(548,110,0.65)}${heartPath(105,205,0.24,'#fb7185','kissHeart')}${heartPath(535,205,0.24,'#f472b6','kissHeart h3')}
    </svg>`;
  }
  if (kind === 'lipbite' || kind === 'pinkkiss' || kind === 'mouth') {
    const pink = kind === 'pinkkiss';
    const bite = kind === 'lipbite';
    return `<svg class="giftSvg giftSvg-${kind}" viewBox="0 0 640 560" role="img" aria-label="${bite ? 'عضّة شفة متحركة' : pink ? 'بوسة وردية متحركة' : 'فم متحرك'}">
      <defs><linearGradient id="lips-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pink ? '#f9a8d4' : '#fb7185'}"/><stop offset=".55" stop-color="${pink ? '#ec4899' : '#e11d48'}"/><stop offset="1" stop-color="${pink ? '#be185d' : '#881337'}"/></linearGradient></defs>
      <ellipse cx="320" cy="500" rx="235" ry="24" fill="rgba(0,0,0,.38)"/>
      <g class="kissWhole"><g class="kissLips">
        ${pink ? '<path d="M320 205 C275 125 165 130 118 225 C165 360 245 448 320 448 C395 448 475 360 522 225 C475 130 365 125 320 205Z" fill="url(#lips-' + u + ')"/><path d="M320 238 C285 195 218 205 196 258 C230 340 278 392 320 392 C362 392 410 340 444 258 C422 205 355 195 320 238Z" fill="#f472b6" opacity=".72"/><ellipse cx="320" cy="302" rx="36" ry="46" fill="#9d174d"/><ellipse cx="320" cy="302" rx="18" ry="27" fill="#831843"/><path d="M292 272 q28-18 56 0" fill="none" stroke="#fbcfe8" stroke-width="10" stroke-linecap="round" opacity=".8"/><path d="M190 220 C230 175 285 178 315 218 M450 220 C410 175 355 178 325 218" fill="none" stroke="#fff" stroke-width="14" stroke-linecap="round" opacity=".55"/>' : '<path d="M92 252 C150 158 250 138 320 205 C390 138 490 158 548 252 C500 392 415 462 320 462 C225 462 140 392 92 252Z" fill="url(#lips-' + u + ')"/><path d="M118 262 C210 232 268 246 320 272 C372 246 430 232 522 262 C440 292 378 298 320 292 C262 298 200 292 118 262Z" fill="#881337" opacity=".78"/><path d="M205 392 C260 428 380 428 435 392" fill="none" stroke="#fecdd3" stroke-width="17" stroke-linecap="round" opacity=".72"/>'}
        ${bite ? '<path d="M132 215 C220 285 420 285 508 215 C455 345 390 398 320 398 C250 398 185 345 132 215Z" fill="#450a0a"/><ellipse cx="320" cy="355" rx="100" ry="44" fill="#fb7185"/><path d="M185 238 Q320 300 455 238 L438 282 Q320 330 202 282Z" fill="#fff7ed"/><path d="M252 300 h92 l-12 72 q-34 22-68 0Z" fill="#fff7ed"/><path d="M252 300 h92" stroke="#fecdd3" stroke-width="10" stroke-linecap="round"/>' : '<path d="M118 222 C215 292 425 292 522 222 C430 268 210 268 118 222Z" fill="#881337" opacity=".55"/><path d="M150 330 C230 398 410 398 490 330 C420 368 220 368 150 330Z" fill="#fff" opacity=".28"/>' }
        <path d="M150 218 C205 168 275 166 318 210 M490 218 C435 168 365 166 322 210" fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round" opacity=".5"/>
      </g></g>
      ${heartPath(105,145,0.3,'#fb7185','kissHeart')}${heartPath(535,135,0.26,'#f472b6','kissHeart h3')}${sparkle(520,405,0.6)}${sparkle(105,410,0.55)}
    </svg>`;
  }
  if (kind === 'hug') {
    return `<svg class="giftSvg giftSvg-hug" viewBox="0 0 640 560" role="img" aria-label="حضن متحرك">
      <ellipse cx="320" cy="528" rx="240" ry="23" fill="rgba(0,0,0,.38)"/>
      <g class="hugWhole">
        <g class="hugPersonL">
          <path d="M132 532 C138 408 168 300 238 292 C306 300 334 408 340 532Z" fill="#2563eb"/>
          <path d="M190 330 Q238 366 286 330 L282 532 H194Z" fill="#38bdf8" opacity=".55"/>
          <rect x="214" y="238" width="48" height="76" rx="22" fill="#f2b183"/>
          <circle cx="238" cy="178" r="76" fill="#f2b183"/>
          <path d="M162 178 C164 92 314 88 316 178 C286 126 192 126 162 178Z" fill="#451a03"/>
          <circle cx="212" cy="184" r="9" fill="#1c1917"/><circle cx="264" cy="184" r="9" fill="#1c1917"/>
          <path d="M214 222 Q238 242 262 222" fill="none" stroke="#7c2d12" stroke-width="9" stroke-linecap="round"/>
          <ellipse cx="188" cy="212" rx="22" ry="13" fill="#f9a8d4"/><ellipse cx="288" cy="212" rx="22" ry="13" fill="#f9a8d4"/>
        </g>
        <g class="hugPersonR">
          <path d="M300 532 C306 408 334 300 402 292 C472 300 502 408 508 532Z" fill="#db2777"/>
          <path d="M354 330 Q402 366 450 330 L446 532 H358Z" fill="#f9a8d4" opacity=".55"/>
          <rect x="378" y="238" width="48" height="76" rx="22" fill="#c68642"/>
          <circle cx="402" cy="178" r="76" fill="#c68642"/>
          <path d="M326 178 C328 92 478 88 480 178 C450 126 356 126 326 178Z" fill="#111827"/>
          <circle cx="376" cy="184" r="9" fill="#1c1917"/><circle cx="428" cy="184" r="9" fill="#1c1917"/>
          <path d="M378 222 Q402 242 426 222" fill="none" stroke="#7c2d12" stroke-width="9" stroke-linecap="round"/>
          <ellipse cx="352" cy="212" rx="22" ry="13" fill="#f9a8d4"/><ellipse cx="452" cy="212" rx="22" ry="13" fill="#f9a8d4"/>
        </g>
        <path class="hugArmL" d="M178 348 C262 408 378 416 462 360" fill="none" stroke="#f2b183" stroke-width="46" stroke-linecap="round"/>
        <circle cx="466" cy="358" r="27" fill="#f2b183"/>
        <path class="hugArmR" d="M462 424 C378 478 262 482 178 430" fill="none" stroke="#c68642" stroke-width="46" stroke-linecap="round"/>
        <circle cx="174" cy="428" r="27" fill="#c68642"/>
      </g>
      <g class="hugTopHeart">${heartPath(320,104,0.42,'#e11d48','')}</g>
      ${heartPath(92,150,0.26,'#fb7185','kissHeart')}${heartPath(548,145,0.23,'#f472b6','kissHeart h3')}${sparkle(535,410,0.55)}${sparkle(105,415,0.5)}
    </svg>`;
  }
  if (kind === 'bride') {
    return `<svg class="giftSvg giftSvg-bride" viewBox="0 0 640 560" role="img" aria-label="عروس متحركة">
      <defs><linearGradient id="brideDress-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#fdf2f8"/><stop offset="1" stop-color="#fbcfe8"/></linearGradient></defs>
      <ellipse cx="320" cy="532" rx="235" ry="23" fill="rgba(0,0,0,.38)"/>
      <g class="weddingWhole">
        <path class="veil" d="M320 40 C200 62 148 195 172 370 C184 462 244 525 320 525 C396 525 456 462 468 370 C492 195 440 62 320 40Z" fill="#fff7ed" opacity=".2" stroke="#fbcfe8" stroke-width="7"/>
        <path d="M320 238 C250 300 198 432 158 532 L482 532 C442 432 390 300 320 238Z" fill="url(#brideDress-${u})"/>
        <path d="M320 238 C272 330 240 442 218 532 L422 532 C400 442 368 330 320 238Z" fill="#ffffff" opacity=".75"/>
        <path d="M205 470 q38-26 76 0 q38 26 76 0 q38-26 76 0" fill="none" stroke="#f9a8d4" stroke-width="9" stroke-linecap="round" opacity=".8"/>
        <g fill="#f472b6" opacity=".55"><circle cx="262" cy="420" r="7"/><circle cx="320" cy="445" r="7"/><circle cx="378" cy="420" r="7"/><circle cx="290" cy="492" r="7"/><circle cx="352" cy="492" r="7"/></g>
        <path d="M252 282 Q320 328 388 282 L402 348 Q320 392 238 348Z" fill="#fbcfe8"/>
        <path d="M238 348 Q320 392 402 348 L408 378 Q320 420 232 378Z" fill="#f472b6"/>
        <circle cx="320" cy="382" r="17" fill="#fbbf24"/><path d="M320 368 l5 10 11 1-8 8 2 11-10-6-10 6 2-11-8-8 11-1Z" fill="#fff7ed"/>
        <path d="M252 300 C215 345 225 400 278 428" fill="none" stroke="#f2b183" stroke-width="34" stroke-linecap="round"/>
        <path d="M388 300 C425 345 415 400 362 428" fill="none" stroke="#f2b183" stroke-width="34" stroke-linecap="round"/>
        <circle cx="320" cy="162" r="80" fill="#f2b183"/>
        <circle cx="320" cy="72" r="34" fill="#451a03"/>
        <path d="M240 158 C242 74 398 66 402 162 C372 108 270 104 240 158Z" fill="#451a03"/>
        <path d="M252 92 L288 50 L320 88 L352 50 L388 92 L364 118 L276 118Z" fill="#facc15"/>
        <circle cx="288" cy="58" r="8" fill="#fff7ed"/><circle cx="320" cy="72" r="9" fill="#f472b6"/><circle cx="352" cy="58" r="8" fill="#fff7ed"/>
        <path d="M266 150 q14-10 28-2 M346 148 q14-8 28 2" fill="none" stroke="#451a03" stroke-width="7" stroke-linecap="round"/>
        <circle cx="290" cy="168" r="10" fill="#1c1917"/><circle cx="350" cy="168" r="10" fill="#1c1917"/>
        <circle cx="294" cy="164" r="3.5" fill="#fff"/><circle cx="354" cy="164" r="3.5" fill="#fff"/>
        <path d="M294 204 Q320 228 346 204 Q320 216 294 204Z" fill="#e11d48"/>
        <ellipse cx="260" cy="196" rx="25" ry="14" fill="#f9a8d4"/><ellipse cx="380" cy="196" rx="25" ry="14" fill="#f9a8d4"/>
        <path d="M282 238 q38 26 76 0" fill="none" stroke="#fbbf24" stroke-width="8" stroke-linecap="round"/>
        <circle cx="320" cy="258" r="10" fill="#38bdf8"/>
        <g class="bouquet"><path d="M320 418 L284 482 L356 482Z" fill="#16a34a"/><path d="M320 418 L300 482 M320 418 L340 482" stroke="#15803d" stroke-width="7"/><circle cx="276" cy="398" r="33" fill="#fb7185"/><circle cx="320" cy="372" r="38" fill="#e11d48"/><circle cx="364" cy="398" r="33" fill="#f9a8d4"/><circle cx="298" cy="428" r="27" fill="#f472b6"/><circle cx="344" cy="428" r="27" fill="#be123c"/><circle cx="320" cy="372" r="13" fill="#fda4af"/><circle cx="276" cy="398" r="11" fill="#fda4af"/><circle cx="364" cy="398" r="11" fill="#fff1f2"/></g>
      </g>${heartPath(92,145,0.28,'#fb7185','')}${heartPath(548,140,0.25,'#f472b6','')}${sparkle(525,390,0.6)}${sparkle(112,400,0.5)}
    </svg>`;
  }
  if (kind === 'groom') {
    return `<svg class="giftSvg giftSvg-groom" viewBox="0 0 640 560" role="img" aria-label="عريس متحرك">
      <ellipse cx="320" cy="532" rx="225" ry="23" fill="rgba(0,0,0,.38)"/>
      <g class="weddingWhole">
        <path d="M205 300 C245 255 395 255 435 300 L462 532 L178 532Z" fill="#1e293b"/><path d="M205 318 C150 380 142 470 168 532 L228 532 C214 452 218 380 238 330Z M435 318 C490 380 498 470 472 532 L412 532 C426 452 422 380 402 330Z" fill="#334155"/><ellipse cx="218" cy="540" rx="58" ry="16" fill="#020617"/><ellipse cx="422" cy="540" rx="58" ry="16" fill="#020617"/><path d="M392 356 l42-14 -6 34Z" fill="#f9a8d4"/>
        <path d="M320 275 L255 532 L385 532Z" fill="#ffffff"/>
        <path d="M255 285 L320 390 L292 532 L205 532Z M385 285 L320 390 L348 532 L435 532Z" fill="#1f2937"/>
        <g class="bowtie"><path d="M320 315 L245 278 L245 352Z M320 315 L395 278 L395 352Z" fill="#be123c"/><circle cx="320" cy="315" r="24" fill="#881337"/></g>
        <circle cx="320" cy="165" r="84" fill="#c68642"/>
        <path d="M236 158 C240 68 402 62 406 162 C372 105 270 102 236 158Z" fill="#111827"/>
        <circle cx="290" cy="168" r="10" fill="#1c1917"/><circle cx="350" cy="168" r="10" fill="#1c1917"/>
        <path d="M290 208 Q320 232 350 208" fill="none" stroke="#7c2d12" stroke-width="10" stroke-linecap="round"/>
        <ellipse cx="262" cy="198" rx="24" ry="13" fill="#e79a67"/><ellipse cx="378" cy="198" rx="24" ry="13" fill="#e79a67"/>
        <g><circle cx="418" cy="365" r="28" fill="#e11d48"/><circle cx="418" cy="365" r="14" fill="#fb7185"/><path d="M418 392 q-8 34-28 48" fill="none" stroke="#16a34a" stroke-width="10" stroke-linecap="round"/></g>
        <g fill="#facc15"><circle cx="320" cy="430" r="10"/><circle cx="320" cy="478" r="10"/></g>
      </g>${heartPath(92,145,0.28,'#fb7185','kissHeart')}${heartPath(548,140,0.25,'#f472b6','kissHeart h3')}${sparkle(525,390,0.6)}
    </svg>`;
  }

  if (kind === 'dragon') {
    return `<svg class="giftSvg giftSvg-dragon" viewBox="0 0 900 520" role="img" aria-label="تنين متحرك">
      <defs><linearGradient id="dragonBody-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4ade80"/><stop offset=".6" stop-color="#16a34a"/><stop offset="1" stop-color="#14532d"/></linearGradient>
      <linearGradient id="dragonWing-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f59e0b"/><stop offset="1" stop-color="#b45309"/></linearGradient></defs>
      <g class="planeClouds" fill="#e0f2fe" opacity=".84"><circle cx="118" cy="466" r="34"/><circle cx="166" cy="450" r="44"/><circle cx="216" cy="468" r="32"/><rect x="88" y="460" width="158" height="32" rx="16"/><circle cx="684" cy="466" r="34"/><circle cx="732" cy="450" r="44"/><circle cx="782" cy="468" r="32"/><rect x="654" y="460" width="158" height="32" rx="16"/></g>
      <g class="dragonWhole">
        <path class="dragonTail" d="M250 330 C145 355 72 305 58 218 C50 165 102 140 132 178 C160 214 145 272 255 278Z" fill="url(#dragonBody-${u})"/>
        <path d="M62 218 L18 168 L92 168 L70 118 L142 178Z" fill="#f59e0b"/>
        <g class="dragonWing"><path d="M420 245 C350 95 205 28 82 58 C155 105 150 150 92 182 C190 190 205 238 145 278 C285 292 390 300 450 285Z" fill="url(#dragonWing-${u})"/><path d="M420 255 C330 155 220 105 130 108 M425 280 C320 225 215 205 150 222" fill="none" stroke="#92400e" stroke-width="10" stroke-linecap="round" opacity=".6"/></g>
        <path d="M235 335 C275 245 430 205 575 230 C680 248 735 300 720 360 C705 425 575 455 430 445 C300 436 205 405 235 335Z" fill="url(#dragonBody-${u})"/>
        <path d="M300 420 C430 455 620 445 700 385 C650 438 520 465 400 455 C330 449 300 438 300 420Z" fill="#fef3c7"/>
        <path d="M315 250 L350 195 L382 245 L420 188 L450 242 L490 192 L515 250 Q415 218 315 250Z" fill="#f59e0b"/>
        <g fill="#14532d" opacity=".45"><circle cx="360" cy="305" r="16"/><circle cx="455" cy="285" r="14"/><circle cx="550" cy="320" r="17"/><circle cx="410" cy="370" r="13"/><circle cx="520" cy="385" r="14"/></g>
        <g class="dragonLeg"><path d="M355 420 L315 485 Q308 505 338 505 L405 505 L430 438Z" fill="url(#dragonBody-${u})"/><path d="M330 505 l-28 18 M365 505 l-8 24 M400 505 l18 20" stroke="#facc15" stroke-width="11" stroke-linecap="round"/></g>
        <g class="dragonLeg leg2"><path d="M600 420 L650 485 Q662 505 632 505 L565 505 L545 438Z" fill="url(#dragonBody-${u})"/><path d="M580 505 l-20 20 M612 505 l2 24 M642 505 l28 16" stroke="#facc15" stroke-width="11" stroke-linecap="round"/></g>
        <path d="M625 385 C665 330 690 285 705 235 L790 260 C765 330 725 390 675 425Z" fill="url(#dragonBody-${u})"/>
        <g class="dragonHead">
          <path d="M665 235 C665 150 730 95 805 112 C868 126 895 180 875 238 C858 288 795 315 740 295 C695 279 665 262 665 235Z" fill="url(#dragonBody-${u})"/>
          <path d="M698 140 C648 118 612 82 600 34 C652 58 696 96 720 136Z M762 120 C728 86 712 46 718 6 C752 44 772 86 778 126Z" fill="#facc15"/>
          <ellipse cx="825" cy="252" rx="58" ry="42" fill="#bbf7d0"/>
          <circle cx="862" cy="235" r="14" fill="#14532d"/>
          <circle cx="765" cy="188" r="17" fill="#fef08a"/><ellipse cx="765" cy="188" rx="6" ry="15" fill="#111827"/>
          <path d="M728 162 q38-28 72-8" fill="none" stroke="#14532d" stroke-width="13" stroke-linecap="round"/>
          <path d="M790 282 Q828 302 862 278 Q850 315 812 315 Q790 302 790 282Z" fill="#450a0a"/>
          <path d="M800 286 l13 30 15-27 M848 284 l-12 28-14-25" fill="#fff"/>
          <g class="dragonFire"><path d="M852 298 C884 318 896 348 888 384 C866 358 844 346 818 348 C838 334 846 316 852 298Z" fill="#f97316"/><path d="M848 320 C868 336 876 356 872 374 C858 356 842 348 828 348 C840 338 845 330 848 320Z" fill="#facc15"/></g>
        </g>
      </g>
    </svg>`;
  }

  if (kind === 'rose') {
    return `<svg class="giftSvg giftSvg-rose" viewBox="0 0 640 560" role="img" aria-label="باقة ورد متحركة">
      <defs><linearGradient id="roseWrap-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fdf2f8"/><stop offset=".55" stop-color="#f9a8d4"/><stop offset="1" stop-color="#db2777"/></linearGradient>
      <radialGradient id="roseBloom-${u}" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="#fda4af"/><stop offset=".55" stop-color="#e11d48"/><stop offset="1" stop-color="#881337"/></radialGradient></defs>
      <ellipse cx="320" cy="528" rx="230" ry="23" fill="rgba(0,0,0,.38)"/>
      <g class="flowerWhole">
        <g fill="#16a34a"><path class="flowerLeaf" d="M238 292 C150 250 92 278 72 350 C150 370 222 348 252 312Z"/><path class="flowerLeaf leafR" d="M402 292 C490 250 548 278 568 350 C490 370 418 348 388 312Z"/><path d="M320 300 C300 220 340 190 382 218 C368 282 340 308 320 300Z" opacity=".85"/></g>
        <path d="M320 548 L168 292 Q320 238 472 292Z" fill="url(#roseWrap-${u})"/>
        <path d="M320 548 L238 282 Q320 260 402 282Z" fill="#fff7ed" opacity=".72"/>
        <path d="M214 340 Q320 386 426 340" fill="none" stroke="#be185d" stroke-width="12" stroke-linecap="round" opacity=".55"/>
        <g class="flowerHead">
          <g><circle cx="205" cy="238" r="72" fill="url(#roseBloom-${u})"/><path d="M176 214 q30-34 62-6 M190 256 q18-22 42-8" fill="none" stroke="#fecdd3" stroke-width="10" stroke-linecap="round" opacity=".8"/></g>
          <g><circle cx="435" cy="238" r="72" fill="url(#roseBloom-${u})"/><path d="M406 214 q30-34 62-6 M420 256 q18-22 42-8" fill="none" stroke="#fecdd3" stroke-width="10" stroke-linecap="round" opacity=".8"/></g>
          <g><circle cx="320" cy="168" r="88" fill="url(#roseBloom-${u})"/><path d="M282 140 q38-42 78-8 M300 188 q22-26 48-10" fill="none" stroke="#fff1f2" stroke-width="12" stroke-linecap="round" opacity=".85"/></g>
          <circle cx="262" cy="300" r="48" fill="#fb7185"/><circle cx="378" cy="300" r="48" fill="#f472b6"/>
          <path d="M238 292 q24-28 48 0 M354 292 q24-28 48 0" fill="none" stroke="#fff1f2" stroke-width="9" stroke-linecap="round"/>
        </g>
        <path d="M320 438 C258 386 178 408 192 462 C202 504 282 500 320 462 C358 500 438 504 448 462 C462 408 382 386 320 438Z" fill="#f59e0b"/>
        <circle cx="320" cy="455" r="27" fill="#b45309"/>
      </g>${sparkle(92,130,0.7)}${sparkle(548,120,0.6,'#fbcfe8')}${heartPath(105,390,0.24,'#fb7185','kissHeart')}${heartPath(535,390,0.22,'#f472b6','kissHeart h3')}
    </svg>`;
  }
  if (kind === 'coffee') {
    return `<svg class="giftSvg giftSvg-coffee" viewBox="0 0 640 560" role="img" aria-label="فنجان قهوة متحرك">
      <defs><linearGradient id="coffeeCup-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#fde68a"/><stop offset="1" stop-color="#f59e0b"/></linearGradient>
      <radialGradient id="coffeeTop-${u}" cx=".45" cy=".4" r=".8"><stop offset="0" stop-color="#b45309"/><stop offset="1" stop-color="#451a03"/></radialGradient></defs>
      <ellipse cx="320" cy="520" rx="245" ry="24" fill="rgba(0,0,0,.38)"/>
      <g class="drinkWhole">
        <g fill="none" stroke="#e0f2fe" stroke-width="17" stroke-linecap="round" opacity=".88"><path class="coffeeSteam" d="M238 190 C205 145 270 120 238 72"/><path class="coffeeSteam s2" d="M320 198 C287 150 353 126 320 70"/><path class="coffeeSteam s3" d="M402 190 C369 145 434 120 402 72"/></g>
        <path d="M462 285 C545 270 580 330 552 390 C528 442 470 452 430 428" fill="none" stroke="#f59e0b" stroke-width="42" stroke-linecap="round"/>
        <path d="M462 285 C545 270 580 330 552 390 C528 442 470 452 430 428" fill="none" stroke="#fff7ed" stroke-width="20" stroke-linecap="round"/>
        <path d="M150 238 h340 l-34 205 q-8 52-64 52 H248 q-56 0-64-52Z" fill="url(#coffeeCup-${u})"/>
        <ellipse cx="320" cy="240" rx="170" ry="42" fill="#fff7ed"/>
        <ellipse cx="320" cy="242" rx="146" ry="33" fill="url(#coffeeTop-${u})"/>
        <path d="M320 272 C286 246 262 232 262 218 C262 202 292 198 320 222 C348 198 378 202 378 218 C378 232 354 246 320 272Z" fill="#fde68a"/>
        <path d="M190 320 C205 405 238 462 292 482" fill="none" stroke="#ffffff" stroke-width="18" stroke-linecap="round" opacity=".65"/>
        <path d="M176 382 Q320 430 464 382" fill="none" stroke="#b45309" stroke-width="13" stroke-linecap="round" opacity=".55"/>
        <ellipse cx="320" cy="510" rx="225" ry="34" fill="#fbbf24"/>
        <ellipse cx="320" cy="500" rx="190" ry="27" fill="#fff7ed"/>
        <g fill="#451a03"><ellipse cx="205" cy="492" rx="25" ry="17" transform="rotate(-24 205 492)"/><ellipse cx="445" cy="492" rx="25" ry="17" transform="rotate(24 445 492)"/></g>
        <path d="M190 482 q18 10 30 20 M430 482 q18 10 30 20" stroke="#fde68a" stroke-width="6" fill="none" stroke-linecap="round"/>
      </g>${sparkle(92,330,0.65)}${sparkle(552,300,0.55,'#fde68a')}
    </svg>`;
  }
  if (kind === 'star') {
    return `<svg class="giftSvg giftSvg-star" viewBox="0 0 640 560" role="img" aria-label="نجمة ذهبية متحركة">
      <defs><radialGradient id="starBody-${u}" cx=".42" cy=".32" r=".9"><stop offset="0" stop-color="#fef9c3"/><stop offset=".48" stop-color="#facc15"/><stop offset="1" stop-color="#d97706"/></radialGradient></defs>
      <ellipse cx="320" cy="522" rx="220" ry="23" fill="rgba(0,0,0,.35)"/>
      <g class="starOrbit" fill="none" stroke="#67e8f9" stroke-width="10" stroke-linecap="round" opacity=".8"><path d="M92 390 C190 500 450 500 548 390"/><path d="M548 170 C450 62 190 62 92 170" opacity=".55"/></g>
      <g class="starWhole">
        <path d="M320 42 L398 205 L575 228 L448 352 L480 526 L320 442 L160 526 L192 352 L65 228 L242 205Z" fill="url(#starBody-${u})" stroke="#b45309" stroke-width="12" stroke-linejoin="round"/>
        <path d="M320 86 L372 198 L250 202Z M398 205 L520 226 L448 298Z M448 352 L452 478 L358 424Z" fill="#fff7ed" opacity=".38"/>
        <circle cx="278" cy="282" r="17" fill="#451a03"/><circle cx="362" cy="282" r="17" fill="#451a03"/>
        <circle cx="284" cy="276" r="6" fill="#fff"/><circle cx="368" cy="276" r="6" fill="#fff"/>
        <path d="M282 338 Q320 376 358 338" fill="none" stroke="#92400e" stroke-width="13" stroke-linecap="round"/>
        <ellipse cx="238" cy="326" rx="31" ry="17" fill="#fb7185" opacity=".75"/><ellipse cx="402" cy="326" rx="31" ry="17" fill="#fb7185" opacity=".75"/>
      </g>${sparkle(88,110,0.85)}${sparkle(552,105,0.75,'#bae6fd')}${sparkle(540,455,0.65)}${sparkle(100,455,0.6,'#fbcfe8')}
    </svg>`;
  }
  if (kind === 'crown') {
    return `<svg class="giftSvg giftSvg-crown" viewBox="0 0 640 560" role="img" aria-label="تاج ملكي متحرك">
      <defs><linearGradient id="crownGold-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fef08a"/><stop offset=".48" stop-color="#f59e0b"/><stop offset="1" stop-color="#b45309"/></linearGradient>
      <linearGradient id="crownVelvet-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#be123c"/><stop offset="1" stop-color="#881337"/></linearGradient></defs>
      <ellipse cx="320" cy="522" rx="245" ry="24" fill="rgba(0,0,0,.38)"/>
      <g class="crownWhole">
        <path d="M150 390 C170 250 245 170 320 170 C395 170 470 250 490 390Z" fill="url(#crownVelvet-${u})"/>
        <path d="M112 402 L82 150 L218 268 L320 92 L422 268 L558 150 L528 402Z" fill="url(#crownGold-${u})" stroke="#92400e" stroke-width="10" stroke-linejoin="round"/>
        <path d="M112 402 L150 230 L218 318 L320 176 L422 318 L490 230 L528 402Z" fill="#fbbf24" opacity=".58"/>
        <g><circle cx="82" cy="132" r="34" fill="#facc15" stroke="#b45309" stroke-width="8"/><circle cx="320" cy="72" r="40" fill="#facc15" stroke="#b45309" stroke-width="8"/><circle cx="558" cy="132" r="34" fill="#facc15" stroke="#b45309" stroke-width="8"/></g>
        <path d="M320 38 v68 M286 72 h68" stroke="#fff7ed" stroke-width="13" stroke-linecap="round"/>
        <rect x="96" y="392" width="448" height="92" rx="38" fill="url(#crownGold-${u})" stroke="#92400e" stroke-width="10"/>
        <g class="crownGems"><circle cx="190" cy="438" r="30" fill="#38bdf8" stroke="#e0f2fe" stroke-width="7"/><path d="M320 398 L362 438 L320 480 L278 438Z" fill="#e11d48" stroke="#fecdd3" stroke-width="7"/><circle cx="450" cy="438" r="30" fill="#a855f7" stroke="#f3e8ff" stroke-width="7"/></g>
        <g fill="#fff7ed"><circle cx="150" cy="438" r="10"/><circle cx="245" cy="438" r="10"/><circle cx="395" cy="438" r="10"/><circle cx="490" cy="438" r="10"/></g>
        <path d="M150 350 L190 250 M490 350 L450 250" stroke="#fff7ed" stroke-width="13" stroke-linecap="round" opacity=".55"/>
      </g>${sparkle(82,300,0.75)}${sparkle(558,300,0.7,'#fbcfe8')}${sparkle(320,520,0.55)}
    </svg>`;
  }
  if (kind === 'rocket') {
    return `<svg class="giftSvg giftSvg-rocket" viewBox="0 0 640 560" role="img" aria-label="صاروخ متحرك">
      <defs><linearGradient id="rocketBody-${u}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e0f2fe"/><stop offset=".48" stop-color="#ffffff"/><stop offset="1" stop-color="#94a3b8"/></linearGradient>
      <linearGradient id="rocketRed-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fb7185"/><stop offset="1" stop-color="#be123c"/></linearGradient></defs>
      <g fill="#e2e8f0" opacity=".9"><circle class="rocketSmoke" cx="238" cy="492" r="42"/><circle class="rocketSmoke s2" cx="320" cy="515" r="54"/><circle class="rocketSmoke s3" cx="402" cy="492" r="42"/></g>
      <g class="rocketWhole">
        <g class="rocketFlame"><path d="M320 548 C282 478 292 430 320 392 C348 430 358 478 320 548Z" fill="#f97316"/><path d="M320 510 C300 468 304 438 320 414 C336 438 340 468 320 510Z" fill="#fde047"/></g>
        <path d="M238 330 C160 380 128 452 142 500 C190 478 232 452 258 420Z" fill="url(#rocketRed-${u})"/>
        <path d="M402 330 C480 380 512 452 498 500 C450 478 408 452 382 420Z" fill="url(#rocketRed-${u})"/>
        <path d="M320 28 C402 112 438 220 430 350 C426 420 382 458 320 458 C258 458 214 420 210 350 C202 220 238 112 320 28Z" fill="url(#rocketBody-${u})"/>
        <path d="M320 28 C366 76 398 138 416 208 L224 208 C242 138 274 76 320 28Z" fill="url(#rocketRed-${u})"/>
        <path d="M224 208 h192 M218 386 h204" stroke="#be123c" stroke-width="14" stroke-linecap="round"/>
        <circle cx="320" cy="292" r="68" fill="#0ea5e9" stroke="#334155" stroke-width="16"/>
        <circle cx="320" cy="292" r="48" fill="#bae6fd"/>
        <path d="M286 262 q30-24 62-6 M292 326 q28 18 56 0" fill="none" stroke="#ffffff" stroke-width="13" stroke-linecap="round" opacity=".8"/>
        <path d="M248 150 C232 230 232 330 252 410" fill="none" stroke="#ffffff" stroke-width="17" stroke-linecap="round" opacity=".72"/>
        <path d="M320 352 l13 27 30 4-22 21 6 30-27-15-27 15 6-30-22-21 30-4Z" fill="#f59e0b"/>
      </g>${sparkle(92,120,0.8)}${sparkle(548,105,0.7,'#bae6fd')}${sparkle(540,330,0.6)}${sparkle(100,330,0.55,'#fbcfe8')}
    </svg>`;
  }
  return `<svg class="giftSvg giftSvg-coins" viewBox="0 0 640 600" role="img" aria-label="رشاش يرش أموال ورقية">
    <defs>
      <linearGradient id="bill-${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bbf7d0"/><stop offset=".55" stop-color="#4ade80"/><stop offset="1" stop-color="#16a34a"/></linearGradient>
      <linearGradient id="moneyGun-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset=".5" stop-color="#f59e0b"/><stop offset="1" stop-color="#b45309"/></linearGradient>
      <linearGradient id="moneyGunRed-${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fb7185"/><stop offset="1" stop-color="#be123c"/></linearGradient>
    </defs>
    <ellipse cx="320" cy="552" rx="255" ry="24" fill="rgba(0,0,0,.4)"/>
    <g class="coinsWhole">
      <g transform="translate(320 92) rotate(-12) scale(1.05)"><g class="billFloat b1"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g><g transform="translate(205 132) rotate(-28) scale(0.92)"><g class="billFloat b2"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g><g transform="translate(438 132) rotate(24) scale(0.92)"><g class="billFloat b3"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g><g transform="translate(128 225) rotate(-42) scale(0.82)"><g class="billFloat b4"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g><g transform="translate(515 225) rotate(40) scale(0.82)"><g class="billFloat b5"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g><g transform="translate(255 205) rotate(-18) scale(0.78)"><g class="billFloat b6"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g><g transform="translate(390 205) rotate(16) scale(0.78)"><g class="billFloat b7"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g><g transform="translate(320 178) rotate(4) scale(0.88)"><g class="billFloat b8"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g><g transform="translate(170 310) rotate(-55) scale(0.7)"><g class="billFloat b9"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g><g transform="translate(472 310) rotate(52) scale(0.7)"><g class="billFloat b10"><rect x="-72" y="-38" width="144" height="76" rx="10" fill="url(#bill-${u})"/><rect x="-60" y="-27" width="120" height="54" rx="7" fill="none" stroke="#166534" stroke-width="4" opacity=".65"/><ellipse cx="0" cy="0" rx="27" ry="21" fill="#dcfce7" stroke="#15803d" stroke-width="4"/><text x="0" y="10" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#166534">€</text><circle cx="-48" cy="-16" r="8" fill="#bbf7d0"/><circle cx="48" cy="16" r="8" fill="#bbf7d0"/><path d="M-58 20 q28-14 58 0 q30 14 58 0" fill="none" stroke="#15803d" stroke-width="4" opacity=".45"/></g></g>
      <g class="moneyGun" transform="translate(320 540) scale(1.16) translate(-320 -540)">
        <path d="M238 512 L276 382 H364 L402 512Z" fill="url(#moneyGun-${u})"/>
        <path d="M252 512 L286 408 H354 L388 512Z" fill="#fbbf24" opacity=".72"/>
        <rect x="252" y="318" width="136" height="78" rx="24" fill="url(#moneyGunRed-${u})"/>
        <rect x="276" y="282" width="88" height="58" rx="16" fill="#78350f"/>
        <rect x="292" y="258" width="56" height="42" rx="12" fill="#111827"/>
        <g transform="translate(320 238) rotate(-8)"><g class="billFloat b11"><rect x="-72" y="-34" width="144" height="68" rx="9" fill="url(#bill-${u})"/><rect x="-60" y="-24" width="120" height="48" rx="6" fill="none" stroke="#166534" stroke-width="5"/><circle cx="0" cy="0" r="20" fill="#dcfce7"/><text x="0" y="8" text-anchor="middle" font-family="Arial" font-size="24" font-weight="bold" fill="#166534">€</text></g></g>
        <path d="M252 430 C196 430 168 470 178 512 L238 512 C232 478 238 452 252 430Z M388 430 C444 430 472 470 462 512 L402 512 C408 478 402 452 388 430Z" fill="#92400e"/>
        <circle cx="320" cy="452" r="42" fill="#fff7ed" stroke="#92400e" stroke-width="7"/>
        <text x="320" y="468" text-anchor="middle" font-family="Arial" font-size="44" font-weight="bold" fill="#b45309">€</text>
        <path d="M232 512 h176 l18 34 q6 18-16 18 H230 q-22 0-16-18Z" fill="#78350f"/>
        <circle cx="252" cy="356" r="12" fill="#fef08a"/><circle cx="388" cy="356" r="12" fill="#fef08a"/>
      </g>
    </g>
  </svg>`;
}
let giftFxCounter = 0;
function playGiftAnimation(gift, fromName, toName) {
  if (!gift || !ANIMATED_GIFT_KINDS.includes(gift.animated)) return;
  giftFxQueue.push({ gift, fromName: fromName || '', toName: toName || '' });
  // سقف الطابور: عند إغراق الهدايا نتخطى الأقدم حتى ما تتراكم دقائق أنيميشن
  while (giftFxQueue.length > 3) giftFxQueue.shift();
  if (!giftFxPlaying) nextGiftAnimation();
}
function nextGiftAnimation() {
  const item = giftFxQueue.shift();
  if (!item) { giftFxPlaying = false; return; }
  giftFxPlaying = true;
  const fx = document.createElement('div');
  fx.className = 'giftFx giftFx-' + item.gift.animated;
  const giftAccents = { rose: '#f472b6', coffee: '#f59e0b', star: '#facc15', crown: '#facc15', rocket: '#38bdf8',
    lion: '#f59e0b', tiger: '#fb923c', whale: '#38bdf8', car: '#fb7185', plane: '#7dd3fc', ship: '#38bdf8',
    yacht: '#67e8f9', dragon: '#4ade80', eagle: '#fbbf24', peacock: '#2dd4bf', octopus: '#e879f9',
    butterfly: '#c084fc', coins: '#4ade80', bag: '#facc15', bride: '#f9a8d4', groom: '#fda4af' };
  fx.style.setProperty('--gift-accent', giftAccents[item.gift.animated] || '#f472b6');
  fx.setAttribute('aria-hidden', 'true');
  fx.innerHTML = '<div class="giftFxRing"></div><div class="giftFxRing giftFxRing2"></div>' +
    '<div class="giftFxSparkles">✨⭐✨</div>' +
    '<div class="giftFxArt">' + giftSvg(item.gift.animated, 'fx' + (++giftFxCounter)) + '</div>' +
    '<div class="giftFxCaption">🎁 ' + esc(item.fromName) + ' أهدى ' + esc(item.gift.icon) + ' ' +
    esc(item.gift.name) + (item.toName ? ' إلى ' + esc(item.toName) : '') + '</div>';
  // 🎆 شرارات ألعاب نارية تفقع من النص بكل الاتجاهات (٣ دفعات)
  const colors = ['#facc15', '#f472b6', '#38bdf8', '#a78bfa', '#4ade80', '#fb923c', '#ffffff'];
  for (let burst = 0; burst < 4; burst++) {
    for (let i = 0; i < 20; i++) {
      const p = document.createElement('span');
      p.className = 'giftFxParticle';
      const ang = (i / 20) * Math.PI * 2 + burst * 0.4 + Math.random() * 0.25;
      const dist = 26 + Math.random() * 30;
      p.style.setProperty('--x', (Math.cos(ang) * dist).toFixed(1) + 'vmin');
      p.style.setProperty('--y', (Math.sin(ang) * dist).toFixed(1) + 'vmin');
      p.style.setProperty('--c', colors[(i + burst * 2) % colors.length]);
      p.style.setProperty('--d', (burst * 0.55 + Math.random() * 0.12).toFixed(2) + 's');
      p.style.setProperty('--s', (7 + Math.random() * 8).toFixed(0) + 'px');
      fx.appendChild(p);
    }
  }
  if (item.gift.animated === 'coins') {
    // 💵 رشاش أموال ورقية: أوراق تنزل من الأعلى الشاشة كلها
    const bills = ['💵', '💶', '💸', '💴'];
    for (let i = 0; i < 30; i++) {
      const b = document.createElement('span');
      b.className = 'giftFxBill';
      b.textContent = bills[i % bills.length];
      b.style.left = (2 + Math.random() * 92) + 'vw';
      b.style.setProperty('--bx', ((Math.random() - 0.5) * 22).toFixed(1) + 'vw');
      b.style.setProperty('--br', ((Math.random() - 0.5) * 720).toFixed(0) + 'deg');
      b.style.setProperty('--bd', (2.1 + Math.random() * 1.4).toFixed(2) + 's');
      b.style.setProperty('--bdel', (Math.random() * 1.1).toFixed(2) + 's');
      fx.appendChild(b);
    }
  }
  document.body.appendChild(fx);
  playGiftSound(item.gift.animated);
  setTimeout(() => { fx.remove(); nextGiftAnimation(); }, 4700);
}
let giftToSel = ''; // اختيار المُهدى إليه يبقى محفوظ عبر إعادة الرسم
let lastChatAuthors = []; // آخر من كتب بالغرفة، يطلع أول بقائمة الهدايا
let giftRefreshBusy = false;
// عضو جديد انضم بعد ما فتحت الصفحة ما كان يظهر بالهدايا لأن القائمة من
// بيانات قديمة؛ نجيب الأعضاء طازجين من السيرفر كل ما تنفتح لوحة الهدايا
async function refreshGiftRecipients(c) {
  if (!c || giftRefreshBusy) return;
  giftRefreshBusy = true;
  try {
    const grp = groupById(c, currentRoom);
    const r = await api('/api/community/members?comm=' + encodeURIComponent(c.id) +
      (grp ? '&group=' + encodeURIComponent(grp.id) : ''));
    const fresh = commById(c.id);
    if (fresh && Array.isArray(r.members)) {
      fresh.members = r.members.map((m) => m.username);
      fresh.memberCount = r.members.length;
      if (giftBoxOpen && view === 'comm' && currentComm === c.id) paintGiftBox(fresh);
    }
  } catch (e) { /* القائمة القديمة تبقى */ } finally { giftRefreshBusy = false; }
}
function paintGiftBox(c) {
  const slot = document.getElementById('giftSlot');
  if (!slot) return;
  const prevSel = document.getElementById('giftTo');
  if (prevSel && prevSel.value) giftToSel = prevSel.value;
  if (!giftBoxOpen) { slot.innerHTML = ''; return; }
  const rid = roomIdOf(c);
  const seenNames = new Set();
  const others = [...lastChatAuthors, ...(c.members || [])].filter((m) => {
    const k = String(m || '').toLowerCase();
    if (!k || seenNames.has(k)) return false;
    seenNames.add(k);
    return !data.me || k !== data.me.username.toLowerCase();
  });
  const ownerFree = Boolean(data.me && data.me.isOwner);
  const toSel = '<label class="giftToLabel" for="giftTo">أرسل الهدية إلى</label>' +
    '<select id="giftTo" class="giftTo">' + others.map((m) => '<option value="' + esc(m) + '"' +
      (m === giftToSel ? ' selected' : '') + '>' + esc(m) + '</option>').join('') + '</select>';
  let body = '';
  if (giftTab === 'stickers' || giftTab === 'mine') {
    body = stickerSectionsHtml('sendSticker', rid, giftTab);
  } else if (giftTab === 'coins') {
    body = toSel +
      '<div class="row giftCoinsRow"><input id="giftCoinsAmount" class="growInput" type="number" min="1" max="' +
      (ownerFree ? '100000' : '5000') + '" inputmode="numeric" placeholder="كم عملة؟ 🪙">' +
      '<button class="btn small green" data-act="sendCoins" data-source="panel">🪙 إرسال عملات</button></div>' +
      '<div class="sub giftNote">' + (ownerFree
        ? 'تستطيع إعطاء عملات لأي شخص من خانة العملات أعلاه 🪙'
        : 'تستطيع تحويل عملات من رصيدك من خانة العملات أعلاه 🪙') + '</div>';
  } else {
    body = toSel + '<div class="giftGrid">' +
      (data.gifts || []).map((g) => {
        const afford = ownerFree || (data.balance || 0) >= (g.cost || 0);
        return '<button class="giftBtn giftBtnBig' + (afford ? '' : ' giftCantAfford') +
          '" data-act="sendGift" data-id="' + rid +
          '" data-gift="' + g.id + '" title="هدية كبيرة متحركة على الشاشة"' +
          ' aria-label="' + esc(g.name) + ' ' + (ownerFree ? 'مجانًا' : g.cost + ' عملة') + '"' +
          '><span class="giftIcon">' + (g.animated ? giftSvg(g.animated, 'panel-' + g.id) : g.icon) + '</span>' +
          '<span class="giftName">' + esc(g.name) + '</span>' +
          '<span class="giftAnimated">متحركة ✨</span>' +
          '<span class="giftCost">' + (ownerFree ? 'مجانًا' : g.cost + ' عملة') + '</span></button>';
      }).join('') + '</div>' +
      '<div class="sub giftNote">' + (ownerFree
        ? 'تستطيع إهداء أي شخص في المجموعة مجانًا 👑'
        : 'الهدايا بعملات مدفوعة، والمستلم يأخذ نصف قيمتها عملات تتجمع في رصيده.') + '</div>';
  }
  slot.innerHTML = '<div class="giftPanel"><div class="giftHead"><span>' +
    (ownerFree ? '👑 هداياك وملصقاتك مجانًا كمالك' : '🎁 رصيدك ' + (data.balance || 0) + ' عملة') + '</span>' +
    '<button class="iconBtn" data-act="giftBox" data-id="' + rid + '" aria-label="إخفاء">✕</button></div>' +
    giftTabsHtml(giftTab, 'giftTab', false) + body + '</div>';
  const sel = document.getElementById('giftTo');
  if (sel) sel.addEventListener('change', () => { giftToSel = sel.value; });
}

/* -------- 🎬 مشاهدة معًا: يوتيوب فوق الدردشة، المضيف يتحكم والكل يتزامن -------- */
const watch = { commId: null, videoId: null, playing: false, basePos: 0, baseAt: 0,
  isHost: false, canControl: false, hostName: '', viewers: 0, timer: null, active: false,
  title: '', channel: '', thumb: '', durationSec: 0,
  embedErrorFor: null, paintedKey: '', serverPlaying: null };
// فيديوهات معروفة تقبل التضمين، كبدائل سريعة إذا صاحب الفيديو منع التشغيل هنا
const WATCH_SUGGESTIONS = [
  { id: 'jfKfPfyJRdk', label: '🎧 موسيقى هادية' },
  { id: 'aqz-KE-bpKQ', label: '🐰 فيلم كرتون قصير' },
  { id: 'jNQXAC9IVRw', label: '🐘 أول فيديو بيوتيوب' },
];
function watchSuggestionsHtml(rid) {
  return '<div class="watchSuggest"><span>حاول شخص من هدول، بيشتغلوا هنا أكيد:</span>' +
    WATCH_SUGGESTIONS.map((s) => '<button class="chipBtn" data-act="watchSuggest" data-id="' +
      rid + '" data-vid="' + s.id + '">' + s.label + '</button>').join('') + '</div>';
}
/* 🔍 بحث بالاسم: يكتب اسم أغنية/أي شيء وتطلعله نتائج، ضغطة واحدة تشغّل للكل */
const watchSearch = { q: '', results: null, busy: false, error: '', wantFocus: false };
function watchSearchReset() {
  watchSearch.q = ''; watchSearch.results = null;
  watchSearch.busy = false; watchSearch.error = '';
}
function watchResultsHtml(rid) {
  if (watchSearch.busy) return '<div class="watchSuggest"><span>🔍 نبحث…</span></div>';
  if (watchSearch.error) return '<div class="watchSuggest"><span>' + esc(watchSearch.error) + '</span></div>';
  if (!watchSearch.results) return '';
  if (!watchSearch.results.length) {
    return '<div class="watchSuggest"><span>ما وجدنا شي، حاول كلمات أخرى 🎬</span></div>';
  }
  return '<div class="watchResults">' + watchSearch.results.map((r) =>
    '<button class="watchResult" data-act="watchSuggest" data-id="' + rid +
    '" data-vid="' + esc(r.videoId) + '" data-title="' + esc(r.title || '') +
    '" data-channel="' + esc(r.channel || '') + '" data-duration="' +
    esc(r.duration || '') + '">' +
    '<img class="ytThumb" alt="" loading="lazy" src="' + esc(r.thumb) + '">' +
    '<span class="ytInfo"><span class="ytTitle">' + esc(r.title) + '</span>' +
    '<span class="ytChan">' + esc(r.channel) +
    (r.duration ? ' · ' + esc(r.duration) : '') + '</span></span>' +
    '<span class="ytPlay">▶️ شغّل للكل</span></button>').join('') + '</div>';
}
function canWatchControl(c) {
  if (!data.me) return false;
  if (data.me.isOwner || c.isAnyLeader || c.isCoordinator) return true;
  const g = currentRoom ? (c.groups || []).find((x) => x.id === currentRoom) : null;
  return Boolean(g && g.isHost); // صاحب المجموعة والمضيفون الذي عيّنهم
}
// يوتيوب يبلّغنا إذا منع التضمين (101/150) أو حدث خطأ بالمشغّل (153 وغيره)
window.addEventListener('message', (e) => {
  if (e.origin !== 'https://www.youtube-nocookie.com') return;
  let msg = e.data;
  try { if (typeof msg === 'string') msg = JSON.parse(msg); } catch (err) { return; }
  if (msg && msg.event === 'onError' && watch.active &&
      watch.embedErrorFor !== watch.videoId) {
    watch.embedErrorFor = watch.videoId;
    const c = parentCommOf(watch.commId);
    if (c) paintWatch(c);
  }
});
function watchLocalPos() {
  return Math.max(0, watch.basePos + (watch.playing ? (Date.now() - watch.baseAt) / 1000 : 0));
}
function watchCmd(func, args) {
  const frame = document.getElementById('watchFrame');
  if (frame && frame.contentWindow) {
    try {
      frame.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func, args: args || [] }),
        'https://www.youtube-nocookie.com');
    } catch (e) {}
  }
}
function watchControlsHtml(rid, control) {
  return control
    ? '<span class="watchCtrls">' +
      '<button class="iconBtn" data-act="watchSeek" data-id="' + rid + '" data-delta="-10" title="رجوع 10 ثواني">⏪</button>' +
      '<button class="iconBtn" id="watchToggleBtn" data-act="watchToggle" data-id="' + rid + '" title="تشغيل/إيقاف">' +
        (watch.playing ? '⏸️' : '▶️') + '</button>' +
      '<button class="iconBtn" data-act="watchSeek" data-id="' + rid + '" data-delta="10" title="تقديم 10 ثواني">⏩</button>' +
      '<button class="watchCloseBtn" data-act="watchStop" data-id="' + rid +
      '" title="إغلاق المشاهدة" aria-label="إغلاق المشاهدة">✕ إغلاق المشاهدة</button></span>'
    : '<span class="watchMeta">التحكم للقادة والمنسقين والمضيف 🎬</span>';
}
function paintWatch(c) {
  const slot = document.getElementById('watchSlot');
  if (!slot) return;
  const rid = roomIdOf(c);
  const control = canWatchControl(c) || watch.canControl;
  if (!watch.active) {
    const searchKey = watchSearch.busy ? 'busy'
      : watchSearch.error ? 'err:' + watchSearch.error
      : watchSearch.results ? 'res:' + watchSearch.q + ':' + watchSearch.results.length : 'idle';
    const key = 'off:' + rid + ':' + (watchBoxOpen && control ? 'open:' + searchKey : 'closed');
    if (watch.paintedKey === key && slot.innerHTML) return;
    watch.paintedKey = key;
    const oldEl = document.getElementById('watchSearch');
    const oldVal = oldEl ? oldEl.value : watchSearch.q;
    slot.innerHTML = (watchBoxOpen && control)
      ? '<div class="watchRow"><input id="watchSearch" placeholder="اكتب اسم أغنية أو أي شيء 🎬">' +
        '<button class="btn small" data-act="watchSearch" data-id="' + rid + '">🔍 ابحث</button>' +
        '<button class="iconBtn" data-act="watchBox" data-id="' + rid +
        '" title="إخفاء" aria-label="إخفاء">✕</button></div>' +
        watchResultsHtml(rid) + watchSuggestionsHtml(rid)
      : '';
    const searchEl = document.getElementById('watchSearch');
    if (searchEl) {
      searchEl.value = oldVal;
      if (watchSearch.wantFocus) { watchSearch.wantFocus = false; searchEl.focus(); }
    }
    updateBackgroundPlayback();
    return;
  }
  const blocked = watch.embedErrorFor === watch.videoId;
  // control خارجًا مفتاح إعادة البناء: تغيّر الصلاحية يحدّث الأزرار بس، ما يطفّي الفيديو
  const key = 'on:' + rid + ':' + watch.videoId + ':' + (blocked ? 'blocked' : 'play');
  if (watch.paintedKey === key && document.getElementById(blocked ? 'watchBlockedBox' : 'watchFrame')) {
    // ما نلمس المشغّل أبدًا بالاستطلاع: نقل/إعادة بناء الإطار يطفّي الفيديو.
    // نحدّث فقط نص المشاهدين وأيقونة التشغيل وأزرار التحكم بمكانها.
    const meta = document.getElementById('watchMeta');
    if (meta) meta.textContent = watch.hostName + (control ? ' (أنت تتحكم)' : '') +
      ' · 👁️ ' + watch.viewers;
    const wrap = document.getElementById('watchCtrlsWrap');
    if (wrap && wrap.dataset.ctl !== (control ? '1' : '0')) {
      wrap.dataset.ctl = control ? '1' : '0';
      wrap.innerHTML = watchControlsHtml(rid, control);
    }
    const tog = document.getElementById('watchToggleBtn');
    if (tog) tog.textContent = watch.playing ? '⏸️' : '▶️';
    if (!blocked) { updateBackgroundPlayback(); return; }
    if (watch.paintedControl === control) return;
    // محظور التضمين: لا يوجد فيديو يعمل ينطفئ، إعادة الرسم آمنة لعرض أزرار التحكم
  }
  watch.paintedControl = control;
  watch.paintedKey = key;
  const frameHtml = blocked
    ? '<div class="watchBlocked" id="watchBlockedBox"><div class="watchBlockedIcon">🎬</div>' +
      '<p><b>هالفيديو ما بيشتغل هنا</b><br>صاحبه مانع تشغيله خارجًا يوتيوب، ليس ذنبك ولا ذنبنا 🙂</p>' +
      '<div class="watchBlockedBtns">' +
      '<a class="btn small" target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=' +
        encodeURIComponent(watch.videoId) + '">▶️ افتحه على يوتيوب</a>' +
      (control
        ? '<button class="btn small ghost" data-act="watchRetry" data-id="' + rid +
          '">🔄 حاول أغنية أخرى</button>' +
          '<button class="watchCloseBtn" data-act="watchStop" data-id="' + rid +
          '" aria-label="إغلاق المشاهدة">✕ إغلاق المشاهدة</button></div>' + watchSuggestionsHtml(rid)
        : '</div>') + '</div>'
    : '<div class="watchFrameWrap"><iframe id="watchFrame" data-vid="' + esc(watch.videoId) + '"' +
      ' src="https://www.youtube-nocookie.com/embed/' + encodeURIComponent(watch.videoId) +
      '?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=' +
      encodeURIComponent(location.origin) + '&start=' + Math.floor(watchLocalPos()) + '"' +
      ' referrerpolicy="strict-origin-when-cross-origin"' +
      ' title="مشاهدة معًا" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>';
  slot.innerHTML = '<div class="watchBox"><div class="watchHead">' +
    '<span class="watchBadge">🎬 مشاهدة معًا</span>' +
    '<span class="watchMeta" id="watchMeta">' + esc(watch.hostName) +
    (control ? ' (أنت تتحكم)' : '') + ' · 👁️ ' + watch.viewers + '</span>' +
    '<span id="watchCtrlsWrap" data-ctl="' + (control ? '1' : '0') + '">' +
    watchControlsHtml(rid, control) + '</span>' +
    '</div>' + frameHtml + '</div>';
  const frame = document.getElementById('watchFrame');
  if (frame && !frame.dataset.listening) {
    frame.dataset.listening = '1';
    const hello = () => {
      try {
        frame.contentWindow.postMessage(
          JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
          'https://www.youtube-nocookie.com');
      } catch (e) {}
      // فيديو جديد/دخول متأخر: autoplay وحده ما يكفي — أمر صريح حسب حالة السيرفر،
      // مع إعادتين قصيرتين لأن المشغّل ممكن ما يكون جاهز لحظة التحميل
      const syncState = () => {
        if (!watch.active || frame.dataset.vid !== watch.videoId ||
            document.getElementById('watchFrame') !== frame) return;
        watchCmd(watch.playing ? 'playVideo' : 'pauseVideo');
      };
      syncState();
      setTimeout(syncState, 700);
      setTimeout(syncState, 1800);
    };
    frame.addEventListener('load', hello);
    hello();
  }
  updateBackgroundPlayback();
}
async function refreshWatch(c, first) {
  const rid = roomIdOf(c);
  try {
    const r = await api('/api/community/watch?comm=' + encodeURIComponent(rid));
    const w = r.watch || { active: false };
    watch.canControl = Boolean(w.canControl);
    if (!w.active) {
      if (watch.active || first) {
        watch.active = false; watch.videoId = null; watch.embedErrorFor = null;
        watch.title = ''; watch.channel = ''; watch.thumb = ''; watch.durationSec = 0;
        watch.commId = rid; watch.serverPlaying = null; watch.paintedKey = '';
        paintWatch(c);
      }
      updateBackgroundPlayback();
      return;
    }
    const newVideo = watch.videoId !== w.videoId || !watch.active;
    if (newVideo) { watch.embedErrorFor = null; watch.serverPlaying = null; }
    const localPos = watchLocalPos();
    const serverPos = Number(w.position) || 0;
    const drift = Math.abs(serverPos - localPos);
    watch.active = true; watch.commId = rid; watch.videoId = w.videoId;
    watch.isHost = Boolean(w.canControl); watch.hostName = w.hostName || '';
    watch.viewers = w.viewers || 0;
    watch.title = w.title || watch.title || '';
    watch.channel = w.channel || watch.channel || '';
    watch.thumb = w.thumb || watch.thumb || '';
    watch.durationSec = Number(w.durationSec) || watch.durationSec || 0;
    watch.playing = Boolean(w.playing);
    if (newVideo || drift > 3) { watch.basePos = serverPos; watch.baseAt = Date.now(); }
    paintWatch(c);
    if (!newVideo) {
      // المزامنة ما تطفّي الفيديو: تصحيح فقط عند انحراف واضح (أقل من خطوة 10 ثواني)،
      // والـseek يوصل للمشاهدين حتى والفيديو موقوف،
      // وتشغيل/إيقاف فقط إذا المشرف غيّر الحالة فعليًا من آخر استطلاع.
      if (drift > 3) {
        watchCmd('seekTo', [serverPos, true]);
        if (!watch.playing) watchCmd('pauseVideo');
      }
      if (watch.serverPlaying !== null && watch.serverPlaying !== watch.playing) {
        watchCmd(watch.playing ? 'playVideo' : 'pauseVideo');
      }
    }
    watch.serverPlaying = watch.playing;
    updateBackgroundPlayback();
  } catch (err) { /* تحديث صامت */ }
}
function renderWatch(c) {
  const rid = roomIdOf(c);
  if (watch.commId !== rid) { watch.active = false; watch.videoId = null; watch.embedErrorFor = null; watch.title = ''; watch.channel = ''; watch.thumb = ''; watch.durationSec = 0; watch.paintedKey = ''; watch.serverPlaying = null; }
  watch.commId = rid;
  const seed = currentRoom ? null : c.watch;
  if (seed && seed.active && watch.videoId !== seed.videoId) {
    watch.active = true; watch.videoId = seed.videoId;
    watch.playing = Boolean(seed.playing);
    watch.basePos = Number(seed.position) || 0; watch.baseAt = Date.now();
    watch.canControl = Boolean(seed.canControl); watch.isHost = watch.canControl; watch.hostName = seed.hostName || '';
    watch.title = seed.title || ''; watch.channel = seed.channel || '';
    watch.thumb = seed.thumb || ''; watch.durationSec = Number(seed.durationSec) || 0;
    watch.viewers = seed.viewers || 0;
  }
  paintWatch(c);
  refreshWatch(c, true);
  clearInterval(watch.timer);
  watch.timer = setInterval(() => {
    if (view === 'comm' && commTab === 'room' && currentComm === c.id && watch.commId === roomIdOf(c)) refreshWatch(c);
    else clearInterval(watch.timer);
  }, 3000);
}

async function renderCommMembers(c) {
  const body = document.getElementById('commBody');
  body.innerHTML = '<p class="loading">جاري تحميل الأعضاء…</p>';
  try {
    const curGroup = groupById(c, currentRoom);
    const r = await api('/api/community/members?comm=' + encodeURIComponent(c.id) +
      (curGroup ? '&group=' + encodeURIComponent(curGroup.id) : ''));
    if (view !== 'comm' || currentComm !== c.id) return;
    const myScore = (c.myRank && c.myRank.score) || 0;
    const iAmLeaderTier = Boolean(data.me && (data.me.isOwner || c.isAnyLeader));
    const iAmCoordinator = Boolean(c.isCoordinator);
    const rankBtns = (m) => {
      if (!data.me) return '';
      // مالك المنصة نفسه: زر يأخذ المجتمع لحاله من قائده الحالي (كان مخفيًا فما لقاه)
      if (m.isOwner) {
        if (!data.me.isOwner) return '';
        return m.isLeaderOwner
          ? '<button class="btn gold small" disabled>👑 المجتمع لك أصلًا</button>'
          : '<button class="btn gold small" data-act="toggleMod" data-rank="owner" data-id="' + c.id +
            '" data-ref="" data-user="' + esc(data.me.username) +
            '" data-from="' + esc(c.owner) + '">👑 خذ المجتمع لنفسك</button>';
      }
      let out = '';
      // صاحب المجموعة يعيّن مضيف آخر بقروبه ويشيله، من الأعضاء وهو داخل المجموعة
      if (curGroup && curGroup.canAppointHost && !m.isGroupOwner && (!m.isGuest || m.isGroupHost)) {
        out += m.isGroupHost
          ? '<button class="btn ghost small" data-act="toggleGroupHost" data-id="' + curGroup.id +
            '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">إزالة مضيف</button>'
          : '<button class="btn small" data-act="toggleGroupHost" data-id="' + curGroup.id +
            '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">🎤 عيّنه مضيف</button>';
      }
      if (curGroup && curGroup.canTransfer && !m.isGroupOwner && !m.isGuest) {
        out += '<button class="btn gold small" data-act="transferGroup" data-id="' + curGroup.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) +
          '" data-from="' + esc(curGroup.owner) + '">🎤 خذ المجموعة وأعطه له</button>';
      }
      if (data.me.isOwner && (m.isLeaderOwner || m.isLeader)) {
        // عند القائد الحالي نفسه: خذ المجتمع منه لحالك، حتى الزر يظهر في مكان ما يبحث عليه
        out += '<button class="btn gold small" data-act="toggleMod" data-rank="owner" data-id="' + c.id +
          '" data-ref="" data-user="' + esc(data.me.username) +
          '" data-from="' + esc(c.owner) + '">👑 خذ المجتمع منه لنفسك</button>';
      } else if (data.me.isOwner) {
        // عند كل عضو آخر: خذ المجتمع من قائده الحالي وأعطه لهالعضو
        out += '<button class="btn gold small" data-act="toggleMod" data-rank="owner" data-id="' + c.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) +
          '" data-from="' + esc(c.owner) + '">👑 خذ المجتمع وأعطه له</button>';
      }
      if (data.me.isOwner && !m.isGuest) {
        out += m.isGlobalMod
          ? '<button class="btn ghost small" data-act="toggleGlobalMod" data-ref="' + esc(m.memberRef || '') +
            '" data-user="' + esc(m.username) + '">إزالة الإشراف العام</button>'
          : '<button class="btn small" data-act="toggleGlobalMod" data-ref="' + esc(m.memberRef || '') +
            '" data-user="' + esc(m.username) + '">🌐 عيّنه مشرف عام</button>';
      }
      if (m.isLeader && !(data.me.isOwner || data.me.isGlobalMod)) return out;
      const isSelf = Boolean(m.isMe);
      if (iAmLeaderTier && m.rankTier !== 'leader' && !m.isGuest) {
        out += '<button class="btn small" data-act="toggleMod" data-rank="leader" data-id="' + c.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">⭐ عيّنه قائد</button>';
      }
      if (iAmLeaderTier && m.rankTier === 'leader' && (myScore > m.rankScore || isSelf)) {
        out += '<button class="btn ghost small" data-act="toggleMod" data-rank="leader" data-id="' + c.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">إزالة قائد</button>';
      }
      if ((iAmLeaderTier || iAmCoordinator) && m.rankTier !== 'leader' && m.rankTier !== 'coordinator' && !m.isGuest) {
        out += '<button class="btn small" data-act="toggleMod" data-rank="coordinator" data-id="' + c.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">🛡️ عيّنه منسق</button>';
      }
      if ((iAmLeaderTier || iAmCoordinator) && m.rankTier === 'coordinator' &&
          (myScore > m.rankScore || isSelf)) {
        out += '<button class="btn ghost small" data-act="toggleMod" data-rank="coordinator" data-id="' + c.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">إزالة منسق</button>';
      }
      return out;
    };
    const memberRow = (m) =>
        '<div class="mrow"><button type="button" class="memberTap" data-act="profile" data-user="' + esc(m.username) + '" aria-label="ملف ' + esc(m.username) + '">' + avaHtml(m.avatar, m.rankTier === 'leaderOwner' || m.isOwner ? '👑' : m.rankTier === 'leader' ? '⭐' : m.rankTier === 'coordinator' ? '🛡️' : '👤', m.frame) + '</button>' +
        '<span class="grow">' + (m.online ? '<span class="onlineDot inlineDot" title="متصل الآن"></span> ' : '') +
        '<button type="button" class="profileName" data-act="profile" data-user="' + esc(m.username) + '"><b>' + esc(m.username) + (m.isMe ? ' (أنت)' : '') + '</b>' + handleHtml(m.handle) + '</button> ' +
        (m.online ? '<span class="badge lvl">🟢 متصل الآن</span> ' : '') +
        (m.isGuest ? '<span class="badge mod">حساب زائر قديم</span> ' : '') +
        (m.rankLabel ? '<span class="badge' + (m.rankTier === 'coordinator' ? ' mod' : '') + '">' + esc(m.rankLabel) + '</span> ' : '') +
        ((m.isGroupOwner || m.isGroupHost) && m.groupRankLabel && m.groupRankLabel !== m.rankLabel
          ? '<span class="badge">' + esc(m.groupRankLabel) + '</span> ' : '') +
        '<span class="badge lvl">⭐ مستوى ' + m.level + ' · ' + (m.points || 0) + ' نقطة</span></span>' +
        '<button class="btn small" data-act="profile" data-user="' + esc(m.username) + '">👤 ملفه</button>' +
        (data.me && !m.isMe
          ? (m.isFriend
            ? '<button class="btn green small" data-act="openDm" data-ref="' + esc(m.memberRef || '') +
              '" data-user="' + esc(m.username) + '">💬 راسله خاص</button>'
            : '<button class="btn ghost small" data-act="follow" data-ref="' + esc(m.memberRef || '') +
              '" data-user="' + esc(m.username) + '">' +
              (m.followsMe && !m.iFollow ? '✅ اقبل الصداقة' : m.iFollow ? '⏳ طلب صداقة مرسل' : '🤝 اطلب صداقة') + '</button>')
          : '') +
        rankBtns(m) +
        (((data.me && (data.me.isOwner || data.me.isGlobalMod)) || myScore >= 250) &&
          !m.isOwner && ((data.me && data.me.isOwner) || m.rankTier !== 'leaderOwner') &&
          ((data.me && data.me.isOwner) || myScore > m.rankScore) &&
          !(data.me && m.isMe)
          ? '<button class="btn red small" data-act="kickMember" data-id="' + c.id +
            '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">طرد</button>' +
            '<button class="btn red small" data-act="banMember" data-id="' + c.id +
            '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">حظر</button>'
          : '') +
        '</div>';
    const sectionOf = (m) => (m.isOwner && !m.isLeaderOwner && !m.isLeader) ? 'platform'
      : (m.isLeaderOwner || m.isLeader) ? 'leaderOwner'
      : (m.isSecondLeader || m.rankTier === 'leader') ? 'leaders'
      : (m.isCoordinatorRank || m.rankTier === 'coordinator') ? 'coords'
      : m.isGlobalMod ? 'global' : 'members';
    const sections = [
      ['platform', '👑 مالك المنصة', ''],
      ['leaderOwner', '👑 قائد المجتمع', 'لا يوجد قائد بعد مجتمع.'],
      ['global', '🌐 المشرفون العامون', ''],
      ['leaders', '⭐ القادة الثانين', 'لا يوجد قادة بعد آخرين. عيّن قائد من عند اسم العضو تحت بزر «⭐ عيّنه قائد».'],
      ['coords', '🛡️ المنسقين', 'لا يوجد منسقين بعد. عيّن منسق من عند اسم العضو تحت بزر «🛡️ عيّنه منسق».'],
      ['members', '👥 باقي الأعضاء', 'لا يوجد أعضاء آخرين ما يزال.'],
    ];
    body.innerHTML = '<h2 class="section">👥 أعضاء ' + esc(c.name) + '</h2>' +
      roomOnlineHtml(r.onlineInRoom) +
      '<input class="search" id="memberSearch" dir="ltr" autocomplete="off" placeholder="🔍 @ابحث عن عضو بالنك نيم">' +
      '<div id="memberSearchResults"></div>' +
      '<p class="voiceStatus">👑 صاحب المنصة فوق الكل · ليان تحته مباشرة · ' + esc(liyanStatusText()) + ' · 👑 قائد المجتمع بعدها · ⭐ القادة الثانين · 🛡️ المنسقين · 🌐 مشرف عام يعيّنه مالك المنصة وصلاحياته بكل المجتمعات والمجموعات · 🎤 مضيف المجموعة' +
      (data.me && data.me.isOwner
        ? ' — أنت مالك المنصة: بجانب اسمك زر «👑 خذ المجتمع لنفسك»، وعند القائد الحالي «' + esc(c.owner) + '» زر «👑 خذ المجتمع منه لنفسك»، وعند كل عضو آخر زر «👑 خذ المجتمع وأعطه له» حتى تعطي المجتمع لشخص آخر.'
        : '') +
      (curGroup ? ' — أنت في مجموعة «' + esc(curGroup.name) + '» وصاحبه «' + esc(curGroup.owner) + '»' +
        (curGroup.canAppointHost ? '، عيّن مضيف آخر من عند اسمه 🎤' : '') +
        (curGroup.canTransfer
          ? '، وعند كل عضو زر «🎤 خذ المجموعة وأعطه له» حتى تأخذ المجموعة من صاحبه وتعطيه لمن تريد.' : '') : '') + '</p>' +
      sections.map(([key, title, emptyText]) => {
        const list = r.members.filter((m) => sectionOf(m) === key);
        const layanHtml = key === 'platform'
          ? '<h3 class="memberSection layan">ليان <span class="memberCount">(1)</span></h3>' +
            '<div class="mrow"><span class="msgAva ava4">' + AI_ICON + '</span>' +
            '<span class="grow"><b>ليان</b> ' +
            '<span class="badge lvl">' + esc(liyanStatusText()) + '</span>' +
            '<br><span class="sub">تحت صاحب المنصة مباشرة وفوق قائد المجتمع · بتساعد وبتحل المشاكل وبتوصل الشكاوي</span></span>' +
            '<button class="btn small" data-act="openAi">🛟 غرفة المساعدة</button></div>'
          : '';
        if (!list.length && !emptyText) return layanHtml;
        return '<h3 class="memberSection ' + key + '">' + title +
          ' <span class="memberCount">(' + list.length + ')</span></h3>' +
          (list.length ? list.map(memberRow).join('')
            : '<p class="empty memberEmpty">' + emptyText + '</p>') + layanHtml;
      }).join('') +
      ((r.banned && r.banned.length)
        ? '<h3 class="memberSection">🚫 المحظورون <span class="memberCount">(' + r.banned.length + ')</span></h3>' +
          r.banned.map((b) => '<div class="mrow"><span class="grow"><b>' + esc(b.username) + '</b>' +
            handleHtml(b.handle) + ' <span class="badge mod">' +
            (b.scope === 'group' ? 'محظور من المجموعة' : 'محظور من المجتمع') + '</span></span>' +
            '<button class="btn green small" data-act="unbanMember" data-id="' + c.id +
            '" data-group="' + (b.scope === 'group' && curGroup ? curGroup.id : '') +
            '" data-user="' + esc(b.username) + '">🔓 فك الحظر</button></div>').join('')
        : '');
    const memberSearch = document.getElementById('memberSearch');
    if (memberSearch) {
      let memberTimer = null;
      memberSearch.addEventListener('input', () => {
        clearTimeout(memberTimer);
        memberTimer = setTimeout(async () => {
          const box = document.getElementById('memberSearchResults');
          if (!box) return;
          const q = memberSearch.value.trim().replace(/^@+/, '').toLowerCase();
          if (!q) { box.innerHTML = ''; return; }
          // أعضاء هذا المجتمع أولًا، وبعدهم أي شخص في البرنامج بنفس اسم المستخدم
          const local = r.members.filter((m) =>
            (m.handle || '').toLowerCase().includes(q) || m.username.toLowerCase().includes(q));
          let extra = [];
          try {
            const pr = await api('/api/community/people?q=' + encodeURIComponent(q));
            const seenNames = new Set(local.map((m) => m.username.toLowerCase()));
            extra = (pr.people || []).filter((pp) => !seenNames.has(pp.username.toLowerCase()));
          } catch (e) { extra = []; }
          const exactFirst = (a, b) =>
            ((b.handle || '').toLowerCase() === q ? 1 : 0) - ((a.handle || '').toLowerCase() === q ? 1 : 0);
          local.sort(exactFirst); extra.sort(exactFirst);
          box.innerHTML = (local.length || extra.length)
            ? '<h3 class="memberSection global">🔍 نتيجة البحث</h3>' +
              local.map(memberRow).join('') +
              extra.map((pp) =>
                '<div class="mrow">' + avaHtml(pp.avatar, pp.isOwner ? '👑' : '👤', pp.frame) +
                '<span class="grow"><button type="button" class="profileName" data-act="profile" data-user="' + esc(pp.username) + '"><b>' + esc(pp.username) + '</b>' + handleHtml(pp.handle) + '</button>' +
                '<span class="badge lvl">⭐ مستوى ' + pp.level + ' · ' + (pp.points || 0) + ' نقطة</span></span>' +
                '<button class="btn small" data-act="profile" data-user="' + esc(pp.username) + '">👤 ملفه</button></div>').join('')
            : '<p class="empty">ما وجدنا عضو بهالنك نيم. تأكد من الحروف بعد @.</p>';
        }, 300);
      });
    }
  } catch (err) { body.innerHTML = '<p class="empty">' + esc(err.message) + '</p>'; }
}
function pollHtml(p) {
  return '<div class="poll"><h3>📊 ' + esc(p.question) + '</h3>' +
    '<div class="who">' + (p.authorAvatar ? avatarImg(p.authorAvatar, 'avaImg inlineAva', p.authorFrame) : '👤 ') + esc(p.author) + ' · ' + timeAgo(p.at) + ' · ' + p.total + ' صوت</div>' +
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
    (polls.length ? polls.map(pollHtml).join('') : '<p class="empty">لا يوجد استطلاعات بعد بهالمجتمع.</p>');
  applyPollBars();
}
function renderCommWiki(c) {
  const body = document.getElementById('commBody');
  const canEdit = data.me && (data.me.isOwner || c.isAnyLeader || c.isCoordinator);
  body.innerHTML = '<h2 class="section">📚 ويكي ' + esc(c.name) + '</h2>' +
    '<div class="wiki">' + (c.wiki ? esc(c.wiki)
      : 'لا يوجد ويكي بعد. القادة والمنسقون يستطيعون يكتبون تعريف المجتمع وقوانينه هنا.') + '</div>' +
    (canEdit
      ? '<label>تعديل الويكي</label><textarea id="wikiText" placeholder="اكتب تعريف المجتمع وقوانينه">' +
        esc(c.wiki || '') + '</textarea>' +
        '<button class="btn marginBtn" data-act="saveWiki" data-id="' + c.id + '">حفظ الويكي</button>'
      : '');
}
function renderCommPosts(c) {
  pendingImage = '';
  const body = document.getElementById('commBody');
  body.innerHTML =
    (c.joined && data.me
      ? '<h2 class="section">➕ منشور جديد</h2>' +
        '<input id="postTitle" placeholder="عنوان المنشور">' +
        '<textarea id="postBody" placeholder="اكتب منشورك هنا"></textarea>' +
         '<label>📷 صورة (اختياري)</label><input type="file" id="postImage" accept="image/*">' +
      '<label class="btn green">🎬 من الاستوديو<input type="file" id="postVideo" accept="video/*" hidden></label>' +
     '<label class="btn">📹 تصوير الآن<input type="file" id="postVideoCam" accept="video/*" capture="environment" hidden></label>' +
        '<button class="btn marginBtn" data-act="publishHere" data-id="' + c.id + '">انشر</button>'
      : '<p class="empty">' + (data.me ? 'انضم للمجتمع حتى تنشر فيه.' : 'سجّل دخولك وانضم حتى تنشر.') + '</p>') +
    (data.posts.length ? data.posts.map(postHtml).join('')
      : '<p class="empty">لا يوجد منشورات بعد بهالمجتمع.</p>');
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
  img.onerror = () => { pendingImage = ''; toast('لم نستطع قراءة الصورة، حاول صورة أخرى.'); };
  img.src = URL.createObjectURL(file);
}
async function renderCommChat(c, prevChatText) {
  const body = document.getElementById('chatSlot') || document.getElementById('commBody');
  if (!body) return;
  body.innerHTML = '<div class="chatBox" id="chatBox"><p class="loading">جاري تحميل الدردشة…</p></div>';
  const cb = document.getElementById('chatBox');
  if (cb) cb.addEventListener('scroll', () => {
    if (cb.scrollTop < 80) loadOlderChat(roomIdOf(c));
  }, { passive: true });
  paintComposer(c, prevChatText || '');
  await refreshChat(roomIdOf(c));
  clearInterval(chatTimer);
  chatTimer = setInterval(() => {
    if (view === 'comm' && commTab === 'room' && currentComm === c.id) refreshChat(roomIdOf(c));
    else clearInterval(chatTimer);
  }, 4000);
}

function olderBtnHtml(hasMore, act, id) {
  if (!hasMore) return '<div class="olderWrap"><p class="empty olderEnd">— بداية المحادثة —</p></div>';
  return '<div class="olderWrap"><button type="button" class="btn ghost small olderBtn" data-act="' +
    act + '" data-id="' + esc(id || '') + '">⬆️ رسائل أقدم</button></div>';
}
function chatMsgHtml(m, id) {
        if (m.isLiyan) {
          const d0 = new Date(m.at);
          const hh0 = String(d0.getHours()).padStart(2, '0') + ':' + String(d0.getMinutes()).padStart(2, '0');
          return '<div class="msgRow"><div class="msgAva ava4">' + AI_ICON + '</div>' +
            '<div class="msgCol"><div class="msgName">ليان' +
            (m.authorOnline ? ' <span class="onlineDot inlineDot" title="متصل الآن"></span>' : '') + '</div>' +
             '<div class="bubble bub4">' + esc(m.text).replace(/\n/g, '<br>') + (m.audio ? '<br><audio controls src="' + esc(m.audio) + '"></audio>' : '') + '</div>' +
            '<div class="msgMeta"><span class="time">' + hh0 + ' · ' + timeAgo(m.at) + '</span></div></div></div>';
        }
        const ci = authorColor(m.author);
        const mine = data.me && m.author === data.me.username;
        const d = new Date(m.at);
        const hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        return '<div class="msgRow' + (mine ? ' mine' : '') + '">' +
          '<button type="button" class="msgAva ava' + ci + frameCls(m.authorFrame) + ' profileTap" data-act="profile" data-user="' + esc(m.author) + '" aria-label="ملف ' + esc(m.author) + '">' + (m.authorAvatar ? avatarImg(m.authorAvatar, 'msgAvaImg') : (m.author === data.owner ? '👑' : esc(String(m.author || '؟').trim().charAt(0) || '؟'))) + '</button>' +
          '<div class="msgCol"><div class="msgName">' +
          (m.authorOnline ? '<span class="onlineDot inlineDot" title="متصل الآن"></span> ' : '') +
          '<button type="button" class="profileName" data-act="profile" data-user="' + esc(m.author) + '">' + esc(m.author) + handleHtml(m.authorHandle) + '</button>' +
          (m.authorRankLabel ? ' <span class="badge mod">' + esc(m.authorRankLabel) + '</span>' : '') + '</div>' +
          (m.sticker ? stickerMsgHtml(m)
            : '<div class="bubble ' + (BUBBLE_IDS.includes(m.authorBubble) ? 'cbub-' + m.authorBubble : 'bub' + ci) + '">' + esc(m.text) + '</div>') +
          (msgTranslations[m.id] && !m.sticker
            ? '<div class="msgTranslation">🌍 ' + esc(msgTranslations[m.id]) + '</div>' : '') +
          '<div class="msgMeta"><span class="time">' + hh + ' · ' + timeAgo(m.at) + '</span>' +
          (m.sticker ? '' : ' <button class="reactBtn" data-act="translateMsg" data-msg="' + m.id +
          '" data-text="' + esc(m.text) + '">🌍 ' + (msgTranslations[m.id] ? 'إخفاء الترجمة' : 'ترجم') + '</button>') +
          (!mine && data.me
            ? ' <button class="reactBtn" data-act="profile" data-user="' + esc(m.author) + '">👤 ملفه</button>' : '') +
          (!mine && data.me && m.isFriend
            ? ' <button class="reactBtn" data-act="openDm" data-ref="' + esc(m.authorRef || '') +
              '" data-user="' + esc(m.author) + '">💬 خاص</button>' : '') +
          ' <button class="reactBtn" data-act="chatReact" data-id="' + id +
          '" data-msg="' + m.id + '">' + (m.likedByMe ? '❤️' : '🤍') +
          (m.likes ? ' ' + m.likes : '') + '</button></div></div></div>';
}
async function loadOlderChat(id) {
  const h = chatHistory;
  if (h.loading || !h.hasMore || h.roomId !== id || !h.oldestId) return;
  h.loading = true;
  const box0 = document.getElementById('chatBox');
  const btn0 = box0 ? box0.querySelector('.olderBtn') : null;
  if (btn0) { btn0.disabled = true; btn0.textContent = trText('⏳ نحمّل الأقدم…'); }
  try {
    const r = await api('/api/community/chat?comm=' + encodeURIComponent(id) +
      '&before=' + encodeURIComponent(h.oldestId) + '&limit=50');
    if (chatHistory.roomId !== id) return;
    const fresh = (r.messages || []).filter((mm) => !h.older.some((x) => x.id === mm.id));
    h.older = fresh.concat(h.older);
    h.hasMore = Boolean(r.hasMore);
    if (fresh.length) h.oldestId = fresh[0].id;
    const box = document.getElementById('chatBox');
    if (!box || view !== 'comm' || commTab !== 'room') return;
    const oldH = box.scrollHeight; const oldTop = box.scrollTop;
    const wrap = box.querySelector('.olderWrap');
    const html = fresh.map((mm) => chatMsgHtml(mm, id)).join('');
    if (wrap) {
      wrap.outerHTML = olderBtnHtml(h.hasMore, 'loadOlderChat', id);
      if (html) box.querySelector('.olderWrap').insertAdjacentHTML('afterend', html);
    } else if (html) box.insertAdjacentHTML('afterbegin', html);
    box.scrollTop = oldTop + (box.scrollHeight - oldH);
  } catch (err) { /* صامت، الزر يبقى للمحاولة */ }
  finally { h.loading = false; }
}
async function loadOlderDm() {
  const h = dmHistory;
  if (h.loading || !h.hasMore || !currentDm || h.thread !== currentDm || !h.oldestId) return;
  h.loading = true;
  const box0 = document.getElementById('dmBox');
  const btn0 = box0 ? box0.querySelector('.olderBtn') : null;
  if (btn0) { btn0.disabled = true; btn0.textContent = trText('⏳ نحمّل الأقدم…'); }
  try {
    const r = await api('/api/community/dm?thread=' + encodeURIComponent(currentDm) +
      '&before=' + encodeURIComponent(h.oldestId) + '&limit=50');
    if (dmHistory.thread !== currentDm || view !== 'dm') return;
    const fresh = (r.messages || []).filter((mm) => !h.older.some((x) => x.id === mm.id));
    h.older = fresh.concat(h.older);
    h.hasMore = Boolean(r.hasMore);
    if (fresh.length) h.oldestId = fresh[0].id;
    const box = document.getElementById('dmBox');
    if (!box) return;
    const oldH = box.scrollHeight; const oldTop = box.scrollTop;
    const wrap = box.querySelector('.olderWrap');
    const html = fresh.map(dmBubble).join('');
    if (wrap) {
      wrap.outerHTML = olderBtnHtml(h.hasMore, 'loadOlderDm', '');
      if (html) box.querySelector('.olderWrap').insertAdjacentHTML('afterend', html);
    } else if (html) box.insertAdjacentHTML('afterbegin', html);
    box.scrollTop = oldTop + (box.scrollHeight - oldH);
  } catch (err) { /* صامت */ }
  finally { h.loading = false; }
}
function roomOnlineHtml(list) {
  const members = Array.isArray(list) ? list : [];
  return '<div class="onlineStrip roomOnline"><div class="onlineHead">🟢 متصل الآن في المجموعة: ' +
    members.length + '</div><div class="onlineRow">' +
    (members.length ? members.map((m) => m.isLiyan
      ? '<span class="onlineChip liyanChip"><span class="onlineDot"></span>' + AI_ICON + '<b>ليان</b></span>'
      : '<button type="button" class="onlineChip" data-act="profile" data-user="' + esc(m.username) + '">' +
        '<span class="onlineDot"></span>' + avaHtml(m.avatar, m.isOwner ? '👑' : '👤', m.frame) +
        '<b>' + esc(m.username) + '</b>' + handleHtml(m.handle) + '</button>').join('')
      : '<span class="onlineEmpty">لا يوجد أحد متصل الآن الآن</span>') +
    '</div></div>';
}
async function refreshChat(id) {
  try {
    const r = await api('/api/community/chat?comm=' + encodeURIComponent(id) + '&limit=50');
    // حارس سباق: إذا غادر المستخدم الغرفة أثناء الطلب، لا ترسم فوق شاشته الجديدة
    const curComm = commById(currentComm);
    if (view !== 'comm' || commTab !== 'room' || !curComm || roomIdOf(curComm) !== id) return;
    const box = document.getElementById('chatBox');
    if (!box) return;
    const onlineSlot = document.getElementById('roomOnlineSlot');
    if (onlineSlot) onlineSlot.innerHTML = roomOnlineHtml(r.onlineInRoom);
    if (chatHistory.roomId !== id) {
      chatHistory = { roomId: id, older: [], hasMore: Boolean(r.hasMore),
        loading: false, oldestId: r.messages.length ? r.messages[0].id : '' };
    } else if (!chatHistory.older.length) {
      chatHistory.hasMore = Boolean(r.hasMore);
      chatHistory.oldestId = r.messages.length ? r.messages[0].id : '';
    }
    const savedTop = box.scrollTop;
    const nearBottom = !box.querySelector('.msgRow') ||
      box.scrollHeight - box.scrollTop - box.clientHeight < 160;
    const seenIds = new Set();
    const allMsgs = chatHistory.older.concat(r.messages).filter((mm) => {
      if (!mm.id || seenIds.has(mm.id)) return false;
      seenIds.add(mm.id); return true;
    });
    box.innerHTML = allMsgs.length
      ? olderBtnHtml(chatHistory.hasMore, 'loadOlderChat', id) +
        allMsgs.map((mm) => chatMsgHtml(mm, id)).join('')
      : '<p class="empty">لا يوجد رسائل، بعد ابدأ الدردشة 💬</p>';
    box.scrollTop = nearBottom ? box.scrollHeight : savedTop;
    for (const m of r.messages) {
      if (m.giftAnimated && m.id && !seenGiftFx.has(m.id)) {
        seenGiftFx.add(m.id);
        if (Date.now() - m.at < 20000) {
          playGiftAnimation({ id: m.giftId, name: m.giftName, icon: m.giftIcon, animated: m.giftAnimated }, m.author, m.giftTo);
        }
      }
    }
    const authors = [];
    for (let i = r.messages.length - 1; i >= 0; i--) {
      const a = r.messages[i].author;
      if (a && !authors.includes(a)) authors.push(a);
    }
    lastChatAuthors = authors;
    if (giftBoxOpen) {
      const sel = document.getElementById('giftTo');
      const known = sel ? [...sel.options].map((o) => o.value.toLowerCase()) : [];
      const missing = authors.some((a) => data.me &&
        a.toLowerCase() !== data.me.username.toLowerCase() && !known.includes(a.toLowerCase()));
      if (missing) refreshGiftRecipients(curComm);
    }
    markSeen(id);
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
  } catch (err) {
    const cur = document.getElementById('chatText');
    if (cur && !cur.value) cur.value = text;
    toast(err.message);
  }
}
function dmBubble(m) {
  if (m.isLiyan) {
    const d0 = new Date(m.at);
    const hh0 = String(d0.getHours()).padStart(2, '0') + ':' + String(d0.getMinutes()).padStart(2, '0');
    return '<div class="msgRow"><div class="msgAva ava4">' + AI_ICON + '</div>' +
      '<div class="msgCol"><div class="msgName">ليان</div>' +
       '<div class="bubble bub4">' + esc(m.text).replace(/\n/g, '<br>') + (m.audio ? '<br><audio controls src="' + esc(m.audio) + '"></audio>' : '') + '</div>' +
      '<div class="msgMeta"><span class="time">' + hh0 + ' · ' + timeAgo(m.at) + '</span></div></div></div>';
  }
  const ci = authorColor(m.author);
  const d = new Date(m.at);
  const hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  return '<div class="msgRow' + (m.mine ? ' mine' : '') + '">' +
    '<button type="button" class="msgAva ava' + ci + frameCls(m.authorFrame) + ' profileTap" data-act="profile" data-user="' + esc(m.author) + '" aria-label="ملف ' + esc(m.author) + '">' +
    (m.authorAvatar ? avatarImg(m.authorAvatar, 'msgAvaImg') : esc(String(m.author || '؟').trim().charAt(0) || '؟')) + '</button>' +
    '<div class="msgCol"><div class="msgName"><button type="button" class="profileName" data-act="profile" data-user="' + esc(m.author) + '">' + esc(m.author) + handleHtml(m.authorHandle) + '</button></div>' +
    (m.sticker ? stickerMsgHtml(m)
      : '<div class="bubble ' + (BUBBLE_IDS.includes(m.authorBubble) ? 'cbub-' + m.authorBubble : 'bub' + ci) + '">' + esc(m.text) + '</div>') +
    '<div class="msgMeta"><span class="time">' + hh + ' · ' + timeAgo(m.at) + '</span></div></div></div>';
}
async function refreshDm() {
  if (!currentDm) return;
  const thread = currentDm;
  try {
    const r = await api('/api/community/dm?thread=' + encodeURIComponent(thread) + '&limit=50');
    if (view !== 'dm' || currentDm !== thread) return;
    const box = document.getElementById('dmBox');
    if (!box) return;
    if (dmHistory.thread !== thread) {
      dmHistory = { thread, older: [], hasMore: Boolean(r.hasMore),
        loading: false, oldestId: r.messages.length ? r.messages[0].id : '' };
    } else if (!dmHistory.older.length) {
      dmHistory.hasMore = Boolean(r.hasMore);
      dmHistory.oldestId = r.messages.length ? r.messages[0].id : '';
    }
    const savedTop = box.scrollTop;
    const nearBottom = !box.querySelector('.msgRow') ||
      box.scrollHeight - box.scrollTop - box.clientHeight < 160;
    const seenDm = new Set();
    const allDm = dmHistory.older.concat(r.messages).filter((mm) => {
      if (!mm.id || seenDm.has(mm.id)) return false;
      seenDm.add(mm.id); return true;
    });
    box.innerHTML = allDm.length
      ? olderBtnHtml(dmHistory.hasMore, 'loadOlderDm', '') + allDm.map(dmBubble).join('')
      : '<p class="empty">' + (o.isLiyan ? 'مرحبًا، أنا ليان 🌟 حدّثني ما الذي في بالك' : 'ابدأ المراسلة الخاصة 💬') + '</p>';
    box.scrollTop = nearBottom ? box.scrollHeight : savedTop;
    data.dmUnread = r.dmUnread || 0; paintChatBadge();
  } catch (err) { /* تحديث صامت */ }
}
async function renderDm(ref, username, threadId, liyan) {
  if (!data.me) { requireLoginUi(); return; }
  view = 'dm'; currentComm = null; setNav();
  dmGiftBoxOpen = false; dmGiftTab = 'gifts';
  const dmSeq = ++dmRenderSeq;
  app.innerHTML = '<p class="loading">جاري فتح المراسلة الخاصة…</p>';
  try {
    const q = (liyan ? '?liyan=1'
      : threadId ? '?thread=' + encodeURIComponent(threadId)
      : '?ref=' + encodeURIComponent(ref || '') + '&u=' + encodeURIComponent(username || '')) + '&limit=50';
    const r = await api('/api/community/dm' + q);
    if (dmSeq !== dmRenderSeq || view !== 'dm') return;
    currentDm = r.thread.id;
    dmOtherIsLiyan = Boolean(r.thread.other && r.thread.other.isLiyan);
    data.dmUnread = r.dmUnread || 0; paintChatBadge();
    const o = r.thread.other;
    app.innerHTML =
      '<div class="mrow dmHead">' + avaHtml(o.avatar, o.isLiyan ? '✨' : o.isOwner ? '👑' : '👤', o.frame) +
      '<span class="grow">' + (o.isLiyan
        ? '<b>💬 ' + esc(o.username) + '</b>'
        : '<button type="button" class="profileName" data-act="profile" data-user="' + esc(o.username) + '"><b>💬 ' + esc(o.username) + '</b></button>') +
      '<div class="sub">' + (o.isLiyan
        ? esc(liyanStatusText()) + ' · خاص مفتوح دائمًا بلا صداقة · تحت صاحب المنصة مباشرة'
        : 'مراسلة خاصة بين الأصدقاء 🤝 · اكبس اسمه لملفه') + '</div></span>' +
      '<button type="button" class="iconBtn" data-act="dmCall" data-kind="voice" data-thread="' + r.thread.id + '" title="مكالمة صوتية">📞</button>' +
      '<button type="button" class="iconBtn" data-act="dmCall" data-kind="video" data-thread="' + r.thread.id + '" title="مكالمة فيديو">📹</button>' +
      '<button class="btn ghost small" data-act="backChats">رجوع</button>' +
      (o.isLiyan ? '' :
      '<button class="btn red small" data-act="dmBlock" data-thread="' + r.thread.id +
      '" data-blocked="' + (r.thread.blockedByMe ? '1' : '') + '">' +
      (r.thread.blockedByMe ? 'فك الحظر' : '🚫 حظر') + '</button>') + '</div>' +
      (o.isLiyan
        ? '<div class="aiQuick">' +
          '<button type="button" class="chipBtn" data-act="dmLiyanChip" data-q="🎁 اطلب هدية من ليان">🎁 اطلب هدية من ليان</button>' +
          '<button type="button" class="chipBtn" data-act="dmLiyanChip" data-q="📨 ارفع شكواي للمالك">📨 ارفع شكواي للمالك</button></div>'
        : '') +
      '<div class="chatBox dmBox" id="dmBox"></div>' +
      '<div id="dmGiftSlot"></div>' +
      '<div id="dmStickerSlot"></div>' +
      '<div class="row dmComposer">' +
      '<button type="button" class="iconBtn' + (dmGiftBoxOpen ? ' on' : '') +
      '" data-act="dmGiftBox" title="هدايا وملصقات متحركة" aria-label="هدايا وملصقات متحركة">🎁</button>' +
      '<button type="button" class="iconBtn" data-act="dmRecord" data-thread="' + r.thread.id + '" title="تسجيل صوت">🎙️</button>' +
      '<input id="dmText" class="growInput" placeholder="اكتب رسالتك الخاصة" maxlength="1000">' +
      '<button class="sendBtn" data-act="dmSend" data-thread="' + r.thread.id + '">إرسال</button></div>';
    paintDmGiftBox();
    dmHistory = { thread: r.thread.id, older: [], hasMore: Boolean(r.hasMore),
      loading: false, oldestId: r.messages.length ? r.messages[0].id : '' };
    const box = document.getElementById('dmBox');
    box.innerHTML = r.messages.length
      ? olderBtnHtml(dmHistory.hasMore, 'loadOlderDm', '') + r.messages.map(dmBubble).join('')
      : '<p class="empty">ابدأ المراسلة الخاصة 💬</p>';
    box.addEventListener('scroll', () => {
      if (box.scrollTop < 80) loadOlderDm();
    }, { passive: true });
    box.scrollTop = box.scrollHeight;
    clearInterval(dmTimer);
    dmTimer = setInterval(() => {
      if (view === 'dm' && currentDm === r.thread.id) refreshDm();
      else clearInterval(dmTimer);
    }, 4000);
  } catch (err) {
    if (dmSeq !== dmRenderSeq || view !== 'dm') return;
    toast(err.message);
    if (err.message && err.message.includes('الأصدقاء')) {
      await renderProfile(username || undefined);
    } else renderChats();
  }
}
function renderPublish() {
  pendingImage = '';
  view = 'publish'; currentComm = null; setNav();
  if (!data.me) {
    app.innerHTML = '<p class="empty">سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تنشر.</p>';
    return;
  }
  const mine = data.communities.filter((c) => c.joined);
  if (!mine.length) {
    app.innerHTML = '<p class="empty">انضم لمجتمع أولًا من الرئيسية، لاحقًا انشر فيه 🌟</p>';
    return;
  }
  app.innerHTML = '<h2 class="section">➕ منشور جديد</h2>' +
    '<label>المجتمع</label><select id="pubComm">' +
    mine.map((c) => '<option value="' + c.id + '">' + esc(c.icon) + ' ' + esc(c.name) + '</option>').join('') +
    '</select>' +
    '<label>العنوان</label><input id="postTitle" placeholder="عنوان المنشور">' +
    '<label>النص</label><textarea id="postBody" placeholder="اكتب منشورك هنا"></textarea>' +
     '<label>📷 صورة (اختياري)</label><input type="file" id="postImage" accept="image/*">' +
      '<label class="btn green">🎬 من الاستوديو<input type="file" id="postVideo" accept="video/*" hidden></label>' +
     '<label class="btn">📹 تصوير الآن<input type="file" id="postVideoCam" accept="video/*" capture="environment" hidden></label>' +
    '<button class="btn marginBtn" data-act="publishPick">انشر</button>';
  document.getElementById('postImage').addEventListener('change', (e) => compressImage(e.target.files[0]));
}

function moneyText(cents) { return (cents / 100).toFixed(2) + ' ' + (data.currency || 'EUR'); }
function orderStatusText(st) {
  return st === 'activated' ? '✅ مفعّل' : st === 'rejected' ? '❌ مرفوض' : '⏳ بانتظار دفعك وتفعيل المالك';
}
function coinsBoxHtml(p) {
  const mine = data.me && !data.me.isGuest &&
    data.me.username.toLowerCase() === p.username.toLowerCase();
  if (!mine && !(data.me && data.me.isOwner && p.isOwner)) return '';
  let html = '<div class="reports"><h3>🎁 عملات الهدايا</h3>' +
    '<p>رصيدك: <b>' + (data.balance || 0) + ' عملة</b> · كل شيء مجاني إلا الهدايا وإطارات البروفايل وفقاعات الدردشة والملصقات المتحركة.</p>';
  if (mine) {
    html += (data.coinPlans || []).map((pl) =>
      '<div class="row"><span class="growInput">' + esc(pl.label) + ' — ' + moneyText(pl.priceCents) + '</span>' +
      '<button class="btn small" data-act="buyCoins" data-plan="' + pl.id + '">اشترِ</button></div>').join('') +
      '<p class="sub">اختر باقة فينشأ طلب برقم، ثم كلّم ليان خاص وهي تعطيك حساب الدفع بينك وبينها فقط. ⚠️ الدفع فقط للحساب الذي تعطيه ليان داخل البرنامج، ولا أحد يطلب كلمة سرك أو أي كود.</p>' +
      '<div class="row"><button class="btn small" data-act="openLiyanDm">💬 كلم ليان للدفع</button></div>';
    if ((data.frames || []).length) {
      const owned = (data.me && data.me.myFrames) || p.ownedFrames || [];
      const wearing = (data.me && data.me.frame) || p.frame || 'none';
      html += '<h4>🖼️ إطارات البروفايل</h4>' +
        '<p class="sub">تُشترى بالعملات وتبقى لديك على طول، وتظهر حول صورتك في كل مكان.</p>' +
        data.frames.map((fr) => {
          const has = owned.includes(fr.id) || (data.me && data.me.isOwner);
          const on = wearing === fr.id;
          return '<div class="row"><span class="framePreview ava-frame frame-' + fr.id + '">' + fr.icon + '</span>' +
            '<span class="growInput">إطار ' + esc(fr.name) + (has ? ' · لديك ✅' : ' · ' + fr.cost + ' عملة') + '</span>' +
            '<button class="btn small" data-act="' + (has ? 'equipFrame' : 'buyFrame') + '" data-frame="' + fr.id + '">' +
            (on ? 'ترتديه ✅' : has ? 'ارتدِ' : 'اشترِ ' + fr.cost + ' 🪙') + '</button></div>';
        }).join('') +
        (wearing !== 'none'
          ? '<div class="row"><span class="growInput">بلا إطار</span>' +
            '<button class="btn ghost small" data-act="equipFrame" data-frame="none">أزل الإطار</button></div>' : '');
    }
    if ((data.bubbles || []).length) {
      const ownedB = (data.me && data.me.myBubbles) || p.ownedBubbles || [];
      const wearingB = (data.me && data.me.bubble) || p.bubble || 'none';
      html += '<h4>💬 فقاعات الدردشة</h4>' +
        '<p class="sub">تُشترى بالعملات وتبقى لديك على طول، وتظهر برسائلك في الدردشة.</p>' +
        data.bubbles.map((bb) => {
          const has = ownedB.includes(bb.id) || (data.me && data.me.isOwner);
          const on = wearingB === bb.id;
          return '<div class="row"><span class="bubble bubblePreview cbub-' + bb.id + '">' +
            bb.icon + ' هكذا تظهر رسائلك</span>' +
            '<span class="growInput">فقاعة ' + esc(bb.name) + (has ? ' · لديك ✅' : ' · ' + bb.cost + ' عملة') + '</span>' +
            '<button class="btn small" data-act="' + (has ? 'equipBubble' : 'buyBubble') + '" data-bubble="' + bb.id + '">' +
            (on ? 'ترتديها ✅' : has ? 'ارتدِ' : 'اشترِ ' + bb.cost + ' 🪙') + '</button></div>';
        }).join('') +
        (wearingB !== 'none'
          ? '<div class="row"><span class="growInput">بلا فقاعة</span>' +
            '<button class="btn ghost small" data-act="equipBubble" data-bubble="none">أزل الفقاعة</button></div>' : '');
    }
    if ((data.stickers || []).length) {
      const ownedS = (data.me && data.me.myStickers) || p.ownedStickers || [];
      const customS = (data.me && data.me.myCustomStickers) || [];
      const maker = Boolean(data.me && data.me.stickerMaker);
      const makerCost = data.stickerMakerCost || 300;
      const limit = data.customStickerLimit || 20;
      html += '<h4>🎨 ملصقات متحركة</h4>' +
        '<p class="sub">ملصقات جاهزة تُشترى بالعملات وتبقى لديك للأبد، وترسلها كبيرة ومتحركة في المحادثات من زر 🎁 بجانب خانة الكتابة، قسم الملصقات.</p>' +
        '<div class="giftGrid stickerStoreGrid">' +
        data.stickers.map((st) => {
          const has = ownedS.includes(st.id) || (data.me && data.me.isOwner);
          return '<div class="giftBtn stickerBtn">' + stickerVisual(st, 'stickerPanelIcon') +
            '<span class="giftName">' + esc(st.name) + '</span>' +
            (has ? '<span class="giftCost">لديك ✅</span>'
              : '<button class="btn small" data-act="buySticker" data-sticker="' + st.id +
                '">اشترِ ' + st.cost + ' 🪙</button>') + '</div>';
        }).join('') + '</div>' +
        '<h4>🎨 اصنع ملصقك الخاص</h4>' +
        (maker
          ? '<p class="sub">ميزة الصناعة لديك ✅ ارفع صورة أو GIF من تلفونك، سمِّ ملصقك، اختر حركته، وصنعه بلا دفع. لديك ' +
            customS.length + ' من ' + limit + ' ملصق خاص.</p>' +
            '<div class="row"><label class="btn ghost small avatarPick">📷 اختر صورة أو GIF' +
            '<input type="file" id="stickerFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden></label>' +
            '<span id="stickerFileState" class="sub">' +
            (pendingStickerImage ? '✅ الصورة جاهزة' : '') + '</span></div>' +
            (pendingStickerImage
              ? '<div class="stickerPreview">' + stickerVisual({ name: 'ملصقك', image: pendingStickerImage, anim: 'pulse' }, 'stickerBig') + '</div>' : '') +
            '<label>اسم الملصق</label><input id="stickerName" maxlength="30" placeholder="مثال: ضحكتي">' +
            '<label>الحركة</label><select id="stickerAnim">' +
            Object.keys(STICKER_ANIM_LABELS).map((a) =>
              '<option value="' + a + '">' + STICKER_ANIM_LABELS[a] + '</option>').join('') +
            '</select>' +
            '<button class="btn marginBtn" data-act="createSticker">🎨 اصنع ملصقي</button>' +
            (customS.length
              ? '<div class="giftGrid stickerStoreGrid">' + customS.map((st) =>
                  '<div class="giftBtn stickerBtn">' + stickerVisual(st, 'stickerPanelIcon') +
                  '<span class="giftName">' + esc(st.name) + '</span>' +
                  '<button class="btn red small" data-act="deleteSticker" data-sticker="' +
                  esc(st.id) + '">🗑️ احذف</button></div>').join('') + '</div>'
              : '<p class="sub">لم صنعت ملصقات خاصة.</p>')
          : '<p class="sub">اشترِ ميزة صناعة الملصقات مرة واحدة بـ' + makerCost +
            ' عملة، وبعدها تصنع ملصقاتك الخاصة من صورك بلا دفع كل مرة (لحد ' + limit + ' ملصق).</p>' +
            '<button class="btn marginBtn" data-act="buyStickerMaker">🎨 اشترِ ميزة الملصقات ' +
            makerCost + ' 🪙</button>');
    }
    if (data.myOrders && data.myOrders.length) {
      html += '<h4>طلباتي</h4>' + data.myOrders.map((o) =>
        '<p>' + esc(o.planSnapshot.label) + ' — ' + moneyText(o.amountCents) + ' — ' +
        orderStatusText(o.status) + '<br><span class="sub">رقم الطلب: ' + esc(o.id) + '</span></p>').join('');
    }
  }
  if (data.me && data.me.isOwner && p.isOwner && data.ownerOrders && data.ownerOrders.length) {
    html += '<h4>👑 طلبات الشراء</h4>' + data.ownerOrders.map((o) =>
      '<div class="row"><span class="growInput">' + esc(o.username) + ' — ' + esc(o.planSnapshot.label) +
      ' — ' + moneyText(o.amountCents) + ' — ' + orderStatusText(o.status) +
      '<br><span class="sub">رقم الطلب: ' + esc(o.id) + '</span></span>' +
      (o.status.startsWith('pending')
        ? '<button class="btn green small" data-act="orderApprove" data-id="' + o.id + '">✅ فعّل</button>' +
          '<button class="btn red small" data-act="orderReject" data-id="' + o.id + '">رفض</button>' : '') +
      '</div>').join('');
  }
  return html + '</div>';
}
async function renderProfile(username) {
  view = 'profile'; currentComm = null; setNav();
  currentProfileUser = username || (data.me ? data.me.username : null);
  const reqProfileUser = currentProfileUser;
  if (!username && !data.me) {
    app.innerHTML = '<p class="empty">سجّل دخولك فوق حتى ترى ملفك.</p>';
    return;
  }
  try {
    const r = await api('/api/community/profile' +
      (username ? '?u=' + encodeURIComponent(username) : ''));
    if (view !== 'profile' || currentProfileUser !== reqProfileUser) return;
    const p = r.profile;
    currentProfileUser = p.username;
    const joined = (p.joinedCommunities && p.joinedCommunities.length)
      ? p.joinedCommunities
      : data.communities.filter((c) => p.joined.includes(c.id));
    app.innerHTML =
      '<div class="profileCard"><div class="avatar">' +
      (p.avatar ? avatarImg(p.avatar, 'profileAvaImg', p.frame) : '<span class="framePreview' + frameCls(p.frame) + '">' + (p.isOwner ? '👑' : '👤') + '</span>') + '</div>' +
      (data.me && data.me.username.toLowerCase() === p.username.toLowerCase()
        ? '<div class="row avatarRow"><label class="btn small avatarPick">📷 ' +
          (p.avatar ? 'غيّر صورة البروفايل' : 'ضع صورة بروفايل') +
          '<input type="file" id="avatarFile" accept="image/*" hidden></label>' +
          (p.avatar ? '<button class="btn red small" data-act="avatarDelete">🗑️ احذف الصورة</button>' : '') +
          '</div>'
        : '') +
      '<h2>' + esc(p.username) + (p.isOwner ? ' 👑 مالك مجتمعي' : '') +
      (p.isGlobalMod ? ' <span class="badge mod">🌐 مشرف عام</span>' : '') +
      (p.isGuest ? ' <span class="badge mod">حساب زائر قديم</span>' : '') + '</h2>' +
      (p.handle ? '<p class="handleBig" dir="ltr">@' + esc(p.handle) + '</p>' : '') +
      (p.online ? '<p class="sub"><span class="onlineDot inlineDot"></span> متصل الآن</p>' : '') +
      (data.me && data.me.username.toLowerCase() === p.username.toLowerCase() && !p.isGuest
        ? (data.me.isOwner
          ? '<div class="reports"><h3>🏷️ اسم المستخدم الخاص بك</h3>' +
            '<p class="sub">اسم مستخدمك فريد مثل التيك توك، ما يتكرر عند أحد آخر. الأعضاء اسم مستخدمهم ثابت ما يتغير، وأنت المالك تستطيع تغيّر اسم مستخدمك.</p>' +
            '<div class="row"><input id="handleInput" class="growInput" dir="ltr" maxlength="24" value="' +
            esc(p.handle || '') + '" placeholder="gjkl509">' +
            '<button class="btn small" data-act="changeHandle">غيّر اسم المستخدم</button></div></div>'
          : '<div class="reports"><h3>🏷️ اسم المستخدم الخاص بك 🔒</h3>' +
            '<p class="sub">اسم مستخدمك <b dir="ltr">@' + esc(p.handle || '') + '</b> ثابت وما يتغير بعد الدخول، وما يتكرر عند أحد آخر. أي أحد يستطيع يجدك من خانة بحث الأعضاء فقط يكتب اسم مستخدمك.</p></div>')
        : '') +
      referralHtml(p) + badgesHtml(p) +
      (data.me && data.me.username.toLowerCase() === p.username.toLowerCase()
        ? '<div class="reports"><h3>⚙️ حسابي</h3><p class="sub">كل شي يتعلق بحسابك هون: رصيدك ' + (data.balance || 0) + ' عملة 🪙 · اسمك @' + esc(p.handle || '') + '</p>' +
          '<p class="sub">🙈 وضع المخفي: ' + (data.me.hideOnline ? 'مفعّل — لا يظهر للآخرين أنك متصل الآن ولا آخر ظهورك.' : 'غير مفعّل — يظهر للآخرين أنك متصل الآن.') + '</p>' +
          '<div class="row"><button class="btn small" data-act="toggleHideOnline">' + (data.me.hideOnline ? '🟢 إظهار حالة الاتصال' : '🙈 تفعيل وضع المخفي') + '</button>' +
          '<button class="btn red small" data-act="logout">تسجيل الخروج</button></div></div>' : '') +
      '<p>' + esc(p.bio || '') + '</p><p>⭐ المستوى ' + p.level +
      (p.xp ? ' · ' + p.xp.points + ' نقطة' + (p.xp.streak ? ' · 🔥 ' + p.xp.streak + ' يوم متتالي' : '') : '') + '</p>' +
      (data.me && !p.isGuest && data.me.username.toLowerCase() !== p.username.toLowerCase()
        ? '<div class="row profileActions">' +
          (p.isFriend
            ? '<button class="btn green" data-act="openDm" data-ref="' + esc(p.dmRef || '') +
              '" data-user="' + esc(p.username) + '">💬 راسله خاص</button>'
            : '') +
          '<button class="btn" data-act="follow" data-ref="' + esc(p.dmRef || '') +
          '" data-user="' + esc(p.username) + '">' +
          (p.isFriend ? '🤝 أصدقاء — إلغاء الصداقة'
            : p.followsMe && !p.iFollow ? '✅ اقبل الصداقة'
            : p.iFollow ? '⏳ طلب صداقة مرسل — إلغاء الطلب'
            : '🤝 اطلب صداقة / اربطه') + '</button></div>' +
          (p.isFriend ? '' : '<p class="sub">المراسلة الخاصة فقط بين الأصدقاء 🤝 اطلب صداقته أولًا، وعندما يقبل تستطيعان التراسل في الخاص.</p>')
        : '') +
      (data.me && !p.isGuest && !p.isOwner && data.me.username.toLowerCase() !== p.username.toLowerCase()
        ? '<div class="reports"><h3>🪙 إرسال عملات</h3>' +
          '<p class="sub">' + (data.me.isOwner
            ? 'أنت المالك 👑 تستطيع تعطي عملات لأي حدا، وبتتجمع برصيده ويشتري فيها هدايا وإطارات وفقاعات وملصقات.'
            : 'حوّل عملات من رصيدك (' + (data.balance || 0) + ' عملة) لهالعضو، وبتتجمع برصيده ويشتري فيها هدايا وغيرها.') + '</p>' +
          '<div class="row"><input id="profileCoinsAmount" class="growInput" type="number" min="1" max="' +
          (data.me.isOwner ? '100000' : '5000') + '" inputmode="numeric" placeholder="كم عملة؟ 🪙">' +
          '<button class="btn small green" data-act="sendCoins" data-source="profile" data-user="' +
          esc(p.username) + '">🪙 إرسال عملات</button></div></div>'
        : '') +
      (data.me && data.me.isOwner && !p.isOwner && !p.isGuest
        ? '<div class="row"><button class="btn' + (p.isGlobalMod ? ' ghost' : '') + '" data-act="toggleGlobalMod" data-ref="' +
          esc(p.dmRef || '') + '" data-user="' + esc(p.username) + '">' +
          (p.isGlobalMod ? 'إزالة الإشراف العام' : '🌐 عيّنه مشرف عام') + '</button></div>' +
          '<p class="sub">🌐 المشرف العام إشراف بكل المجتمعات والقروبات، ويستطيع يعطي هدايا بعملاته مثل أي عضو أو مشرف، فقط ما يستطيع يبيع ولا يفعّل طلبات شراء ولا يهدي مجانًا، وأنت تستطيع تزيله بأي وقت.</p>'
        : '') +
      (data.me && data.me.isOwner && p.isOwner
        ? '<div class="reports"><h3>🆕 أحدث الأعضاء (' + ((data.newestMembers || []).length) + ')</h3>' +
          '<p class="sub">أحدث الحسابات المسجلة، الأحدث أولًا. اضغط على أي عضو لفتح ملفه، وليان تخبرك في رسائلك الخاصة فور تسجيل حساب جديد.</p>' +
          ((data.newestMembers || []).length
            ? data.newestMembers.map((m) => '<div class="row">' +
              '<button type="button" class="memberTap" data-act="profile" data-user="' + esc(m.username) +
              '" aria-label="ملف ' + esc(m.username) + '">' + avaHtml(m.avatar, '👤', m.frame) + '</button>' +
              '<span class="growInput"><button type="button" class="profileName" data-act="profile" data-user="' +
              esc(m.username) + '"><b>' + esc(m.username) + '</b>' +
              (m.handle ? ' <span dir="ltr">@' + esc(m.handle) + '</span>' : '') + '</button>' +
              '<br><span class="sub">' + (m.registeredAt
                ? 'سجّل في ' + esc(new Date(m.registeredAt).toLocaleString('ar-EG-u-nu-latn', {
                    timeZone: 'Europe/Berlin', year: 'numeric', month: 'long', day: 'numeric',
                    hour: '2-digit', minute: '2-digit', hour12: false })) + ' بتوقيت برلين · ' + timeAgo(m.registeredAt)
                : 'تاريخ التسجيل غير محفوظ لهذا الحساب القديم') + '</span></span>' +
              '<button class="btn small" data-act="profile" data-user="' + esc(m.username) + '">👤 ملفه</button></div>').join('')
            : '<p class="sub">لا يوجد أعضاء مسجلون بعد 🆕</p>') + '</div>'
        : '') +
      (data.me && data.me.isOwner && p.isOwner
        ? (() => { const lp = data.liyanPerms || { enabled: true, gifts: data.liyanGiftsEnabled !== false, visits: true, replies: true };
            const permBtn = (key, label) => '<button class="btn small ' + (lp[key] ? 'red' : 'green') +
              '" data-act="liyanPerm" data-key="' + key + '">' + label + ': ' +
              (lp[key] ? 'تعمل ✅ وقّفها' : 'موقوفة ⏸️ أعدها') + '</button>';
            return '<div class="reports"><h3>✨ صلاحيات ليان</h3>' +
              '<p class="sub">' + (lp.enabled
                ? 'ليان تعمل · ' + esc(liyanStatusText())
                : '⏸️ ليان موقوفة منك الآن: ما تعطي هدايا ولا تذهب مجموعات ولا تحل شكاوي.') +
              ' ليان مساعدتك الشخصية في البرنامج وتحت صلاحياتك مباشرة: تعمل وحدها دائمًا، تراقب الشكاوى وطلبات الدفع والمجموعات، وترسل إليك تقارير من تلقاء نفسها في رسائلك الخاصة، وتنفّذ ما تقوله لها مثل: «أعطي فلانًا ٥٠٠ عملة» و«اطردي فلانًا من مجموعة كذا» و«أرسلي إعلانًا إلى مجتمع كذا: النص». والأوامر الخطيرة كالحظر والإغلاق ونقل الملكية تطلب تأكيدك بـ«نعم» قبل تنفيذها.</p>' +
              '<div class="row"><button class="btn green" data-act="openLiyanDm">💬 كلم ليان</button></div>' +
              '<div class="row"><button class="btn ' + (lp.enabled ? 'red' : 'green') +
              '" data-act="liyanPerm" data-key="enabled">' +
              (lp.enabled ? '⏸️ وقّف صلاحيات ليان' : '▶️ أعد صلاحيات ليان') + '</button></div>' +
              '<div class="row">' + permBtn('gifts', '🎁 الهدايا') + permBtn('visits', '🧭 الذهاب للقروبات') +
              permBtn('replies', '💬 الرد بالمساعدة/الخاص') + '</div></div>';
          })() +
        '<div class="reports"><h3>💳 حساب الدفع</h3>' +
        '<p class="sub">هالحساب ما بينعرض عامًا أبدًا، ليان تعطيه للعضو خاصًا بعد أن ينشأ طلبه. أنت تفعّل الطلب بعد أن ترى الأموال وصلت حسابك فعلًا.</p>' +
        '<div class="row"><input id="paypalEmailInput" class="growInput" dir="ltr" value="' +
        esc(data.paypalEmail || '') + '" placeholder="حساب الدفع">' +
        '<button class="btn small" data-act="savePaypalEmail">💾 احفظ</button></div></div>' +
        '<div class="reports"><h3>🛟 الشكاوي (' +
          ((data.complaints || []).filter((x) => x.status !== 'resolved').length) + ' مفتوحة)</h3>' +
          '<p class="sub">الشكاوي الذي وصلتها ليان لك · ' + esc(liyanStatusText()) + '.</p>' +
          ((data.complaints || []).length
            ? data.complaints.map((x) => '<div class="row"><span class="growInput"><b>' + esc(x.by) + '</b> — ' +
              esc(x.text) + '<br><span class="sub">' + timeAgo(x.at) + ' · ' +
              (x.status === 'resolved' ? '✅ انحلت' : '🛟 مفتوحة') + '</span></span>' +
              (x.status !== 'resolved'
                ? '<button class="btn green small" data-act="complaintResolve" data-id="' + x.id + '">✅ انحلت</button>'
                : '') + '</div>').join('')
            : '<p class="sub">لا يوجد شكاوي الآن 🛟</p>') + '</div>' +
        '<div class="reports"><h3>🧭 تحركات ليان (' + ((data.liyanVisits || []).length) + ')</h3>' +
        '<p class="sub">' + esc(liyanStatusText()) + ' · كل مرة ذهبت فيها لقروب أو مجتمع تحل مشكلة ثم عادت.</p>' +
        ((data.liyanVisits || []).length
          ? data.liyanVisits.map((x) => '<div class="row"><span class="growInput">' +
            '<b>' + esc(x.roomName) + '</b> · طلبها ' + esc(x.by) +
            '<br><span class="sub">' + timeAgo(x.startedAt || x.returnedAt) + ' · ' +
            (x.status === 'visiting' ? 'ذهبت ترى المشكلة الآن'
              : x.status === 'queued' ? 'تنتظر ترجع من مهمتها وبتروح'
              : x.status === 'escalated' ? 'عادت ورفعتها شكوى للمالك'
              : x.status === 'failed' ? 'عادت وما لقت الغرفة'
              : 'عادت وكتبت الحل في الغرفة') +
            (x.outcome ? ' · ' + esc(x.outcome) : '') + '</span>' +
            '<br><span class="sub">' + esc(x.problem) + '</span></span></div>').join('')
          : '<p class="sub">لم ذهبت على أي مجموعة 🧭</p>') + '</div>' +
        '<div class="reports"><h3>🎁 هدايا ليان (' + ((data.liyanGifts || []).length) + ')</h3>' +
        '<p class="sub">ليان تعطي هدية شكر فقط بإثبات شراء مفعّل، مرة واحدة لكل طلب. ' +
        (data.liyanGiftsEnabled === false ? 'الصلاحية موقوفة الآن ⛔' : 'الصلاحية تعمل ✅') + '</p>' +
        '<div class="row"><button class="btn ' + (data.liyanGiftsEnabled === false ? 'green' : 'red') +
        ' small" data-act="liyanGiftsToggle">' +
        (data.liyanGiftsEnabled === false ? '🎁 شغّل هدايا ليان' : '⛔ أوقف هدايا ليان') + '</button></div>' +
        ((data.liyanGifts || []).length
          ? data.liyanGifts.map((x) => '<div class="row"><span class="growInput">' +
            esc(x.giftIcon) + ' ' + esc(x.giftName) + ' ← <b>' + esc(x.to) + '</b>' +
            '<br><span class="sub">' + timeAgo(x.at) + ' · عن طلب شراء مفعّل</span></span></div>').join('')
          : '<p class="sub">لم أعطت هدايا 🎁</p>') + '</div>'
        : '') +
      (data.me && (data.myLiyanGifts || []).length &&
        data.me.username.toLowerCase() === p.username.toLowerCase()
        ? '<div class="reports"><h3>🎁 هدايا ليان إليك</h3>' +
          data.myLiyanGifts.map((x) => '<div class="row"><span class="growInput">' +
            esc(x.giftIcon) + ' ' + esc(x.giftName) + ' من ليان' +
            '<br><span class="sub">' + timeAgo(x.at) + ' · شكرًا لشرائك 🌟</span></span></div>').join('') + '</div>'
        : '') +
      (data.me && data.me.isOwner && p.isOwner
        ? '<div class="reports"><h3>🌐 المشرفون العامون (' + ((data.globalMods || []).length) + ')</h3>' +
          ((data.globalMods || []).length
            ? data.globalMods.map((g) => '<div class="row"><span class="growInput">🌐 ' + esc(g.username) + '</span>' +
              '<button class="btn ghost small" data-act="toggleGlobalMod" data-user="' + esc(g.username) + '">إزالة الإشراف العام</button></div>').join('')
            : '<p class="sub">لم عيّنت مشرف عام. افتح ملف أي شخص أو أعضاء أي مجتمع واضغط «🌐 عيّنه مشرف عام».</p>') + '</div>'
        : '') +
      (data.me && data.me.isOwner && p.isOwner
        ? '<div class="reports"><h3>🔒 المغلقات (' + ((data.closedItems || []).length) + ')</h3>' +
          '<p class="sub">المجموعات والمجتمعات المسكّرة تنحفظ هنا كاملة، وأنت فقط تستطيع ترجّعها أو تحذفها نهائيًا.</p>' +
          ((data.closedItems || []).length
            ? data.closedItems.map((x) => '<div class="row"><span class="growInput">' +
              esc(x.icon) + ' ' + esc(x.name) +
              ' <span class="sub">' + (x.kind === 'community'
                ? 'مجتمع · ' + x.members + ' عضو' + (x.groups ? ' · ' + x.groups + ' مجموعة' : '')
                : 'مجموعة داخل ' + esc(x.commName || '')) +
              (x.closedBy ? ' · سكّره ' + esc(x.closedBy) : '') +
              (x.closedAt ? ' · ' + timeAgo(x.closedAt) : '') + '</span></span>' +
              '<button class="btn green small" data-act="restoreClosed" data-kind="' + x.kind +
              '" data-id="' + x.id + '" data-name="' + esc(x.name) + '">🔓 أعده</button>' +
              '<button class="btn red small" data-act="deleteClosed" data-kind="' + x.kind +
              '" data-id="' + x.id + '" data-name="' + esc(x.name) + '">🗑️ احذفه نهائيًا</button></div>').join('')
            : '<p class="sub">ما يوجد شيء مغلق الآن. فقط تغلق مجموعة أو مجتمع يظهر هنا حتى تعيده متى ما تريد.</p>') + '</div>'
        : '') +
      (data.me && data.me.isOwner && !p.isOwner && !p.isGuest && (data.frames || []).length
        ? '<div class="reports"><h3>🖼️ أعطه إطار مجانًا 👑</h3>' +
          '<p class="sub">أنت المالك، تستطيع تعطي ' + esc(p.username) + ' أي إطار مجانًا ويلبسه فورًا.</p>' +
          data.frames.map((fr) => {
            const has = (p.ownedFrames || []).includes(fr.id);
            const on = p.frame === fr.id;
            return '<div class="row"><span class="framePreview ava-frame frame-' + fr.id + '">' + fr.icon + '</span>' +
              '<span class="growInput">إطار ' + esc(fr.name) + (on ? ' · ترتديه ✅' : has ? ' · لديه ✅' : '') + '</span>' +
              '<button class="btn small" data-act="giveFrame" data-frame="' + fr.id +
              '" data-user="' + esc(p.username) + '">' + (on ? 'ترتديه ✅' : 'أعطه 🖼️') + '</button></div>';
          }).join('') + '</div>'
        : '') +
      (data.me && data.me.isOwner && !p.isOwner && !p.isGuest && (data.bubbles || []).length
        ? '<div class="reports"><h3>💬 أعطه فقاعة محادثة مجانًا 👑</h3>' +
          '<p class="sub">أنت المالك، تستطيع تعطي ' + esc(p.username) + ' أي فقاعة محادثة مجانًا ويلبسها فورًا برسائله.</p>' +
          data.bubbles.map((bb) => {
            const has = (p.ownedBubbles || []).includes(bb.id);
            const on = p.bubble === bb.id;
            return '<div class="row"><span class="bubble bubblePreview cbub-' + bb.id + '">' +
              bb.icon + ' هكذا تظهر رسائله</span>' +
              '<span class="growInput">فقاعة ' + esc(bb.name) + (on ? ' · ترتديها ✅' : has ? ' · لديه ✅' : '') + '</span>' +
              '<button class="btn small" data-act="giveBubble" data-bubble="' + bb.id +
              '" data-user="' + esc(p.username) + '">' + (on ? 'ترتديها ✅' : 'أعطه 💬') + '</button></div>';
          }).join('') + '</div>'
        : '') +
      (data.me && data.me.isOwner && !p.isOwner && !p.isGuest && (data.stickers || []).length
        ? '<div class="reports"><h3>🎨 أعطه ملصقًا أو ميزة الصناعة مجانًا 👑</h3>' +
          '<p class="sub">أنت المالك، تستطيع تعطي ' + esc(p.username) + ' أي ملصق جاهز مجانًا، أو ميزة صناعة الملصقات حتى يصنع ملصقاته الخاصة.</p>' +
          (p.stickerMaker
            ? '<p class="sub">ميزة الصناعة لديه ✅</p>'
            : '<div class="row"><span class="growInput">🎨 ميزة صناعة الملصقات</span>' +
              '<button class="btn small" data-act="giveStickerMaker" data-user="' + esc(p.username) +
              '">أعطه الميزة 🎨</button></div>') +
          data.stickers.map((st) => {
            const has = (p.ownedStickers || []).includes(st.id);
            return '<div class="row">' + stickerVisual(st, 'stickerGiveIcon') +
              '<span class="growInput">ملصق ' + esc(st.name) + (has ? ' · لديه ✅' : '') + '</span>' +
              '<button class="btn small" data-act="giveSticker" data-sticker="' + st.id +
              '" data-user="' + esc(p.username) + '">' + (has ? 'لديه ✅' : 'أعطه 🎨') + '</button></div>';
          }).join('') + '</div>'
        : '') +
      (data.me && (data.me.isOwner || data.me.isGlobalMod) && !p.isOwner && !p.isGuest && joined.length
        ? '<div class="reports"><h3>🚫 طرد / حظر من مجتمعاته</h3>' +
          joined.map((c) => '<div class="row"><span class="growInput">' + esc(c.icon) + ' ' + esc(c.name) + '</span>' +
            '<button class="btn red small" data-act="kickMember" data-id="' + c.id +
            '" data-user="' + esc(p.username) + '" data-profile="1">👢 طرد</button>' +
            '<button class="btn red small" data-act="banMember" data-id="' + c.id +
            '" data-user="' + esc(p.username) + '" data-profile="1">🚫 احظره</button></div>').join('') + '</div>'
        : '') +
      coinsBoxHtml(p) +
      ((p.isOwner || (data.me && data.me.isGlobalMod &&
        data.me.username.toLowerCase() === p.username.toLowerCase())) && data.reports && data.reports.length
        ? '<div class="reports"><h3>🚩 بلاغات (' + data.reports.length + ')</h3>' +
          data.reports.slice(0, 10).map((r) => '<p>من ' + esc(r.by) + ' · ' +
            esc(r.commName || '') + ' · ' + esc(r.text || r.kind) + ' · ' + timeAgo(r.at) + '</p>').join('') + '</div>'
        : '') +
      '<div class="stats"><div><b>' + p.posts.length + '</b>منشور</div>' +
      '<div><b>' + p.followers + '</b>متابِع</div>' +
      '<div><b>' + p.following + '</b>يتابع</div>' +
      '<div><b>' + joined.length + '</b>مجتمع</div></div>' +
      '</div>' +
      (joined.length ? '<h2 class="section">مجتمعاته</h2><div class="strip">' +
        joined.map((c) => '<button type="button" class="chip ' + colorClass(c) + '" data-act="openComm" data-id="' + c.id +
          '">' + esc(c.icon) + ' ' + esc(c.name) + '</button>').join('') +
        '</div>' : '') +
      '<h2 class="section">منشوراته</h2>' +
      (p.posts.length ? p.posts.map(postHtml).join('') : '<p class="empty">لم نشر شيء.</p>');
    const stickerFile = document.getElementById('stickerFile');
    if (stickerFile) stickerFile.addEventListener('change', async () => {
      const file = stickerFile.files && stickerFile.files[0];
      if (!file) return;
      try {
        pendingStickerImage = await compressCover(file);
        const st = document.getElementById('stickerFileState');
        if (st) st.textContent = '✅ الصورة جاهزة';
        toast('🎨 الصورة جاهزة، سمِّ ملصقك واختر حركته واضغط «اصنع ملصقي»');
        await renderProfile();
      } catch (err) { toast(err.message); }
    });
    const avatarFile = document.getElementById('avatarFile');
    if (avatarFile) avatarFile.addEventListener('change', async () => {
      const file = avatarFile.files && avatarFile.files[0];
      if (!file) return;
      try {
        const avatar = await compressAvatar(file);
        await api('/api/avatar', { avatar });
        toast('📷 انحطت صورة بروفايلك');
        await load();
        renderProfile();
      } catch (err) { toast(err.message); }
    });
  } catch (err) {
    if (view === 'profile' && currentProfileUser === reqProfileUser)
      app.innerHTML = '<p class="empty">' + esc(err.message) + '</p>';
  }
}
async function refreshAndRender() {
  if (view === 'comm' && currentComm && data.me) return renderComm(currentComm);
  await load();
  if (!data.me) { renderLoginGate(); return; }
  if (view === 'discover') renderDiscover();
  else if (view === 'mine') renderMine();
  else if (view === 'chats') renderChats();
  else if (view === 'publish') renderPublish();
  else if (view === 'profile') renderProfile(currentProfileUser || undefined);
  else renderDiscover();
}
async function publishPost(commId) {
  const title = document.getElementById('postTitle').value.trim();
  const body = document.getElementById('postBody').value.trim();
  if (!title && !body && !window.__pendingVideo) { toast('اكتب عنوان أو اختر فيديو.'); return; }
  await api('/api/community/post', { commId, title, body, image: pendingImage, video: window.__pendingVideo || '' }); window.__pendingVideo = '';
  pendingImage = '';
  toast('✅ اننشر منشورك');
  commTab = 'posts';
  await renderComm(commId);
}


/* -------- 🔊 الخلفية وشاشة القفل (ميكروفون + يوتيوب) --------
 * حدود صريحة: صفحة ويب ما لديها صلاحية تطبيق أصلي. آيفون/Safari يستطيع يعلّق
 * الميكروفون أو فيديو يوتيوب المضمّن عند قفل الشاشة رغم كل هالطرق، ويوتيوب نفسه
 * يتحكم بمشغّله. الذي نقدر نسويه: جلسة صوت صحيحة، مشغّل شاشة قفل بعنوان وصورة
 * وأزرار، إبقاء الشاشة صاحية وهي مفتوحة (Wake Lock)، عنصر <audio> حي حتى ما
 * تنام الصفحة بسرعة، واستئناف/رجوع تلقائي للمايك والمشاهدة عند فتح الهاتف. */
function bgVoiceOn() {
  return typeof voice !== 'undefined' && Boolean(voice.ws && voice.commId);
}
function bgWatchOn() { return Boolean(watch.active && watch.videoId); }
function bgAnyOn() { return bgVoiceOn() || bgWatchOn(); }
function bgRoomNames() {
  const rid = bgVoiceOn() ? voice.commId : watch.commId;
  const c = rid ? parentCommOf(rid) : null;
  if (!c) return { comm: 'مجتمعي', room: '' };
  const g = (c.groups || []).find((x) => x.id === rid);
  return { comm: c.name || 'مجتمعي', room: g ? (g.name || '') : '' };
}
function bgKeepAliveSrc() {
  if (bgPlayback.keepAliveSrc) return bgPlayback.keepAliveSrc;
  // WAV قصير جدًا بتردد منخفض وسعة صغيرة: عنصر صوت حقيقي يبقى «يعمل» بلا ما
  // يزعج السامع، حتى المتصفح يعامل الصفحة كمشغّل صوت ليس صفحة نايمة.
  const rate = 8000, seconds = 2, n = rate * seconds;
  const bytes = new Uint8Array(44 + n * 2);
  const view = new DataView(bytes.buffer);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) bytes[off + i] = s.charCodeAt(i); };
  writeStr(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); writeStr(8, 'WAVE');
  writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); writeStr(36, 'data'); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const sample = Math.round(Math.sin(2 * Math.PI * 30 * i / rate) * 500);
    view.setInt16(44 + i * 2, sample, true);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  }
  bgPlayback.keepAliveSrc = 'data:audio/wav;base64,' + btoa(bin);
  return bgPlayback.keepAliveSrc;
}
function bgKeepAliveEl() {
  if (bgPlayback.keepAlive) return bgPlayback.keepAlive;
  const au = document.createElement('audio');
  au.id = 'bgKeepAlive';
  au.loop = true;
  au.preload = 'auto';
  au.playsInline = true;
  au.volume = 0.08;
  au.src = bgKeepAliveSrc();
  au.setAttribute('aria-hidden', 'true');
  au.style.display = 'none';
  au.addEventListener('play', () => updateBackgroundPlayback(false));
  au.addEventListener('pause', () => {
    // إذا النظام وقّفه عند القفل وما كان إيقاف من المستخدم، نحاول مرة واحدة
    // بعد لحظة؛ وإذا رفض المتصفح ما نضل نطارده بحلقة.
    if (bgAnyOn() && !bgPlayback.userPaused && document.hidden) {
      setTimeout(() => {
        if (bgAnyOn() && !bgPlayback.userPaused) bgStartKeepAlive();
      }, 350);
    }
  });
  document.body.appendChild(au);
  bgPlayback.keepAlive = au;
  return au;
}
function bgStartKeepAlive() {
  if (!bgAnyOn() || bgPlayback.userPaused) return Promise.resolve(false);
  try {
    const au = bgKeepAliveEl();
    if (!au.paused) return Promise.resolve(true);
    const p = au.play();
    return p && p.then ? p.then(() => true).catch(() => false) : Promise.resolve(true);
  } catch (e) { return Promise.resolve(false); }
}
function bgStopKeepAlive() {
  const au = bgPlayback.keepAlive;
  if (au && !au.paused) { try { au.pause(); } catch (e) {} }
}
function bgSetAudioSession() {
  try {
    if (!navigator.audioSession) return;
    navigator.audioSession.type = bgVoiceOn() ? 'play-and-record'
      : bgWatchOn() ? 'playback' : 'auto';
  } catch (e) { /* متصفح ما يدعمها */ }
}
async function bgRequestWakeLock() {
  if (!bgAnyOn() || bgPlayback.userPaused || document.hidden ||
      bgPlayback.wakeLock || bgPlayback.wakeLockBusy ||
      !navigator.wakeLock || !navigator.wakeLock.request) return;
  bgPlayback.wakeLockBusy = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!bgAnyOn() || bgPlayback.userPaused || document.hidden) {
      try { await lock.release(); } catch (e) {}
      return;
    }
    bgPlayback.wakeLock = lock;
    lock.addEventListener('release', () => {
      if (bgPlayback.wakeLock === lock) bgPlayback.wakeLock = null;
    });
  } catch (e) { /* Wake Lock اختياري، وينرفض إذا الصفحة مخفية/البطارية ضعيفة */ }
  finally { bgPlayback.wakeLockBusy = false; }
}
function bgReleaseWakeLock() {
  const lock = bgPlayback.wakeLock;
  bgPlayback.wakeLock = null;
  if (lock) { try { lock.release(); } catch (e) {} }
}
function bgArtwork() {
  const art = [];
  if (bgWatchOn()) {
    const thumb = watch.thumb ||
      ('https://i.ytimg.com/vi/' + encodeURIComponent(watch.videoId) + '/hqdefault.jpg');
    art.push({ src: thumb, sizes: '480x360', type: 'image/jpeg' });
  }
  art.push({ src: location.origin + '/mujtamaai-icon-512.png?v=41', sizes: '512x512', type: 'image/png' });
  art.push({ src: location.origin + '/mujtamaai-icon-192.png?v=41', sizes: '192x192', type: 'image/png' });
  return art;
}
function bgMetadata() {
  const names = bgRoomNames();
  const where = names.room ? names.room + ' · ' + names.comm : names.comm;
  if (bgWatchOn()) {
    return {
      title: watch.title || 'مشاهدة يوتيوب معًا 🎬',
      artist: (watch.channel ? watch.channel + ' · ' : '') + where,
      album: 'مجتمعي 🌟',
    };
  }
  const peers = (voice.peers || []).filter((p) => p.id !== voice.selfId)
    .map((p) => p.username).filter(Boolean).slice(0, 4).join('، ');
  const mic = voice.canMic && !voice.muted ? 'الميكروفون مفتوح 🎙️' : 'الميكروفون مكتوم 🔇';
  return {
    title: 'محادثة صوتية 🎙️ ' + where,
    artist: (peers ? peers + ' · ' : '') + mic,
    album: 'مجتمعي 🌟',
  };
}
function bgSetPositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  try {
    if (bgWatchOn() && watch.durationSec > 0) {
      navigator.mediaSession.setPositionState({
        duration: watch.durationSec,
        playbackRate: 1,
        position: Math.min(watch.durationSec, Math.max(0, watchLocalPos())),
      });
    } else {
      navigator.mediaSession.setPositionState();
    }
  } catch (e) { /* بعض المتصفحات ترفض مدة/موضع غير معروف */ }
}
async function bgWatchControl(action, extra) {
  if (!bgWatchOn()) return;
  const rid = watch.commId;
  const control = watch.canControl || (() => {
    const c = parentCommOf(rid);
    return Boolean(c && canWatchControl(c));
  })();
  if (action === 'play') {
    if (control && !watch.playing) {
      await api('/api/community/watch/control', { commId: rid, action: 'play' });
      watch.playing = true; watch.basePos = watchLocalPos(); watch.baseAt = Date.now();
    }
    watchCmd('seekTo', [watchLocalPos(), true]);
    watchCmd('playVideo');
  } else if (action === 'pause') {
    if (control && watch.playing) {
      const pos = watchLocalPos();
      await api('/api/community/watch/control', { commId: rid, action: 'pause' });
      watch.playing = false; watch.basePos = pos; watch.baseAt = Date.now();
    }
    watchCmd('pauseVideo');
  } else if (action === 'seek') {
    const target = Math.max(0, Number(extra && extra.position) || 0);
    if (control) {
      await api('/api/community/watch/control',
        { commId: rid, action: 'seek', position: target });
      watch.basePos = target; watch.baseAt = Date.now();
    }
    watchCmd('seekTo', [target, true]);
    if (!watch.playing || bgPlayback.userPaused) watchCmd('pauseVideo');
  }
  const c = parentCommOf(rid);
  if (c && view === 'comm' && commTab === 'room') {
    paintWatch(c);
    refreshWatch(c).catch(() => {});
  }
}
async function bgPlayFromLockScreen() {
  bgPlayback.userPaused = false;
  bgSetAudioSession();
  await bgStartKeepAlive();
  if (bgVoiceOn()) {
    for (const au of Object.values(voice.audios || {})) {
      const peer = (voice.peers || []).find((p) => voice.audios[p.id] === au);
      au.muted = !(peer && peer.canMic);
      const p = au.play(); if (p && p.catch) p.catch(() => {});
    }
    // زر التشغيل يرجّع السمع، ويرجّع الميكروفون فقط إذا كان مفتوح قبل إيقاف شاشة القفل
    if (bgPlayback.micWasOpen && voice.canMic && voice.muted && !voice.modMuted) {
      toggleVoiceMute();
    }
    bgPlayback.micWasOpen = false;
  }
  if (bgWatchOn()) {
    try { await bgWatchControl('play'); } catch (e) { watchCmd('playVideo'); }
  }
  updateBackgroundPlayback();
}
async function bgPauseFromLockScreen() {
  bgPlayback.userPaused = true;
  if (bgVoiceOn()) {
    bgPlayback.micWasOpen = Boolean(voice.canMic && !voice.muted);
    if (bgPlayback.micWasOpen) toggleVoiceMute();
    for (const au of Object.values(voice.audios || {})) {
      try { au.pause(); } catch (e) {}
    }
  }
  if (bgWatchOn()) {
    try { await bgWatchControl('pause'); } catch (e) { watchCmd('pauseVideo'); }
  }
  bgStopKeepAlive();
  bgReleaseWakeLock();
  updateBackgroundPlayback(false);
}
function bgSetupMediaSessionHandlers() {
  if (bgPlayback.handlersReady || !('mediaSession' in navigator)) return;
  bgPlayback.handlersReady = true;
  const set = (action, handler) => {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch (e) {}
  };
  set('play', () => { bgPlayFromLockScreen(); });
  set('pause', () => { bgPauseFromLockScreen(); });
  set('stop', async () => {
    if (bgWatchOn() && watch.canControl) {
      try {
        await api('/api/community/watch/stop', { commId: watch.commId });
        watch.active = false; watch.videoId = null; watch.paintedKey = '';
      } catch (e) {}
    }
    if (bgVoiceOn()) leaveVoice();
    bgPlayback.userPaused = false;
    updateBackgroundPlayback();
  });
  set('seekbackward', (details) => {
    const by = Number(details && details.seekOffset) || 10;
    bgWatchControl('seek', { position: watchLocalPos() - by }).catch(() => {});
  });
  set('seekforward', (details) => {
    const by = Number(details && details.seekOffset) || 10;
    bgWatchControl('seek', { position: watchLocalPos() + by }).catch(() => {});
  });
  set('seekto', (details) => {
    if (details && Number.isFinite(Number(details.seekTime))) {
      bgWatchControl('seek', { position: Number(details.seekTime) }).catch(() => {});
    }
  });
  set('togglemicrophone', () => { if (bgVoiceOn()) toggleVoiceMute(); });
  set('togglecamera', () => { if (bgVoiceOn()) toggleVoiceCamera(); });
  set('hangup', () => { if (bgVoiceOn()) leaveVoice(); });
  set('enterpictureinpicture', async () => {
    const vid = document.querySelector('.peerVideo:not([hidden])');
    if (vid && vid.requestPictureInPicture) {
      try { await vid.requestPictureInPicture(); } catch (e) {}
    }
  });
}
function updateBackgroundPlayback(startAudio) {
  const active = bgAnyOn();
  bgSetAudioSession();
  if (!active) {
    bgPlayback.userPaused = false;
    bgPlayback.micWasOpen = false;
    bgPlayback.lastMetaKey = '';
    bgStopKeepAlive();
    bgReleaseWakeLock();
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = 'none';
        navigator.mediaSession.metadata = null;
        if (navigator.mediaSession.setPositionState) navigator.mediaSession.setPositionState();
        if (navigator.mediaSession.setMicrophoneActive) {
          navigator.mediaSession.setMicrophoneActive(false).catch(() => {});
        }
        if (navigator.mediaSession.setCameraActive) {
          navigator.mediaSession.setCameraActive(false).catch(() => {});
        }
      } catch (e) {}
    }
    return;
  }
  bgSetupMediaSessionHandlers();
  const playing = !bgPlayback.userPaused &&
    (bgVoiceOn() || (bgWatchOn() && watch.playing));
  if ('mediaSession' in navigator) {
    try {
      const meta = bgMetadata();
      const key = [meta.title, meta.artist, meta.album,
        bgWatchOn() ? watch.videoId : '', bgVoiceOn() ? voice.commId : '',
        bgVoiceOn() ? String(voice.canMic) + ':' + String(voice.muted) : ''].join('|');
      if (key !== bgPlayback.lastMetaKey && typeof MediaMetadata !== 'undefined') {
        bgPlayback.lastMetaKey = key;
        navigator.mediaSession.metadata = new MediaMetadata({
          title: meta.title, artist: meta.artist, album: meta.album,
          artwork: bgArtwork(),
        });
      }
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
      if (navigator.mediaSession.setMicrophoneActive) {
        navigator.mediaSession.setMicrophoneActive(
          Boolean(bgVoiceOn() && voice.canMic && !voice.muted)).catch(() => {});
      }
      if (navigator.mediaSession.setCameraActive) {
        navigator.mediaSession.setCameraActive(
          Boolean(bgVoiceOn() && voice.camOn)).catch(() => {});
      }
    } catch (e) { /* شاشة القفل تحسين، ما توقف البرنامج */ }
  }
  bgSetPositionState();
  if (playing) {
    if (startAudio !== false) bgStartKeepAlive();
    bgRequestWakeLock();
  } else {
    bgStopKeepAlive();
    bgReleaseWakeLock();
  }
}
async function bgResumeAfterReturn() {
  if (!bgAnyOn() && !bgPlayback.desiredVoiceId) return;
  bgSetAudioSession();
  if (voice.audioCtx && voice.audioCtx.state === 'suspended') {
    try { await voice.audioCtx.resume(); } catch (e) {}
  }
  if (!bgPlayback.userPaused) {
    await bgStartKeepAlive();
    if (bgVoiceOn()) {
      for (const au of Object.values(voice.audios || {})) {
        const p = au.play(); if (p && p.catch) p.catch(() => {});
      }
    }
    if (bgWatchOn() && watch.playing) {
      watchCmd('seekTo', [watchLocalPos(), true]);
      watchCmd('playVideo');
    }
  }
  // إذا آيفون قطع الميكروفون/الاتصال وهو مقفل، نرجع لنفس المجموعة عند الفتح
  if (bgPlayback.desiredVoiceId && !bgVoiceOn() && !voice.joining &&
      !bgPlayback.rejoinBusy && data.me) {
    bgPlayback.rejoinBusy = true;
    const rid = bgPlayback.desiredVoiceId;
    const wantCam = bgPlayback.desiredCam;
    const wantMuted = bgPlayback.desiredMuted;
    try {
      const ok = await joinVoice(rid, wantCam);
      if (ok && wantMuted && voice.canMic && !voice.muted && !voice.modMuted) {
        toggleVoiceMute();
      }
    } finally { bgPlayback.rejoinBusy = false; }
  } else if (bgVoiceOn() && bgPlayback.desiredCam && !voice.camOn && !voice.camBusy) {
    // الكاميرا تنطفي بالخلفية عادة؛ نرجعها عند فتح الهاتف إذا كانت تعمل
    toggleVoiceCamera();
  }
  if (bgWatchOn()) {
    const c = parentCommOf(watch.commId);
    if (c && view === 'comm' && commTab === 'room') refreshWatch(c).catch(() => {});
  }
  updateBackgroundPlayback();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // آخر فرصة قبل القفل/الخلفية: ثبّت جلسة الصوت والمشغّل وحاول إبقاء الصوت
    updateBackgroundPlayback();
    if (!bgPlayback.userPaused) {
      bgStartKeepAlive();
      if (bgWatchOn() && watch.playing) watchCmd('playVideo');
      if (bgVoiceOn()) {
        for (const au of Object.values(voice.audios || {})) {
          const p = au.play(); if (p && p.catch) p.catch(() => {});
        }
      }
    }
  } else {
    bgResumeAfterReturn();
  }
});
window.addEventListener('pagehide', () => {
  // ما نطلع من الصوت هنا: قفل الشاشة/تبديل التطبيق ليس خروج من المجموعة
  updateBackgroundPlayback();
  if (!bgPlayback.userPaused) bgStartKeepAlive();
});
window.addEventListener('pageshow', () => { bgResumeAfterReturn(); });
window.addEventListener('focus', () => { bgResumeAfterReturn(); });
window.addEventListener('online', () => { bgResumeAfterReturn(); });
document.addEventListener('freeze', () => { updateBackgroundPlayback(); });
document.addEventListener('resume', () => { bgResumeAfterReturn(); });
document.addEventListener('pointerdown', () => {
  // ضغطة المستخدم تفتح إذن الصوت بالمتصفحات الصارمة
  if (bgAnyOn() && !bgPlayback.userPaused) bgStartKeepAlive();
}, true);

/* -------- محادثة صوتية داخل المجتمع (WebRTC mesh) -------- */
const voice = {
  commId: null, ws: null, selfId: null, stream: null, muted: false,
  camStream: null, camOn: false, camBusy: false,
  peers: [], pcs: {}, audios: {}, analysers: {}, status: '', joining: false,
  joinSeq: 0, joiningId: null, // إلغاء الدخول عند التنقل/الخروج أثناء الانتظار
  canMic: false, approver: false, micRequested: false, modMuted: false,
  videoSenders: {}, remoteStreams: {},
};
function voiceActive() { return Boolean(voice.ws && voice.commId); }
function voiceSend(obj) {
  if (voice.ws && voice.ws.readyState === 1) voice.ws.send(JSON.stringify(obj));
}
function renderCommVoice(c) {
  const body = document.getElementById('voiceSlot') || document.getElementById('commBody');
  if (!body) return;
  const rid = roomIdOf(c);
  const grp = groupById(c, currentRoom);
  const mine = voiceActive() && voice.commId === rid;
  const count = mine ? voice.peers.length : (grp ? (grp.voiceCount || 0) : (c.voiceCount || 0));
  const speakers = grp ? grp.voiceSpeakers : c.voiceSpeakers;
  if (mine) {
    const waiting = voice.peers.filter((p) => p.micRequested && p.id !== voice.selfId);
    body.innerHTML = '<div id="voicePeers"></div>' +
      (!voice.canMic
        ? '<p class="voiceStatus">' + (voice.micRequested
          ? '✋ طلبت المايك، بانتظار قبول صاحب المجموعة…'
          : '🔇 مايكك مقفل، اطلبه من صاحب المجموعة بزر ✋') + '</p>'
        : (voice.approver && waiting.length
          ? '<p class="voiceStatus">✋ ' + waiting.length + ' طالب ميكروفون — اقبل أو ارفض من عند اسمه</p>' : '')) +
      (voice.status && voice.status.indexOf('متصل') !== 0 && voice.canMic
        ? '<p class="voiceStatus">' + esc(voice.status) + '</p>' : '');
    paintVoicePeers();
  } else if (count) {
    body.innerHTML = '<div class="presenceStrip"><span class="presenceDot"></span>' +
      '<span class="presenceText">🎙️ ' + count + ' في الصوت الآن' +
      (speakers && speakers.length
        ? ': ' + speakers.map(esc).join('، ') : '') + '</span>' +
      '<button class="btn green small" data-act="voiceJoin" data-id="' + rid + '">' +
      (voice.joining ? 'جاري الدخول…' : '✋ اطلب ميكروفون وادخل') + '</button></div>';
  } else {
    body.innerHTML = '';
  }
  paintComposer(c);
}
function paintVoicePeers() {
  const box = document.getElementById('voicePeers');
  if (!box) return;
  box.innerHTML = voice.peers.length
    ? '<div class="voiceStrip">' + voice.peers.map((p) => {
      const self = p.id === voice.selfId;
      const cam = self ? voice.camOn : Boolean(p.camera);
      return '<div class="videoTile voiceRow" data-peer="' + esc(p.id) + '">' +
        '<video class="peerVideo' + (self ? ' selfVideo' : '') + '" data-video="' + esc(p.id) +
          // muted دائمًا: الصوت يوصل بعنصر audio منفصل، حتى ما يتضاعف أو يفلت من كتم المشرف
          '" autoplay playsinline muted' + (cam ? '' : ' hidden') + '></video>' +
        (cam ? '' : '<div class="videoAvatar">' + (p.avatar ? avatarImg(p.avatar, 'videoAvaImg', p.frame) : (p.isOwner ? '👑' : '🎙️')) + '</div>') +
        '<div class="videoName"><span class="onlineDot inlineDot" title="متصل الآن"></span> <button type="button" class="profileName" data-act="profile" data-user="' + esc(p.username) + '"><b>' + esc(p.username) + '</b></button>' +
        (self ? ' (أنت)' : '') +
        (p.rankLabel ? ' <span class="badge">' + esc(p.rankLabel) + '</span>' : '') +
        (p.isGuest ? ' <span class="badge mod">حساب زائر قديم</span>' : '') +
        (p.micRequested ? ' <span class="badge mod">✋ طالب ميكروفون</span>' : '') +
        (p.modMuted ? ' <span class="badge mod">🔇 مكتوم</span>' : '') +
        ' <span class="voiceMic">' + (p.canMic && !p.muted ? '🎤' : '🔇') + (cam ? ' 📷' : '') + '</span>' +
        (voice.approver && !self && p.micRequested
          ? '<span class="micBtns"><button type="button" class="btn green small" data-act="micApprove" data-id="' + esc(p.id) + '">✅ اقبل</button>' +
            '<button type="button" class="btn red small" data-act="micReject" data-id="' + esc(p.id) + '">❌ ارفض</button></span>'
          : (voice.approver && !self && p.canMic && !p.approver
            ? '<span class="micBtns"><button type="button" class="btn ghost small" data-act="micRevoke" data-id="' + esc(p.id) + '">🔇 اسحب الميكروفون</button></span>'
            : '')) +
        (voice.approver && !self && !p.isOwner
          ? '<span class="micBtns">' +
            (!p.canMic && !p.micRequested
              ? '<button type="button" class="btn green small" data-act="micApprove" data-id="' + esc(p.id) + '">🎤 أعطه ميكروفون</button>' : '') +
            (p.modMuted
              ? '<button type="button" class="btn green small" data-act="modUnmute" data-id="' + esc(p.id) + '">🔊 فك الكتم</button>'
              : '<button type="button" class="btn ghost small" data-act="modMute" data-id="' + esc(p.id) + '">🔇 اكتم</button>') +
            '<button type="button" class="btn ghost small" data-act="modKick" data-id="' + esc(p.id) + '" data-name="' + esc(p.username) + '">👢 اطرد</button>' +
            '<button type="button" class="btn red small" data-act="modBan" data-id="' + esc(p.id) + '" data-name="' + esc(p.username) + '">🚫 احظر</button>' +
            '</span>'
          : '') +
        '</div></div>';
    }).join('') + '</div>'
    : '<p class="voiceStatus">أنت وحدك بالصوت، بانتظار الباقي 🎙️</p>';
  // إعادة ربط البثوث بعد إعادة الرسم
  for (const p of voice.peers) {
    const el = box.querySelector('video[data-video="' + p.id + '"]');
    if (!el) continue;
    const stream = p.id === voice.selfId ? voice.camStream : voice.remoteStreams[p.id];
    el.muted = true; // الصوت بعنصر منفصل دائمًا
    if (stream && el.srcObject !== stream) el.srcObject = stream;
    if (stream) { const pr = el.play(); if (pr && pr.catch) pr.catch(() => {}); }
  }
}
function refreshVoiceUi() {
  if (view === 'comm' && commTab === 'room' && currentComm) {
    const c = commById(currentComm);
    if (c) renderCommVoice(c);
  }
}
function voiceAudioBox() {
  let box = document.getElementById('voiceAudios');
  if (!box) {
    box = document.createElement('div');
    box.id = 'voiceAudios';
    box.className = 'voiceAudios';
    document.body.appendChild(box);
  }
  return box;
}
function closePeer(peerId) {
  const pc = voice.pcs[peerId];
  if (pc) { try { pc.close(); } catch (e) {} delete voice.pcs[peerId]; }
  const au = voice.audios[peerId];
  if (au) { au.srcObject = null; au.remove(); delete voice.audios[peerId]; }
  delete voice.analysers[peerId];
  delete voice.videoSenders[peerId];
  delete voice.remoteStreams[peerId];
}
function watchSpeaking(peerId, stream) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!voice.audioCtx) voice.audioCtx = new AC();
    const src = voice.audioCtx.createMediaStreamSource(stream);
    const an = voice.audioCtx.createAnalyser();
    an.fftSize = 256;
    src.connect(an);
    voice.analysers[peerId] = an;
  } catch (e) { /* مؤشر الكلام اختياري */ }
}
setInterval(() => {
  if (!voiceActive()) return;
  const buf = new Uint8Array(128);
  for (const [peerId, an] of Object.entries(voice.analysers)) {
    try {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += Math.abs(buf[i] - 128);
      const speaking = sum / buf.length > 4;
      const row = document.querySelector('.voiceRow[data-peer="' + peerId + '"]');
      if (row) row.classList.toggle('speaking', speaking);
    } catch (e) {}
  }
}, 300);
function makePeer(peer, initiator, iceServers) {
  if (voice.pcs[peer.id]) return voice.pcs[peer.id];
  const pc = new RTCPeerConnection({ iceServers: iceServers || voice.iceServers || [] });
  pc._pendingIce = [];
  voice.pcs[peer.id] = pc;
  if (voice.stream) {
    for (const track of voice.stream.getAudioTracks()) pc.addTrack(track, voice.stream);
  }
  if (initiator) {
    // قناة فيديو جاهزة من الأول حتى تشغيل الكاميرا ما يحتاج إعادة تفاوض
    try {
      const camTrack = voice.camStream && voice.camStream.getVideoTracks()[0];
      const tr = camTrack
        ? pc.addTransceiver(camTrack, { direction: 'sendrecv', streams: [voice.camStream] })
        : pc.addTransceiver('video', { direction: 'sendrecv' });
      voice.videoSenders[peer.id] = tr.sender;
    } catch (e) {}
  }
  pc.onicecandidate = (e) => {
    if (e.candidate) {
      voiceSend({ type: 'voiceSignal', to: peer.id,
        signal: { kind: 'ice', candidate: e.candidate } });
    }
  };
  pc.ontrack = (e) => {
    if (e.track && e.track.kind === 'video') {
      voice.remoteStreams[peer.id] = e.streams[0] || new MediaStream([e.track]);
      e.track.onunmute = () => refreshVoiceUi();
      e.track.onmute = () => refreshVoiceUi();
      refreshVoiceUi();
      return;
    }
    let au = voice.audios[peer.id];
    if (!au) {
      au = document.createElement('audio');
      au.autoplay = true;
      au.playsInline = true;
      au.preload = 'auto';
      au.disableRemotePlayback = false;
      voice.audios[peer.id] = au;
      voiceAudioBox().appendChild(au);
    }
    au.srcObject = e.streams[0];
    const senderPeer = voice.peers.find((p) => p.id === peer.id);
    au.muted = !(senderPeer && senderPeer.canMic);
    const p = au.play();
    if (p && p.catch) p.catch(() => {
      voice.status = 'إذا ما سمعت صوت، اضغط أي زر بالصفحة مرة.';
      refreshVoiceUi();
    });
    watchSpeaking(peer.id, e.streams[0]);
    updateBackgroundPlayback();
  };
  pc.onconnectionstatechange = () => {
    if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) {
      if (pc.connectionState === 'failed') {
        voice.status = 'ضعف اتصال مع ' + peer.username + ' — حاول تطلع وتدخل.';
        refreshVoiceUi();
      }
    }
  };
  if (initiator) {
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .then(() => voiceSend({ type: 'voiceSignal', to: peer.id,
        signal: { kind: 'offer', sdp: pc.localDescription.sdp } }))
      .catch(() => {});
  }
  return pc;
}
async function handleVoiceSignal(msg) {
  const peer = voice.peers.find((p) => p.id === msg.from) ||
    { id: msg.from, username: msg.fromUsername || 'متكلم' };
  const pc = makePeer(peer, false);
  const sig = msg.signal || {};
  try {
    if (sig.kind === 'offer') {
      if (pc.signalingState !== 'stable') {
        try { await pc.setLocalDescription({ type: 'rollback' }); } catch (e) {}
      }
      await pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
      const vtr = pc.getTransceivers().find((t) =>
        (t.receiver && t.receiver.track && t.receiver.track.kind === 'video') ||
        (t.sender && t.sender.track && t.sender.track.kind === 'video'));
      if (vtr) {
        try { vtr.direction = 'sendrecv'; } catch (e) {}
        voice.videoSenders[msg.from] = vtr.sender;
        const camTrack = voice.camStream && voice.camStream.getVideoTracks()[0];
        if (camTrack && vtr.sender.track !== camTrack) {
          try { await vtr.sender.replaceTrack(camTrack); } catch (e) {}
        }
      }
      for (const cand of pc._pendingIce.splice(0)) {
        try { await pc.addIceCandidate(cand); } catch (e) {}
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      voiceSend({ type: 'voiceSignal', to: msg.from,
        signal: { kind: 'answer', sdp: pc.localDescription.sdp } });
    } else if (sig.kind === 'answer') {
      await pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp });
      for (const cand of pc._pendingIce.splice(0)) {
        try { await pc.addIceCandidate(cand); } catch (e) {}
      }
    } else if (sig.kind === 'ice' && sig.candidate) {
      if (pc.remoteDescription) {
        try { await pc.addIceCandidate(sig.candidate); } catch (e) {}
      } else pc._pendingIce.push(sig.candidate);
    }
  } catch (e) { /* إشارة قديمة بعد خروج الطرف */ }
}
async function joinVoice(commId, withCam) {
  if (!data.me) { requireLoginUi(); return; }
  if (voice.joining) return;
  if (voiceActive() && voice.commId === commId) return;
  if (voiceActive()) leaveVoice();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia ||
      typeof RTCPeerConnection === 'undefined') {
    toast('متصفحك ما يدعم المحادثة الصوتية. حاول Safari أو Chrome محدّث.');
    return;
  }
  voice.joining = true;
  voice.joiningId = commId;
  const seq = ++voice.joinSeq;
  const cancelled = () => seq !== voice.joinSeq;
  let joinWs = null;
  let helloTimer = null;
  bgPlayback.desiredVoiceId = commId;
  bgPlayback.desiredCam = Boolean(withCam);
  bgPlayback.userPaused = false;
  bgSetAudioSession();
  bgStartKeepAlive();
  refreshVoiceUi();
  try {
    // الميكروفون والكاميرا بطلب إذن واحد إذا اضغط 📷 — أثبت على آيفون من طلبين ورا بعض
    const audioConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    let media;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: withCam ? { facingMode: 'user', width: { ideal: 640 },
          height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } } : false,
      });
    } catch (mediaErr) {
      if (!withCam) throw mediaErr;
      try {
        media = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
        toast('📷 الكاميرا ما اشتغلت، دخلت صوت فقط');
      } catch (e2) {
        media = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user' } });
        toast('📷 الكاميرا اشتغلت، المايك مقفل');
      }
    }
    if (cancelled()) { // تنقّل/طلع أثناء إذن الميكروفون: ما ندخل شبح
      for (const track of media.getTracks()) track.stop();
      return false;
    }
    voice.stream = new MediaStream(media.getAudioTracks());
    if (withCam && media.getVideoTracks().length) {
      voice.camStream = new MediaStream(media.getVideoTracks());
      voice.camOn = true;
      const vt = voice.camStream.getVideoTracks()[0];
      vt.onended = () => { if (voice.camOn) toggleVoiceCamera(); };
    }
    const grant = await api('/api/community/voice-token', { commId });
    if (cancelled() || !voice.stream) return false; // طلع أثناء جلب التوكن
    // العضو ميكروفونه مقفل حتى يقبل المضيف/المنسق/القائد، وهم مايكهم مباشر
    voice.canMic = Boolean(grant.micDirect);
    voice.approver = Boolean(grant.micDirect);
    voice.micRequested = !grant.micDirect;
    voice.modMuted = false;
    voice.muted = !grant.micDirect;
    for (const track of voice.stream.getAudioTracks()) track.enabled = Boolean(grant.micDirect);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(proto + '//' + location.host +
      '/ws-community?token=' + encodeURIComponent(grant.token));
    joinWs = ws;
    voice.ws = ws;
    voice.commId = commId;
    voice.status = 'جاري الاتصال…';
    let helloResolve; let helloReject;
    const helloPromise = new Promise((res, rej) => { helloResolve = res; helloReject = rej; });
    helloTimer = setTimeout(() => helloReject(new Error('voice-timeout')), 12000);
    ws.onmessage = (e) => {
      if (voice.ws !== ws) return; // جلسة ملغية/قديمة ما تلمس الحالة الحالية
      let msg;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      if (msg.type === 'voiceHello') {
        voice.selfId = msg.selfId;
        voice.iceServers = msg.iceServers || [];
        voice.canMic = Boolean(msg.canMic);
        voice.approver = Boolean(msg.approver);
        voice.micRequested = Boolean(msg.micRequested);
        voice.muted = !voice.canMic;
        for (const track of voice.stream.getAudioTracks()) track.enabled = voice.canMic;
        voice.peers = msg.peers.concat([{
          id: msg.selfId, username: msg.username, role: msg.role,
          isGuest: msg.isGuest, isOwner: msg.role === 'owner', muted: voice.muted, camera: voice.camOn,
          canMic: voice.canMic, micRequested: voice.micRequested, approver: voice.approver,
        }]);
        voice.status = voice.canMic ? 'متصل ✅ الميكروفون مفتوح'
          : '✋ طلبت المايك، بانتظار قبول صاحب المجموعة…';
        if (voice.stream) watchSpeaking(msg.selfId, voice.stream);
        for (const peer of msg.peers) makePeer(peer, true, msg.iceServers);
        if (voice.camOn) voiceSend({ type: 'voiceCamera', camera: true });
        bgPlayback.desiredMuted = voice.muted;
        clearTimeout(helloTimer); helloResolve(true);
        refreshVoiceUi();
        updateBackgroundPlayback();
      } else if (msg.type === 'voicePresence') {
        const ids = new Set(msg.peers.map((p) => p.id));
        for (const peerId of Object.keys(voice.pcs)) {
          if (!ids.has(peerId)) closePeer(peerId);
        }
        voice.peers = msg.peers;
        const selfPeer = msg.peers.find((p) => p.id === voice.selfId);
        if (selfPeer) {
          voice.canMic = Boolean(selfPeer.canMic);
          voice.approver = Boolean(selfPeer.approver);
          voice.micRequested = Boolean(selfPeer.micRequested);
          voice.modMuted = Boolean(selfPeer.modMuted);
          if (!voice.canMic || voice.modMuted) {
            voice.muted = true;
            for (const track of (voice.stream ? voice.stream.getAudioTracks() : [])) track.enabled = false;
          }
        }
        for (const p of msg.peers) {
          const au = voice.audios[p.id];
          if (au) au.muted = !p.canMic;
        }
        refreshVoiceUi();
        updateBackgroundPlayback();
      } else if (msg.type === 'voiceMicApproved') {
        voice.canMic = true; voice.micRequested = false; voice.muted = voice.modMuted;
        for (const track of (voice.stream ? voice.stream.getAudioTracks() : [])) track.enabled = !voice.modMuted;
        voice.status = 'متصل ✅ الميكروفون مفتوح';
        toast('🎙️ انقبل طلبك، مايكك مفتوح الآن');
        bgPlayback.desiredMuted = voice.muted;
        refreshVoiceUi();
        updateBackgroundPlayback();
      } else if (msg.type === 'voiceMicRejected') {
        voice.micRequested = false; voice.muted = true;
        voice.status = 'انرفض طلب الميكروفون هالمرة';
        toast('❌ صاحب المجموعة رفض طلب الميكروفون هالمرة');
        refreshVoiceUi();
      } else if (msg.type === 'voiceMicRevoked') {
        voice.canMic = false; voice.micRequested = false; voice.muted = true;
        for (const track of (voice.stream ? voice.stream.getAudioTracks() : [])) track.enabled = false;
        voice.status = 'انسحب الميكروفون';
        toast('🔇 صاحب المجموعة سحب الميكروفون');
        bgPlayback.desiredMuted = true;
        refreshVoiceUi();
        updateBackgroundPlayback();
      } else if (msg.type === 'voiceMutedByMod') {
        voice.modMuted = true; voice.muted = true;
        for (const track of (voice.stream ? voice.stream.getAudioTracks() : [])) track.enabled = false;
        toast('🔇 كتمك المضيف أو المنسق أو القائد');
        bgPlayback.desiredMuted = true;
        refreshVoiceUi();
        updateBackgroundPlayback();
      } else if (msg.type === 'voiceUnmutedByMod') {
        voice.modMuted = false;
        if (voice.canMic) {
          voice.muted = false;
          for (const track of (voice.stream ? voice.stream.getAudioTracks() : [])) track.enabled = true;
        }
        toast('🔊 انفك الكتم عنك');
        bgPlayback.desiredMuted = voice.muted;
        refreshVoiceUi();
        updateBackgroundPlayback();
      } else if (msg.type === 'voiceKicked' || msg.type === 'voiceBanned') {
        toast(msg.type === 'voiceBanned' ? '🚫 انحظرت من المجموعة' : '👢 انطردت من الصوت');
        bgPlayback.desiredVoiceId = null;
        bgPlayback.desiredCam = false;
        const kickedWs = voice.ws;
        cleanupVoice();
        if (kickedWs) { try { kickedWs.close(); } catch (e) {} }
        refreshVoiceUi();
      } else if (msg.type === 'voiceSignal') {
        handleVoiceSignal(msg);
      }
    };
    ws.onclose = () => {
      clearTimeout(helloTimer);
      helloReject(new Error('voice-closed')); // حتى لو الخروج صفّر voice.ws قبلها، ما نعلّق ١٢ أخرى
      if (voice.ws === ws) {
        const wasIn = Boolean(voice.selfId);
        const willRejoin = Boolean(wasIn && bgPlayback.desiredVoiceId && document.hidden);
        cleanupVoice();
        if (!willRejoin) {
          toast(wasIn ? 'انقطعت المحادثة الصوتية.'
            : 'ما استطعنا نوصل المكالمة، حاول اضغط 🎙️ مرة أخرى.');
        }
        refreshVoiceUi();
        updateBackgroundPlayback();
      }
    };
    ws.onerror = () => {
      if (voice.ws !== ws) return;
      voice.status = 'حدث خطأ بالاتصال الصوتي.';
      try { ws.close(); } catch (e) {} // الفشل يغلق الـws فورًا، بلا نظير شبح
      refreshVoiceUi();
    };
    await helloPromise;
    if (cancelled()) { try { ws.close(); } catch (e) {} return false; }
    try { await load(parentCommOf(commId) ? parentCommOf(commId).id : commId); } catch (e) {}
    refreshVoiceUi();
    return true;
  } catch (err) {
    clearTimeout(helloTimer);
    if (joinWs) { try { joinWs.close(); } catch (e) {} } // كل فشل يغلق الـws: لا نظير شبح
    if (cancelled()) return false; // خروج مقصود أثناء الدخول: صامت، وما نلمس جلسة أحدث
    cleanupVoice();
    bgPlayback.desiredVoiceId = null;
    bgPlayback.desiredCam = false;
    updateBackgroundPlayback();
    if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
      toast('لازم تسمح بالمايك: اضغط «سماح» أو فعّله من إعدادات المتصفح.');
    } else if (err && err.name === 'NotFoundError') {
      toast('ما وجدنا ميكروفون بجهازك.');
    } else {
      if (!err || !String(err.message || '').startsWith('voice-'))
        toast((err && err.message) || 'ما استطعنا ندخل المحادثة الصوتية.');
    }
    refreshVoiceUi();
    return false;
  } finally {
    if (!cancelled()) { voice.joining = false; voice.joiningId = null; }
    refreshVoiceUi();
  }
}
function cleanupVoice() {
  for (const peerId of Object.keys(voice.pcs)) closePeer(peerId);
  if (voice.stream) {
    for (const track of voice.stream.getTracks()) track.stop();
    voice.stream = null;
  }
  if (voice.camStream) {
    for (const track of voice.camStream.getTracks()) track.stop();
    voice.camStream = null;
  }
  voice.camOn = false; voice.camBusy = false;
  voice.videoSenders = {}; voice.remoteStreams = {};
  voice.ws = null; voice.commId = null; voice.selfId = null;
  voice.peers = []; voice.muted = false; voice.status = '';
  voice.canMic = false; voice.approver = false; voice.micRequested = false;
  voice.modMuted = false;
  voice.analysers = {};
  updateBackgroundPlayback();
}
function leaveVoice() {
  voice.joinSeq++; // إلغاء أي دخول لساته بالطريق (إذن ميكروفون/توكن/اتصال)
  voice.joining = false;
  voice.joiningId = null;
  bgPlayback.desiredVoiceId = null;
  bgPlayback.desiredCam = false;
  bgPlayback.userPaused = false;
  if (!voiceActive() && !voice.stream) { updateBackgroundPlayback(); return; }
  voiceSend({ type: 'voiceLeave' });
  const ws = voice.ws;
  cleanupVoice();
  if (ws) { try { ws.close(); } catch (e) {} }
  refreshVoiceUi();
}
function toggleVoiceMute() {
  if (!voice.stream) return;
  if (voice.modMuted) {
    // كتم المشرف/المضيف ما ينفك من عندك، فقط هو يستطيع يفكه
    voice.muted = true;
    for (const track of voice.stream.getAudioTracks()) track.enabled = false;
    toast('🔇 كتمك المشرف، بانتظار يفك الكتم عنك');
    refreshVoiceUi();
    return;
  }
  if (!voice.canMic) {
    if (voice.micRequested) {
      voice.micRequested = false;
      voiceSend({ type: 'voiceMicCancel' });
      toast('ألغيت طلب الميكروفون.');
    } else {
      voice.micRequested = true;
      voiceSend({ type: 'voiceMicRequest' });
      toast('✋ طلبت المايك، بانتظار قبول صاحب المجموعة…');
    }
    refreshVoiceUi();
    return;
  }
  voice.muted = !voice.muted;
  for (const track of voice.stream.getAudioTracks()) track.enabled = !voice.muted;
  const me = voice.peers.find((p) => p.id === voice.selfId);
  if (me) me.muted = voice.muted;
  voiceSend({ type: 'voiceMute', muted: voice.muted });
  bgPlayback.desiredMuted = voice.muted;
  refreshVoiceUi();
  updateBackgroundPlayback();
}

async function toggleVoiceCamera() {
  if (!voiceActive() || voice.camBusy) return;
  voice.camBusy = true; refreshVoiceUi();
  try {
    if (voice.camOn) {
      for (const sender of Object.values(voice.videoSenders)) {
        try { await sender.replaceTrack(null); } catch (e) {}
      }
      if (voice.camStream) {
        for (const track of voice.camStream.getTracks()) track.stop();
        voice.camStream = null;
      }
      voice.camOn = false;
      bgPlayback.desiredCam = false;
      voice.status = 'الكاميرا مطفية 📷';
    } else {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        toast('متصفحك ما يدعم الكاميرا.');
        return;
      }
      voice.camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 },
          frameRate: { ideal: 24, max: 30 } },
        audio: false,
      });
      const track = voice.camStream.getVideoTracks()[0];
      track.onended = () => { if (voice.camOn) toggleVoiceCamera(); };
      for (const [peerId, pc] of Object.entries(voice.pcs)) {
        const sender = voice.videoSenders[peerId];
        if (sender) {
          try { await sender.replaceTrack(track); } catch (e) {}
        } else {
          // احتياط: لا يوجد قناة جاهزة، ضيف وعدّي عرض جديد
          try {
            voice.videoSenders[peerId] = pc.addTrack(track, voice.camStream);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            voiceSend({ type: 'voiceSignal', to: peerId,
              signal: { kind: 'offer', sdp: pc.localDescription.sdp } });
          } catch (e) {}
        }
      }
      voice.camOn = true;
      bgPlayback.desiredCam = true;
      voice.status = 'الكاميرا تعمل 📷✅';
    }
    const me = voice.peers.find((p) => p.id === voice.selfId);
    if (me) me.camera = voice.camOn;
    voiceSend({ type: 'voiceCamera', camera: voice.camOn });
  } catch (err) {
    if (voice.camStream && !voice.camOn) {
      for (const track of voice.camStream.getTracks()) track.stop();
      voice.camStream = null;
    }
    if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
      toast('لازم تسمح بالكاميرا: اضغط «سماح» أو فعّلها من إعدادات المتصفح.');
    } else if (err && err.name === 'NotFoundError') {
      toast('ما وجدنا كاميرا بجهازك.');
    } else {
      toast((err && err.message) || 'ما استطعنا نشغّل الكاميرا.');
    }
  } finally {
    voice.camBusy = false;
    refreshVoiceUi();
    updateBackgroundPlayback();
  }
}
window.addEventListener('beforeunload', () => { leaveVoice(); });

/* -------- تثبيت البرنامج مع التطبيقات -------- */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
});
window.addEventListener('appinstalled', () => {
  deferredInstall = null;
  toast('✅ تثبّت مجتمعي مع تطبيقاتك');
  paintInstallBtn();
});
setInterval(async () => {
  if (!data.me || view === 'dm') return;
  try { const r = await api('/api/community/dms'); data.dmUnread = r.dmUnread || 0; paintChatBadge(); } catch (e) {}
}, 20000);
setInterval(async () => {
  if (!data.me || (view !== 'ai' && view !== 'discover')) return;
  try {
    const r = await api('/api/community/online');
    data.onlineMembers = r.onlineMembers || [];
    data.liyanStatus = r.liyanStatus; data.liyanPerms = r.liyanPerms;
    paintOnlineStrips();
  } catch (e) {}
}, 20000);
function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
}
function isIos() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function paintInstallBtn() {
  const btn = document.getElementById('installBtn');
  if (!btn) return;
  let dismissed = 0;
  try { dismissed = Number(localStorage.getItem('majtamaiInstallDismissed') || 0); } catch (e) {}
  btn.hidden = isStandalone() || (dismissed && Date.now() - dismissed < 7 * 864e5);
  const d = document.getElementById('installDismiss');
  if (d) d.hidden = btn.hidden;
}
async function installApp() {
  if (isStandalone()) { toast('مجتمعي مثبّت لديك أصلًا ✅'); return; }
  if (deferredInstall) {
    deferredInstall.prompt();
    try { await deferredInstall.userChoice; } catch (e) {}
    deferredInstall = null;
    paintInstallBtn();
    return;
  }
  const box = document.getElementById('installSteps');
  if (box) {
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js?v=40').catch(() => {});
}

document.addEventListener('click', async (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) {
    clearInterval(chatTimer); clearInterval(dmTimer); currentDm = null;
    leaveVoice();
    try {
      await load();
      if (!data.me) { renderLoginGate(); requireLoginUi(); return; }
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
  const GUARDED_ACTS = ['buyCoins', 'buyFrame', 'buyBubble', 'sendGift', 'createComm', 'createGroup',
    'publishHere', 'publishPick', 'storyPublish', 'createPoll',
    'login', 'register', 'logout', 'deleteComm', 'deleteGroup', 'deletePost',
    'kickMember', 'banMember', 'unbanMember', 'giveFrame', 'giveBubble', 'buySticker', 'buyStickerMaker', 'createSticker', 'deleteSticker', 'giveSticker', 'giveStickerMaker', 'sendSticker', 'sendStickerDm', 'restoreClosed', 'deleteClosed', 'nearbyOff', 'nearbyOn', 'orderApprove', 'orderReject',
    'transferGroup', 'toggleMod', 'toggleGroupHost', 'join', 'leave', 'checkin', 'scheduleEvent', 'eventRemind', 'eventDelete', 'complaintResolve', 'aiEscalate', 'aiGift', 'dmLiyanChip', 'liyanGiftsToggle', 'liyanPerm', 'sendDmGift', 'sendCoins',
    'follow', 'pollVote', 'avatarDelete', 'coverDelete', 'storyDelete', 'saveEdit'];
  const guardKey = GUARDED_ACTS.includes(act)
    ? act + ':' + (t.dataset.id || t.dataset.plan || t.dataset.frame || t.dataset.bubble ||
        t.dataset.gift || t.dataset.sticker || t.dataset.user || t.dataset.ref || '')
    : null;
  if (guardKey) {
    if (inFlightActs.has(guardKey) || t.disabled) return;
    inFlightActs.add(guardKey);
    t.disabled = true;
  }
  try {
    if (act === 'focusAuth') {
      window.scrollTo(0, 0);
      const u = document.getElementById('authUser');
      if (u) u.focus();
    } else if (act === 'login' || act === 'register') {
      const username = document.getElementById('authUser').value.trim();
      const password = document.getElementById('authPass').value;
      if (!username || !password) { toast('اكتب اسم المستخدم وكلمة المرور.'); return; }
      let savedRef = '';
      try { savedRef = localStorage.getItem('majtamaiRef') || ''; } catch (e) {}
      const authRes = await api(act === 'login' ? '/api/login' : '/api/register',
        act === 'register' && savedRef ? { username, password, ref: savedRef } : { username, password });
      if (act === 'register') {
        try { localStorage.removeItem('majtamaiRef'); } catch (e) {}
        if (authRes && authRes.referral) toast('🎁 أخذت ٢٠ عملة ترحيب من دعوة صديقك');
      }
      toast(act === 'login' ? '✅ أهلًا بك' : '✅ أصبح لديك حساب، أهلًا بك');
      await load();
      const deep = new URLSearchParams(location.search).get('comm');
      const deepGroup = new URLSearchParams(location.search).get('group');
      if (deep && commById(deep)) {
        currentRoom = deepGroup && groupById(commById(deep), deepGroup) ? deepGroup : null;
        commTab = 'room'; await renderComm(deep);
      } else await refreshAndRender();
    } else if (act === 'logout') {
      leaveVoice();
      await api('/api/logout', {});
      aiMsgs = []; aiSave(); currentProfileUser = null;
      try { localStorage.removeItem('majtamaiSeen'); } catch (e) {}
      await load(); renderLoginGate();
    } else if (act === 'toggleHideOnline') {
      const r = await api('/api/community/presence', { hideOnline: !(data.me && data.me.hideOnline) });
      if (data.me) data.me.hideOnline = Boolean(r.hideOnline);
      if (Array.isArray(r.onlineMembers)) data.onlineMembers = r.onlineMembers;
      toast(r.message || 'حُفظ وضع المخفي');
      await renderProfile();
    } else if (act === 'discPage') {
      discPage = Number(t.dataset.page) || 0;
      discPointerDown = false;
      paintDiscGrid(); startDiscRotation(true);
    } else if (act === 'hotPage') {
      hotPage = Number(t.dataset.page) || 0;
      hotPointerDown = false;
      paintHotGroups(); startHotRotation(true);
    } else if (act === 'openComm') {
      if ((voiceActive() || voice.joining) && (voice.commId || voice.joiningId) !== t.dataset.id) leaveVoice();
      currentRoom = null; watchBoxOpen = false;
      commTab = 'room';
      await renderComm(t.dataset.id);
    } else if (act === 'openChat') {
      if ((voiceActive() || voice.joining) && (voice.commId || voice.joiningId) !== (t.dataset.group || t.dataset.id)) leaveVoice();
      currentRoom = t.dataset.group || null; watchBoxOpen = false;
      commTab = 'room';
      await renderComm(t.dataset.id);
    } else if (act === 'openGroup') {
      if ((voiceActive() || voice.joining) && (voice.commId || voice.joiningId) !== (t.dataset.id || currentComm)) leaveVoice();
      currentRoom = t.dataset.id || null; watchBoxOpen = false;
      commTab = 'room';
      await renderComm(currentComm);
    } else if (act === 'backGroup') {
      leaveVoice();
      currentRoom = null; watchBoxOpen = false;
      commTab = 'groups';
      await renderComm(currentComm);
    } else if (act === 'createGroup') {
      const nameEl = document.getElementById('groupName');
      const gname = nameEl ? nameEl.value.trim() : '';
      const gicon = (document.getElementById('groupIcon') || {}).value || '💬';
      if (gname.length < 2) {
        toast('ضع اسم المجموعة 🌟');
        if (nameEl) nameEl.focus();
        return;
      }
      if (!data.me) { requireLoginUi(); return; }
      const gr = await api('/api/community/group-create', {
        commId: t.dataset.id, name: gname,
        icon: gicon,
        cover: pendingGroupCover || '',
      });
      pendingGroupCover = '';
      toast('✅ انفتح مجموعتك «' + gr.group.name + '»');
      currentRoom = gr.group.id; watchBoxOpen = false;
      commTab = 'room';
      await renderComm(t.dataset.id);
    } else if (act === 'deleteGroup') {
      if (!confirm(trText('متأكد تغلق مجموعة «' + (t.dataset.name || '') + '»؟ ما ينحذف نهائيًا، مالك المنصة يستطيع يرجّعه من قائمة المغلقات في ملفه.'))) return;
      await api('/api/community/group-delete', { id: t.dataset.id });
      if ((voice.commId || voice.joiningId) === t.dataset.id) leaveVoice();
      if (currentRoom === t.dataset.id) { currentRoom = null; }
      toast('🔒 تغلق القروب، ومالك المنصة يستطيع يرجّعه من ملفه.');
      commTab = 'groups';
      await renderComm(currentComm);
    } else if (act === 'shareApp') {
      await shareInvite('', '');
    } else if (act === 'shareComm') {
      await shareInvite(t.dataset.id, t.dataset.name || '', t.dataset.group || '');
    } else if (act === 'copyLink') {
      await copyInvite(t.dataset.id, t.dataset.group || '');
    } else if (act === 'notifsToggle') {
      notifsOpen = !notifsOpen;
      if (notifsOpen && data.notifUnread) {
        try { await api('/api/community/notifs-read', {}); } catch (e) {}
        await load();
      }
      renderDiscover();
    } else if (act === 'storyForm') {
      if (!data.me) { requireLoginUi(); return; }
      storyFormOpen = !storyFormOpen;
      if (storyFormOpen) storyImage = '';
      renderDiscover();
      const stEl = document.getElementById('storyText');
      if (stEl) stEl.focus();
    } else if (act === 'storyPublish') {
      const text = document.getElementById('storyText').value.trim();
      const icon = document.getElementById('storyIcon').value;
      if (!text && !storyImage) { toast('اكتب شيء بقصتك أو ضع صورة ⏳'); return; }
      const r = await api('/api/community/story', { text, icon, image: storyImage });
      data.stories = r.stories; storyImage = ''; storyFormOpen = false;
      toast('⏳ اننشرت قصتك، بتضل ٢٤ ساعة');
      await load(); renderDiscover();
    } else if (act === 'storyView') {
      const st = (data.stories || []).find((x) => x.id === t.dataset.id);
      if (st) openStoryViewer(st);
    } else if (act === 'storyClose') {
      closeStoryViewer();
    } else if (act === 'storyLike') {
      if (!data.me) { requireLoginUi(); return; }
      const r = await api('/api/community/story-like', { storyId: t.dataset.id });
      data.stories = r.stories;
      const st = (data.stories || []).find((x) => x.id === t.dataset.id);
      if (st) openStoryViewer(st);
      if (view === 'discover') renderDiscover();
    } else if (act === 'storyDelete') {
      if (!confirm(trText('متأكد تحذف هالقصة؟'))) return;
      const r = await api('/api/community/story-delete', { storyId: t.dataset.id });
      data.stories = r.stories;
      closeStoryViewer();
      toast('انحذفت القصة.');
      if (view === 'discover') renderDiscover();
    } else if (act === 'checkin') {
      if (!data.me) { requireLoginUi(); return; }
      const r = await api('/api/community/checkin', {});
      toast(r.already ? '✅ سجّلت حضورك اليوم أصلًا' : '🎁 أخذت نقاط الحضور، سلسلتك 🔥' + r.xp.streak);
      await load(); renderDiscover();
    } else if (act === 'coverDelete') {
      if (!confirm(trText('متأكد تشيل صورة الواجهة؟'))) return;
      await api(t.dataset.kind === 'group'
        ? '/api/community/group-cover' : '/api/community/cover',
        { id: t.dataset.id, cover: '' });
      toast('انشالت صورة الواجهة.');
      await renderComm(currentComm);
    } else if (act === 'editComm') {
      commTab = 'edit';
      await renderComm(t.dataset.id);
    } else if (act === 'saveEdit') {
      await api('/api/community/edit', { id: t.dataset.id,
        name: document.getElementById('editName').value.trim(),
        desc: document.getElementById('editDesc').value.trim(),
        welcome: document.getElementById('editWelcome').value.trim(),
        icon: document.getElementById('editIcon').value });
      toast('✅ انحفظ تعديل المجتمع');
      commTab = 'room';
      await renderComm(t.dataset.id);
    } else if (act === 'kickMember' || act === 'banMember') {
      const ban = act === 'banMember';
      if (!confirm(trText((ban ? 'حظر ' : 'طرد ') + t.dataset.user + ' من المجتمع؟'))) return;
      await api('/api/community/' + (ban ? 'ban' : 'kick'),
        { id: t.dataset.id, memberRef: t.dataset.ref, username: t.dataset.user });
      toast(ban ? '🚫 انحظر العضو' : 'انطرد العضو');
      if (t.dataset.profile) { await load(); await renderProfile(t.dataset.user); }
      else { commTab = 'members'; await renderComm(t.dataset.id); }
    } else if (act === 'unbanMember') {
      await api('/api/community/unban',
        { id: t.dataset.id, groupId: t.dataset.group || undefined, username: t.dataset.user });
      toast('🔓 انفك الحظر عن ' + t.dataset.user);
      commTab = 'members'; await renderComm(t.dataset.id);
    } else if (act === 'reportPost') {
      await api('/api/community/report', { commId: t.dataset.comm, kind: 'post',
        targetId: t.dataset.id, text: 'بلاغ عن منشور' });
      toast('🚩 وصل بلاغك للمالك، شكرًا');
    } else if (act === 'loadOlderChat') {
      await loadOlderChat(t.dataset.id);
    } else if (act === 'loadOlderDm') {
      await loadOlderDm();
    } else if (act === 'chatReact') {
      if (!data.me) { requireLoginUi(); return; }
      await api('/api/community/chat-react', { commId: t.dataset.id, messageId: t.dataset.msg });
      await refreshChat(t.dataset.id);
    } else if (act === 'scheduleEvent') {
      const titleEl = document.getElementById('eventTitle');
      const whenEl = document.getElementById('eventWhen');
      const title = titleEl ? titleEl.value.trim() : '';
      const startsAt = whenEl && whenEl.value ? new Date(whenEl.value).getTime() : 0;
      if (title.length < 2) { toast('اكتب عنوان الأمسية 🌙'); if (titleEl) titleEl.focus(); return; }
      if (!startsAt || startsAt <= Date.now()) { toast('اختر وقت أمسية جاي 🌙'); if (whenEl) whenEl.focus(); return; }
      const er = await api('/api/community/event',
        { commId: t.dataset.id, groupId: t.dataset.group || '', title, startsAt });
      data.events = er.events || data.events;
      toast(er.message || '🌙 انجدولت الأمسية');
      await renderComm(t.dataset.id);
    } else if (act === 'eventRemind') {
      if (!data.me) { requireLoginUi(); return; }
      const er = await api('/api/community/event-remind', { id: t.dataset.id });
      data.events = er.events || data.events;
      toast(er.message || '🔔');
      if (view === 'comm' && currentComm) await renderComm(currentComm, true);
      else renderDiscover();
    } else if (act === 'eventDelete') {
      if (!confirm('تحذف هالسهرة المجدولة؟')) return;
      const er = await api('/api/community/event-delete', { id: t.dataset.id });
      data.events = er.events || data.events;
      toast(er.message || 'انحذفت الأمسية');
      if (view === 'comm' && currentComm) await renderComm(currentComm, true);
      else renderDiscover();
    } else if (act === 'copyReferral') {
      try {
        await navigator.clipboard.writeText(t.dataset.url || '');
        toast('📋 انسخ رابط دعوتك، أرسله لأصحابك 🔗');
      } catch (e) { prompt('انسخ رابط دعوتك:', t.dataset.url || ''); }
    } else if (act === 'shareReferral') {
      const url = t.dataset.url || '';
      const text = 'تعال حاول مجتمعي 🌟 مجتمعات ودردشة وصوت وكاميرا، كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات، أنشئ حسابًا مجاني من رابطي وخذ ٢٠ عملة ترحيب:';
      try {
        if (navigator.share) await navigator.share({ title: 'مجتمعي 🌟', text, url });
        else {
          await navigator.clipboard.writeText(text + ' ' + url);
          toast('📋 انسخ رابط دعوتك، أرسله لأصحابك 🔗');
        }
      } catch (e) { /* المستخدم لغى المشاركة */ }
    } else if (act === 'translateMsg') {
      const msgId = t.dataset.msg;
      if (msgTranslations[msgId]) {
        delete msgTranslations[msgId];
      } else {
        t.disabled = true; t.textContent = '🌍  نترجم…';
        try {
          const tr = await api('/api/community/translate', { text: t.dataset.text || '', lang });
          msgTranslations[msgId] = tr.same ? 'الرسالة أصلًا بلغتك 🌍' : tr.translated;
        } catch (err) { toast(err.message); }
      }
      const curComm = commById(currentComm);
      if (curComm) await refreshChat(roomIdOf(curComm));
    } else if (act === 'toggleGroupHost') {
      const rr = await api('/api/community/group-host', { id: t.dataset.id,
        memberRef: t.dataset.ref, username: t.dataset.user });
      toast(rr.removed ? '✅ انشالت مضيفيته' : '🎉 أصبح مضيف المجموعة 🎤');
      commTab = 'members';
      await renderComm(currentComm);
    } else if (act === 'transferGroup') {
      if (!confirm('تأخذ المجموعة من «' + (t.dataset.from || 'صاحبه الحالي') + '» وتعطيه لـ«' + (t.dataset.user || '') + '» ويصير صاحبه ومضيفه، والصاحب القديم يصير عضو عادي؟')) return;
      await api('/api/community/group-transfer', { id: t.dataset.id,
        memberRef: t.dataset.ref, username: t.dataset.user });
      toast('🎤 أخذت المجموعة وأعطيته لـ«' + (t.dataset.user || '') + '»');
      commTab = 'members';
      await renderComm(currentComm);
    } else if (act === 'toggleGlobalMod') {
      const rr = await api('/api/community/global-mod', { memberRef: t.dataset.ref || '',
        username: t.dataset.user });
      toast(rr.removed ? '✅ انشال الإشراف العام عن «' + (t.dataset.user || '') + '»'
        : '🌐 أصبح «' + (t.dataset.user || '') + '» مشرف عام بكل المجتمعات والمجموعات 🎉');
      await load();
      if (view === 'comm' && currentComm) { commTab = 'members'; await renderComm(currentComm); }
      else if (view === 'profile') await renderProfile(currentProfileUser || undefined);
    } else if (act === 'toggleMod') {
      if (t.dataset.rank === 'owner' &&
          !confirm('تأخذ قيادة المجتمع من «' + (t.dataset.from || 'القائد الحالي') +
            '» وتعطيها لـ«' + (t.dataset.user || '') + '» ويصير القائد المالك، والقائد القديم يصير عضو عادي؟')) return;
      const rr = await api('/api/community/mod', { id: t.dataset.id, memberRef: t.dataset.ref,
        username: t.dataset.user, rank: t.dataset.rank || 'coordinator' });
      toast(rr.transferred ? (data.me && t.dataset.user === data.me.username
          ? '👑 أخذت المجتمع من «' + (rr.previousOwner || t.dataset.from || '') + '» وأصبح لك'
          : '👑 أخذت القيادة من «' + (rr.previousOwner || t.dataset.from || '') + '» وأعطيتها لـ«' + (t.dataset.user || '') + '»')
        : rr.removed ? '✅ انشالت الرتبة' : '🎉 أصبح ' + (rr.rankLabel || 'برتبة جديدة'));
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
      if (!data.me) { toast('سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تصوّت.'); return; }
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
      leaveVoice();
      currentRoom = null; watchBoxOpen = false;
      await load(); renderDiscover();
    } else if (act === 'tab') {
      commTab = t.dataset.tab;
      await renderComm(currentComm);
    } else if (act === 'join') {
      if (!data.me) { requireLoginUi(); return; }
      await api('/api/community/join', { id: t.dataset.id });
      toast('✅ انضممت للمجتمع');
      await renderComm(t.dataset.id);
    } else if (act === 'leave') {
      if (parentCommOf(voice.commId || voice.joiningId) &&
          parentCommOf(voice.commId || voice.joiningId).id === t.dataset.id) leaveVoice();
      await api('/api/community/leave', { id: t.dataset.id });
      toast('تركت المجتمع.');
      await renderComm(t.dataset.id);
    } else if (act === 'createComm') {
      if (!data.me) { requireLoginUi(); return; }
      const r = await api('/api/community/create', {
        name: document.getElementById('newName').value.trim(),
        desc: document.getElementById('newDesc').value.trim(),
        icon: document.getElementById('newIcon').value,
        cover: pendingCommCover || '',
      });
      pendingCommCover = '';
      toast('✅ أصبح مجتمعك جاهز');
      currentRoom = null; watchBoxOpen = false;
      commTab = 'room';
      await renderComm(r.community.id);
    } else if (act === 'restoreClosed') {
      const r = await api('/api/community/restore', { kind: t.dataset.kind, id: t.dataset.id });
      toast('🔓 عاد «' + (t.dataset.name || '') + '» مثل ما كان');
      await load(); renderProfile();
    } else if (act === 'deleteClosed') {
      if (!confirm(trText('متأكد تحذف «' + (t.dataset.name || '') + '» نهائيًا؟ هالمرة ما يرجع أبدًا.'))) return;
      await api('/api/community/closed-delete', { kind: t.dataset.kind, id: t.dataset.id });
      toast('🗑️ انحذف نهائيًا.');
      await load(); renderProfile();
    } else if (act === 'deleteComm') {
      if (!confirm(trText('متأكد تغلق هالمجتمع؟ ما ينحذف نهائيًا، مالك المنصة يستطيع يرجّعه من قائمة المغلقات في ملفه.'))) return;
      if (parentCommOf(voice.commId || voice.joiningId) &&
          parentCommOf(voice.commId || voice.joiningId).id === t.dataset.id) leaveVoice();
      await api('/api/community/delete', { id: t.dataset.id });
      toast('🔒 تغلق المجتمع، ومالك المنصة يستطيع يرجّعه من ملفه.');
      await load(); renderDiscover();
    } else if (act === 'publishHere') {
      await publishPost(t.dataset.id);
    } else if (act === 'publishPick') {
      await publishPost(document.getElementById('pubComm').value);
    } else if (act === 'videoGift') {
      if (!data.me) { toast('سجّل دخولك حتى ترسل هدية 🎁'); return; }
      const slide = t.closest('.videoSlide') || document.querySelector('.videoSlide');
      let panel = slide && slide.querySelector('.videoGiftPanel');
      if (panel) { panel.remove(); return; }
      panel = document.createElement('div'); panel.className = 'videoGiftPanel';
      const ownerFree = data.me && data.me.isOwner;
      panel.innerHTML = '<b>🎁 أرسل هدية إلى ' + esc(t.dataset.user) + (ownerFree ? ' مجانًا 👑' : ' · رصيدك ' + (data.balance || 0) + ' عملة') + '</b><button type="button" class="closeX" data-act="closeLiveGifts" aria-label="إغلاق">✖</button></div><div class="giftGrid">' +
        (data.gifts || []).map((g) => '<button type="button" class="giftBtn" data-act="sendVideoGift" data-comm="' + t.dataset.comm + '" data-user="' + esc(t.dataset.user) + '" data-gift="' + g.id + '"><span class="giftIcon">' + (g.animated ? giftSvg(g.animated, 'vid-' + g.id) : g.icon) + '</span><span class="giftName">' + esc(g.name) + '</span><span class="giftCost">' + (ownerFree ? 'مجانًا' : g.cost + ' عملة') + '</span></button>').join('') + '</div>';
      if (slide) slide.appendChild(panel);
    } else if (act === 'sendVideoGift') {
      try { giftAudio(); } catch (e) {}
      const r = await api('/api/community/gift', { commId: t.dataset.comm, giftId: t.dataset.gift, toUsername: t.dataset.user });
      data.balance = r.balance; toast(r.message || 'انبعتت الهدية 🎁');
      if (r.gift && r.gift.animated) playGiftAnimation(r.gift, data.me ? data.me.username : '', r.toUsername || t.dataset.user);
      const panel = t.closest('.videoGiftPanel'); if (panel) panel.remove();
    } else if (act === 'videoTab') {
      const tab = t.dataset.tab;
      document.querySelectorAll('.videoTop button').forEach((b) => b.classList.toggle('on', b === t));
      if (tab === 'live') {
        let panel = document.getElementById('livePanel');
        if (!panel) { panel = document.createElement('div'); panel.id = 'livePanel'; panel.className = 'livePanel';
          panel.innerHTML = '<video id="liveVideo" autoplay playsinline muted></video><div class="liveTop"><b>🔴 لايف مباشر</b><span id="liveCamStatus">📷</span><button type="button" class="closeX" data-act="endLive">✖</button></div>' +
            '<div class="liveTools"><button type="button" data-act="liveFlip">🔄<small>قلب</small></button><button type="button" data-act="liveBeauty">🪄<small>التحسين</small></button><button type="button" data-act="liveEffects">✨<small>المؤثرات</small></button><button type="button" data-act="liveSettings">⚙️<small>الإعدادات</small></button><button type="button" data-act="liveBoards">🗂️<small>لوحات</small></button></div>' +
            '<div class="liveTitleRow"><input id="liveTitle" placeholder="إضافة عنوان"><button type="button" data-act="liveGoal">🎯 هدف البث</button></div>' +
            '<div class="liveBtns"><button type="button" class="btn liveStart" data-act="startLive">بدء بث مباشر</button>' +
            '<button type="button" class="btn red" data-act="endLive">⏹️ إنهاء</button></div>' +
            '<div id="liveComments" class="liveComments"></div>' +
            '<div class="row"><input id="liveText" class="growInput" placeholder="اكتب تعليق باللايف"><button class="sendBtn" data-act="liveComment">إرسال</button></div>' +
            '<div class="liveBottom"><button type="button" data-act="liveGuest">👥</button><button type="button" data-act="guestCam">📹</button><button type="button" data-act="liveGift">🎁</button><button type="button" data-act="liveHeart">❤️</button><button type="button" data-act="shareVideo" data-comm="" data-user="">↗️</button></div>';
          const top = document.querySelector('.videoTop'); if (top) top.after(panel); }
        document.querySelectorAll('video').forEach((v) => { if (v.id !== 'liveVideo') { try { v.pause(); v.muted = true; } catch (e) {} } });
        panel.scrollIntoView({ behavior: 'smooth' });
        const sb = panel.querySelector('[data-act="startLive"]'); if (sb) sb.click();
      } else if (tab === 'comm') {
        const el = document.querySelector('.helpFirst, .commGrid, h2');
        const heads = [...document.querySelectorAll('h2')];
        const target = heads.find((h) => /مجموعات|مجتمعات/.test(h.textContent)) || el;
        if (target) target.scrollIntoView({ behavior: 'smooth' });
        toast(tab === 'live' ? '🔴 هاي المجموعات النشطة، ادخل وافتح مايك وكاميرا' : 'المجتمعات تحت 👇');
      } else if (tab === 'following') toast('أتابعه: فيديوهات الناس يلي تتابعهم تبين هون');
      else if (tab === 'search') {
        let box = document.getElementById('videoSearchBox');
        if (!box) { box = document.createElement('div'); box.id = 'videoSearchBox'; box.className = 'videoSearchBox';
          box.innerHTML = '<input id="videoSearchInput" placeholder="ابحث عن فيديو أو شخص أو مجتمع"><div id="videoSearchRes"></div>';
          const top = document.querySelector('.videoTop'); if (top) top.after(box);
          const inp = box.querySelector('input');
          inp.addEventListener('input', () => {
            const q = inp.value.trim().toLowerCase(); const res = box.querySelector('#videoSearchRes');
            if (!q) { res.innerHTML = ''; return; }
            const vids = (data.posts || []).filter((x) => x.video && ((x.title||'') + ' ' + x.author).toLowerCase().includes(q));
            const comms = (data.communities || []).filter((c) => (c.name||'').toLowerCase().includes(q));
            res.innerHTML = vids.map((x) => '<button type="button" data-act="videoTab" data-tab="foryou">🎬 ' + esc(x.title || 'فيديو') + ' · ' + esc(x.author) + '</button>').join('') +
              comms.map((c) => '<button type="button" data-act="openComm" data-id="' + c.id + '">' + esc(c.icon || '🌟') + ' ' + esc(c.name) + '</button>').join('') ||
              '<p>ما لقينا شي بهالاسم</p>';
          });
        }
        box.scrollIntoView({ behavior: 'smooth' });
        const inp2 = box.querySelector('input'); if (inp2) inp2.focus();
      }
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (act === 'openLiveCam' || act === 'startLive') {
      document.querySelectorAll('video').forEach((v) => { if (v.id !== 'liveVideo' && v.id !== 'guestVideo') { try { v.pause(); v.muted = true; } catch (e) {} } });
      const st = document.getElementById('liveCamStatus');
      if (st) st.textContent = '📷 عم أفتح الكاميرا...';
      let stream = null; let lastErr = null;
      for (const cons of [{ video: { facingMode: 'user' }, audio: true }, { video: true, audio: true }, { video: true, audio: false }]) {
        try { stream = await navigator.mediaDevices.getUserMedia(cons); break; } catch (e) { lastErr = e; }
      }
      if (!stream) { if (st) st.textContent = '⚠️ الكاميرا ما فتحت: اسمح بالكاميرا من إعدادات المتصفح ثم اضغط الزر مرة ثانية'; toast('اسمح بالكاميرا والمايك حتى تبدأ اللايف'); return; }
      window.__liveStream = stream; const v = document.getElementById('liveVideo');
      if (v) { v.srcObject = stream; v.muted = true; try { await v.play(); } catch (e) {} }
      if (st) st.textContent = '✅ الكاميرا شغالة'; const lp = document.getElementById('livePanel'); if (lp) lp.classList.add('liveOn');
      toast('🔴 اللايف بدأ');
    } else if (act === 'liveFlip') {
      const want = window.__liveFacing === 'environment' ? 'user' : 'environment';
      const st = document.getElementById('liveCamStatus'); if (st) st.textContent = '📷 عم أبدّل الكاميرا...';
      if (window.__liveStream) { window.__liveStream.getTracks().forEach((x) => x.stop()); window.__liveStream = null; }
      const v0 = document.getElementById('liveVideo'); if (v0) v0.srcObject = null;
      await new Promise((r) => setTimeout(r, 350));
      let stream = null;
      for (const cons of [{ video: { facingMode: want }, audio: true }, { video: { facingMode: want }, audio: false }, { video: true, audio: true }, { video: true, audio: false }]) {
        try { stream = await navigator.mediaDevices.getUserMedia(cons); break; } catch (e) {}
      }
      if (!stream) { if (st) st.textContent = '⚠️ الكاميرا وقفت، اضغط ابدأ اللايف ترجع تشتغل'; toast('اضغط ابدأ اللايف ترجع الكاميرا'); return; }
      window.__liveFacing = want; window.__liveStream = stream;
      const v = document.getElementById('liveVideo'); if (v) { v.srcObject = stream; v.muted = true; try { await v.play(); } catch (e) {} }
      if (st) st.textContent = want === 'environment' ? '✅ الكاميرا الخلفية شغالة' : '✅ الكاميرا الأمامية شغالة';
      toast(want === 'environment' ? '📷 الكاميرا الخلفية' : '🤳 الكاميرا الأمامية');
    } else if (act === 'guestCam') {
      try { const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: true });
        let gv = document.getElementById('guestVideo');
        if (!gv) { gv = document.createElement('video'); gv.id = 'guestVideo'; gv.className = 'guestVideo'; gv.autoplay = true; gv.playsInline = true; gv.muted = true;
          const panel = document.getElementById('livePanel'); if (panel) panel.appendChild(gv); }
        gv.srcObject = stream; window.__guestStream = stream; toast('📹 كاميرتك فتحت كضيف Guest');
      } catch (e) { toast('اسمح بالكاميرا حتى تفتح كضيف'); }
    } else if (act === 'closeLiveGifts') {
      const gp = document.getElementById('liveGiftPanel'); if (gp) gp.remove();
      document.querySelectorAll('.videoGiftPanel').forEach((x) => x.remove());
    } else if (act === 'liveBeauty') {
      const v = document.getElementById('liveVideo'); const on = v && v.dataset.beauty !== '1';
      if (v) { v.dataset.beauty = on ? '1' : '0'; v.style.filter = on ? 'brightness(1.15) contrast(1.05) saturate(1.2)' : ''; }
      toast(on ? '🪄 التحسين اشتغل' : 'التحسين طفى');
    } else if (act === 'liveEffects') {
      let fx = document.getElementById('liveFx');
      if (fx) { fx.remove(); toast('المؤثرات طفت'); return; }
      fx = document.createElement('div'); fx.id = 'liveFx'; fx.className = 'liveFx'; fx.textContent = '✨ 💫 ⭐ ✨ 💫 ⭐ ✨';
      const panel = document.getElementById('livePanel'); if (panel) panel.appendChild(fx); toast('✨ المؤثرات اشتغلت');
    } else if (act === 'liveSettings' || act === 'liveBoards' || act === 'liveGoal') {
      let box = document.getElementById('liveOptPanel'); if (box) box.remove();
      box = document.createElement('div'); box.id = 'liveOptPanel'; box.className = 'liveOptPanel';
      if (act === 'liveSettings') box.innerHTML = '<b>⚙️ إعدادات اللايف</b><button type="button" data-act="liveBeauty">🪄 التحسين</button><button type="button" data-act="liveEffects">✨ المؤثرات</button><button type="button" data-act="liveFlip">🔄 قلب الكاميرا</button><button type="button" data-act="liveOptClose">✖ إغلاق</button>';
      else if (act === 'liveBoards') box.innerHTML = '<b>🗂️ لوحات البث</b><button type="button" data-act="liveBoardPick" data-text="أهلًا بالجميع ❤️">أهلًا بالجميع ❤️</button><button type="button" data-act="liveBoardPick" data-text="ادعموني بالقلوب والهدايا 🎁">ادعموني بالقلوب والهدايا 🎁</button><button type="button" data-act="liveBoardPick" data-text="بث مباشر الآن 🔴">بث مباشر الآن 🔴</button><button type="button" data-act="liveOptClose">✖ إغلاق</button>';
      else box.innerHTML = '<b>🎯 هدف البث</b><input id="liveGoalInput" type="number" min="10" value="' + (window.__liveGoal || localStorage.getItem('liveGoal') || 100) + '"><span>قلب</span><button type="button" data-act="liveGoalSave">حفظ الهدف</button><button type="button" data-act="liveOptClose">✖ إغلاق</button>';
      const panel = document.getElementById('livePanel'); if (panel) panel.appendChild(box);
    } else if (act === 'liveOptClose') { const b = document.getElementById('liveOptPanel'); if (b) b.remove();
    } else if (act === 'liveBoardPick') { const titleEl = document.getElementById('liveTitle'); if (titleEl) titleEl.value = t.dataset.text || ''; const b = document.getElementById('liveOptPanel'); if (b) b.remove(); toast('🗂️ انحطت اللوحة عنوان للبث');
    } else if (act === 'liveGoalSave') { const i = document.getElementById('liveGoalInput'); window.__liveGoal = (i && i.value) || 100; try { localStorage.setItem('liveGoal', window.__liveGoal); } catch (e) {} toast('🎯 هدف البث: ' + window.__liveGoal + ' قلب'); const b = document.getElementById('liveOptPanel'); if (b) b.remove();
    } else if (act === 'liveGift') {
      let gp = document.getElementById('liveGiftPanel');
      if (gp) { gp.remove(); return; }
      gp = document.createElement('div'); gp.id = 'liveGiftPanel'; gp.className = 'videoGiftPanel';
      const ownerFree = data.me && data.me.isOwner;
      gp.innerHTML = '<div class="panelHead"><b>🎁 هدايا اللايف' + (ownerFree ? ' مجانًا 👑' : ' · رصيدك ' + (data.balance || 0)) + '</b><button type="button" class="closeX" data-act="closeLiveGifts" aria-label="إغلاق">✖</button></div><div class="giftGrid">' +
        (data.gifts || []).map((g) => '<button type="button" class="giftBtn" data-act="sendLiveGift" data-gift="' + g.id + '"><span class="giftIcon">' + (g.animated ? giftSvg(g.animated, 'live-' + g.id) : g.icon) + '</span><span class="giftName">' + esc(g.name) + '</span><span class="giftCost">' + (ownerFree ? 'مجانًا' : g.cost) + '</span></button>').join('') + '</div>';
      const panel = document.getElementById('livePanel'); if (panel) panel.appendChild(gp);
    } else if (act === 'sendLiveGift') {
      const c = document.getElementById('liveComments');
      const g = (data.gifts || []).find((x) => x.id === t.dataset.gift);
      try { giftAudio(); } catch (e) {}
      if (g && g.animated) playGiftAnimation(g, data.me ? data.me.username : '', 'اللايف');
      if (c) c.innerHTML += '<p>🎁 ' + esc(g ? g.name : 'هدية') + '</p>';
      toast('انبعتت الهدية باللايف 🎁');
    } else if (act === 'liveGuest') {
      toast('👥 دعوة ضيف: ابعتله رابط البرنامج وقلّه ادخل اللايف واضغط Guest');
      try { await navigator.clipboard.writeText(location.origin + '/videos.html?v=131'); toast('اننسخ رابط اللايف 📤 ابعته للضيف'); } catch (e) {}
      const c = document.getElementById('liveComments'); if (c) c.innerHTML += '<p>👥 بانتظار ضيف ينضم…</p>';
    } else if (act === 'liveHeart') {
      const c = document.getElementById('liveComments'); if (c) c.innerHTML += '<p>❤️</p>';
    } else if (act === 'liveComment') {
      const inp = document.getElementById('liveText'); const c = document.getElementById('liveComments');
      if (inp && inp.value.trim() && c) { c.innerHTML += '<p><b>' + esc(data.me ? data.me.username : 'أنت') + '</b> ' + esc(inp.value.trim()) + '</p>'; inp.value = ''; }
    } else if (act === 'endLive') {
      if (window.__liveStream) window.__liveStream.getTracks().forEach((x) => x.stop());
      const panel = document.getElementById('livePanel'); if (panel) panel.remove(); toast('انتهى اللايف');
    } else if (act === 'useSound') {
      const slide = t.closest('.videoSlide'); const orig = slide && slide.querySelector('video');
      let panel = document.getElementById('useSoundPanel');
      if (!panel) { panel = document.createElement('div'); panel.id = 'useSoundPanel'; panel.className = 'livePanel';
        panel.innerHTML = '<b>🎵 استخدم هذا الصوت</b><p>افتح الكاميرا وصوّر، والصوت يشتغل وينحط على فيديوك مثل التيك توك</p><video id="useSoundVideo" autoplay playsinline muted></video>' +
          '<div class="liveBtns"><button type="button" class="btn green" data-act="useSoundStart">📹 افتح الكاميرا وسجّل</button>' +
          '<button type="button" class="btn red" data-act="useSoundStop">⏹️ وقّف وانشر</button></div>';
        if (slide) slide.after(panel); else app.prepend(panel); }
      window.__useSoundOrig = orig; panel.scrollIntoView({ behavior: 'smooth' });
    } else if (act === 'useSoundStart') {
      try { const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        window.__useSoundStream = stream; const v = document.getElementById('useSoundVideo'); if (v) v.srcObject = stream;
        if (window.__useSoundOrig) { window.__useSoundOrig.currentTime = 0; window.__useSoundOrig.muted = false; window.__useSoundOrig.play().catch(() => {}); }
        const rec = new MediaRecorder(stream); const chunks = []; window.__useSoundRec = rec;
        rec.ondataavailable = (e) => chunks.push(e.data);
        rec.onstop = () => { stream.getTracks().forEach((x) => x.stop());
          const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
          const reader = new FileReader();
          reader.onload = () => { window.__pendingVideo = reader.result; toast('🎵 انحط الصوت على فيديوك، انشره هسا'); renderPublish(); };
          reader.readAsDataURL(blob); };
        rec.start(); toast('🔴 عم تسجّل بالكاميرا والصوت شغال');
      } catch (e) { toast('اسمح بالكاميرا والمايك حتى تصوّر بالصوت'); }
    } else if (act === 'useSoundStop') {
      if (window.__useSoundRec && window.__useSoundRec.state === 'recording') window.__useSoundRec.stop();
      if (window.__useSoundOrig) window.__useSoundOrig.pause();
    } else if (act === 'videoSave') {
      let saved = []; try { saved = JSON.parse(localStorage.getItem('mujtamaaiSaved') || '[]'); } catch (e) {}
      const i = saved.indexOf(t.dataset.id);
      if (i >= 0) { saved.splice(i, 1); toast('شلت الحفظ'); } else { saved.push(t.dataset.id); toast('انحفظ الفيديو 🔖'); }
      try { localStorage.setItem('mujtamaaiSaved', JSON.stringify(saved)); } catch (e) {}
    } else if (act === 'videoSound') {
      const slide = t.closest('.videoSlide'); const v = slide && slide.querySelector('video');
      if (v) { v.muted = !v.muted; v.dataset.sound = v.muted ? '0' : '1'; if (!v.muted) v.play().catch(() => {});
        t.querySelector('span').textContent = v.muted ? '🔇' : '🔊'; }
    } else if (act === 'shareVideo') {
      const url = location.origin + '/videos.html?v=136';
      const text = 'شاهد هذا الفيديو في مجتمعي 🌟';
      let sp = document.getElementById('sharePanel');
      if (!sp) { sp = document.createElement('div'); sp.id = 'sharePanel'; sp.className = 'livePanel';
        sp.innerHTML = '<b>📤 شارك الفيديو</b><input id="shareUrl" readonly value="' + url + '"><button type="button" class="btn green" data-act="copyShare">انسخ الرابط</button>';
        const slide2 = t.closest('.videoSlide'); if (slide2) slide2.after(sp); else app.prepend(sp); }
      sp.scrollIntoView({ behavior: 'smooth' });
      try { if (navigator.share) { await navigator.share({ title: 'مجتمعي 🌟', text, url }); toast('تمت المشاركة 📤'); }
        else { await navigator.clipboard.writeText(url); toast('تم نسخ الرابط 📤'); } }
      catch (e) { try { await navigator.clipboard.writeText(url); toast('تم نسخ الرابط 📤 ' + url); }
        catch (e2) { window.prompt('انسخ رابط الفيديو', url); } }
    } else if (act === 'copyShare') {
      const inp = document.getElementById('shareUrl');
      if (inp) { inp.select(); try { await navigator.clipboard.writeText(inp.value); toast('تم نسخ الرابط 📤'); } catch (e) { document.execCommand('copy'); toast('تم نسخ الرابط 📤'); } }
    } else if (act === 'like') {
      if (!data.me) { toast('سجّل دخولك أو أنشئ حسابًا مجاني من الأعلى حتى تحط إعجاب.'); return; }
      const y = window.scrollY;
      await api('/api/community/like', { postId: t.dataset.id });
      await refreshAndRender();
      window.scrollTo(0, y);
    } else if (act === 'toggleComments') {
      const y = window.scrollY;
      openComments[t.dataset.id] = !openComments[t.dataset.id];
      await refreshAndRender();
      window.scrollTo(0, y);
    } else if (act === 'comment') {
      const input = document.getElementById('comment-' + t.dataset.id);
      const text = input.value.trim();
      if (!text) { toast('اكتب تعليقك.'); return; }
      await api('/api/community/comment', { postId: t.dataset.id, text });
      openComments[t.dataset.id] = true;
      const y = window.scrollY;
      await refreshAndRender();
      window.scrollTo(0, y);
    } else if (act === 'deletePost') {
      if (!confirm(trText('متأكد تحذف هالمنشور؟'))) return;
      await api('/api/community/delete-post', { postId: t.dataset.id });
      toast('انحذف المنشور.');
      await refreshAndRender();
    } else if (act === 'pinPost') {
      await api('/api/community/pin-post', { postId: t.dataset.id });
      await refreshAndRender();
    } else if (act === 'voiceJoin') {
      await joinVoice(t.dataset.id);
    } else if (act === 'voiceLeave') {
      leaveVoice();
      toast('طلعت من المحادثة الصوتية.');
    } else if (act === 'voiceMute') {
      toggleVoiceMute();
    } else if (act === 'micApprove') {
      voiceSend({ type: 'voiceMicApprove', peerId: t.dataset.id });
    } else if (act === 'micReject') {
      voiceSend({ type: 'voiceMicReject', peerId: t.dataset.id });
    } else if (act === 'micRevoke') {
      voiceSend({ type: 'voiceMicRevoke', peerId: t.dataset.id });
    } else if (act === 'modMute') {
      voiceSend({ type: 'voiceModMute', peerId: t.dataset.id });
    } else if (act === 'modUnmute') {
      voiceSend({ type: 'voiceModUnmute', peerId: t.dataset.id });
    } else if (act === 'modKick') {
      if (!confirm(trText('تطرد ' + (t.dataset.name || '') + ' من الصوت؟'))) return;
      voiceSend({ type: 'voiceModKick', peerId: t.dataset.id });
    } else if (act === 'modBan') {
      if (!confirm(trText('تحظر ' + (t.dataset.name || '') + '؟ ما يستطيع يرجع.'))) return;
      voiceSend({ type: 'voiceModBan', peerId: t.dataset.id });
    } else if (act === 'voiceCamera') {
      await toggleVoiceCamera();
    } else if (act === 'voiceJoinCam') {
      if (voiceActive() && voice.commId === t.dataset.id) await toggleVoiceCamera();
      else await joinVoice(t.dataset.id, true);
    } else if (act === 'watchBox') {
      const cw = parentCommOf(t.dataset.id);
      if (watch.active) {
        const slotEl = document.getElementById('watchSlot');
        if (slotEl) slotEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (cw && !canWatchControl(cw) && !watch.canControl) {
        toast('🎬 تشغيل الفيديو للقادة والمنسقين ومضيف المجموعة فقط');
      } else {
        watchBoxOpen = !watchBoxOpen;
        if (watchBoxOpen) { giftBoxOpen = false; stickerBoxOpen = false; watchSearch.wantFocus = true; }
        else watchSearchReset();
        if (cw) { paintWatch(cw); paintComposer(cw); }
      }
    } else if (act === 'nearbyOn') {
      await enableNearby();
    } else if (act === 'nearbyOff') {
      await disableNearby();
    } else if (act === 'nearbyFollow') {
      await api('/api/community/follow', { username: t.dataset.user });
      const person = nearbyState.people.find((p) => p.username === t.dataset.user);
      if (person) person.followedByMe = !person.followedByMe;
      toast(person && person.followedByMe ? '✅ صرت تتابع ' + t.dataset.user : 'لغيت المتابعة');
      renderDiscover();
    } else if (act === 'installApp') {
      await installApp();
    } else if (act === 'closeInstall') {
      const box = document.getElementById('installSteps');
      if (box) box.hidden = true;
    } else if (act === 'watchSearch') {
      if (!data.me) { requireLoginUi(); return; }
      const searchEl = document.getElementById('watchSearch');
      const q = searchEl ? searchEl.value.trim() : '';
      if (!q) { toast('اكتب اسم الأغنية أو أي شيء تريده 🎬'); if (searchEl) searchEl.focus(); return; }
      const c1 = parentCommOf(t.dataset.id);
      // إذا لصق رابط يوتيوب بنفس الخانة يعمل فورًا، بلا بحث
      const pasted = q.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
      if (pasted) {
        bgPlayback.userPaused = false; bgSetAudioSession(); bgStartKeepAlive();
        await api('/api/community/watch/start', { commId: t.dataset.id, url: q });
        watchBoxOpen = false; watchSearchReset();
        toast('🎬 بدأت المشاهدة، الكل يرى معك');
        if (c1) await refreshWatch(c1, true);
        return;
      }
      watchSearch.q = q; watchSearch.busy = true;
      watchSearch.results = null; watchSearch.error = '';
      if (searchEl) searchEl.blur();
      if (c1) paintWatch(c1);
      try {
        const r = await api('/api/community/watch/search', { commId: t.dataset.id, q });
        watchSearch.results = r.results || [];
      } catch (err) {
        watchSearch.error = err.message || 'البحث ما اعمل الآن 🎬';
      }
      watchSearch.busy = false;
      if (c1 && watchBoxOpen && !watch.active) paintWatch(c1);
    } else if (act === 'watchRetry' || act === 'watchSuggest') {
      if (!data.me) { requireLoginUi(); return; }
      if (watch.active) {
        try { await api('/api/community/watch/stop', { commId: t.dataset.id }); }
        catch (err) { toast('القادة والمنسقون والمضيف فقط يقدروا يبدّلوا الفيديو 🎬'); return; }
        watch.active = false; watch.videoId = null; watch.embedErrorFor = null;
      }
      const cRetry = parentCommOf(t.dataset.id);
      if (act === 'watchSuggest') {
        bgPlayback.userPaused = false; bgSetAudioSession(); bgStartKeepAlive();
        await api('/api/community/watch/start',
          { commId: t.dataset.id, url: 'https://youtu.be/' + t.dataset.vid,
            title: t.dataset.title || '', channel: t.dataset.channel || '',
            duration: t.dataset.duration || '' });
        watchBoxOpen = false; watchSearchReset();
        toast('🎬 بدأت المشاهدة، الكل يرى معك');
        if (cRetry) await refreshWatch(cRetry, true);
      } else {
        watchBoxOpen = true; watchSearchReset(); watchSearch.wantFocus = true;
        watch.paintedKey = '';
        if (cRetry) { paintWatch(cRetry); paintComposer(cRetry); }
      }
    } else if (act === 'watchToggle') {
      bgPlayback.userPaused = false;
      await api('/api/community/watch/control',
        { commId: t.dataset.id, action: watch.playing ? 'pause' : 'play' });
      const c2 = parentCommOf(t.dataset.id); if (c2) await refreshWatch(c2);
    } else if (act === 'watchSeek') {
      await api('/api/community/watch/control',
        { commId: t.dataset.id, action: 'seek', delta: Number(t.dataset.delta) || 0 });
      const c3 = parentCommOf(t.dataset.id); if (c3) await refreshWatch(c3);
    } else if (act === 'watchStop') {
      await api('/api/community/watch/stop', { commId: t.dataset.id });
      watch.active = false; watch.videoId = null; watch.embedErrorFor = null;
      watch.title = ''; watch.channel = ''; watch.thumb = ''; watch.durationSec = 0;
      watch.paintedKey = ''; watch.serverPlaying = null; watchBoxOpen = false;
      updateBackgroundPlayback();
      toast('انغلقت المشاهدة 🎬');
      const c4 = parentCommOf(t.dataset.id);
      if (c4) { paintWatch(c4); paintComposer(c4); await refreshWatch(c4, true); }
    } else if (act === 'sendChat') {
      await sendChat(t.dataset.id);
    } else if (act === 'profile') {
      clearInterval(chatTimer);
      leaveVoice();
      await renderProfile(t.dataset.user);
    } else if (act === 'giftBox') {
      giftBoxOpen = !giftBoxOpen;
      if (giftBoxOpen) { stickerBoxOpen = false; watchBoxOpen = false; }
      const cg = parentCommOf(t.dataset.id);
      if (cg) { paintComposer(cg); if (giftBoxOpen) refreshGiftRecipients(cg); }
    } else if (act === 'sendGift') {
      const toEl = document.getElementById('giftTo');
      const toUsername = toEl ? toEl.value : '';
      if (!toUsername) { toast('اختر شخصًا تهديه 🎁'); return; }
      giftAudio(); // لمسة الدعم تفتح الصوت حتى يسمع هدية الألعاب النارية
      giftBoxOpen = false; // لائحة الدعم تذهب فورًا فقط يدعم، حتى يرى الهدية على الشاشة
      const cg0 = parentCommOf(t.dataset.id);
      if (cg0) paintComposer(cg0);
      let r;
      try {
        r = await api('/api/community/gift',
          { commId: t.dataset.id, giftId: t.dataset.gift, toUsername });
      } catch (err) {
        giftBoxOpen = true; // فشل الدعم: ترجع اللائحة حتى يجرّب آخر
        if (cg0) paintComposer(cg0);
        toast(err.message || 'الهدية ما انبعتت، حاول آخر 🎁');
        return;
      }
      data.balance = r.balance;
      toast(r.message);
      if (r.messageId) seenGiftFx.add(r.messageId);
      if (r.gift && r.gift.animated) {
        playGiftAnimation(r.gift, data.me ? data.me.username : '', r.toUsername || toUsername);
      }
      const cg2 = parentCommOf(t.dataset.id);
      if (cg2) { paintComposer(cg2); await refreshChat(t.dataset.id); }
    } else if (act === 'changeHandle') {
      const input = document.getElementById('handleInput');
      const handle = input ? input.value.trim() : '';
      if (!handle) { toast('اكتب اسم مستخدم مثل gjkl509'); return; }
      const r = await api('/api/community/handle', { handle });
      toast(r.message);
      await load(); await renderProfile();
    } else if (act === 'giveFrame') {
      const r = await api('/api/community/frame',
        { frameId: t.dataset.frame, action: 'give', toUsername: t.dataset.user });
      toast(r.message);
      await load(); await renderProfile(t.dataset.user);
    } else if (act === 'giveBubble') {
      const r = await api('/api/community/bubble',
        { bubbleId: t.dataset.bubble, action: 'give', toUsername: t.dataset.user });
      toast(r.message);
      await load(); await renderProfile(t.dataset.user);
    } else if (act === 'giftTab') {
      giftTab = t.dataset.tab || 'gifts';
      const cg = commById(currentComm);
      if (cg) paintGiftBox(cg);
    } else if (act === 'dmGiftTab') {
      dmGiftTab = t.dataset.tab || 'gifts';
      paintDmGiftBox();
    } else if (act === 'stickerBox') {
      giftBoxOpen = true; giftTab = 'stickers'; watchBoxOpen = false;
      const cg = parentCommOf(t.dataset.id) || commById(currentComm);
      if (cg) paintComposer(cg);
    } else if (act === 'dmGiftBox') {
      dmGiftBoxOpen = !dmGiftBoxOpen;
      if (dmGiftBoxOpen) dmStickerBoxOpen = false;
      paintDmGiftBox();
    } else if (act === 'sendDmGift') {
      giftAudio();
      dmGiftBoxOpen = false; paintDmGiftBox();
      let r;
      try {
        r = await api('/api/community/dm-gift', { threadId: currentDm, giftId: t.dataset.gift });
      } catch (err) {
        dmGiftBoxOpen = true; paintDmGiftBox();
        toast(err.message || 'الهدية ما انبعتت، حاول آخر 🎁');
        return;
      }
      data.balance = r.balance;
      toast(r.message);
      if (r.gift && r.gift.animated) {
        playGiftAnimation(r.gift, data.me ? data.me.username : '', r.toUsername || '');
      }
      await refreshDm();
    } else if (act === 'sendCoins') {
      const source = t.dataset.source || 'profile';
      const inputId = source === 'panel' ? 'giftCoinsAmount'
        : source === 'dm' ? 'dmCoinsAmount' : 'profileCoinsAmount';
      const inp = document.getElementById(inputId);
      const amount = Math.floor(Number(inp ? inp.value : 0));
      let toUsername = t.dataset.user || '';
      if (source === 'panel') {
        const toEl = document.getElementById('giftTo');
        toUsername = toEl ? toEl.value : '';
      }
      if (!amount || amount < 1) { toast('اكتب كم عملة تريد ترسل 🪙'); return; }
      if (source !== 'dm' && !toUsername) { toast('اختر شخصًا تبعثله عملات 🪙'); return; }
      const ownerFree = Boolean(data.me && data.me.isOwner);
      if (!confirm(trText(ownerFree
        ? 'تعطي ' + amount + ' عملة' + (toUsername ? ' لـ' + toUsername : '') + '؟'
        : 'ترسل ' + amount + ' عملة من رصيدك (' + (data.balance || 0) + ')' +
          (toUsername ? ' لـ' + toUsername : '') + '؟'))) return;
      const r = await api('/api/community/send-coins',
        source === 'dm' ? { threadId: currentDm, amount } : { toUsername, amount });
      if (!ownerFree) data.balance = r.balance;
      toast(r.message);
      if (inp) inp.value = '';
      if (source === 'panel') { const cg = parentCommOf(currentRoom) || commById(currentComm); if (cg) paintGiftBox(cg); }
      if (source === 'dm') paintDmGiftBox();
      if (source === 'profile') await renderProfile(toUsername);
    } else if (act === 'dmStickerBox') {
      dmGiftBoxOpen = true; dmGiftTab = 'stickers';
      paintDmGiftBox();
    } else if (act === 'sendSticker') {
      await api('/api/community/chat', { commId: t.dataset.id, stickerId: t.dataset.sticker });
      stickerBoxOpen = false; giftBoxOpen = false;
      const cg = parentCommOf(t.dataset.id) || commById(currentComm);
      if (cg) paintComposer(cg);
      await refreshChat(t.dataset.id);
    } else if (act === 'sendStickerDm') {
      await api('/api/community/dm', { threadId: currentDm, stickerId: t.dataset.sticker });
      dmStickerBoxOpen = false; dmGiftBoxOpen = false;
      paintDmGiftBox();
      await refreshDm();
    } else if (act === 'buySticker') {
      const st = (data.stickers || []).find((x) => x.id === t.dataset.sticker);
      if (st && !(data.me && data.me.isOwner) &&
          !confirm(trText('تشتري ملصق ' + st.icon + ' ' + st.name + ' بـ' + st.cost + ' عملة؟ رصيدك ' + (data.balance || 0) + '.'))) return;
      const r = await api('/api/community/sticker', { action: 'buy', stickerId: t.dataset.sticker });
      data.balance = r.balance;
      toast(r.message);
      await load();
      if (view === 'profile') await renderProfile();
      else if (view === 'dm') paintDmGiftBox();
      else { const cg = commById(currentComm); if (cg) paintComposer(cg); }
    } else if (act === 'buyStickerMaker') {
      const cost = data.stickerMakerCost || 300;
      if (!(data.me && data.me.isOwner) &&
          !confirm(trText('تشتري ميزة صناعة الملصقات بـ' + cost + ' عملة مرة وحدة؟ بعدها تصنع ملصقاتك بلا دفع. رصيدك ' + (data.balance || 0) + '.'))) return;
      const r = await api('/api/community/sticker', { action: 'buyMaker' });
      data.balance = r.balance;
      toast(r.message);
      await load();
      if (view === 'profile') await renderProfile();
      else if (view === 'dm') paintDmGiftBox();
      else { const cg = commById(currentComm); if (cg) paintComposer(cg); }
    } else if (act === 'createSticker') {
      const nameEl = document.getElementById('stickerName');
      const animEl = document.getElementById('stickerAnim');
      if (!pendingStickerImage) { toast('اختر صورة أو GIF لملصقك أولًا 🎨'); return; }
      const r = await api('/api/community/sticker', { action: 'create',
        name: nameEl ? nameEl.value.trim() : '', anim: animEl ? animEl.value : 'pulse',
        image: pendingStickerImage });
      pendingStickerImage = '';
      toast(r.message);
      await load(); await renderProfile();
    } else if (act === 'deleteSticker') {
      if (!confirm(trText('تحذف هالملصق الخاص؟'))) return;
      const r = await api('/api/community/sticker', { action: 'delete', stickerId: t.dataset.sticker });
      toast(r.message);
      await load(); await renderProfile();
    } else if (act === 'giveSticker') {
      const r = await api('/api/community/sticker',
        { action: 'give', stickerId: t.dataset.sticker, toUsername: t.dataset.user });
      toast(r.message);
      await load(); await renderProfile(t.dataset.user);
    } else if (act === 'giveStickerMaker') {
      const r = await api('/api/community/sticker',
        { action: 'giveMaker', toUsername: t.dataset.user });
      toast(r.message);
      await load(); await renderProfile(t.dataset.user);
    } else if (act === 'buyFrame' || act === 'equipFrame') {
      const fr = (data.frames || []).find((f) => f.id === t.dataset.frame);
      if (act === 'buyFrame' && fr &&
          !confirm(trText('تشتري إطار ' + fr.icon + ' ' + fr.name + ' بـ' + fr.cost + ' عملة؟ رصيدك ' + (data.balance || 0) + '.'))) return;
      const r = await api('/api/community/frame',
        { frameId: t.dataset.frame, action: act === 'equipFrame' ? 'equip' : 'buy' });
      data.balance = r.balance;
      toast(r.message);
      await load(); await renderProfile();
    } else if (act === 'buyBubble' || act === 'equipBubble') {
      const bb = (data.bubbles || []).find((b) => b.id === t.dataset.bubble);
      if (act === 'buyBubble' && bb && !(data.me && data.me.isOwner) &&
          !confirm(trText('تشتري فقاعة ' + bb.icon + ' ' + bb.name + ' بـ' + bb.cost + ' عملة؟ رصيدك ' + (data.balance || 0) + '.'))) return;
      const r = await api('/api/community/bubble',
        { bubbleId: t.dataset.bubble, action: act === 'equipBubble' ? 'equip' : 'buy' });
      data.balance = r.balance;
      toast(r.message);
      await load(); await renderProfile();
    } else if (act === 'buyCoins') {
      const r = await api('/api/orders', { planId: t.dataset.plan });
      toast(r.message || 'وصل طلبك للمالك ✅');
      await load(); await renderProfile();
    } else if (act === 'orderApprove' || act === 'orderReject') {
      await api('/api/community/order-action',
        { orderId: t.dataset.id, action: act === 'orderApprove' ? 'approve' : 'reject' });
      toast(act === 'orderApprove' ? '✅ تفعّل الطلب ووصلت العملات' : 'انرفض الطلب');
      await load(); await renderProfile();
    } else if (act === 'avatarDelete') {
      if (!confirm(trText('تحذف صورة بروفايلك؟'))) return;
      await api('/api/avatar', { avatar: '' });
      toast('🗑️ انحذفت صورة البروفايل');
      await load();
      renderProfile();
    } else if (act === 'follow') {
      const r = await api('/api/community/follow', { username: t.dataset.user, ref: t.dataset.ref || '' });
      if (r.message) toast(r.message);
      if (view === 'comm' && currentComm) { commTab = 'members'; await renderComm(currentComm); }
      else await renderProfile(t.dataset.user);
    } else if (act === 'openDm') {
      clearInterval(chatTimer); leaveVoice();
      await renderDm(t.dataset.ref || '', t.dataset.user || '', t.dataset.thread || '');
    } else if (act === 'backChats') {
      clearInterval(dmTimer); currentDm = null;
      await load(); renderChats();
    } else if (act === 'openAi') {
      clearInterval(chatTimer); clearInterval(dmTimer); leaveVoice();
      renderAiRoom();
    } else if (act === 'callLiyan') {
      clearInterval(chatTimer); clearInterval(dmTimer); leaveVoice();
      aiContext = { roomId: t.dataset.id || '', roomName: t.dataset.name || '' };
      renderAiRoom();
    } else if (act === 'backAi') {
      await load(); renderDiscover();
    } else if (act === 'aiSend') {
      const input = document.getElementById('aiText');
      const text = input ? input.value.trim() : '';
      if (!text) { toast('حدّثني ما الذي في بالك 🌟'); return; }
      if (input) input.value = '';
      await aiAsk(text);
    } else if (act === 'aiChip') {
      await aiAsk(t.dataset.q || '');
    } else if (act === 'aiGift') {
      await aiGift();
    } else if (act === 'openLiyanDm') {
      await renderDm('', '', '', true);
    } else if (act === 'dmLiyanChip') {
      await api('/api/community/dm', { threadId: currentDm, text: t.dataset.q || '' });
      await refreshDm();
    } else if (act === 'liyanPerm') {
      const lp = data.liyanPerms || { enabled: true, gifts: true, visits: true, replies: true };
      const key = t.dataset.key || 'enabled';
      const body = {}; body[key] = lp[key] === false;
      const r = await api('/api/community/liyan-perms', body);
      data.liyanPerms = r.liyanPerms; data.liyanStatus = r.liyanStatus;
      data.liyanGiftsEnabled = r.liyanGiftsEnabled;
      toast(r.message);
      await load(); await renderProfile();
    } else if (act === 'savePaypalEmail') {
      const inp = document.getElementById('paypalEmailInput');
      const r = await api('/api/community/paypal-email', { email: inp ? inp.value.trim() : '' });
      data.paypalEmail = r.paypalEmail;
      toast(r.message);
    } else if (act === 'liyanGiftsToggle') {
      const r = await api('/api/community/liyan-gifts-toggle',
        { enabled: data.liyanGiftsEnabled === false });
      toast(r.message);
      await load(); await renderProfile();
    } else if (act === 'aiEscalate') {
      await aiEscalate();
    } else if (act === 'complaintResolve') {
      await api('/api/community/complaint-resolve', { id: t.dataset.id });
      toast('✅ انحلت الشكوى ووصل إشعار لصاحبها');
      await load(); await renderProfile();
    } else if (act === 'aiClear') {
      aiMsgs = []; aiSugg = AI_QUICK; aiContext = null;
      try {
        localStorage.removeItem('majtamaiAiMsgs');
        localStorage.removeItem('majtamaiAiSugg');
      } catch (e) {}
      renderAiRoom();
    } else if (act === 'dmCall') {
      const kind = t.dataset.kind === 'video' ? '📹 مكالمة فيديو' : '📞 مكالمة صوتية';
      try { const stream = await navigator.mediaDevices.getUserMedia(t.dataset.kind === 'video' ? { video: true, audio: true } : { audio: true });
        window.__dmCallStream = stream;
        let panel = document.getElementById('dmCallPanel');
        if (!panel) { panel = document.createElement('div'); panel.id = 'dmCallPanel'; panel.className = 'dmCallPanel';
          panel.innerHTML = '<b>' + kind + ' — بانتظار الطرف الثاني</b><video id="dmCallVideo" autoplay playsinline muted></video><button type="button" class="btn red" data-act="dmCallEnd">إنهاء المكالمة</button>';
          const box = document.getElementById('dmBox'); if (box) box.before(panel); }
        const vid = document.getElementById('dmCallVideo'); if (vid) vid.srcObject = stream;
      } catch (e) { toast('اسمح بالمايك والكاميرا حتى تبدأ المكالمة'); return; }
      await api('/api/community/dm', { threadId: t.dataset.thread, text: kind + ' — ادخل الخاص واضغط ' + (t.dataset.kind === 'video' ? '📹' : '📞') + ' حتى نتحادث' });
      await refreshDm();
    } else if (act === 'dmCallEnd') {
      if (window.__dmCallStream) window.__dmCallStream.getTracks().forEach((x) => x.stop());
      const panel = document.getElementById('dmCallPanel'); if (panel) panel.remove();
      toast('انتهت المكالمة');
    } else if (act === 'dmRecord') {
      if (window.__dmRec && window.__dmRec.state === 'recording') { window.__dmRec.stop(); t.textContent = '🎙️'; return; }
      try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream); const chunks = []; window.__dmRec = rec;
        rec.ondataavailable = (e) => chunks.push(e.data);
        rec.onstop = async () => { stream.getTracks().forEach((x) => x.stop());
          const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
          const reader = new FileReader();
          reader.onload = async () => { await api('/api/community/dm', { threadId: t.dataset.thread, audio: reader.result }); await refreshDm(); };
          reader.readAsDataURL(blob); };
        rec.start(); t.textContent = '⏹️'; toast('عم تسجّل… اضغط ⏹️ للإرسال');
      } catch (e) { toast('اسمح بالمايك حتى تسجّل صوتك'); }
    } else if (act === 'dmSend') {
      const input = document.getElementById('dmText');
      const text = input ? input.value.trim() : '';
      if (!text) return;
      input.value = '';
      try {
        await api('/api/community/dm', { threadId: t.dataset.thread, text });
      } catch (err) {
        const cur = document.getElementById('dmText');
        if (cur && !cur.value) cur.value = text;
        throw err;
      }
      await refreshDm();
    } else if (act === 'dmBlock') {
      const block = !t.dataset.blocked;
      if (block && !confirm(trText('تحظر هالشخص؟ ما عاد يستطيع يراسلك خاص.'))) return;
      const r = await api('/api/community/dm-block', { threadId: t.dataset.thread, block });
      toast(r.message);
      if (block) { clearInterval(dmTimer); currentDm = null; await load(); renderChats(); }
      else await renderDm('', '', t.dataset.thread);
    }
  } catch (err) { toast(err.message); }
  finally {
    if (guardKey) { inFlightActs.delete(guardKey); t.disabled = false; }
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  if (e.target && (e.target.id === 'authPass' || e.target.id === 'authUser')) {
    const btn = document.querySelector('[data-act="login"]');
    if (btn) btn.click();
  }
  if (e.target && e.target.id === 'watchSearch') {
    const btn = document.querySelector('[data-act="watchSearch"]');
    if (btn) btn.click();
  }
  if (e.target && e.target.id === 'aiText') {
    const btn = document.querySelector('[data-act="aiSend"]');
    if (btn) btn.click();
  }
  if (e.target && e.target.id === 'dmText') {
    const btn = document.querySelector('[data-act="dmSend"]');
    if (btn) btn.click();
  }
});
document.addEventListener('error', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('postImg')) {
    e.target.hidden = true;
  }
}, true);
applyLang();
const langSelEl = document.getElementById('langSel');
if (langSelEl) langSelEl.addEventListener('change', () => {
  if (!LANGS.includes(langSelEl.value)) return;
  lang = langSelEl.value;
  try { localStorage.setItem('majtamaiLang', lang); } catch (e) {}
  applyLang();
  rerenderCurrent();
});
paintInstallBtn();
const dismissBtn = document.getElementById('installDismiss');
if (dismissBtn) dismissBtn.addEventListener('click', () => {
  try { localStorage.setItem('majtamaiInstallDismissed', String(Date.now())); } catch (e) {}
  paintInstallBtn();
  dismissBtn.hidden = true;
});
(async () => {
  try {
    await load();
    if (!data.me) { renderLoginGate(); paintChatBadge(); return; }
    if (data.me.nearbyEnabled) nearbyState.enabled = true;
    const deep = new URLSearchParams(location.search).get('comm');
    const deepGroup = new URLSearchParams(location.search).get('group');
    if (deep && commById(deep)) {
      currentRoom = deepGroup && groupById(commById(deep), deepGroup) ? deepGroup : null;
      commTab = 'room'; await renderComm(deep);
    }
    else renderDiscover();
    paintChatBadge();
  }
  catch (err) {
    app.innerHTML = '<p class="empty">لم نستطع تحميل مجتمعي. حدّث الصفحة وحاول مرة أخرى.</p>';
  }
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

document.addEventListener('change', (e) => {
  if (e.target && (e.target.id === 'postVideo' || e.target.id === 'postVideoCam') && e.target.files[0]) {
    const f = e.target.files[0];
    if (f.size > 25000000) { toast('الفيديو كبير، اختر فيديو قصير أصغر من 25 ميغا.'); return; }
    const r = new FileReader();
    r.onload = () => { window.__pendingVideo = r.result; toast('🎬 الفيديو جاهز مع المنشور'); };
    r.readAsDataURL(f);
  }
});
