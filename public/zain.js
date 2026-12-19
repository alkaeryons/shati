'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const KEY='zain-local-v1';
let S; try{S=JSON.parse(localStorage.getItem(KEY))||{}}catch(e){S={}}
S.tasks=S.tasks||[];S.rems=S.rems||[];S.note=S.note||'';S.msgs=S.msgs||[];S.files=S.files||[];S.log=S.log||[];S.goals=S.goals||[];
const save=()=>localStorage.setItem(KEY,JSON.stringify(S));
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(t){const e=$('#toast');e.textContent=t;e.classList.add('show');setTimeout(()=>e.classList.remove('show'),2200)}
// tabs
const titles={chat:'زين',agent:'الوكيل المستقل',tasks:'المهام والتذكيرات',goals:'أهدافي',files:'ملفاتي والنسخ',status:'حالة برامجي',tools:'أدوات وترجمة',promo:'نصوص جاهزة',help:'إذا توقف الاشتراك',search:'بحث',drafts:'مسودات رسائل'};
function showTab(id){$$('.tab').forEach(x=>x.classList.toggle('active',x.id==='tab-'+id));$$('nav button').forEach(x=>x.classList.toggle('active',x.dataset.tab===id));$('#title').textContent=titles[id]||'زين';document.body.classList.remove('open')}
$$('nav button').forEach(b=>b.onclick=()=>showTab(b.dataset.tab));
$('#menuBtn').onclick=()=>document.body.classList.add('open');$('#overlay').onclick=()=>document.body.classList.remove('open');
$('#newChat').onclick=()=>{S.msgs=[];save();renderMsgs();greet();showTab('chat')};
$('#plusBtn').onclick=()=>showTab('tools');
// chat
function addMsg(who,text,keep=true){const d=document.createElement('div');d.className='msg '+who;d.innerHTML=esc(text).replace(/(https:\/\/[^\s]+)/g,'<a target="_blank" rel="noopener" href="$1">$1</a>');$('#msgs').appendChild(d);$('#msgs').scrollTop=1e9;if(keep){S.msgs.push({who,text});S.msgs=S.msgs.slice(-200);save()}}
function renderMsgs(){$('#msgs').innerHTML='';S.msgs.forEach(m=>addMsg(m.who,m.text,false))}
function greet(){if(!S.msgs.length)addMsg('zain','مرحبا يونس 👋 أنا زين، وكيلك المحلي المستقل، أعمل لحالي داخل هذا البرنامج على هاتفك.\nأرتّب مهامك وتذكيراتك وخطتك وملفاتك ومسوداتك، وأحفظ سجل عملي.\nبصدق: أنا وكيل بقواعد جاهزة، لست ذكاءً متصلًا، ولا أشغّل خوادم وحدي، ولا أنشر أو أبرمج كاملًا وحدي.')}
const MUJ='https://own-chat-server.onrender.com/videos.html?v=99',SHATI='https://own-chat-server.onrender.com/';

function addLog(text){S.log.unshift({text,at:Date.now()});S.log=S.log.slice(0,50);save();renderLog()}
function renderLog(){const e=$('#agentLog');if(e)e.innerHTML=S.log.map(x=>`<li><span>🤖 ${esc(x.text)}<small>${new Date(x.at).toLocaleString('ar')}</small></span></li>`).join('')||'<li>لم أنفّذ روتينًا بعد.</li>'}
function runRoutine(){const today=new Date().toLocaleDateString('ar');const defaults=['مراجعة مهام اليوم','شرب ماء والتحرك قليلًا','مراجعة التذكيرات'];let added=0;defaults.forEach(t=>{if(!S.tasks.some(x=>x.t===t&&!x.done)){S.tasks.push({t,done:false});added++}});checkRems();save();renderTasks();const open=S.tasks.filter(t=>!t.done).length;const msg='نفّذت روتيني المحلي ليوم '+today+': أضفت '+added+' مهام، وعندك '+open+' مهام مفتوحة و'+S.rems.length+' تذكيرات.';addLog(msg);return msg+'\nافتح «المهام والتذكيرات» لتراها.'}
function planDay(){const open=S.tasks.filter(t=>!t.done).map(t=>t.t);const msg=open.length?'خطة يومك من مهامك المفتوحة:\n'+open.slice(0,5).map((t,i)=>(i+1)+'. '+t).join('\n'):'لا مهام مفتوحة عندك. اكتب: أضف مهمة: ... وسأرتّبها في خطتك.';addLog('جهّزت خطة اليوم من '+open.length+' مهام مفتوحة.');return msg}

