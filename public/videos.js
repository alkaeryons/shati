'use strict';
const app = document.getElementById('app');
const authBar = document.getElementById('authBar');
let data = { me: null, owner: 'Yons', communities: [], posts: [], polls: [], leaderboard: [], reports: [], stories: [], challenge: null, notifs: [], notifUnread: 0 };
let view = 'discover';
let currentComm = null;
let commTab = 'room';
let openComments = {};
let chatTimer = null;
let pendingImage = '';
let nearbyState = { enabled: false, people: [], busy: false };
let watchBoxOpen = false;
let giftBoxOpen = false;
let currentRoom = null;
let currentDm = null;
let currentProfileUser = null;
let dmRenderSeq = 0;
const inFlightActs = new Set();
let dmTimer = null;
let storyFormOpen = false;
let storyImage = '';
let notifsOpen = false;
let pendingCommCover = '';
let pendingGroupCover = ''; // null = الغرفة العامة للمجتمع، أو id قروب داخله

/* 🌍 لغات الواجهة: عربي/إنجليزي/ألماني/تركي — حتى ينتشر البرنامج لكل مكان مو بس عرب.
 * الترجمة لأهم نصوص الواجهة (تنقّل، دخول، اكتشف، مجتمع، قروبات، منشورات، ملف، مراسلة).
 * محتوى المستخدمين وأسماء المجتمعات وردود المساعد ورسائل السيرفر تبقى كما هي. */
