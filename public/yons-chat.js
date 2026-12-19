/* Yons Chat native WebSocket client (no Socket.IO dependency). */
class YonsSocket {
  constructor() {
    this.handlers = {}; this.queue = [];
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    this.ws = new WebSocket(proto + "//" + location.host + "/ws-yons-chat");
    this.ws.onopen = () => {
      this.queue.splice(0).forEach((m) => this.ws.send(m));
      (this.handlers.connect || []).forEach((fn) => fn());
    };
    this.ws.onmessage = (event) => {
      let msg; try { msg = JSON.parse(event.data); } catch (_e) { return; }
      (this.handlers[msg.type] || []).forEach((fn) => fn(msg.payload));
    };
    this.ws.onerror = () => { try { this.ws.close(); } catch (_e) {} };
    this.ws.onclose = () => (this.handlers.disconnect || []).forEach((fn) => fn());
  }
  emit(type, payload) {
    const data = JSON.stringify({ type, payload });
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(data);
    else if (this.ws.readyState === WebSocket.CONNECTING) this.queue.push(data);
  }
  on(type, fn) { (this.handlers[type] ||= []).push(fn); }
}
const socket = new YonsSocket();

const $ = (id) => document.getElementById(id);
const $$ = (s) => [...document.querySelectorAll(s)];