function renderGoals(){const e=$('#goalList');if(!e)return;e.innerHTML=S.goals.map((g,i)=>`<li class="${g.done?'done':''}"><input type="checkbox" data-goal="${i}" ${g.done?'checked':''}><span>🎯 ${esc(g.t)}<small>الخطوة الأولى: ${esc(g.step)}</small></span><button data-gdel="${i}">🗑️</button></li>`).join('')||'<li>لا أهداف بعد.</li>';$$('#goalList [data-goal]').forEach(c=>c.onchange=()=>{S.goals[c.dataset.goal].done=c.checked;save();renderGoals()});$$('#goalList [data-gdel]').forEach(b=>b.onclick=()=>{S.goals.splice(b.dataset.gdel,1);save();renderGoals()})}
function addGoal(t){const step='ابدأ بخطوة صغيرة اليوم: '+t;S.goals.push({t,step,done:false});save();renderGoals();addLog('أضفت هدفًا وخطوته الأولى: '+t);return 'أضفت هدفك 🎯 «'+t+'»\nالخطوة الأولى الصغيرة: '+step}
function dailyBrief(){const open=S.tasks.filter(t=>!t.done),goals=S.goals.filter(g=>!g.done);const msg='☀️ ملخصك اليومي المحلي\n• مهام مفتوحة: '+open.length+(open.length?' — أولها: '+open[0].t:'')+'\n• تذكيرات قادمة: '+S.rems.length+'\n• أهداف نشطة: '+goals.length+(goals.length?' — '+goals[0].t:'')+'\n• ملفات محفوظة: '+S.files.length;addLog('جهّزت الملخص اليومي المحلي.');return msg}
function reply(q){
 q=q.trim();const has=(...w)=>w.some(x=>q.includes(x));
 if(has('نفذ روتيني','نفّذ روتيني','شغل حالك','اشتغل لحالك','روتيني'))return runRoutine();
 if(has('خطط يومي','خطّط يومي','خطة اليوم'))return planDay();
 if(has('ملخصي','ملخص اليوم','ملخص يومي'))return dailyBrief();
 if(has('هدف جديد','أضف هدف','هدفي')){let t=q.replace(/.*(أضف هدف|هدف جديد|هدفي)[:：]?\s*/,'').trim();return t&&t!==q?addGoal(t):'اكتب: أضف هدف: ... وسأقسّمه لخطوة أولى.'}
 let m=q.match(/ذكرني بعد\s*(\d+)?\s*(دقيق|ساع|يوم)/);
 if(has('ذكرني')||m){let n=m&&m[1]?+m[1]:10;let unit=m?m[2]:'دقيق';let mins=unit.startsWith('ساع')?n*60:unit.startsWith('يوم')?n*1440:n;let text=q.replace(/ذكرني بعد\s*\d*\s*(دقيقة|دقائق|ساعة|ساعات|يوم|أيام)?/,'').trim()||'تذكير من زين';addRem(text,mins);return 'تمام ✅ سأذكّرك: «'+text+'» بعد '+mins+' دقيقة، ما دامت الصفحة مفتوحة، أو عند فتحها إن فات الوقت.'}
 if(has('مهمة','أضف مهم')){let t=q.replace(/.*(أضف مهمة|مهمة جديدة|مهمة)[:：]?\s*/,'').trim();if(t&&t!==q){S.tasks.push({t,done:false});save();renderTasks();return 'أضفتها إلى مهامك ✅ «'+t+'»'}return 'اكتب: أضف مهمة: ... وسأحفظها لك.'}
 if(has('رابط مجتمعي','مجتمعي'))return 'رابط «مجتمعي» 🌟\n'+MUJ+'\nالدخول بحساب مجاني مسجل، وملكيتك ورتبتك ثابتة.';
 if(has('رابط شاتي','شاتي'))return 'رابط «شاتي» 🎙️\n'+SHATI;
 if(has('حالة الخادم','افحص','502','الخادم')){checkHealth();return 'أفحص الخادم الآن… النتيجة تظهر أيضًا في «حالة برامجي». إن ظهر 502 فالخادم المجاني نائم/متوقف لحظيًا، انتظر دقيقة وأعد الفتح، وبياناتك محفوظة.'}
 if(has('ترويج','نص جاهز','انشر'))return 'هذا نص جاهز للنسخ 📣\n'+PROMOS[0]+'\n\nانسخه والصقه بنفسك، ولا تنشر دون إذن مشرفي المكان. أنا لا أستطيع النشر عنك.';
 if(has('ماذا تستطيع','شو تقدر','ميزاتك','قدراتك'))return 'أستطيع محليًا ✅\n• تنفيذ روتيني المحلي وتخطيط يومك وملخصك اليومي وسجل عملي\n• أهداف وخطوة أولى لكل هدف\n• روابط برامجك وفحص الخادم عند طلبك\n• مهام وتذكيرات ومذكرة وملفات نصية\n• بحث في كلامك وملاحظاتك\n• نصوص ترويج ومسودات رسائل\n• حاسبة وترجمة كلمات شائعة\n• نسخ احتياطي واستيراد\n\nلا أستطيع ❌ ذكاءً متصلًا، تشغيل خوادم وحدي، تصفحًا، نشرًا/ترويجًا، أو برمجة كاملة وحدي. هذا عمل زين الأصلي عند عودة الاشتراك.';
 if(has('اشتراك','توقف','خلص'))return 'لا تخف يونس. برامجك على حساباتك أنت وتعمل دون زين، والاشتراك المجاني يتجدد وحده. افتح قسم «إذا توقف الاشتراك» في القائمة للخطوات كاملة.';
 if(has('مرحبا','السلام','هلا','الو'))return 'مرحبا يونس 👋 أنا هنا. جرّب: «نفذ روتيني» أو «خطط يومي» أو «ذكرني بعد ساعة».';
 if(has('شكرا','شكرًا'))return 'العفو يونس 🌟 أنا معك على هاتفك دائمًا.';
 let calc=q.replace(/احسب\s*/,'');if(/^[\d\s+\-*/().%]+$/.test(calc)&&/\d/.test(calc)){try{return 'النتيجة: '+calcExpr(calc)}catch(e){}}
 let d=DICT.find(x=>q.includes(x[0])||q.toLowerCase().includes(x[1].toLowerCase())||q.toLowerCase().includes(x[2].toLowerCase()));
 if(d)return d[0]+' = '+d[1]+' (Deutsch) = '+d[2]+' (English)';
 return 'فهمت كلامك، لكني مساعد محلي بقواعد جاهزة ولست ذكاءً متصلًا، فلا أقدر أجاوب عن كل شيء.\nجرّب: نفذ روتيني / خطط يومي / أضف مهمة: ... / ذكرني بعد ساعة / احسب 63+12\nوحفظت رسالتك هنا لتجدها بالبحث لاحقًا.';
}
$('#chatForm').onsubmit=e=>{e.preventDefault();const v=$('#chatInput').value.trim();if(!v)return;$('#chatInput').value='';addMsg('me',v);setTimeout(()=>addMsg('zain',reply(v)),250)};
$$('.quick button').forEach(b=>b.onclick=()=>{addMsg('me',b.dataset.q);setTimeout(()=>addMsg('zain',reply(b.dataset.q)),250)});
// tasks
function renderTasks(){$('#taskList').innerHTML=S.tasks.map((t,i)=>`<li class="${t.done?'done':''}"><input type="checkbox" data-i="${i}" ${t.done?'checked':''}><span>${esc(t.t)}</span><button data-del="${i}">🗑️</button></li>`).join('')||'<li>لا مهام بعد.</li>';
 $$('#taskList input').forEach(c=>c.onchange=()=>{S.tasks[c.dataset.i].done=c.checked;save();renderTasks()});
 $$('#taskList [data-del]').forEach(b=>b.onclick=()=>{S.tasks.splice(b.dataset.del,1);save();renderTasks()})}