const I18N = {"en": {"اكتشف": "Discover", "مجتمعاتي": "My communities", "انشر": "Post", "دردشات": "Chats", "ملفي": "My profile", "كل شي مجاني إلا الهدايا والإطارات": "Everything is free except gifts and frames", "تثبيت البرنامج مع التطبيقات": "Install the app with your apps", "جاري التحميل…": "Loading…", "حط اسمك وادخل كزائر مجانًا — بلا كلمة سر وبلا حساب.": "Enter your name and join free as a guest — no password, no account.", "اسمك": "Your name", "ادخل": "Enter", "عندي حساب": "I have an account", "اسم المستخدم": "Username", "كلمة السر": "Password", "دخول بحسابي": "Log in", "حساب جديد مجانًا": "Create free account", "تسجيل الخروج": "Log out", "خروج الزائر": "Leave as guest", "غيّر اسمي": "Change my name", "أهلًا بالمالك": "Welcome, owner", "أهلًا": "Hello", "أنت داخل كزائر، كل شي مجاني وبلا كلمة سر.": "You're in as a guest — everything free, no password.", "اكتشف المجتمعات": "Discover communities", "ادخل المجتمع": "Enter community", "انضممت": "Joined", "نشط الآن": "Active now", "نشط": "Active", "أهلًا بيك في مجتمعي": "Welcome to Mujtamaai", "مجتمعات عربية: دردشة كتابية وصوت وكاميرا ومنشورات — كل شي مجاني، والضيف يدخل بلا حساب.": "Communities for everyone: text chat, voice, camera and posts — everything free, guests join without an account.", "ادعُ أصحابك": "Invite your friends", "إشعاراتي": "My notifications", "تسجيل حضور اليوم +نقاط": "Daily check-in +points", "سجّلت حضورك اليوم": "Checked in today", "ادخل كزائر فورًا": "Join as guest now", "قصص اليوم": "Today's stories", "قصتي": "My story", "حط قصة اليوم (تروح بعد ٢٤ ساعة)": "Add today's story (disappears after 24 hours)", "شو عندك اليوم؟": "What's up today?", "انشر القصة": "Post story", "الصورة اختيارية": "Photo is optional", "الصورة جاهزة": "Photo ready", "تحدي اليوم": "Today's challenge", "تقدمك:": "Your progress:", "دوّر على شخص باسمه": "Search for a person by name", "دوّر على مجتمع": "Search communities", "آخر المنشورات": "Latest posts", "لسا ما في منشورات. انضم لمجتمع وانشر أول منشور": "No posts yet. Join a community and make the first post.", "أصدقاء بالقرب": "Friends nearby", "فعّل أصدقاء بالقرب": "Enable friends nearby", "حدّث القريبين": "Refresh nearby", "إيقاف وحذف موقعي": "Turn off and delete my location", "الأكثر نشاطًا": "Most active", "سوّي مجتمعك مجانًا": "Create your community free", "اسم المجتمع": "Community name", "وصف قصير": "Short description", "عن شو هالمجتمع؟": "What's this community about?", "أيقونة": "Icon", "إنشاء المجتمع": "Create community", "مثال: أبو فهد": "e.g. Alex", "مثال: أهل العراق": "e.g. Football fans", "صورة واجهة المجتمع (اختياري)": "Community cover photo (optional)", "اختر صورة من تلفونك": "Choose a photo from your phone", "غرفة مساعد مجتمعي": "Mujtamaai assistant room", "جديد هنا؟ تعال أشرحلك البرنامج وأساعدك خطوة خطوة": "New here? Let me explain the app and help you step by step.", "اسألني عن البرنامج: مجتمع، قروب، مايك، هدايا، صداقة، تثبيت": "Ask me about the app: communities, groups, mic, gifts, friends, installing.", "لسا ما انضممت لأي مجتمع. روح اكتشف وانضم": "You haven't joined any community yet. Go discover and join.", "ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف مجتمعاتك.": "Join free as a guest above or log in to see your communities.", "مراسلة خاصة": "Private messages", "دردشاتي": "My chats", "جديد": "new", "لسا ما في رسائل، ابدأ الدردشة": "No messages yet, start chatting.", "قروب بقلب": "Group inside", "الغرفة": "Room", "قروبات": "Groups", "المنشورات": "Posts", "الأعضاء": "Members", "استطلاعات": "Polls", "ويكي": "Wiki", "انضم مجانًا": "Join free", "اترك": "Leave", "رجوع": "Back", "مضيف القروب": "Group host", "المضيف": "Host", "القائد المالك": "Leader-owner", "القادة": "Leaders", "المنسقون": "Coordinators", "قائد": "Leader", "منسق": "Coordinator", "أنت محظور من هالمجتمع.": "You're banned from this community.", "غيّر صورة الواجهة": "Change cover photo", "حط صورة واجهة أو GIF": "Add a cover photo from your phone", "حط صورة واجهة": "Add cover photo", "صورة الواجهة": "Cover photo", "شيل الصورة": "Remove photo", "تعديل المجتمع": "Edit community", "حذف المجتمع": "Delete community", "انسخ رابط القروب": "Copy group link", "شارك رابط القروب": "Share group link", "اسم القروب الجديد": "New group name", "افتح قروب": "Open a group", "صورة واجهة (اختياري)": "Cover photo (optional)", "أي عضو يقدر يفتح قروب مجانًا، حتى الزائر باسمه": "Any member can open a group free, even a guest with just a name.", "الغرفة العامة": "General room", "غرفة المجتمع الرئيسية": "The community's main room", "لسا ما في قروبات بهالمجتمع. افتح أول قروب": "No groups in this community yet. Open the first group.", "اكتب رسالتك…": "Write your message…", "ابعت": "Send", "المايك": "Microphone", "الكاميرا": "Camera", "مشاهدة يوتيوب معًا": "Watch YouTube together", "ابعت هدية": "Send a gift", "اطلع من الصوت": "Leave voice", "رصيدك": "Your balance", "الهدايا بعملات مدفوعة، وكل شي ثاني مجاني. اشتري عملات من ملفك": "Gifts cost paid coins, everything else is free. Buy coins from your profile.", "مثبّت": "Pinned", "حذف": "Delete", "تثبيت": "Pin", "بلّغ": "Report", "اكتب تعليقك": "Write your comment", "ابعت التعليق": "Send comment", "لسا ما في تعليقات، كن أول واحد": "No comments yet, be the first.", "سجّل دخولك حتى تعلّق.": "Log in to comment.", "منشور جديد": "New post", "المجتمع": "Community", "العنوان": "Title", "عنوان المنشور": "Post title", "النص": "Text", "اكتب منشورك هنا": "Write your post here", "صورة (اختياري)": "Photo (optional)", "انضم لمجتمع أولًا من الرئيسية، بعدين انشر فيه": "Join a community first, then post in it.", "ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تنشر.": "Join free as a guest above or log in to post.", "مالك مجتمعي": "Mujtamaai owner", "المستوى": "Level", "متابِع": "followers", "يتابع": "following", "مجتمعاته": "Their communities", "منشوراته": "Their posts", "لسا ما نشر شي.": "Nothing posted yet.", "راسله خاص": "Message privately", "اطلب صداقة": "Add friend", "اقبل الصداقة": "Accept friendship", "طلب صداقة مرسل": "Friend request sent", "أصدقاء": "Friends", "إلغاء الصداقة": "unfriend", "إلغاء الطلب": "cancel request", "المراسلة الخاصة بس بين الأصدقاء": "Private messaging is only between friends.", "اطلب صداقته أولًا، وبس يقبل تقدرون تتراسلون خاص.": "Send a friend request first; once accepted, you can message privately.", "غيّر صورة البروفايل": "Change profile photo", "حط صورة بروفايل": "Add profile photo", "احذف الصورة": "Delete photo", "إطارات البروفايل": "Profile frames", "سجّل دخولك فوق حتى تشوف ملفك.": "Log in above to see your profile.", "مراسلة خاصة بين الأصدقاء": "Private chat between friends", "فك الحظر": "Unblock", "حظر": "Block", "اكتب رسالتك الخاصة": "Write your private message", "ابدأ المراسلة الخاصة": "Start the private chat", "أنت": "You", "زائر": "Guest", "صديق": "friend", "عجبتني": "Like", "احذف القصة": "Delete story", "بتروح بعد ٢٤ ساعة": "disappears after 24 hours", "إخفاء": "Hide", "تمام، فهمت": "OK, got it", "ثبّت «مجتمعي» مع تطبيقاتك": "Install Mujtamaai with your apps", "افتح هالرابط بمتصفح": "Open this link in the", "كبس زر": "Tap the", "المشاركة": "Share", "تحت": "below", "اختار": "Choose", "إضافة إلى الشاشة الرئيسية": "Add to Home Screen", "كبس": "Tap", "إضافة": "Add", "بيصير أيقونة مع تطبيقاتك": "it becomes an icon with your apps", "كبس زر التثبيت فوق، وإذا ما طلع: قائمة": "Tap the install button above; if it doesn't show: menu", "تثبيت التطبيق": "Install app", "أعضاء": "Members", "عيّنه قائد": "Make leader", "إزالة قائد": "Remove leader", "عيّنه منسق": "Make coordinator", "إزالة منسق": "Remove coordinator", "ملفه": "Profile", "طرد": "Kick", "استطلاع جديد": "New poll", "سؤال الاستطلاع": "Poll question", "كل خيار بسطر": "One option per line", "انشر الاستطلاع": "Post poll", "انضم للمجتمع حتى تسوّي استطلاع.": "Join the community to create a poll.", "لسا ما في استطلاعات بهالمجتمع.": "No polls in this community yet.", "تعديل الويكي": "Edit wiki", "اكتب تعريف المجتمع وقوانينه": "Write the community's description and rules", "حفظ الويكي": "Save wiki", "لسا ما في ويكي. القادة والمنسقون يقدرون يكتبون تعريف المجتمع وقوانينه هنا.": "No wiki yet. Leaders and coordinators can write the community description and rules here.", "انضم للمجتمع حتى تنشر فيه.": "Join the community to post in it.", "لسا ما في منشورات بهالمجتمع.": "No posts in this community yet.", "طالب مايك": "requesting mic", "مكتوم": "muted", "اقبل": "Accept", "ارفض": "Reject", "اسحب المايك": "Take mic", "أعطه مايك": "Give mic", "فك الكتم": "Unmute", "اكتم": "Mute", "اطرد": "Kick", "احظر": "Ban", "اطلب مايك وادخل": "Request mic and join", "جاري الدخول…": "Joining…", "طلبت المايك، ناطر قبول صاحب القروب…": "You requested the mic, waiting for the group host…", "مايكك مقفل، اطلبه من صاحب القروب بزر": "Your mic is locked; request it from the group host with the button", "أنت لحالك بالصوت، ناطرين الباقي": "You're alone in voice, waiting for the others.", "جاري تحميل الأعضاء…": "Loading members…", "عملات الهدايا": "Gift coins", "كل شي مجاني إلا الهدايا وإطارات البروفايل.": "Everything is free except gifts and profile frames.", "اشتري": "Buy", "ادفع عبر PayPal إلى": "Pay via PayPal to", "واكتب رقم الطلب بملاحظة الدفع، والمالك يفعّل عملاتك يدويًا بعد وصول الدفع.": "and write the order number in the payment note; the owner activates your coins manually after payment arrives.", "تنشرى بالعملات وتضل عندك على طول، وبتبين حول صورتك بكل مكان.": "Bought with coins, yours forever, shown around your photo everywhere.", "إطار": "Frame", "عندك": "Owned", "لابسه": "Wearing", "البس": "Wear", "بلا إطار": "No frame", "شيل الإطار": "Remove frame", "طلباتي": "My orders", "رقم الطلب:": "Order number:", "طلبات الشراء": "Purchase orders", "فعّل": "Activate", "رفض": "Reject", "مفعّل": "Activated", "مرفوض": "Rejected", "بانتظار دفعك وتفعيل المالك": "Waiting for your payment and owner activation", "الاسم": "Name", "الوصف": "Description", "رسالة ترحيب / قوانين قصيرة": "Welcome message / short rules", "حفظ التعديل": "Save changes", "لسا ما في صورة واجهة.": "No cover photo yet.", "اسأل المساعد عن البرنامج…": "Ask the assistant about the app…", "يشرح للجدد عن البرنامج ويساعدهم": "Explains the app to newcomers and helps them", "مساعد مجتمعي": "Mujtamaai assistant", "عم أكتب…": "Typing…", "هسه": "now", "ما لقينا مجتمع بهالاسم.": "No community found with that name.", "ما لقينا شخص بهالاسم.": "No person found with that name.", "ما لقينا منشور بهالكلمة.": "No post found with that word.", "لسا ما في إشعارات. بس حدا يطلب صداقتك أو يعجبه منشورك بيبين هون": "No notifications yet. Friend requests and likes on your posts will show here.", "انضم لمجتمع أولًا حتى تدردش فيه.": "Join a community first to chat in it.", "ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف دردشاتك.": "Join free as a guest above or log in to see your chats.", "لسا ما في مراسلات خاصة.": "No private messages yet.", "اطلب صداقة من ملف الشخص، وبس يقبل راسله خاص.": "Send a friend request from the person's profile; once accepted, message them privately.", "كل شي مجاني إلا الهدايا والإطارات والفقاعات": "Everything is free except gifts, frames and chat bubbles", "كل شي مجاني إلا الهدايا وإطارات البروفايل وفقاعات الدردشة.": "Everything is free except gifts, profile frames and chat bubbles.", "فقاعات الدردشة": "Chat bubbles", "تنشرى بالعملات وتضل عندك على طول، وبتبين برسائلك بالدردشة.": "Bought with coins, yours forever, shown on your chat messages.", "فقاعة": "Bubble", "بلا فقاعة": "No bubble", "شيل الفقاعة": "Remove bubble", "هيك تبين رسائلك": "This is how your messages look", "الفقاعات المميزة تنشرى بالعملات وتحتاج حسابًا مسجلًا. سوّي حساب مجانًا من فوق": "Premium chat bubbles cost coins and need a registered account. Create a free account above"}, "de": {"اكتشف": "Entdecken", "مجتمعاتي": "Meine Communities", "انشر": "Posten", "دردشات": "Chats", "ملفي": "Mein Profil", "كل شي مجاني إلا الهدايا والإطارات": "Alles ist kostenlos, außer Geschenke und Rahmen", "تثبيت البرنامج مع التطبيقات": "App mit deinen Apps installieren", "جاري التحميل…": "Lädt…", "حط اسمك وادخل كزائر مجانًا — بلا كلمة سر وبلا حساب.": "Gib deinen Namen ein und tritt kostenlos als Gast bei — kein Passwort, kein Konto.", "اسمك": "Dein Name", "ادخل": "Beitreten", "عندي حساب": "Ich habe ein Konto", "اسم المستخدم": "Benutzername", "كلمة السر": "Passwort", "دخول بحسابي": "Anmelden", "حساب جديد مجانًا": "Kostenloses Konto erstellen", "تسجيل الخروج": "Abmelden", "خروج الزائر": "Als Gast verlassen", "غيّر اسمي": "Namen ändern", "أهلًا بالمالك": "Willkommen, Inhaber", "أهلًا": "Hallo", "أنت داخل كزائر، كل شي مجاني وبلا كلمة سر.": "Du bist als Gast drin — alles kostenlos, kein Passwort.", "اكتشف المجتمعات": "Communities entdecken", "ادخل المجتمع": "Community betreten", "انضممت": "Beigetreten", "نشط الآن": "Jetzt aktiv", "نشط": "Aktiv", "أهلًا بيك في مجتمعي": "Willkommen bei Mujtamaai", "مجتمعات عربية: دردشة كتابية وصوت وكاميرا ومنشورات — كل شي مجاني، والضيف يدخل بلا حساب.": "Communities für alle: Textchat, Sprache, Kamera und Beiträge — alles kostenlos, Gäste ohne Konto.", "ادعُ أصحابك": "Lade deine Freunde ein", "إشعاراتي": "Meine Mitteilungen", "تسجيل حضور اليوم +نقاط": "Täglich einchecken +Punkte", "سجّلت حضورك اليوم": "Heute eingecheckt", "ادخل كزائر فورًا": "Sofort als Gast beitreten", "قصص اليوم": "Heutige Storys", "قصتي": "Meine Story", "حط قصة اليوم (تروح بعد ٢٤ ساعة)": "Heutige Story hinzufügen (verschwindet nach 24 Stunden)", "شو عندك اليوم؟": "Was gibt es heute?", "انشر القصة": "Story posten", "الصورة اختيارية": "Foto ist optional", "الصورة جاهزة": "Foto bereit", "تحدي اليوم": "Heutige Challenge", "تقدمك:": "Dein Fortschritt:", "دوّر على شخص باسمه": "Person nach Namen suchen", "دوّر على مجتمع": "Communities suchen", "آخر المنشورات": "Neueste Beiträge", "لسا ما في منشورات. انضم لمجتمع وانشر أول منشور": "Noch keine Beiträge. Tritt einer Community bei und poste als Erster.", "أصدقاء بالقرب": "Freunde in der Nähe", "فعّل أصدقاء بالقرب": "Freunde in der Nähe aktivieren", "حدّث القريبين": "In der Nähe aktualisieren", "إيقاف وحذف موقعي": "Ausschalten und Standort löschen", "الأكثر نشاطًا": "Aktivste", "سوّي مجتمعك مجانًا": "Erstelle deine Community kostenlos", "اسم المجتمع": "Name der Community", "وصف قصير": "Kurze Beschreibung", "عن شو هالمجتمع؟": "Worum geht es in dieser Community?", "أيقونة": "Symbol", "إنشاء المجتمع": "Community erstellen", "مثال: أبو فهد": "z. B. Alex", "مثال: أهل العراق": "z. B. Fußballfans", "صورة واجهة المجتمع (اختياري)": "Titelbild der Community (optional)", "اختر صورة من تلفونك": "Foto vom Handy wählen", "غرفة مساعد مجتمعي": "Mujtamaai-Assistentenraum", "جديد هنا؟ تعال أشرحلك البرنامج وأساعدك خطوة خطوة": "Neu hier? Ich erkläre dir die App und helfe Schritt für Schritt.", "اسألني عن البرنامج: مجتمع، قروب، مايك، هدايا، صداقة، تثبيت": "Frag mich zur App: Communities, Gruppen, Mikrofon, Geschenke, Freunde, Installation.", "لسا ما انضممت لأي مجتمع. روح اكتشف وانضم": "Du bist noch keiner Community beigetreten. Entdecke und tritt bei.", "ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف مجتمعاتك.": "Tritt oben kostenlos als Gast bei oder melde dich an, um deine Communities zu sehen.", "مراسلة خاصة": "Private Nachrichten", "دردشاتي": "Meine Chats", "جديد": "neu", "لسا ما في رسائل، ابدأ الدردشة": "Noch keine Nachrichten, starte den Chat.", "قروب بقلب": "Gruppe in", "الغرفة": "Raum", "قروبات": "Gruppen", "المنشورات": "Beiträge", "الأعضاء": "Mitglieder", "استطلاعات": "Umfragen", "ويكي": "Wiki", "انضم مجانًا": "Kostenlos beitreten", "اترك": "Verlassen", "رجوع": "Zurück", "مضيف القروب": "Gruppenhost", "المضيف": "Host", "القائد المالك": "Leiter-Inhaber", "القادة": "Leiter", "المنسقون": "Koordinatoren", "قائد": "Leiter", "منسق": "Koordinator", "أنت محظور من هالمجتمع.": "Du bist aus dieser Community gesperrt.", "غيّر صورة الواجهة": "Titelbild ändern", "حط صورة واجهة أو GIF": "Titelbild vom Handy hinzufügen", "حط صورة واجهة": "Titelbild hinzufügen", "صورة الواجهة": "Titelbild", "شيل الصورة": "Foto entfernen", "تعديل المجتمع": "Community bearbeiten", "حذف المجتمع": "Community löschen", "انسخ رابط القروب": "Gruppenlink kopieren", "شارك رابط القروب": "Gruppenlink teilen", "اسم القروب الجديد": "Name der neuen Gruppe", "افتح قروب": "Gruppe eröffnen", "صورة واجهة (اختياري)": "Titelbild (optional)", "أي عضو يقدر يفتح قروب مجانًا، حتى الزائر باسمه": "Jedes Mitglied kann kostenlos eine Gruppe eröffnen, sogar ein Gast nur mit Namen.", "الغرفة العامة": "Allgemeiner Raum", "غرفة المجتمع الرئيسية": "Der Hauptraum der Community", "لسا ما في قروبات بهالمجتمع. افتح أول قروب": "Noch keine Gruppen in dieser Community. Eröffne die erste Gruppe.", "اكتب رسالتك…": "Schreib deine Nachricht…", "ابعت": "Senden", "المايك": "Mikrofon", "الكاميرا": "Kamera", "مشاهدة يوتيوب معًا": "YouTube zusammen schauen", "ابعت هدية": "Geschenk senden", "اطلع من الصوت": "Sprache verlassen", "رصيدك": "Dein Guthaben", "الهدايا بعملات مدفوعة، وكل شي ثاني مجاني. اشتري عملات من ملفك": "Geschenke kosten bezahlte Münzen, alles andere ist kostenlos. Kaufe Münzen in deinem Profil.", "مثبّت": "Angepinnt", "حذف": "Löschen", "تثبيت": "Anpinnen", "بلّغ": "Melden", "اكتب تعليقك": "Schreib deinen Kommentar", "ابعت التعليق": "Kommentar senden", "لسا ما في تعليقات، كن أول واحد": "Noch keine Kommentare, sei der Erste.", "سجّل دخولك حتى تعلّق.": "Melde dich an, um zu kommentieren.", "منشور جديد": "Neuer Beitrag", "المجتمع": "Community", "العنوان": "Titel", "عنوان المنشور": "Beitragstitel", "النص": "Text", "اكتب منشورك هنا": "Schreib hier deinen Beitrag", "صورة (اختياري)": "Foto (optional)", "انضم لمجتمع أولًا من الرئيسية، بعدين انشر فيه": "Tritt zuerst einer Community bei und poste dann darin.", "ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تنشر.": "Tritt oben kostenlos als Gast bei oder melde dich an, um zu posten.", "مالك مجتمعي": "Inhaber von Mujtamaai", "المستوى": "Level", "متابِع": "Follower", "يتابع": "folgt", "مجتمعاته": "Ihre Communities", "منشوراته": "Ihre Beiträge", "لسا ما نشر شي.": "Noch nichts gepostet.", "راسله خاص": "Privat schreiben", "اطلب صداقة": "Freundschaft anfragen", "اقبل الصداقة": "Freundschaft annehmen", "طلب صداقة مرسل": "Freundschaftsanfrage gesendet", "أصدقاء": "Freunde", "إلغاء الصداقة": "Freundschaft beenden", "إلغاء الطلب": "Anfrage abbrechen", "المراسلة الخاصة بس بين الأصدقاء": "Private Nachrichten nur zwischen Freunden.", "اطلب صداقته أولًا، وبس يقبل تقدرون تتراسلون خاص.": "Sende zuerst eine Freundschaftsanfrage; nach Annahme könnt ihr privat schreiben.", "غيّر صورة البروفايل": "Profilbild ändern", "حط صورة بروفايل": "Profilbild hinzufügen", "احذف الصورة": "Foto löschen", "إطارات البروفايل": "Profilrahmen", "سجّل دخولك فوق حتى تشوف ملفك.": "Melde dich oben an, um dein Profil zu sehen.", "مراسلة خاصة بين الأصدقاء": "Privater Chat zwischen Freunden", "فك الحظر": "Entsperren", "حظر": "Sperren", "اكتب رسالتك الخاصة": "Schreib deine private Nachricht", "ابدأ المراسلة الخاصة": "Starte den privaten Chat", "أنت": "Du", "زائر": "Gast", "صديق": "Freund", "عجبتني": "Gefällt mir", "احذف القصة": "Story löschen", "بتروح بعد ٢٤ ساعة": "verschwindet nach 24 Stunden", "إخفاء": "Ausblenden", "تمام، فهمت": "OK, verstanden", "ثبّت «مجتمعي» مع تطبيقاتك": "Mujtamaai mit deinen Apps installieren", "افتح هالرابط بمتصفح": "Öffne diesen Link im", "كبس زر": "Tippe auf den", "المشاركة": "Teilen", "تحت": "unten", "اختار": "Wähle", "إضافة إلى الشاشة الرئيسية": "Zum Home-Bildschirm hinzufügen", "كبس": "Tippe", "إضافة": "Hinzufügen", "بيصير أيقونة مع تطبيقاتك": "es wird ein Symbol bei deinen Apps", "كبس زر التثبيت فوق، وإذا ما طلع: قائمة": "Tippe oben auf Installieren; falls es fehlt: Menü", "تثبيت التطبيق": "App installieren", "أعضاء": "Mitglieder", "عيّنه قائد": "Zum Leiter machen", "إزالة قائد": "Leiter entfernen", "عيّنه منسق": "Zum Koordinator machen", "إزالة منسق": "Koordinator entfernen", "ملفه": "Profil", "طرد": "Rauswerfen", "استطلاع جديد": "Neue Umfrage", "سؤال الاستطلاع": "Umfragefrage", "كل خيار بسطر": "Eine Option pro Zeile", "انشر الاستطلاع": "Umfrage posten", "انضم للمجتمع حتى تسوّي استطلاع.": "Tritt der Community bei, um eine Umfrage zu erstellen.", "لسا ما في استطلاعات بهالمجتمع.": "Noch keine Umfragen in dieser Community.", "تعديل الويكي": "Wiki bearbeiten", "اكتب تعريف المجتمع وقوانينه": "Beschreibung und Regeln der Community schreiben", "حفظ الويكي": "Wiki speichern", "لسا ما في ويكي. القادة والمنسقون يقدرون يكتبون تعريف المجتمع وقوانينه هنا.": "Noch kein Wiki. Leiter und Koordinatoren können hier Beschreibung und Regeln schreiben.", "انضم للمجتمع حتى تنشر فيه.": "Tritt der Community bei, um darin zu posten.", "لسا ما في منشورات بهالمجتمع.": "Noch keine Beiträge in dieser Community.", "طالب مايك": "Mikrofon angefragt", "مكتوم": "stumm", "اقبل": "Annehmen", "ارفض": "Ablehnen", "اسحب المايك": "Mikrofon entziehen", "أعطه مايك": "Mikrofon geben", "فك الكتم": "Stummschaltung aufheben", "اكتم": "Stummschalten", "اطرد": "Rauswerfen", "احظر": "Sperren", "اطلب مايك وادخل": "Mikrofon anfragen und beitreten", "جاري الدخول…": "Beitritt läuft…", "طلبت المايك، ناطر قبول صاحب القروب…": "Du hast das Mikrofon angefragt, wartest auf den Gruppenhost…", "مايكك مقفل، اطلبه من صاحب القروب بزر": "Dein Mikrofon ist gesperrt; frage es beim Gruppenhost mit dem Button an", "أنت لحالك بالصوت، ناطرين الباقي": "Du bist allein im Sprachchat, wir warten auf die anderen.", "جاري تحميل الأعضاء…": "Mitglieder laden…", "عملات الهدايا": "Geschenkmünzen", "كل شي مجاني إلا الهدايا وإطارات البروفايل.": "Alles ist kostenlos, außer Geschenke und Profilrahmen.", "اشتري": "Kaufen", "ادفع عبر PayPal إلى": "Zahle per PayPal an", "واكتب رقم الطلب بملاحظة الدفع، والمالك يفعّل عملاتك يدويًا بعد وصول الدفع.": "und schreibe die Bestellnummer in die Zahlungsnotiz; der Inhaber aktiviert deine Münzen manuell nach Zahlungseingang.", "تنشرى بالعملات وتضل عندك على طول، وبتبين حول صورتك بكل مكان.": "Mit Münzen gekauft, für immer deins, überall um dein Foto sichtbar.", "إطار": "Rahmen", "عندك": "Gehört dir", "لابسه": "Trägst du", "البس": "Tragen", "بلا إطار": "Kein Rahmen", "شيل الإطار": "Rahmen entfernen", "طلباتي": "Meine Bestellungen", "رقم الطلب:": "Bestellnummer:", "طلبات الشراء": "Kaufbestellungen", "فعّل": "Aktivieren", "رفض": "Ablehnen", "مفعّل": "Aktiviert", "مرفوض": "Abgelehnt", "بانتظار دفعك وتفعيل المالك": "Wartet auf deine Zahlung und Aktivierung durch den Inhaber", "الاسم": "Name", "الوصف": "Beschreibung", "رسالة ترحيب / قوانين قصيرة": "Willkommensnachricht / kurze Regeln", "حفظ التعديل": "Änderungen speichern", "لسا ما في صورة واجهة.": "Noch kein Titelbild.", "اسأل المساعد عن البرنامج…": "Frag den Assistenten zur App…", "يشرح للجدد عن البرنامج ويساعدهم": "Erklärt Neuen die App und hilft ihnen", "مساعد مجتمعي": "Mujtamaai-Assistent", "عم أكتب…": "Schreibt…", "هسه": "jetzt", "ما لقينا مجتمع بهالاسم.": "Keine Community mit diesem Namen gefunden.", "ما لقينا شخص بهالاسم.": "Keine Person mit diesem Namen gefunden.", "ما لقينا منشور بهالكلمة.": "Kein Beitrag mit diesem Wort gefunden.", "لسا ما في إشعارات. بس حدا يطلب صداقتك أو يعجبه منشورك بيبين هون": "Noch keine Mitteilungen. Freundschaftsanfragen und Likes erscheinen hier.", "انضم لمجتمع أولًا حتى تدردش فيه.": "Tritt zuerst einer Community bei, um darin zu chatten.", "ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف دردشاتك.": "Tritt oben kostenlos als Gast bei oder melde dich an, um deine Chats zu sehen.", "لسا ما في مراسلات خاصة.": "Noch keine privaten Nachrichten.", "اطلب صداقة من ملف الشخص، وبس يقبل راسله خاص.": "Sende eine Freundschaftsanfrage im Profil; nach Annahme privat schreiben.", "كل شي مجاني إلا الهدايا والإطارات والفقاعات": "Alles ist kostenlos, außer Geschenke, Rahmen und Chatblasen", "كل شي مجاني إلا الهدايا وإطارات البروفايل وفقاعات الدردشة.": "Alles ist kostenlos, außer Geschenke, Profilrahmen und Chatblasen.", "فقاعات الدردشة": "Chatblasen", "تنشرى بالعملات وتضل عندك على طول، وبتبين برسائلك بالدردشة.": "Mit Münzen gekauft, für immer deins, an deinen Chatnachrichten sichtbar.", "فقاعة": "Blase", "بلا فقاعة": "Keine Blase", "شيل الفقاعة": "Blase entfernen", "هيك تبين رسائلك": "So sehen deine Nachrichten aus", "الفقاعات المميزة تنشرى بالعملات وتحتاج حسابًا مسجلًا. سوّي حساب مجانًا من فوق": "Premium-Chatblasen kosten Münzen und brauchen ein registriertes Konto. Erstelle oben ein kostenloses Konto"}, "tr": {"اكتشف": "Keşfet", "مجتمعاتي": "Topluluklarım", "انشر": "Paylaş", "دردشات": "Sohbetler", "ملفي": "Profilim", "كل شي مجاني إلا الهدايا والإطارات": "Hediyeler ve çerçeveler dışında her şey ücretsiz", "تثبيت البرنامج مع التطبيقات": "Uygulamayı yükle", "جاري التحميل…": "Yükleniyor…", "حط اسمك وادخل كزائر مجانًا — بلا كلمة سر وبلا حساب.": "Adını yaz ve misafir olarak ücretsiz katıl — şifre yok, hesap yok.", "اسمك": "Adın", "ادخل": "Gir", "عندي حساب": "Hesabım var", "اسم المستخدم": "Kullanıcı adı", "كلمة السر": "Şifre", "دخول بحسابي": "Giriş yap", "حساب جديد مجانًا": "Ücretsiz hesap oluştur", "تسجيل الخروج": "Çıkış yap", "خروج الزائر": "Misafir çıkışı", "غيّر اسمي": "Adımı değiştir", "أهلًا بالمالك": "Hoş geldin, sahip", "أهلًا": "Merhaba", "أنت داخل كزائر، كل شي مجاني وبلا كلمة سر.": "Misafir olarak girdin — her şey ücretsiz, şifre yok.", "اكتشف المجتمعات": "Toplulukları keşfet", "ادخل المجتمع": "Topluluğa gir", "انضممت": "Katıldın", "نشط الآن": "Şimdi aktif", "نشط": "Aktif", "أهلًا بيك في مجتمعي": "Mujtamaai'ye hoş geldin", "مجتمعات عربية: دردشة كتابية وصوت وكاميرا ومنشورات — كل شي مجاني، والضيف يدخل بلا حساب.": "Herkes için topluluklar: yazılı sohbet, ses, kamera ve gönderiler — her şey ücretsiz, misafirler hesapsız katılır.", "ادعُ أصحابك": "Arkadaşlarını davet et", "إشعاراتي": "Bildirimlerim", "تسجيل حضور اليوم +نقاط": "Günlük giriş +puan", "سجّلت حضورك اليوم": "Bugün giriş yaptın", "ادخل كزائر فورًا": "Hemen misafir olarak gir", "قصص اليوم": "Bugünün hikâyeleri", "قصتي": "Hikâyem", "حط قصة اليوم (تروح بعد ٢٤ ساعة)": "Bugünün hikâyesini ekle (24 saat sonra kaybolur)", "شو عندك اليوم؟": "Bugün ne var?", "انشر القصة": "Hikâyeyi paylaş", "الصورة اختيارية": "Fotoğraf isteğe bağlı", "الصورة جاهزة": "Fotoğraf hazır", "تحدي اليوم": "Bugünün görevi", "تقدمك:": "İlerlemen:", "دوّر على شخص باسمه": "Kişiyi adıyla ara", "دوّر على مجتمع": "Topluluk ara", "آخر المنشورات": "Son gönderiler", "لسا ما في منشورات. انضم لمجتمع وانشر أول منشور": "Henüz gönderi yok. Bir topluluğa katıl ve ilk gönderiyi paylaş.", "أصدقاء بالقرب": "Yakındaki arkadaşlar", "فعّل أصدقاء بالقرب": "Yakındaki arkadaşları etkinleştir", "حدّث القريبين": "Yakındakileri yenile", "إيقاف وحذف موقعي": "Kapat ve konumumu sil", "الأكثر نشاطًا": "En aktifler", "سوّي مجتمعك مجانًا": "Topluluğunu ücretsiz oluştur", "اسم المجتمع": "Topluluk adı", "وصف قصير": "Kısa açıklama", "عن شو هالمجتمع؟": "Bu topluluk ne hakkında?", "أيقونة": "Simge", "إنشاء المجتمع": "Topluluk oluştur", "مثال: أبو فهد": "örn. Ali", "مثال: أهل العراق": "örn. Futbol severler", "صورة واجهة المجتمع (اختياري)": "Topluluk kapak fotoğrafı (isteğe bağlı)", "اختر صورة من تلفونك": "Telefonundan fotoğraf seç", "غرفة مساعد مجتمعي": "Mujtamaai yardımcı odası", "جديد هنا؟ تعال أشرحلك البرنامج وأساعدك خطوة خطوة": "Yeni misin? Uygulamayı adım adım anlatıp yardım edeyim.", "اسألني عن البرنامج: مجتمع، قروب، مايك، هدايا، صداقة، تثبيت": "Uygulamayı sor: topluluklar, gruplar, mikrofon, hediyeler, arkadaşlık, yükleme.", "لسا ما انضممت لأي مجتمع. روح اكتشف وانضم": "Henüz hiçbir topluluğa katılmadın. Keşfet ve katıl.", "ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف مجتمعاتك.": "Topluluklarını görmek için yukarıdan misafir olarak katıl veya giriş yap.", "مراسلة خاصة": "Özel mesajlar", "دردشاتي": "Sohbetlerim", "جديد": "yeni", "لسا ما في رسائل، ابدأ الدردشة": "Henüz mesaj yok, sohbete başla.", "قروب بقلب": "İçindeki grup", "الغرفة": "Oda", "قروبات": "Gruplar", "المنشورات": "Gönderiler", "الأعضاء": "Üyeler", "استطلاعات": "Anketler", "ويكي": "Viki", "انضم مجانًا": "Ücretsiz katıl", "اترك": "Ayrıl", "رجوع": "Geri", "مضيف القروب": "Grup ev sahibi", "المضيف": "Ev sahibi", "القائد المالك": "Lider-sahip", "القادة": "Liderler", "المنسقون": "Koordinatörler", "قائد": "Lider", "منسق": "Koordinatör", "أنت محظور من هالمجتمع.": "Bu topluluktan yasaklandın.", "غيّر صورة الواجهة": "Kapak fotoğrafını değiştir", "حط صورة واجهة أو GIF": "Telefonundan kapak fotoğrafı ekle", "حط صورة واجهة": "Kapak fotoğrafı ekle", "صورة الواجهة": "Kapak fotoğrafı", "شيل الصورة": "Fotoğrafı kaldır", "تعديل المجتمع": "Topluluğu düzenle", "حذف المجتمع": "Topluluğu sil", "انسخ رابط القروب": "Grup bağlantısını kopyala", "شارك رابط القروب": "Grup bağlantısını paylaş", "اسم القروب الجديد": "Yeni grup adı", "افتح قروب": "Grup aç", "صورة واجهة (اختياري)": "Kapak fotoğrafı (isteğe bağlı)", "أي عضو يقدر يفتح قروب مجانًا، حتى الزائر باسمه": "Her üye ücretsiz grup açabilir, sadece adıyla misafir bile.", "الغرفة العامة": "Genel oda", "غرفة المجتمع الرئيسية": "Topluluğun ana odası", "لسا ما في قروبات بهالمجتمع. افتح أول قروب": "Bu toplulukta henüz grup yok. İlk grubu aç.", "اكتب رسالتك…": "Mesajını yaz…", "ابعت": "Gönder", "المايك": "Mikrofon", "الكاميرا": "Kamera", "مشاهدة يوتيوب معًا": "Birlikte YouTube izle", "ابعت هدية": "Hediye gönder", "اطلع من الصوت": "Sesten ayrıl", "رصيدك": "Bakiyen", "الهدايا بعملات مدفوعة، وكل شي ثاني مجاني. اشتري عملات من ملفك": "Hediyeler ücretli jetonla, geri kalan her şey ücretsiz. Profilinden jeton al.", "مثبّت": "Sabitlendi", "حذف": "Sil", "تثبيت": "Sabitle", "بلّغ": "Bildir", "اكتب تعليقك": "Yorumunu yaz", "ابعت التعليق": "Yorumu gönder", "لسا ما في تعليقات، كن أول واحد": "Henüz yorum yok, ilk sen ol.", "سجّل دخولك حتى تعلّق.": "Yorum yapmak için giriş yap.", "منشور جديد": "Yeni gönderi", "المجتمع": "Topluluk", "العنوان": "Başlık", "عنوان المنشور": "Gönderi başlığı", "النص": "Metin", "اكتب منشورك هنا": "Gönderini buraya yaz", "صورة (اختياري)": "Fotoğraf (isteğe bağlı)", "انضم لمجتمع أولًا من الرئيسية، بعدين انشر فيه": "Önce bir topluluğa katıl, sonra orada paylaş.", "ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تنشر.": "Paylaşmak için yukarıdan misafir olarak katıl veya giriş yap.", "مالك مجتمعي": "Mujtamaai sahibi", "المستوى": "Seviye", "متابِع": "takipçi", "يتابع": "takip edilen", "مجتمعاته": "Toplulukları", "منشوراته": "Gönderileri", "لسا ما نشر شي.": "Henüz bir şey paylaşmadı.", "راسله خاص": "Özel mesaj gönder", "اطلب صداقة": "Arkadaşlık isteği gönder", "اقبل الصداقة": "Arkadaşlığı kabul et", "طلب صداقة مرسل": "Arkadaşlık isteği gönderildi", "أصدقاء": "Arkadaşlar", "إلغاء الصداقة": "arkadaşlığı kaldır", "إلغاء الطلب": "isteği iptal et", "المراسلة الخاصة بس بين الأصدقاء": "Özel mesajlaşma sadece arkadaşlar arasında.", "اطلب صداقته أولًا، وبس يقبل تقدرون تتراسلون خاص.": "Önce arkadaşlık isteği gönder; kabul edince özel mesajlaşabilirsiniz.", "غيّر صورة البروفايل": "Profil fotoğrafını değiştir", "حط صورة بروفايل": "Profil fotoğrafı ekle", "احذف الصورة": "Fotoğrafı sil", "إطارات البروفايل": "Profil çerçeveleri", "سجّل دخولك فوق حتى تشوف ملفك.": "Profilini görmek için yukarıdan giriş yap.", "مراسلة خاصة بين الأصدقاء": "Arkadaşlar arası özel sohbet", "فك الحظر": "Engeli kaldır", "حظر": "Engelle", "اكتب رسالتك الخاصة": "Özel mesajını yaz", "ابدأ المراسلة الخاصة": "Özel sohbete başla", "أنت": "Sen", "زائر": "Misafir", "صديق": "arkadaş", "عجبتني": "Beğendim", "احذف القصة": "Hikâyeyi sil", "بتروح بعد ٢٤ ساعة": "24 saat sonra kaybolur", "إخفاء": "Gizle", "تمام، فهمت": "Tamam, anladım", "ثبّت «مجتمعي» مع تطبيقاتك": "Mujtamaai'yi uygulamalarınla yükle", "افتح هالرابط بمتصفح": "Bu bağlantıyı şu tarayıcıda aç:", "كبس زر": "Şu düğmeye dokun:", "المشاركة": "Paylaş", "تحت": "altta", "اختار": "Seç", "إضافة إلى الشاشة الرئيسية": "Ana Ekrana Ekle", "كبس": "Dokun", "إضافة": "Ekle", "بيصير أيقونة مع تطبيقاتك": "uygulamaların arasında simge olur", "كبس زر التثبيت فوق، وإذا ما طلع: قائمة": "Yukarıdaki yükleme düğmesine dokun; görünmezse: menü", "تثبيت التطبيق": "Uygulamayı yükle", "أعضاء": "Üyeler", "عيّنه قائد": "Lider yap", "إزالة قائد": "Liderliği kaldır", "عيّنه منسق": "Koordinatör yap", "إزالة منسق": "Koordinatörlüğü kaldır", "ملفه": "Profil", "طرد": "At", "استطلاع جديد": "Yeni anket", "سؤال الاستطلاع": "Anket sorusu", "كل خيار بسطر": "Her satıra bir seçenek", "انشر الاستطلاع": "Anketi paylaş", "انضم للمجتمع حتى تسوّي استطلاع.": "Anket oluşturmak için topluluğa katıl.", "لسا ما في استطلاعات بهالمجتمع.": "Bu toplulukta henüz anket yok.", "تعديل الويكي": "Vikiyi düzenle", "اكتب تعريف المجتمع وقوانينه": "Topluluğun tanımını ve kurallarını yaz", "حفظ الويكي": "Vikiyi kaydet", "لسا ما في ويكي. القادة والمنسقون يقدرون يكتبون تعريف المجتمع وقوانينه هنا.": "Henüz viki yok. Liderler ve koordinatörler topluluk tanımını ve kurallarını buraya yazabilir.", "انضم للمجتمع حتى تنشر فيه.": "Orada paylaşmak için topluluğa katıl.", "لسا ما في منشورات بهالمجتمع.": "Bu toplulukta henüz gönderi yok.", "طالب مايك": "mikrofon istiyor", "مكتوم": "sessizde", "اقبل": "Kabul et", "ارفض": "Reddet", "اسحب المايك": "Mikrofonu al", "أعطه مايك": "Mikrofon ver", "فك الكتم": "Sesi aç", "اكتم": "Sessize al", "اطرد": "At", "احظر": "Yasakla", "اطلب مايك وادخل": "Mikrofon iste ve katıl", "جاري الدخول…": "Katılıyor…", "طلبت المايك، ناطر قبول صاحب القروب…": "Mikrofon istedin, grup ev sahibini bekliyorsun…", "مايكك مقفل، اطلبه من صاحب القروب بزر": "Mikrofonun kilitli; grup ev sahibinden şu düğmeyle iste:", "أنت لحالك بالصوت، ناطرين الباقي": "Seste yalnızsın, diğerlerini bekliyoruz.", "جاري تحميل الأعضاء…": "Üyeler yükleniyor…", "عملات الهدايا": "Hediye jetonları", "كل شي مجاني إلا الهدايا وإطارات البروفايل.": "Hediyeler ve profil çerçeveleri dışında her şey ücretsiz.", "اشتري": "Satın al", "ادفع عبر PayPal إلى": "PayPal ile şuraya öde:", "واكتب رقم الطلب بملاحظة الدفع، والمالك يفعّل عملاتك يدويًا بعد وصول الدفع.": "ve sipariş numarasını ödeme notuna yaz; sahip, ödeme ulaşınca jetonlarını elle etkinleştirir.", "تنشرى بالعملات وتضل عندك على طول، وبتبين حول صورتك بكل مكان.": "Jetonla alınır, sonsuza kadar senin olur, fotoğrafının çevresinde her yerde görünür.", "إطار": "Çerçeve", "عندك": "Sende var", "لابسه": "Takıyorsun", "البس": "Tak", "بلا إطار": "Çerçevesiz", "شيل الإطار": "Çerçeveyi kaldır", "طلباتي": "Siparişlerim", "رقم الطلب:": "Sipariş numarası:", "طلبات الشراء": "Satın alma siparişleri", "فعّل": "Etkinleştir", "رفض": "Reddet", "مفعّل": "Etkinleştirildi", "مرفوض": "Reddedildi", "بانتظار دفعك وتفعيل المالك": "Ödemen ve sahibin etkinleştirmesi bekleniyor", "الاسم": "Ad", "الوصف": "Açıklama", "رسالة ترحيب / قوانين قصيرة": "Hoş geldin mesajı / kısa kurallar", "حفظ التعديل": "Değişiklikleri kaydet", "لسا ما في صورة واجهة.": "Henüz kapak fotoğrafı yok.", "اسأل المساعد عن البرنامج…": "Yardımcıya uygulamayı sor…", "يشرح للجدد عن البرنامج ويساعدهم": "Yenilere uygulamayı anlatır ve yardım eder", "مساعد مجتمعي": "Mujtamaai yardımcısı", "عم أكتب…": "Yazıyor…", "هسه": "şimdi", "ما لقينا مجتمع بهالاسم.": "Bu adla topluluk bulunamadı.", "ما لقينا شخص بهالاسم.": "Bu adla kişi bulunamadı.", "ما لقينا منشور بهالكلمة.": "Bu kelimeyle gönderi bulunamadı.", "لسا ما في إشعارات. بس حدا يطلب صداقتك أو يعجبه منشورك بيبين هون": "Henüz bildirim yok. Arkadaşlık istekleri ve gönderi beğenileri burada görünür.", "انضم لمجتمع أولًا حتى تدردش فيه.": "Sohbet etmek için önce bir topluluğa katıl.", "ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف دردشاتك.": "Sohbetlerini görmek için yukarıdan misafir olarak katıl veya giriş yap.", "لسا ما في مراسلات خاصة.": "Henüz özel mesaj yok.", "اطلب صداقة من ملف الشخص، وبس يقبل راسله خاص.": "Kişinin profilinden arkadaşlık isteği gönder; kabul edince özel mesaj at.", "كل شي مجاني إلا الهدايا والإطارات والفقاعات": "Hediyeler, çerçeveler ve sohbet balonları dışında her şey ücretsiz", "كل شي مجاني إلا الهدايا وإطارات البروفايل وفقاعات الدردشة.": "Hediyeler, profil çerçeveleri ve sohbet balonları dışında her şey ücretsiz.", "فقاعات الدردشة": "Sohbet balonları", "تنشرى بالعملات وتضل عندك على طول، وبتبين برسائلك بالدردشة.": "Jetonla alınır, sonsuza kadar senin olur, sohbet mesajlarında görünür.", "فقاعة": "Balon", "بلا فقاعة": "Balonsuz", "شيل الفقاعة": "Balonu kaldır", "هيك تبين رسائلك": "Mesajların böyle görünür", "الفقاعات المميزة تنشرى بالعملات وتحتاج حسابًا مسجلًا. سوّي حساب مجانًا من فوق": "Özel sohbet balonları jetonla alınır ve kayıtlı hesap gerekir. Yukarıdan ücretsiz hesap oluştur"}};
Object.assign(I18N.en, {'بس بين الأصدقاء':'only between friends','تعال جرّب مجتمعي 🌟 مجتمعات ودردشة وصوت وكاميرا، كل شي مجاني وبلا حساب:':'Come try Mujtamaai 🌟 communities, chat, voice and camera — everything free, no account:','تعال انضم لمجتمع «':'Come join the community «','» في مجتمعي 🌟 دردشة وصوت وكاميرا، كل شي مجاني وبلا حساب:':'» on Mujtamaai 🌟 chat, voice and camera — everything free, no account:'});
Object.assign(I18N.de, {'بس بين الأصدقاء':'nur zwischen Freunden','تعال جرّب مجتمعي 🌟 مجتمعات ودردشة وصوت وكاميرا، كل شي مجاني وبلا حساب:':'Probier Mujtamaai 🌟 Communities, Chat, Sprache und Kamera — alles kostenlos, kein Konto:','تعال انضم لمجتمع «':'Tritt der Community « bei: ','» في مجتمعي 🌟 دردشة وصوت وكاميرا، كل شي مجاني وبلا حساب:':'» auf Mujtamaai 🌟 Chat, Sprache und Kamera — alles kostenlos, kein Konto:'});
Object.assign(I18N.tr, {'بس بين الأصدقاء':'sadece arkadaşlar arasında','تعال جرّب مجتمعي 🌟 مجتمعات ودردشة وصوت وكاميرا، كل شي مجاني وبلا حساب:':'Mujtamaaiyi dene 🌟 topluluklar, sohbet, ses ve kamera — her şey ücretsiz, hesap yok:','تعال انضم لمجتمع «':'Şu topluluğa katıl «','» في مجتمعي 🌟 دردشة وصوت وكاميرا، كل شي مجاني وبلا حساب:':'» Mujtamaai üzerinde 🌟 sohbet, ses ve kamera — her şey ücretsiz, hesap yok:'});
Object.assign(I18N.en, {"مشاهدة معًا": "Watch together", "أنت تتحكم": "you control", "التحكم للقادة والمنسقين والمضيف": "Leaders, coordinators and the host control playback", "هالفيديو ما بيشتغل هنا": "This video won't play here", "صاحبه مانع تشغيله برا يوتيوب، مو ذنبك ولا ذنبنا": "Its owner blocked playback outside YouTube — not your fault or ours", "افتحه على يوتيوب": "Open it on YouTube", "جرّب رابط ثاني": "Try another link", "رابط يوتيوب": "YouTube link", "شغّل للكل": "Play for everyone", "جرّب واحد من هدول، بيشتغلوا هنا أكيد:": "Try one of these, they definitely play here:", "رجوع 10 ثواني": "Back 10 seconds", "تشغيل/إيقاف": "Play/pause", "تقديم 10 ثواني": "Forward 10 seconds", "إغلاق المشاهدة": "Close watch party", "مشاهدة شغالة": "watch party live", "بدأت المشاهدة، الكل يشوف معك": "Watch party started, everyone sees it with you", "انغلقت المشاهدة": "Watch party closed", "حط رابط يوتيوب": "Paste a YouTube link", "القادة والمنسقون والمضيف بس يقدروا يبدّلوا الفيديو": "Only leaders, coordinators and the host can change the video", "موسيقى هادية": "Calm music", "فيلم كرتون قصير": "Short cartoon film", "أول فيديو بيوتيوب": "First video on YouTube", "شلون أفتح مجتمع؟": "How do I create a community?", "شلون أفتح قروب؟": "How do I open a group?", "شلون أطلب مايك؟": "How do I request the mic?", "شلون أبعت هدية؟": "How do I send a gift?", "شلون أصير صديق حدا؟": "How do I become friends with someone?", "شلون أثبّت البرنامج؟": "How do I install the app?", "أنا مساعد البرنامج داخل مجتمعي، أجاوبك بقواعد جاهزة عن البرنامج —": "I am the in-app assistant, answering with ready rules about the app —", "مو ربط حي مع زين.": "not a live link to Zain.", "اكتب سؤالك للمساعد": "Write your question for the assistant", "متأكد تحذف هالقصة؟": "Delete this story?", "متأكد تشيل صورة الواجهة؟": "Remove the cover photo?", "متأكد تحذف هالمجتمع وكل منشوراته؟": "Delete this community and all its posts?", "متأكد تحذف هالمنشور؟": "Delete this post?", "تحذف صورة بروفايلك؟": "Delete your profile photo?", "تحظر هالشخص؟ ما عاد يقدر يراسلك خاص.": "Block this person? They will no longer be able to message you privately.", "متأكد تحذف قروب": "Delete the group", "ودردشته؟": "and its chat?", "من المجتمع؟": "from the community?", "من الصوت؟": "from voice?", "ما يقدر يرجع.": "They cannot come back.", "تشتري إطار": "Buy the frame", "عملة؟ رصيدك": "coins? Your balance is", "انسخ رابط الدعوة، ابعته لأصحابك": "Invitation link copied, send it to your friends", "انسخ الرابط، ابعته لأصحابك": "Link copied, send it to your friends", "صورة الواجهة جاهزة": "Cover photo ready", "انحطت صورة الواجهة": "Cover photo set", "الصورة جاهزة مع المنشور": "Photo ready with your post", "ما قدرنا نقرأ الصورة، جرّب صورة ثانية.": "We couldn't read that photo, try another one.", "حط اسمك وادخل كزائر من فوق أولًا": "Enter your name and join as a guest above first", "انحطت صورة بروفايلك": "Your profile photo is set", "اكتب عنوان أو نص المنشور.": "Write a post title or text.", "اننشر منشورك": "Your post is published", "انقبل طلبك، مايكك مفتوح هسه": "Request accepted, your mic is open now", "صاحب القروب رفض طلب المايك هالمرة": "The group host declined the mic request this time", "صاحب القروب سحب المايك": "The group host took the mic back", "كتمك المضيف أو المنسق أو القائد": "The host, coordinator or leader muted you", "انفك الكتم عنك": "You have been unmuted", "كتمك المشرف، ناطر يفك الكتم عنك": "A moderator muted you; wait for them to unmute you", "الكاميرا ما اشتغلت، دخلت صوت بس": "Camera didn't work, you joined with voice only", "لازم تسمح بالمايك: كبس «سماح» أو فعّله من إعدادات المتصفح.": "Allow the microphone: tap Allow or enable it in browser settings.", "ما لقينا مايك بجهازك.": "No microphone found on your device.", "ألغيت طلب المايك.": "Mic request cancelled.", "تثبّت مجتمعي مع تطبيقاتك": "Mujtamaai is installed with your apps", "مجتمعي مثبّت عندك أصلًا": "Mujtamaai is already installed", "حط اسمك وادخل": "Enter your name and join", "أهلًا بيك": "Welcome", "كل شي مجاني": "everything is free", "حط اسمك الجديد": "Enter your new name", "صار اسمك": "Your name is now", "اكتب اسم المستخدم وكلمة السر.": "Enter username and password.", "صار عندك حساب، أهلًا بيك": "You have an account now, welcome", "حط اسم القروب": "Enter the group name", "انفتح قروبك": "Your group is open", "انحذف القروب.": "Group deleted.", "اكتب شي بقصتك أو حط صورة": "Write something in your story or add a photo", "اننشرت قصتك، بتضل ٢٤ ساعة": "Your story is posted, it stays 24 hours", "انحذفت القصة.": "Story deleted.", "انشالت صورة الواجهة.": "Cover photo removed.", "انحفظ تعديل المجتمع": "Community changes saved", "انحظر العضو": "Member banned", "انطرد العضو": "Member kicked", "وصل بلاغك للمالك، شكرًا": "Your report reached the owner, thank you", "اكتب سؤال وخيارين على الأقل، كل خيار بسطر.": "Write a question and at least two options, one per line.", "اننشر الاستطلاع": "Poll published", "ادخل كزائر مجانًا حتى تصوّت.": "Join free as a guest to vote.", "انحفظ الويكي": "Wiki saved", "ادخل كزائر مجانًا من فوق أولًا.": "Join free as a guest above first.", "انضممت للمجتمع": "You joined the community", "تركت المجتمع.": "You left the community.", "صار مجتمعك جاهز": "Your community is ready", "انحذف المجتمع.": "Community deleted.", "ادخل كزائر مجانًا حتى تحط لايك.": "Join free as a guest to like.", "اكتب تعليقك.": "Write your comment.", "انحذف المنشور.": "Post deleted.", "طلعت من المحادثة الصوتية.": "You left the voice chat.", "متصفحك ما يدعم الموقع.": "Your browser does not support location.", "شفنا القريبين منك بمسافة تقريبية بس": "We found people near you, approximate distance only", "ما عطيت إذن الموقع، عادي — الميزة اختيارية.": "You didn't allow location, that's fine — it's optional.", "انوقفت الميزة وانحذف موقعك التقريبي.": "Feature turned off and your approximate location deleted.", "ما قدرنا نشوف القريبين.": "We couldn't see nearby people.", "اختر شخصًا تهديه": "Choose someone to gift", "انحذفت صورة البروفايل": "Profile photo deleted", "انقطعت المحادثة الصوتية.": "Voice chat disconnected.", "ما قدرنا نوصل المكالمة، جرّب كبس": "We couldn't connect the call, try tapping", "مرة ثانية.": "again.", "انحظرت من القروب": "You were banned from the group", "انطردت من الصوت": "You were kicked from voice", "لازم تسمح بالكاميرا: كبس «سماح» أو فعّلها من إعدادات المتصفح.": "Allow the camera: tap Allow or enable it in browser settings.", "ما لقينا كاميرا بجهازك.": "No camera found on your device.", "ما قدرنا نشغّل الكاميرا.": "We couldn't start the camera.", "متصفحك ما يدعم المحادثة الصوتية. جرّب Safari أو Chrome محدّث.": "Your browser does not support voice chat. Try updated Safari or Chrome.", "متصفحك ما يدعم الكاميرا.": "Your browser does not support the camera.", "صار خطأ، جرّب مرة ثانية.": "Something went wrong, try again.", "نقطة": "points", "يوم": "day", "منشور": "posts", "مجتمع": "communities"});
Object.assign(I18N.de, {"مشاهدة معًا": "Zusammen schauen", "أنت تتحكم": "du steuerst", "التحكم للقادة والمنسقين والمضيف": "Leiter, Koordinatoren und Host steuern die Wiedergabe", "هالفيديو ما بيشتغل هنا": "Dieses Video spielt hier nicht", "صاحبه مانع تشغيله برا يوتيوب، مو ذنبك ولا ذنبنا": "Der Inhaber hat die Wiedergabe außerhalb von YouTube blockiert — nicht deine oder unsere Schuld", "افتحه على يوتيوب": "Auf YouTube öffnen", "جرّب رابط ثاني": "Anderen Link versuchen", "رابط يوتيوب": "YouTube-Link", "شغّل للكل": "Für alle abspielen", "جرّب واحد من هدول، بيشتغلوا هنا أكيد:": "Probier eins davon, die spielen hier sicher:", "رجوع 10 ثواني": "10 Sekunden zurück", "تشغيل/إيقاف": "Abspielen/Pause", "تقديم 10 ثواني": "10 Sekunden vor", "إغلاق المشاهدة": "Watchparty schließen", "مشاهدة شغالة": "Watchparty läuft", "بدأت المشاهدة، الكل يشوف معك": "Watchparty gestartet, alle schauen mit", "انغلقت المشاهدة": "Watchparty geschlossen", "حط رابط يوتيوب": "Füge einen YouTube-Link ein", "القادة والمنسقون والمضيف بس يقدروا يبدّلوا الفيديو": "Nur Leiter, Koordinatoren und Host können das Video wechseln", "موسيقى هادية": "Ruhige Musik", "فيلم كرتون قصير": "Kurzer Trickfilm", "أول فيديو بيوتيوب": "Erstes Video auf YouTube", "شلون أفتح مجتمع؟": "Wie erstelle ich eine Community?", "شلون أفتح قروب؟": "Wie eröffne ich eine Gruppe?", "شلون أطلب مايك؟": "Wie frage ich das Mikrofon an?", "شلون أبعت هدية؟": "Wie sende ich ein Geschenk?", "شلون أصير صديق حدا؟": "Wie werde ich mit jemandem befreundet?", "شلون أثبّت البرنامج؟": "Wie installiere ich die App?", "أنا مساعد البرنامج داخل مجتمعي، أجاوبك بقواعد جاهزة عن البرنامج —": "Ich bin der Assistent in der App und antworte mit fertigen Regeln zur App —", "مو ربط حي مع زين.": "keine Live-Verbindung zu Zain.", "اكتب سؤالك للمساعد": "Schreib deine Frage an den Assistenten", "متأكد تحذف هالقصة؟": "Diese Story löschen?", "متأكد تشيل صورة الواجهة؟": "Titelbild entfernen?", "متأكد تحذف هالمجتمع وكل منشوراته؟": "Diese Community und alle Beiträge löschen?", "متأكد تحذف هالمنشور؟": "Diesen Beitrag löschen?", "تحذف صورة بروفايلك؟": "Dein Profilbild löschen?", "تحظر هالشخص؟ ما عاد يقدر يراسلك خاص.": "Diese Person sperren? Sie kann dir dann nicht mehr privat schreiben.", "متأكد تحذف قروب": "Die Gruppe löschen", "ودردشته؟": "und ihren Chat?", "من المجتمع؟": "aus der Community?", "من الصوت؟": "aus dem Sprachchat?", "ما يقدر يرجع.": "Die Person kann nicht zurückkommen.", "تشتري إطار": "Den Rahmen kaufen", "عملة؟ رصيدك": "Münzen? Dein Guthaben ist", "انسخ رابط الدعوة، ابعته لأصحابك": "Einladungslink kopiert, schick ihn deinen Freunden", "انسخ الرابط، ابعته لأصحابك": "Link kopiert, schick ihn deinen Freunden", "صورة الواجهة جاهزة": "Titelbild bereit", "انحطت صورة الواجهة": "Titelbild gesetzt", "الصورة جاهزة مع المنشور": "Foto bereit für deinen Beitrag", "ما قدرنا نقرأ الصورة، جرّب صورة ثانية.": "Wir konnten das Foto nicht lesen, versuch ein anderes.", "حط اسمك وادخل كزائر من فوق أولًا": "Gib zuerst oben deinen Namen ein und tritt als Gast bei", "انحطت صورة بروفايلك": "Dein Profilbild ist gesetzt", "اكتب عنوان أو نص المنشور.": "Schreib einen Titel oder Text für den Beitrag.", "اننشر منشورك": "Dein Beitrag ist veröffentlicht", "انقبل طلبك، مايكك مفتوح هسه": "Anfrage angenommen, dein Mikrofon ist jetzt offen", "صاحب القروب رفض طلب المايك هالمرة": "Der Gruppenhost hat die Mikrofonanfrage diesmal abgelehnt", "صاحب القروب سحب المايك": "Der Gruppenhost hat das Mikrofon entzogen", "كتمك المضيف أو المنسق أو القائد": "Host, Koordinator oder Leiter hat dich stummgeschaltet", "انفك الكتم عنك": "Deine Stummschaltung wurde aufgehoben", "كتمك المشرف، ناطر يفك الكتم عنك": "Ein Moderator hat dich stummgeschaltet; warte, bis er es aufhebt", "الكاميرا ما اشتغلت، دخلت صوت بس": "Kamera ging nicht, du bist nur mit Sprache drin", "لازم تسمح بالمايك: كبس «سماح» أو فعّله من إعدادات المتصفح.": "Erlaube das Mikrofon: tippe auf Zulassen oder aktiviere es in den Browsereinstellungen.", "ما لقينا مايك بجهازك.": "Kein Mikrofon auf deinem Gerät gefunden.", "ألغيت طلب المايك.": "Mikrofonanfrage abgebrochen.", "تثبّت مجتمعي مع تطبيقاتك": "Mujtamaai ist mit deinen Apps installiert", "مجتمعي مثبّت عندك أصلًا": "Mujtamaai ist schon installiert", "حط اسمك وادخل": "Gib deinen Namen ein und tritt bei", "أهلًا بيك": "Willkommen", "كل شي مجاني": "alles ist kostenlos", "حط اسمك الجديد": "Gib deinen neuen Namen ein", "صار اسمك": "Dein Name ist jetzt", "اكتب اسم المستخدم وكلمة السر.": "Gib Benutzername und Passwort ein.", "صار عندك حساب، أهلًا بيك": "Du hast jetzt ein Konto, willkommen", "حط اسم القروب": "Gib den Gruppennamen ein", "انفتح قروبك": "Deine Gruppe ist eröffnet", "انحذف القروب.": "Gruppe gelöscht.", "اكتب شي بقصتك أو حط صورة": "Schreib etwas in deine Story oder füge ein Foto hinzu", "اننشرت قصتك، بتضل ٢٤ ساعة": "Deine Story ist gepostet, sie bleibt 24 Stunden", "انحذفت القصة.": "Story gelöscht.", "انشالت صورة الواجهة.": "Titelbild entfernt.", "انحفظ تعديل المجتمع": "Community-Änderungen gespeichert", "انحظر العضو": "Mitglied gesperrt", "انطرد العضو": "Mitglied rausgeworfen", "وصل بلاغك للمالك، شكرًا": "Deine Meldung erreichte den Inhaber, danke", "اكتب سؤال وخيارين على الأقل، كل خيار بسطر.": "Schreib eine Frage und mindestens zwei Optionen, eine pro Zeile.", "اننشر الاستطلاع": "Umfrage veröffentlicht", "ادخل كزائر مجانًا حتى تصوّت.": "Tritt kostenlos als Gast bei, um abzustimmen.", "انحفظ الويكي": "Wiki gespeichert", "ادخل كزائر مجانًا من فوق أولًا.": "Tritt zuerst oben kostenlos als Gast bei.", "انضممت للمجتمع": "Du bist der Community beigetreten", "تركت المجتمع.": "Du hast die Community verlassen.", "صار مجتمعك جاهز": "Deine Community ist bereit", "انحذف المجتمع.": "Community gelöscht.", "ادخل كزائر مجانًا حتى تحط لايك.": "Tritt kostenlos als Gast bei, um zu liken.", "اكتب تعليقك.": "Schreib deinen Kommentar.", "انحذف المنشور.": "Beitrag gelöscht.", "طلعت من المحادثة الصوتية.": "Du hast den Sprachchat verlassen.", "متصفحك ما يدعم الموقع.": "Dein Browser unterstützt keinen Standort.", "شفنا القريبين منك بمسافة تقريبية بس": "Wir fanden Leute in deiner Nähe, nur ungefähre Entfernung", "ما عطيت إذن الموقع، عادي — الميزة اختيارية.": "Du hast keinen Standort erlaubt, kein Problem — es ist optional.", "انوقفت الميزة وانحذف موقعك التقريبي.": "Funktion ausgeschaltet und dein ungefährer Standort gelöscht.", "ما قدرنا نشوف القريبين.": "Wir konnten keine Leute in der Nähe sehen.", "اختر شخصًا تهديه": "Wähle jemanden für das Geschenk", "انحذفت صورة البروفايل": "Profilbild gelöscht", "انقطعت المحادثة الصوتية.": "Sprachchat getrennt.", "ما قدرنا نوصل المكالمة، جرّب كبس": "Wir konnten den Anruf nicht verbinden, tippe auf", "مرة ثانية.": "noch einmal.", "انحظرت من القروب": "Du wurdest aus der Gruppe gesperrt", "انطردت من الصوت": "Du wurdest aus dem Sprachchat geworfen", "لازم تسمح بالكاميرا: كبس «سماح» أو فعّلها من إعدادات المتصفح.": "Erlaube die Kamera: tippe auf Zulassen oder aktiviere sie in den Browsereinstellungen.", "ما لقينا كاميرا بجهازك.": "Keine Kamera auf deinem Gerät gefunden.", "ما قدرنا نشغّل الكاميرا.": "Wir konnten die Kamera nicht starten.", "متصفحك ما يدعم المحادثة الصوتية. جرّب Safari أو Chrome محدّث.": "Dein Browser unterstützt keinen Sprachchat. Versuch aktuelles Safari oder Chrome.", "متصفحك ما يدعم الكاميرا.": "Dein Browser unterstützt die Kamera nicht.", "صار خطأ، جرّب مرة ثانية.": "Etwas ist schiefgelaufen, versuch es noch einmal.", "نقطة": "Punkte", "يوم": "Tag", "منشور": "Beiträge", "مجتمع": "Communities"});
Object.assign(I18N.tr, {"مشاهدة معًا": "Birlikte izle", "أنت تتحكم": "sen kontrol ediyorsun", "التحكم للقادة والمنسقين والمضيف": "Kontrol liderlerde, koordinatörlerde ve ev sahibinde", "هالفيديو ما بيشتغل هنا": "Bu video burada oynamıyor", "صاحبه مانع تشغيله برا يوتيوب، مو ذنبك ولا ذنبنا": "Sahibi YouTube dışında oynatmayı engellemiş — senin de bizim de suçumuz değil", "افتحه على يوتيوب": "YouTube'da aç", "جرّب رابط ثاني": "Başka bağlantı dene", "رابط يوتيوب": "YouTube bağlantısı", "شغّل للكل": "Herkes için oynat", "جرّب واحد من هدول، بيشتغلوا هنا أكيد:": "Bunlardan birini dene, burada kesin oynarlar:", "رجوع 10 ثواني": "10 saniye geri", "تشغيل/إيقاف": "Oynat/duraklat", "تقديم 10 ثواني": "10 saniye ileri", "إغلاق المشاهدة": "İzlemeyi kapat", "مشاهدة شغالة": "izleme açık", "بدأت المشاهدة، الكل يشوف معك": "İzleme başladı, herkes seninle izliyor", "انغلقت المشاهدة": "İzleme kapatıldı", "حط رابط يوتيوب": "YouTube bağlantısı yapıştır", "القادة والمنسقون والمضيف بس يقدروا يبدّلوا الفيديو": "Videoyu sadece liderler, koordinatörler ve ev sahibi değiştirebilir", "موسيقى هادية": "Sakin müzik", "فيلم كرتون قصير": "Kısa çizgi film", "أول فيديو بيوتيوب": "YouTube'daki ilk video", "شلون أفتح مجتمع؟": "Nasıl topluluk açarım?", "شلون أفتح قروب؟": "Nasıl grup açarım?", "شلون أطلب مايك؟": "Mikrofonu nasıl isterim?", "شلون أبعت هدية؟": "Nasıl hediye gönderirim?", "شلون أصير صديق حدا؟": "Birisiyle nasıl arkadaş olurum?", "شلون أثبّت البرنامج؟": "Uygulamayı nasıl yüklerim?", "أنا مساعد البرنامج داخل مجتمعي، أجاوبك بقواعد جاهزة عن البرنامج —": "Ben uygulama içi yardımcıyım, hazır kurallarla cevap veririm —", "مو ربط حي مع زين.": "Zain ile canlı bağlantı değil.", "اكتب سؤالك للمساعد": "Yardımcıya sorunu yaz", "متأكد تحذف هالقصة؟": "Bu hikâye silinsin mi?", "متأكد تشيل صورة الواجهة؟": "Kapak fotoğrafı kaldırılsın mı?", "متأكد تحذف هالمجتمع وكل منشوراته؟": "Bu topluluk ve tüm gönderileri silinsin mi?", "متأكد تحذف هالمنشور؟": "Bu gönderi silinsin mi?", "تحذف صورة بروفايلك؟": "Profil fotoğrafın silinsin mi?", "تحظر هالشخص؟ ما عاد يقدر يراسلك خاص.": "Bu kişi engellensin mi? Artık sana özel mesaj atamaz.", "متأكد تحذف قروب": "Şu grup silinsin mi:", "ودردشته؟": "ve sohbeti?", "من المجتمع؟": "topluluktan?", "من الصوت؟": "sesten?", "ما يقدر يرجع.": "Geri gelemez.", "تشتري إطار": "Şu çerçeveyi al:", "عملة؟ رصيدك": "jeton? Bakiyen", "انسخ رابط الدعوة، ابعته لأصحابك": "Davet bağlantısı kopyalandı, arkadaşlarına gönder", "انسخ الرابط، ابعته لأصحابك": "Bağlantı kopyalandı, arkadaşlarına gönder", "صورة الواجهة جاهزة": "Kapak fotoğrafı hazır", "انحطت صورة الواجهة": "Kapak fotoğrafı kondu", "الصورة جاهزة مع المنشور": "Fotoğraf gönderinle hazır", "ما قدرنا نقرأ الصورة، جرّب صورة ثانية.": "Fotoğrafı okuyamadık, başka birini dene.", "حط اسمك وادخل كزائر من فوق أولًا": "Önce yukarıdan adını yazıp misafir olarak gir", "انحطت صورة بروفايلك": "Profil fotoğrafın kondu", "اكتب عنوان أو نص المنشور.": "Gönderi başlığı veya metni yaz.", "اننشر منشورك": "Gönderin yayınlandı", "انقبل طلبك، مايكك مفتوح هسه": "İsteğin kabul edildi, mikrofonun şimdi açık", "صاحب القروب رفض طلب المايك هالمرة": "Grup ev sahibi mikrofon isteğini bu sefer reddetti", "صاحب القروب سحب المايك": "Grup ev sahibi mikrofonu geri aldı", "كتمك المضيف أو المنسق أو القائد": "Ev sahibi, koordinatör veya lider seni sessize aldı", "انفك الكتم عنك": "Sessizin açıldı", "كتمك المشرف، ناطر يفك الكتم عنك": "Bir yönetici seni sessize aldı; açmasını bekle", "الكاميرا ما اشتغلت، دخلت صوت بس": "Kamera çalışmadı, sadece sesle girdin", "لازم تسمح بالمايك: كبس «سماح» أو فعّله من إعدادات المتصفح.": "Mikrofona izin ver: İzin Ver düğmesine dokun veya tarayıcı ayarlarından etkinleştir.", "ما لقينا مايك بجهازك.": "Cihazında mikrofon bulunamadı.", "ألغيت طلب المايك.": "Mikrofon isteği iptal edildi.", "تثبّت مجتمعي مع تطبيقاتك": "Mujtamaai uygulamalarınla yüklendi", "مجتمعي مثبّت عندك أصلًا": "Mujtamaai zaten yüklü", "حط اسمك وادخل": "Adını yaz ve gir", "أهلًا بيك": "Hoş geldin", "كل شي مجاني": "her şey ücretsiz", "حط اسمك الجديد": "Yeni adını yaz", "صار اسمك": "Adın artık", "اكتب اسم المستخدم وكلمة السر.": "Kullanıcı adı ve şifreyi yaz.", "صار عندك حساب، أهلًا بيك": "Artık hesabın var, hoş geldin", "حط اسم القروب": "Grup adını yaz", "انفتح قروبك": "Grubun açıldı", "انحذف القروب.": "Grup silindi.", "اكتب شي بقصتك أو حط صورة": "Hikâyene bir şey yaz veya fotoğraf ekle", "اننشرت قصتك، بتضل ٢٤ ساعة": "Hikâyen yayınlandı, 24 saat kalır", "انحذفت القصة.": "Hikâye silindi.", "انشالت صورة الواجهة.": "Kapak fotoğrafı kaldırıldı.", "انحفظ تعديل المجتمع": "Topluluk değişiklikleri kaydedildi", "انحظر العضو": "Üye yasaklandı", "انطرد العضو": "Üye atıldı", "وصل بلاغك للمالك، شكرًا": "Bildirimin sahibe ulaştı, teşekkürler", "اكتب سؤال وخيارين على الأقل، كل خيار بسطر.": "Bir soru ve en az iki seçenek yaz, her satıra bir tane.", "اننشر الاستطلاع": "Anket yayınlandı", "ادخل كزائر مجانًا حتى تصوّت.": "Oy vermek için misafir olarak ücretsiz gir.", "انحفظ الويكي": "Viki kaydedildi", "ادخل كزائر مجانًا من فوق أولًا.": "Önce yukarıdan misafir olarak ücretsiz gir.", "انضممت للمجتمع": "Topluluğa katıldın", "تركت المجتمع.": "Topluluktan ayrıldın.", "صار مجتمعك جاهز": "Topluluğun hazır", "انحذف المجتمع.": "Topluluk silindi.", "ادخل كزائر مجانًا حتى تحط لايك.": "Beğenmek için misafir olarak ücretsiz gir.", "اكتب تعليقك.": "Yorumunu yaz.", "انحذف المنشور.": "Gönderi silindi.", "طلعت من المحادثة الصوتية.": "Sesli sohbetten ayrıldın.", "متصفحك ما يدعم الموقع.": "Tarayıcın konumu desteklemiyor.", "شفنا القريبين منك بمسافة تقريبية بس": "Yakınındaki kişileri bulduk, sadece yaklaşık mesafe", "ما عطيت إذن الموقع، عادي — الميزة اختيارية.": "Konuma izin vermedin, sorun değil — isteğe bağlı.", "انوقفت الميزة وانحذف موقعك التقريبي.": "Özellik kapatıldı ve yaklaşık konumun silindi.", "ما قدرنا نشوف القريبين.": "Yakındakileri göremedik.", "اختر شخصًا تهديه": "Hediye verecek birini seç", "انحذفت صورة البروفايل": "Profil fotoğrafı silindi", "انقطعت المحادثة الصوتية.": "Sesli sohbet koptu.", "ما قدرنا نوصل المكالمة، جرّب كبس": "Aramayı bağlayamadık, şuna dokunmayı dene:", "مرة ثانية.": "tekrar.", "انحظرت من القروب": "Gruptan yasaklandın", "انطردت من الصوت": "Sesten atıldın", "لازم تسمح بالكاميرا: كبس «سماح» أو فعّلها من إعدادات المتصفح.": "Kameraya izin ver: İzin Ver düğmesine dokun veya tarayıcı ayarlarından etkinleştir.", "ما لقينا كاميرا بجهازك.": "Cihazında kamera bulunamadı.", "ما قدرنا نشغّل الكاميرا.": "Kamerayı başlatamadık.", "متصفحك ما يدعم المحادثة الصوتية. جرّب Safari أو Chrome محدّث.": "Tarayıcın sesli sohbeti desteklemiyor. Güncel Safari veya Chrome dene.", "متصفحك ما يدعم الكاميرا.": "Tarayıcın kamerayı desteklemiyor.", "صار خطأ، جرّب مرة ثانية.": "Bir hata oldu, tekrar dene.", "نقطة": "puan", "يوم": "gün", "منشور": "gönderi", "مجتمع": "topluluk"});
Object.assign(I18N.en, {'تطرد':'Kick','تحظر':'Ban'});
Object.assign(I18N.de, {'تطرد':'Rauswerfen','تحظر':'Sperren'});
Object.assign(I18N.tr, {'تطرد':'At','تحظر':'Yasakla'});
Object.assign(I18N.en, {'اختر صورة أو GIF متحركة':'Choose a photo or animated GIF','صورة واجهة أو GIF':'Cover photo or GIF','حط صورة واجهة أو GIF':'Add a cover photo or GIF','شيل صورة الواجهة':'Remove cover photo','الصورة المتحركة كبيرة، اختر GIF أصغر من 600 كيلوبايت تقريبًا حتى تضل خفيفة.':'That animated image is too big — choose a GIF under about 600 KB so it stays light.'});
Object.assign(I18N.de, {'اختر صورة أو GIF متحركة':'Foto oder animiertes GIF wählen','صورة واجهة أو GIF':'Titelbild oder GIF','حط صورة واجهة أو GIF':'Titelbild oder GIF hinzufügen','شيل صورة الواجهة':'Titelbild entfernen','الصورة المتحركة كبيرة، اختر GIF أصغر من 600 كيلوبايت تقريبًا حتى تضل خفيفة.':'Das animierte Bild ist zu groß — wähle ein GIF unter ca. 600 KB, damit es leicht bleibt.'});
Object.assign(I18N.tr, {'اختر صورة أو GIF متحركة':'Fotoğraf veya hareketli GIF seç','صورة واجهة أو GIF':'Kapak fotoğrafı veya GIF','حط صورة واجهة أو GIF':'Kapak fotoğrafı veya GIF ekle','شيل صورة الواجهة':'Kapak fotoğrafını kaldır','الصورة المتحركة كبيرة، اختر GIF أصغر من 600 كيلوبايت تقريبًا حتى تضل خفيفة.':'Hareketli görsel çok büyük — hafif kalması için yaklaşık 600 KB altı bir GIF seç.'});
Object.assign(I18N.en, {'عيّنه مضيف':'Make host','إزالة مضيف':'Remove host','المضيفون':'Hosts','صار مضيف القروب':'is now a group host','انشالت مضيفيته':'host removed'});
Object.assign(I18N.de, {'عيّنه مضيف':'Zum Host machen','إزالة مضيف':'Host entfernen','المضيفون':'Hosts','صار مضيف القروب':'ist jetzt Gruppen-Host','انشالت مضيفيته':'Host entfernt'});
Object.assign(I18N.tr, {'عيّنه مضيف':'Ev sahibi yap','إزالة مضيف':'Ev sahipliğini kaldır','المضيفون':'Ev sahipleri','صار مضيف القروب':'artık grup ev sahibi','انشالت مضيفيته':'ev sahipliği kaldırıldı'});
Object.assign(I18N.en, {'اكتب اسم أغنية أو أي شي':'Type a song name or anything','ابحث':'Search','عم نبحث':'Searching','ما لقينا شي، جرّب كلمات ثانية':'Nothing found, try other words','اكتب اسم الأغنية أو أي شي بدك ياه':'Type the song name or anything you want','جرّب أغنية ثانية':'Try another song','هداياك مجانًا كمالك':'Your gifts are free as owner','مجانًا':'free','تقدر تهدي أي شخص بالقروب مجانًا، حتى الزائر باسمه':'You can gift anyone in the group for free, even a guest by name'});
Object.assign(I18N.de, {'اكتب اسم أغنية أو أي شي':'Songname oder irgendetwas eingeben','ابحث':'Suchen','عم نبحث':'Suche läuft','ما لقينا شي، جرّب كلمات ثانية':'Nichts gefunden, versuch andere Wörter','اكتب اسم الأغنية أو أي شي بدك ياه':'Gib den Songnamen oder irgendetwas ein','جرّب أغنية ثانية':'Anderen Song versuchen','هداياك مجانًا كمالك':'Deine Geschenke sind als Inhaber kostenlos','مجانًا':'kostenlos','تقدر تهدي أي شخص بالقروب مجانًا، حتى الزائر باسمه':'Du kannst jedem in der Gruppe kostenlos schenken, auch einem Gast'});
Object.assign(I18N.tr, {'اكتب اسم أغنية أو أي شي':'Şarkı adı veya herhangi bir şey yaz','ابحث':'Ara','عم نبحث':'Aranıyor','ما لقينا شي، جرّب كلمات ثانية':'Bir şey bulunamadı, başka kelimeler dene','اكتب اسم الأغنية أو أي شي بدك ياه':'Şarkı adını veya istediğin herhangi bir şeyi yaz','جرّب أغنية ثانية':'Başka şarkı dene','هداياك مجانًا كمالك':'Sahip olarak hediyelerin ücretsiz','مجانًا':'ücretsiz','تقدر تهدي أي شخص بالقروب مجانًا، حتى الزائر باسمه':'Gruptaki herkese ücretsiz hediye verebilirsin, misafire bile'});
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
const I18N_KEYS = {};
for (const l of ['en', 'de', 'tr']) {
  I18N_KEYS[l] = Object.keys(I18N[l]).sort((a, b) => b.length - a.length);
}
const I18N_PATTERNS = {
  en: [[/قبل (\d+) دقيقة/g, '$1 min ago'], [/قبل (\d+) ساعة/g, '$1 h ago'],
    [/قبل (\d+) يوم/g, '$1 d ago'], [/(\d+) بالصوت هسه/g, '$1 in voice now'],
    [/(\d+) بالصوت/g, '$1 in voice'], [/(\d+) عضو/g, '$1 members'],
    [/(\d+) منشور/g, '$1 posts'], [/(\d+) نقطة/g, '$1 points'],
    [/مستوى (\d+)/g, 'Level $1'], [/(\d+) عملة/g, '$1 coins'],
    [/(\d+) استطلاع/g, '$1 polls'], [/(\d+) صوت/g, '$1 votes'],
    [/(\d+) يوم متتالي/g, '$1 day streak'], [/(\d+) يوم/g, '$1 days']],
  de: [[/قبل (\d+) دقيقة/g, 'vor $1 Min.'], [/قبل (\d+) ساعة/g, 'vor $1 Std.'],
    [/قبل (\d+) يوم/g, 'vor $1 Tagen'], [/(\d+) بالصوت هسه/g, '$1 jetzt im Sprachchat'],
    [/(\d+) بالصوت/g, '$1 im Sprachchat'], [/(\d+) عضو/g, '$1 Mitglieder'],
    [/(\d+) منشور/g, '$1 Beiträge'], [/(\d+) نقطة/g, '$1 Punkte'],
    [/مستوى (\d+)/g, 'Level $1'], [/(\d+) عملة/g, '$1 Münzen'],
    [/(\d+) استطلاع/g, '$1 Umfragen'], [/(\d+) صوت/g, '$1 Stimmen'],
    [/(\d+) يوم متتالي/g, '$1 Tage Serie'], [/(\d+) يوم/g, '$1 Tage']],
  tr: [[/قبل (\d+) دقيقة/g, '$1 dk önce'], [/قبل (\d+) ساعة/g, '$1 sa önce'],
    [/قبل (\d+) يوم/g, '$1 gün önce'], [/(\d+) بالصوت هسه/g, '$1 kişi şimdi seste'],
    [/(\d+) بالصوت/g, '$1 kişi seste'], [/(\d+) عضو/g, '$1 üye'],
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
  if (line) line.textContent = trText('كل شي مجاني إلا الهدايا والإطارات والفقاعات 🎁🖼️💬');
  document.title = lang === 'ar' ? 'مجتمعي 🌟' : 'Mujtamaai 🌟 مجتمعي';
  scheduleTranslate();
}
function rerenderCurrent() {
  renderAuth(); paintChatBadge(); paintNotifBadge();
  if (view === 'comm' && commTab === 'room' && watch.active &&
      document.getElementById('watchFrame')) {
    // إعادة الرسم تدمّر إطار المشاهدة؛ الترجمة بمكانها تكفي والفيديو يضل شغال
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
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('ما قدرنا نقرأ الصورة، جرّب صورة ثانية.')); };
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
      throw new Error('الصورة المتحركة كبيرة، اختر GIF أصغر من 600 كيلوبايت تقريبًا حتى تضل خفيفة.');
    }
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        const out = String(r.result || '');
        if (out.startsWith('data:image/gif;base64,')) resolve(out);
        else reject(new Error('ما قدرنا نقرأ الصورة، جرّب صورة ثانية.'));
      };
      r.onerror = () => reject(new Error('ما قدرنا نقرأ الصورة، جرّب صورة ثانية.'));
      r.readAsDataURL(file);
    });
  }
  const img = await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('ما قدرنا نقرأ الصورة، جرّب صورة ثانية.')); };
    im.src = url;
  });
  // قصّ عريض 16:9 من الوسط وضغط، حتى تبين حلوة بواجهة المجتمع/القروب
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
  if (m < 1) return 'هسه';
  if (m < 60) return 'قبل ' + m + ' دقيقة';
  const h = Math.floor(m / 60);
  if (h < 24) return 'قبل ' + h + ' ساعة';
  return 'قبل ' + Math.floor(h / 24) + ' يوم';
};
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = trText(msg); t.hidden = false;
  setTimeout(() => { t.hidden = true; }, 3200);
}
function inviteUrl(commId, groupId) {
  return location.origin + '/videos.html?v=44&lang=' + lang + (commId ? '&comm=' + encodeURIComponent(commId) : '') +
    (groupId ? '&group=' + encodeURIComponent(groupId) : '');
}
async function shareInvite(commId, name, groupId) {
  const url = inviteUrl(commId, groupId);
  const text = trText(commId
    ? 'تعال انضم لمجتمع «' + name + '» في مجتمعي 🌟 دردشة وصوت وكاميرا، كل شي مجاني وبلا حساب:'
    : 'تعال جرّب مجتمعي 🌟 مجتمعات ودردشة وصوت وكاميرا، كل شي مجاني وبلا حساب:');
  try {
    if (navigator.share) { await navigator.share({ title: 'مجتمعي 🌟', text, url }); }
    else {
      await navigator.clipboard.writeText(text + ' ' + url);
      toast('📋 انسخ رابط الدعوة، ابعته لأصحابك');
    }
    try { localStorage.setItem('majtamaiShared', '1'); } catch (e) {}
  } catch (e) { /* المستخدم لغى المشاركة */ }
}
async function copyInvite(commId, groupId) {
  const url = inviteUrl(commId, groupId);
  try {
    await navigator.clipboard.writeText(url);
    toast('📋 انسخ الرابط، ابعته لأصحابك');
  } catch (e) {
    prompt('انسخ رابط القروب:', url);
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
// هوية زائر محفوظة لكل اسم على هالجهاز: تغيير الاسم = هوية جديدة بلا مناصب قديمة،
// والرجوع للاسم القديم من نفس الجهاز يرجّع هوية صاحبه ومنصبه. الاسم لحاله ما يعطي منصب.
function guestNameKey(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}
function guestStore() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem('majtamaiGuest') || 'null'); } catch (e) {}
  if (!raw || typeof raw !== 'object') return { active: false, current: '', identities: {} };
  if (raw.identities && typeof raw.identities === 'object') {
    return { active: raw.active !== false, current: String(raw.current || ''), identities: raw.identities };
  }
  // ترحيل الشكل القديم: هوية وحدة {id, name}
  if (raw.id) {
    const name = String(raw.name || 'زائر').trim().slice(0, 24) || 'زائر';
    const key = guestNameKey(name);
    return { active: raw.active !== false, current: key,
      identities: { [key]: { id: String(raw.id), name, lastUsed: Date.now() } } };
  }
  return { active: false, current: '', identities: {} };
}
function saveGuestStore(store) {
  try { localStorage.setItem('majtamaiGuest', JSON.stringify(store)); } catch (e) {}
}
function guestIdentity() {
  const store = guestStore();
  if (!store.active) return null;
  const g = store.identities[store.current];
  return g && g.id ? { id: g.id, name: g.name, active: true } : null;
}
function ensureGuest(name) {
  const store = guestStore();
  let clean = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  // بلا اسم: لا تنشئ هوية «زائر» جديدة تسرق الملكية بعد الخروج.
  // رجّع آخر هوية باسم محفوظة على الجهاز حتى تضل ملكية القروب والمنتدى لصاحبها.
  if (!clean) {
    const named = Object.values(store.identities || {})
      .filter((g) => g && g.id && g.name && g.name !== 'زائر')
      .sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0))[0];
    if (named) clean = named.name;
  }
  if (!clean || /^زائر [A-Z0-9]{4}$/.test(clean)) clean = 'زائر';
  const key = guestNameKey(clean);
  let g = store.identities[key];
  if (!g || !g.id) {
    const rand = (window.crypto && crypto.randomUUID)
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
    g = { id: rand.slice(0, 32), name: clean, lastUsed: Date.now() };
    store.identities[key] = g;
  }
  g.name = clean;
  g.lastUsed = Date.now();
  store.current = key;
  store.active = true;
  const keys = Object.keys(store.identities);
  if (keys.length > 50) {
    keys.filter((k) => k !== key)
      .sort((a, b) => (store.identities[a].lastUsed || 0) - (store.identities[b].lastUsed || 0))
      .slice(0, keys.length - 50)
      .forEach((k) => { delete store.identities[k]; });
  }
  saveGuestStore(store);
  return { id: g.id, name: g.name, active: true };
}
async function api(path, body) {
  const g = guestIdentity();
  const guestHeaders = g && g.id && g.active !== false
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
    trText('كل شي مجاني إلا الهدايا والإطارات والفقاعات 🎁🖼️💬');
  renderAuth();
}
function accountBoxHtml() {
  return '<div id="accountBox" class="accountBox" hidden>' +
    '<input id="authUser" placeholder="اسم المستخدم" autocomplete="username">' +
    '<input id="authPass" type="password" placeholder="كلمة السر" autocomplete="current-password">' +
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
    '<div class="meCardMain"><b class="meCardName">' + (me.isOwner ? '👑 ' : '') + esc(me.username) + '</b>' +
    '<div class="meCardStats">' +
    '<span><b>⭐ ' + xp.level + '</b> المستوى</span>' +
    '<span><b>' + xp.points + '</b> نقطة</span>' +
    '<span><b>' + (me.followers || 0) + '</b> متابِع</span>' +
    '<span><b>' + (me.following || 0) + '</b> يتابع</span>' +
    (xp.streak ? '<span><b>🔥 ' + xp.streak + '</b> يوم</span>' : '') +
    '</div></div></div>';
}
function renderAuth() {
  if (data.me && !data.me.isGuest) {
    authBar.innerHTML = meCardHtml() +
      '<div class="row smallRow meCardLinks"><button class="linkBtn" data-act="logout">تسجيل الخروج</button></div>';
  } else if (data.me && data.me.isGuest) {
    authBar.innerHTML = meCardHtml() +
      '<div id="renameBox" class="row" hidden><input id="guestNameEdit" class="growInput" placeholder="اسمك" value="' + esc(data.me.username === 'زائر' ? '' : data.me.username) + '">' +
      '<button class="btn green" data-act="guestRename">✏️ غيّر اسمي</button></div>' +
      '<div class="row smallRow meCardLinks"><button class="linkBtn" data-act="toggleRename">✏️ غيّر اسمي</button>' +
      '<button class="linkBtn" data-act="toggleAccount">عندي حساب</button>' +
      '<button class="linkBtn" data-act="guestLogout">خروج الزائر</button></div>' +
      accountBoxHtml();
  } else {
    authBar.innerHTML = '<div class="auth"><p>🌟 حط اسمك وادخل كزائر مجانًا — بلا كلمة سر وبلا حساب.</p>' +
      '<div class="row"><input id="guestName" class="growInput" placeholder="اسمك">' +
      '<button class="btn green" data-act="guestEnter">🚪 ادخل</button></div>' +
      '<div class="row smallRow"><button class="linkBtn" data-act="toggleAccount">عندي حساب</button></div>' +
      accountBoxHtml() + '</div>';
  }
}
function setNav() {
  document.querySelectorAll('.bar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.nav === view);
  });
  // بقلب الكروب الشاشة للكروب بس: بلا رأس عام ولا زر تثبيت ولا صندوق دخول
  document.body.classList.toggle('inComm', view === 'comm');
}
function postHtml(p) {
  const c = commById(p.commId);
  const mine = data.me && (data.me.isOwner || data.me.username.toLowerCase() === p.author.toLowerCase());
  const comments = openComments[p.id]
    ? '<div class="comments">' +
      (p.comments.length ? p.comments.map((cm) =>
        '<div class="comment">' + avatarImg(cm.authorAvatar, 'avaImg inlineAva', cm.authorFrame) + '<b>' + esc(cm.author) + '</b> ' + esc(cm.text) +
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
    (p.authorAvatar ? avatarImg(p.authorAvatar, 'avaImg inlineAva', p.authorFrame) : (p.author === data.owner ? '👑 ' : '👤 ')) + esc(p.author) + '</button> · ' +
    (c ? esc(c.icon) + ' ' + esc(c.name) + ' · ' : '') + timeAgo(p.at) +
    (p.pinned ? ' · 📌 مثبّت' : '') + '</div>' +
    '<h3>' + esc(p.title) + '</h3>' +
    (p.body ? '<p>' + esc(p.body) + '</p>' : '') +
    (p.image ? '<img class="postImg" alt="صورة المنشور" src="' + esc(p.image) + '">' : '') +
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
    '<p>' + esc(c.desc) + '</p>' +
    '<span class="meta">👥 ' + c.memberCount + ' عضو · 📝 ' + c.postsCount + ' منشور' +
    (c.voiceCount ? ' · 🎙️ ' + c.voiceCount + ' بالصوت هسه' : '') +
    (c.activityScore >= 10 ? ' · 🔥 نشط' : '') +
    (c.joined ? ' · انضممت ✅' : '') + '</span><br>' +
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
        ? mine.map((c) => commRow(c, '👥 ' + c.memberCount + ' عضو · 📝 ' + c.postsCount +
            ' منشور · 📊 ' + (c.pollsCount || 0) + ' استطلاع')).join('')
        : '<p class="empty">لسا ما انضممت لأي مجتمع. روح اكتشف وانضم 🌟</p>')
      : '<p class="empty">ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف مجتمعاتك.</p>') +
    '<h2 class="section">➕ سوّي مجتمعك مجانًا</h2>' + createCommHtml();
  bindCreateComm();
}
async function renderChats() {
  view = 'chats'; currentComm = null; currentDm = null; setNav();
  let dmRows = '';
  if (data.me) {
    try {
      const r = await api('/api/community/dms');
      data.dmUnread = r.dmUnread || 0; paintChatBadge();
      dmRows = '<h2 class="section">💬 مراسلة خاصة</h2>' + (r.threads.length
        ? r.threads.map((t) =>
          '<button type="button" class="mrow" data-act="openDm" data-thread="' + t.id + '">' +
          avaHtml(t.other.avatar, t.other.isOwner ? '👑' : '👤', t.other.frame) +
          '<span class="grow"><b>' + esc(t.other.username) + '</b>' +
          '<div class="sub">' + (t.unread ? '🔴 ' + t.unread + ' جديد · ' : '') +
          (t.last ? esc(t.last.mine ? 'أنت: ' + t.last.text : t.last.text) + ' · ' + timeAgo(t.last.at) : '') +
          '</div></span><span>⬅️</span></button>').join('')
        : '<p class="empty">لسا ما في مراسلات خاصة. المراسلة الخاصة بس بين الأصدقاء 🤝 اطلب صداقة من ملف الشخص، وبس يقبل راسله خاص.</p>');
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
        : 'لسا ما في رسائل، ابدأ الدردشة') + '</div></span><span>⬅️</span></button>' });
    for (const g of c.groups || []) {
      rows.push({ at: g.lastChat ? g.lastChat.at : g.createdAt, html:
        '<button type="button" class="mrow" data-act="openChat" data-id="' + c.id +
        '" data-group="' + g.id + '">' +
        coverThumb(g.cover, g.icon) + '<span class="grow"><b>' + esc(g.name) + '</b>' +
        '<div class="sub">قروب بقلب ' + esc(c.name) + ' · ' +
        ((g.lastChat && g.lastChat.at > (lastSeenMap()[g.id] || 0)) ? '🔴 جديد · ' : '') + (g.lastChat
          ? esc(g.lastChat.author) + ': ' + esc(g.lastChat.text) + ' · ' + timeAgo(g.lastChat.at)
          : 'لسا ما في رسائل، ابدأ الدردشة') + '</div></span><span>⬅️</span></button>' });
    }
  }
  rows.sort((a, b) => b.at - a.at);
  app.innerHTML = dmRows + '<h2 class="section">💬 دردشاتي</h2>' +
    (data.me
      ? (rows.length ? rows.map((r) => r.html).join('')
        : '<p class="empty">انضم لمجتمع أولًا حتى تدردش فيه.</p>')
      : '<p class="empty">ادخل كزائر مجانًا من فوق أو سجّل دخولك حتى تشوف دردشاتك.</p>');
}
function createCommHtml() {
  return (!data.me
      ? '<label>اسمك</label><input id="guestName2" placeholder="مثال: أبو فهد">'
      : '') +
    '<label>اسم المجتمع</label><input id="newName" placeholder="مثال: أهل العراق">' +
    '<label>وصف قصير</label><input id="newDesc" placeholder="عن شو هالمجتمع؟">' +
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
      ? '<div class="nearbyBox storyBox"><h3>⏳ حط قصة اليوم (تروح بعد ٢٤ ساعة)</h3>' +
        '<input id="storyText" maxlength="120" placeholder="شو عندك اليوم؟ 🌟">' +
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
      : '<p class="empty">لسا ما في إشعارات. بس حدا يطلب صداقتك أو يعجبه منشورك بيبين هون 🔔</p>') +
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
/* ✨ غرفة مساعد مجتمعي: تشرح للجدد عن البرنامج وتساعدهم.
 * بصراحة بالواجهة: مساعد البرنامج يرد بقواعد جاهزة، مو ربط حي مع زين. */
