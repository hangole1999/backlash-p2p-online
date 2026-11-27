import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {readyPresentation,goPresentation,resultPresentation,CollisionVisualPool,collisionOpacity,movieTick,CameraTracking,resultRotation} from './presentation.ts';
import {MenuMotion,menuPodPosition,menuPodQuaternion} from './menu-motion.ts';
import type {Game} from '../sim/game.ts';
export const POD_COLORS=['yellow','blue','red','green'] as const;
export type MenuPage='title'|'machine1'|'machine2'|'stage'|'warning';
type Binding={faces:number;texture:string|null;diffuse:number[];opacity:number;emissive:number[]};
export type Hotspot={name:string;left:number;top:number;width:number;height:number};
/** Recovered W3D geometry and material bindings. Director coordinates remain Z-up. */
export class Arena {
 readonly ready:Promise<void>;
 private renderer:T.WebGLRenderer;private world=new T.Scene();private dir=new T.Group();
 private menuWorld=new T.Scene();private menuDir=new T.Group();private hudWorld=new T.Scene();private hudDir=new T.Group();
 private camera=new T.PerspectiveCamera(33.75,4/3,1,40000);private menuCam=new T.PerspectiveCamera(34.516,4/3,1,40000);private hudCam=new T.PerspectiveCamera(30,4/3,1,40000);
 private maps:T.Object3D[]=[];private models:T.Object3D[][]=[];private shadows:T.Mesh[]=[];private menuPods:T.Object3D[]=[];
 private menuNodes=new Map<string,T.Object3D>();private hudNodes=new Map<string,T.Object3D>();private originalHUD=new Map<string,T.Vector3>();
 private textures=new Map<string,T.Texture>();private mats:Record<string,Binding[]>={};private uv:Record<string,number[][]>={};
 private seenEliminations:number[]=[];private lossNotice:{id:number;tick:number}|null=null;private menuBGSince=performance.now();private loaded=false;private width=0;private height=0;private backgrounds:T.Mesh[]=[];private menuBG:T.Mesh[]=[];private effects:T.Mesh[]=[];private collisionVisuals=new CollisionVisualPool();private floorLayers:T.Mesh[]=[];
 private page:MenuPage='title';private selection=0;private menuSince=performance.now();private menuMotion=new MenuMotion();private colorKey='';
 private effectFacing=new T.Matrix4();private effectUp=new T.Vector3(0,0,1);private tracking=[new CameraTracking(),new CameraTracking()];private disposed=false;
 constructor(private canvas:HTMLCanvasElement){
  this.renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));this.renderer.outputColorSpace=T.SRGBColorSpace;this.renderer.autoClear=false;
  for(const [scene,root]of [[this.world,this.dir],[this.menuWorld,this.menuDir],[this.hudWorld,this.hudDir]]as const){root.rotation.x=-Math.PI/2;scene.add(root);scene.background=null;}
  this.dir.add(this.camera);this.menuDir.add(this.menuCam);this.hudDir.add(this.hudCam);
  this.menuCam.position.set(0,0,250);this.hudCam.position.set(0,-250,0);this.hudCam.rotation.x=Math.PI/2;
  this.world.add(new T.AmbientLight(0xffffff,.62));const light=new T.DirectionalLight(0xffffff,.75);light.position.set(0,800,2000);this.world.add(light);
  this.menuWorld.add(new T.AmbientLight(0xffffff,1.4));const ml=new T.DirectionalLight(0xffffff,.6);ml.position.set(0,250,0);this.menuWorld.add(ml);
  this.ready=this.load().then(()=>{if(!this.disposed){this.loaded=true;this.menuSince=performance.now();this.menuBGSince=this.menuSince;this.setMenu('title',0);}});
 }
 private async texture(name:string,atlas=true){const key=name+':'+atlas;let t=this.textures.get(key);if(t)return t;
  t=await new T.TextureLoader().loadAsync('/backlash/'+encodeURIComponent(name)).catch(()=>{throw new Error('Cannot load recovered texture: '+name);});t.colorSpace=name.endsWith('_alpha.png')?T.NoColorSpace:T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.flipY=true;if(atlas)t.offset.set(.5,.5);t.needsUpdate=true;this.textures.set(key,t);return t;
 }
 private alphaTexture(name:string,atlas=true){const hasAlpha=/^(menu_01_menu_model__logo_tex|3D_06_stage__(2D_tex2?|effect[12]_tex))\.jpg$/.test(name);return hasAlpha?this.texture(name.replace(/\.jpg$/,'_alpha.png'),atlas):Promise.resolve(null);}
 private async materialize(node:T.Object3D,name:string,basic=false,color?:number){const meshes:T.Mesh[]=[];node.traverse(c=>{if(c instanceof T.Mesh)meshes.push(c);});const bindings=this.mats[name];if(!bindings)throw new Error('Missing material '+name);
  for(const c of meshes){c.geometry=c.geometry.clone();c.geometry.clearGroups();let offset=0;const materials:T.Material[]=[];
   for(const binding of bindings){let map=binding.texture?await this.texture(binding.texture):null;
    if(name==='model_pod'&&color!==undefined&&binding.texture?.includes('YellowTex')&&color!==0)map=await this.texture('3D_'+({1:'13_pod_blue',2:'11_pod_red',3:'12_pod_green'}as Record<number,string>)[color]+'.png');
    const alphaMap=binding.texture?await this.alphaTexture(binding.texture):null;
    const options={map,alphaMap,color:new T.Color(...binding.diffuse.slice(0,3)as[number,number,number]),side:T.DoubleSide,transparent:binding.opacity<1||!!alphaMap,opacity:binding.opacity,depthWrite:binding.opacity>=1&&!alphaMap};
    const material=basic?new T.MeshBasicMaterial({...options,transparent:true,depthWrite:false}):new T.MeshLambertMaterial({...options,emissive:new T.Color(...binding.emissive.slice(0,3)as[number,number,number])});
    if(name==='model_pod'&&binding.opacity<1){material.transparent=true;material.opacity=.5;material.depthWrite=false;}
    c.geometry.addGroup(offset,binding.faces*3,materials.length);offset+=binding.faces*3;materials.push(material);
   }
   if(c.geometry.index&&offset!==c.geometry.index.count)throw new Error('Recovered submesh range mismatch '+name);c.material=materials.length===1?materials[0]:materials;
  }
 }
 private async load(){
  const loader=new GLTFLoader();const [mats,uv,maps,pod,menu,hud]=await Promise.all([fetch('/backlash/materials.json').then(r=>r.json()),fetch('/backlash/hud-uv.json').then(r=>r.json()),loader.loadAsync('/backlash/3D_08_map.glb'),loader.loadAsync('/backlash/3D_07_pod.glb'),loader.loadAsync('/backlash/menu_01_menu_model.glb'),loader.loadAsync('/backlash/3D_06_stage.glb')]);this.mats=mats;this.uv=uv;
  for(const name of ['map1','map2']){const n=maps.scene.getObjectByName(name);if(!n)throw new Error(name);const c=n.clone(true);await this.materialize(c,name);this.dir.add(c);this.maps.push(c);}
  // Source map2script: two additional mapTex_4 layers on shader1, translated and rotated per movie frame.
  const casino=this.maps[1] as T.Mesh;for(let i=0;i<2;i++){const geometry=casino.geometry.clone();geometry.clearGroups();geometry.addGroup(0,this.mats.map2[0].faces*3,0);const positions=geometry.getAttribute('position'),uvs=geometry.getAttribute('uv');for(let v=0;v<positions.count;v++)uvs.setXY(v,positions.getX(v)/2592+.5,positions.getY(v)/2592+.5);uvs.needsUpdate=true;const texture=(await this.texture('3D_08_map__mapTex_4.jpg',false)).clone();texture.center.set(.5,.5);const layer=new T.Mesh(geometry,new T.MeshBasicMaterial({map:texture,transparent:true,opacity:.5,blending:i?T.AdditiveBlending:T.NormalBlending,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1-i,polygonOffsetUnits:-1-i}));casino.add(layer);this.floorLayers.push(layer);}
  const base=pod.scene.getObjectByName('model_pod');if(!base)throw new Error('model_pod');
  for(let color=0;color<4;color++){this.models[color]=[];for(let id=0;id<4;id++){const c=base.clone(true);await this.materialize(c,'model_pod',false,color);c.visible=false;this.dir.add(c);this.models[color].push(c);}const c=base.clone(true);await this.materialize(c,'model_pod',false,color);c.scale.setScalar(.2);this.menuDir.add(c);this.menuPods.push(c);}
  const kage=await this.texture('3D_14_kage.png',false);for(let i=0;i<4;i++){const s=new T.Mesh(new T.PlaneGeometry(260,260),new T.MeshBasicMaterial({map:kage,transparent:true,opacity:.5,depthWrite:false}));this.dir.add(s);this.shadows.push(s);}
  const menuObjects:T.Object3D[]=[],hudObjects:T.Object3D[]=[];menu.scene.traverse(n=>{if(this.mats[n.name])menuObjects.push(n);});hud.scene.traverse(n=>{if(n.name.startsWith('2D_'))hudObjects.push(n);});
  for(const n of menuObjects){if(!this.mats[n.name])continue;const c=n.clone(true);await this.materialize(c,n.name,true);c.visible=false;this.menuDir.add(c);this.menuNodes.set(c.name,c);}
  for(const n of hudObjects){if(!n.name.startsWith('2D_'))continue;const c=n.clone(true);await this.materialize(c,n.name,true);c.visible=false;this.hudDir.add(c);this.hudNodes.set(c.name,c);this.originalHUD.set(c.name,c.position.clone());}
  for(const [file,radius]of [['menu_03_menu4.png',5600],['menu_02_menu1.png',4800]]as const){const t=(await this.texture(file,false)).clone();t.repeat.set(4,4);const b=new T.Mesh(new T.SphereGeometry(radius,32,16),new T.MeshBasicMaterial({map:t,side:T.BackSide}));this.dir.add(b);this.backgrounds.push(b);}
  for(const [i,file]of ['menu_02_menu1.png','menu_03_menu4.png'].entries()){const t=(await this.texture(file,false)).clone();t.repeat.set(3.33,3.33);const b=new T.Mesh(new T.BoxGeometry(1500,1500,1500),new T.MeshBasicMaterial({map:t,side:T.BackSide,...(i?{blending:T.AdditiveBlending,transparent:true,opacity:.35,depthWrite:false}:{})}));this.menuDir.add(b);this.menuBG.push(b);}
  // Original IFX type-3 alpha planes, recovered separately from the RGB JPEGs.
  for(let slot=0;slot<4;slot++)for(const [i,file]of ['3D_06_stage__effect1_tex.jpg','3D_06_stage__effect2_tex.jpg'].entries()){const t=await this.texture(file,false),alphaMap=await this.alphaTexture(file,false);const e=new T.Mesh(new T.PlaneGeometry(1600,1600),new T.MeshBasicMaterial({map:t,alphaMap:i?null:alphaMap,transparent:true,blending:i?T.AdditiveBlending:T.NormalBlending,depthWrite:false,side:T.DoubleSide}));this.dir.add(e);this.effects.push(e);}
 }
 private size(){const w=this.canvas.clientWidth,h=this.canvas.clientHeight;if(w!==this.width||h!==this.height){this.width=w;this.height=h;this.renderer.setSize(w,h,false);for(const c of [this.menuCam,this.hudCam]){c.aspect=w/Math.max(1,h);c.updateProjectionMatrix();}}this.renderer.setViewport(0,0,w,h);this.renderer.setClearColor(0x000000,1);this.renderer.clear();}
 resetRound(){for(const t of this.tracking)t.reset();this.seenEliminations=[];this.lossNotice=null;this.collisionVisuals=new CollisionVisualPool();}
 setMenu(page:MenuPage,selection:number,turn=0){const previousPage=this.page;this.page=page;this.selection=selection;if(previousPage!==page||!this.loaded)this.menuSince=performance.now();if(turn)this.menuMotion.turn(selection,turn,performance.now());else if(previousPage!==page&&['machine1','machine2'].includes(page)&&previousPage!=='warning')this.menuMotion.reset(selection,performance.now());
  for(const n of this.menuNodes.values())n.visible=false;if(!this.loaded)return;
  const show=(name:string,x:number,y:number,z=0,s=1,ry=0)=>{const n=this.menuNodes.get(name);if(!n)throw new Error('Missing menu '+name);n.position.set(x,y,z);n.rotation.set(0,ry,0);n.scale.setScalar(s);n.visible=true;};
  if(page==='title'){show('title',0,20);show('1pgame',0,-10);show('2pgame',0,-25);show('copyright',0,-50);}
  else if(page==='stage'){show('stageSelect',0,50);show('image_factory',-45,0,0,1,Math.PI/4);show('image_casino',45,0,0,1,-Math.PI/4);for(const name of ['image_factory','image_casino'])this.menuNodes.get(name)!.scale.set(1,.85,.85);show('factory',-40,-40,0,1.2);show('casino',40,-40,0,1.2);show('back',-70,-60);}
  else{show('machineSelect',0,50);show(page==='machine1'?'player1':'player2',0,38);show(POD_COLORS[this.menuMotion.selection],0,-35);show('left',-35,-35);show('right',35,-35);show('ok',0,-60);show('back',-70,-60);if(page==='warning')show('warning',0,0,90,.6);}
  this.hover(null);this.menuWorld.updateMatrixWorld(true);
 }
 get menuTurning(){return this.menuMotion.turning;}
 hoverResult(name:string|null){for(const key of ['2D_restart','2D_exit'])this.hudNodes.get(key)?.traverse(c=>{if(c instanceof T.Mesh)(c.material as T.MeshBasicMaterial).color.setHex(name===key?0xff0000:0xffffff);});}
 hover(name:string|null){for(const n of this.menuNodes.values()){const pair=n.name.replace('image_',''),chosen=n.name===name||(['factory','casino'].includes(pair)&&name?.replace('image_','')===pair);n.traverse(c=>{if(c instanceof T.Mesh){const materials=Array.isArray(c.material)?c.material:[c.material];materials.forEach((m,index)=>{if(m instanceof T.MeshBasicMaterial){const image=n.name.startsWith('image_');m.color.setHex(image&&index===0?0xffffff:chosen?0xff0000:['factory','casino'].includes(pair)?0x00ff00:['left','right'].includes(n.name)?0xffff00:0xffffff);}});}});}}
 hotspots():Hotspot[]{if(!this.loaded)return[];this.menuWorld.updateMatrixWorld(true);this.menuCam.updateMatrixWorld(true);const names=this.page==='title'?['1pgame','2pgame']:this.page==='stage'?['image_factory','image_casino','factory','casino','back']:this.page==='warning'?['warning']:['left','right','ok','back'];return names.map(name=>{const n=this.menuNodes.get(name)!;const b=new T.Box3().setFromObject(n),points=[];for(const x of [b.min.x,b.max.x])for(const y of[b.min.y,b.max.y])for(const z of[b.min.z,b.max.z])points.push(new T.Vector3(x,y,z).project(this.menuCam));const l=Math.min(...points.map(p=>p.x)),r=Math.max(...points.map(p=>p.x)),t=Math.max(...points.map(p=>p.y)),d=Math.min(...points.map(p=>p.y));return{name,left:(l+1)*50,top:(1-t)*50,width:(r-l)*50,height:(t-d)*50};});}
 resultHotspots():Hotspot[]{this.hudWorld.updateMatrixWorld(true);this.hudCam.updateMatrixWorld(true);return ['2D_restart','2D_exit'].flatMap(name=>{const n=this.hudNodes.get(name);if(!n?.visible)return[];const b=new T.Box3().setFromObject(n),points=[];for(const x of [b.min.x,b.max.x])for(const y of[b.min.y,b.max.y])for(const z of[b.min.z,b.max.z])points.push(new T.Vector3(x,y,z).project(this.hudCam));const l=Math.min(...points.map(p=>p.x)),r=Math.max(...points.map(p=>p.x)),t=Math.max(...points.map(p=>p.y)),d=Math.min(...points.map(p=>p.y));return[{name,left:(l+1)*50,top:(1-t)*50,width:(r-l)*50,height:(t-d)*50}];});}
 renderMenu(now:number){this.size();if(!this.loaded)return;const machine=['machine1','machine2','warning'].includes(this.page);if(machine)this.menuMotion.advance(now);for(let color=0;color<4;color++){const c=this.menuPods[color];c.visible=machine;c.position.copy(menuPodPosition(color,this.menuMotion.orbit));c.quaternion.copy(menuPodQuaternion(this.menuMotion.spins[color]));if(machine){const label=this.menuNodes.get(POD_COLORS[color])!;label.visible=color===this.menuMotion.selection;label.position.set(0,-35,0);}}
  for(let i=0;i<this.menuBG.length;i++){const m=this.menuBG[i].material as T.MeshBasicMaterial;const steps=Math.floor((now-this.menuBGSince)/20);m.map!.offset.set(steps*.0008*(i?-1:1),i?steps*.003:0);}
  const fade=Math.min(1,(now-this.menuSince)/1250);for(const n of this.menuNodes.values())n.traverse(c=>{if(c instanceof T.Mesh){for(const m of Array.isArray(c.material)?c.material:[c.material])(m as T.MeshBasicMaterial).opacity=fade;}});this.renderer.render(this.menuWorld,this.menuCam);
 }
 private setUV(name:string,key:string){const node=this.hudNodes.get(name);let list=this.uv[key];if(!node||!list)return;if(name.endsWith('Name')&&key!=='player1')list=[list[2],list[3],list[1],list[0]];node.traverse(c=>{if(c instanceof T.Mesh){const a=c.geometry.getAttribute('uv');if(a.count===4){for(let i=0;i<4;i++)a.setXY(i,list[i][0]-.5,list[i][1]-.5);a.needsUpdate=true;}}});}
 private showHUD(name:string,z?:number){const n=this.hudNodes.get(name);if(n){n.visible=true;n.position.copy(this.originalHUD.get(name)!);if(z!==undefined)n.position.z=z;}return n;}
 private hud(g:Game){for(const n of this.hudNodes.values()){n.visible=false;n.scale.set(1,1,1);n.traverse(c=>{if(c instanceof T.Mesh)(c.material as T.MeshBasicMaterial).opacity=1;});}const ids=g.mode==='solo'?['player1','cpu1','cpu2','cpu3']:['player1','player2','cpu1','cpu2'];
  if(g.phase==='ready'||g.eliminated.length<this.seenEliminations.length){this.seenEliminations=[];this.lossNotice=null;}for(let i=this.seenEliminations.length;i<g.eliminated.length;i++){const id=g.eliminated[i];if(4-i-1!==1&&(g.mode!=='solo'||id!==0))this.lossNotice={id,tick:g.tick};}this.seenEliminations=[...g.eliminated];
  const time=String(Math.max(0,99-Math.floor(g.tick/15))).padStart(2,'0');for(const [name,key]of [['2D_time','time'],['2D_time10',g.phase==='ready'?'9':time[0]],['2D_time01',g.phase==='ready'?'9':time[1]]]as const){const n=this.showHUD(name);this.setUV(name,key);if(n&&g.mode==='local'){if(g.phase==='result')n.position.y+=50;else n.position.z-=37;}}
  for(let i=0;i<4;i++){for(const [suffix,key]of [['name',ids[i]],['color',g.pods[i].alive?POD_COLORS[g.colors[i]]:'lost']]as const){const name=`2D_${i+1}P${suffix}`;this.showHUD(name);this.setUV(name,key);}}
  const ready=readyPresentation(g.tick),go=goPresentation(g.tick);
  if(g.phase==='ready'&&ready.visible){const n=this.showHUD('2D_ready',0);n?.traverse(c=>{if(c instanceof T.Mesh)(c.material as T.MeshBasicMaterial).opacity=ready.opacity;});}
  if(g.phase==='play'&&go.visible){const n=this.showHUD('2D_go',0);if(n){n.scale.set(go.scale,1,go.scale);n.traverse(c=>{if(c instanceof T.Mesh)(c.material as T.MeshBasicMaterial).opacity=go.opacity;});}}
  if(g.phase==='play'){for(let i=0;i<(g.mode==='solo'?1:2);i++)if(!g.pods[i].alive)this.showHUD(`2D_${i+1}Plost`,g.mode==='solo'?15:i?-20:25);if(!g.pods[0].alive&&(g.mode==='solo'||!g.pods[1].alive))this.showHUD('2D_pressR',g.mode==='solo'?7:g.eliminated.indexOf(1)>g.eliminated.indexOf(0)?-28:17);}
  if(g.phase==='play'&&this.lossNotice&&g.tick-this.lossNotice.tick<60){const n=this.showHUD('2D_'+ids[this.lossNotice.id]+'Lost_B',0);if(n)n.position.set(0,-50,0);}
  if(g.phase==='result'){
   const tied=g.ranks.filter(r=>r===1).length>1,age=g.resultTick;const order=g.pods.map(p=>p.id).sort((a,b)=>g.ranks[a]-g.ranks[b]||a-b);
   const presentation=resultPresentation(age,tied);
   if(presentation.gameset){const n=this.showHUD('2D_gameset',0);if(n){n.scale.setScalar(presentation.scale);n.traverse(c=>{if(c instanceof T.Mesh)(c.material as T.MeshBasicMaterial).opacity=presentation.opacity;});}}else if(presentation.win)this.showHUD('2D_win'+(ids[order[0]].startsWith('cpu')?ids[order[0]].toUpperCase():ids[order[0]]),0);
   else{this.showHUD('2D_juni');for(let i=0;i<4;i++){const rank=['1st','2nd','3rd','4th'][i],id=order[i];for(const[suffix,key]of [['Name',ids[id]],['Color',POD_COLORS[g.colors[id]]],['',['1st','2nd','3rd','4th'][g.ranks[id]-1]]]as const){const name='2D_'+rank+suffix;this.showHUD(name);this.setUV(name,key);}}}
   if(age>=(tied?225:285)){this.showHUD('2D_restart',0);this.showHUD('2D_exit',0);}
  }
 }
 render(g:Game,alpha:number,follow=0,previous?:Game){this.size();if(!this.loaded)return;this.maps.forEach((m,i)=>m.visible=i===(g.stage==='foundry'?0:1));this.backgrounds.forEach((m,i)=>m.visible=i===(g.stage==='foundry'?0:1));
  for(let i=0;i<this.floorLayers.length;i++){const t=(this.floorLayers[i].material as T.MeshBasicMaterial).map!;const frames=movieTick(g);t.offset.set(frames*(i?-.001:.003),frames*(i?-.002:.002));t.rotation=i?0:frames*.2*Math.PI/180;}
  const key=g.colors.join(',');if(this.colorKey!==key){this.models.flat().forEach(n=>n.visible=false);this.colorKey=key;}
  const result=g.phase==='result'&&g.resultTick>=105,order=g.pods.map(p=>p.id).sort((a,b)=>g.ranks[a]-g.ranks[b]||a-b),single=g.ranks.filter(r=>r===1).length===1;
  for(const bg of this.backgrounds)bg.rotation.z=result?resultRotation(g.resultTick).background:0;
  for(const p of g.pods){const old=previous?.pods[p.id];const o=this.models[g.colors[p.id]][p.id],s=this.shadows[p.id],mix=(a:number,b:number)=>T.MathUtils.lerp(a,b,alpha);o.visible=p.z>-7000;o.position.set(mix(old?.x??p.x,p.x),mix(old?.y??p.y,p.y),mix(old?.z??p.z,p.z));const q=new T.Quaternion(p.qx,p.qy,p.qz,p.qw);if(old)q.slerpQuaternions(new T.Quaternion(old.qx,old.qy,old.qz,old.qw),q,alpha);o.quaternion.copy(q);s.position.set(o.position.x,o.position.y,25);s.visible=Math.hypot(p.x,p.y,p.z)<1300;
   if(result){const i=order.indexOf(p.id);o.visible=!single||i===0;s.visible=o.visible;o.position.set(...(single?[0,0,50]:[[0,-800,50],[0,800,50],[800,0,50],[-800,0,50]][i])as[number,number,number]);o.rotation.set(0,0,single?0:[0,Math.PI,Math.PI/2,-Math.PI/2][i]);s.position.set(o.position.x,o.position.y,15);}
  }
  const events=this.collisionVisuals.update(g.tick+(g.phase==='result'?g.resultTick:0),g.hits,g.lastHit&&g.phase==='result'?{...g.lastHit,tick:g.tick+g.resultTick}:g.lastHit,g.phase==='ready');
  const draw=(id:number,y:number,h:number)=>{const p=g.pods[id],track=this.tracking[id];if(g.phase==='ready')track.reset(p.x,p.y);else track.update({...this.models[g.colors[id]][id].position,alive:p.alive},g.pods.filter(p=>p.alive).map(p=>this.models[g.colors[p.id]][p.id].position),movieTick(g));
   const intro=g.phase==='ready'?Math.min(1,g.tick/50):1,sign=id===1?-1:1;this.camera.fov=g.mode==='local'?20:33.75;this.camera.aspect=this.width/h;this.camera.rotation.order='ZYX';this.camera.position.set(track.x,track.y+sign*T.MathUtils.lerp(-2600,-1800,intro),T.MathUtils.lerp(1600,620,intro));this.camera.rotation.set(T.MathUtils.lerp(50,70,intro)*Math.PI/180,0,id===1?Math.PI:0);
   if(result){const angle=resultRotation(g.resultTick).camera;const x=single?675:277,yy=single?317:2632;this.camera.position.set(x*Math.cos(angle)-yy*Math.sin(angle),x*Math.sin(angle)+yy*Math.cos(angle),single?289:612);this.camera.rotation.set((single?75:76.5)*Math.PI/180,0,(single?115:173)*Math.PI/180+angle);}
   // Orient each effect for the camera being drawn, including both split-screen views.
   for(let slot=0;slot<4;slot++)for(let i=0;i<2;i++){const e=this.effects[slot*2+i],event=events[slot];e.visible=!!event&&(g.phase==='play'||g.phase==='result'&&g.resultTick<105);if(event){const ticks=g.tick+(g.phase==='result'?g.resultTick:0)-event.tick,age=ticks/30;e.position.set(event.x,event.y,event.z+30);e.quaternion.setFromRotationMatrix(this.effectFacing.lookAt(this.camera.position,e.position,this.effectUp));e.scale.setScalar(.1+Math.floor(age/.02)*(i?.12:.08));(e.material as T.MeshBasicMaterial).opacity=(i?1:.8)*collisionOpacity(ticks);}}
   this.camera.updateProjectionMatrix();this.renderer.setViewport(0,y,this.width,h);this.renderer.setScissor(0,y,this.width,h);this.renderer.render(this.world,this.camera);};

  this.renderer.setScissorTest(true);if(g.mode==='local'){draw(0,Math.floor(this.height/2)+1,Math.floor(this.height/2)-1);draw(1,0,Math.floor(this.height/2)-1);}else draw(follow,0,this.height);this.renderer.setScissorTest(false);this.renderer.setViewport(0,0,this.width,this.height);this.renderer.clearDepth();this.hud(g);this.renderer.render(this.hudWorld,this.hudCam);
 }
 destroy(){this.disposed=true;const geos=new Set<T.BufferGeometry>(),mats=new Set<T.Material>();for(const scene of[this.world,this.menuWorld,this.hudWorld])scene.traverse(o=>{if(o instanceof T.Mesh){geos.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])mats.add(m);}});geos.forEach(g=>g.dispose());const textures=new Set<T.Texture>(this.textures.values());for(const m of mats)for(const v of Object.values(m))if(v instanceof T.Texture)textures.add(v);mats.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());this.renderer.dispose();}
}