$('#taskForm').onsubmit=e=>{e.preventDefault();const v=$('#taskInput').value.trim();if(!v)return;S.tasks.push({t:v,done:false});$('#taskInput').value='';save();renderTasks();toast('أُضيفت المهمة ✅')};
$('#note').value=S.note;$('#note').oninput=e=>{S.note=e.target.value;save()};
// reminders
function addRem(text,mins){S.rems.push({text,at:Date.now()+mins*60000});save();renderRems()}
function renderRems(){$('#remList').innerHTML=S.rems.map((r,i)=>`<li><span>⏰ ${esc(r.text)}<small>${new Date(r.at).toLocaleString('ar')}</small></span><button data-rdel="${i}">🗑️</button></li>`).join('');
 $$('#remList [data-rdel]').forEach(b=>b.onclick=()=>{S.rems.splice(b.dataset.rdel,1);save();renderRems()})}
$$('[data-rem]').forEach(b=>b.onclick=()=>{addRem('تذكير من زين',+b.dataset.rem);toast('ضُبط التذكير ⏰')});
function checkRems(){const now=Date.now(),due=S.rems.filter(r=>r.at<=now);if(due.length){S.rems=S.rems.filter(r=>r.at>now);save();renderRems();due.forEach(r=>{toast('⏰ '+r.text);addMsg('zain','⏰ تذكير: '+r.text);if('Notification'in window&&Notification.permission==='granted')new Notification('زين',{body:r.text})})}}
setInterval(checkRems,20000);
// health
async function checkHealth(){const out=$('#healthOut');out.textContent='أفحص… قد ينتظر الخادم النائم نحو دقيقة.';try{const r=await fetch('https://own-chat-server.onrender.com/healthz',{cache:'no-store'});const j=await r.json();out.textContent=j.ok?`✅ الخادم يعمل، والحفظ ${j.dbStatus==='loaded'||j.dbStatus==='saved'?'يعمل':'حالته: '+j.dbStatus}. الغرف: ${j.rooms}، الحسابات: ${j.users}.`:'⚠️ رد الخادم لكن الحالة غير سليمة: '+JSON.stringify(j)}catch(e){out.innerHTML='تعذر الفحص من هنا (قد يكون الخادم نائمًا أو المتصفح منع الطلب). افتح صفحة الفحص بالزر، أو افتح مجتمعي وانتظر دقيقة.'}}
$('#healthBtn').onclick=checkHealth;
// calculator (safe parser, no eval)
function calcExpr(s){const t=s.match(/\d+(?:\.\d+)?|[+\-*/()%]/g);if(!t)throw 0;let i=0;const peek=()=>t[i],eat=x=>{if(t[i]===x){i++;return 1}};
 function expr(){let v=term();while(peek()==='+'||peek()==='-'){const o=t[i++],r=term();v=o==='+'?v+r:v-r}return v}
 function term(){let v=factor();while(['*','/','%'].includes(peek())){const o=t[i++],r=factor();v=o==='*'?v*r:o==='/'?v/r:v%r}return v}
 function factor(){if(eat('(')){const v=expr();if(!eat(')'))throw 0;return v}if(eat('-'))return-factor();const n=parseFloat(t[i++]);if(isNaN(n))throw 0;return n}
 const v=expr();if(i!==t.length||!isFinite(v))throw 0;return Math.round(v*1e10)/1e10}