let aiMsgs = [];
try { aiMsgs = JSON.parse(localStorage.getItem('majtamaiAiMsgs') || '[]'); } catch (e) { aiMsgs = []; }
if (!Array.isArray(aiMsgs)) aiMsgs = [];
let aiBusy = false;
const AI_QUICK = ['شلون أفتح مجتمع؟', 'شلون أفتح قروب؟', 'شلون أطلب مايك؟',
  'شلون أبعت هدية؟', 'شلون أصير صديق حدا؟', 'شلون أثبّت البرنامج؟'];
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
function aiCardHtml() {
  let visited = false;
  try { visited = Boolean(localStorage.getItem('majtamaiAiVisited')); } catch (e) {}
  return '<button type="button" class="aiCard" data-act="openAi">' +
    '<span class="aiCardIcon">' + AI_ICON + '</span><span class="aiCardText"><b>غرفة مساعد مجتمعي</b>' +
    '<span>' + (visited ? 'اسألني عن البرنامج: مجتمع، قروب، مايك، هدايا، صداقة، تثبيت'
      : 'جديد هنا؟ تعال أشرحلك البرنامج وأساعدك خطوة خطوة 🌟') + '</span></span>' +
    '<span class="aiCardGo">ادخل ⬅️</span></button>';
}
function aiBubble(m) {
  const mine = m.from === 'me';
  const d = new Date(m.at || Date.now());
  const hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  return '<div class="msgRow' + (mine ? ' mine' : '') + '">' +
    '<div class="msgAva ' + (mine ? 'ava1' : 'ava4') + '">' + (mine ? '👤' : AI_ICON) + '</div>' +
    '<div class="msgCol"><div class="msgName">' + (mine ? 'أنت' : 'مساعد مجتمعي ✨') + '</div>' +
    '<div class="bubble ' + (mine ? 'bub1' : 'bub4') + '">' + esc(m.text) + '</div>' +
    '<div class="msgMeta"><span class="time">' + hh + '</span></div></div></div>';
}
function renderAiRoom() {
  view = 'ai'; currentComm = null; setNav();
  try { localStorage.setItem('majtamaiAiVisited', '1'); } catch (e) {}
  if (!aiMsgs.length) {
    const nm = data.me && data.me.username && data.me.username !== 'زائر'
      ? ' ' + data.me.username : '';
    aiMsgs.push({ from: 'ai', at: Date.now(),
      text: 'أهلًا وسهلًا بيك' + nm + ' في مجتمعي 🌟 أنا مساعد البرنامج الذكي، ' +
        'أشرحلك كل شي وأساعدك: فتح مجتمع وقروب، طلب المايك، الهدايا، الصداقة، والتثبيت. ' +
        'اسألني أو كبس سؤال جاهز تحت 👇' });
    aiSave();
  }
  app.innerHTML =
    '<div class="roomTop"><div class="roomHead aiHead">' +
    '<button class="iconBtn" data-act="backAi" title="رجوع" aria-label="رجوع">⬅️</button>' +
    '<div class="roomHeadIcon">' + AI_ICON + '</div>' +
    '<div class="roomHeadText"><h2>غرفة مساعد مجتمعي</h2>' +
    '<p>يشرح للجدد عن البرنامج ويساعدهم 🌟</p></div></div></div>' +
    '<p class="aiNote">✨ أنا مساعد البرنامج داخل مجتمعي، أجاوبك بقواعد جاهزة عن البرنامج — ' +
    'مو ربط حي مع زين.</p>' +
    '<div class="chatBox aiBox" id="aiBox">' + aiMsgs.map(aiBubble).join('') +
    (aiBusy ? '<div class="msgRow"><div class="msgAva ava4">' + AI_ICON + '</div>' +
      '<div class="msgCol"><div class="bubble bub4">عم أكتب… ✍️</div></div></div>' : '') +
    '</div>' +
    '<div class="aiQuick">' + AI_QUICK.map((q) =>
      '<button type="button" class="chipBtn" data-act="aiChip" data-q="' + esc(q) + '">' +
      esc(q) + '</button>').join('') + '</div>' +
    '<div class="composer aiComposer">' +
    '<input id="aiText" placeholder="اسأل المساعد عن البرنامج…" maxlength="300" autocomplete="off">' +
    '<button class="sendBtn" data-act="aiSend">ابعت</button></div>';
  const box = document.getElementById('aiBox');
  if (box) box.scrollTop = box.scrollHeight;
  window.scrollTo(0, 0);
}
async function aiAsk(text) {
  const q = String(text || '').trim().slice(0, 300);
  if (!q || aiBusy) return;
  aiMsgs.push({ from: 'me', text: q, at: Date.now() });
  aiBusy = true; aiSave(); renderAiRoom();
  try {
    const r = await api('/api/community/ai', { text: q });
    aiMsgs.push({ from: 'ai', text: r.reply, at: Date.now() });
  } catch (err) {
    aiMsgs.push({ from: 'ai', at: Date.now(),
      text: 'صار خطأ وما وصلني سؤالك 🙏 جرّب مرة ثانية بعد شوي.' });
  }
  aiBusy = false; aiSave();
  if (view === 'ai') renderAiRoom();
}
function renderDiscoverHome() {
  view = 'discover'; currentComm = null; setNav();
  const mine = data.communities.filter((c) => c.joined);
  const trending = [...data.communities]
    .sort((a, b) => (b.activityScore || 0) - (a.activityScore || 0)).slice(0, 4);
  const xp = data.me && data.me.xp;
  app.innerHTML = aiCardHtml() +
    '<h2 class="section">🧭 اكتشف المجتمعات</h2><div class="grid" id="discGrid">' +
    (COMM_LANG_FIRST[lang]
      ? [...data.communities].sort((a, b) =>
          (b.id === COMM_LANG_FIRST[lang] ? 1 : 0) - (a.id === COMM_LANG_FIRST[lang] ? 1 : 0))
      : data.communities).map(commCard).join('') + '</div>' +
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
    '<div class="hero"><h2>🌟 أهلًا بيك في مجتمعي</h2>' +
    '<p>مجتمعات عربية: دردشة كتابية وصوت وكاميرا ومنشورات — كل شي مجاني، والضيف يدخل بلا حساب.</p>' +
    '<div class="actions"><button class="btn green" data-act="shareApp">📤 ادعُ أصحابك</button>' +
    (data.me ? '<button class="btn ghost" data-act="notifsToggle">🔔 إشعاراتي' +
      (data.notifUnread ? ' 🔴' + data.notifUnread : '') + '</button>' : '') +
    (data.me
      ? '<button class="btn" data-act="checkin">' +
        (xp && xp.checkedInToday ? '✅ سجّلت حضورك اليوم 🔥' + (xp.streak || 0)
          : '🎁 تسجيل حضور اليوم +نقاط') + '</button>'
      : '<button class="btn" data-act="guestQuick">🚪 ادخل كزائر فورًا</button>') +
    '</div></div>' + notifsHtml() + storiesHtml() + challengeHtml() +
    '<input class="search" id="peopleSearch" placeholder="🔍 دوّر على شخص باسمه">' +
    '<div id="peopleResults"></div>' +
    '<input class="search" id="search" placeholder="🔍 دوّر على مجتمع">' +
    '<h2 class="section">📰 آخر المنشورات</h2><div id="discPosts">' +
    (data.posts.length ? data.posts.map(postHtml).join('')
      : '<p class="empty">لسا ما في منشورات. انضم لمجتمع وانشر أول منشور 🌟</p>') + '</div>' +
    nearbyHtml() + leaderboardHtml() +
    '<h2 class="section">➕ سوّي مجتمعك مجانًا</h2>' + createCommHtml();
  paintChatBadge(); paintNotifBadge(); bindCreateComm();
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
    peopleSearch.addEventListener('input', () => {
      clearTimeout(peopleTimer);
      peopleTimer = setTimeout(async () => {
        const q = peopleSearch.value.trim();
        const box = document.getElementById('peopleResults');
        if (!box) return;
        if (q.length < 1) { box.innerHTML = ''; return; }
        try {
          const r = await api('/api/community/people?q=' + encodeURIComponent(q));
          box.innerHTML = r.people.length
            ? '<div class="nearbyBox">' + r.people.map((pp) =>
              '<button type="button" class="mrow nearbyRow peopleRow" data-act="profile" data-user="' + esc(pp.username) + '">' +
              avaHtml(pp.avatar, pp.isOwner ? '👑' : '👤', pp.frame) +
              '<span class="grow"><b>' + esc(pp.username) + '</b>' +
              (pp.isGuest ? ' <span class="badge mod">زائر</span>' : '') +
              (pp.isFriend ? ' <span class="badge mod">🤝 صديق</span>' : '') +
              '<div class="sub">⭐ مستوى ' + pp.level + ' · ' + pp.points + ' نقطة</div></span></button>').join('') + '</div>'
            : '<p class="empty">ما لقينا شخص بهالاسم.</p>';
        } catch (err) { box.innerHTML = '<p class="empty">' + esc(err.message) + '</p>'; }
      }, 350);
    });
  }
  const search = document.getElementById('search');
  if (search) search.addEventListener('input', () => {
    const q = search.value.trim();
    const list = data.communities.filter((c) => !q || c.name.includes(q) || c.desc.includes(q));
    document.getElementById('discGrid').innerHTML =
      list.length ? list.map(commCard).join('') : '<p class="empty">ما لقينا مجتمع بهالاسم.</p>';
    const postsEl = document.getElementById('discPosts');
    if (postsEl) {
      const found = q ? data.posts.filter((p) =>
        (p.title + ' ' + p.body + ' ' + p.author).includes(q)) : data.posts;
      postsEl.innerHTML = found.length ? found.map(postHtml).join('')
        : '<p class="empty">ما لقينا منشور بهالكلمة.</p>';
    }
  });
}

