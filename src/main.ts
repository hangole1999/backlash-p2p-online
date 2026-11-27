import {closeSharePanel,openLinkShare} from './share.ts';
import { playerName as identityPlayerName, selfPlayerName } from './player-identity.ts';
import './vendor/ui-controls/custom-select.css';
import './custom-select-theme.css';
import {installSelectControls} from './vendor/ui-controls/custom-select.mjs';
import './style.css';
import './view/panels.css';
import './view/attribution.css';
import {initI18n,t,put,getLocale,onLanguageChange,colorName,playerName as seatLabel,type Key} from './i18n/index.ts';
import {Arena,type MenuPage} from './view/arena.ts';
import {createGame,stepGame,secondsDisplay,type Game,type Mode,type Stage} from './sim/game.ts';
import {BacklashAudio} from './audio.ts';
import {RoomChat} from './chat/view.ts';
import {installTouchPad} from './view/touch.ts';
import {installShell} from './view/shell.ts';
import {canPauseRound,canResumeRound} from './view/pause.ts';
import {SnapshotBuffer} from './net/protocol.ts';
import {Session} from './net/session.ts';
import {readInvite,isRoomCode,resultFacts} from './share-context.ts';
installSelectControls({theme:'backlash'});
initI18n();
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
const snapshots=new SnapshotBuffer();
const audio=new BacklashAudio(),pressed=new Set<string>(),pointers=new Map<number,number>();
let state=createGame(),previous:Game=structuredClone(state),screen:'home'|'game'='home',paused=false,remotePaused=false,network:Session|null=null,opening=false,loaded=false,round=String(crypto.randomUUID()),last=performance.now(),accumulator=0,sendCredit=0,hudCredit=0,lastHit=0,lastResultTrack=false;
let resultButtons='';let movementArmed=true;let releaseTouch=()=>{};
let menuPage:MenuPage='title',menuMode:Mode='solo',p1=0,p2=1,selection=0;const colorOrder=[0,2,3,1];
const chat=new RoomChat(()=>clearInput(),()=>screen==='game');
let arena:Arena|null=null;try{arena=new Arena($('#arena'));void arena.ready.then(()=>{loaded=true;document.body.dataset.loaded='true';$('#loading').hidden=true;showMenu('title');prefillInvite();}).catch(error=>{console.error('Backlash asset loading failed',error);put($('#loading'),'load.failed');});}catch{put($('#loading'),'load.webgl');}
const modalOpen=()=>!!document.querySelector('dialog[open]');
function clearInput(){releaseTouch();pressed.clear();pointers.clear();movementArmed=true;network?.sendInput(0,true);}
function closeDialogs(){closeSharePanel();for(const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]'))d.close();}
function showMenu(page:MenuPage,turn=0){menuPage=page;document.body.dataset.menu=page;$('#online-button').hidden=page!=='title';arena?.setMenu(page,selection,turn);$('#menu-controls').replaceChildren();if(!loaded)return;

 for(const spot of arena!.hotspots()){const b=document.createElement('button');b.type='button';b.setAttribute('aria-label',t(MENU_LABELS[spot.name]));b.title=t(MENU_LABELS[spot.name]);b.dataset.node=spot.name;Object.assign(b.style,{left:spot.left+'%',top:spot.top+'%',width:spot.width+'%',height:spot.height+'%'});b.onmouseenter=()=>{arena?.hover(spot.name);audio.effect('select');};b.onmouseleave=()=>arena?.hover(null);b.onfocus=()=>arena?.hover(spot.name);b.onblur=()=>arena?.hover(null);b.onclick=()=>menuAction(spot.name);$('#menu-controls').append(b);}
 refreshMenuCopy();
}
const MENU_LABELS:Record<string,Key>={'1pgame':'menu.solo','2pgame':'menu.local',left:'menu.previous',right:'menu.next',ok:'menu.confirm',back:'menu.back',factory:'stage.foundry',casino:'stage.orbit',image_factory:'stage.foundry',image_casino:'stage.orbit',warning:'menu.duplicate'};
function refreshMenuCopy(){
 for(const b of document.querySelectorAll<HTMLButtonElement>('#menu-controls button')){const text=t(MENU_LABELS[b.dataset.node!]);b.setAttribute('aria-label',text);b.title=text;}
 if(!loaded)return;
 if(menuPage==='title')put($('#menu-status'),'menu.chooseMode');
 else if(menuPage==='stage')put($('#menu-status'),'menu.chooseStage');
 else if(menuPage==='warning')put($('#menu-status'),'menu.duplicate');
 else put($('#menu-status'),'menu.machine',{player:playerName(menuPage==='machine1'?0:1,false),color:colorName(selection)});
}
function menuAction(name:string){if(arena?.menuTurning)return;if(name!=='warning')audio.effect(name==='ok'&&menuPage==='machine2'&&selection===p1?'cancel':'confirm');if(name==='1pgame'||name==='2pgame'){menuMode=name==='1pgame'?'solo':'local';p1=0;p2=1;selection=0;showMenu('machine1');}
 else if(name==='left'||name==='right'){const d=name==='left'?1:-1;selection=colorOrder[(colorOrder.indexOf(selection)+d+4)%4];showMenu(menuPage,d);}
 else if(name==='warning')showMenu('machine2');
 else if(name==='ok'){if(menuPage==='machine1'){p1=selection;if(menuMode==='solo')showMenu('stage');else{selection=p2;showMenu('machine2');}}else if(selection===p1){showMenu('warning');}else{p2=selection;showMenu('stage');}}
 else if(name==='back'){if(menuPage==='machine1')showMenu('title');else if(menuPage==='machine2'){selection=p1;showMenu('machine1');}else{selection=menuMode==='solo'?p1:p2;showMenu(menuMode==='solo'?'machine1':'machine2');}}
 else if(['factory','image_factory','casino','image_casino'].includes(name)){($('#stage')as HTMLSelectElement).value=name.includes('factory')?'foundry':'orbit';start(menuMode);}
}
function input(slot:number){if(chat.typing||modalOpen()||paused||remotePaused||network?.remoteHidden||network&&network.status!=='connected')return 0;let bits=0;const keys=slot===1?['KeyS','KeyX','KeyZ','KeyC']:['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];keys.forEach((k,i)=>{if(pressed.has(k))bits|=1<<i;});if(slot===1&&pressed.has('KeyD'))bits|=1;if(slot===0){if(state.mode!=='local')['KeyW','KeyS','KeyA','KeyD'].forEach((k,i)=>{if(pressed.has(k))bits|=1<<i;});for(const b of pointers.values())bits|=b;}if(slot===1||network?.role==='guest')bits=((bits&1)<<1)|((bits&2)>>1)|((bits&4)<<1)|((bits&8)>>1);return bits;}
function pauseToggle(){if(!canPauseRound(screen,state.phase,network?.role)||network&&network.status!=='connected')return;paused=!paused;clearInput();$('#pause').textContent=paused?t('nav.resume'):t('nav.pause');if(paused)audio.suspend();else audio.resume();renderHud();}
window.addEventListener('keydown',e=>{if(e.defaultPrevented||(e.target as HTMLElement)?.closest('[role=combobox],[role=listbox],[role=option]')||modalOpen()||screen!=='game'||['INPUT','SELECT','TEXTAREA'].includes((e.target as HTMLElement)?.tagName))return;if(e.code==='KeyR'){if(!e.repeat&&network?.role!=='guest'){audio.effect('confirm');start(state.mode);}e.preventDefault();return;}if(e.code==='Escape'){e.preventDefault();if(!e.repeat)pauseToggle();return;}if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD','KeyZ','KeyX','KeyC'].includes(e.code)){e.preventDefault();pressed.add(e.code);network?.sendInput(input(0));}});
document.addEventListener('focusin',e=>{if((e.target as HTMLElement)?.closest('[role=combobox],[role=listbox],[role=option]'))clearInput();});
window.addEventListener('keyup',e=>{pressed.delete(e.code);movementArmed=true;network?.sendInput(input(0),true);});window.addEventListener('blur',clearInput);
document.addEventListener('visibilitychange',()=>{clearInput();/* Both players announce a trip to another app (0.17.0), so the other side waits. */if(network)network.sendVisibility(document.hidden||screen==='game'&&modalOpen());if(document.hidden){audio.suspend();if(canPauseRound(screen,state.phase,network?.role)){paused=true;$('#pause').textContent=t('nav.resume');network?.sendState(state,round,true);}}else{if(screen==='home')audio.resume();if(network&&network.status!=='lost'&&network.status!=='closed')keepAwake(true);}});
releaseTouch=installTouchPad($('#touch'),(id,bits)=>{if(bits)pointers.set(id,bits);else{pointers.delete(id);movementArmed=true;}network?.sendInput(input(0),bits===0);},()=>screen==='game'&&state.phase!=='result'&&!chat.isOpen&&!modalOpen()&&!paused&&!remotePaused);
$('#touch-toggle').addEventListener('change',clearInput);window.addEventListener('resize',clearInput);
$('#sound').onclick=()=>{$('#sound').textContent=audio.toggle()?t('nav.soundOn'):t('nav.soundOff');$('#sound').setAttribute('aria-pressed',String(audio.on));$('#sound').setAttribute('aria-label',audio.on?t('nav.disableSound'):t('nav.enableSound'));$('#sound').title=t(audio.on?'nav.disableSound':'nav.enableSound');};
function openDialog(name:string){chat.close(false);if(name!=='#options')($('#options')as HTMLDialogElement).close();clearInput();if(screen==='game'&&state.phase!=='result'){if(network?.role==='guest')network.sendVisibility(true);else{paused=true;$('#pause').textContent=t('nav.resume');}}($(name)as HTMLDialogElement).showModal();}
$('#touch-restart').onclick=()=>{if(screen!=='game'||network)return;audio.effect('confirm');start(state.mode);};
for(const[b,d]of [['#help-button','#help'],['#help-in-options','#help'],['#about-button','#about'],['#original-credits','#about'],['#online-button','#online']])$(b).onclick=()=>openDialog(d);
for(const id of ['#language-button','#lobby-language-button'])$(id).onclick=()=>{openDialog('#options');$('#language').focus();};
installShell(()=>openDialog('#options'),()=>network?.role==='host'&&network.status==='waiting'?network.code:null);
for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>{if(network?.role==='guest')network.sendVisibility(document.hidden||screen==='game'&&modalOpen());});
function start(mode:Mode){if(!arena||!loaded||mode==='online'&&network?.role==='host'&&!network.canStart)return;chat.close(false);screen='game';closeDialogs();if(mode!=='online'){network?.close();network=null;}const stage=mode==='online'&&network?network.stage:($('#stage')as HTMLSelectElement).value as Stage;if(mode==='online'&&network?.role==='host'){p1=network.localColor;p2=network.remoteColor;}arena.resetRound();snapshots.reset();state=createGame(mode,crypto.getRandomValues(new Uint32Array(1))[0],stage,false,[p1,p2===p1?(p1===1?0:1):p2]);previous=structuredClone(state);screen='game';$('#online-button').hidden=true;$('#result-controls').replaceChildren();resultButtons='';paused=false;remotePaused=false;round=crypto.randomUUID();accumulator=0;lastHit=0;lastResultTrack=false;movementArmed=true;clearInput();document.body.dataset.screen='game';$('#hud').hidden=false;$('#game-tools').hidden=false;$('#round-panel').hidden=true;$('#pause').hidden=network?.role==='guest';$('#pause').textContent=t('nav.pause');$('#arena').focus();audio.track('game',true);audio.resume();if(mode==='online'&&network?.role==='host')network.beginRound(state,round,paused);renderHud();}
function home(){chat.bind(null);closeDialogs();network?.close();network=null;opening=false;screen='home';$('#resume-game').hidden=true;$('#online-button').hidden=false;$('#result-controls').replaceChildren();resultButtons='';paused=false;clearInput();document.body.dataset.screen='home';$('#leave-game').hidden=true;for(const s of ['#hud','#game-tools','#round-panel','#announcement','#copy-invite'])$(s).hidden=true;$('#host').textContent=t('room.create');$('#host').removeAttribute('disabled');$('#join-form button').removeAttribute('disabled');resetOnlineUI();audio.resume();audio.track('menu');selection=0;showMenu('title');}
const exitWithSound=()=>{audio.effect('confirm');home();};$('#menu').onclick=exitWithSound;$('#leave-game').onclick=exitWithSound;$('#pause').onclick=pauseToggle;
$('#resume-game').onclick=()=>{if(!resumeAvailable())return;pauseToggle();$('#arena').focus({preventScroll:true});};
function resumeAvailable(){return canResumeRound({screen,phase:state.phase,role:network?.role,paused,connected:!network||network.status==='connected',synced:!network||network.roundSynced,remotePaused,remoteHidden:!!network?.remoteHidden,blocked:document.hidden||modalOpen()||chat.isOpen});}
/** Touch players who are knocked out in solo cannot press R; give them the same restart. */
function syncTouchRestart(){$('#touch-restart').hidden=!(document.body.dataset.touch==='true'&&screen==='game'&&!network&&state.mode==='solo'&&state.phase!=='result'&&!state.pods[0]?.alive);}
function renderHud(){syncTouchRestart();$('#mobile-clock').textContent=t('time',{n:secondsDisplay(state)});const mobileSlot=network?.role==='guest'?1:0;$('#mobile-player').textContent=playerName(mobileSlot,state.mode==='solo')+' · '+colorName(state.colors[mobileSlot])+(state.pods[mobileSlot].alive?'':' · '+t('lost'));$('#pause').title=t(paused?'nav.resume':'nav.pause');$('#leave-game').hidden=false;document.body.dataset.phase=state.phase;const my=network?.role==='guest'?1:0,names=state.pods.map(p=>playerName(p.id,state.mode==='solo'));$('#clock').textContent=t('time',{n:secondsDisplay(state)});$('#roster').textContent=state.pods.map(p=>`${names[p.id]} ${colorName(state.colors[p.id])} ${p.alive?'':t('lost')}`).join(' · ');$('#hint').textContent=state.mode==='local'?t('hint.local'):t('hint.single',{player:names[my],color:colorName(state.colors[my]),restart:t(network?.role==='guest'?'hint.hostRestart':'hint.restart')});
 const resume=resumeAvailable();$('#resume-game').hidden=!resume;const stopped=paused||remotePaused||network?.remoteHidden||!!network&&!network.roundSynced;document.body.dataset.paused=String(!!stopped);$('#announcement').hidden=resume||!stopped&&(!network||network.status==='connected');$('#announcement').textContent=network&&network.status==='lost'?network.reason:network&&network.status==='recovering'?t('room.recovering'):network&&!network.roundSynced?t('room.waitRound'):network?.remoteHidden?t('room.waitReturn'):stopped?t('nav.paused'):'';
 const tied=state.ranks.filter(r=>r===1).length>1,results=state.phase==='result'&&state.resultTick>=(tied?135:195),end=state.resultTick>=(tied?225:285);$('#menu').hidden=state.phase==='result'&&end;$('#round-panel').hidden=!results;if(results){$('#result-title').textContent=t('result.title',{player:names[my],rank:state.ranks[my]});$('#ranking').textContent=state.pods.slice().sort((a,b)=>state.ranks[a.id]-state.ranks[b.id]||a.id-b.id).map(p=>`${state.ranks[p.id]} ${names[p.id]} ${colorName(state.colors[p.id]).toUpperCase()}`).join(' / ');}
 $('#pause').hidden=state.phase==='result'||network?.role==='guest';
 const buttonKey=state.phase==='result'&&end?'end:'+network?.role:'';if(buttonKey!==resultButtons||(buttonKey&&!$('#result-controls').childElementCount)){resultButtons=buttonKey;$('#result-controls').replaceChildren();if(buttonKey&&arena)for(const spot of arena.resultHotspots()){if(spot.name==='2D_restart'&&network?.role==='guest')continue;const b=document.createElement('button');b.type='button';b.dataset.action=spot.name;b.setAttribute('aria-label',t(spot.name==='2D_restart'?'nav.restart':'nav.exit'));Object.assign(b.style,{left:spot.left+'%',top:spot.top+'%',width:spot.width+'%',height:spot.height+'%'});b.onmouseenter=b.onfocus=()=>{arena?.hoverResult(spot.name);audio.effect('select');};b.onmouseleave=b.onblur=()=>arena?.hoverResult(null);b.onclick=()=>{audio.effect('confirm');if(spot.name==='2D_restart'){if(!network||network.canStart)start(state.mode);}else home();};$('#result-controls').append(b);}}
 for(const b of document.querySelectorAll<HTMLButtonElement>('#result-controls button')){const restart=b.dataset.action==='2D_restart';b.setAttribute('aria-label',t(restart?'nav.restart':'nav.exit'));if(restart)b.disabled=!!network&&!network.canStart;}
}
function syncAudio(){
 const stopped=paused||remotePaused||!!network?.remoteHidden||!!network&&network.status!=='connected';
 if(stopped||document.hidden){audio.suspend();return;}audio.resume();
 if(state.phase==='play'&&movementArmed){const moving=network?.role==='guest'?state.pods[1].alive&&input(0):state.pods[0].alive&&input(0)||state.mode==='local'&&state.pods[1].alive&&input(1);if(moving){audio.effect('move');movementArmed=false;}}
 if(state.hits>lastHit){audio.effect('clash');lastHit=state.hits;}if(state.phase==='result'&&state.resultTick>=105&&!lastResultTrack){lastResultTrack=true;const winner=state.ranks.indexOf(1);audio.track(winner===0||(winner===1&&state.mode!=='solo')?'win':'lose');}
}
function lobbyUI(){const n=network;if(!n)return;const connected=n.status==='connected';$('#host').textContent=connected?t('room.start'):n.status==='lost'?t('room.new'):t('room.create');$('#host').toggleAttribute('disabled',n.status==='lost'?false:!n.canStart);$('#host').hidden=n.role==='guest'||n.status==='waiting'&&!!n.code||n.status==='connecting';$('#ready-online').hidden=n.role!=='guest'||!connected;$('#ready-online').textContent=n.ready?t('room.unready'):t('room.ready');$('#ready-online').toggleAttribute('disabled',n.localColor===n.remoteColor);($('#online-color')as HTMLSelectElement).value=String(n.localColor);$('#online-color').toggleAttribute('disabled',!!n.activeRound);($('#stage')as HTMLSelectElement).value=n.stage;$('#stage').toggleAttribute('disabled',n.role==='guest'||!!n.activeRound);$('#join-form').hidden=n.status!=='lost';$('#copy-invite').hidden=!(n.role==='host'&&n.status==='waiting'&&!!n.code);
 $('#online').dataset.color=String(n.localColor);$('#room-code-panel').hidden=!(n.role==='host'&&n.status==='waiting'&&!!n.code);if($('#room-code').textContent!==n.code)put($('#copy-room'),'room.copy');$('#room-code').textContent=n.code;
 const text={waiting:n.code?t('room.waiting'):n.role==='host'?t('room.creating'):t('room.joining'),connecting:t('room.connecting'),connected:n.localColor===n.remoteColor?t('menu.duplicate'):n.role==='host'?(n.remoteReady?t('room.allReady'):t('room.waitReady')):(n.ready?t('room.waitHost'):t('room.chooseReady')),recovering:t('room.recovering'),lost:n.reason,closed:t('room.closed')};$('#status').textContent=n.status!=='lost'&&n.status!=='closed'&&(n.remoteAway||n.remoteHidden&&n.status!=='waiting')?t('room.away'):text[n.status];$('#net-quality').hidden=screen!=='game'||n.status==='connected'&&(n.rtt===null||n.rtt<180);$('#net-quality').textContent=n.status==='recovering'?t('room.check'):n.status==='lost'?t('room.disconnected'):t('room.delay');$('#net-quality').title=n.rtt===null?'':t('room.rtt',{n:n.rtt});}
function resetOnlineUI(){put($('#status'),'room.instructions');opening=false;$('#host').hidden=false;$('#host').textContent=t('room.create');$('#host').removeAttribute('disabled');$('#join-form').hidden=false;$('#join-form button').removeAttribute('disabled');$('#ready-online').hidden=true;$('#copy-invite').hidden=true;$('#stage').removeAttribute('disabled');$('#online-color').removeAttribute('disabled');$('#net-quality').hidden=true;$('#room-code-panel').hidden=true;put($('#copy-room'),'room.copy');}
async function online(code?:string){if(opening||!loaded)return;closeSharePanel();opening=true;$('#online').removeAttribute('data-invite');network?.close();const current=network=new Session(code?'guest':'host');chat.bind(current);current.sendVisibility(document.hidden);if(!code)current.configure(Number(($('#online-color')as HTMLSelectElement).value),($('#stage')as HTMLSelectElement).value as Stage);$('#host').setAttribute('disabled','');$('#join-form button').setAttribute('disabled','');
 current.onStatus=()=>{if(network!==current)return;keepAwake(current.status!=='lost'&&current.status!=='closed');if(current.status!=='waiting')closeSharePanel();lobbyUI();if(screen==='game')renderHud();};current.onLobby=()=>{if(network===current)lobbyUI();};
 current.onState=(next,stop,incomingRound,seq)=>{if(network!==current)return;const freshRound=round!==incomingRound;if(freshRound)closeSharePanel();if(screen==='home')start('online');else if(freshRound){lastHit=0;lastResultTrack=false;paused=false;clearInput();audio.effect('confirm');audio.track('game',true);audio.resume();}if(freshRound){arena?.resetRound();snapshots.reset();}round=incomingRound;previous=structuredClone(freshRound?next:state);state=next;snapshots.push(next,incomingRound,seq,performance.now());remotePaused=stop;renderHud();};
 lobbyUI();try{await current.open(code);}catch{if(network===current){lobbyUI();$('#join-form button').removeAttribute('disabled');}}finally{if(network===current)opening=false;}}
$('#ready-online').onclick=()=>network?.setReady(!network.ready);
$('#online-color').onchange=()=>{$('#online').dataset.color=($('#online-color')as HTMLSelectElement).value;network?.configure(Number(($('#online-color')as HTMLSelectElement).value));};
$('#stage').onchange=()=>{if(network?.role==='host')network.configure(network.localColor,($('#stage')as HTMLSelectElement).value as Stage);};
$('#online').addEventListener('close',()=>{if(screen==='home'){chat.bind(null);network?.close();network=null;resetOnlineUI();put($('#status'),'room.instructions');}});
$('#host').onclick=()=>{if(network?.role==='host'&&network.status==='connected')start('online');else void online();};$('#join-form').onsubmit=e=>{e.preventDefault();const code=($('#code')as HTMLInputElement).value.trim().toUpperCase();if(!isRoomCode(code)){put($('#status'),'net.code');$('#code').focus();return;}void online(code);};
function prefillInvite(){if(screen!=='home'||network||opening||!loaded)return;const invite=readInvite(location.search,location.hash);($('#code')as HTMLInputElement).value=invite.kind==='invite'?invite.code:'';$('#online').toggleAttribute('data-invite',invite.kind==='invite');if(invite.kind!=='none'){if(!($('#online')as HTMLDialogElement).open)openDialog('#online');put($('#status'),invite.kind==='invite'?'room.inviteCheck':'room.invalidInvite');}}
window.addEventListener('hashchange',prefillInvite);window.addEventListener('popstate',prefillInvite);
function share(kind:'home'|'invite'|'result'){
 chat.close(false);($('#options')as HTMLDialogElement).close();
 const target=kind==='invite'&&network?.role==='host'&&network.status==='waiting'&&isRoomCode(network.code)?network.code:undefined;
 if(kind==='invite'&&!target)return;
 const facts=kind==='result'?resultFacts(state,network?.role==='guest'?1:0):null;
 if(kind==='result'&&!facts)return;
 clearInput();
 if(screen==='game'&&state.phase!=='result'){
  if(network?.role==='guest')network.sendVisibility(true);
  else{paused=true;$('#pause').textContent=t('nav.resume');}
 }
 openLinkShare(target,facts?`Backlash · #${facts.rank}`:'Backlash');
}
$('#share-home').onclick=()=>share('home');$('#copy-invite').onclick=()=>share('invite');$('#share-result').onclick=()=>share('result');
function frame(now:number){const elapsed=Math.min((now-last)/1000,.15);last=now;sendCredit+=elapsed;hudCredit+=elapsed;accumulator+=elapsed;if(screen==='home'){arena?.renderMenu(now);accumulator=0;}else{const connected=!network||network.status==='connected';const sending=network&&(network.status==='connected'||network.status==='recovering');if(network?.role==='guest'){accumulator=0;if(sendCredit>=1/30){network.sendInput(input(0));sendCredit=0;}}else if(!paused&&!network?.remoteHidden&&connected&&(!network||network.roundSynced)){let steps=0;while(accumulator>=1/30&&steps++<5){previous=structuredClone(state);stepGame(state,[input(0),network?network.remoteInput:input(1)]);accumulator-=1/30;}}else accumulator=0;if(network?.role==='host'&&sending&&sendCredit>=.05){network.sendState(state,round,paused||!!network.remoteHidden);sendCredit=0;}syncAudio();const frozen=paused||remotePaused||!!network?.remoteHidden||!connected||!!network&&!network.roundSynced;const view=network?.role==='guest'?snapshots.sample(now,frozen):null;arena?.render(view?.state??state,view?.alpha??(frozen?1:Math.min(1,accumulator*30)),network?.role==='guest'?1:0,view?.previous??previous);if(hudCredit>=.1){renderHud();hudCredit=0;}}requestAnimationFrame(frame);}requestAnimationFrame(frame);
/** Keep the screen on while in a room, so a phone waiting for a friend does not sleep (0.17.0). The browser drops it when hidden. */
type ScreenLock={release():Promise<void>;addEventListener(type:'release',fn:()=>void):void};let wakeLock:ScreenLock|null=null,wakeWanted=false;
function keepAwake(on:boolean){wakeWanted=on;const api=(navigator as Navigator&{wakeLock?:{request(type:'screen'):Promise<ScreenLock>}}).wakeLock;
 if(on&&!wakeLock&&!document.hidden&&api)api.request('screen').then(lock=>{if(!wakeWanted){void lock.release().catch(()=>{});return;}wakeLock=lock;lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null;});}).catch(()=>{});
 else if(!on&&wakeLock){const lock=wakeLock;wakeLock=null;void lock.release().catch(()=>{});}}
window.addEventListener('resize',()=>{if(screen==='home'&&loaded)showMenu(menuPage);});window.addEventListener('pagehide',e=>{if(e.persisted)return;closeSharePanel();network?.close();arena?.destroy();audio.destroy();});window.addEventListener('pageshow',e=>{if(e.persisted)network?.resume();});window.addEventListener('online',()=>network?.resume());



function playerName(index:number,solo:boolean){const label=seatLabel(index,solo);if(index>(solo?0:1))return label;return network?identityPlayerName(label,index===0?'host':'guest'):index===0?selfPlayerName(label):identityPlayerName(label);}
