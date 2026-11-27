import {createPhysics,setBodyHeading,advancePhysics,touchesDeadLine} from './physics3d.ts';
import {RULES,type Game,type Mode,type Stage,type Pod} from './rules.ts';
import {drivePod} from './drive.ts';
export {RULES,type Game,type Mode,type Stage,type Pod} from './rules.ts';
export {headingFor,sourceDegree,sourceImpulse,human} from './drive.ts';
/** Browser translation of recovered Backlash behavior; contact solver remains an explicit Havok approximation. */
export function createGame(mode:Mode='solo',seed=42,stage:Stage='foundry',fair=false,playerColors:readonly number[]=[0,1]):Game {
 const spawn=[[0,-800,0],[0,800,4],[800,0,2],[-800,0,6]];
 if(!playerColors.length||playerColors.some(c=>!Number.isInteger(c)||c<0||c>3)||new Set(playerColors).size!==playerColors.length)throw new TypeError('Invalid machine colors');
 const chosen=mode==='solo'?[playerColors[0]]:[playerColors[0],playerColors[1]??(playerColors[0]===1?0:1)];const remaining=[0,2,1,3].filter(c=>!chosen.includes(c));let rng=seed>>>0||1;for(let i=remaining.length-1;i>0;i--){rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;const j=(rng>>>0)%(i+1);[remaining[i],remaining[j]]=[remaining[j],remaining[i]];}const colors=[...chosen,...remaining];
 return {version:3,colors,resultTick:0,seed:seed>>>0||1,tick:0,mode,stage,phase:'ready',pods:spawn.map(([x,y,heading],id)=>({id,x,y,z:60,vx:0,vy:0,vz:0,heading,accel:0,alive:true,aiTick:0,target:-1,qx:0,qy:0,qz:Math.sin(heading*Math.PI/8),qw:Math.cos(heading*Math.PI/8),wx:0,wy:0,wz:0})),eliminated:[],ranks:[],contacts:[],hits:0,lastHit:null,fair};
}
function eliminate(g:Game,p:Pod){if(!p.alive)return;p.alive=false;g.eliminated.push(p.id);}
export function finish(g:Game){
 const survivors=g.pods.filter(p=>p.alive).map(p=>p.id);g.phase='result';g.resultTick=0;g.ranks=Array(4).fill(1);
 g.eliminated.forEach((id,i)=>g.ranks[id]=4-i);
 // New explicit safe policy: last simultaneous elimination is first; zero survivors is supported.
 if(!survivors.length&&g.eliminated.length===4)g.ranks[g.eliminated[3]]=1;
}
/** Mutates only supplied plain state. No wall clock, UI, network or unseeded RNG. */
export function stepGame(g:Game,inputs:readonly number[]=[0,0]):void {
 if(g.phase==='result'){if(g.resultTick>=300)return;g.resultTick++;if(g.resultTick<105){const physics=createPhysics(g);for(let i=0;i<RULES.substeps;i++)advancePhysics(g,physics);}return;}
 g.tick++;
 if(g.phase==='ready'){if(g.tick>=RULES.readyTicks){g.phase='play';g.tick=0;}return;}
 const physics=createPhysics(g);
 for(let s=0;s<RULES.substeps;s++){
  for(const p of g.pods){
   drivePod(g,p,inputs);
   setBodyHeading(p,physics.bodies[p.id]);
  }
  advancePhysics(g,physics);
  for(const p of g.pods)if(p.alive&&(Math.hypot(p.x,p.y,p.z)>1500||touchesDeadLine(p)))eliminate(g,p);
 }
 if(g.pods.filter(p=>p.alive).length<=1||g.tick>=RULES.durationTicks)finish(g);
}
export function secondsDisplay(g:Game):number{return g.phase==='ready'?99:Math.max(0,99-Math.floor(g.tick/15));}
export function validSnapshot(v:unknown):v is Game {
 if(!v||typeof v!=='object')return false;const g=v as Game;
 return g.version===3&&Number.isInteger(g.resultTick)&&g.resultTick>=0&&g.resultTick<=300&&Array.isArray(g.colors)&&g.colors.length===4&&new Set(g.colors).size===4&&g.colors.every(c=>Number.isInteger(c)&&c>=0&&c<4)&&['solo','local','online'].includes(g.mode)&&['foundry','orbit'].includes(g.stage)&&['ready','play','result'].includes(g.phase)&&Number.isInteger(g.tick)&&g.tick>=0&&g.tick<=5000&&Number.isInteger(g.seed)&&g.seed>=0&&g.seed<=0xffffffff&&typeof g.fair==='boolean'&&Number.isInteger(g.hits)&&g.hits>=0&&g.hits<100000&&Array.isArray(g.pods)&&g.pods.length===4&&g.pods.every((p,i)=>p&&p.id===i&&typeof p.alive==='boolean'&&['x','y','z','vx','vy','vz','accel','qx','qy','qz','qw','wx','wy','wz'].every(k=>Number.isFinite(p[k as keyof Pod])&&Math.abs(p[k as keyof Pod] as number)<1e7)&&Math.abs(Math.hypot(p.qx,p.qy,p.qz,p.qw)-1)<.001&&Number.isInteger(p.heading)&&p.heading>=0&&p.heading<8&&Number.isInteger(p.aiTick)&&p.aiTick>=0&&p.aiTick<90&&Number.isInteger(p.target)&&p.target>=-1&&p.target<4)&&Array.isArray(g.ranks)&&g.ranks.length===(g.phase==='result'?4:0)&&(g.phase==='result'||g.resultTick===0)&&g.ranks.every(n=>Number.isInteger(n)&&n>=1&&n<=4)&&Array.isArray(g.eliminated)&&g.eliminated.length<=4&&new Set(g.eliminated).size===g.eliminated.length&&g.eliminated.every(n=>Number.isInteger(n)&&n>=0&&n<4)&&Array.isArray(g.contacts)&&g.contacts.length<=6&&g.contacts.every(n=>typeof n==='string'&&/^[0-3]:[0-3]$/.test(n))&&(g.lastHit===null||(typeof g.lastHit==='object'&&Number.isFinite(g.lastHit.x)&&Number.isFinite(g.lastHit.y)&&Number.isFinite(g.lastHit.z)&&Math.abs(g.lastHit.z)<1e7&&Math.abs(g.lastHit.x)<1e7&&Math.abs(g.lastHit.y)<1e7&&Number.isInteger(g.lastHit.tick)&&g.lastHit.tick>=0&&g.lastHit.tick<=g.tick));
}