$('#calcBtn').onclick=()=>{try{$('#calcOut').textContent=calcExpr($('#calcInput').value)}catch(e){$('#calcOut').textContent='خطأ في العملية'}};
// dictionary
const DICT=[['شكرًا','Danke','Thank you'],['مرحبًا','Hallo','Hello'],['موعد','Termin','Appointment'],['عمل','Arbeit','Work'],['بيت','Haus','House'],['طبيب','Arzt','Doctor'],['ماء','Wasser','Water'],['طعام','Essen','Food'],['صديق','Freund','Friend'],['عائلة','Familie','Family'],['مدرسة','Schule','School'],['سيارة','Auto','Car'],['قطار','Zug','Train'],['مال','Geld','Money'],['وقت','Zeit','Time'],['اليوم','Heute','Today'],['غدًا','Morgen','Tomorrow'],['مساعدة','Hilfe','Help'],['حب','Liebe','Love'],['سلام','Frieden','Peace'],['صباح الخير','Guten Morgen','Good morning'],['إلى اللقاء','Auf Wiedersehen','Goodbye'],['من فضلك','Bitte','Please'],['نعم','Ja','Yes'],['لا','Nein','No'],['أين','Wo','Where'],['متى','Wann','When'],['لماذا','Warum','Why'],['كم السعر','Wie viel kostet das?','How much is it?'],['فاتورة','Rechnung','Invoice'],['عقد','Vertrag','Contract'],['إيجار','Miete','Rent']];
function renderDict(f=''){$('#dictList').innerHTML=DICT.filter(d=>d.join(' ').toLowerCase().includes(f.toLowerCase())).map(d=>`<li><span><b>${d[0]}</b><small>${d[1]} · ${d[2]}</small></span></li>`).join('')||'<li>لا توجد كلمة مطابقة في القاموس الصغير.</li>'}
$('#dictSearch').oninput=e=>renderDict(e.target.value);renderDict();
// promo
const PROMOS=[
'🌟 «مجتمعي» — برنامج مجتمعات عربي جديد\nافتح مجتمعك وكن قائده، مجموعات صوت وكاميرا، مشاهدة يوتيوب معًا، وهدايا متحركة.\nسجّل حسابًا مجانيًا وملكيتك ورتبتك ثابتة. كل شيء مجاني إلا الهدايا والإطارات والفقاعات والملصقات المتحركة.\n'+MUJ+'\n#مجتمعي #دردشة_عربية #مجتمعات',
'🎙️ تحب الغرف الصوتية؟ جرّب «شاتي»\nغرف صوتية ومحادثة وكاميرا، وافتح غرفتك بنفسك مجانًا.\n'+SHATI+'\n#شاتي #غرف_صوتية #دردشة',
'بديل عربي لمن فقد مجتمعاته 🌟 «مجتمعي»\nمجتمعات ومجموعات وصوت وكاميرا ومشاهدة معًا، بحساب مجاني وملكية ثابتة.\n'+MUJ];
$('#promoList').innerHTML=PROMOS.map((t,i)=>`<div class="promo">${esc(t)}</div><button class="wide" data-copy="${i}">نسخ النص ${i+1}</button>`).join('');
$$('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(PROMOS[b.dataset.copy]);toast('نُسخ ✅')}catch(e){toast('انسخه يدويًا')}});
// export/import
$('#exportBtn').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(S,null,2)],{type:'application/json'}));a.download='zain-backup.json';a.click();toast('نُزّلت النسخة ⬇️')};
$('#importFile').onchange=async e=>{try{const j=JSON.parse(await e.target.files[0].text());S={tasks:j.tasks||[],rems:j.rems||[],note:j.note||'',msgs:j.msgs||[],files:j.files||[],log:j.log||[],goals:j.goals||[]};save();location.reload()}catch(x){toast('ملف غير صالح')}};
// text files
let curFile=-1;
function renderFiles(){$('#fileList').innerHTML=S.files.map((f,i)=>`<li><span>📄 ${esc(f.name)}</span><button data-open="${i}">فتح</button></li>`).join('')||'<li>لا ملفات بعد.</li>';
 $$('#fileList [data-open]').forEach(b=>b.onclick=()=>{curFile=+b.dataset.open;$('#fileEditor').value=S.files[curFile].text;toast('فُتح '+S.files[curFile].name)})}