const I18N = {
  ar: { onlineNow:"المتصلون الآن", tagline:"تحدث .. تعرف .. أصدقاء جدد", videoChat:"محادثة فيديو", voiceChat:"محادثة صوت", textChat:"دردشة كتابية", startNow:"ابدأ الآن", createAccount:"إنشاء حساب", myLanguage:"لغتي", searchLanguage:"أبحث عن شخص يتكلم", myCountry:"بلدي", prefCountry:"الدولة المفضلة", moreThanChat:"أكثر من مجرد دردشة", pressStart:"اضغط «شخص جديد» للتواصل", live:"مباشر", newPerson:"شخص جديد", report:"إبلاغ", block:"حظر", online:"متصل الآن", gift:"هدية", vipMembership:"عضوية VIP", stickers:"ملصقات", gifts:"الهدايا", demoCoins:"العملات والهدايا تجريبية، لا يوجد دفع حقيقي.", sendGift:"إرسال هدية", vipSub:"مزايا حصرية وتجربة أفضل", perk1:"دردشة بدون إعلانات", perk2:"أولوية في المحادثات", perk3:"إطارات مميزة للحساب", perk4:"هدايا مجانية يومية", oneMonth:"شهر واحد", threeMonths:"3 أشهر", save20:"وفّر 20%", subscribeNow:"اشترك الآن", vipDemo:"ادفع بـ PayPal، وبعد تأكد المالك يصلك كود تفعيل تدخله هنا.", myProfile:"ملفي الشخصي", followers:"متابع", friends:"الأصدقاء", level:"مستوى", myChats:"محادثاتي", settings:"الإعدادات", support:"المساعدة والدعم", aboutApp:"حول التطبيق", logout:"تسجيل الخروج", language:"اللغة", save:"حفظ", home:"الرئيسية", call:"مكالمة", chat:"دردشة", profile:"ملفي", close:"إغلاق",
    writeMessage:"اكتب رسالة...", messagesHere:"رسائلك ستظهر هنا ✨", waiting:"بانتظار شخص جديد", searching:"نبحث لك عن شخص مناسب…", connected:"تم الاتصال!", partnerLeft:"غادر الشخص الآخر", ended:"انتهت المحادثة", needPartner:"اتصل بشخص أولاً، لم تُرسل الرسالة.", noCoins:"رصيدك التجريبي لا يكفي.", giftSent:"تم إرسال الهدية التجريبية 🎁", giftReceived:"وصلك هدية", dailyDone:"أخذت مكافأة اليوم بالفعل.", dailyGot:"مبروك! +10 عملات تجريبية 🪙", micOn:"الميكروفون يعمل", micOff:"تم كتم الميكروفون", camOn:"الكاميرا تعمل", camOff:"تم إيقاف الكاميرا", noMic:"لا يوجد ميكروفون يعمل الآن.", noCam:"لا توجد كاميرا تعمل الآن.", mediaDenied:"لم تسمح بالكاميرا أو الميكروفون، ستكمل بالكتابة فقط.", noMediaSupport:"المتصفح لا يدعم الكاميرا هنا، ستكمل بالكتابة فقط.", weakCall:"ضعف اتصال الصوت والصورة، الكتابة ما زالت تعمل", callFail:"تعذر بدء الصوت والصورة، الكتابة تعمل.", rateLimited:"انتظر قليلاً ثم حاول مرة أخرى.", reported:"شكراً، تم تسجيل البلاغ.", blockedMsg:"تم حظر هذا المستخدم لهذه الجلسة.", noChatReport:"لا توجد محادثة للإبلاغ عنها.", noChatBlock:"لا يوجد مستخدم لحظره.", disconnected:"انقطع الاتصال بالخادم", transferring:"الخادم لا يرد، ننقلك تلقائيًا إلى الخادم الاحتياطي…", install:"تثبيت", installTitle:"تثبيت Yons Chat", installBody:"لتثبيته مع تطبيقاتك: اضغط زر المشاركة في المتصفح، ثم اختر «إضافة إلى الشاشة الرئيسية»، ثم «إضافة».", vipNoPay:"ادفع المبلغ بـ PayPal واكتب اسمك في ملاحظة الدفع، وبعد تأكد المالك يعطيك كود تفعيل تدخله هنا فيعمل VIP فورًا.", accountTitle:"إنشاء حساب", accountBody:"اكتب اسمك ليظهر في ملفك ومحادثاتك. هذا حساب محلي على جهازك في هذه النسخة التجريبية، بلا كلمة سر وبلا دفع.", accountName:"اسمك", accountSave:"حفظ الحساب", accountSaved:"تم حفظ حسابك ✅", settingsBody:"لغة التطبيق وتفضيلات المطابقة تُحفظ على جهازك. غيّر اللغة من شاشة اللغة، والبلد واللغة المفضلة من الشاشة الرئيسية.", helpBody:"إذا واجهت إساءة أثناء مكالمة أو دردشة، اضغط «إبلاغ» أو «حظر». لا تشارك معلوماتك الخاصة أو كلمات السر مع الغرباء.", aboutBody:"Yons Chat — دردشة عشوائية بالفيديو والصوت والكتابة، مع هدايا وعضوية VIP. نسخة تجريبية: العملات والاشتراك بلا دفع حقيقي.", logoutDone:"تم تسجيل الخروج من الحساب المحلي.", voiceNeedPartner:"اتصل بشخص أولاً لإرسال رسالة صوتية.", voiceRecording:"جاري التسجيل… اضغط الميكروفون مرة ثانية للإرسال", voiceTooLong:"الرسالة الصوتية طويلة، جرّب أقصر.", voiceFail:"تعذر التسجيل الصوتي هنا.", me:"أنا", guest:"ضيف", vipActivate:"تفعيل بالكود", vipOwner:"أنا المالك", vipActiveUntil:"VIP مفعّل حتى", vipInactive:"VIP غير مفعّل بعد", vipCodeBad:"الكود غير صحيح أو منتهي.", vipCodeOk:"تم تفعيل VIP 👑", vipEnterCode:"أدخل كود التفعيل أولًا.", vipOwnerTitle:"لوحة المالك", vipOwnerBody:"اكتب كلمة سر المالك. فعّل VIP لنفسك مجانًا، أو اصنع كودًا تعطيه لمن دفع لك يدويًا.", vipOwnerPassword:"كلمة سر المالك", vipSelfActivate:"تفعيل VIP لي مجانًا", vipMakeCode:"صنع كود للزبون", vipOwnerBad:"كلمة السر غير صحيحة.", vipCodeMade:"الكود جاهز، انسخه وأعطه للزبون بعد تأكد الدفع:", vipDailyVip:"مكافأة VIP اليومية +50 عملة 👑", payPaypal:"ادفع بـ PayPal", paypalAuto:"ادفع PayPal ويتفعّل VIP تلقائيًا", emailForCode:"إيميلك ليصلك كود التفعيل", codeSent:"وصلك الكود، وتفعّل VIP عندك", paypalWorking:"جارٍ تجهيز الدفع…", paypalFailed:"تعذر تجهيز دفع PayPal، جرّب مرة أخرى.", paypalCancelled:"أُلغي الدفع.", autoBanned:"تم حظرك تلقائيًا بسبب البلاغات أو الإساءة حتى", messageBlocked:"حُجبت الرسالة لأنها مسيئة. تكرارها يسبب حظرًا تلقائيًا." },
  de: { onlineNow:"Jetzt online", tagline:"Chatten .. Kennenlernen .. Neue Freunde", videoChat:"Videochat", voiceChat:"Sprachchat", textChat:"Textchat", startNow:"Jetzt starten", createAccount:"Konto erstellen", myLanguage:"Meine Sprache", searchLanguage:"Ich suche jemanden, der spricht", myCountry:"Mein Land", prefCountry:"Bevorzugtes Land", moreThanChat:"Mehr als nur Chat", pressStart:"Tippe auf „Neue Person“", live:"Live", newPerson:"Neue Person", report:"Melden", block:"Blockieren", online:"Online", gift:"Geschenk", vipMembership:"VIP-Mitgliedschaft", stickers:"Sticker", gifts:"Geschenke", demoCoins:"Münzen und Geschenke sind Demo, keine echte Zahlung.", sendGift:"Geschenk senden", vipSub:"Exklusive Vorteile, besseres Erlebnis", perk1:"Chat ohne Werbung", perk2:"Priorität in Chats", perk3:"Besondere Profilrahmen", perk4:"Tägliche Gratis-Geschenke", oneMonth:"1 Monat", threeMonths:"3 Monate", save20:"20% sparen", subscribeNow:"Jetzt abonnieren", vipDemo:"Mit PayPal zahlen, nach Bestätigung erhältst du einen Aktivierungscode.", myProfile:"Mein Profil", followers:"Follower", friends:"Freunde", level:"Level", myChats:"Meine Chats", settings:"Einstellungen", support:"Hilfe & Support", aboutApp:"Über die App", logout:"Abmelden", language:"Sprache", save:"Speichern", home:"Start", call:"Anruf", chat:"Chat", profile:"Profil", close:"Schließen",
    writeMessage:"Nachricht schreiben...", messagesHere:"Deine Nachrichten erscheinen hier ✨", waiting:"Warten auf eine neue Person", searching:"Wir suchen eine passende Person…", connected:"Verbunden!", partnerLeft:"Die andere Person ist gegangen", ended:"Chat beendet", needPartner:"Verbinde dich zuerst mit jemandem; nichts gesendet.", noCoins:"Nicht genug Demo-Münzen.", giftSent:"Demo-Geschenk gesendet 🎁", giftReceived:"Du hast ein Geschenk erhalten", dailyDone:"Tagesbonus schon abgeholt.", dailyGot:"Glückwunsch! +10 Demo-Münzen 🪙", micOn:"Mikrofon an", micOff:"Mikrofon stumm", camOn:"Kamera an", camOff:"Kamera aus", noMic:"Kein Mikrofon aktiv.", noCam:"Keine Kamera aktiv.", mediaDenied:"Kamera/Mikrofon nicht erlaubt, weiter nur Text.", noMediaSupport:"Browser unterstützt hier keine Kamera, weiter nur Text.", weakCall:"Audio/Video schwach, Text geht weiter", callFail:"Audio/Video konnte nicht starten, Text geht.", rateLimited:"Bitte kurz warten und erneut versuchen.", reported:"Danke, Meldung gespeichert.", blockedMsg:"Nutzer für diese Sitzung blockiert.", noChatReport:"Kein Chat zum Melden.", noChatBlock:"Kein Nutzer zum Blockieren.", disconnected:"Verbindung zum Server getrennt", transferring:"Server antwortet nicht, wir wechseln automatisch zum Ersatzserver…", install:"Installieren", installTitle:"Yons Chat installieren", installBody:"Zum Installieren: Teilen-Button im Browser tippen, dann „Zum Home-Bildschirm“ und „Hinzufügen“ wählen.", vipNoPay:"Betrag mit PayPal zahlen, Namen in die Zahlungsnotiz schreiben. Nach Bestätigung gibt der Inhaber dir einen Aktivierungscode.", accountTitle:"Konto erstellen", accountBody:"Schreib deinen Namen für Profil und Chats. Lokales Konto auf deinem Gerät in dieser Demo, ohne Passwort und ohne Zahlung.", accountName:"Dein Name", accountSave:"Konto speichern", accountSaved:"Konto gespeichert ✅", settingsBody:"App-Sprache und Match-Einstellungen werden auf deinem Gerät gespeichert. Sprache auf dem Sprachbildschirm ändern, Land und Sprache auf dem Startbildschirm.", helpBody:"Bei Missbrauch im Anruf oder Chat „Melden“ oder „Blockieren“ tippen. Teile keine privaten Daten oder Passwörter mit Fremden.", aboutBody:"Yons Chat — Zufalls-Chat per Video, Sprache und Text, mit Geschenken und VIP. Demo-Version: Münzen und Abo ohne echte Zahlung.", logoutDone:"Vom lokalen Konto abgemeldet.", voiceNeedPartner:"Verbinde dich zuerst für eine Sprachnachricht.", voiceRecording:"Aufnahme läuft… Mikrofon erneut tippen zum Senden", voiceTooLong:"Sprachnachricht zu lang, bitte kürzer.", voiceFail:"Sprachaufnahme hier nicht möglich.", me:"Ich", guest:"Gast", vipActivate:"Mit Code aktivieren", vipOwner:"Ich bin der Inhaber", vipActiveUntil:"VIP aktiv bis", vipInactive:"VIP noch nicht aktiv", vipCodeBad:"Code falsch oder abgelaufen.", vipCodeOk:"VIP aktiviert 👑", vipEnterCode:"Bitte zuerst den Code eingeben.", vipOwnerTitle:"Inhaber-Bereich", vipOwnerBody:"Inhaber-Passwort eingeben. VIP für dich gratis aktivieren oder Code für zahlende Kunden erstellen.", vipOwnerPassword:"Inhaber-Passwort", vipSelfActivate:"VIP für mich gratis aktivieren", vipMakeCode:"Code für Kunden erstellen", vipOwnerBad:"Falsches Passwort.", vipCodeMade:"Code bereit, nach Zahlung an den Kunden geben:", vipDailyVip:"Täglicher VIP-Bonus +50 Münzen 👑", payPaypal:"Mit PayPal zahlen", paypalAuto:"Mit PayPal zahlen, VIP aktiviert sich automatisch", paypalWorking:"Zahlung wird vorbereitet…", paypalFailed:"PayPal-Zahlung konnte nicht vorbereitet werden.", paypalCancelled:"Zahlung abgebrochen.", autoBanned:"Automatisch gesperrt wegen Meldungen oder Beleidigungen bis", messageBlocked:"Nachricht blockiert. Wiederholung führt zur automatischen Sperre." },
  en: { onlineNow:"Online now", tagline:"Chat .. Meet .. New friends", videoChat:"Video chat", voiceChat:"Voice chat", textChat:"Text chat", startNow:"Start now", createAccount:"Create account", myLanguage:"My language", searchLanguage:"Looking for someone who speaks", myCountry:"My country", prefCountry:"Preferred country", moreThanChat:"More than just chat", pressStart:"Tap “New person” to connect", live:"Live", newPerson:"New person", report:"Report", block:"Block", online:"Online now", gift:"Gift", vipMembership:"VIP membership", stickers:"Stickers", gifts:"Gifts", demoCoins:"Coins and gifts are demo only, no real payment.", sendGift:"Send gift", vipSub:"Exclusive perks, better experience", perk1:"Ad-free chat", perk2:"Priority in chats", perk3:"Special profile frames", perk4:"Daily free gifts", oneMonth:"1 month", threeMonths:"3 months", save20:"Save 20%", subscribeNow:"Subscribe now", vipDemo:"Pay with PayPal, after the owner confirms you receive an activation code to enter here.", myProfile:"My profile", followers:"Followers", friends:"Friends", level:"Level", myChats:"My chats", settings:"Settings", support:"Help & support", aboutApp:"About the app", logout:"Log out", language:"Language", save:"Save", home:"Home", call:"Call", chat:"Chat", profile:"Profile", close:"Close",
    writeMessage:"Write a message...", messagesHere:"Your messages will appear here ✨", waiting:"Waiting for a new person", searching:"Finding a match for you…", connected:"Connected!", partnerLeft:"The other person left", ended:"Chat ended", needPartner:"Connect with someone first; message not sent.", noCoins:"Not enough demo coins.", giftSent:"Demo gift sent 🎁", giftReceived:"You received a gift", dailyDone:"Daily bonus already claimed.", dailyGot:"Congrats! +10 demo coins 🪙", micOn:"Microphone on", micOff:"Microphone muted", camOn:"Camera on", camOff:"Camera off", noMic:"No microphone active.", noCam:"No camera active.", mediaDenied:"Camera/mic not allowed, continuing text-only.", noMediaSupport:"Browser does not support camera here, text-only.", weakCall:"Audio/video weak, text still works", callFail:"Could not start audio/video, text works.", rateLimited:"Wait a moment and try again.", reported:"Thanks, report recorded.", blockedMsg:"User blocked for this session.", noChatReport:"No chat to report.", noChatBlock:"No user to block.", disconnected:"Disconnected from server", transferring:"Server is not responding, moving you automatically to the backup server…", install:"Install", installTitle:"Install Yons Chat", installBody:"To install it with your apps: tap the browser Share button, choose “Add to Home Screen”, then “Add”.", vipNoPay:"Pay the amount with PayPal and write your name in the payment note. After confirmation the owner gives you an activation code.", accountTitle:"Create account", accountBody:"Write your name for your profile and chats. Local account on your device in this demo, no password and no payment.", accountName:"Your name", accountSave:"Save account", accountSaved:"Account saved ✅", settingsBody:"App language and matching preferences are saved on your device. Change language on the Language screen, country and preferred language on Home.", helpBody:"If someone abuses a call or chat, tap Report or Block. Never share private info or passwords with strangers.", aboutBody:"Yons Chat — random video, voice and text chat with gifts and VIP. Demo version: coins and subscription with no real payment.", logoutDone:"Logged out of the local account.", voiceNeedPartner:"Connect with someone first to send a voice message.", voiceRecording:"Recording… tap the mic again to send", voiceTooLong:"Voice message too long, try shorter.", voiceFail:"Voice recording not available here.", me:"Me", guest:"Guest", vipActivate:"Activate with code", vipOwner:"I am the owner", vipActiveUntil:"VIP active until", vipInactive:"VIP not active yet", vipCodeBad:"Code is invalid or expired.", vipCodeOk:"VIP activated 👑", vipEnterCode:"Enter the activation code first.", vipOwnerTitle:"Owner panel", vipOwnerBody:"Enter the owner password. Activate VIP for yourself free, or make a code for a customer who paid you manually.", vipOwnerPassword:"Owner password", vipSelfActivate:"Activate VIP for me free", vipMakeCode:"Make a customer code", vipOwnerBad:"Wrong password.", vipCodeMade:"Code ready, give it to the customer after payment is confirmed:", vipDailyVip:"Daily VIP bonus +50 coins 👑", payPaypal:"Pay with PayPal", paypalAuto:"Pay with PayPal, VIP activates automatically", paypalWorking:"Preparing payment…", paypalFailed:"Could not prepare PayPal payment, try again.", paypalCancelled:"Payment cancelled.", autoBanned:"Automatically banned for reports or abuse until", messageBlocked:"Message blocked as abusive. Repeating it causes an automatic ban." }
};
let lang = localStorage.getItem("yons-ui-lang") || "ar";
if (!I18N[lang]) lang = "ar";
const t = (k) => (I18N[lang] && I18N[lang][k]) || I18N.ar[k] || k;

