/** Source-scale state shared by the script and contact solver, with no engine dependency. */
export const RULES = Object.freeze({ hz:30, step:0.033, substeps:8, radius:1296, podRadius:95, mass:40, friction:1, gravity:1881, floorZ:51.86, durationTicks:1485, introTicks:50, readyTicks:95 });
export type Mode = 'solo'|'local'|'online';
export type Stage = 'foundry'|'orbit';
export type Pod = {id:number;x:number;y:number;z:number;vx:number;vy:number;vz:number;heading:number;accel:number;alive:boolean;aiTick:number;target:number;qx:number;qy:number;qz:number;qw:number;wx:number;wy:number;wz:number};
export type Game = {version:3;colors:number[];resultTick:number;seed:number;tick:number;mode:Mode;stage:Stage;phase:'ready'|'play'|'result';pods:Pod[];eliminated:number[];ranks:number[];contacts:string[];hits:number;lastHit:{x:number;y:number;z:number;tick:number}|null;fair:boolean};