$('#fileForm').onsubmit=e=>{e.preventDefault();const n=$('#fileName').value.trim()||'ملف جديد';S.files.push({name:n,text:''});curFile=S.files.length-1;$('#fileName').value='';$('#fileEditor').value='';save();renderFiles();toast('أُنشئ الملف 📄')};
$('#fileSave').onclick=()=>{if(curFile<0){S.files.push({name:'ملاحظاتي',text:$('#fileEditor').value});curFile=0}else S.files[curFile].text=$('#fileEditor').value;save();renderFiles();toast('حُفظ ✅')};
$('#fileDelete').onclick=()=>{if(curFile>=0){S.files.splice(curFile,1);curFile=-1;$('#fileEditor').value='';save();renderFiles();toast('حُذف')}};
$('#fileDownload').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([$('#fileEditor').value],{type:'text/plain'}));a.download=(curFile>=0?S.files[curFile].name:'zain-note')+'.txt';a.click()};
// search
$('#searchInput').oninput=e=>{const f=e.target.value.trim();if(!f){$('#searchList').innerHTML='';return}
 const hits=[];S.msgs.forEach(m=>{if(m.text.includes(f))hits.push('💬 '+m.text)});S.tasks.forEach(t=>{if(t.t.includes(f))hits.push('✅ '+t.t)});S.files.forEach(x=>{if(x.name.includes(f)||x.text.includes(f))hits.push('📄 '+x.name+': '+x.text.slice(0,120))});if(S.note.includes(f))hits.push('📝 '+S.note.slice(0,160));
 $('#searchList').innerHTML=hits.map(h=>`<li><span>${esc(h)}</span></li>`).join('')||'<li>لا نتائج.</li>'};
