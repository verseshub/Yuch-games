/* YUCH Network v1: shared two-player, turn-based rooms. No network at startup. */
(function(global){
'use strict';
const SDK='https://www.gstatic.com/firebasejs/10.14.1/';
const TTL=30*60*1000;
const fail=message=>{throw new Error(message)};
const codeOK=c=>/^\d{3}$/.test(c);
const randomCode=()=>String(crypto.getRandomValues(new Uint32Array(1))[0]%1000).padStart(3,'0');
const timeout=(p,ms=18000)=>new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('Нет ответа от сетевого сервиса. Проверьте интернет и повторите.')),ms);Promise.resolve(p).then(v=>{clearTimeout(t);resolve(v)},e=>{clearTimeout(t);reject(e)})});
const clone=o=>JSON.parse(JSON.stringify(o));
function errorText(e){
 const c=String(e?.code||'')+' '+String(e?.message||e||'');
 if(/permission.denied|PERMISSION_DENIED/i.test(c))return 'Доступ отклонён. Проверьте код и опубликованные правила Firebase.';
 if(/operation-not-allowed/i.test(c))return 'В Firebase не включена анонимная авторизация.';
 if(/unauthorized-domain/i.test(c))return 'Домен игры не разрешён в Firebase Authentication.';
 if(/network|fetch|imported module|ERR_|load failed/i.test(c))return 'Нет соединения с Firebase. Проверьте интернет и повторите.';
 if(/too-many-requests/i.test(c))return 'Слишком много запросов. Повторите позже.';
 return String(e?.message||e||'Ошибка сетевой игры');
}
class Client {
 constructor(game,config=global.YUCH_FIREBASE_CONFIG){if(!/^[a-z][a-z0-9-]{0,24}$/.test(game))fail('Неверный идентификатор игры');this.game=game;this.config=config;this.seq=0;this.connected=false;this.offset=0;this.unsubs=[];this.room=null;this.code=null;this.uid=null;this.onRoom=()=>{};this.onConnection=()=>{};this.onError=()=>{};}
 now(){return Date.now()+this.offset;}
 serverTime(){return this.D.serverTimestamp();}
 async open(){
  const seq=++this.seq;this._detach();this.connected=false;
  if(navigator.onLine===false)fail('Для сетевой игры нужен интернет.');
  if(!this.config?.databaseURL)fail('Нет конфигурации Firebase.');
  if(!this.libs)this.libs=Promise.all([import(SDK+'firebase-app.js'),import(SDK+'firebase-auth.js'),import(SDK+'firebase-database.js')]).catch(e=>{this.libs=null;throw e});
  const [A,U,D]=await timeout(this.libs);if(seq!==this.seq)fail('Подключение отменено.');
  this.D=D;this.app=A.getApps().find(x=>x.name==='YUCH_NETWORK')||A.initializeApp(this.config,'YUCH_NETWORK');
  this.auth=U.getAuth(this.app);this.db=D.getDatabase(this.app,this.config.databaseURL);
  await timeout(this.auth.authStateReady());if(seq!==this.seq)fail('Подключение отменено.');
  if(!this.auth.currentUser){await timeout(U.signInAnonymously(this.auth));if(seq!==this.seq)fail('Подключение отменено.');}
  this.uid=this.auth.currentUser.uid;D.goOnline(this.db);
  this.unsubs.push(D.onValue(D.ref(this.db,'.info/serverTimeOffset'),s=>{this.offset=Number(s.val())||0}));
  const connection=new Promise(resolve=>{this.unsubs.push(D.onValue(D.ref(this.db,'.info/connected'),s=>{if(seq!==this.seq)return;this.connected=s.val()===true;this.onConnection(this.connected);if(this.connected)resolve()}));});
  await timeout(connection);if(seq!==this.seq)fail('Подключение отменено.');
  return this.uid;
 }
 _ref(code){return this.D.ref(this.db,`yuchNetwork/v1/${this.game}/${code}`)}
 _detach(){for(const u of this.unsubs.splice(0))try{u()}catch{};if(this.roomUnsub){this.roomUnsub();this.roomUnsub=null;}}
 close(){++this.seq;this._detach();this.room=null;this.code=null;this.connected=false;if(this.db)this.D.goOffline(this.db);this.onConnection(false);}
 async _prime(code){const seq=this.seq;const snap=await timeout(this.D.get(this._ref(code)));if(seq!==this.seq)fail('Подключение отменено.');return snap.val();}
 _watch(code){if(this.roomUnsub)this.roomUnsub();this.code=code;const seq=this.seq;this.roomUnsub=this.D.onValue(this._ref(code),s=>{if(seq!==this.seq||this.code!==code)return;const r=s.val();if(!r||!this.seat(r)||(this.room&&this.room.createdAt!==r.createdAt)){this.onError(new Error('Партия больше не существует.'));return}if(this.room&&this.room.createdAt===r.createdAt&&r.rev<this.room.rev)return;this.room=r;this._trackRound(r);this.onRoom(r)},e=>{if(seq===this.seq)this.onError(e)});}
 async create({name,seat,variant,payload,baseMs,incMs,turn=1}){
  if(!this.connected)fail('Нет соединения.');const seq=this.seq;const D=this.D;
  const data={schema:1,host:this.uid,guest:'',hostName:name,guestName:'',hostSeat:seat,variant,baseMs,incMs,whiteMs:baseMs,blackMs:baseMs,turn,turnAt:D.serverTimestamp(),createdAt:D.serverTimestamp(),changedAt:D.serverTimestamp(),status:'waiting',rev:0,round:1,action:'create',actor:this.uid,drawBy:'',rematchBy:'',outcome:2,reason:'',payload};
  for(let i=0;i<12;i++){
   if(seq!==this.seq)fail('Подключение отменено.');const code=randomCode();
   try{await timeout(D.set(this._ref(code),data));}catch(e){if(/permission.denied|PERMISSION_DENIED/i.test(String(e.code||'')+' '+e.message)&&i<11)continue;throw e;}
   if(seq!==this.seq)fail('Подключение отменено.');this.room=null;this._watch(code);return code;
  }fail('Не удалось создать код партии.');
 }
 async join(code,name){
  if(!codeOK(code))fail('Введите трёхзначный код.');if(!this.connected)fail('Нет соединения.');const seq=this.seq;
  const key='yuch:network:v1:join-at';let last=0;try{last=Number(localStorage.getItem(key)||0)}catch{}if(Date.now()-last<3000)fail('Подождите 3 секунды перед следующей попыткой.');try{localStorage.setItem(key,String(Date.now()))}catch{}
  try{await timeout(this.D.set(this.D.ref(this.db,`yuchNetwork/joinAttempts/${this.uid}`),{game:this.game,code,at:this.serverTime()}));}catch(e){if(/permission.denied|PERMISSION_DENIED/i.test(String(e.code||'')+' '+e.message))fail('Слишком частые попытки или не обновлены правила Firebase. Повторите через 3 секунды.');throw e;}
  if(seq!==this.seq)fail('Подключение отменено.');
  // Keep the room subscribed while claiming a seat: transaction callbacks can otherwise start with null.
  let off=()=>{},r;
  try{
   r=await timeout(new Promise((resolve,reject)=>{off=this.D.onValue(this._ref(code),s=>resolve(s.val()),reject)}));
   if(!r)fail('Партия не найдена или код устарел.');
   if(r.host!==this.uid&&r.guest!==this.uid){
    if(r.status!=='waiting'||r.guest||this.now()-r.createdAt>=TTL)fail('Код устарел или партия уже занята.');
    const createdAt=r.createdAt;
    const res=await timeout(this.D.runTransaction(this._ref(code),old=>{
     if(seq!==this.seq||!old||old.createdAt!==createdAt||old.status!=='waiting'||old.guest||old.host===this.uid||this.now()-old.createdAt>=TTL)return;
     return {...old,guest:this.uid,guestName:name,status:'playing',action:'join',actor:this.uid,rev:old.rev+1,turnAt:this.serverTime(),changedAt:this.serverTime()};
    },{applyLocally:false}));
    r=res.snapshot.val();if(!res.committed&&(!r||r.guest!==this.uid))fail('Не удалось занять место: партия уже началась или код истёк.');
   }
   if(seq!==this.seq)fail('Подключение отменено.');if(!r||r.status==='cancelled')fail('Партия отменена.');
   this.room=r;this._watch(code);this._trackRound(r);this.onRoom(r);return r;
  }finally{off();}
 }
 _trackRound(r){try{if(!this.seat(r)||!['playing','ended'].includes(r.status))return;const a=global.YuchGameStats;if(!a?.hasConsent())return;const k='yuch.analytics.rounds.'+this.game;let seen=JSON.parse(localStorage.getItem(k)||'[]');for(const event of (r.status==='playing'?['game_start']:['game_finish'])){const id=r.createdAt+':'+r.round+':'+event;if(!seen.includes(id)&&a.track(event,this.game)){seen.push(id);localStorage.setItem(k,JSON.stringify(seen.slice(-400)));}}}catch{}}
 seat(r=this.room){return r?.host===this.uid?r.hostSeat:r?.guest===this.uid?-r.hostSeat:0;}
 async change(expected,action,mutate){
  if(!this.connected||!this.code||!this.room)fail('Связь потеряна. Дождитесь переподключения.');const seq=this.seq,code=this.code,stamp=this.room.createdAt;
  const result=await this.D.runTransaction(this._ref(code),old=>{
   if(!old||old.createdAt!==stamp||old.rev!==expected||!this.seat(old)||seq!==this.seq)return;
   const next=mutate(clone(old));if(!next)return;
   return {...next,rev:old.rev+1,actor:this.uid,action,changedAt:this.serverTime()};
  },{applyLocally:false});
  if(seq!==this.seq)return null;
  if(!result.committed)fail('Партия изменилась. Повторите действие.');
  const r=result.snapshot.val();if(!this.room||this.room.rev<=r.rev){this.room=r;this._trackRound(r);this.onRoom(r);}return r;
 }
}
// Generic code-only lobby. Game-specific options are supplied by the adapter.
class Lobby {
 constructor(root,opts){this.root=root;this.opts=opts;this.screen=opts.invite&&codeOK(opts.inviteCode)?'join':'choice';this.busy=false;this.code=this.screen==='join'?opts.inviteCode:'';this.error='';this.name=opts.name||'';this.render();}
 setScreen(screen){this.screen=screen;this.error='';this.busy=false;this.render();}
 setError(e){this.error=typeof e==='string'?e:errorText(e);this.busy=false;this.render();}
 waiting(code){this.code=code;this.setScreen('waiting');}
 async run(fn){if(this.busy)return;this.busy=true;this.error='';this.render();try{await fn()}catch(e){this.setError(e)}finally{this.busy=false;this.render()}}
 render(){const r=this.root,o=this.opts;r.replaceChildren();const h=document.createElement('h2');h.textContent='Сетевая игра';r.append(h);
  const button=(text,fn,primary=false,disabled=false)=>{const b=document.createElement('button');b.textContent=text;b.className=primary?'primary':'';b.disabled=disabled;b.onclick=fn;r.append(b);return b;};
  const label=(text,el)=>{const l=document.createElement('label');l.textContent=text+' ';l.append(el);r.append(l);};
  if(this.screen==='choice'){
   button('Создать игру',()=>this.setScreen('create'),true,this.busy);button('Ввести код',()=>this.setScreen('join'),false,this.busy);
   if(codeOK(o.resumeCode?.()||''))button('Вернуться в партию '+o.resumeCode(),()=>this.run(()=>o.join(o.resumeCode(),this.name||'Игрок')),false,this.busy);
   button('‹ Меню',()=>o.back(),false,this.busy);
  }else if(this.screen==='waiting'){
   const p=document.createElement('p');p.textContent=o.invite?'Отправьте ссылку сопернику':'Передайте код сопернику';r.append(p);const c=document.createElement('div');c.className='yuch-room-code';c.textContent=this.code;r.append(c);
   if(o.invite){const u=new URL(location.href);u.search='';u.hash='';u.searchParams.set('room',this.code);const link=document.createElement('a');link.href=u.href;link.textContent=u.href;link.style.cssText='display:block;overflow-wrap:anywhere;color:inherit;font-size:12px;user-select:text';r.append(link);button('Копировать ссылку',async()=>{try{await navigator.clipboard.writeText(u.href);const p=r.querySelector('.yuch-message');if(p)p.textContent='Ссылка скопирована';}catch{this.setError('Скопируйте ссылку вручную.')}},false,this.busy);}else{
   button('Копировать код',async()=>{try{await navigator.clipboard.writeText(this.code);const p=r.querySelector('.yuch-message');if(p)p.textContent='Код скопирован';}catch{this.setError('Скопируйте код вручную.')}},false,this.busy);
   }
   const p2=document.createElement('p');p2.className='yuch-waiting';p2.textContent='Ожидание соперника…';r.append(p2);button('Отменить',()=>this.run(()=>o.cancel()),false,this.busy);
  }else{
   const n=document.createElement('input');n.maxLength=24;n.value=this.name;n.placeholder='Ваше имя';n.autocomplete='nickname';n.disabled=this.busy;n.oninput=()=>{this.name=n.value;};label('Имя',n);
   if(this.screen==='create'){
    if(o.settings)r.append(o.settings);button('Создать игру',()=>this.run(()=>o.create(this.name.trim()||'Игрок')),true,this.busy);
   }else{
    const c=document.createElement('input');c.type='text';c.inputMode='numeric';c.maxLength=3;c.pattern='[0-9]{3}';c.placeholder='000';c.value=this.code;c.autocomplete='off';c.disabled=this.busy;c.oninput=()=>{this.code=c.value.replace(/\D/g,'').slice(0,3);c.value=this.code;b.disabled=!codeOK(this.code)||this.busy};label('Код партии',c);const b=button('Присоединиться',()=>this.run(()=>o.join(this.code,this.name.trim()||'Игрок')),true,this.busy||!codeOK(this.code));
   }button('‹ Назад',()=>{o.abort?.();this.setScreen('choice')},false,this.busy);
  }
  const p=document.createElement('p');p.className='yuch-message';p.setAttribute('role','status');p.textContent=this.busy?'Подключение…':this.error;r.append(p);
 }
}
global.YuchNetwork=Object.freeze({Client,Lobby,errorText,TTL,codeOK});
})(window);