const GIFTS = [
  { id:"rose", ico:"🌹", cost:10, names:{ar:"وردة",de:"Rose",en:"Rose"} },
  { id:"heart", ico:"❤️", cost:50, names:{ar:"قلب",de:"Herz",en:"Heart"} },
  { id:"bear", ico:"🧸", cost:100, names:{ar:"دب صغير",de:"Teddy",en:"Teddy bear"} },
  { id:"crown", ico:"👑", cost:500, names:{ar:"تاج ملكي",de:"Krone",en:"Royal crown"} },
  { id:"car", ico:"🚗", cost:1000, names:{ar:"سيارة فاخرة",de:"Luxusauto",en:"Luxury car"} },
  { id:"diamond", ico:"💎", cost:2000, names:{ar:"ألماس",de:"Diamant",en:"Diamond"} }
];
const STICKERS = ["😊","😂","😍","🥰","😎","🤩","👍","❤️","🔥","🎉","👑","🌹","😘","🤔","😴","🙏","💯","✨"];

let localStream = null, peer = null, matched = false, searching = false, isOwner = false, isMod = false;
let pendingIce = [], mode = localStorage.getItem("yons-mode") || "video";
let peerName = "", callStartedAt = null, timerInt = null, selectedGift = GIFTS[0];
let coins = Number(localStorage.getItem("yons-coins"));
if (!Number.isFinite(coins) || coins < 0) coins = 100;
const config = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
let currentScreen = "home", prevScreen = "home";

