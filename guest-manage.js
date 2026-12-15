import {initializeApp} from 'https://www.gstatic.com/firebasejs/12.2.1/firebase-app.js';
import {getAuth,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/12.2.1/firebase-auth.js';
import {getFirestore,doc,collection,query,where,getDoc,getDocs,setDoc,updateDoc,serverTimestamp,Timestamp} from 'https://www.gstatic.com/firebasejs/12.2.1/firebase-firestore.js';
const fa=initializeApp(window.FIREBASE_CONFIG),auth=getAuth(fa),db=getFirestore(fa),root=document.querySelector('#root'),status=document.querySelector('#status');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const norm=x=>String(x??'').trim().toLowerCase().replace(/[’‘`]/g,"'").replace(/\s+/g,' ');const scale={0:0,1:1,2:2,3:3,4:4,5:8,6:12,7:15,8:18,9:21,10:24,11:26,12:28,13:29,14:31,15:32,16:34,17:35,18:36,19:37,20:38,21:39,22:40,23:41,24:42,25:43,26:44,27:45,28:46,29:47,30:48,31:49,32:50,33:51,34:52,35:53,36:54,37:55,38:56,39:57,40:58,41:59,42:60,43:61,44:63,45:64,46:65,47:66,48:68,49:69,50:70,51:72,52:73,53:75,54:77,55:79,56:81,57:84,58:87,59:91,60:95,61:99,62:100};
function expiryDate(value){if(!value)return null;let d;if(typeof value.toDate==='function')d=value.toDate();else if(typeof value.toMillis==='function')d=new Date(value.toMillis());else d=new Date(value);return Number.isNaN(d.getTime())?null:d}
function dateTimeLocal(value){const d=expiryDate(value);if(!d)return '';const local=new Date(d.getTime()-d.getTimezoneOffset()*60000);return local.toISOString().slice(0,16)}
function expiryLabel(value){const d=expiryDate(value);return d?d.toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}):'Без ограничения'}
function readExpiry(el,allowPast=false){const raw=el.querySelector('[name=expiresAt]')?.value?.trim()||'';if(!raw)return null;const d=new Date(raw);if(Number.isNaN(d.getTime()))throw Error('Укажите корректную дату и время окончания доступа.');if(!allowPast&&d.getTime()<=Date.now())throw Error('Дата окончания доступа должна быть в будущем.');return Timestamp.fromDate(d)}
let uid,tests=[],links=[],attempts=[],feedback=new Map();function notify(t,err=false){status.textContent=t;status.className=err?'error':'success';setTimeout(()=>{if(status.textContent===t)status.textContent=''},6500)}
const settingsForm=(x={})=>`<label class="field"><span>Показывать тестовый балл</span><select name="score"><option value="yes" ${x.scoreVisible?'selected':''}>Да, после проверки</option><option value="no" ${!x.scoreVisible?'selected':''}>Нет</option></select></label><label class="field"><span>Показывать правильные ответы</span><select name="answers"><option value="yes" ${x.answersVisible?'selected':''}>Да, после проверки</option><option value="no" ${!x.answersVisible?'selected':''}>Нет</option></select></label><label class="field"><span>Показывать ошибки</span><select name="errors"><option value="yes" ${x.errorsVisible?'selected':''}>Да, после проверки</option><option value="no" ${!x.errorsVisible?'selected':''}>Нет</option></select></label>`;
const safeQ=q=>{const v={...q};for(const k of ['accepted','answer','gradingAnswers','correctAnswer','correct','solution','explanation','key'])delete v[k];if(v.items)v.items=v.items.map(it=>{const o={...it};for(const k of ['accepted','answer','correctAnswer'])delete o[k];return o});return JSON.parse(JSON.stringify(v))};
async function refresh(){const [t,l,a,f]=await Promise.all([getDocs(query(collection(db,'tests'),where('teacherId','==',uid))),getDocs(query(collection(db,'guestLinks'),where('teacherId','==',uid))),getDocs(query(collection(db,'guestAttempts'),where('teacherId','==',uid))),getDocs(query(collection(db,'guestFeedback'),where('teacherId','==',uid)))]);tests=t.docs.map(d=>({id:d.id,...d.data()})).filter(v=>v.kind!=='built-in');links=l.docs.map(d=>({id:d.id,...d.data()}));attempts=a.docs.map(d=>({id:d.id,...d.data()}));feedback=new Map(f.docs.map(d=>[d.id,d.data()]));render()}
function render(){root.innerHTML=`<section class="panel"><h1>Гостевые тесты</h1><p class="muted">Ссылка без регистрации. Ответы сохраняются отдельно от обычных ученических работ. Ключи не передаются гостю.</p><h2>Создать ссылку</h2><form id="createLink" class="stack"><label class="field"><span>Авторский тест</span><select id="testId">${tests.filter(t=>Array.isArray(t.questions)&&t.questions.length).map(t=>`<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('')}</select></label><label class="field"><span>Доступ к тесту до (необязательно)</span><input type="datetime-local" name="expiresAt"><small class="muted">После указанного времени новые ученики не смогут начать тест. Оставьте пустым для бессрочной ссылки.</small></label><div class="row">${settingsForm()}</div><button class="primary" type="submit" ${!tests.length?'disabled':''}>Создать гостевую ссылку</button></form></section><section class="panel"><h2>Опубликованные ссылки (${links.length})</h2><div id="linkRows" class="stack">${links.length?links.map(linkCard).join(''):'<p>Ссылок пока нет.</p>'}</div></section><section class="panel"><h2>Работы по ссылкам (${attempts.filter(a=>a.status==='submitted').length})</h2>${attempts.filter(a=>a.status==='submitted').map(attemptCard).join('')||'<p>Пока никто не отправил работу.</p>'}</section>`;
root.querySelector('#createLink').onsubmit=createLink;
root.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>navigator.clipboard.writeText(new URL(`guest-test.html?id=${b.dataset.copy}`,location.href).href).then(()=>notify('Ссылка скопирована')));
root.querySelectorAll('[data-disable]').forEach(b=>b.onclick=()=>toggleLink(b.dataset.disable));
root.querySelectorAll('[data-save-settings]').forEach(b=>b.onclick=()=>saveSettings(b.dataset.saveSettings));
root.querySelectorAll('[data-grade]').forEach(b=>b.onclick=async()=>{const id=b.dataset.grade;b.disabled=true;b.textContent='Проверяем…';await gradeAttempt(id,false);});}
function linkCard(l){const url=new URL(`guest-test.html?id=${l.id}`,location.href).href;const d=expiryDate(l.expiresAt);const expired=!!d&&d.getTime()<=Date.now();return `<article class="panel"><div class="row"><strong>${esc(l.title)}</strong><span class="muted">${l.enabled?'Ссылка открыта':'Ссылка закрыта'}${expired?' · Срок истёк':''}</span></div><p class="muted mini">Доступ до: ${esc(expiryLabel(l.expiresAt))}</p><input readonly value="${esc(url)}" aria-label="Ссылка"><div class="row"><button data-copy="${esc(l.id)}">Копировать</button><button data-disable="${esc(l.id)}">${l.enabled?'Закрыть ссылку':'Открыть ссылку'}</button></div><div class="field"><label for="expires-${esc(l.id)}">Изменить срок доступа</label><input id="expires-${esc(l.id)}" type="datetime-local" name="expiresAt" value="${esc(dateTimeLocal(l.expiresAt))}" data-expiry="${esc(l.id)}"><small class="muted">Очистите поле, чтобы убрать ограничение по времени.</small></div><div class="row" data-settings="${esc(l.id)}">${settingsForm(l)}</div><button data-save-settings="${esc(l.id)}">Сохранить настройки и срок доступа</button></article>`}
function attemptCard(a){const l=links.find(x=>x.id===a.shareId),f=feedback.get(a.id);return `<article class="panel"><div class="row"><strong>${esc(a.studentName)}</strong><span>${esc(l?.title||'Тест')}</span><span class="muted">${Math.round((a.elapsedSeconds||0)/60)} мин</span><strong>${f?'Проверено':'На проверке'}</strong>${f?.testScore!==null&&f?.testScore!==undefined?`<strong>${f.testScore}/100</strong>`:''}</div><p class="muted mini">${esc(a.group||'')} · ${a.submittedAt?.toDate?.().toLocaleString('ru-RU')||'Без даты'}</p><button type="button" data-grade="${esc(a.id)}">${f?'Пересчитать / обновить результат':'Проверить и опубликовать результат'}</button></article>`}
async function createLink(e){
  e.preventDefault();
  const form=e.currentTarget; // Capture the element before the first await.
  const button=form.querySelector('button[type="submit"], button.primary');
  const t=tests.find(test=>test.id===form.querySelector('#testId')?.value);
  if(!t){notify('Сначала выберите тест из списка.',true);return;}
  if(button)button.disabled=true;
  try{
    const keySnap=await getDoc(doc(db,'answerKeys',t.id));
    const keys=keySnap.exists()?(keySnap.data().answers||{}):{};
    const keyIds=(t.questions||[]).flatMap(q=>q.type==='group-input'&&Array.isArray(q.items)?q.items.map(item=>item.id):[q.id]).filter(Boolean);
    const missing=keyIds.filter(id=>{const raw=keys[id];return !(Array.isArray(raw)?raw:[raw]).some(v=>String(v??'').trim()!=='');});
    if(missing.length){
      notify('Не найдены ключи для '+missing.length+' полей ('+missing.slice(0,8).join(', ')+'). Откройте тест в редакторе и сохраните правильные ответы.',true);
      return;
    }
    const settings=readSettings(form);
    const expiresAt=readExpiry(form);
    // Firestore guestAttempts rules require a UUID-formatted share identifier.
    const id=crypto.randomUUID();
    await setDoc(doc(db,'guestLinks',id),{
      teacherId:uid,testId:t.id,title:t.title,
      questions:t.questions.map(safeQ),
      timeLimit:Math.max(1,Number(t.timeLimit)||120),
      enabled:true,...settings,expiresAt,createdAt:serverTimestamp()
    });
    await refresh();
    notify('Ссылка создана. Скопируйте её в списке ниже.');
  }catch(err){
    console.error('Создание гостевой ссылки:',err);
    notify('Не удалось создать ссылку: '+(err.code||err.message||'неизвестная ошибка'),true);
  }finally{if(button?.isConnected)button.disabled=false;}
}
function readSettings(el){return {scoreVisible:el.querySelector('[name=score]').value==='yes',answersVisible:el.querySelector('[name=answers]').value==='yes',errorsVisible:el.querySelector('[name=errors]').value==='yes'}}
async function toggleLink(id){try{const l=links.find(x=>x.id===id);await updateDoc(doc(db,'guestLinks',id),{enabled:!l.enabled});await refresh()}catch(err){notify(err.code||err.message,true)}}
async function saveSettings(id){const l=links.find(x=>x.id===id),box=root.querySelector(`[data-settings="${id}"]`),expiryInput=root.querySelector(`[data-expiry="${id}"]`);try{const newSettings=readSettings(box);const expiresAt=readExpiry({querySelector:selector=>selector==='[name=expiresAt]'?expiryInput:null},true);await updateDoc(doc(db,'guestLinks',id),{...newSettings,expiresAt});Object.assign(l,newSettings,{expiresAt});for(const a of attempts.filter(a=>a.shareId===id&&a.status==='submitted'))await gradeAttempt(a.id,true);notify('Настройки и срок доступа сохранены');await refresh()}catch(err){console.error(err);notify(err.message||err.code||'Не удалось сохранить настройки',true)}}
async function gradeAttempt(id,silent=false){
  const a=attempts.find(x=>x.id===id);
  if(!a){notify('Не найдена отправленная работа. Обновите страницу.',true);return false;}
  const l=links.find(x=>x.id===a.shareId);
  if(!l){notify('Не найдена ссылка, по которой отправлена работа. Проверьте список гостевых ссылок.',true);return false;}
  try{
    const keySnap=await getDoc(doc(db,'answerKeys',l.testId));
    if(!keySnap.exists())throw Error(`Не найден документ answerKeys/${l.testId}. Откройте тест в редакторе и сохраните ключи.`);
    const keys=keySnap.data()?.answers||{};
    const slots=[];
    for(const q of (l.questions||[])){
      if(q.type==='group-input'&&Array.isArray(q.items)){
        for(const item of q.items){
          const qid=String(item.id||'').trim();
          if(!qid)continue;
          slots.push({id:qid,points:Number(item.points)||Number(q.points)||(qid.toUpperCase().startsWith('A')?1:2)});
        }
      }else{
        const qid=String(q.id||'').trim();
        if(!qid)continue;
        slots.push({id:qid,points:Number(q.points)||(qid.toUpperCase().startsWith('A')?1:2)});
      }
    }
    if(!slots.length)throw Error('В гостевой ссылке нет заданий для проверки. Создайте ссылку заново.');
    const missing=slots.filter(slot=>{
      const raw=keys[slot.id];
      return !(Array.isArray(raw)?raw:[raw]).some(v=>String(v??'').trim()!=='');
    }).map(slot=>slot.id);
    if(missing.length)throw Error('В answerKeys отсутствуют ключи для: '+missing.slice(0,12).join(', ')+(missing.length>12?'…':''));
    let primary=0,maxPrimary=0,errors=[],correctCount=0;
    for(const slot of slots){
      const raw=keys[slot.id],accepted=(Array.isArray(raw)?raw:[raw]).map(norm).filter(Boolean);
      const studentAnswer=a.answers?.[slot.id]??'';
      const actual=norm(studentAnswer),correct=actual!==''&&accepted.includes(actual);
      maxPrimary+=slot.points;
      if(correct){primary+=slot.points;correctCount++;}
      else errors.push({id:slot.id,studentAnswer:String(studentAnswer||'Нет ответа'),correctAnswer:(Array.isArray(raw)?raw:[raw]).join(' / ')});
    }
    const score=maxPrimary===62?(scale[primary]??Math.round(100*primary/maxPrimary)):Math.round(100*primary/maxPrimary);
    const payload={
      guestUid:a.guestUid,teacherId:uid,shareId:a.shareId,
      scoreVisible:!!l.scoreVisible,answersVisible:!!l.answersVisible,errorsVisible:!!l.errorsVisible,
      testScore:l.scoreVisible?score:null,primaryScore:l.scoreVisible?primary:null,maxPrimary:l.scoreVisible?maxPrimary:null,
      correctCount,totalQuestions:slots.length,
      errors:l.errorsVisible?errors.map(r=>({...r,correctAnswer:l.answersVisible?r.correctAnswer:''})):[],
      answers:l.answersVisible?slots.map(slot=>{const raw=keys[slot.id];return {id:slot.id,answer:(Array.isArray(raw)?raw:[raw]).join(' / ')}}):[],
      updatedAt:serverTimestamp()
    };
    await setDoc(doc(db,'guestFeedback',id),payload);
    feedback.set(id,payload);
    if(!silent){render();notify(`${a.studentName}: ${score}/100. Результат опубликован согласно настройкам.`);}
    return true;
  }catch(err){
    console.error('Проверка гостевой работы не удалась:',err);
    notify('Проверка не удалась: '+(err.code||err.message||'неизвестная ошибка'),true);
    return false;
  }
}
onAuthStateChanged(auth,async user=>{if(!user){root.innerHTML='<section class="panel">Войдите в кабинет учителя на главной странице, затем откройте эту страницу снова. <a href="index.html">Войти</a></section>';return}uid=user.uid;try{const p=await getDoc(doc(db,'users',uid));if(p.data()?.role!=='teacher')throw Error('Требуется аккаунт учителя');await refresh()}catch(err){console.error(err);root.innerHTML='<section class="panel error">Ошибка доступа. Проверьте правила Firestore и роль учителя.</section>';notify(err.code||err.message,true)}});