function leaderboardHtml() {
  if (!data.leaderboard || !data.leaderboard.length) return '';
  return '<h2 class="section">🏆 الأكثر نشاطًا</h2><div class="nearbyBox">' +
    data.leaderboard.map((u, i) =>
      '<div class="mrow nearbyRow">' + avaHtml(u.avatar, i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '⭐', u.frame) +
      '<span class="grow"><b>' + esc(u.username) + '</b>' +
      '<div class="sub">مستوى ' + u.level + (u.streak ? ' · 🔥 ' + u.streak + ' يوم' : '') + '</div></span>' +
      '<b>' + u.points + ' نقطة</b></div>').join('') + '</div>';
}
function nearbyHtml() {
  const people = nearbyState.people.length
    ? nearbyState.people.map((p) =>
      '<div class="mrow nearbyRow">' + avaHtml(p.avatar, p.isOwner ? '👑' : '👤', p.frame) +
      '<span class="grow"><b>' + esc(p.username) + '</b>' +
      (p.isGuest ? ' <span class="badge mod">زائر</span>' : '') +
      '<div class="sub">📍 ' + esc(p.band) + '</div></span>' +
      (p.canFollow
        ? '<button class="btn small" data-act="nearbyFollow" data-user="' + esc(p.username) + '">' +
          (p.followedByMe ? '✅ تتابع' : '➕ طلب صداقة') + '</button>'
        : '<span class="sub">' + (p.isGuest ? 'زائر' : 'سوّي حساب للمتابعة') + '</span>') +
      '</div>').join('')
    : (nearbyState.enabled
      ? '<p class="empty">لسا ما في حدا قريب مفعّل الميزة. ادعُ أصحابك يجربوا 🌟</p>' : '');
  return '<h2 class="section">📍 أصدقاء بالقرب</h2><div class="nearbyBox">' +
    '<p class="voiceHint">اختياري وبإذنك بس. منشوف منطقة تقريبية ومسافة تقريبية ' +
    '(مثل ٥–١٥ كم) — موقعك الدقيق ما بيبين لحدا أبدًا، وتقدر توقفها أي وقت.</p>' +
    (nearbyState.enabled
      ? '<div class="actions voiceActions">' +
        '<button class="btn green" data-act="nearbyOn">' + (nearbyState.busy ? 'جاري التحديث…' : '🔄 حدّث القريبين') + '</button>' +
        '<button class="btn ghost" data-act="nearbyOff">إيقاف وحذف موقعي</button></div>'
      : '<button class="btn green voiceJoin" data-act="nearbyOn">' +
        (nearbyState.busy ? 'جاري طلب إذن الموقع…' : '📍 فعّل أصدقاء بالقرب') + '</button>') +
    people + '</div>';
}
async function enableNearby() {
  if (!data.me) { ensureGuest(''); }
  if (!navigator.geolocation) { toast('متصفحك ما يدعم الموقع.'); return; }
  nearbyState.busy = true; if (view === 'discover') renderDiscover();
  navigator.geolocation.getCurrentPosition(async (pos) => {
    try {
      // نرسل إحداثيات مقربة أصلًا من الجهاز (~5كم) مو الموقع الدقيق
      const coarse = (n) => Math.round(n * 20) / 20;
      const r = await api('/api/community/nearby', {
        enabled: true,
        lat: coarse(pos.coords.latitude), lng: coarse(pos.coords.longitude),
      });
      nearbyState = { enabled: true, people: r.people || [], busy: false };
      toast('✅ شفنا القريبين منك بمسافة تقريبية بس');
    } catch (err) {
      nearbyState.busy = false;
      toast(err.message || 'ما قدرنا نشوف القريبين.');
    }
    if (view === 'discover') renderDiscover();
  }, () => {
    nearbyState.busy = false;
    toast('ما عطيت إذن الموقع، عادي — الميزة اختيارية.');
    if (view === 'discover') renderDiscover();
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}
async function disableNearby() {
  try { await api('/api/community/nearby', { enabled: false }); } catch (e) {}
  nearbyState = { enabled: false, people: [], busy: false };
  toast('انوقفت الميزة وانحذف موقعك التقريبي.');
  if (view === 'discover') renderDiscover();
}

function renderDiscover() { renderDiscoverHome(); }
async function renderComm(id, skipLoad) {
  view = 'comm'; currentComm = id; setNav();
  // افتح فورًا من البيانات المحمّلة حتى الكبسة تبين شغالة، بعدين حدّث من السيرفر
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
      // إذا الإطار شغال بنفس الغرفة، حدّث المشاهدة/الدردشة بس بلا إعادة بناء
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
  // الملكية بالهوية من السيرفر مو بتشابه الاسم: منتحل بنفس الاسم ما يشوف زر الحذف
  const canDelete = data.me && (data.me.isOwner || c.isLeader);
  const curGroup = groupById(c, currentRoom);
  const rid = roomIdOf(c);
  const voiceN = (voiceActive() && voice.commId === rid) ? voice.peers.length
    : (curGroup ? (curGroup.voiceCount || 0) : (c.voiceCount || 0));
  const tabBtn = (tab, label) =>
    '<button class="roomTab' + (commTab === tab ? ' active' : '') +
    '" data-act="tab" data-tab="' + tab + '">' + label + '</button>';
  const canCover = curGroup ? Boolean(curGroup.canCover) : Boolean(c.canCover);
  // صورة الواجهة تبين برا بس (بطاقات وقوائم)، مو داخل القروب — جوا زر صغير للتغيير بس
  app.innerHTML =
    '<div class="roomTop">' +
    '<div class="roomHead ' + colorClass(c) + '">' +
    '<button class="iconBtn" data-act="' + (curGroup ? 'backGroup' : 'back') +
      '" title="رجوع" aria-label="رجوع">⬅️</button>' +
    '<div class="roomHeadIcon">' + esc(curGroup ? curGroup.icon : c.icon) + '</div>' +
    '<div class="roomHeadText"><h2>' + esc(curGroup ? curGroup.name : c.name) + '</h2>' +
    '<p>' + (curGroup
      ? 'قروب بقلب ' + esc(c.icon) + ' ' + esc(c.name) + ' · 🎤 المضيف ' + esc(curGroup.owner) +
        ((curGroup.hosts || []).length
          ? ' · 🎤 المضيفون ' + curGroup.hosts.map((h) => esc(h.username)).join('، ') : '')
      : '👥 ' + c.memberCount + ' عضو · 👑 القائد المالك ' + esc(c.owner) +
        ((c.leaders || []).length ? ' · ⭐ القادة ' + c.leaders.map((l) => esc(l.username) + ' (' + l.number + ')').join('، ') : '') +
        ((c.coordinators || []).length ? ' · 🛡️ المنسقون ' + c.coordinators.map((l) => esc(l.username) + ' (' + l.number + ')').join('، ') : '')) +
    (voiceN ? ' · 🎙️ ' + voiceN + ' بالصوت' : '') + '</p>' +
    (!curGroup && c.desc ? '<p class="roomDesc">' + esc(c.desc) + '</p>' : '') + '</div>' +
    '<button class="iconBtn" data-act="shareComm" data-id="' + c.id + '" data-name="' +
      esc(curGroup ? curGroup.name : c.name) + '" data-group="' + (curGroup ? curGroup.id : '') +
      '" title="ادعُ أصحابك" aria-label="ادعُ أصحابك">📤</button>' +
    '<button class="iconBtn" data-act="copyLink" data-id="' + c.id +
      '" data-group="' + (curGroup ? curGroup.id : '') +
      '" title="انسخ رابط القروب" aria-label="انسخ رابط القروب">🔗</button>' +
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
        '" title="حذف المجتمع" aria-label="حذف المجتمع">🗑️</button>' : '') +
    '</div>' +
    '<div class="roomTabs">' +
    tabBtn('room', '💬 الغرفة' + (voiceN ? ' 🎙️' + voiceN : '')) +
    tabBtn('groups', '👥 قروبات' + ((c.groups || []).length ? ' (' + c.groups.length + ')' : '')) +
    tabBtn('posts', '📰 المنشورات') +
    tabBtn('members', '👥 الأعضاء') +
    tabBtn('polls', '📊 استطلاعات') +
    tabBtn('wiki', '📚 ويكي') +
    (!c.joined
      ? '<button class="roomTab joinTab" data-act="join" data-id="' + c.id + '">✅ انضم مجانًا</button>'
      : (data.me && !c.isLeader
        ? '<button class="roomTab" data-act="leave" data-id="' + c.id + '">اترك</button>' : '')) +
    '</div></div>' +
    (c.welcome ? '<p class="welcomeMsg slim">📌 ' + esc(c.welcome) + '</p>' : '') +
    (c.banned ? '<p class="welcomeMsg slim">🚫 أنت محظور من هالمجتمع.</p>' : '') +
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
    const sub = (g.voiceCount ? '🎙️ ' + g.voiceCount + ' بالصوت · ' : '') +
      (g.watchActive ? '🎬 مشاهدة شغالة · ' : '') +
      (g.lastChat ? esc(g.lastChat.author) + ': ' + esc(g.lastChat.text) + ' · ' + timeAgo(g.lastChat.at)
        : 'لسا ما في رسائل، ابدأ الدردشة');
    return '<div class="groupRow">' +
      '<button type="button" class="groupMain" data-act="openGroup" data-id="' + g.id + '">' +
      coverThumb(g.cover, g.icon) + '<span class="grow"><b>' + esc(g.name) + '</b>' +
      '<div class="sub">🎤 المضيف ' + esc(g.owner) +
      ((g.hosts || []).length ? ' · 🎤 المضيفون ' + g.hosts.map((h) => esc(h.username)).join('، ') : '') +
      ' · ' + sub + '</div></span><span>⬅️</span></button>' +
      '<button class="iconBtn" data-act="shareComm" data-id="' + c.id + '" data-name="' + esc(g.name) +
        '" data-group="' + g.id + '" title="شارك رابط القروب" aria-label="شارك رابط القروب">📤</button>' +
      '<button class="iconBtn" data-act="copyLink" data-id="' + c.id + '" data-group="' + g.id +
        '" title="انسخ رابط القروب" aria-label="انسخ رابط القروب">🔗</button>' +
      (g.canCover
        ? '<label class="iconBtn avatarPick" title="صورة واجهة القروب" aria-label="صورة واجهة القروب">🖼️' +
          '<input type="file" class="coverFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden data-kind="group" data-id="' + g.id + '"></label>'
        : '') +
      (g.canCover && g.cover
        ? '<button class="iconBtn dangerBtn" data-act="coverDelete" data-kind="group" data-id="' + g.id +
          '" title="شيل صورة الواجهة" aria-label="شيل صورة الواجهة">🚫</button>'
        : '') +
      (g.canDelete
        ? '<button class="iconBtn dangerBtn" data-act="deleteGroup" data-id="' + g.id +
          '" data-name="' + esc(g.name) + '" title="حذف القروب" aria-label="حذف القروب">🗑️</button>'
        : '') + '</div>';
  };
  body.innerHTML =
    '<div class="groupCreate">' +
    '<input id="groupName" placeholder="اسم القروب الجديد" maxlength="40" aria-label="اسم القروب الجديد">' +
    '<select id="groupIcon" aria-label="أيقونة القروب">' +
    ['💬', '🎙️', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗', '🌟']
      .map((i) => '<option>' + i + '</option>').join('') + '</select>' +
    '<label class="btn ghost small avatarPick groupCoverPick">🖼️ صورة واجهة أو GIF (اختياري)' +
    '<input type="file" id="groupCoverFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden></label>' +
    '<button type="button" id="createGroupBtn" class="btn green createGroupBtn" data-act="createGroup" data-id="' + c.id + '">➕ افتح قروب</button>' +
    '<span id="groupCoverState" class="sub">' + (pendingGroupCover ? '✅ الصورة جاهزة' : '') + '</span></div>' +
    (pendingGroupCover ? coverImg(pendingGroupCover, 'coverPreview') : '') +
    '<p class="voiceStatus">أي عضو يقدر يفتح قروب مجانًا، حتى الزائر باسمه 🌟</p>' +
    '<button type="button" class="mrow" data-act="openGroup" data-id="">' +
    coverThumb(c.cover, '🏠') + '<span class="grow"><b>الغرفة العامة</b>' +
    '<div class="sub">' + (c.voiceCount ? '🎙️ ' + c.voiceCount + ' بالصوت · ' : '') +
    (c.lastChat ? esc(c.lastChat.author) + ': ' + esc(c.lastChat.text)
      : 'غرفة المجتمع الرئيسية') + '</div></span><span>⬅️</span></button>' +
    (groups.length ? groups.map(row).join('')
      : '<p class="empty">لسا ما في قروبات بهالمجتمع. افتح أول قروب ➕</p>');
  const gn = document.getElementById('groupName');
  if (gn) gn.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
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
    '<label>الوصف</label><input id="editDesc" value="' + esc(c.desc) + '">' +
    '<label>رسالة ترحيب / قوانين قصيرة</label><textarea id="editWelcome" placeholder="مثال: أهلًا بالكل، الاحترام أولًا 🌟">' +
    esc(c.welcome || '') + '</textarea>' +
    '<label>الأيقونة</label><select id="editIcon">' +
    ['🌟', '🎮', '🎬', '🎵', '⚽', '🌙', '📱', '🍔', '✈️', '📚', '🎨', '🚗']
      .map((i) => '<option' + (i === c.icon ? ' selected' : '') + '>' + i + '</option>').join('') + '</select>' +
    '<label>🖼️ صورة واجهة المجتمع</label>' +
    (c.cover ? coverImg(c.cover, 'coverPreview') : '<p class="empty">لسا ما في صورة واجهة.</p>') +
    '<div class="coverPickRow"><label class="btn ghost small avatarPick">📷 ' +
    (c.cover ? 'غيّر صورة الواجهة' : 'حط صورة واجهة أو GIF') +
    '<input type="file" class="coverFile" accept="image/jpeg,image/png,image/webp,image/gif" hidden data-kind="comm" data-id="' + c.id + '"></label>' +
    (c.cover ? '<button type="button" class="btn red small" data-act="coverDelete" data-kind="comm" data-id="' + c.id + '">🗑️ شيل الصورة</button>' : '') +
    '</div>' +
    '<button class="btn marginBtn" data-act="saveEdit" data-id="' + c.id + '">حفظ التعديل</button>';
  bindCoverInputs();
}
function renderCommRoom(c, prevChatText) {
  const body = document.getElementById('commBody');
  if (!body) return;
  // شاشة وحدة مثل أمينو: مشاهدة فوق إن شغالة، شريط صوت صغير، فقاعات، وكتابة ثابتة تحت
  body.innerHTML = '<div class="roomScreen"><div id="watchSlot"></div>' +
    '<div id="voiceSlot"></div><div id="chatSlot" class="roomChat"></div><div id="giftSlot"></div>' +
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
      '🚫 أنت محظور من هالمجتمع.</span></div>';
    return;
  }
  // الكتابة والصوت والكاميرا والمشاهدة دايمًا بجنب بعض، وأول مشاركة تضمّك مجانًا
  slot.innerHTML = '<div class="composer">' +
    '<button type="button" class="iconBtn micBtn' + (mine ? (voice.canMic && !voice.muted ? ' on' : ' danger') : '') + '" data-act="' +
      (mine ? 'voiceMute' : 'voiceJoin') + '" data-id="' + rid + '" title="' +
      (mine ? (voice.modMuted ? 'كتمك المشرف، ناطر يفك الكتم عنك'
        : !voice.canMic
        ? (voice.micRequested ? 'طلبت المايك، ناطر قبول صاحب القروب — كبس للإلغاء' : 'اطلب المايك من صاحب القروب')
        : (voice.muted ? 'افتح المايك' : 'اكتم المايك')) : 'اطلب المايك وادخل الصوت') +
      '" aria-label="المايك">' + (mine && !voice.canMic ? (voice.micRequested ? '✋' : '🔇') : (mine && voice.muted ? '🔇' : '🎙️')) + '</button>' +
    '<button type="button" class="iconBtn camBtn' + (mine && voice.camOn ? ' on' : '') + '" data-act="' +
      (mine ? 'voiceCamera' : 'voiceJoinCam') + '" data-id="' + rid +
      '" title="الكاميرا" aria-label="الكاميرا">📷</button>' +
    ((canWatchControl(c) || watch.active)
      ? '<button class="iconBtn' + (watchBoxOpen || watch.active ? ' on' : '') +
        '" data-act="watchBox" data-id="' + rid +
        '" title="مشاهدة يوتيوب معًا" aria-label="مشاهدة يوتيوب معًا">🎬</button>'
      : '') +
    '<button class="iconBtn' + (giftBoxOpen ? ' on' : '') + '" data-act="giftBox" data-id="' + rid +
      '" title="ابعت هدية" aria-label="ابعت هدية">🎁</button>' +
    '<input id="chatText" placeholder="اكتب رسالتك…" autocomplete="off">' +
    '<button class="sendBtn" data-act="sendChat" data-id="' + rid + '">ابعت</button>' +
    (mine ? '<button class="iconBtn danger" data-act="voiceLeave" ' +
      'title="اطلع من الصوت" aria-label="اطلع من الصوت">📴</button>' : '') +
    '</div>';
  const input = document.getElementById('chatText');
  if (input) {
    input.value = value || '';
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendChat(roomIdOf(c));
    });
    if (hadFocus) {
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
    }
  }
  paintGiftBox(c);
}
function paintGiftBox(c) {
  const slot = document.getElementById('giftSlot');
  if (!slot) return;
  if (!giftBoxOpen) { slot.innerHTML = ''; return; }
  const rid = roomIdOf(c);
  const others = (c.members || []).filter((m) => !data.me || m.toLowerCase() !== data.me.username.toLowerCase());
  const ownerFree = Boolean(data.me && data.me.isOwner);
  slot.innerHTML = '<div class="watchRow giftRow"><span>' +
    (ownerFree ? '👑 هداياك مجانًا كمالك' : '🎁 رصيدك ' + (data.balance || 0) + ' عملة') + '</span>' +
    '<select id="giftTo">' + others.map((m) => '<option value="' + esc(m) + '">' + esc(m) + '</option>').join('') + '</select>' +
    (data.gifts || []).map((g) => '<button class="chipBtn" data-act="sendGift" data-id="' + rid +
      '" data-gift="' + g.id + '">' + g.icon + ' ' + esc(g.name) +
      (ownerFree ? ' · مجانًا' : ' · ' + g.cost) + '</button>').join('') +
    '<button class="iconBtn" data-act="giftBox" data-id="' + rid + '" aria-label="إخفاء">✕</button></div>' +
    '<div class="sub">' + (ownerFree
      ? 'تقدر تهدي أي شخص بالقروب مجانًا، حتى الزائر باسمه 👑'
      : 'الهدايا بعملات مدفوعة، وكل شي ثاني مجاني. اشتري عملات من ملفك 👤') + '</div>';
}