function saveCoins() { localStorage.setItem("yons-coins", String(coins)); $$(".coins-val").forEach(e => e.textContent = coins.toLocaleString()); }
let toastTimer = null;
function toast(msg) { const el = $("toast"); el.textContent = msg; el.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2800); }
function callStatus(msg) { $("callStatus").textContent = msg; }

function go(screen) {
  if (screen !== currentScreen) prevScreen = currentScreen;
  currentScreen = screen;
  $$(".screen").forEach(s => s.classList.toggle("active", s.id === "screen-" + screen));
  $$(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.go === screen));
  window.scrollTo(0, 0);
}
$$("[data-go]").forEach(b => b.addEventListener("click", () => go(b.dataset.go)));
$$(".back-btn").forEach(b => b.addEventListener("click", () => go(prevScreen === currentScreen ? "home" : prevScreen)));

function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  $$("[data-i18n]").forEach(e => { e.textContent = t(e.dataset.i18n); });
  $("messageInput").placeholder = t("writeMessage");
  $("sheetClose").textContent = t("close");
  $$(".lang-opt").forEach(b => b.classList.toggle("selected", b.dataset.lang === lang));
  renderGifts();
  if (!matched) callStatus(t("waiting"));
}
$$(".lang-opt").forEach(b => b.onclick = () => { lang = b.dataset.lang; applyLang(); });
$("saveLangBtn").onclick = () => { localStorage.setItem("yons-ui-lang", lang); go("home"); };

function renderGifts() {
  $("giftGrid").innerHTML = "";
  GIFTS.forEach(g => {
    const btn = document.createElement("button");
    btn.className = "gift-card" + (selectedGift.id === g.id ? " selected" : "");
    btn.innerHTML = `<span class="g-ico">${g.ico}</span><span>${g.names[lang] || g.names.ar}</span><span class="g-cost">${g.cost.toLocaleString()} 🪙</span>`;
    btn.onclick = () => { selectedGift = g; renderGifts(); };
    $("giftGrid").appendChild(btn);
  });
}
$("stickerPanel").innerHTML = STICKERS.map(s => `<button type="button" data-sticker="${s}">${s}</button>`).join("");
$$("#stickerPanel [data-sticker]").forEach(b => b.onclick = () => {
  if (!matched) return toast(t("needPartner"));
  socket.emit("chat-message", b.dataset.sticker);
  addMessage(b.dataset.sticker, true, true);
  $("stickerPanel").hidden = true;
});
const toggleStickers = () => { $("stickerPanel").hidden = !$("stickerPanel").hidden; };
$("stickerBtn").onclick = toggleStickers;
$("stickersAction").onclick = toggleStickers;

