import { acceptPlayerIdentities, clearPlayerIdentities, identitySignalBase, playerNickname, hasPlayerAccount } from '../player-identity.ts';
import {t,UiError,type Key} from '../i18n/index.ts';
import {normalizeChatText,validChatMessage,chatRequest,type ChatMessage,type ChatResult} from '../chat/protocol.ts';
import type {Game,Stage} from '../sim/game.ts';
import {isRoomCode} from '../share-context.ts';
import {WIRE,CONTROL,FRAMES,parsePacket,roundId,sequence,color,stage,networkState,RemoteInput} from './protocol.ts';
export const SIGNAL = import.meta.env.VITE_SIGNAL_URL || location.origin+'/signal';
/** How long a dropped room connection or a player in another app may take to come back (0.17.0). */
export const RECONNECT_GRACE_MS=180000;
export type NetStatus='waiting'|'connecting'|'connected'|'recovering'|'lost'|'closed';
export class Session {
 readonly role:'host'|'guest';code='';status:NetStatus='waiting';private reasonKey:Key|null=null;get reason(){return this.reasonKey?t(this.reasonKey):'';}remoteHidden=false;remoteReady=false;ready=false;
 localColor:number;remoteColor:number;stage:Stage='foundry';rtt:number|null=null;roundSynced=false;
 onChat:(m:ChatMessage)=>void=()=>{};onChatResult:(r:ChatResult)=>void=()=>{};onChatState:()=>void=()=>{};
 private chatServer=false;private chatPeer=false;private chatSequence=0;private chatPending:{request:number;at:number}|null=null;
 get canChat(){return !this.dead&&this.chatServer&&this.chatPeer&&this.ws?.readyState===WebSocket.OPEN&&(this.status==='connected'||this.status==='recovering');}
 onStatus:(s:NetStatus)=>void=()=>{};onLobby:()=>void=()=>{};onState:(g:Game,paused:boolean,round:string,seq:number)=>void=()=>{};
 private ws:WebSocket|null=null;private pc:RTCPeerConnection|null=null;private control:RTCDataChannel|null=null;private frames:RTCDataChannel|null=null;
 private abort=new AbortController();private timer:ReturnType<typeof setInterval>|null=null;private deadline=0;private dead=false;private hello=false;private sentHello=false;private signalChain=Promise.resolve();
 private candidates:(RTCIceCandidateInit|null)[]=[];private localCandidates:(RTCIceCandidateInit|null)[]=[];private sentSDP=false;
 private announced=false;private lastButtons=0;private round='';private seq=0;private inputSeq=0;private stateSeq=-1;private inputState=new RemoteInput();private revision=0;private hostRevision=0;
 private lastPacket=0;private lastFrame=0;private disconnectAt=0;private blockedAt=0;private hidden=false;private paused=false;private receivedPause=false;private lastPhase='';
 private ping=0;private pingAt=0;private rate={control:{at:0,count:0},frames:{at:0,count:0}};
 /** Room credential kept in memory only, to resume the same seat after the socket drops. */
 private token='';private lostSince=0;private reconnectTries=0;private refusals=0;private reconnectTimer:ReturnType<typeof setTimeout>|null=null;
 /** The other player's room connection dropped (server notice); wait instead of timing out. */
 remoteAway=false;
 constructor(role:'host'|'guest'){this.role=role;this.localColor=role==='host'?0:1;this.remoteColor=role==='host'?1:0;}
 get remoteInput(){return this.inputState.value(performance.now());}get remoteAt(){return this.inputState.at;}
 get canStart(){return this.role==='host'&&this.status==='connected'&&!this.remoteHidden&&this.remoteReady&&this.localColor!==this.remoteColor;}
 get activeRound(){return this.round;}
 private set(status:NetStatus){if(this.status===status)return;this.status=status;this.onStatus(status);this.onChatState();}
 private fail(reason:Key){if(this.dead)return;this.reasonKey=reason;this.shutdown();this.set('lost');}
 private shutdown(){this.dead=true;if(this.reconnectTimer)clearTimeout(this.reconnectTimer);this.reconnectTimer=null;this.chatServer=false;this.chatPeer=false;this.failPendingChat('unavailable');this.onChatState();this.abort.abort();if(this.timer)clearInterval(this.timer);this.timer=null;this.inputState.reset('');this.roundSynced=false;this.control?.close();this.frames?.close();this.pc?.close();this.ws?.close();this.control=null;this.frames=null;this.pc=null;this.ws=null;}
 close(){if(!this.dead){this.sendControl({t:'bye'});try{if(this.ws?.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({type:'bye'}));}catch{}}this.shutdown();this.set('closed');}
 async open(code?:string){clearPlayerIdentities();
  if(code!==undefined&&!isRoomCode(code))throw new UiError('net.code');
  this.deadline=performance.now()+(code?30000:15000);this.timer=setInterval(()=>this.poll(),1000);
  try{
   const response=await fetch(`${identitySignalBase(SIGNAL)}/rooms${code?`/${code}/join`:''}?v=${WIRE}`,{method:'POST',signal:AbortSignal.any([this.abort.signal,AbortSignal.timeout(12000)])});
   if(this.dead)return;if(!response.ok){const messages:Record<number,Key>={426:'net.refresh',409:'net.busy',410:'net.expired',429:'net.rate'};throw new UiError(messages[response.status]??'net.unavailable');}
   const data=await response.json();if(this.dead)return;
   if(data.role!==this.role||(!code&&!isRoomCode(data.code))||typeof data.token!=='string'||!/^[a-f0-9]{64}$/.test(data.token))throw new UiError('net.response');
   this.code=code??data.code;this.token=data.token;this.openSocket();
   this.onStatus(this.status);
  }catch(error){if(this.dead)return;this.fail(error instanceof UiError?error.key:'net.unavailable');throw error;}
 }
 private openSocket(){
   const ws=new WebSocket(`${identitySignalBase(SIGNAL).replace('http','ws')}/rooms/${this.code}/socket`,['bb-v1',this.token]);this.ws=ws;let opened=false;
   ws.onopen=()=>{if(this.dead||this.ws!==ws)return;opened=true;this.refusals=0;if(this.lostSince){this.lostSince=0;this.reconnectTries=0;}if(this.role==='host'&&!this.pc)this.deadline=0;this.onStatus(this.status);};
   ws.onmessage=e=>{if(this.dead||this.ws!==ws||typeof e.data!=='string'||e.data.length>32768||e.data==='pong')return;let m;try{m=JSON.parse(e.data);}catch{return;}
    if(acceptPlayerIdentities(m)){this.onLobby();return;}
    if(m?.type==='welcome'&&m.role===this.role){this.chatServer=m.chatProtocol===1;this.onChatState();return;}
    if(m?.type==='chat'&&this.chatServer&&validChatMessage(m)){this.onChat(m);if(m.author===this.role&&m.request===this.chatPending?.request){this.chatPending=null;this.onChatResult({request:m.request,ok:true});}return;}
    if(m?.type==='chat-result'&&this.chatServer&&m.ok===false&&m.request===this.chatPending?.request&&['invalid','rate','unavailable'].includes(m.code)){this.chatPending=null;this.onChatResult({request:m.request,ok:false,code:m.code});return;}
    if(m?.type==='left'){this.chatPeer=false;this.onChatState();}
    if(m?.type==='away'){this.remoteAway=true;if(!this.pc&&this.deadline)this.deadline=performance.now()+RECONNECT_GRACE_MS;this.onLobby();return;}
    if(m?.type==='peer'&&this.remoteAway){this.remoteAway=false;if(!this.pc&&this.deadline)this.deadline=performance.now()+(this.role==='guest'?30000:25000);this.onLobby();}
    this.signalChain=this.signalChain.then(async()=>{if(this.dead||this.ws!==ws)return;
     if(m?.type==='peer'&&this.role==='host'&&!this.pc)await this.offer();
     else if(m?.type==='sdp'&&typeof m.sdp==='string'&&m.sdp.length<=30000)await this.description(m.kind,m.sdp);
     else if(m?.type==='ice'&&(m.candidate===null||m.candidate&&typeof m.candidate.candidate==='string'&&m.candidate.candidate.length<=2048)){if(this.pc?.remoteDescription)await this.pc.addIceCandidate(m.candidate??undefined);else if(this.candidates.length<64)this.candidates.push(m.candidate);}
     else if(m?.type==='left'&&this.status!=='connected'&&this.status!=='recovering')this.fail('net.cancelled');
    }).catch(()=>this.fail('net.negotiate'));
   };
   ws.onclose=ws.onerror=(e?:Event)=>{if(this.ws!==ws)return;ws.onclose=ws.onerror=ws.onmessage=ws.onopen=null;this.chatServer=false;this.failPendingChat('unavailable');this.onChatState();if(this.dead)return;
    // The host closing the room (or its expiry) is final; anything else is a drop worth retrying.
    const reason=(e as CloseEvent|undefined)?.reason;if((reason==='Host left'||reason==='Room expired')&&this.status!=='connected'&&this.status!=='recovering'){this.fail('net.roomLost');return;}
    this.lost(opened);};
 }
 /** The room socket dropped (often a phone in another app): reconnect quietly with the same token.
  * A healthy direct link keeps playing meanwhile; the room server keeps the seat for the grace. */
 private lost(opened:boolean){
  const now=performance.now();if(!this.lostSince)this.lostSince=now;if(!opened)this.refusals++;
  const online=typeof navigator==='undefined'||navigator.onLine!==false,direct=this.status==='connected'||this.status==='recovering';
  if(now-this.lostSince>RECONNECT_GRACE_MS||online&&!this.hidden&&this.refusals>=8){if(!direct)this.fail('net.roomLost');return;}
  if(this.reconnectTimer)clearTimeout(this.reconnectTimer);
  this.reconnectTimer=setTimeout(()=>{this.reconnectTimer=null;if(!this.dead)this.openSocket();},Math.min(10000,1000*2**Math.min(this.reconnectTries++,4)));
 }
 /** Page visible again or network back: reconnect the room socket now. */
 resume(){if(this.dead||!this.token||!this.lostSince||this.ws&&this.ws.readyState<=WebSocket.OPEN)return;if(this.reconnectTimer)clearTimeout(this.reconnectTimer);this.reconnectTimer=null;this.reconnectTries=0;this.refusals=0;this.openSocket();}
 private peer(){
  if(this.pc)throw new Error('Peer already exists');
  const pc=this.pc=new RTCPeerConnection({iceServers:[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']}]});this.deadline=performance.now()+25000;this.set('connecting');
  pc.onicecandidate=e=>{if(this.dead||this.pc!==pc)return;const candidate=e.candidate?.toJSON()??null;if(this.sentSDP)this.signal({type:'ice',candidate});else if(this.localCandidates.length<64)this.localCandidates.push(candidate);};
  pc.onconnectionstatechange=()=>{if(this.dead||this.pc!==pc)return;if(pc.connectionState==='failed'||pc.connectionState==='closed')this.fail('net.directLost');else if(pc.connectionState==='disconnected'){this.disconnectAt||=performance.now();this.set('recovering');}else if(pc.connectionState==='connected'){this.disconnectAt=0;this.maybeConnected();}};
  pc.ondatachannel=e=>{if(this.dead||this.pc!==pc){e.channel.close();return;}if(this.role==='guest'&&(e.channel.label===CONTROL||e.channel.label===FRAMES))this.channel(e.channel);else{e.channel.close();this.fail('net.version');}};
  return pc;
 }
 private async localDescription(pc:RTCPeerConnection,kind:'offer'|'answer'){
  await pc.setLocalDescription(kind==='offer'?await pc.createOffer():await pc.createAnswer());if(this.dead||this.pc!==pc)return;
  this.signal({type:'sdp',kind,sdp:pc.localDescription!.sdp});this.sentSDP=true;for(const candidate of this.localCandidates.splice(0))this.signal({type:'ice',candidate});
 }
 private async offer(){const pc=this.peer();this.channel(pc.createDataChannel(CONTROL,{ordered:true}));this.channel(pc.createDataChannel(FRAMES,{ordered:false,maxRetransmits:0}));await this.localDescription(pc,'offer');}
 private async description(kind:string,sdp:string){
  if(this.role==='guest'&&kind==='offer'&&!this.pc){const pc=this.peer();await pc.setRemoteDescription({type:'offer',sdp});if(this.dead)return;for(const c of this.candidates.splice(0))await pc.addIceCandidate(c??undefined);await this.localDescription(pc,'answer');}
  else if(this.role==='host'&&kind==='answer'&&this.pc?.signalingState==='have-local-offer'){const pc=this.pc;await pc.setRemoteDescription({type:'answer',sdp});if(this.dead)return;for(const c of this.candidates.splice(0))await pc.addIceCandidate(c??undefined);}
 }
 private signal(value:unknown){if(this.ws?.readyState!==WebSocket.OPEN){if(!this.announced)this.fail('net.roomLost');return;}try{this.ws.send(JSON.stringify(value));}catch{if(!this.announced)this.fail('net.signal');}}
 private channel(dc:RTCDataChannel){
  const reliable=dc.label===CONTROL;if(dc.ordered!==reliable||dc.maxRetransmits!==(reliable?null:0)){dc.close();this.fail('net.version');return;}if(reliable?this.control:this.frames){dc.close();this.fail('net.channel');return;}if(reliable)this.control=dc;else this.frames=dc;
  dc.onopen=()=>{if(this.dead)return;if(reliable&&!this.sentHello){this.sentHello=true;this.sendControl({t:'hello',rules:3,chat:1});}this.maybeConnected();};
  dc.onclose=dc.onerror=()=>{if(!this.dead)this.fail('net.peerLost');};
  dc.onmessage=e=>{if(this.dead)return;
   const now=performance.now(),rate=this.rate[reliable?'control':'frames'];if(now-rate.at>=1000){rate.at=now;rate.count=0;}if(++rate.count>(reliable?60:120)){this.fail('net.traffic');return;}
   const m=parsePacket(e.data);if(m)this.receive(m,reliable,now);
  };
 }
 private maybeConnected(){if(this.dead||!this.hello||this.control?.readyState!=='open'||this.frames?.readyState!=='open'||this.pc?.connectionState==='disconnected')return;const first=!this.announced;if(first){this.announced=true;this.lastPacket=performance.now();this.lastFrame=this.lastPacket;this.sendLobby();this.sendVisibility(this.hidden);}if(!this.round||this.roundSynced)this.deadline=0;this.set('connected');}
 private receive(m:Record<string,unknown>,reliable:boolean,now:number){
  if(m.t==='hello'&&reliable){if(m.rules!==3){this.fail('net.version');return;}if(this.hello)return;this.chatPeer=m.chat===1;this.onChatState();this.hello=true;this.maybeConnected();return;}
  if(!this.hello)return;
  let accepted=false;
  if(m.t==='lobby'&&reliable&&color(m.color)&&typeof m.ready==='boolean'&&sequence(m.revision)){
   if(this.round)return;
   if(this.role==='guest'&&stage(m.stage)&&m.revision>=this.hostRevision){const changed=m.revision!==this.hostRevision;this.hostRevision=m.revision;this.stage=m.stage;this.remoteColor=m.color;if(changed||this.localColor===this.remoteColor)this.ready=false;this.sendLobby();accepted=true;}
   else if(this.role==='host'&&m.revision===this.revision){this.remoteColor=m.color;this.remoteReady=m.ready&&this.localColor!==m.color;accepted=true;}
   if(accepted)this.onLobby();
  }else if(m.t==='presence'&&reliable&&typeof m.hidden==='boolean'){this.remoteHidden=m.hidden;if(m.hidden)this.inputState.buttons=0;accepted=true;this.onLobby();}
  else if(m.t==='begin'&&reliable&&this.role==='guest'&&roundId(m.round)&&sequence(m.seq)&&networkState(m.state)&&typeof m.paused==='boolean'){
   if(m.seq<=this.stateSeq||!this.ready||m.state.phase!=='ready'||m.state.tick!==0||m.state.colors[0]!==this.remoteColor||m.state.colors[1]!==this.localColor||m.state.stage!==this.stage)return;this.round=m.round;this.stateSeq=m.seq;this.inputSeq=0;this.roundSynced=true;this.lastFrame=now;this.receivedPause=m.paused;this.onState(m.state,m.paused,m.round,m.seq);this.sendControl({t:'ack',round:m.round});accepted=true;
  }else if(m.t==='ack'&&reliable&&this.role==='host'&&!this.roundSynced&&m.round===this.round){this.roundSynced=true;this.deadline=0;this.lastFrame=now;accepted=true;this.onLobby();}
  else if(m.t==='input'&&this.role==='host'&&this.inputState.accept(m,now)){if(this.remoteHidden||this.paused)this.inputState.buttons=0;this.lastFrame=now;accepted=true;}
  else if(m.t==='state'&&this.role==='guest'&&m.round===this.round&&sequence(m.seq)&&m.seq>this.stateSeq&&networkState(m.state)&&typeof m.paused==='boolean'){
   this.stateSeq=m.seq;this.lastFrame=now;this.receivedPause=m.paused;this.onState(m.state,m.paused,this.round,m.seq);accepted=true;
  }else if(m.t==='ping'&&reliable&&sequence(m.id)){this.sendControl({t:'pong',id:m.id});accepted=true;}
  else if(m.t==='pong'&&reliable&&m.id===this.ping&&this.pingAt){this.rtt=Math.round(now-this.pingAt);this.pingAt=0;accepted=true;this.onLobby();}
  else if(m.t==='bye'&&reliable){this.fail('net.peerLeft');return;}
  if(accepted){this.lastPacket=now;if(this.status==='recovering'&&!this.disconnectAt&&(!this.round||now-this.lastFrame<1000))this.maybeConnected();}
 }
 configure(colorValue:number,stageValue:Stage=this.stage){if(this.round||!color(colorValue)||!stage(stageValue))return;this.localColor=colorValue;if(this.role==='host'){this.stage=stageValue;this.revision++;this.remoteReady=false;}else this.ready=false;this.sendLobby();this.onLobby();}
 setReady(value:boolean){if(this.role!=='guest'||this.round||this.status!=='connected'||this.localColor===this.remoteColor)return;this.ready=value;this.sendLobby();this.onLobby();}
 private sendLobby(){this.sendControl({t:'lobby',color:this.localColor,ready:this.ready,stage:this.stage,revision:this.role==='host'?this.revision:this.hostRevision});}
 sendVisibility(hidden:boolean){this.hidden=hidden;this.sendControl({t:'presence',hidden});if(hidden)this.sendInput(0,true);
  else{/* Our own time in another app is not the other player's silence. */const now=performance.now();if(this.lastPacket)this.lastPacket=now;if(this.pingAt)this.pingAt=now;if(this.disconnectAt)this.disconnectAt=now;if(this.lastFrame)this.lastFrame=now;this.resume();}}
 sendInput(buttons:number,reliable=false){if(this.role!=='guest'||!this.round||!this.roundSynced)return;const v={t:'input',round:this.round,seq:++this.inputSeq,buttons:this.hidden?0:buttons};if(reliable||!buttons&&this.lastButtons!==0)this.sendControl(v);else this.sendFast(v);this.lastButtons=buttons;}
 beginRound(state:Game,round:string,paused:boolean){if(!this.canStart||!roundId(round))return false;this.round=round;this.roundSynced=false;this.deadline=performance.now()+10000;this.inputState.reset(round);this.paused=paused;this.lastPhase=state.phase;this.lastFrame=performance.now();return this.sendControl({t:'begin',round,seq:++this.seq,state,paused});}
 sendState(state:Game,round:string,paused:boolean){if(this.role!=='host'||round!==this.round||!this.roundSynced)return;const value={t:'state',round,seq:++this.seq,state,paused};if(paused!==this.paused||state.phase!==this.lastPhase)this.sendControl(value);else this.sendFast(value);this.paused=paused;this.lastPhase=state.phase;}
 private send(dc:RTCDataChannel|null,value:object,reliable:boolean){if(this.dead||dc?.readyState!=='open')return false;if(dc.bufferedAmount>(reliable?65536:16384)){if(reliable)this.blockedAt||=performance.now();return false;}try{dc.send(JSON.stringify({v:WIRE,...value}));if(reliable)this.blockedAt=0;return true;}catch{this.fail('net.send');return false;}}
 private sendControl(value:object){return this.send(this.control,value,true);}private sendFast(value:object){return this.send(this.frames,value,false);}
 sendChat(text:string):number|null{
  if(!this.canChat||this.chatPending||normalizeChatText(text)===null||this.ws!.bufferedAmount>16384)return null;
  const request=++this.chatSequence;if(!chatRequest(request))return null;this.chatPending={request,at:performance.now()};
  try{this.ws!.send(JSON.stringify({type:'chat-send',request,text}));return request;}catch{this.failPendingChat('unavailable');return null;}
 }
 private failPendingChat(code:'unavailable'|'timeout'){const pending=this.chatPending;this.chatPending=null;if(pending)this.onChatResult({request:pending.request,ok:false,code});}
 private poll(){if(this.dead)return;const now=performance.now();if(this.chatPending&&now-this.chatPending.at>8000)this.failPendingChat('timeout');if(this.deadline&&now>this.deadline){this.fail('net.timeout');return;}
  if(this.ws?.readyState===WebSocket.OPEN)this.ws.send('ping');
  if(this.hello&&this.control?.readyState==='open'){
   // A hidden, paused or away opponent (another app) gets the reconnect grace instead of 25 s / 8 s.
   const waiting=this.remoteHidden||this.receivedPause||this.remoteAway,silence=waiting?RECONNECT_GRACE_MS:25000;
   if(!this.hidden&&(this.pingAt&&now-this.pingAt>silence||this.lastPacket&&now-this.lastPacket>silence)||this.blockedAt&&now-this.blockedAt>3000){this.fail('net.responseTimeout');return;}
   if(!this.hidden&&this.disconnectAt&&now-this.disconnectAt>(waiting?RECONNECT_GRACE_MS:8000)){this.fail('net.recoverFailed');return;}
   if(this.round&&this.roundSynced&&!this.remoteHidden&&!this.hidden&&!this.receivedPause&&!this.paused){if(now-this.lastFrame>10000){this.fail('net.stalled');return;}if(now-this.lastFrame>1000)this.set('recovering');}
   if(!this.pingAt){this.ping=(this.ping+1)&0x7fffffff;this.pingAt=now;this.sendControl({t:'ping',id:this.ping});}
  }
 }
}
