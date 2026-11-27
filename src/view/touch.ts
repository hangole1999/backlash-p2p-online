/** Eight directions using the existing up/down/left/right bits. */
export function touchDirection(x:number,y:number,radius:number):number {
 if(![x,y,radius].every(Number.isFinite)||radius<=0||Math.hypot(x,y)<radius*.16)return 0;
 const angle=Math.atan2(y,x),sector=(Math.round(angle/(Math.PI/4))+8)%8;
 return [8,10,2,6,4,5,1,9][sector];
}
/** One captured thumb can slide between directions without lifting. */
export function installTouchPad(pad:HTMLElement,change:(id:number,bits:number)=>void,enabled:()=>boolean){
 let active:number|null=null;
 const paint=(bits:number,x=0,y=0)=>{pad.style.setProperty('--thumb-x',x+'px');pad.style.setProperty('--thumb-y',y+'px');for(const b of pad.querySelectorAll<HTMLElement>('[data-bit]'))b.dataset.active=String(!!(bits&Number(b.dataset.bit)));};
 const release=()=>{if(active===null)return;const id=active;active=null;change(id,0);paint(0);if(pad.hasPointerCapture(id))pad.releasePointerCapture(id);};
 const move=(e:PointerEvent)=>{if(active!==e.pointerId)return;if(!enabled()){release();return;}const r=pad.getBoundingClientRect(),radius=Math.min(r.width,r.height)/2,x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2,distance=Math.hypot(x,y),limit=radius*.45,scale=distance>limit?limit/distance:1,bits=touchDirection(x,y,radius);paint(bits,x*scale,y*scale);change(e.pointerId,bits);};
 pad.addEventListener('pointerdown',e=>{if(active!==null||!enabled()||e.button!==0)return;e.preventDefault();active=e.pointerId;pad.setPointerCapture(e.pointerId);move(e);});
 pad.addEventListener('pointermove',move);
 for(const event of ['pointerup','pointercancel','lostpointercapture']as const)pad.addEventListener(event,e=>{if(e.pointerId===active)release();});
 for(const b of pad.querySelectorAll<HTMLButtonElement>('[data-bit]')){
  b.addEventListener('keydown',e=>{if((e.code==='Space'||e.code==='Enter')&&enabled()){e.preventDefault();e.stopPropagation();const bits=Number(b.dataset.bit);change(-1,bits);paint(bits);}});
  b.addEventListener('keyup',e=>{if(e.code==='Space'||e.code==='Enter'){e.preventDefault();e.stopPropagation();change(-1,0);paint(0);}});
  b.addEventListener('blur',()=>{change(-1,0);paint(0);});
 }
 return ()=>{release();change(-1,0);paint(0);};
}