function nickname() { return localStorage.getItem("yons-nickname") || "Yons Alkaer"; }
function profile() {
  const name = nickname();
  $("profileName").textContent = name;
  $("avatar").textContent = [...name][0]?.toUpperCase() || "Y";
  let deviceId = localStorage.getItem("yons-device-id");
  if (!deviceId) {
    deviceId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    localStorage.setItem("yons-device-id", deviceId);
  }
  socket.emit("profile", { nickname: name, deviceId });
}
function showSheet(title, bodyHtml, onOpen) {
  $("sheetTitle").textContent = title;
  $("sheetBody").innerHTML = bodyHtml;
  $("sheetBackdrop").hidden = false;
  if (onOpen) onOpen();
}
$("sheetClose").onclick = () => { $("sheetBackdrop").hidden = true; };
$("sheetBackdrop").addEventListener("click", (e) => { if (e.target === e.currentTarget) $("sheetBackdrop").hidden = true; });
$("createAccountBtn").onclick = () => showSheet(t("accountTitle"),
  `<p>${t("accountBody")}</p><input id="accountName" maxlength="24" placeholder="${t("accountName")}" value="${nickname().replace(/"/g,"&quot;")}"><button class="primary-btn" id="accountSave">${t("accountSave")}</button>`,
  () => { $("accountSave").onclick = () => {
    const name = $("accountName").value.trim(); if (!name) return;
    localStorage.setItem("yons-nickname", name); profile();
    $("sheetBackdrop").hidden = true; toast(t("accountSaved")); go("profile");
  }; });
let deferredInstallPrompt = null;
const isStandaloneApp = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
if (isStandaloneApp) $("installBtn").hidden = true;
window.addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); deferredInstallPrompt = event; if (!isStandaloneApp) $("installBtn").hidden = false; });
window.addEventListener("appinstalled", () => { deferredInstallPrompt = null; $("installBtn").hidden = true; });
$("installBtn").onclick = async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice.catch(() => null);
    deferredInstallPrompt = null;
    if (choice && choice.outcome === "accepted") $("installBtn").hidden = true;
    return;
  }
  showSheet(t("installTitle"), `<p>${t("installBody")}</p>`);
};
$("settingsBtn").onclick = () => showSheet(t("settings"),
  `<p id="settingsSecret">${t("settingsBody")}</p>
   <div id="ownerSection">
   <h3>👑 المالك</h3>
   <input class="text-input" id="ownerPw" type="password" placeholder="كلمة سر المالك" autocomplete="current-password">
   <button class="primary-btn" id="ownerLoginBtn">دخول المالك</button>
   <div id="ownerPanel" ${isOwner ? "" : "hidden"}>
     <p>✅ أنت المالك: هداياك مجانية.</p>
     <input class="text-input" id="modName" placeholder="اسم الشخص للإشراف">
     <button class="ghost-btn" id="makeModBtn">🛡️ تعيين مشرف</button>
     <button class="ghost-btn" id="removeModBtn">إزالة الإشراف</button>
     <button class="ghost-btn" id="unbanAllBtn">🔓 فك حظر الجميع</button>
     <button class="ghost-btn" id="banPartnerBtn">🚫 حظر الطرف الحالي</button>
   </div>
   </div>`,
  () => {
    $("ownerLoginBtn").onclick = () => socket.emit("owner-login", { password: $("ownerPw").value });
    $("makeModBtn").onclick = () => socket.emit("owner-action", { action: "make-mod", nickname: $("modName").value.trim() });
    $("removeModBtn").onclick = () => socket.emit("owner-action", { action: "remove-mod", nickname: $("modName").value.trim() });
    $("unbanAllBtn").onclick = () => socket.emit("owner-action", { action: "unban-all" });
    $("banPartnerBtn").onclick = () => socket.emit("owner-action", { action: "ban-partner" });
  });
$("helpBtn").onclick = () => showSheet(t("support"), `<p>${t("helpBody")}</p>`);
$("aboutBtn").onclick = () => showSheet(t("aboutApp"), `<p>${t("aboutBody")}</p>`);
$("logoutBtn").onclick = () => { localStorage.removeItem("yons-nickname"); profile(); toast(t("logoutDone")); go("home"); };
$("chatMenuBtn").onclick = () => showSheet(peerName || "Yons Chat",
  `<button class="ghost-btn" id="menuReport">🚩 ${t("report")}</button><button class="ghost-btn" id="menuBlock">🚫 ${t("block")}</button>`,
  () => { $("menuReport").onclick = () => { $("sheetBackdrop").hidden = true; doReport(); };
          $("menuBlock").onclick = () => { $("sheetBackdrop").hidden = true; doBlock(); }; });
