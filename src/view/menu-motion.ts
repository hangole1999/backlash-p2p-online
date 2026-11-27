import {Euler, Quaternion, Vector3} from 'three';

const ORDER=[0,2,3,1]; // yellow, red, green, blue around podNull_parent
const RAD=Math.PI/180;
const BASE=new Quaternion().setFromEuler(new Euler(80*RAD,0,Math.PI,'ZYX'));
const LOCAL_Z=new Vector3(0,0,1);

/** Director stepFrame: 5° about the pod's own Z; never about the screen Z. */
export function menuPodQuaternion(spinDegrees:number){
 return BASE.clone().multiply(new Quaternion().setFromAxisAngle(LOCAL_Z,spinDegrees*RAD));
}

/** Nulls orbit about the parent's local Y after its 10° X tilt. */
export function menuPodPosition(color:number,orbitDegrees:number){
 const a=(ORDER.indexOf(color)*90+orbitDegrees)*RAD;
 return new Vector3(Math.sin(a)*50,-Math.cos(a)*Math.sin(10*RAD)*50,20+Math.cos(a)*Math.cos(10*RAD)*50);
}

/** Source rotatepod is 20 movie frames × 4.5°, with input locked until done. */
export class MenuMotion {
 selection=0;orbit=0;spins=[0,0,0,0];
 private frame=0;private epoch=0;private remaining=0;private target=0;private direction=0;
 get turning(){return this.remaining>0;}
 reset(selection:number,now:number){this.selection=selection;this.orbit=-ORDER.indexOf(selection)*90;this.spins.fill(0);this.frame=0;this.epoch=now;this.remaining=0;}
 turn(selection:number,direction:number,now:number){this.advance(now);if(this.turning)return;this.target=selection;this.direction=direction;this.remaining=20;}
 advance(now:number){
  const frame=Math.max(this.frame,Math.floor((now-this.epoch)*30/1000));let steps=frame-this.frame;this.frame=frame;
  // At most twenty transition frames; stationary spins can be advanced in one operation.
  while(steps>0&&this.remaining>0){this.spins.fill(0);this.orbit-=this.direction*4.5;if(--this.remaining===0)this.selection=this.target;this.spins[this.selection]=5;steps--;}
  this.spins[this.selection]=(this.spins[this.selection]+steps*5)%360;
 }
}
