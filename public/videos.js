
const app=document.getElementById('app');
let posts=JSON.parse(localStorage.getItem('myPosts')||'[{"t":"أهلًا بيكم","b":"هاد مجتمعي، اختار مجتمع وانشر 🌟","likes":0}]');
let joined=JSON.parse(localStorage.getItem('myJoined')||'[]');
const comms=[['🎮','الألعاب'],['🎬','الأنمي'],['🎵','الموسيقى'],['⚽','الرياضة']];
function save(){localStorage.setItem('myPosts',JSON.stringify(posts));localStorage.setItem('myJoined',JSON.stringify(joined))}
function home(){app.innerHTML='<div class="grid">'+comms.map(c=>`<div class="card" data-comm="${c[1]}"><b>${c[0]} ${c[1]}</b><p>${joined.includes(c[1])?'انضممت ✅':'اكبس للدخول'}</p></div>`).join('')+'</div><h2 style="padding:0 14px">آخر المنشورات</h2>'+posts.map((p,i)=>`<div class="post"><b>${p.t}</b><p>${p.b}</p><button data-like="${i}">❤️ ${p.likes}</button> <button data-a="comment">💬 تعليق</button></div>`).join('')}
function discover(){app.innerHTML='<h2 style="padding:14px">🧭 اكتشف مجتمعات</h2><div class="grid">'+comms.map(c=>`<div class="card" data-comm="${c[1]}"><b>${c[0]} ${c[1]}</b><p>ادخل وشوف المنشورات</p></div>`).join('')+'</div>'}
function openComm(n){if(!joined.includes(n))joined.push(n);save();app.innerHTML=`<h2 style="padding:14px">${n} ✅ انضممت</h2><div class="post"><b>غرفة دردشة ${n}</b><p id="chat">أهلًا بيك بالمجتمع 🌟</p><input id="msg" placeholder="اكتب رسالة"><button data-a="sendMsg">ابعت</button></div><button style="margin:14px" data-a="home">⬅️ رجوع</button>`}
function sendMsg(){const m=document.getElementById('msg').value;if(m)document.getElementById('chat').innerHTML+='<br>أنت: '+m}
function publishView(){app.innerHTML='<h2 style="padding:14px">➕ منشور جديد</h2><input id="t" placeholder="العنوان"><textarea id="b" placeholder="اكتب منشورك"></textarea><button style="margin:14px" data-a="publish">انشر</button>'}
function publish(){const t=document.getElementById('t').value,b=document.getElementById('b').value;if(t||b){posts.unshift({t:t||'منشور جديد',b,likes:0});save();home()}}
function like(i){posts[i].likes++;save();home()}
function comment(){const c=prompt('اكتب تعليقك');if(c)alert('انبعت تعليقك 💬')}
function profile(){app.innerHTML='<div class="post"><h2>👤 Yons 👑</h2><p>مالك مجتمعي</p><p>مجتمعاتي: '+(joined.join('، ')||'لسا ما انضممت')+'</p><p>منشوراتي: '+posts.length+'</p></div>'}
home();

document.addEventListener('click',e=>{const t=e.target.closest('[data-a],[data-comm],[data-like]');if(!t)return;if(t.dataset.comm)openComm(t.dataset.comm);else if(t.dataset.like!==undefined)like(+t.dataset.like);else window[t.dataset.a]&&window[t.dataset.a]()});
