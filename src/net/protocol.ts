import {validSnapshot,type Game} from '../sim/game.ts';
export const WIRE=4;
export const CONTROL='bump-bounce/4',FRAMES='bump-bounce-frames/4';
export const roundId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
export const sequence=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0&&Number(v)<=0x7fffffff;
export const color=(v:unknown):v is number=>Number.isInteger(v)&&Number(v)>=0&&Number(v)<4;
export const stage=(v:unknown):v is 'foundry'|'orbit'=>v==='foundry'||v==='orbit';
export function networkState(v:unknown):v is Game {
 if(!validSnapshot(v)||v.mode!=='online')return false;
 const dead=new Set(v.eliminated);if(v.pods.some(p=>p.alive===dead.has(p.id)))return false;
 if(v.phase==='ready'&&(dead.size||v.hits||v.tick>95))return false;
 if(v.phase==='result'){
  const ranks=Array(4).fill(1);v.eliminated.forEach((id,i)=>ranks[id]=4-i);
  if(!v.pods.some(p=>p.alive)&&v.eliminated.length===4)ranks[v.eliminated[3]]=1;
  if(ranks.some((r,i)=>r!==v.ranks[i]))return false;
 }
 return true;
}
export function parsePacket(data:unknown,max=16000):Record<string,unknown>|null{
 if(typeof data!=='string'||data.length>max)return null;
 try{const v=JSON.parse(data);return v&&typeof v==='object'&&!Array.isArray(v)&&v.v===WIRE&&typeof v.t==='string'?v:null;}catch{return null;}
}
/** Drop reordered inputs, old rounds and pre-start packets, including releases on the reliable lane. */
export class RemoteInput {
 round='';seq=-1;buttons=0;at=0;
 reset(round:string){this.round=round;this.seq=-1;this.buttons=0;this.at=0;}
 accept(m:Record<string,unknown>,now:number){if(!this.round||m.round!==this.round||!sequence(m.seq)||m.seq<=this.seq||!Number.isInteger(m.buttons)||Number(m.buttons)<0||Number(m.buttons)>15)return false;this.seq=m.seq;this.buttons=Number(m.buttons);this.at=now;return true;}
 value(now:number){return now-this.at<=250?this.buttons:0;}
}
/** Arrival-time interpolation: monotonic, bounded; never extrapolate collision physics. */
export class SnapshotBuffer {
 private samples:{state:Game;at:number}[]=[];
 private lastSeq=-1;private round='';private interval=50;private jitter=0;private cursor=-Infinity;
 reset(){this.samples=[];this.lastSeq=-1;this.round='';this.interval=50;this.jitter=0;this.cursor=-Infinity;}
 push(state:Game,round:string,seq:number,at:number){
  if(this.round!==round){this.reset();this.round=round;}
  if(seq<=this.lastSeq)return false;
  const last=this.samples.at(-1);if(last){const gap=at-last.at;this.jitter=this.jitter*.8+Math.abs(gap-this.interval)*.2;this.interval=this.interval*.9+Math.min(250,gap)*.1;}
  this.lastSeq=seq;this.samples.push({state,at});if(this.samples.length>12)this.samples.shift();return true;
 }
 sample(now:number,frozen=false){
  const latest=this.samples.at(-1);if(!latest)return null;
  if(frozen){this.cursor=latest.at;return{state:latest.state,previous:latest.state,alpha:1};}
  const time=Math.max(this.cursor,now-Math.min(180,Math.max(50,this.interval+this.jitter*2)));this.cursor=Math.min(time,latest.at);
  let a=this.samples[0],b=latest;for(let i=1;i<this.samples.length;i++){b=this.samples[i];if(b.at>=this.cursor)break;a=b;}
  // A phase boundary uses the new scene atomically; READY/GO clocks must not be mixed.
  if(a.state.phase!==b.state.phase)return{state:b.state,previous:b.state,alpha:1};
  return{state:b.state,previous:a.state,alpha:b.at===a.at?1:Math.max(0,Math.min(1,(this.cursor-a.at)/(b.at-a.at)))};
 }
}
