/** Source timeout cadence expressed against the existing 30 Hz movie clock. */
export function readyPresentation(tick:number){const step=Math.floor(Math.max(0,tick-50)*4/3);return{visible:tick>=50&&tick<95,opacity:(100-3*(step%30))/100};}
export function goPresentation(tick:number){const step=Math.floor(tick*4/3);return{visible:step<=25,opacity:Math.max(0,1-step*.04),scale:1+step*.05};}
export function resultPresentation(age:number,tied:boolean){const steps=Math.min(10,Math.floor(age/1.5));return{gameset:age<105||tied&&age<135,win:!tied&&age>=105&&age<195,table:age>=(tied?135:195),end:age>=(tied?225:285),scale:2-steps*.1,opacity:steps*.1};}
export function collisionOpacity(ageTicks:number){let value=100;for(let i=0,n=Math.min(15,Math.floor(ageTicks*5/3));i<n;i++)value=Math.floor(value*.6);return value/100;}
export class CollisionVisualPool{
 events:{x:number;y:number;z:number;tick:number}[]=[];private lastHits=0;
 update(tick:number,hits:number,point:{x:number;y:number;z:number;tick:number}|null,reset=false){if(reset||hits<this.lastHits){this.events=[];this.lastHits=0;}this.events=this.events.filter(e=>tick-e.tick<9);if(hits>this.lastHits&&point&&this.events.length<4)this.events.push({...point});this.lastHits=hits;return this.events;}
}

/** Movie time includes READY and the result segment; gameplay tick resets at GO. */
export function movieTick(g:{phase:string;tick:number;resultTick:number}){return g.phase==='ready'?g.tick:95+g.tick+(g.phase==='result'?g.resultTick:0);}
/** camScript keeps following the lost body for 1000ms, within the original radius guard. */
export class CameraTracking {
 x=0;y=0;private lossAt:number|null=null;
 reset(x=0,y=0){this.x=x/1.75;this.y=y/1.75;this.lossAt=null;}
 update(p:{x:number;y:number;z:number;alive:boolean},alive:readonly {x:number;y:number;z:number}[],tick:number){
  if(p.alive)this.lossAt=null;else this.lossAt??=tick;
  let target=p;
  if(this.lossAt!==null&&tick-this.lossAt>=30){const n=alive.length;target={x:n?alive.reduce((v,p)=>v+p.x,0)/n:0,y:n?alive.reduce((v,p)=>v+p.y,0)/n:0,z:n?alive.reduce((v,p)=>v+p.z,0)/n:0,alive:true};}
  if(Math.hypot(target.x,target.y,target.z)<1500){this.x=target.x/1.75;this.y=target.y/1.75;}
  return this;
 }
}

/** resultCam's 25ms callback: camera .5°, background .1°. */
export function resultRotation(resultTick:number){const steps=Math.floor(Math.max(0,resultTick-105)*4/3);return{camera:steps*.5*Math.PI/180,background:steps*.1*Math.PI/180};}
