import {checkChat,authoredChat,type ChatBudget} from './chat-policy.ts';
interface Env {ROOMS:DurableObjectNamespace;LIMITS:DurableObjectNamespace;ALLOWED_ORIGINS:string}
const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
const ticket=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
export default {async fetch(req:Request,env:Env):Promise<Response>{
    // Standalone rooms have fixed player slots and no account identity headers.
    const headers=new Headers(req.headers);headers.delete('X-Jammit-Verified-Player');req=new Request(req,{headers});

 const url=new URL(req.url),origin=req.headers.get('Origin')??'';
 if(url.pathname==='/health'&&req.method==='GET')return json({service:'bump-bounce-signaling',version:'0.17.0',protocol:1,gameProtocol:4,chatProtocol:1});
 if(!env.ALLOWED_ORIGINS.split(',').includes(origin))return json({error:'Forbidden'},403);
 const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST,GET,OPTIONS','Access-Control-Allow-Headers':'Content-Type','Vary':'Origin'};
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 let result:Response;
 if(req.method==='POST'&&(url.pathname==='/rooms'||/^\/rooms\/[A-Z2-9]{8}\/join$/.test(url.pathname))){
  if(url.searchParams.get('v')!=='4'){const r=json({error:'Refresh both browsers and create a new room',gameProtocol:4},426);for(const[k,v]of Object.entries(cors))r.headers.set(k,v);return r;}
  const ip=req.headers.get('CF-Connecting-IP')??'local';
  const limit=env.LIMITS.get(env.LIMITS.idFromName('admission-v1'));
  const allowance=await limit.fetch(new Request('https://internal/limit',{method:'POST',body:JSON.stringify({key:await hash(ip),create:url.pathname==='/rooms'})}));
  if(!allowance.ok)result=json({error:'잠시 후 다시 시도해 주세요.'},429);
  else if(url.pathname==='/rooms'){
   const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const bytes=crypto.getRandomValues(new Uint8Array(8));const code=Array.from(bytes,b=>chars[b%32]).join('');
   result=await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(new Request('https://internal/create',{method:'POST'}));
   if(result.ok){const body=await result.json() as object;result=json({...body,code});}
  }else{const code=url.pathname.split('/')[2];result=await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(new Request('https://internal/join',{method:'POST'}));}
 }else if(req.method==='GET'&&/^\/rooms\/[A-Z2-9]{8}\/socket$/.test(url.pathname)){
  return env.ROOMS.get(env.ROOMS.idFromName(url.pathname.split('/')[2])).fetch(new Request('https://internal/socket',req));
 }else result=json({error:'Not found'},404);
 const response=new Response(result.body,result);for(const [k,v]of Object.entries(cors))response.headers.set(k,v);return response;
}};
/** Account-wide application admission budget; does not cap all Cloudflare billing. */
export class Limiter {
 constructor(private ctx:DurableObjectState){}
 async fetch(req:Request){
  const {key,create}=await req.json() as {key:string;create:boolean};const now=Date.now(),hour=Math.floor(now/3600000),day=Math.floor(now/86400000);
  const value=await this.ctx.storage.transaction(async tx=>{
   const state=await tx.get<{hour:number;day:number;created:number;ips:Record<string,number>}>('v')??{hour,day,created:0,ips:{}};
   if(state.hour!==hour){state.hour=hour;state.ips={};}if(state.day!==day){state.day=day;state.created=0;}
   if((state.ips[key]??0)>=30||state.created>=1000||Object.keys(state.ips).length>=5000)return false;
   state.ips[key]=(state.ips[key]??0)+1;if(create)state.created++;await tx.put('v',state);return true;
  });return json({ok:value},value?200:429);
 }
}
/** `away[role]`: until when a player whose socket dropped keeps the seat (0.17.0). */
type Meta={wire?:number;closed?:boolean;created:number;hostHash:string;guestHash:string;guestAt:number;guestJoined?:boolean;away?:{host?:number;guest?:number}};
type Attached={chat?:ChatBudget;nonce?:string;role:'host'|'guest';window:number;count:number;bye?:boolean;replaced?:boolean};
/** Phones drop the socket while someone pastes the invite into another app. */
const RECONNECT_GRACE_MS=180000;
export class Room {
 constructor(private ctx:DurableObjectState){}
 /** Open sockets that the same player's reconnect has not replaced. */
 private live(tag?:'host'|'guest'){return this.ctx.getWebSockets(tag).filter(ws=>{try{return ws.readyState!==2&&ws.readyState!==3&&!(ws.deserializeAttachment() as Attached)?.replaced;}catch{return false;}});}
 fetch(req:Request):Promise<Response>{return this.ctx.blockConcurrencyWhile(()=>this.admit(req));}
 private async admit(req:Request):Promise<Response>{
  const path=new URL(req.url).pathname;let meta=await this.ctx.storage.get<Meta>('meta');
  if(path==='/create'){
   if(meta)return json({error:'Retry'},409);const token=ticket();meta={wire:4,created:Date.now(),hostHash:await hash(token),guestHash:'',guestAt:0};
   await this.ctx.storage.put('meta',meta);await this.ctx.storage.setAlarm(Date.now()+7200000);return json({token,role:'host'});
  }
  if(!meta||meta.closed||Date.now()-meta.created>7200000)return json({error:'방이 만료되었어요.'},410);
  if(path==='/join'){
   if(meta.wire!==4)return json({error:'Refresh both browsers and create a new room'},426);
   if(!this.live('host').length&&!((meta.away?.host??0)>Date.now()))return json({error:'방장을 찾을 수 없어요.'},409);
   if(this.live('guest').length||meta.guestJoined&&meta.guestHash||meta.guestHash&&Date.now()-meta.guestAt<30000)return json({error:'이미 두 명이 입장했어요.'},409);
   const token=ticket();meta.guestHash=await hash(token);meta.guestAt=Date.now();await this.ctx.storage.put('meta',meta);return json({token,role:'guest'});
  }
  if(path!=='/socket'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'Not found'},404);
  const protocols=(req.headers.get('Sec-WebSocket-Protocol')??'').split(',').map(x=>x.trim());
  if(protocols.length!==2||protocols[0]!=='bb-v1'||!/^[a-f0-9]{64}$/.test(protocols[1]))return json({error:'Unauthorized'},401);
  // A joined guest may come back with the same token after the 30 s admission window.
  const digest=await hash(protocols[1]);const role=digest===meta.hostHash?'host':digest===meta.guestHash&&(meta.guestJoined||Date.now()-meta.guestAt<30000)?'guest':null;
  if(!role)return json({error:'Unauthorized'},401);
  // The same player reconnecting replaces a stale socket that has not noticed the drop yet.
  for(const old of this.live(role)){const b=old.deserializeAttachment() as Attached;b.replaced=true;old.serializeAttachment(b);try{old.close(4001,'Replaced');}catch{}}
  if(role==='guest')meta.guestJoined=true;if(meta.away)delete meta.away[role];await this.ctx.storage.put('meta',meta);
  const pair=new WebSocketPair();this.ctx.acceptWebSocket(pair[1],[role]);pair[1].serializeAttachment({role,nonce:digest,window:Date.now(),count:0} satisfies Attached);
  this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  pair[1].send(JSON.stringify({type:'welcome',role,chatProtocol:1}));
  const other=role==='host'?'guest':'host';if((meta.away?.[other]??0)>Date.now()&&!this.live(other).length)pair[1].send(JSON.stringify({type:'away'}));
  if(this.live('host').length&&this.live('guest').length)this.broadcast({type:'peer'});
  return new Response(null,{status:101,webSocket:pair[0],headers:{'Sec-WebSocket-Protocol':'bb-v1'}});
 }
 broadcast(v:unknown){for(const ws of this.live())try{ws.send(JSON.stringify(v));}catch{}}
 webSocketMessage(ws:WebSocket,data:string|ArrayBuffer){return this.ctx.blockConcurrencyWhile(()=>this.handleSocketMessage(ws,data));}
 private async handleSocketMessage(ws:WebSocket,data:string|ArrayBuffer){
  const a=ws.deserializeAttachment() as Attached;
  if(typeof data!=='string'||data.length>32768){ws.close(1009,'Packet rejected');return;}
  const now=Date.now();if(now-a.window>=10000){a.window=now;a.count=0;}a.count++;ws.serializeAttachment(a);
  if(a.count>80){ws.close(1008,'Rate limited');return;}
  let v;try{v=JSON.parse(data);}catch{ws.close(1008,'Packet rejected');return;}
  if(v?.type==='bye'){a.bye=true;ws.serializeAttachment(a);return;} // Leaving on purpose: no reconnect grace.
  if(v?.type==='chat-send'){
   const meta=await this.ctx.storage.get<Meta>('meta');
   const sendError=(code:'invalid'|'rate'|'unavailable')=>{try{ws.send(JSON.stringify({type:'chat-result',request:Number.isSafeInteger(v.request)?v.request:0,ok:false,code}));}catch{}};
   if(!meta||meta.closed||meta.wire!==4||Date.now()-meta.created>7200000||a.nonce!==(a.role==='host'?meta.hostHash:meta.guestHash)||!this.live(a.role==='host'?'guest':'host').length){sendError('unavailable');return;}
   const budget=a.chat??{tokens:3,at:now,last:0};const decision=checkChat(v,budget,now);a.chat=budget;ws.serializeAttachment(a);
   if(!decision.ok){sendError(decision.code);return;}
   // Author is the socket's server-owned role. No message body is persisted or logged.
   this.broadcast({type:'chat',...authoredChat(a.role,v.request,decision.text)});return;
  }
  let forwarded:unknown;
  if(v?.type==='sdp'&&typeof v.sdp==='string'&&v.sdp.length<=30000&&v.kind===(a.role==='host'?'offer':'answer'))forwarded={type:'sdp',kind:v.kind,sdp:v.sdp};
  else if(v?.type==='ice'&&(v.candidate===null||(v.candidate&&typeof v.candidate.candidate==='string'&&v.candidate.candidate.length<=2048&&(v.candidate.sdpMid===null||typeof v.candidate.sdpMid==='string'&&v.candidate.sdpMid.length<=64)&&(v.candidate.sdpMLineIndex===null||Number.isInteger(v.candidate.sdpMLineIndex)&&v.candidate.sdpMLineIndex>=0&&v.candidate.sdpMLineIndex<128))))forwarded={type:'ice',candidate:v.candidate===null?null:{candidate:v.candidate.candidate,sdpMid:v.candidate.sdpMid,sdpMLineIndex:v.candidate.sdpMLineIndex}};
  else{ws.close(1008,'Packet rejected');return;}
  for(const peer of this.live(a.role==='host'?'guest':'host'))try{peer.send(JSON.stringify(forwarded));}catch{}

 }
 async webSocketClose(ws:WebSocket,code:number,_reason:string,_clean:boolean){return this.ctx.blockConcurrencyWhile(async()=>{const a=ws.deserializeAttachment() as Attached;try{ws.close(code===1005?1000:code);}catch{};const meta=await this.ctx.storage.get<Meta>('meta');if(!meta||!a||a.replaced)return;
  if(this.live(a.role).length)return; // The same player already came back.
  const own=!a.nonce||a.nonce===(a.role==='host'?meta.hostHash:meta.guestHash);if(!own)return;
  if(!a.bye&&code!==1008&&code!==1009){
   // Dropped, not left: keep the seat for the grace and tell the other player why.
   const until=Date.now()+RECONNECT_GRACE_MS;meta.away={...(meta.away??{}),[a.role]:until};await this.ctx.storage.put('meta',meta);
   this.broadcast({type:'away'});await this.ctx.storage.setAlarm(Math.min(meta.created+7200000,until));return;
  }
  await this.endSeat(meta,a.role);
 });}
 /** A seat is over: the host closes the room; a guest frees its place. */
 private async endSeat(meta:Meta,role:'host'|'guest'){
  if(meta.away)delete meta.away[role];
  if(role==='host'){meta.closed=true;meta.guestHash='';await this.ctx.storage.put('meta',meta);for(const p of this.live())try{p.close(1000,'Host left');}catch{}}
  else{meta.guestHash='';meta.guestAt=0;meta.guestJoined=false;await this.ctx.storage.put('meta',meta);this.broadcast({type:'left'});}
 }
 async webSocketError(ws:WebSocket){try{ws.close(1011,'Connection lost');}catch{}}
 async alarm(){return this.ctx.blockConcurrencyWhile(async()=>{
  const meta=await this.ctx.storage.get<Meta>('meta'),now=Date.now();
  if(!meta||now-meta.created>=7200000){for(const p of this.ctx.getWebSockets())try{p.close(1000,'Room expired');}catch{};await this.ctx.storage.deleteAll();return;}
  for(const role of ['host','guest'] as const){const until=meta.away?.[role]??0;if(until&&until<=now&&!this.live(role).length){await this.endSeat(meta,role);if(role==='host')break;}}
  const next=Math.min(meta.created+7200000,...Object.values(meta.away??{}).filter((v):v is number=>!!v&&v>now));await this.ctx.storage.setAlarm(next);
 });}
}
