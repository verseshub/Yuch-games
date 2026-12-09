/* Chess adapter for YUCH Network. */
'use strict';
const netClient=new YuchNetwork.Client('chess');
let netRoom=null,netLobby=null,netBusy=false,netEntered=false,netTimeoutAt=0,netNotice='',netLocalMode='cpu',netConnectionReady=false;
const netKey='yuch-chess-network-room-v1',netNameKey='yuch-network-name';
function netStored(){const o=get(netKey,null);return o&&YuchNetwork.codeOK(o.code)?o.code:'';}
function netClear(){put(netKey,null);}
function netReady(){return mode==='network'&&netRoom?.status==='playing'&&netClient.connected&&netConnectionReady&&!netBusy&&!finished;}
function netClock(r,at=netClient.now()){
 if(!r.baseMs)return null;let w=r.whiteMs,b=r.blackMs;
 if(r.status==='playing'){let delta=Math.max(0,at-r.turnAt);if(r.turn===1)w=Math.max(0,w-delta);else b=Math.max(0,b-delta);}
 return {w,b,inc:r.incMs,control:'network',minutes:r.baseMs/60000};
}
function netEncode(hist,ms){return JSON.stringify({h:hist.map(s=>({...s,b:s.b.join('')})),moves:ms});}
function netDecode(payload,variant,turn){let d=JSON.parse(payload);if(!Array.isArray(d.h)||!d.h.length||!Array.isArray(d.moves)||d.h.length!==d.moves.length+1)throw Error('Несовместимое состояние партии.');d.h=d.h.map(s=>{if(typeof s.b!=='string'||s.b.length!==128||!/^[.prnbqkPRNBQK]+$/.test(s.b)||s.v!==variant||![1,-1].includes(s.t))throw Error('Некорректная позиция партии.');return {...s,b:s.b.split('')}});if(d.h.at(-1).t!==turn)throw Error('Несовместимая очередь хода.');return d;}
function netTerminal(hist){let s=hist.at(-1);if(s.v==='dice'){if(!s.b.includes('K'))return [-1,'king'];if(!s.b.includes('k'))return [1,'king'];return [2,''];}const l=legal(s);if(!l.length)return check(s)?[-s.t,'mate']:[0,'stalemate'];if((s.v!=='crazy'&&(insufficient(s)||s.half>=150))||hist.filter(x=>pos(x)===pos(s)).length>=5)return [0,'automatic'];return [2,''];}
function netCanClaim(){const s=cur();return s.v!=='dice'&&(h.filter(x=>pos(x)===pos(s)).length>=3||s.v!=='crazy'&&s.half>=100);}
function netResultText(r){const winner=r.outcome===0?'':player(r.outcome);return ({mate:'Мат. Победил '+winner,stalemate:'Пат. Ничья',automatic:'Ничья',king:'Победил '+winner,time:r.outcome===0?'Ничья по времени':'Время вышло. Победил '+winner,resign:'Победил '+winner+' · сдача',agreed:'Ничья по соглашению',claim:'Ничья по заявлению'})[r.reason]|| (winner?'Победил '+winner:'Ничья');}
function netRecord(r){const id=r.createdAt+'-'+netClient.code+'-'+r.round,key='yuch-chess-network-records',seen=get(key,[]);if(seen.includes(id))return;let a=get('yuch-chess-stats',[]);a.push({name:player(human),mode:'network',level,variant:r.variant,out:r.outcome===0?'Н':r.outcome===human?'В':'П'});put('yuch-chess-stats',a);put(key,[...seen,id].slice(-1000));}
function netControls(){const r=netRoom,on=netClient.connected&&netConnectionReady,network=mode==='network'&&active&&!!r;
 $('netbar').hidden=!network;$('netnotice').hidden=!network;$('undo').hidden=network;$('claimNet').hidden=!network||!!finished||!netCanClaim();
 if(!network){$('again').textContent='Новая';$('draw').textContent='Ничья';return;}
 $('netcode').textContent='Код '+netClient.code;$('netstate').textContent=on?'В сети':'Восстановление связи…';$('netstate').dataset.online=String(on);
 $('netnotice').textContent=netNotice||(!on?'Связь потеряна. Часы продолжают идти.':netBusy?'Ожидаем сервер…':r.status==='playing'&&r.drawBy&&r.drawBy!==netClient.uid?'Соперник предлагает ничью.':r.status==='ended'&&r.rematchBy&&r.rematchBy!==netClient.uid?'Соперник предлагает реванш.':'');
 $('draw').hidden=!!finished;$('draw').textContent=r.drawBy&&r.drawBy!==netClient.uid?'Принять ничью':r.drawBy===netClient.uid?'Ничья предложена':'Предложить ничью';$('draw').disabled=!on||netBusy||r.drawBy===netClient.uid;
 $('resign').disabled=!!finished||!on||netBusy;$('claimNet').disabled=!on||netBusy||cur().t!==human;
 $('again').hidden=!finished;$('again').textContent=r.rematchBy&&r.rematchBy!==netClient.uid?'Принять реванш':r.rematchBy===netClient.uid?'Реванш предложен':'Реванш';$('again').disabled=!on||netBusy||r.rematchBy===netClient.uid;
}
function networkStatus(){return finished||('Ход: '+player(cur().t)+(cur().v!=='dice'&&check(cur())?' · Шах':''));}
function netSettings(){let panel=document.createElement('div');panel.id='netSettings';const label=(text,el)=>{let l=document.createElement('label');l.textContent=text+' ';l.append(el);panel.append(l);};const copy=(from,to)=>{let e=$(from).cloneNode(true);e.id=to;e.value=$(from).value;return e;};label('Вариант',copy('variant','netVariant'));label('Цвет',copy('color','netColor'));let tc=copy('timecontrol','netTime');label('Контроль времени',tc);let custom=document.createElement('div');custom.id='netCustom';let m=copy('minutes','netMinutes'),i=copy('increment','netIncrement');custom.append(m,document.createTextNode(' мин + '),i,document.createTextNode(' сек'));panel.append(custom);tc.onchange=()=>custom.hidden=tc.value!=='custom';tc.onchange();return panel;}
function netTimeSettings(){let v=$('netTime').value;if(v==='none')return [0,0];let [m,i]=v==='custom'?[Math.round(Math.max(1,Math.min(180,Number($('netMinutes').value)||1))),Math.round(Math.max(0,Math.min(120,Number($('netIncrement').value)||0)))]:v.split('+').map(Number);return [m*60000,i*1000];}
function netOpenLobby(){netLocalMode=mode==='network'?netLocalMode:mode;netRoom=null;netEntered=false;netBusy=false;netNotice='';netConnectionReady=false;netClient.close();active=false;view('network');netLobby=new YuchNetwork.Lobby($('network'),{name:get(netNameKey,$('name1').value.trim()),settings:netSettings(),resumeCode:netStored,back:netBack,abort:()=>netClient.close(),create:netCreate,join:netJoin,cancel:netCancel});}
function netBack(){netClient.close();netRoom=null;netEntered=false;netBusy=false;netConnectionReady=false;netNotice='';active=false;choose(netLocalMode==='duo'?'duo':'cpu');$('again').hidden=false;$('again').disabled=false;$('draw').disabled=false;$('draw').textContent='Ничья';$('again').textContent='Новая';$('undo').hidden=false;$('netbar').hidden=true;$('netnotice').hidden=true;$('claimNet').hidden=true;view('menu');}
async function netConnect(){try{await netClient.open();netConnectionReady=true;}catch(e){netClient.close();throw e;}}
async function netCreate(name){let variant=$('netVariant').value,col=$('netColor').value,seat=col==='b'?-1:col==='random'?(Math.random()<.5?1:-1):1,[baseMs,incMs]=netTimeSettings(),s=initial(variant);put(netNameKey,name);try{await netConnect();const code=await netClient.create({name,seat,variant,payload:netEncode([s],[]),baseMs,incMs});put(netKey,{code});if(!netEntered)netLobby.waiting(code);}catch(e){netClient.close();throw e;}}
async function netJoin(code,name){put(netNameKey,name);try{await netConnect();await netClient.join(code,name);put(netKey,{code});}catch(e){netClient.close();throw e;}}
async function netCancel(){if(netRoom?.status==='waiting'&&netClient.seat(netRoom)){await netClient.change(netRoom.rev,'cancel',r=>r.status==='waiting'?{...r,status:'cancelled'}:undefined);netClear();}netBack();}
netClient.onConnection=online=>{if(!online){netConnectionReady=false;}else if(netClient.code){const seq=netClient.seq;netConnectionReady=false;netClient._prime(netClient.code).then(r=>{if(seq!==netClient.seq)return;netConnectionReady=true;netNotice='';if(r)netReceive(r);netControls();}).catch(e=>{if(seq===netClient.seq){netNotice=YuchNetwork.errorText(e);netControls();}});}else netConnectionReady=true;if(netEntered)netControls();};
netClient.onRoom=r=>netReceive(r);
netClient.onError=e=>{netNotice=YuchNetwork.errorText(e);if(netEntered)netControls();else netLobby?.setError(e);};
function netReceive(r){
 if(!netClient.seat(r))return;if(netRoom&&netRoom.createdAt===r.createdAt&&netRoom.rev>r.rev)return;
 const old=netRoom;if(old&&old.createdAt!==r.createdAt){netNotice='Код партии больше не действителен.';netControls();return;}netRoom=r;
 if(r.status==='cancelled'){netClear();if(!netEntered&&netLobby){netClient.close();netLobby.setScreen('choice');netLobby.setError('Партия отменена.');}return;}
 if(r.status==='waiting'){if(netClient.now()-r.createdAt>=YuchNetwork.TTL){netClient.close();netClear();netLobby.setScreen('choice');netLobby.setError('Код устарел. Создайте новую игру.');return;}netLobby?.waiting(netClient.code);return;}
 if(!['playing','ended'].includes(r.status))return;
 const changed=!old||old.payload!==r.payload||old.round!==r.round,newRound=!netEntered||!old||old.round!==r.round;let queued=pre,opponentMove=!!old&&changed&&old.round===r.round&&r.actor!==netClient.uid&&['move','pass'].includes(r.action);
 try{if(newRound||changed){let d=netDecode(r.payload,r.variant,r.turn);h=d.h;moves=d.moves;clockHistory=[];selected=-1;pending=[];resetPre();}
 mode='network';human=netClient.seat(r);names=r.hostSeat===1?[r.hostName,r.guestName]:[r.guestName,r.hostName];finished=r.status==='ended'?netResultText(r):'';result=r.status==='ended'?r.outcome:null;clock=netClock(r);
 if(!netEntered){netEntered=true;active=false;view('game');put(netKey,{code:netClient.code});}if(newRound)netTimeoutAt=0;
 if(finished){resetPre();selected=-1;pending=[];netRecord(r);}
 if(opponentMove)tone(cur().v!=='dice'&&check(cur())?880:440,.12);
 if(opponentMove&&!finished&&queued&&cur().t===human){const pm=legal(cur()).find(x=>x[0]===queued[0]&&x[1]===queued[1]&&x[2]===queued[2]);if(pm){pre=pm;setTimeout(()=>{if(netReady()&&pre===pm){resetPre();netMove(pm)}},50);}}
 else if(opponentMove&&!finished&&queued&&cur().t!==human)pre=queued;
 render();netControls();}catch(e){netNotice=e.message;netControls();}
}
async function netSubmit(action,mutate){if(!netClient.connected||!netConnectionReady||netBusy||!netRoom)return;netBusy=true;netNotice='';netControls();const rev=netRoom.rev,seq=netClient.seq;
 try{await netClient.change(rev,action,mutate)}catch(e){if(seq===netClient.seq)netNotice=YuchNetwork.errorText(e)}finally{if(seq===netClient.seq){netBusy=false;netControls();if(pre&&netReady()&&cur().t===human){let pm=legal(cur()).find(x=>x[0]===pre[0]&&x[1]===pre[1]&&x[2]===pre[2]);resetPre();if(pm)setTimeout(()=>netMove(pm),0);else render();}}}}