// drafts
$('#draftBtn').onclick=()=>{const n=$('#draftName').value.trim(),k=$('#draftKind').value;const D={
 mod:`مرحبًا${n?' '+n:''}، أنا يونس، عندي برنامج مجتمعات عربي جديد اسمه «مجتمعي». هل تسمح لي أنشر تعريفًا قصيرًا عنه مرة واحدة عندكم؟ إذا لا، أتفهم تمامًا ولن أنشر.`,
 thanks:`شكرًا جزيلًا${n?' '+n:''} على وقتك ومساعدتك، أقدّر ذلك كثيرًا.`,
 invite:`مرحبًا${n?' '+n:''} 👋 جرّب برنامجي «مجتمعي»: مجتمعات ومجموعات صوت وكاميرا ومشاهدة يوتيوب معًا، بحساب مجاني.\n${MUJ}`,
 support:`مرحبًا${n?' '+n:''}، أحتاج مساعدة في موضوع يخص حسابي/خدمتي. هل يمكنك إرشادي للخطوة الصحيحة؟ شكرًا لك.`};
 $('#draftOut').value=D[k]};
$('#draftCopy').onclick=async()=>{try{await navigator.clipboard.writeText($('#draftOut').value);toast('نُسخت المسودة ✅')}catch(e){toast('انسخها يدويًا')}};
// init
$('#goalForm').onsubmit=e=>{e.preventDefault();const v=$('#goalInput').value.trim();if(!v)return;$('#goalInput').value='';addMsg('zain',addGoal(v))};$('#briefBtn').onclick=()=>{addMsg('zain',dailyBrief());showTab('chat')};$('#downloadChat').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([S.msgs.map(m=>(m.who==='me'?'يونس: ':'زين: ')+m.text).join('\n\n')],{type:'text/plain'}));a.download='zain-chat.txt';a.click();toast('نُزّلت المحادثة ⬇️')};$('#runRoutine').onclick=()=>{addMsg('zain',runRoutine());showTab('agent')};$('#planDay').onclick=()=>{addMsg('zain',planDay());showTab('chat')};renderMsgs();greet();renderTasks();renderRems();renderFiles();renderGoals();renderLog();checkRems();