/* -------- 🎬 مشاهدة معًا: يوتيوب فوق الدردشة، المضيف يتحكم والكل يتزامن -------- */
const watch = { commId: null, videoId: null, playing: false, basePos: 0, baseAt: 0,
  isHost: false, canControl: false, hostName: '', viewers: 0, timer: null, active: false,
  embedErrorFor: null, paintedKey: '', serverPlaying: null };
// فيديوهات معروفة تقبل التضمين، كبدائل سريعة إذا صاحب الفيديو منع التشغيل هنا
const WATCH_SUGGESTIONS = [
  { id: 'jfKfPfyJRdk', label: '🎧 موسيقى هادية' },
  { id: 'aqz-KE-bpKQ', label: '🐰 فيلم كرتون قصير' },
  { id: 'jNQXAC9IVRw', label: '🐘 أول فيديو بيوتيوب' },
];
function watchSuggestionsHtml(rid) {
  return '<div class="watchSuggest"><span>جرّب واحد من هدول، بيشتغلوا هنا أكيد:</span>' +
    WATCH_SUGGESTIONS.map((s) => '<button class="chipBtn" data-act="watchSuggest" data-id="' +
      rid + '" data-vid="' + s.id + '">' + s.label + '</button>').join('') + '</div>';
}
/* 🔍 بحث بالاسم: يكتب اسم أغنية/أي شي وتطلعله نتائج، كبسة وحدة تشغّل للكل */
const watchSearch = { q: '', results: null, busy: false, error: '', wantFocus: false };
function watchSearchReset() {
  watchSearch.q = ''; watchSearch.results = null;
  watchSearch.busy = false; watchSearch.error = '';
}
function watchResultsHtml(rid) {
  if (watchSearch.busy) return '<div class="watchSuggest"><span>🔍 عم نبحث…</span></div>';
  if (watchSearch.error) return '<div class="watchSuggest"><span>' + esc(watchSearch.error) + '</span></div>';
  if (!watchSearch.results) return '';
  if (!watchSearch.results.length) {
    return '<div class="watchSuggest"><span>ما لقينا شي، جرّب كلمات ثانية 🎬</span></div>';
  }
  return '<div class="watchResults">' + watchSearch.results.map((r) =>
    '<button class="watchResult" data-act="watchSuggest" data-id="' + rid +
    '" data-vid="' + esc(r.videoId) + '">' +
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
  return Boolean(g && g.isMine);
}
// يوتيوب يبلّغنا إذا منع التضمين (101/150) أو صار خطأ بالمشغّل (153 وغيره)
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
      ? '<div class="watchRow"><input id="watchSearch" placeholder="اكتب اسم أغنية أو أي شي 🎬">' +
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
    return;
  }
  const blocked = watch.embedErrorFor === watch.videoId;
  // control برا مفتاح إعادة البناء: تغيّر الصلاحية يحدّث الأزرار بس، ما يطفّي الفيديو
  const key = 'on:' + rid + ':' + watch.videoId + ':' + (blocked ? 'blocked' : 'play');
  if (watch.paintedKey === key && document.getElementById(blocked ? 'watchBlockedBox' : 'watchFrame')) {
    // ما نلمس المشغّل أبدًا بالاستطلاع: نقل/إعادة بناء الإطار يطفّي الفيديو.
    // نحدّث بس نص المشاهدين وأيقونة التشغيل وأزرار التحكم بمكانها.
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
    if (!blocked) return;
    if (watch.paintedControl === control) return;
    // محظور التضمين: ما في فيديو شغال ينطفئ، إعادة الرسم آمنة لعرض أزرار التحكم
  }
  watch.paintedControl = control;
  watch.paintedKey = key;
  const frameHtml = blocked
    ? '<div class="watchBlocked" id="watchBlockedBox"><div class="watchBlockedIcon">🎬</div>' +
      '<p><b>هالفيديو ما بيشتغل هنا</b><br>صاحبه مانع تشغيله برا يوتيوب، مو ذنبك ولا ذنبنا 🙂</p>' +
      '<div class="watchBlockedBtns">' +
      '<a class="btn small" target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=' +
        encodeURIComponent(watch.videoId) + '">▶️ افتحه على يوتيوب</a>' +
      (control
        ? '<button class="btn small ghost" data-act="watchRetry" data-id="' + rid +
          '">🔄 جرّب أغنية ثانية</button>' +
          '<button class="watchCloseBtn" data-act="watchStop" data-id="' + rid +
          '" aria-label="إغلاق المشاهدة">✕ إغلاق المشاهدة</button></div>' + watchSuggestionsHtml(rid)
        : '</div>') + '</div>'
    : '<div class="watchFrameWrap"><iframe id="watchFrame" data-vid="' + esc(watch.videoId) + '"' +
      ' src="https://www.youtube-nocookie.com/embed/' + encodeURIComponent(watch.videoId) +
      '?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=' +
      encodeURIComponent(location.origin) + '&start=' + Math.floor(watchLocalPos()) + '"' +
      ' referrerpolicy="strict-origin-when-cross-origin"' +
      ' title="مشاهدة معًا" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>';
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
    };
    frame.addEventListener('load', hello);
    hello();
  }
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
        watch.commId = rid; watch.serverPlaying = null; watch.paintedKey = '';
        paintWatch(c);
      }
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
    watch.playing = Boolean(w.playing);
    if (newVideo || drift > 3) { watch.basePos = serverPos; watch.baseAt = Date.now(); }
    paintWatch(c);
    if (!newVideo) {
      // المزامنة ما تطفّي الفيديو: تصحيح بس عند انحراف واضح (أقل من خطوة 10 ثواني)،
      // والـseek يوصل للمشاهدين حتى والفيديو موقوف،
      // وتشغيل/إيقاف بس إذا المشرف غيّر الحالة فعليًا من آخر استطلاع.
      if (drift > 3) {
        watchCmd('seekTo', [serverPos, true]);
        if (!watch.playing) watchCmd('pauseVideo');
      }
      if (watch.serverPlaying !== null && watch.serverPlaying !== watch.playing) {
        watchCmd(watch.playing ? 'playVideo' : 'pauseVideo');
      }
    }
    watch.serverPlaying = watch.playing;
  } catch (err) { /* تحديث صامت */ }
}
function renderWatch(c) {
  const rid = roomIdOf(c);
  if (watch.commId !== rid) { watch.active = false; watch.videoId = null; watch.embedErrorFor = null; watch.paintedKey = ''; watch.serverPlaying = null; }
  watch.commId = rid;
  const seed = currentRoom ? null : c.watch;
  if (seed && seed.active && watch.videoId !== seed.videoId) {
    watch.active = true; watch.videoId = seed.videoId;
    watch.playing = Boolean(seed.playing);
    watch.basePos = Number(seed.position) || 0; watch.baseAt = Date.now();
    watch.canControl = Boolean(seed.canControl); watch.isHost = watch.canControl; watch.hostName = seed.hostName || '';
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
      if (!data.me || m.isOwner) return '';
      let out = '';
      // صاحب القروب يعيّن مضيف ثاني بقروبه ويشيله، من الأعضاء وهو داخل القروب
      if (curGroup && curGroup.canAppointHost && !m.isGroupOwner) {
        out += m.isGroupHost
          ? '<button class="btn ghost small" data-act="toggleGroupHost" data-id="' + curGroup.id +
            '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">إزالة مضيف</button>'
          : '<button class="btn small" data-act="toggleGroupHost" data-id="' + curGroup.id +
            '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">🎤 عيّنه مضيف</button>';
      }
      if (data.me.isOwner && curGroup && !m.isGroupOwner) {
        out += '<button class="btn small" data-act="transferGroup" data-id="' + curGroup.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">🎤 انقل ملكية القروب له</button>';
      }
      if (data.me.isOwner && m.rankTier !== 'leaderOwner') {
        out += '<button class="btn small" data-act="toggleMod" data-rank="owner" data-id="' + c.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">👑 انقل القيادة له</button>';
      }
      if (m.isLeader) return out;
      const isSelf = Boolean(m.isMe);
      if (iAmLeaderTier && m.rankTier !== 'leader') {
        out += '<button class="btn small" data-act="toggleMod" data-rank="leader" data-id="' + c.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">⭐ عيّنه قائد</button>';
      }
      if (iAmLeaderTier && m.rankTier === 'leader' && (myScore > m.rankScore || isSelf)) {
        out += '<button class="btn ghost small" data-act="toggleMod" data-rank="leader" data-id="' + c.id +
          '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">إزالة قائد</button>';
      }
      if ((iAmLeaderTier || iAmCoordinator) && m.rankTier !== 'leader' && m.rankTier !== 'coordinator') {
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
    body.innerHTML = '<h2 class="section">👥 أعضاء ' + esc(c.name) + '</h2>' +
      '<p class="voiceStatus">👑 قائد مالك · ⭐ قائد ٢، ٣… · 🛡️ منسق ١، ٢… · 🎤 مضيف القروب' +
      (curGroup ? ' — إنت بقروب «' + esc(curGroup.name) + '»' +
        (curGroup.canAppointHost ? '، عيّن مضيف ثاني من عند اسمه 🎤' : '') : '') + '</p>' +
      r.members.map((m) =>
        '<div class="mrow">' + avaHtml(m.avatar, m.rankTier === 'leaderOwner' || m.isOwner ? '👑' : m.rankTier === 'leader' ? '⭐' : m.rankTier === 'coordinator' ? '🛡️' : '👤', m.frame) +
        '<span class="grow"><b>' + esc(m.username) + (m.isMe ? ' (أنت)' : '') + '</b> ' +
        (m.rankLabel ? '<span class="badge' + (m.rankTier === 'coordinator' ? ' mod' : '') + '">' + esc(m.rankLabel) + '</span> ' : '') +
        ((m.isGroupOwner || m.isGroupHost) && m.groupRankLabel && m.groupRankLabel !== m.rankLabel
          ? '<span class="badge">' + esc(m.groupRankLabel) + '</span> ' : '') +
        '<span class="badge lvl">⭐ مستوى ' + m.level + ' · ' + (m.points || 0) + ' نقطة</span></span>' +
        '<button class="btn ghost small" data-act="profile" data-user="' + esc(m.username) + '">ملفه</button>' +
        (data.me && !m.isMe
          ? (m.isFriend
            ? '<button class="btn green small" data-act="openDm" data-ref="' + esc(m.memberRef || '') +
              '" data-user="' + esc(m.username) + '">💬 راسله خاص</button>'
            : '<button class="btn ghost small" data-act="follow" data-ref="' + esc(m.memberRef || '') +
              '" data-user="' + esc(m.username) + '">' +
              (m.followsMe && !m.iFollow ? '✅ اقبل الصداقة' : m.iFollow ? '⏳ طلب صداقة مرسل' : '🤝 اطلب صداقة') + '</button>')
          : '') +
        rankBtns(m) +
        (myScore >= 250 && !m.isOwner && !m.isLeader && myScore > m.rankScore &&
          !(data.me && m.isMe)
          ? '<button class="btn red small" data-act="kickMember" data-id="' + c.id +
            '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">طرد</button>' +
            '<button class="btn red small" data-act="banMember" data-id="' + c.id +
            '" data-ref="' + esc(m.memberRef || '') + '" data-user="' + esc(m.username) + '">حظر</button>'
          : '') +
        '</div>').join('');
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
    (polls.length ? polls.map(pollHtml).join('') : '<p class="empty">لسا ما في استطلاعات بهالمجتمع.</p>');
  applyPollBars();
}
function renderCommWiki(c) {
  const body = document.getElementById('commBody');
  const canEdit = data.me && (data.me.isOwner || c.isAnyLeader || c.isCoordinator);
  body.innerHTML = '<h2 class="section">📚 ويكي ' + esc(c.name) + '</h2>' +
    '<div class="wiki">' + (c.wiki ? esc(c.wiki)
      : 'لسا ما في ويكي. القادة والمنسقون يقدرون يكتبون تعريف المجتمع وقوانينه هنا.') + '</div>' +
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
  img.onerror = () => { pendingImage = ''; toast('ما قدرنا نقرأ الصورة، جرّب صورة ثانية.'); };
  img.src = URL.createObjectURL(file);
}
async function renderCommChat(c, prevChatText) {
  const body = document.getElementById('chatSlot') || document.getElementById('commBody');
  if (!body) return;
  body.innerHTML = '<div class="chatBox" id="chatBox"><p class="loading">جاري تحميل الدردشة…</p></div>';
  paintComposer(c, prevChatText || '');
  await refreshChat(roomIdOf(c));
  clearInterval(chatTimer);
  chatTimer = setInterval(() => {
    if (view === 'comm' && commTab === 'room' && currentComm === c.id) refreshChat(roomIdOf(c));
    else clearInterval(chatTimer);
  }, 4000);
}
async function refreshChat(id) {
  try {
    const r = await api('/api/community/chat?comm=' + encodeURIComponent(id));
    // حارس سباق: إذا غادر المستخدم الغرفة أثناء الطلب، لا ترسم فوق شاشته الجديدة
    const curComm = commById(currentComm);
    if (view !== 'comm' || commTab !== 'room' || !curComm || roomIdOf(curComm) !== id) return;
    const box = document.getElementById('chatBox');
    if (!box) return;
    const nearBottom = !box.querySelector('.msgRow') ||
      box.scrollHeight - box.scrollTop - box.clientHeight < 160;
    box.innerHTML = r.messages.length
      ? r.messages.map((m) => {
        const ci = authorColor(m.author);
        const mine = data.me && m.author === data.me.username;
        const d = new Date(m.at);
        const hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        return '<div class="msgRow' + (mine ? ' mine' : '') + '">' +
          '<div class="msgAva ava' + ci + frameCls(m.authorFrame) + '">' + (m.authorAvatar ? avatarImg(m.authorAvatar, 'msgAvaImg') : (m.author === data.owner ? '👑' : esc(String(m.author || '؟').trim().charAt(0) || '؟'))) + '</div>' +
          '<div class="msgCol"><div class="msgName">' + esc(m.author) +
          (m.authorRankLabel ? ' <span class="badge mod">' + esc(m.authorRankLabel) + '</span>' : '') + '</div>' +
          '<div class="bubble ' + (BUBBLE_IDS.includes(m.authorBubble) ? 'cbub-' + m.authorBubble : 'bub' + ci) + '">' + esc(m.text) + '</div>' +
          '<div class="msgMeta"><span class="time">' + hh + ' · ' + timeAgo(m.at) + '</span>' +
          (!mine && data.me && m.isFriend
            ? ' <button class="reactBtn" data-act="openDm" data-ref="' + esc(m.authorRef || '') +
              '" data-user="' + esc(m.author) + '">💬 خاص</button>' : '') +
          ' <button class="reactBtn" data-act="chatReact" data-id="' + id +
          '" data-msg="' + m.id + '">' + (m.likedByMe ? '❤️' : '🤍') +
          (m.likes ? ' ' + m.likes : '') + '</button></div></div></div>';
      }).join('')
      : '<p class="empty">لسا ما في رسائل، ابدأ الدردشة 💬</p>';
    if (nearBottom) box.scrollTop = box.scrollHeight;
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
  const ci = authorColor(m.author);
  const d = new Date(m.at);
  const hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  return '<div class="msgRow' + (m.mine ? ' mine' : '') + '">' +
    '<div class="msgAva ava' + ci + frameCls(m.authorFrame) + '">' +
    (m.authorAvatar ? avatarImg(m.authorAvatar, 'msgAvaImg') : esc(String(m.author || '؟').trim().charAt(0) || '؟')) + '</div>' +
    '<div class="msgCol"><div class="msgName">' + esc(m.author) + '</div>' +
    '<div class="bubble ' + (BUBBLE_IDS.includes(m.authorBubble) ? 'cbub-' + m.authorBubble : 'bub' + ci) + '">' + esc(m.text) + '</div>' +
    '<div class="msgMeta"><span class="time">' + hh + ' · ' + timeAgo(m.at) + '</span></div></div></div>';
}
async function refreshDm() {
  if (!currentDm) return;
  const thread = currentDm;
  try {
    const r = await api('/api/community/dm?thread=' + encodeURIComponent(thread));
    if (view !== 'dm' || currentDm !== thread) return;
    const box = document.getElementById('dmBox');
    if (!box) return;
    const nearBottom = !box.querySelector('.msgRow') ||
      box.scrollHeight - box.scrollTop - box.clientHeight < 160;
    box.innerHTML = r.messages.length ? r.messages.map(dmBubble).join('')
      : '<p class="empty">ابدأ المراسلة الخاصة 💬</p>';
    if (nearBottom) box.scrollTop = box.scrollHeight;
    data.dmUnread = r.dmUnread || 0; paintChatBadge();
  } catch (err) { /* تحديث صامت */ }
}
async function renderDm(ref, username, threadId) {
  if (!data.me) { toast('حط اسمك وادخل كزائر من فوق أولًا 🌟'); window.scrollTo(0, 0); return; }
  view = 'dm'; currentComm = null; setNav();
  const dmSeq = ++dmRenderSeq;
  app.innerHTML = '<p class="loading">جاري فتح المراسلة الخاصة…</p>';
  try {
    const q = threadId ? '?thread=' + encodeURIComponent(threadId)
      : '?ref=' + encodeURIComponent(ref || '') + '&u=' + encodeURIComponent(username || '');
    const r = await api('/api/community/dm' + q);
    if (dmSeq !== dmRenderSeq || view !== 'dm') return;
    currentDm = r.thread.id;
    data.dmUnread = r.dmUnread || 0; paintChatBadge();
    const o = r.thread.other;
    app.innerHTML =
      '<div class="mrow dmHead">' + avaHtml(o.avatar, o.isOwner ? '👑' : '👤', o.frame) +
      '<span class="grow"><b>💬 ' + esc(o.username) + '</b>' +
      '<div class="sub">مراسلة خاصة بين الأصدقاء 🤝</div></span>' +
      '<button class="btn ghost small" data-act="backChats">رجوع</button>' +
      '<button class="btn red small" data-act="dmBlock" data-thread="' + r.thread.id +
      '" data-blocked="' + (r.thread.blockedByMe ? '1' : '') + '">' +
      (r.thread.blockedByMe ? 'فك الحظر' : '🚫 حظر') + '</button></div>' +
      '<div class="chatBox dmBox" id="dmBox"></div>' +
      '<div class="row dmComposer"><input id="dmText" class="growInput" placeholder="اكتب رسالتك الخاصة">' +
      '<button class="btn green" data-act="dmSend" data-thread="' + r.thread.id + '">ابعت</button></div>';
    const box = document.getElementById('dmBox');
    box.innerHTML = r.messages.length ? r.messages.map(dmBubble).join('')
      : '<p class="empty">ابدأ المراسلة الخاصة 💬</p>';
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

function moneyText(cents) { return (cents / 100).toFixed(2) + ' ' + (data.currency || 'EUR'); }
function orderStatusText(st) {
  return st === 'activated' ? '✅ مفعّل' : st === 'rejected' ? '❌ مرفوض' : '⏳ بانتظار دفعك وتفعيل المالك';
}
function coinsBoxHtml(p) {
  const mine = data.me && !data.me.isGuest &&
    data.me.username.toLowerCase() === p.username.toLowerCase();
  if (!mine && !(data.me && data.me.isOwner && p.isOwner)) return '';
  let html = '<div class="reports"><h3>🎁 عملات الهدايا</h3>' +
    '<p>رصيدك: <b>' + (data.balance || 0) + ' عملة</b> · كل شي مجاني إلا الهدايا وإطارات البروفايل وفقاعات الدردشة.</p>';
  if (mine) {
    html += (data.coinPlans || []).map((pl) =>
      '<div class="row"><span class="growInput">' + esc(pl.label) + ' — ' + moneyText(pl.priceCents) + '</span>' +
      '<button class="btn small" data-act="buyCoins" data-plan="' + pl.id + '">اشتري</button></div>').join('') +
      '<p class="sub">ادفع عبر PayPal إلى <b dir="ltr">' + esc(data.paypalEmail || '') +
      '</b> واكتب رقم الطلب بملاحظة الدفع، والمالك يفعّل عملاتك يدويًا بعد وصول الدفع.</p>';
    if ((data.frames || []).length) {
      const owned = (data.me && data.me.myFrames) || p.ownedFrames || [];
      const wearing = (data.me && data.me.frame) || p.frame || 'none';
      html += '<h4>🖼️ إطارات البروفايل</h4>' +
        '<p class="sub">تنشرى بالعملات وتضل عندك على طول، وبتبين حول صورتك بكل مكان.</p>' +
        data.frames.map((fr) => {
          const has = owned.includes(fr.id) || (data.me && data.me.isOwner);
          const on = wearing === fr.id;
          return '<div class="row"><span class="framePreview ava-frame frame-' + fr.id + '">' + fr.icon + '</span>' +
            '<span class="growInput">إطار ' + esc(fr.name) + (has ? ' · عندك ✅' : ' · ' + fr.cost + ' عملة') + '</span>' +
            '<button class="btn small" data-act="' + (has ? 'equipFrame' : 'buyFrame') + '" data-frame="' + fr.id + '">' +
            (on ? 'لابسه ✅' : has ? 'البس' : 'اشتري ' + fr.cost + ' 🪙') + '</button></div>';
        }).join('') +
        (wearing !== 'none'
          ? '<div class="row"><span class="growInput">بلا إطار</span>' +
            '<button class="btn ghost small" data-act="equipFrame" data-frame="none">شيل الإطار</button></div>' : '');
    }
    if ((data.bubbles || []).length) {
      const ownedB = (data.me && data.me.myBubbles) || p.ownedBubbles || [];
      const wearingB = (data.me && data.me.bubble) || p.bubble || 'none';
      html += '<h4>💬 فقاعات الدردشة</h4>' +
        '<p class="sub">تنشرى بالعملات وتضل عندك على طول، وبتبين برسائلك بالدردشة.</p>' +
        data.bubbles.map((bb) => {
          const has = ownedB.includes(bb.id) || (data.me && data.me.isOwner);
          const on = wearingB === bb.id;
          return '<div class="row"><span class="bubble bubblePreview cbub-' + bb.id + '">' +
            bb.icon + ' هيك تبين رسائلك</span>' +
            '<span class="growInput">فقاعة ' + esc(bb.name) + (has ? ' · عندك ✅' : ' · ' + bb.cost + ' عملة') + '</span>' +
            '<button class="btn small" data-act="' + (has ? 'equipBubble' : 'buyBubble') + '" data-bubble="' + bb.id + '">' +
            (on ? 'لابسها ✅' : has ? 'البس' : 'اشتري ' + bb.cost + ' 🪙') + '</button></div>';
        }).join('') +
        (wearingB !== 'none'
          ? '<div class="row"><span class="growInput">بلا فقاعة</span>' +
            '<button class="btn ghost small" data-act="equipBubble" data-bubble="none">شيل الفقاعة</button></div>' : '');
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
    app.innerHTML = '<p class="empty">سجّل دخولك فوق حتى تشوف ملفك.</p>';
    return;
  }
  try {
    const r = await api('/api/community/profile' +
      (username ? '?u=' + encodeURIComponent(username) : ''));
    if (view !== 'profile' || currentProfileUser !== reqProfileUser) return;
    const p = r.profile;
    currentProfileUser = p.username;
    const joined = data.communities.filter((c) => p.joined.includes(c.id));
    app.innerHTML =
      '<div class="profileCard"><div class="avatar">' +
      (p.avatar ? avatarImg(p.avatar, 'profileAvaImg', p.frame) : '<span class="framePreview' + frameCls(p.frame) + '">' + (p.isOwner ? '👑' : '👤') + '</span>') + '</div>' +
      (data.me && data.me.username.toLowerCase() === p.username.toLowerCase()
        ? '<div class="row avatarRow"><label class="btn small avatarPick">📷 ' +
          (p.avatar ? 'غيّر صورة البروفايل' : 'حط صورة بروفايل') +
          '<input type="file" id="avatarFile" accept="image/*" hidden></label>' +
          (p.avatar ? '<button class="btn red small" data-act="avatarDelete">🗑️ احذف الصورة</button>' : '') +
          '</div>'
        : '') +
      '<h2>' + esc(p.username) + (p.isOwner ? ' 👑 مالك مجتمعي' : '') + '</h2>' +
      '<p>' + esc(p.bio || '') + '</p><p>⭐ المستوى ' + p.level +
      (p.xp ? ' · ' + p.xp.points + ' نقطة' + (p.xp.streak ? ' · 🔥 ' + p.xp.streak + ' يوم متتالي' : '') : '') + '</p>' +
      coinsBoxHtml(p) +
      (data.me && data.me.isGuest && data.me.username.toLowerCase() === p.username.toLowerCase()
        ? '<div class="reports"><h3>🖼️ إطارات البروفايل</h3><p>الإطارات الملونة والذهبية والماسية تنشرى بالعملات وتحتاج حسابًا مسجلًا. سوّي حساب مجانًا من فوق 👆</p>' +
        '<h3>💬 فقاعات الدردشة</h3><p>الفقاعات المميزة تنشرى بالعملات وتحتاج حسابًا مسجلًا. سوّي حساب مجانًا من فوق 👆</p></div>' : '') +
      (p.isOwner && data.reports && data.reports.length
        ? '<div class="reports"><h3>🚩 بلاغات (' + data.reports.length + ')</h3>' +
          data.reports.slice(0, 10).map((r) => '<p>من ' + esc(r.by) + ' · ' +
            esc(r.commName || '') + ' · ' + esc(r.text || r.kind) + ' · ' + timeAgo(r.at) + '</p>').join('') + '</div>'
        : '') +
      '<div class="stats"><div><b>' + p.posts.length + '</b>منشور</div>' +
      '<div><b>' + p.followers + '</b>متابِع</div>' +
      '<div><b>' + p.following + '</b>يتابع</div>' +
      '<div><b>' + joined.length + '</b>مجتمع</div></div>' +
      (data.me && data.me.username.toLowerCase() !== p.username.toLowerCase()
        ? '<div class="row">' +
          (p.isFriend
            ? '<button class="btn green" data-act="openDm" data-ref="' + esc(p.dmRef || '') +
              '" data-user="' + esc(p.username) + '">💬 راسله خاص</button>'
            : '') +
          '<button class="btn" data-act="follow" data-ref="' + esc(p.dmRef || '') +
          '" data-user="' + esc(p.username) + '">' +
          (p.isFriend ? '🤝 أصدقاء — إلغاء الصداقة'
            : p.followsMe && !p.iFollow ? '✅ اقبل الصداقة'
            : p.iFollow ? '⏳ طلب صداقة مرسل — إلغاء الطلب'
            : '🤝 اطلب صداقة') + '</button></div>' +
          (p.isFriend ? '' : '<p class="sub">المراسلة الخاصة بس بين الأصدقاء 🤝 اطلب صداقته أولًا، وبس يقبل تقدرون تتراسلون خاص.</p>')
        : '') +
      '</div>' +
      (joined.length ? '<h2 class="section">مجتمعاته</h2><div class="strip">' +
        joined.map((c) => '<button type="button" class="chip ' + colorClass(c) + '" data-act="openComm" data-id="' + c.id +
          '">' + esc(c.icon) + ' ' + esc(c.name) + '</button>').join('') +
        '</div>' : '') +
      '<h2 class="section">منشوراته</h2>' +
      (p.posts.length ? p.posts.map(postHtml).join('') : '<p class="empty">لسا ما نشر شي.</p>');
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
  if (view === 'comm' && currentComm) return renderComm(currentComm);
  await load();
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
  if (!title && !body) { toast('اكتب عنوان أو نص المنشور.'); return; }
  await api('/api/community/post', { commId, title, body, image: pendingImage });
  pendingImage = '';
  toast('✅ اننشر منشورك');
  commTab = 'posts';
  await renderComm(commId);
}

/* -------- محادثة صوتية داخل المجتمع (WebRTC mesh) -------- */
const voice = {
  commId: null, ws: null, selfId: null, stream: null, muted: false,
  camStream: null, camOn: false, camBusy: false,
  peers: [], pcs: {}, audios: {}, analysers: {}, status: '', joining: false,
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
          ? '✋ طلبت المايك، ناطر قبول صاحب القروب…'
          : '🔇 مايكك مقفل، اطلبه من صاحب القروب بزر ✋') + '</p>'
        : (voice.approver && waiting.length
          ? '<p class="voiceStatus">✋ ' + waiting.length + ' طالب مايك — اقبل أو ارفض من عند اسمه</p>' : '')) +
      (voice.status && voice.status.indexOf('متصل') !== 0 && voice.canMic
        ? '<p class="voiceStatus">' + esc(voice.status) + '</p>' : '');
    paintVoicePeers();
  } else if (count) {
    body.innerHTML = '<div class="presenceStrip"><span class="presenceDot"></span>' +
      '<span class="presenceText">🎙️ ' + count + ' بالصوت هسه' +
      (speakers && speakers.length
        ? ': ' + speakers.map(esc).join('، ') : '') + '</span>' +
      '<button class="btn green small" data-act="voiceJoin" data-id="' + rid + '">' +
      (voice.joining ? 'جاري الدخول…' : '✋ اطلب مايك وادخل') + '</button></div>';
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
          '" autoplay playsinline' + (self ? ' muted' : '') + (cam ? '' : ' hidden') + '></video>' +
        (cam ? '' : '<div class="videoAvatar">' + (p.avatar ? avatarImg(p.avatar, 'videoAvaImg', p.frame) : (p.isOwner ? '👑' : '🎙️')) + '</div>') +
        '<div class="videoName"><b>' + esc(p.username) + '</b>' +
        (self ? ' (أنت)' : '') +
        (p.rankLabel ? ' <span class="badge">' + esc(p.rankLabel) + '</span>' : '') +
        (p.isGuest ? ' <span class="badge mod">زائر</span>' : '') +
        (p.micRequested ? ' <span class="badge mod">✋ طالب مايك</span>' : '') +
        (p.modMuted ? ' <span class="badge mod">🔇 مكتوم</span>' : '') +
        ' <span class="voiceMic">' + (p.canMic && !p.muted ? '🎤' : '🔇') + (cam ? ' 📷' : '') + '</span>' +
        (voice.approver && !self && p.micRequested
          ? '<span class="micBtns"><button type="button" class="btn green small" data-act="micApprove" data-id="' + esc(p.id) + '">✅ اقبل</button>' +
            '<button type="button" class="btn red small" data-act="micReject" data-id="' + esc(p.id) + '">❌ ارفض</button></span>'
          : (voice.approver && !self && p.canMic && !p.approver
            ? '<span class="micBtns"><button type="button" class="btn ghost small" data-act="micRevoke" data-id="' + esc(p.id) + '">🔇 اسحب المايك</button></span>'
            : '')) +
        (voice.approver && !self && !p.isOwner
          ? '<span class="micBtns">' +
            (!p.canMic && !p.micRequested
              ? '<button type="button" class="btn green small" data-act="micApprove" data-id="' + esc(p.id) + '">🎤 أعطه مايك</button>' : '') +
            (p.modMuted
              ? '<button type="button" class="btn green small" data-act="modUnmute" data-id="' + esc(p.id) + '">🔊 فك الكتم</button>'
              : '<button type="button" class="btn ghost small" data-act="modMute" data-id="' + esc(p.id) + '">🔇 اكتم</button>') +
            '<button type="button" class="btn ghost small" data-act="modKick" data-id="' + esc(p.id) + '" data-name="' + esc(p.username) + '">👢 اطرد</button>' +
            '<button type="button" class="btn red small" data-act="modBan" data-id="' + esc(p.id) + '" data-name="' + esc(p.username) + '">🚫 احظر</button>' +
            '</span>'
          : '') +
        '</div></div>';
    }).join('') + '</div>'
    : '<p class="voiceStatus">أنت لحالك بالصوت، ناطرين الباقي 🎙️</p>';
  // إعادة ربط البثوث بعد إعادة الرسم
  for (const p of voice.peers) {
    const el = box.querySelector('video[data-video="' + p.id + '"]');
    if (!el) continue;
    const stream = p.id === voice.selfId ? voice.camStream : voice.remoteStreams[p.id];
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
      voice.audios[peer.id] = au;
      voiceAudioBox().appendChild(au);
    }
    au.srcObject = e.streams[0];
    const senderPeer = voice.peers.find((p) => p.id === peer.id);
    au.muted = !(senderPeer && senderPeer.canMic);
    const p = au.play();
    if (p && p.catch) p.catch(() => {
      voice.status = 'إذا ما سمعت صوت، كبس أي زر بالصفحة مرة.';
      refreshVoiceUi();
    });
    watchSpeaking(peer.id, e.streams[0]);
  };
  pc.onconnectionstatechange = () => {
    if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) {
      if (pc.connectionState === 'failed') {
        voice.status = 'ضعف اتصال مع ' + peer.username + ' — جرّب تطلع وتدخل.';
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
  if (voice.joining) return;
  if (voiceActive() && voice.commId === commId) return;
  if (voiceActive()) leaveVoice();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia ||
      typeof RTCPeerConnection === 'undefined') {
    toast('متصفحك ما يدعم المحادثة الصوتية. جرّب Safari أو Chrome محدّث.');
    return;
  }
  voice.joining = true;
  refreshVoiceUi();
  try {
    if (!data.me) { ensureGuest(''); }
    // المايك والكاميرا بطلب إذن واحد إذا كبس 📷 — أثبت على آيفون من طلبين ورا بعض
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
      // رفض/غياب الكاميرا ما يطيّح الدخول كله: نرجع صوت بس
      media = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      toast('📷 الكاميرا ما اشتغلت، دخلت صوت بس');
    }
    voice.stream = new MediaStream(media.getAudioTracks());
    if (withCam && media.getVideoTracks().length) {
      voice.camStream = new MediaStream(media.getVideoTracks());
      voice.camOn = true;
      const vt = voice.camStream.getVideoTracks()[0];
      vt.onended = () => { if (voice.camOn) toggleVoiceCamera(); };
    }
    const grant = await api('/api/community/voice-token', { commId });
    // العضو مايكه مقفل حتى يقبل المضيف/المنسق/القائد، وهم مايكهم مباشر
    voice.canMic = Boolean(grant.micDirect);
    voice.approver = Boolean(grant.micDirect);
    voice.micRequested = !grant.micDirect;
    voice.modMuted = false;
    voice.muted = !grant.micDirect;
    for (const track of voice.stream.getAudioTracks()) track.enabled = Boolean(grant.micDirect);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(proto + '//' + location.host +
      '/ws-community?token=' + encodeURIComponent(grant.token));
    voice.ws = ws;
    voice.commId = commId;
    voice.status = 'جاري الاتصال…';
    let helloResolve; let helloReject;
    const helloPromise = new Promise((res, rej) => { helloResolve = res; helloReject = rej; });
    const helloTimer = setTimeout(() => helloReject(new Error('voice-timeout')), 12000);
    ws.onmessage = (e) => {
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
        voice.status = voice.canMic ? 'متصل ✅ المايك مفتوح'
          : '✋ طلبت المايك، ناطر قبول صاحب القروب…';
        if (voice.stream) watchSpeaking(msg.selfId, voice.stream);
        for (const peer of msg.peers) makePeer(peer, true, msg.iceServers);
        if (voice.camOn) voiceSend({ type: 'voiceCamera', camera: true });
        clearTimeout(helloTimer); helloResolve(true);
        refreshVoiceUi();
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
      } else if (msg.type === 'voiceMicApproved') {
        voice.canMic = true; voice.micRequested = false; voice.muted = voice.modMuted;
        for (const track of (voice.stream ? voice.stream.getAudioTracks() : [])) track.enabled = !voice.modMuted;
        voice.status = 'متصل ✅ المايك مفتوح';
        toast('🎙️ انقبل طلبك، مايكك مفتوح هسه');
        refreshVoiceUi();
      } else if (msg.type === 'voiceMicRejected') {
        voice.micRequested = false; voice.muted = true;
        voice.status = 'انرفض طلب المايك هالمرة';
        toast('❌ صاحب القروب رفض طلب المايك هالمرة');
        refreshVoiceUi();
      } else if (msg.type === 'voiceMicRevoked') {
        voice.canMic = false; voice.micRequested = false; voice.muted = true;
        for (const track of (voice.stream ? voice.stream.getAudioTracks() : [])) track.enabled = false;
        voice.status = 'انسحب المايك';
        toast('🔇 صاحب القروب سحب المايك');
        refreshVoiceUi();
      } else if (msg.type === 'voiceMutedByMod') {
        voice.modMuted = true; voice.muted = true;
        for (const track of (voice.stream ? voice.stream.getAudioTracks() : [])) track.enabled = false;
        toast('🔇 كتمك المضيف أو المنسق أو القائد');
        refreshVoiceUi();
      } else if (msg.type === 'voiceUnmutedByMod') {
        voice.modMuted = false;
        if (voice.canMic) {
          voice.muted = false;
          for (const track of (voice.stream ? voice.stream.getAudioTracks() : [])) track.enabled = true;
        }
        toast('🔊 انفك الكتم عنك');
        refreshVoiceUi();
      } else if (msg.type === 'voiceKicked' || msg.type === 'voiceBanned') {
        toast(msg.type === 'voiceBanned' ? '🚫 انحظرت من القروب' : '👢 انطردت من الصوت');
        const kickedWs = voice.ws;
        cleanupVoice();
        if (kickedWs) { try { kickedWs.close(); } catch (e) {} }
        refreshVoiceUi();
      } else if (msg.type === 'voiceSignal') {
        handleVoiceSignal(msg);
      }
    };
    ws.onclose = () => {
      if (voice.ws === ws) {
        const wasIn = Boolean(voice.selfId);
        clearTimeout(helloTimer);
        if (!wasIn) helloReject(new Error('voice-closed'));
        cleanupVoice();
        toast(wasIn ? 'انقطعت المحادثة الصوتية.'
          : 'ما قدرنا نوصل المكالمة، جرّب كبس 🎙️ مرة ثانية.');
        refreshVoiceUi();
      }
    };
    ws.onerror = () => { voice.status = 'صار خطأ بالاتصال الصوتي.'; refreshVoiceUi(); };
    await helloPromise;
    try { await load(parentCommOf(commId) ? parentCommOf(commId).id : commId); } catch (e) {}
    refreshVoiceUi();
    return true;
  } catch (err) {
    cleanupVoice();
    if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
      toast('لازم تسمح بالمايك: كبس «سماح» أو فعّله من إعدادات المتصفح.');
    } else if (err && err.name === 'NotFoundError') {
      toast('ما لقينا مايك بجهازك.');
    } else {
      if (!err || !String(err.message || '').startsWith('voice-'))
        toast((err && err.message) || 'ما قدرنا ندخل المحادثة الصوتية.');
    }
    refreshVoiceUi();
    return false;
  } finally {
    voice.joining = false;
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
}
function leaveVoice() {
  if (!voiceActive() && !voice.stream) return;
  voiceSend({ type: 'voiceLeave' });
  const ws = voice.ws;
  cleanupVoice();
  if (ws) { try { ws.close(); } catch (e) {} }
  refreshVoiceUi();
}
function toggleVoiceMute() {
  if (!voice.stream) return;
  if (voice.modMuted) {
    // كتم المشرف/المضيف ما ينفك من عندك، بس هو يقدر يفكه
    voice.muted = true;
    for (const track of voice.stream.getAudioTracks()) track.enabled = false;
    toast('🔇 كتمك المشرف، ناطر يفك الكتم عنك');
    refreshVoiceUi();
    return;
  }
  if (!voice.canMic) {
    if (voice.micRequested) {
      voice.micRequested = false;
      voiceSend({ type: 'voiceMicCancel' });
      toast('ألغيت طلب المايك.');
    } else {
      voice.micRequested = true;
      voiceSend({ type: 'voiceMicRequest' });
      toast('✋ طلبت المايك، ناطر قبول صاحب القروب…');
    }
    refreshVoiceUi();
    return;
  }
  voice.muted = !voice.muted;
  for (const track of voice.stream.getAudioTracks()) track.enabled = !voice.muted;
  const me = voice.peers.find((p) => p.id === voice.selfId);
  if (me) me.muted = voice.muted;
  voiceSend({ type: 'voiceMute', muted: voice.muted });
  refreshVoiceUi();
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
          // احتياط: ما في قناة جاهزة، ضيف وعدّي عرض جديد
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
      voice.status = 'الكاميرا شغالة 📷✅';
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
      toast('لازم تسمح بالكاميرا: كبس «سماح» أو فعّلها من إعدادات المتصفح.');
    } else if (err && err.name === 'NotFoundError') {
      toast('ما لقينا كاميرا بجهازك.');
    } else {
      toast((err && err.message) || 'ما قدرنا نشغّل الكاميرا.');
    }
  } finally {
    voice.camBusy = false;
    refreshVoiceUi();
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
  if (isStandalone()) { toast('مجتمعي مثبّت عندك أصلًا ✅'); return; }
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
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

document.addEventListener('click', async (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) {
    clearInterval(chatTimer); clearInterval(dmTimer); currentDm = null;
    leaveVoice();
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
  const GUARDED_ACTS = ['buyCoins', 'buyFrame', 'buyBubble', 'sendGift', 'createComm', 'createGroup',
    'publishHere', 'publishPick', 'storyPublish', 'createPoll'];
  const guardKey = GUARDED_ACTS.includes(act)
    ? act + ':' + (t.dataset.id || t.dataset.plan || t.dataset.frame || t.dataset.bubble || t.dataset.gift || '')
    : null;
  if (guardKey) {
    if (inFlightActs.has(guardKey) || t.disabled) return;
    inFlightActs.add(guardKey);
    t.disabled = true;
  }
  try {
    if (act === 'guestEnter') {
      const nameEl = document.getElementById('guestName');
      const name = nameEl ? nameEl.value.trim() : '';
      if (!name) { toast('حط اسمك وادخل 🌟'); if (nameEl) nameEl.focus(); return; }
      ensureGuest(name);
      toast('🌟 أهلًا بيك ' + name + '، كل شي مجاني');
      await refreshAndRender();
    } else if (act === 'guestRename') {
      const nameEl = document.getElementById('guestNameEdit');
      const name = nameEl ? nameEl.value.trim() : '';
      if (!name) { toast('حط اسمك الجديد 🌟'); if (nameEl) nameEl.focus(); return; }
      ensureGuest(name);
      toast('✅ صار اسمك ' + name + ' — مناصب اسمك القديم محفوظة وترجع بس ترجع له');
      await refreshAndRender();
    } else if (act === 'toggleRename') {
      const box = document.getElementById('renameBox');
      if (box) { box.hidden = !box.hidden; if (!box.hidden) { const n = document.getElementById('guestNameEdit'); if (n) n.focus(); } }
    } else if (act === 'toggleAccount') {
      const box = document.getElementById('accountBox');
      if (box) { box.hidden = !box.hidden; if (!box.hidden) { const u = document.getElementById('authUser'); if (u) u.focus(); } }
    } else if (act === 'guestLogout') {
      leaveVoice();
      aiMsgs = []; aiSave();
      currentProfileUser = null;
      try {
        // الخروج ما يمسح هويات الأسماء المحفوظة على الجهاز؛ بس يوقف الدخول الحالي.
        // بس يرجع يدخل بنفس اسمه من نفس الجهاز، ترجع هويته ومنصبه.
        const store = guestStore();
        store.active = false;
        saveGuestStore(store);
        localStorage.removeItem('majtamaiSeen');
        localStorage.removeItem('majtamaiAiMsgs');
      } catch (e) {}
      toast('خرجت، ومنصبك محفوظ ويرجع بس تدخل بنفس اسمك من هالجهاز 🌟');
      await load(); renderDiscover();
    } else if (act === 'login' || act === 'register') {
      const username = document.getElementById('authUser').value.trim();
      const password = document.getElementById('authPass').value;
      if (!username || !password) { toast('اكتب اسم المستخدم وكلمة السر.'); return; }
      await api(act === 'login' ? '/api/login' : '/api/register', { username, password });
      toast(act === 'login' ? '✅ أهلًا بيك' : '✅ صار عندك حساب، أهلًا بيك');
      await refreshAndRender();
    } else if (act === 'logout') {
      leaveVoice();
      await api('/api/logout', {});
      await load(); renderDiscover();
    } else if (act === 'openComm') {
      if (voiceActive() && voice.commId !== t.dataset.id) leaveVoice();
      currentRoom = null; watchBoxOpen = false;
      commTab = 'room';
      await renderComm(t.dataset.id);
    } else if (act === 'openChat') {
      if (voiceActive() && voice.commId !== (t.dataset.group || t.dataset.id)) leaveVoice();
      currentRoom = t.dataset.group || null; watchBoxOpen = false;
      commTab = 'room';
      await renderComm(t.dataset.id);
    } else if (act === 'openGroup') {
      if (voiceActive() && voice.commId !== (t.dataset.id || currentComm)) leaveVoice();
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
        toast('حط اسم القروب 🌟');
        if (nameEl) nameEl.focus();
        return;
      }
      if (!data.me) {
        ensureGuest('');
        await load(t.dataset.id);
      }
      const gr = await api('/api/community/group-create', {
        commId: t.dataset.id, name: gname,
        icon: gicon,
        cover: pendingGroupCover || '',
      });
      pendingGroupCover = '';
      toast('✅ انفتح قروبك «' + gr.group.name + '»');
      currentRoom = gr.group.id; watchBoxOpen = false;
      commTab = 'room';
      await renderComm(t.dataset.id);
    } else if (act === 'deleteGroup') {
      if (!confirm(trText('متأكد تحذف قروب «' + (t.dataset.name || '') + '» ودردشته؟'))) return;
      await api('/api/community/group-delete', { id: t.dataset.id });
      if (voiceActive() && voice.commId === t.dataset.id) leaveVoice();
      if (currentRoom === t.dataset.id) { currentRoom = null; }
      toast('انحذف القروب.');
      commTab = 'groups';
      await renderComm(currentComm);
    } else if (act === 'shareApp') {
      await shareInvite('', '');
    } else if (act === 'shareComm') {
      await shareInvite(t.dataset.id, t.dataset.name || '', t.dataset.group || '');
    } else if (act === 'copyLink') {
      await copyInvite(t.dataset.id, t.dataset.group || '');
    } else if (act === 'guestQuick') {
      window.scrollTo(0, 0);
      const nameEl = document.getElementById('guestName');
      if (nameEl) nameEl.focus();
    } else if (act === 'notifsToggle') {
      notifsOpen = !notifsOpen;
      if (notifsOpen && data.notifUnread) {
        try { await api('/api/community/notifs-read', {}); } catch (e) {}
        await load();
      }
      renderDiscover();
    } else if (act === 'storyForm') {
      if (!data.me) { ensureGuest(''); await load(); }
      storyFormOpen = !storyFormOpen;
      if (storyFormOpen) storyImage = '';
      renderDiscover();
      const stEl = document.getElementById('storyText');
      if (stEl) stEl.focus();
    } else if (act === 'storyPublish') {
      const text = document.getElementById('storyText').value.trim();
      const icon = document.getElementById('storyIcon').value;
      if (!text && !storyImage) { toast('اكتب شي بقصتك أو حط صورة ⏳'); return; }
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
      if (!data.me) { ensureGuest(''); await load(); }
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
      if (!data.me) { ensureGuest(''); await load(); }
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
      commTab = 'members';
      await renderComm(t.dataset.id);
    } else if (act === 'reportPost') {
      await api('/api/community/report', { commId: t.dataset.comm, kind: 'post',
        targetId: t.dataset.id, text: 'بلاغ عن منشور' });
      toast('🚩 وصل بلاغك للمالك، شكرًا');
    } else if (act === 'chatReact') {
      if (!data.me) { ensureGuest(''); await load(); }
      await api('/api/community/chat-react', { commId: t.dataset.id, messageId: t.dataset.msg });
      await refreshChat(t.dataset.id);
    } else if (act === 'toggleGroupHost') {
      const rr = await api('/api/community/group-host', { id: t.dataset.id,
        memberRef: t.dataset.ref, username: t.dataset.user });
      toast(rr.removed ? '✅ انشالت مضيفيته' : '🎉 صار مضيف القروب 🎤');
      commTab = 'members';
      await renderComm(currentComm);
    } else if (act === 'transferGroup') {
      if (!confirm('تنقل ملكية القروب لـ«' + (t.dataset.user || '') + '» ويصير صاحبه ومضيفه؟')) return;
      await api('/api/community/group-transfer', { id: t.dataset.id,
        memberRef: t.dataset.ref, username: t.dataset.user });
      toast('🎤 انتقلت ملكية القروب لـ«' + (t.dataset.user || '') + '»');
      commTab = 'members';
      await renderComm(currentComm);
    } else if (act === 'toggleMod') {
      if (t.dataset.rank === 'owner' &&
          !confirm('تنقل قيادة المجتمع لـ«' + (t.dataset.user || '') + '» ويصير القائد المالك؟')) return;
      const rr = await api('/api/community/mod', { id: t.dataset.id, memberRef: t.dataset.ref,
        username: t.dataset.user, rank: t.dataset.rank || 'coordinator' });
      toast(rr.transferred ? '👑 انتقلت القيادة لـ«' + (t.dataset.user || '') + '»'
        : rr.removed ? '✅ انشالت الرتبة' : '🎉 صار ' + (rr.rankLabel || 'برتبة جديدة'));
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
      leaveVoice();
      currentRoom = null; watchBoxOpen = false;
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
      if (voiceActive() && parentCommOf(voice.commId) &&
          parentCommOf(voice.commId).id === t.dataset.id) leaveVoice();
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
        cover: pendingCommCover || '',
      });
      pendingCommCover = '';
      toast('✅ صار مجتمعك جاهز');
      currentRoom = null; watchBoxOpen = false;
      commTab = 'room';
      await renderComm(r.community.id);
    } else if (act === 'deleteComm') {
      if (!confirm(trText('متأكد تحذف هالمجتمع وكل منشوراته؟'))) return;
      if (voiceActive() && parentCommOf(voice.commId) &&
          parentCommOf(voice.commId).id === t.dataset.id) leaveVoice();
      await api('/api/community/delete', { id: t.dataset.id });
      toast('انحذف المجتمع.');
      await load(); renderDiscover();
    } else if (act === 'publishHere') {
      await publishPost(t.dataset.id);
    } else if (act === 'publishPick') {
      await publishPost(document.getElementById('pubComm').value);
    } else if (act === 'like') {
      if (!data.me) { toast('ادخل كزائر مجانًا حتى تحط لايك.'); return; }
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
      if (!confirm(trText('تحظر ' + (t.dataset.name || '') + '؟ ما يقدر يرجع.'))) return;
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
      } else {
        watchBoxOpen = !watchBoxOpen;
        if (watchBoxOpen) watchSearch.wantFocus = true; else watchSearchReset();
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
      if (!data.me) { toast('حط اسمك وادخل كزائر من فوق أولًا 🌟'); window.scrollTo(0, 0); return; }
      const searchEl = document.getElementById('watchSearch');
      const q = searchEl ? searchEl.value.trim() : '';
      if (!q) { toast('اكتب اسم الأغنية أو أي شي بدك ياه 🎬'); if (searchEl) searchEl.focus(); return; }
      const c1 = parentCommOf(t.dataset.id);
      // إذا لصق رابط يوتيوب بنفس الخانة يشتغل فورًا، بلا بحث
      const pasted = q.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
      if (pasted) {
        await api('/api/community/watch/start', { commId: t.dataset.id, url: q });
        watchBoxOpen = false; watchSearchReset();
        toast('🎬 بدأت المشاهدة، الكل يشوف معك');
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
        watchSearch.error = err.message || 'البحث ما اشتغل هسه 🎬';
      }
      watchSearch.busy = false;
      if (c1 && watchBoxOpen && !watch.active) paintWatch(c1);
    } else if (act === 'watchRetry' || act === 'watchSuggest') {
      if (!data.me) { toast('حط اسمك وادخل كزائر من فوق أولًا 🌟'); window.scrollTo(0, 0); return; }
      if (watch.active) {
        try { await api('/api/community/watch/stop', { commId: t.dataset.id }); }
        catch (err) { toast('القادة والمنسقون والمضيف بس يقدروا يبدّلوا الفيديو 🎬'); return; }
        watch.active = false; watch.videoId = null; watch.embedErrorFor = null;
      }
      const cRetry = parentCommOf(t.dataset.id);
      if (act === 'watchSuggest') {
        await api('/api/community/watch/start',
          { commId: t.dataset.id, url: 'https://youtu.be/' + t.dataset.vid });
        watchBoxOpen = false; watchSearchReset();
        toast('🎬 بدأت المشاهدة، الكل يشوف معك');
        if (cRetry) await refreshWatch(cRetry, true);
      } else {
        watchBoxOpen = true; watchSearchReset(); watchSearch.wantFocus = true;
        watch.paintedKey = '';
        if (cRetry) { paintWatch(cRetry); paintComposer(cRetry); }
      }
    } else if (act === 'watchToggle') {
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
      watch.paintedKey = ''; watch.serverPlaying = null; watchBoxOpen = false;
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
      const cg = parentCommOf(t.dataset.id); if (cg) paintComposer(cg);
    } else if (act === 'sendGift') {
      const toEl = document.getElementById('giftTo');
      const toUsername = toEl ? toEl.value : '';
      if (!toUsername) { toast('اختر شخصًا تهديه 🎁'); return; }
      const r = await api('/api/community/gift',
        { commId: t.dataset.id, giftId: t.dataset.gift, toUsername });
      data.balance = r.balance;
      toast(r.message);
      const cg2 = parentCommOf(t.dataset.id);
      if (cg2) { paintComposer(cg2); await refreshChat(t.dataset.id); }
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
    } else if (act === 'backAi') {
      await load(); renderDiscover();
    } else if (act === 'aiSend') {
      const input = document.getElementById('aiText');
      const text = input ? input.value.trim() : '';
      if (!text) { toast('اكتب سؤالك للمساعد ✨'); return; }
      if (input) input.value = '';
      await aiAsk(text);
    } else if (act === 'aiChip') {
      await aiAsk(t.dataset.q || '');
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
      if (block && !confirm(trText('تحظر هالشخص؟ ما عاد يقدر يراسلك خاص.'))) return;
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
  if (e.key !== 'Enter') return;
  if (e.target && (e.target.id === 'authPass' || e.target.id === 'authUser')) {
    const btn = document.querySelector('[data-act="login"]');
    if (btn) btn.click();
  }
  if (e.target && e.target.id === 'watchSearch') {
    const btn = document.querySelector('[data-act="watchSearch"]');
    if (btn) btn.click();
  }
  if (e.target && e.target.id === 'guestName') {
    const btn = document.querySelector('[data-act="guestEnter"]');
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
  if (e.target && e.target.id === 'guestNameEdit') {
    const btn = document.querySelector('[data-act="guestRename"]');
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
    if (data.me && data.me.nearbyEnabled) nearbyState.enabled = true;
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
    app.innerHTML = '<p class="empty">ما قدرنا نحمّل مجتمعي. حدّث الصفحة وجرّب مرة ثانية.</p>';
  }
})();