let selectedPlan = "month";
$$(".plan").forEach(p => p.onclick = () => { selectedPlan = p.dataset.plan; $$(".plan").forEach(x => x.classList.toggle("selected", x === p)); });
const PAYPAL_PAY_URL = "https://www.paypal.com/qrcodes/p2pqrc/2G65R2WHAGYDG";
let paypalAuto = false;
fetch("/api/yons-vip/config").then((r) => r.json()).then((c) => { paypalAuto = Boolean(c.paypalAuto); }).catch(() => {});
$("subscribeBtn").onclick = () => {
  const price = selectedPlan === "quarter" ? "€11.99" : "€4.99";
  if (paypalAuto) {
    showSheet(t("vipMembership"),
      `<p><b>${price}</b></p><input class="text-input" id="vipEmail" type="email" placeholder="${t("emailForCode")}" autocomplete="email"><button class="primary-btn paypal-btn" id="paypalAutoBtn">💙 ${t("paypalAuto")} ${price}</button>`,
      () => { $("paypalAutoBtn").onclick = async () => {
        $("paypalAutoBtn").disabled = true; toast(t("paypalWorking"));
        try {
          const res = await fetch("/api/yons-vip/paypal/create", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ plan: selectedPlan, email: ($("vipEmail") || {}).value || "" }),
          });
          const data = await res.json();
          if (!res.ok || !data.approveUrl) throw new Error("create");
          location.href = data.approveUrl;
        } catch (_e) { $("paypalAutoBtn").disabled = false; toast(t("paypalFailed")); }
      }; });
    return;
  }
  showSheet(t("vipMembership"),
    `<p><b>${price}</b></p><p>${t("vipNoPay")}</p><a class="primary-btn paypal-btn" href="${PAYPAL_PAY_URL}" target="_blank" rel="noopener">💙 ${t("payPaypal")} ${price}</a>`);
};
async function handlePaypalReturn() {
  const params = new URLSearchParams(location.search);
  if (params.get("paypal") === "cancel") { toast(t("paypalCancelled")); return; }
  if (params.get("paypal") !== "return") return;
  const orderId = params.get("token") || "";
  history.replaceState(null, "", location.pathname + "?v=24");
  if (!orderId) return;
  toast(t("paypalWorking"));
  try {
    const res = await fetch("/api/yons-vip/paypal/capture", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId }),
    });
    const data = await res.json();
    if (!res.ok || !data.code) throw new Error("capture");
    localStorage.setItem("yons-vip-code", data.code);
    vipUntil = data.until; localStorage.setItem("yons-vip-until", String(data.until));
    renderVip(); go("vip"); toast(t("vipCodeOk"));
    showSheet("👑 VIP", `<p>${t("codeSent")}</p><p class="vip-code">${data.code}</p>`);
    socket.emit("vip-activate", { code: data.code });
  } catch (_e) { toast(t("paypalFailed")); }
}
let vipUntil = Number(localStorage.getItem("yons-vip-until")) || 0;
function renderVip() {
  const active = vipUntil > Date.now();
  $("vipStatus").textContent = active
    ? "👑 " + t("vipActiveUntil") + " " + new Date(vipUntil).toLocaleDateString()
    : t("vipInactive");
  $("vipBadge").hidden = !active;
  document.querySelector(".avatar-ring").classList.toggle("vip", active);
}
$("vipActivateBtn").onclick = () => {
  const code = $("vipCodeInput").value.trim();
  if (!code) return toast(t("vipEnterCode"));
  localStorage.setItem("yons-vip-code", code);
  socket.emit("vip-activate", { code });
};
$("vipOwnerBtn").onclick = () => showSheet(t("vipOwnerTitle"),
  `<p>${t("vipOwnerBody")}</p><input type="password" id="vipOwnerPassword" autocomplete="current-password" placeholder="${t("vipOwnerPassword")}"><button class="primary-btn" id="vipSelfBtn">${t("vipSelfActivate")}</button><button class="ghost-btn" id="vipMakeBtn">${t("vipMakeCode")}</button><div id="vipOwnerOut"></div>`,
  () => {
    const send = (self) => {
      const password = $("vipOwnerPassword").value;
      if (!password) return;
      socket.emit("vip-owner", { password, plan: selectedPlan, self });
    };
    $("vipSelfBtn").onclick = () => send(true);
    $("vipMakeBtn").onclick = () => send(false);
  });
socket.on("vip-status", ({ active, until, invalid }) => {
  if (active && until) { vipUntil = until; localStorage.setItem("yons-vip-until", String(until)); }
  if (invalid) { localStorage.removeItem("yons-vip-code"); toast(t("vipCodeBad")); }
  else if (active) toast(t("vipCodeOk"));
  renderVip();
});
socket.on("vip-owner-result", ({ ok, code, until, active }) => {
  if (!ok) return toast(t("vipOwnerBad"));
  if (code) localStorage.setItem("yons-vip-code", code);
  if (active && until) { vipUntil = until; localStorage.setItem("yons-vip-until", String(until)); }
  renderVip();
  const out = $("vipOwnerOut");
  if (out && code) out.innerHTML = `<p>${t("vipCodeMade")}</p><div class="vip-generated">${code}</div>`;
  toast(t("vipCodeOk"));
});

function timeNow() { return new Date().toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }); }
function addMessage(text, mine = false, sticker = false) {
  const empty = document.querySelector(".empty-message"); if (empty) empty.remove();
  const div = document.createElement("div");
  div.className = "bubble" + (mine ? " mine" : "") + (sticker ? " sticker-bubble" : "");
  div.textContent = text;
  if (!sticker) { const tm = document.createElement("span"); tm.className = "time"; tm.textContent = timeNow(); div.appendChild(tm); }
  $("messages").appendChild(div); $("messages").scrollTop = $("messages").scrollHeight;
}
function addVoiceMessage(dataUrl, mine = false, seconds = 0) {
  const empty = document.querySelector(".empty-message"); if (empty) empty.remove();
  const div = document.createElement("div");
  div.className = "bubble voice-bubble" + (mine ? " mine" : "");
  const btn = document.createElement("button"); btn.textContent = "▶";
  const wave = document.createElement("span"); wave.className = "wave"; wave.textContent = "▂▅▃▇▅▂▆▃▅▂";
  const dur = document.createElement("span"); dur.textContent = seconds ? "0:" + String(seconds).padStart(2,"0") : "";
  const audio = new Audio(dataUrl);
  btn.onclick = () => { if (audio.paused) { audio.play(); btn.textContent = "⏸"; } else { audio.pause(); btn.textContent = "▶"; } };
  audio.onended = () => { btn.textContent = "▶"; };
  div.append(btn, wave, dur);
  $("messages").appendChild(div); $("messages").scrollTop = $("messages").scrollHeight;
}
function giftBurst(ico) {
  const el = $("giftBurst"); el.textContent = ico; el.hidden = false;
  el.style.animation = "none"; void el.offsetWidth; el.style.animation = "";
  setTimeout(() => { el.hidden = true; }, 1650);
}