function netMove(m){if(!netReady()||cur().t!==human)return;const found=legal(cur()).find(x=>JSON.stringify(x)===JSON.stringify(m));if(!found)return;const s=cur(),next=apply(s,found);if(next.v==='dice'&&!next.dice.length&&next.b.includes('K')&&next.b.includes('k')){next.dice=roll();next.diceFaces=next.dice.slice();}netSendPosition([...h,next],[...moves,{m:found,label:notation(s,found)}],'move');}
function netPass(){if(!netReady()||cur().t!==human||cur().v!=='dice'||legal(cur()).length)return;const s=cur(),d=roll(),next={...s,t:-s.t,full:s.full+(s.t===-1?1:0),dice:d,diceFaces:d.slice(),ep:-1};netSendPosition([...h,next],[...moves,{m:[],label:'Пропуск'}],'pass');}
function netSendPosition(hist,ms,action){const s=cur(),next=hist.at(-1),r=netRoom,c=netClock(r);if(c&&c[ck(s.t)]<=0){netTimeout();return;}if(c&&next.t!==s.t)c[ck(s.t)]+=r.incMs;const [outcome,reason]=netTerminal(hist),payload=netEncode(hist,ms);if(payload.length>900000){netNotice='Слишком длинная партия. Предложите ничью.';netControls();return;}selected=-1;pending=[];resetPre();render();netSubmit(action,old=>({...old,payload,turn:next.t,turnAt:netClient.serverTime(),whiteMs:Math.round(c?.w||0),blackMs:Math.round(c?.b||0),outcome,reason,status:outcome===2?'playing':'ended',drawBy:'',rematchBy:''}));}
function netEnd(old,outcome,reason){const c=netClock(old);return {...old,status:'ended',outcome,reason,drawBy:'',rematchBy:'',whiteMs:Math.round(c?.w||0),blackMs:Math.round(c?.b||0)};}
function netTimeout(){if(!netReady()||!netRoom.baseMs)return;const c=netClock(netRoom);if(c[ck(netRoom.turn)]>0||Date.now()-netTimeoutAt<1500)return;netTimeoutAt=Date.now();const winner=-netRoom.turn,s=cur(),pieces=s.b.filter(p=>side(p)===winner&&p.toLowerCase()!=='k'),other=s.b.filter(p=>side(p)===-winner&&p.toLowerCase()!=='k'),draw=s.v!=='dice'&&s.v!=='crazy'&&(!pieces.length||(!other.length&&insufficient(s)));netSubmit('timeout',old=>netEnd(old,draw?0:winner,'time'));}
function netTick(){if(!netRoom||!active||finished)return !!finished;clock=netClock(netRoom);if(clock&&clock[ck(netRoom.turn)]<=0){netTimeout();return true;}return false;}
function netDraw(){if(!netReady())return;if(netRoom.drawBy&&netRoom.drawBy!==netClient.uid)netSubmit('draw-accept',r=>netEnd(r,0,'agreed'));else if(!netRoom.drawBy)netSubmit('draw-offer',r=>({...r,drawBy:netClient.uid}));}
function netClaim(){if(netReady()&&cur().t===human&&netCanClaim())netSubmit('draw-claim',r=>netEnd(r,0,'claim'));}
function netResign(){if(netReady()&&confirm('Сдаться?'))netSubmit('resign',r=>netEnd(r,-human,'resign'));}
function netAgain(){if(!netRoom||netRoom.status!=='ended'||netBusy||!netConnectionReady)return;if(!netRoom.rematchBy)netSubmit('rematch-offer',r=>({...r,rematchBy:netClient.uid}));else if(netRoom.rematchBy!==netClient.uid){const s=initial(netRoom.variant);netSubmit('rematch',r=>({...r,round:r.round+1,hostSeat:-r.hostSeat,status:'playing',outcome:2,reason:'',payload:netEncode([s],[]),turn:s.t,turnAt:netClient.serverTime(),whiteMs:r.baseMs,blackMs:r.baseMs,drawBy:'',rematchBy:''}));}}
function netExit(){if(netRoom?.status==='playing'&&!confirm('Выйти в меню? Часы продолжат идти. Вернуться можно по коду.'))return;netBack();}
setInterval(()=>{if(netRoom?.status==='waiting'&&netClient.now()-netRoom.createdAt>=YuchNetwork.TTL){netClient.close();netRoom=null;netClear();netLobby?.setScreen('choice');netLobby?.setError('Код устарел. Создайте новую игру.');}},1000);
$('networkMode').onclick=netOpenLobby;$('claimNet').onclick=netClaim;
