import {initializeApp} from 'https://www.gstatic.com/firebasejs/12.2.1/firebase-app.js';
import {getAuth,onAuthStateChanged,signInAnonymously} from 'https://www.gstatic.com/firebasejs/12.2.1/firebase-auth.js';
import {getFirestore,doc,getDoc,setDoc,updateDoc,serverTimestamp,onSnapshot} from 'https://www.gstatic.com/firebasejs/12.2.1/firebase-firestore.js';

const app=initializeApp(window.FIREBASE_CONFIG),auth=getAuth(app),db=getFirestore(app);
const root=document.querySelector('#root'),status=document.querySelector('#status');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attr=esc;
const id=new URL(location.href).searchParams.get('id');
let share=null,identity=null,attemptId=null,studentName='',studentGroup='',answers={},index=0,submitted=false;
let startedAt=0,deadlineAt=0,clock=null,feedbackUnsub=()=>{};

function msg(text,error=false){status.textContent=text;status.className=error?'error':'muted'}
function formatDuration(seconds){const n=Math.max(0,Math.floor(Number(seconds)||0));return n>=3600?`${Math.floor(n/3600)} ч ${String(Math.floor(n%3600/60)).padStart(2,'0')} мин`:`${Math.floor(n/60)} мин ${String(n%60).padStart(2,'0')} сек`}
function expiryMillis(value){if(!value)return null;if(typeof value.toMillis==='function')return value.toMillis();if(typeof value.toDate==='function')return value.toDate().getTime();const d=new Date(value);return Number.isNaN(d.getTime())?null:d.getTime()}
function field(fieldId,label,required=true){return `<label class="field"><span>${esc(label)}</span><input id="${attr(fieldId)}" maxlength="100" ${required?'required':''}></label>`}
function optionText(value){return typeof value==='object'&&value!==null?String(value.text??value.label??value.value??''):String(value??'')}
function isChoice(q){return q.type==='choice'||q.type==='single-choice'||q.type==='single_choice'||q.type==='multiple-choice'}
function isInlineChoice(q){return q.type==='inline-choice'||q.type==='inline_choice'}
function isGroupInput(q){return q.type==='group-input'||q.type==='group_input'}
function taskCount(){return (share?.questions||[]).reduce((n,q)=>n+(Array.isArray(q.items)&&q.items.length?q.items.length:1),0)}
function answeredCount(){return (share?.questions||[]).reduce((n,q)=>n+(Array.isArray(q.items)&&q.items.length?q.items.filter(item=>String(answers[item.id]??'').trim()).length:(String(answers[q.id]??'').trim()?1:0)),0)}
function isAnswered(q){return Array.isArray(q.items)&&q.items.length?q.items.every(item=>String(answers[item.id]??'').trim()):Boolean(String(answers[q.id]??'').trim())}
function sourceFor(q){
  if(share.sourceUrl){
    const sourceUrl=String(share.sourceUrl);
    if(/^https:\/\//i.test(sourceUrl)){
      const page=Math.max(1,Number(share.pageStart)||1),pdf=`${sourceUrl}#page=${page}&view=FitH`;
      return `<div class="card-head"><div><h3>Оригинальный материал</h3><p>Страницы ${esc(share.pages||'—')}</p></div><a class="secondary" href="${attr(pdf)}" target="_blank" rel="noopener">Открыть отдельно ↗</a></div><object class="source-pdf" data="${attr(pdf)}" type="application/pdf"><div class="pdf-fallback"><p>Предпросмотр недоступен в этом браузере.</p><a class="primary" href="${attr(pdf)}" target="_blank" rel="noopener">Открыть материал</a></div></object>`;
    }
  }
  const context=String(q.context||[q.before,q.after].filter(Boolean).join(' ')||'').trim();
  return `<div class="card-head"><div><h3>Текст задания</h3><p>${esc(q.block||'Материал к текущему вопросу')}</p></div></div>${context?`<div class="context guest-source-text">${esc(context)}</div>`:'<div class="guest-source-empty">Внимательно прочитайте формулировку задания справа.</div>'}`;
}
function responseControl(q){
  const current=answers[q.id]??'';
  if(isChoice(q)){
    const options=Array.isArray(q.options)?q.options:[];
    return `<div class="options guest-options">${options.map((raw,i)=>{const value=optionText(raw);return `<button type="button" class="option ${current===value?'selected':''}" data-choice="${attr(value)}" data-question="${attr(q.id)}"><b>${String.fromCharCode(65+i)}</b><span>${esc(value)}</span></button>`}).join('')}</div>`;
  }
  if(isInlineChoice(q)){
    const options=Array.isArray(q.options)?q.options:[];
    return `<div class="inline-task">${esc(q.before||'')} <select class="inline-select" id="inlineSelect"><option value="">выберите…</option>${options.map(raw=>{const value=optionText(raw);return `<option value="${attr(value)}" ${current===value?'selected':''}>${esc(value)}</option>`}).join('')}</select> ${esc(q.after||'')}</div>`;
  }
  if(isGroupInput(q)&&Array.isArray(q.items)){
    return `<div class="group-tasks">${q.items.map((item,i)=>`<div class="group-row"><b>${i+1}.</b><span>${esc(item.before||'')}<input class="inline-input" data-item="${attr(item.id)}" value="${attr(answers[item.id]||'')}" autocomplete="off" aria-label="Ответ ${attr(item.id)}">${esc(item.after||'')}</span></div>`).join('')}</div>`;
  }
  return `<input class="answer-input" id="textAnswer" value="${attr(current)}" placeholder="Введите ответ" autocomplete="off" aria-label="Ответ ${attr(q.id)}">`;
}
function guestShell(content,title,eyebrow='Гостевое тестирование'){
  const initials=studentName?studentName.split(/\s+/).map(x=>x[0]).slice(0,2).join('').toUpperCase():'Г';
  return `<div class="shell guest-shell"><aside class="sidebar" id="guestSidebar"><div class="logo"><div class="logo-mark">ЦТ</div><div class="logo-copy"><strong>Английский язык</strong><span>ЦЭ / ЦТ · 2020–2026</span></div></div><nav class="nav"><button class="active" type="button"><span class="guest-nav-dot">✓</span>Тестирование</button></nav><div class="sidebar-foot"><div class="user-mini"><div class="avatar">${esc(initials)}</div><div><strong>${esc(studentName||'Гость')}</strong><span>Без регистрации</span></div></div></div></aside><main class="main"><header class="topbar"><div style="display:flex;align-items:center;gap:12px"><button class="mobile-menu" id="guestMenuBtn" type="button">☰</button><div><p class="eyebrow">${esc(eyebrow)}</p><h1>${esc(title)}</h1></div></div><div class="actions"><span class="status done">Гостевой режим</span></div></header>${content}</main></div>`;
}
function paintClock(){const left=Math.max(0,Math.ceil((deadlineAt-Date.now())/1000)),elapsed=Math.max(0,Math.floor((Date.now()-startedAt)/1000));const timer=document.querySelector('#timer'),elapsedEl=document.querySelector('#elapsedTimer');if(timer)timer.textContent=`${String(Math.floor(left/60)).padStart(2,'0')}:${String(left%60).padStart(2,'0')}`;if(elapsedEl)elapsedEl.textContent=formatDuration(elapsed);return {left,elapsed}}
function renderTest(){
  const q=share.questions[index];
  const content=`<div class="source-test-layout guest-source-test-layout"><section class="source-panel card">${sourceFor(q)}</section><aside class="answer-panel"><div class="card question-card"><div class="card-head"><span class="question-id">${esc(q.id)}</span><span class="status">${esc(q.block||'Задание')}</span></div><h2>${esc(q.prompt||'Выполните задание.')}</h2>${share.sourceUrl?`<div class="context">${esc(q.context||'')}</div>`:''}${responseControl(q)}<div class="test-nav"><button class="ghost" id="prev" type="button" ${index===0?'disabled':''}>← Назад</button><button class="primary" id="next" type="button">${index===share.questions.length-1?'Завершить':'Далее →'}</button></div></div><div class="card answer-map"><div class="card-head"><h3>Бланк ответов</h3><span><span class="timer" id="timer">—</span><small style="display:block;text-align:right">Затрачено: <span id="elapsedTimer">0 мин 00 сек</span></small></span></div><div class="q-grid">${share.questions.map((x,i)=>`<button type="button" class="q-btn ${isAnswered(x)?'answered':''} ${i===index?'current':''}" data-q="${i}">${esc(x.id)}</button>`).join('')}</div><div class="progress"><i style="width:${Math.round(answeredCount()/Math.max(1,taskCount())*100)}%"></i></div><p class="autosave-note">Заполнено ${answeredCount()} из ${taskCount()}. Ответы отправятся учителю после завершения.</p></div></aside></div>`;
  root.innerHTML=guestShell(content,share.title,`${share.year||'ЦЭ / ЦТ'} · ${share.number?`Вариант ${share.number}`:'Тест по ссылке'}`);
  document.querySelector('#guestMenuBtn')?.addEventListener('click',()=>document.querySelector('#guestSidebar')?.classList.toggle('open'));
  document.querySelectorAll('[data-q]').forEach(button=>button.addEventListener('click',()=>{index=Number(button.dataset.q);renderTest();paintClock()}));
  document.querySelectorAll('[data-choice]').forEach(button=>button.addEventListener('click',()=>{answers[button.dataset.question]=button.dataset.choice;renderTest();paintClock()}));
  document.querySelector('#inlineSelect')?.addEventListener('change',e=>{answers[q.id]=e.target.value});
  document.querySelector('#textAnswer')?.addEventListener('input',e=>{answers[q.id]=e.target.value});
  document.querySelectorAll('[data-item]').forEach(input=>input.addEventListener('input',e=>{answers[e.target.dataset.item]=e.target.value}));
  document.querySelector('#prev')?.addEventListener('click',()=>{if(index>0){index--;renderTest();paintClock()}});
  document.querySelector('#next')?.addEventListener('click',()=>{if(index<share.questions.length-1){index++;renderTest();paintClock()}else if(confirm('Завершить тест и отправить ответы учителю? После отправки изменить их нельзя.'))submitWork()});
  paintClock();
}
function showStart(){
  const content=`<section class="card guest-start-card"><div class="card-head"><div><p class="eyebrow">Подготовка к ЦЭ / ЦТ</p><h2>${esc(share.title)}</h2><p>${share.questions.length} заданий · ${Number(share.timeLimit)||120} минут</p></div><span class="status done">Без регистрации</span></div><p>Укажите имя и фамилию, чтобы учитель мог найти вашу работу. Создавать аккаунт не нужно.</p><form id="startForm" class="guest-start-form">${field('studentName','Имя и фамилия')}${field('studentGroup','Класс / группа (необязательно)',false)}<button class="primary" type="submit">Начать тест</button></form></section>`;
  root.innerHTML=guestShell(content,'Начало тестирования','Гостевой доступ');
  document.querySelector('#startForm').onsubmit=async e=>{e.preventDefault();studentName=document.querySelector('#studentName').value.trim();studentGroup=document.querySelector('#studentGroup').value.trim();if(studentName.length<2){msg('Введите имя и фамилию.',true);return}const button=e.currentTarget.querySelector('button[type="submit"]');button.disabled=true;button.textContent='Подготовка теста…';attemptId=`${id}_${identity.uid}`;
    try{const ref=doc(db,'guestAttempts',attemptId),old=await getDoc(ref);if(old.exists()){if(old.data().status==='submitted'){showAlreadySubmitted(old.data());return}throw Error('Этот тест уже был начат в данном браузере. Продолжить незавершённую работу после обновления страницы пока нельзя. Попросите учителя сбросить попытку или выдать новую ссылку.')}
      await setDoc(ref,{shareId:id,teacherId:share.teacherId,guestUid:identity.uid,studentName:studentName.slice(0,100),group:studentGroup.slice(0,100),status:'started',createdAt:serverTimestamp()});
      answers={};index=0;submitted=false;startedAt=Date.now();deadlineAt=startedAt+(Math.max(1,Number(share.timeLimit)||120)*60000);renderTest();clearInterval(clock);clock=setInterval(()=>{const {left}=paintClock();if(left<=0){clearInterval(clock);submitWork()}},1000);
    }catch(err){console.error(err);msg('Не удалось начать тест: '+(err.code||err.message),true);button.disabled=false;button.textContent='Начать тест'}
  };
}
async function submitWork(){if(submitted)return;submitted=true;clearInterval(clock);const {elapsed}=paintClock();const button=document.querySelector('#next');if(button){button.disabled=true;button.textContent='Отправляем…'}
  try{await updateDoc(doc(db,'guestAttempts',attemptId),{answers,status:'submitted',submittedAt:serverTimestamp(),elapsedSeconds:elapsed});showAlreadySubmitted({answers,studentName,group:studentGroup,elapsedSeconds:elapsed,status:'submitted'});}
  catch(err){submitted=false;console.error(err);msg('Не удалось отправить работу: '+(err.code||err.message),true);if(button){button.disabled=false;button.textContent='Повторить отправку'}}
}
function feedbackMarkup(f){if(!f)return '<div class="notice">Работа ожидает проверки учителем.</div>';const stats=f.scoreVisible?`<div class="grid result-stats"><div class="stat"><span>Тестовый балл</span><strong>${esc(f.testScore??'—')} / 100</strong></div><div class="stat"><span>Первичный балл</span><strong>${esc(f.primaryScore??'—')} / ${esc(f.maxPrimary??'—')}</strong></div></div>`:'';const errors=f.errorsVisible&&Array.isArray(f.errors)?`<section class="card guest-feedback-section"><h3>Разбор ошибок</h3>${f.errors.map(r=>`<article class="review-item wrong"><div class="review-item-head"><strong>${esc(r.id)}</strong><span class="status revision">Ошибка</span></div><div class="review-answer"><div><small>Ваш ответ</small><strong>${esc(r.studentAnswer||'Нет ответа')}</strong></div>${f.answersVisible?`<div><small>Правильный ответ</small><strong>${esc(r.correctAnswer||'—')}</strong></div>`:''}</div></article>`).join('')}</section>`:'';const answers=f.answersVisible&&Array.isArray(f.answers)?`<section class="card guest-feedback-section"><h3>Правильные ответы</h3>${f.answers.map(r=>`<p><strong>${esc(r.id)}:</strong> ${esc(r.answer)}</p>`).join('')}</section>`:'';return `<div class="success"><strong>Работа проверена</strong>${stats}${errors}${answers}${!f.scoreVisible&&!f.errorsVisible&&!f.answersVisible?'<p>Учитель пока не открыл просмотр результатов.</p>':''}</div>`}
function showAlreadySubmitted(initial=null){submitted=true;clearInterval(clock);const content=`<section class="card guest-result-card"><p class="eyebrow">Работа отправлена</p><h2>Спасибо, ${esc(studentName||initial?.studentName||'участник')}!</h2><p>Ваши ответы сохранены и переданы учителю. Откройте эту же ссылку позже, чтобы увидеть результат, если учитель разрешит просмотр.</p><div id="feedback" class="guest-feedback">${feedbackMarkup(null)}</div></section>`;root.innerHTML=guestShell(content,share?.title||'Результат тестирования','Работа отправлена');feedbackUnsub();feedbackUnsub=onSnapshot(doc(db,'guestFeedback',attemptId),snap=>{const el=document.querySelector('#feedback');if(el)el.innerHTML=feedbackMarkup(snap.exists()?snap.data():null)},err=>msg('Не удалось загрузить результат: '+(err.code||err.message),true));}
async function init(){
  if(!id||!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id))throw Error('Недействительная ссылка. Попросите учителя создать новую.');
  identity=await new Promise(resolve=>{const stop=onAuthStateChanged(auth,user=>{stop();resolve(user)})});
  if(identity&&!identity.isAnonymous)throw Error('В этом браузере выполнен вход в личный кабинет. Откройте гостевую ссылку в приватном окне.');
  if(!identity)identity=(await signInAnonymously(auth)).user;
  const snap=await getDoc(doc(db,'guestLinks',id));if(!snap.exists())throw Error('Тест недоступен. Проверьте ссылку или попросите учителя прислать новую.');
  share={id,...snap.data()};if(!Array.isArray(share.questions)||!share.questions.length)throw Error('В ссылке нет заданий. Попросите учителя создать новую ссылку.');
  attemptId=`${id}_${identity.uid}`;
  const old=await getDoc(doc(db,'guestAttempts',attemptId));
  if(old.exists()){
    const data=old.data();studentName=data.studentName||'Гость';studentGroup=data.group||'';
    if(data.status==='submitted')showAlreadySubmitted(data);
    else{root.innerHTML=guestShell('<section class="card guest-result-card"><h2>Тест уже начат</h2><p>В этом браузере уже создана попытка. Если вы случайно закрыли страницу, обратитесь к учителю за новой ссылкой.</p></section>',share.title,'Гостевой доступ')}
    return;
  }
  if(!share.enabled)throw Error('Ссылка закрыта для новых работ. Попросите учителя открыть доступ.');
  const expiry=expiryMillis(share.expiresAt);if(expiry!==null&&Date.now()>=expiry)throw Error('Срок действия ссылки истёк. Попросите учителя прислать новую ссылку.');
  showStart();
}
init().catch(err=>{console.error(err);msg(err.code||err.message,true);root.innerHTML=`<section class="card guest-result-card"><h2>Тест недоступен</h2><p>${esc(err.message||'Проверьте ссылку или попросите учителя прислать новую.')}</p></section>`});
