import { playerName } from '../player-identity.ts';
import {t,put,onLanguageChange} from '../i18n/index.ts';
import {recentFeed,FEED_LIFETIME,type FeedEntry} from './feed.ts';
import type {Session} from '../net/session.ts';
import {CHAT_LIMIT,CHAT_HISTORY,normalizeChatText,validChatMessage,isChatSubmitKey,type ChatMessage} from './protocol.ts';
/** One ephemeral log per authenticated room; server echoes are the only displayed messages. */
export class RoomChat {
 private session:Session|null=null;private rows:ChatMessage[]=[];private ids=new Set<string>();private pending:{request:number;draft:string}|null=null;
 private failed:{request:number;draft:string}|null=null;private opened=false;private composing=false;private muted=false;private unread=0;
 private recent:FeedEntry[]=[];private feedTimer:ReturnType<typeof setTimeout>|null=null;private feed=document.getElementById('chat-feed')!;
 private panel=document.getElementById('chat-panel')!;private log=document.getElementById('chat-log')!;
 private input=document.getElementById('chat-input')as HTMLTextAreaElement;private send=document.getElementById('chat-send')as HTMLButtonElement;
 private button=document.getElementById('chat-button')as HTMLButtonElement;private lobbyButton=document.getElementById('lobby-chat-button')as HTMLButtonElement;
 private feedback=document.getElementById('chat-feedback')!;private fresh=document.getElementById('chat-new')as HTMLButtonElement;
 get typing(){return document.activeElement===this.input;}get isOpen(){return this.opened;}
 constructor(private release:()=>void,private gameActive:()=>boolean){
  this.button.onclick=this.lobbyButton.onclick=()=>this.opened?this.close():this.open();
  document.getElementById('chat-close')!.onclick=()=>this.close();
  document.getElementById('chat-mute')!.onclick=()=>{this.muted=!this.muted;const b=document.getElementById('chat-mute')!;b.setAttribute('aria-pressed',String(this.muted));b.textContent=t(this.muted?'chat.unmute':'chat.mute');this.log.setAttribute('aria-live',this.muted?'off':'polite');if(this.muted)this.unread=0;this.badges();this.renderFeed();};
  this.input.onfocus=()=>this.release();this.input.oninput=()=>{put(this.feedback,null);this.update();};
  this.input.addEventListener('compositionstart',()=>{this.composing=true;});this.input.addEventListener('compositionend',()=>{this.composing=false;this.update();});
  this.input.addEventListener('keydown',e=>{if(isChatSubmitKey(e,this.composing)){e.preventDefault();e.stopPropagation();this.submit();}});
  document.getElementById('chat-form')!.onsubmit=e=>{e.preventDefault();if(!this.composing)this.submit();};
  this.fresh.onclick=()=>this.bottom();this.log.onscroll=()=>{if(this.opened&&this.atBottom())this.bottom(false);};
  window.addEventListener('keydown',e=>{if(e.isComposing||this.composing||e.keyCode===229)return;const dialog=document.querySelector('dialog[open]');if(dialog&&dialog.id!=='online')return;
   if(e.key==='Escape'&&this.opened){e.preventDefault();e.stopImmediatePropagation();this.close();return;}
   if(dialog)return;
   if(e.key==='Enter'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&this.session?.canChat&&!(e.target as Element)?.closest('input,textarea,select,button,a,[contenteditable]')){e.preventDefault();e.stopImmediatePropagation();this.open();}
  },true);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&this.opened&&this.atBottom())this.bottom(false);});
  onLanguageChange(()=>{this.update();document.getElementById('chat-mute')!.textContent=t(this.muted?'chat.unmute':'chat.mute');this.rows.forEach((m,i)=>{const who=this.log.children[i]?.querySelector('.chat-author');if(who)who.textContent=playerName(m.author==='host'?'P1':'P2',m.author)+(m.author===this.session?.role?' · '+t('chat.me'):'');});});
  this.update();
 }
 bind(session:Session|null){if(this.session===session){this.update();return;}this.close(false);this.session=session;this.rows=[];this.ids.clear();this.pending=null;this.failed=null;this.input.value='';this.recent=[];if(this.feedTimer)clearTimeout(this.feedTimer);this.feedTimer=null;this.renderFeed();put(this.feedback,null);this.log.replaceChildren();this.unread=0;this.muted=false;this.log.setAttribute('aria-live','polite');const mute=document.getElementById('chat-mute')!;mute.setAttribute('aria-pressed','false');mute.textContent=t('chat.mute');
  if(session){session.onChat=m=>{if(this.session===session)this.receive(m);};session.onChatState=()=>{if(this.session===session)this.update();};session.onChatResult=r=>{if(this.session!==session||r.request!==this.pending?.request)return;const pending=this.pending;this.pending=null;if(r.ok){if(this.input.value===pending.draft)this.input.value='';put(this.feedback,null);}else{this.failed=pending;put(this.feedback,r.code==='rate'?'chat.rate':r.code==='invalid'?'chat.invalid':r.code==='timeout'?'chat.timeout':'chat.failed');}this.update();};}
  this.update();
 }
 open(){if(!this.session)return;this.opened=true;const lobby=document.getElementById('online')as HTMLDialogElement;const target=lobby.open?document.getElementById('lobby-chat-slot')!:document.getElementById('viewport')!;target.append(this.panel);this.panel.hidden=false;document.body.dataset.chat=lobby.open?'lobby':'open';this.release();this.bottom();this.update();this.input.focus();}
 close(focus=true){if(!this.opened)return;this.opened=false;this.composing=false;this.panel.hidden=true;document.body.dataset.chat='closed';this.release();this.badges();if(focus){if(this.gameActive())document.getElementById('arena')!.focus();else(this.lobbyButton.hidden?this.button:this.lobbyButton).focus();}}
 private atBottom(){return this.log.scrollHeight-this.log.scrollTop-this.log.clientHeight<28;}
 private bottom(scroll=true){if(scroll)this.log.scrollTop=this.log.scrollHeight;if(!this.atBottom()&&!scroll)return;this.unread=0;this.fresh.hidden=true;this.badges();}
 private badges(){const suffix=!this.muted&&this.unread?` (${Math.min(99,this.unread)})`:'';this.button.textContent=this.lobbyButton.textContent=t('chat.title')+suffix;this.button.setAttribute('aria-label',t('chat.title')+suffix);this.button.dataset.unread=!this.muted&&this.unread?String(Math.min(99,this.unread)):'';this.button.title=t('chat.title')+' [Enter]'+suffix;this.button.setAttribute('aria-expanded',String(this.opened));this.lobbyButton.setAttribute('aria-expanded',String(this.opened));this.fresh.textContent=t('chat.new',{n:this.unread});if(!this.opened&&this.unread&&!this.muted)put(document.getElementById('chat-announcement')!,'chat.unread',{n:this.unread});else put(document.getElementById('chat-announcement')!,null);}
 private receive(message:ChatMessage){if(!validChatMessage(message)||this.ids.has(message.id))return;if(message.author===this.session?.role&&message.request===this.failed?.request&&!this.pending){if(this.input.value===this.failed.draft)this.input.value='';this.failed=null;put(this.feedback,'chat.confirmed');}const follow=this.atBottom(),top=this.log.scrollTop;this.ids.add(message.id);this.rows.push(message);this.recent.push({message,at:performance.now()});this.renderFeed();
  const row=document.createElement('li'),who=document.createElement('span'),text=document.createElement('span');who.className='chat-author';who.dataset.color=String(message.author===this.session?.role?this.session.localColor:this.session?.remoteColor);who.textContent=playerName(message.author==='host'?'P1':'P2',message.author)+(message.author===this.session?.role?' · '+t('chat.me'):'');text.className='chat-text';text.textContent=message.text;row.append(who,text);this.log.append(row);
  let removed=0;if(this.rows.length>CHAT_HISTORY){this.ids.delete(this.rows.shift()!.id);const first=this.log.firstElementChild!;removed=first.getBoundingClientRect().height;first.remove();}
  if(this.opened&&follow&&!document.hidden)this.bottom();else{this.log.scrollTop=Math.max(0,top-removed);if(message.author!==this.session?.role&&!this.muted){this.unread++;if(this.opened)this.fresh.hidden=false;else put(document.getElementById('chat-announcement')!,'chat.unread',{n:this.unread});}}
  this.update();
 }
 private renderFeed(){
  if(this.feedTimer)clearTimeout(this.feedTimer);this.feedTimer=null;
  const now=performance.now();this.recent=recentFeed(this.recent,now);this.feed.replaceChildren();
  this.feed.hidden=this.muted||!this.recent.length||!this.session;
  if(!this.feed.hidden)for(const {message:m} of this.recent){const row=document.createElement('li'),who=document.createElement('b'),body=document.createElement('span');who.textContent=playerName(m.author==='host'?'P1':'P2',m.author);who.dataset.color=String(m.author===this.session?.role?this.session.localColor:this.session?.remoteColor);body.textContent=m.text;row.append(who,body);this.feed.append(row);}
  if(this.recent.length)this.feedTimer=setTimeout(()=>this.renderFeed(),Math.max(1,this.recent[0].at+FEED_LIFETIME-now));
 }
 private submit(){if(this.composing||this.pending||!this.session?.canChat)return;const text=normalizeChatText(this.input.value);if(text===null){put(this.feedback,'chat.limit',{n:CHAT_LIMIT});return;}this.bottom();const request=this.session.sendChat(text);if(request===null){put(this.feedback,'chat.unavailable');return;}this.pending={request,draft:this.input.value};put(this.feedback,'chat.sending');this.update();}
 private update(){const n=this.session,available=!!n?.canChat;this.panel.dataset.available=String(available);document.getElementById('chat-mute')!.title=t(this.muted?'chat.unmute':'chat.mute');const visible=!!n&&(n.status==='connected'||n.status==='recovering'||this.rows.length>0||this.opened);this.button.hidden=this.lobbyButton.hidden=!visible;this.send.disabled=!available||!!this.pending||normalizeChatText(this.input.value)===null;this.input.readOnly=!available;if(!this.panel.hidden){this.input.style.height='auto';this.input.style.height=Math.min(this.input.scrollHeight,matchMedia('(max-width:600px)').matches?54:72)+'px';}
  put(document.getElementById('chat-connection')!,available?'chat.retention':n?.status==='lost'||n?.status==='closed'?'chat.closed':'chat.offline',{n:CHAT_HISTORY});
  document.getElementById('chat-count')!.textContent=`${Array.from(this.input.value.normalize('NFC')).length}/${CHAT_LIMIT}`;document.getElementById('chat-empty')!.hidden=this.rows.length>0;this.badges();
 }
}
