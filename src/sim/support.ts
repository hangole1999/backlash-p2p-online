import type {World,Body,GSSolver,ContactEquation,FrictionEquation} from 'cannon-es';
import {RULES} from './rules.ts';

/** The normal solver still owns support, edges, landing and vertical motion. */
export function prepareFriction(world:World,floor:Body,solver:GSSolver):()=>void {
 const supported=new Map<Body,ContactEquation[]>();
 for(const c of world.contacts){
  const pod=c.bi===floor?c.bj:c.bj===floor?c.bi:null;
  const normalZ=c.bi===floor?c.ni.z:-c.ni.z;
  if(!pod||normalZ<.999||Math.hypot(pod.quaternion.x,pod.quaternion.y)>=1e-4)continue;
  const contacts=supported.get(pod)??[];contacts.push(c);supported.set(pod,contacts);
 }
 const groups=new Map<string,FrictionEquation[]>();
 for(let i=0;i<world.frictionEquations.length;i+=2){
  const first=world.frictionEquations[i],second=world.frictionEquations[i+1];
  const top=second&&Math.abs(first.t.cross(second.t).z)>.999;
  for(const f of [first,second]){
   if(!f)continue;
   const pod=f.bi===floor?f.bj:f.bj===floor?f.bi:null;
   if(top&&pod&&supported.has(pod)){
    // The source scripts overwrite the body's upright rotation every callback.
    // Pitching that body with floor drag and resetting its pose on the next
    // callback injects contact-correction energy. Use translational support
    // drag at its centre instead. Pod impacts and edge normals keep their arms.
    solver.removeEquation(f);continue;
   }
   const key=`${f.bi.index}:${f.bj.index}:${f.t.x.toFixed(5)}:${f.t.y.toFixed(5)}:${f.t.z.toFixed(5)}`;
   const group=groups.get(key)??[];group.push(f);groups.set(key,group);
  }
 }
 // Cannon 0.20 supplies mu*m*g as slipForce, while GS clamps accumulated
 // impulses directly. Convert force to this substep's impulse, shared across
 // the manifold instead of duplicating a full body's budget at every vertex.
 for(const group of groups.values())for(const f of group){
  const scale=world.dt/group.length;f.minForce*=scale;f.maxForce*=scale;
 }
 return()=>{
  for(const [pod,contacts] of supported){
   const normalImpulse=contacts.reduce((sum,c)=>sum+Math.max(0,c.multiplier)*world.dt,0);
   const speed=Math.hypot(pod.velocity.x,pod.velocity.y);
   if(!speed)continue;
   // Coulomb friction from the actual supporting load, with one isotropic
   // budget. It removes energy and cannot reverse velocity or alter z.
   const factor=Math.max(0,1-RULES.friction*normalImpulse/(pod.mass*speed));
   pod.velocity.x*=factor;pod.velocity.y*=factor;
  }
 };
}
