import {World,Body,Vec3,Quaternion,ConvexPolyhedron,Material,ContactMaterial,GSSolver} from 'cannon-es';
import {COLLISION_SHAPES} from './collision-shapes.ts';
import {RULES,type Game,type Pod} from './rules.ts';
import {sourceDegree,sourceImpulse,human} from './drive.ts';
import {prepareFriction} from './support.ts';
const SCALE=.01,UP=new Vec3(0,0,1);
const podData=COLLISION_SHAPES.pod;
const centerZ=(Math.min(...podData.vertices.map(v=>v[2]))+Math.max(...podData.vertices.map(v=>v[2])))/2;
const podShape=new ConvexPolyhedron({vertices:podData.vertices.map(v=>new Vec3(v[0]*SCALE,v[1]*SCALE,(v[2]-centerZ)*SCALE)),faces:podData.faces});
const stageShape=new ConvexPolyhedron({vertices:COLLISION_SHAPES.stage.vertices.map(v=>new Vec3(v[0]*SCALE,v[1]*SCALE,v[2]*SCALE)),faces:COLLISION_SHAPES.stage.faces});
const offset=new Vec3(0,0,centerZ*SCALE);
class CallbackSolver extends GSSolver {beforeSolve:()=>void=()=>{};afterSolve:()=>void=()=>{};override solve(dt:number,world:World){this.beforeSolve();const iterations=super.solve(dt,world);this.afterSolve();return iterations;}}
export type Physics={world:World;bodies:Body[]};
function sync(p:Pod,b:Body){const o=b.quaternion.vmult(offset);p.x=(b.position.x-o.x)/SCALE;p.y=(b.position.y-o.y)/SCALE;p.z=(b.position.z-o.z)/SCALE;p.vx=b.velocity.x/SCALE;p.vy=b.velocity.y/SCALE;p.vz=b.velocity.z/SCALE;p.qx=b.quaternion.x;p.qy=b.quaternion.y;p.qz=b.quaternion.z;p.qw=b.quaternion.w;p.wx=b.angularVelocity.x;p.wy=b.angularVelocity.y;p.wz=b.angularVelocity.z;}
/** Rebuilt from the full plain snapshot each movie tick; no hidden solver state or wall clock. */
export function createPhysics(g:Game):Physics {
 const world=new World({gravity:new Vec3(0,0,-RULES.gravity*SCALE),allowSleep:false});const solver=new CallbackSolver();solver.iterations=20;solver.tolerance=1e-8;world.solver=solver;
 const material=new Material({friction:RULES.friction,restitution:0});world.addContactMaterial(new ContactMaterial(material,material,{friction:RULES.friction,restitution:0,contactEquationStiffness:1e8,contactEquationRelaxation:3}));
 const floor=new Body({mass:0,material,shape:stageShape});floor.position.set(...COLLISION_SHAPES.stage.translation.map(v=>v*SCALE) as [number,number,number]);world.addBody(floor);
 const bodies=g.pods.map(p=>{const b=new Body({mass:RULES.mass,material,shape:podShape,linearDamping:0,angularDamping:0,allowSleep:false});b.quaternion.set(p.qx,p.qy,p.qz,p.qw);const o=b.quaternion.vmult(offset);b.position.set(p.x*SCALE+o.x,p.y*SCALE+o.y,p.z*SCALE+o.z);b.velocity.set(p.vx*SCALE,p.vy*SCALE,p.vz*SCALE);b.angularVelocity.set(p.wx,p.wy,p.wz);world.addBody(b);return b;});
 solver.beforeSolve=()=>{
  solver.afterSolve=prepareFriction(world,floor,solver);
  const pairs=new Map<string,{a:number;b:number;x:number;y:number;z:number;depth:number}>();
  for(const c of world.contacts){const i=bodies.indexOf(c.bi),j=bodies.indexOf(c.bj);if(i<0||j<0||!g.pods[i].alive&&!human(g,i)||!g.pods[j].alive&&!human(g,j))continue;
   const a=Math.min(i,j),b=Math.max(i,j),key=`${a}:${b}`,pa=c.bi.position.vadd(c.ri),pb=c.bj.position.vadd(c.rj),depth=pb.vsub(pa).dot(c.ni);
   if(!pairs.has(key)||depth<pairs.get(key)!.depth)pairs.set(key,{a,b,x:(pa.x+pb.x)/2/SCALE,y:(pa.y+pb.y)/2/SCALE,z:(pa.z+pb.z)/2/SCALE,depth});
  }
  g.contacts=[...pairs.keys()].sort();
  for(const c of [...pairs.values()].sort((a,b)=>a.a-b.a||a.b-b.b)){
   const apply=(from:number,to:number)=>{const b=bodies[to];sync(g.pods[to],b);const p=g.pods[to],a=sourceDegree(c.x,-c.y,p.x,-p.y)*Math.PI/180,imp=(g.fair?90000:sourceImpulse(from,to,g.mode))/RULES.mass*SCALE;b.velocity.set(Math.cos(a)*imp,Math.sin(a)*imp,0);};
   // Source zeroes linear momentum, then applies horizontal recoil; contact solver follows.
   // Native interest ordering/frequency remains unmeasured: one ordered pair each substep.
   apply(c.a,c.b);apply(c.b,c.a);g.hits++;g.lastHit={x:c.x,y:c.y,z:c.z,tick:g.tick};
  }
 };
 return{world,bodies};
}
/** Source overwrites heading each substep but retains angular velocity and a damped upright target. */
export function setBodyHeading(p:Pod,b:Body){
 const old=b.quaternion.vmult(offset);b.position.vsub(old,b.position);
 b.quaternion.setFromAxisAngle(UP,p.heading*Math.PI/4);const next=b.quaternion.vmult(offset);b.position.vadd(next,b.position);b.aabbNeedsUpdate=true;b.updateInertiaWorld(true);
 // Native dashpot strength/damping are 10/10; torque unit mapping is an approximation.
 b.torque.set(-10*b.angularVelocity.x,-10*b.angularVelocity.y,-10*b.angularVelocity.z);
 b.velocity.set(p.vx*SCALE,p.vy*SCALE,p.vz*SCALE);
}
export function advancePhysics(g:Game,physics:Physics){physics.world.step(RULES.step/RULES.substeps);for(let i=0;i<4;i++)sync(g.pods[i],physics.bodies[i]);}
/** Original deadLine is a closed 18-sided shell, not a blanket z-height clamp. */
export function touchesDeadLine(p:Pod){
 const q=new Quaternion(p.qx,p.qy,p.qz,p.qw);const verts=podData.vertices.map(v=>q.vmult(new Vec3(...v as [number,number,number])).vadd(new Vec3(p.x,p.y,p.z)));
 const points=COLLISION_SHAPES.deadLine.vertices,n=points.length/2;
 const lo=Math.min(...points.map(v=>v[2])),hi=Math.max(...points.map(v=>v[2]));
 if(verts.some(v=>v.z<=lo||v.z>=hi))return true;
 for(let i=0;i<n;i++){const a=points[i],b=points[(i+1)%n],nx=b[1]-a[1],ny=a[0]-b[0],limit=nx*a[0]+ny*a[1];if(verts.some(v=>v.x*nx+v.y*ny>=limit))return true;}
 return false;
}