async function startMedia() {
  if (mode === "text") return null;
  if (localStream) return localStream;
  if (!navigator.mediaDevices?.getUserMedia) { toast(t("noMediaSupport")); return null; }
  const tries = mode === "video" ? [{ audio:true, video:true }, { audio:true, video:false }] : [{ audio:true, video:false }];
  for (const constraints of tries) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia(constraints);
      if (localStream.getVideoTracks().length) { $("localVideo").srcObject = localStream; $("localVideo").style.display = "block"; }
      return localStream;
    } catch (_e) { /* try smaller request */ }
  }
  toast(t("mediaDenied"));
  return null;
}
function makePeer() {
  cleanupPeer(false);
  peer = new RTCPeerConnection(config);
  pendingIce = [];
  if (localStream) localStream.getTracks().forEach(tr => peer.addTrack(tr, localStream));
  peer.ontrack = (event) => {
    $("remoteVideo").srcObject = event.streams[0];
    $("remoteVideo").style.display = "block";
    $("remotePlaceholder").style.display = "none";
  };
  peer.onicecandidate = (event) => { if (event.candidate) socket.emit("signal", { type:"ice-candidate", candidate:event.candidate }); };
  peer.onconnectionstatechange = () => {
    if (peer && ["failed","disconnected"].includes(peer.connectionState) && matched) callStatus(t("weakCall"));
  };
  return peer;
}
async function flushIce() {
  const queued = pendingIce; pendingIce = [];
  for (const c of queued) { try { await peer.addIceCandidate(c); } catch (_e) {} }
}
function startTimer() {
  callStartedAt = Date.now(); clearInterval(timerInt);
  timerInt = setInterval(() => {
    const s = Math.floor((Date.now() - callStartedAt) / 1000);
    $("callTimer").textContent = [s/3600, s/60%60, s%60].map(v => String(Math.floor(v)).padStart(2,"0")).join(":");
  }, 500);
}
function stopTimer() { clearInterval(timerInt); $("callTimer").textContent = "00:00:00"; }

async function findNext() {
  if ("speechSynthesis" in window) {
    const prime = new SpeechSynthesisUtterance(" ");
    prime.volume = 0; speechSynthesis.speak(prime);
  }
  if (searching) return;
  searching = true; $("nextBtn").disabled = true;
  try {
    profile();
    $("messages").innerHTML = `<div class="empty-message">${t("searching")}</div>`;
    matched = false; stopTimer();
    callStatus(t("searching"));
    go(mode === "text" ? "chat" : "call");
    await startMedia();
    makePeer();
    socket.emit("find-partner", {
      mode, language: $("language").value, ownLanguage: $("ownLanguage").value,
      country: $("country").value, ownCountry: $("ownCountry").value
    });
  } finally { searching = false; $("nextBtn").disabled = false; }
}
function cleanupPeer() {
  if (peer) { peer.close(); peer = null; }
  pendingIce = []; matched = false; peerName = ""; stopTimer();
  $("remoteVideo").srcObject = null; $("remoteVideo").style.display = "none";
  $("remotePlaceholder").style.display = "flex";
  $("peerLabel").textContent = "Yons Chat";
  $("chatPeerName").textContent = "—"; $("peerAvatar").textContent = "?";
  callStatus(t("waiting"));
}
function leave() { socket.emit("leave-chat"); cleanupPeer(); toast(t("ended")); go("home"); }

$$(".mode-card").forEach(c => {
  c.classList.toggle("selected", c.dataset.mode === mode);
  c.onclick = () => { mode = c.dataset.mode; localStorage.setItem("yons-mode", mode);
    $$(".mode-card").forEach(x => x.classList.toggle("selected", x === c)); };
});
$("startBtn").onclick = findNext;
$("nextBtn").onclick = findNext;
$("leaveBtn").onclick = leave;
$("micBtn").onclick = () => {
  const track = localStream?.getAudioTracks()[0];
  if (!track) return toast(t("noMic"));
  track.enabled = !track.enabled;
  $("micBtn").classList.toggle("off", !track.enabled);
  toast(track.enabled ? t("micOn") : t("micOff"));
};
$("cameraBtn").onclick = () => {
  const track = localStream?.getVideoTracks()[0];
  if (!track) return toast(t("noCam"));
  track.enabled = !track.enabled;
  $("cameraBtn").classList.toggle("off", !track.enabled);
  $("localVideo").style.display = track.enabled ? "block" : "none";
  toast(track.enabled ? t("camOn") : t("camOff"));
};
$("messageForm").onsubmit = (e) => {
  e.preventDefault();
  const text = $("messageInput").value.trim(); if (!text) return;
  if (!matched) return toast(t("needPartner"));
  socket.emit("chat-message", text);
  addMessage(text, true); $("messageInput").value = "";
};
let recorder = null, recChunks = [], recStarted = 0;
$("voiceMsgBtn").onclick = async () => {
  if (recorder && recorder.state === "recording") { recorder.stop(); return; }
  if (!matched) return toast(t("voiceNeedPartner"));
  try {
    const stream = localStream?.getAudioTracks().length ? localStream
      : await navigator.mediaDevices.getUserMedia({ audio:true });
    recChunks = []; recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => { if (e.data.size) recChunks.push(e.data); };
    recorder.onstop = () => {
      $("voiceMsgBtn").classList.remove("recording");
      const seconds = Math.max(1, Math.round((Date.now() - recStarted) / 1000));
      const blob = new Blob(recChunks, { type: recorder.mimeType || "audio/webm" });
      if (blob.size > 240 * 1024) return toast(t("voiceTooLong"));
      const reader = new FileReader();
      reader.onload = () => {
        if (!matched) return toast(t("needPartner"));
        socket.emit("voice-message", { data: reader.result, seconds });
        addVoiceMessage(reader.result, true, seconds);
      };
      reader.readAsDataURL(blob);
    };
    recStarted = Date.now(); recorder.start();
    $("voiceMsgBtn").classList.add("recording");
    toast(t("voiceRecording"));
    setTimeout(() => { if (recorder && recorder.state === "recording") recorder.stop(); }, 30000);
  } catch (_e) { toast(t("voiceFail")); }
};
$("dailyBtn").onclick = () => {
  const key = "yons-daily-" + new Date().toDateString();
  if (localStorage.getItem(key)) return toast(t("dailyDone"));
  const bonus = vipUntil > Date.now() ? 50 : 10;
  coins += bonus; saveCoins(); localStorage.setItem(key, "1");
  toast(bonus === 50 ? t("vipDailyVip") : t("dailyGot"));
};
$("sendGiftBtn").onclick = () => {
  if (!matched) return toast(t("needPartner"));
  if (!isOwner && coins < selectedGift.cost) return toast(t("noCoins"));
  if (!isOwner) { coins -= selectedGift.cost; saveCoins(); }
  socket.emit("gift", { id: selectedGift.id });
  giftBurst(selectedGift.ico);
  addMessage(`${t("gift")}: ${selectedGift.ico} ${selectedGift.names[lang] || ""}`, true);
  toast(t("giftSent"));
  go(mode === "text" ? "chat" : "call");
};
function doReport() { if (!matched) return toast(t("noChatReport")); socket.emit("report-user", "user-report"); }
function doBlock() { if (!matched) return toast(t("noChatBlock")); socket.emit("block-user"); }
$("reportBtn").onclick = doReport;
$("blockBtn").onclick = doBlock;

