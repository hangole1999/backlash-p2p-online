import {RULES,type Game,type Pod,type Mode} from './rules.ts';
const SQ=Math.SQRT1_2;
const DIRS = [[0,1],[-SQ,SQ],[-1,0],[-SQ,-SQ],[0,-1],[SQ,-SQ],[1,0],[SQ,SQ]] as const;
export function headingFor(mask:number,previous:number):number {
  // Up=1, down=2, left=4, right=8. Invalid combinations retain heading AND thrust.
  return ({1:0,2:4,4:2,8:6,5:1,9:7,6:3,10:5} as Record<number,number>)[mask]??previous;
}
/** Literal getdegree quadrant/epsilon behavior from game/21_lib, including 360 at coincident points. */
export function sourceDegree(x1:number,y1:number,x2:number,y2:number):number{const a=Math.atan(Math.abs(y1-y2)/(Math.abs(x1-x2)+.0001))*180/Math.PI;return x2>=x1?(y2<y1?a:360-a):(y2<y1?180-a:180+a);}
/** Ordered registerInterest callback: only rb2 is modified by each callback. */
export function sourceImpulse(rb1:number,rb2:number,mode:Mode):number{if(rb1===0)return 95000;if(rb2===0)return -90000;if(mode!=='solo'&&rb1===1)return 95000;if(mode!=='solo'&&rb2===1)return -90000;return 90000;}
function random(g:Game):number {let x=g.seed;x^=x<<13;x^=x>>>17;x^=x<<5;g.seed=x>>>0;return g.seed/4294967296;}
export function human(g:Game,id:number):boolean{return id===0||(id===1&&g.mode!=='solo');}
function ai(g:Game,p:Pod):number {
 if(p.aiTick===0){
  if(Math.hypot(p.x,p.y,p.z)>=1000)p.target=-1;
  else {const candidates=g.pods.filter(q=>q.alive&&q.id!==p.id).map(q=>({id:q.id,key:Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z).toFixed(4)})).sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:a.id-b.id);
 p.target=candidates[candidates.length>=3?Math.floor(random(g)*2):0]?.id??-1;}
 }
 let h=p.heading;
 if([0,15,30,45,60].includes(p.aiTick)){
  const q=g.pods.find(q=>q.id===p.target&&q.alive);const tx=q?.x??1,ty=q?.y??-1;
  // Source angle convention/epsilon and missing negative-angle wrap retained.
  const x1=p.x,y1=-p.y,x2=tx,y2=-ty;
  const a=sourceDegree(x1,y1,x2,y2);
  const d=a-90;h=d<22.5?0:d<67.5?1:d<112.5?2:d<157.5?3:d<202.5?4:d<247.5?5:d<292.5?6:d<337.5?7:0;
 }
 p.aiTick=(p.aiTick+1)%90;return h;
}

/** One recovered step callback. Physics consumes the resulting velocity and heading afterward. */
export function drivePod(g:Game,p:Pod,inputs:readonly number[]){
 const isHuman=human(g,p.id),mask=p.alive?(isHuman?(inputs[p.id]??0):1):0;
 const next=p.alive?(isHuman?headingFor(mask,p.heading):ai(g,p)):p.heading;
 if(isHuman)p.heading=next;
 // Source human rotates before thrust; CPU applies thrust before assigning its next heading.
 let [dx,dy]:[number,number]=[...DIRS[p.heading]];let dz=0;
 if(!isHuman){dx=2*(p.qx*p.qy-p.qw*p.qz);dy=1-2*(p.qx*p.qx+p.qz*p.qz);dz=2*(p.qy*p.qz+p.qw*p.qx);}
 if(mask){if(p.vx*dx+p.vy*dy+p.vz*dz<1000){p.accel+=isHuman?100:300;p.vx+=p.accel*dx/RULES.mass;p.vy+=p.accel*dy/RULES.mass;p.vz+=p.accel*dz/RULES.mass;}p.accel*=isHuman?.99:.6;}else p.accel*=.8;
 if(!isHuman)p.heading=next;
}
