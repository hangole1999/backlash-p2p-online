/** Public text/packet shape only. Protected-identity corpus belongs exclusively to the Worker. */
export const CHAT_LIMIT=120,CHAT_HISTORY=80;
export type ChatAuthor='host'|'guest';
export type ChatMessage={id:string;request:number;author:ChatAuthor;text:string};
export type ChatResult={request:number;ok:boolean;code?:'invalid'|'rate'|'unavailable'|'timeout'};
export function normalizeChatText(value:unknown):string|null{
 if(typeof value!=='string'||value.length>512)return null;
 const text=value.normalize('NFC').replace(/\r\n?/g,'\n').replace(/[^\S\n]+/gu,' ').trim();
 if(!text||Array.from(text).length>CHAT_LIMIT||text.split('\n').length>3||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(text))return null;
 return text;
}
export function chatRequest(value:unknown):value is number{return Number.isSafeInteger(value)&&Number(value)>0&&Number(value)<=0x7fffffff;}
export function validChatMessage(v:unknown):v is ChatMessage{
 if(!v||typeof v!=='object')return false;const m=v as ChatMessage;
 return typeof m.id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(m.id)&&chatRequest(m.request)&&(m.author==='host'||m.author==='guest')&&typeof m.text==='string'&&normalizeChatText(m.text)===m.text;
}
export function isChatSubmitKey(e:{key:string;shiftKey:boolean;isComposing:boolean;keyCode?:number},composing=false){return e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!composing&&e.keyCode!==229;}