/* Failover: if the Yons Chat server stops, move to the Mujtamaai server copy. */
const PRIMARY_HOST = "yons-chat-server.onrender.com";
const FALLBACK_URL = "https://own-chat-server.onrender.com/yons-chat.html?v=24&fallback=1";
let failoverStarted = false;
function registerFailoverCache() {
  if (location.hostname === PRIMARY_HOST && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("/yons-chat-sw.js?v=24", { scope: "/yons-chat.html" }).catch(() => {});
  }
}
async function primaryAlive(timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch("/healthz?failover=" + Date.now(), { cache: "no-store", signal: controller.signal });
    return res.ok;
  } catch (_e) { return false; } finally { clearTimeout(timer); }
}
async function startFailover() {
  if (location.hostname !== PRIMARY_HOST || failoverStarted) return;
  failoverStarted = true;
  toast(t("transferring"));
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!navigator.onLine) {
      await new Promise((resolve) => window.addEventListener("online", resolve, { once: true }));
    }
    if (await primaryAlive(6000)) { location.reload(); return; }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  location.replace(FALLBACK_URL);
}
registerFailoverCache();
socket.on("connect", () => {
  profile();
  const code = localStorage.getItem("yons-vip-code");
  if (code) socket.emit("vip-status", { code });
});
socket.on("online-count", (count) => { $("onlineCount").textContent = count; });
socket.on("searching", () => callStatus(t("searching")));
socket.on("rate-limited", () => toast(t("rateLimited")));
socket.on("matched", async ({ initiator, nickname: name, vip, ai }) => {
  if (!peer) makePeer();
  matched = true; peerName = (vip ? "👑 " : "") + (name || t("guest"));
  callStatus(t("connected")); startTimer();
  $("peerLabel").textContent = peerName;
  $("chatPeerName").textContent = peerName;
  $("peerAvatar").textContent = [...peerName][0]?.toUpperCase() || "?";
  const empty = document.querySelector(".empty-message"); if (empty) empty.remove();
  toast(t("connected"));
  $("aiAvatar").hidden = !ai;
  if (initiator && !ai && mode !== "text") {
    try {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      socket.emit("signal", { type:"offer", sdp:offer });
    } catch (_e) { toast(t("callFail")); }
  }
});
socket.on("signal", async (data) => {
  if (!peer) makePeer();
  try {
    if (data.type === "offer") {
      await peer.setRemoteDescription(data.sdp); await flushIce();
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      socket.emit("signal", { type:"answer", sdp:answer });
    } else if (data.type === "answer") {
      await peer.setRemoteDescription(data.sdp); await flushIce();
    } else if (data.type === "ice-candidate" && data.candidate) {
      if (peer.remoteDescription) await peer.addIceCandidate(data.candidate);
      else pendingIce.push(data.candidate);
    }
  } catch (_e) { toast(t("callFail")); }
});
socket.on("chat-message", ({ text, nickname }) => {
  const isSticker = STICKERS.includes(text.trim());
  addMessage(text, false, isSticker);
  if (nickname && nickname.includes("ليان") && "speechSynthesis" in window) {
    const utter = new SpeechSynthesisUtterance(text.replace(/[🌸😊🤖👋💪☕⚽🎵🇩🇪🇮🇶🇪🇬🇸🇦]/g, ""));
    utter.lang = "ar-SA"; utter.rate = 1.12; utter.pitch = 1.15;
    const arVoice = speechSynthesis.getVoices().find(v => v.lang && v.lang.startsWith("ar"));
    if (arVoice) utter.voice = arVoice;
    speechSynthesis.cancel(); speechSynthesis.speak(utter);
  }
});
socket.on("voice-message", ({ data, seconds }) => addVoiceMessage(data, false, seconds));
socket.on("gift", ({ id }) => {
  const g = GIFTS.find(x => x.id === id) || GIFTS[0];
  giftBurst(g.ico);
  addMessage(`${t("giftReceived")}: ${g.ico} ${g.names[lang] || ""}`, false);
  toast(`${t("giftReceived")} ${g.ico}`);
});
socket.on("partner-left", () => { cleanupPeer(); toast(t("partnerLeft")); });
socket.on("report-received", () => { cleanupPeer(); toast(t("reported")); go("home"); });
socket.on("user-blocked", () => { cleanupPeer(); toast(t("blockedMsg")); go("home"); });
socket.on("auto-banned", ({ until }) => {
  cleanupPeer(); go("home");
  showSheet("🚫", `<p>${t("autoBanned")} ${new Date(until).toLocaleString()}</p>`);
});
socket.on("message-blocked", () => toast(t("messageBlocked")));
socket.on("owner-status", ({ owner, mod }) => {
  isOwner = Boolean(owner); isMod = Boolean(mod);
  const panel = $("ownerPanel"); if (panel) panel.hidden = !isOwner;
  toast(isOwner ? "👑 أنت المالك، هداياك مجانية" : isMod ? "🛡️ صرت مشرفًا" : "كلمة السر غير صحيحة");
});
socket.on("owner-done", ({ notFound }) => toast(notFound ? "الشخص غير متصل الآن" : "✅ تم"));
socket.on("disconnect", () => { cleanupPeer(); toast(t("disconnected")); startFailover(); });

applyLang();
renderVip();
handlePaypalReturn();
saveCoins();
profile();

document.addEventListener("gesturestart", (e) => e.preventDefault());
