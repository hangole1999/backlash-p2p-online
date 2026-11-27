/** Backlash public-link/result adapter; never accepts session URLs or credentials. */
import { validSnapshot, type Game } from './sim/game.ts';
export const PUBLIC_HOME = new URL(location.pathname,location.origin).href;
export const ROOM_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;
export function isRoomCode(value:unknown):value is string { return typeof value==='string'&&ROOM_PATTERN.test(value); }
export function inviteUrl(code:string):string { if(!isRoomCode(code))throw new TypeError('Invalid invitation');return `${PUBLIC_HOME}#room=${code}`; }
export type InviteRead = Readonly<{kind:'none'}|{kind:'invalid'}|{kind:'invite';code:string}>;
export function readInvite(search:string,hash:string):InviteRead {
 if(typeof search!=='string'||typeof hash!=='string'||search.length>256||hash.length>256)return {kind:'invalid'};
 const query=new URLSearchParams(search),fragment=new URLSearchParams(hash.replace(/^#/,''));
 const q=query.getAll('room'),h=fragment.getAll('room');
 if(!q.length&&!h.length)return {kind:'none'};
 if(q.length+h.length!==1||q.length&&h.length)return {kind:'invalid'};
 const source=h.length?fragment:query;
 if([...source.keys()].some(k=>k!=='room')||[...source.values()].length!==1)return {kind:'invalid'};
 const code=(h[0]??q[0]);return isRoomCode(code)?{kind:'invite',code}:{kind:'invalid'};
}
export type BacklashResult = Readonly<{rank:1|2|3|4;tied:boolean;mode:'solo'|'local'|'online';stage:'foundry'|'orbit';fair:boolean}>;
/** Explicit finite fields only. No whole Game object reaches the share UI. */
export function resultFacts(game:Game,localSlot:0|1):BacklashResult|null {
 if(!validSnapshot(game)||game.phase!=='result'||game.ranks.length!==4||![0,1].includes(localSlot)||(game.mode==='solo'&&localSlot!==0))return null;
 const rank=game.ranks[localSlot] as 1|2|3|4;
 return Object.freeze({rank,tied:game.ranks.filter(r=>r===rank).length>1,mode:game.mode,stage:game.stage,fair:game.fair});
}
