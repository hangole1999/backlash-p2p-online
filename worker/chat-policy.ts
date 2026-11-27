import {normalizeChatText,chatRequest,type ChatAuthor,type ChatMessage} from '../src/chat/protocol.ts';
export type ChatBudget={tokens:number;at:number;last:number};
export type ChatDecision={ok:true;text:string}|{ok:false;code:'invalid'|'rate'};
/** Three-message burst, one replenished per 1.2s, monotonic per authenticated socket. */
export function checkChat(value:Record<string,unknown>,budget:ChatBudget,now:number):ChatDecision{
 if(!chatRequest(value.request)||value.request<=budget.last)return{ok:false,code:'invalid'};
 budget.last=value.request;budget.tokens=Math.min(3,budget.tokens+Math.max(0,now-budget.at)/1200);budget.at=now;
 if(budget.tokens<1)return{ok:false,code:'rate'};budget.tokens--;
 const text=normalizeChatText(value.text);if(text===null)return{ok:false,code:'invalid'};
 const display=normalizeChatText(text);
 if(display===null)return{ok:false,code:'invalid'};
 return{ok:true,text:display};
}
export function authoredChat(author:ChatAuthor,request:number,text:string):ChatMessage{return{id:crypto.randomUUID(),request,author,text:text};}
