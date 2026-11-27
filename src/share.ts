import {t} from './i18n/index.ts';
let active:HTMLDialogElement|null=null;
export function closeSharePanel(){active?.close();}
export function openLinkShare(room:string|undefined,title:string){
 closeSharePanel();
 const opener=document.activeElement instanceof HTMLElement?document.activeElement:null;
 const url=new URL(location.pathname,location.origin);if(room)url.hash='room='+room;
 const dialog=document.createElement('dialog');dialog.className='public-share';
 const heading=document.createElement('h2');heading.textContent=title;
 const link=document.createElement('input');link.readOnly=true;link.value=url.href;link.setAttribute('aria-label',t('room.copy'));link.onclick=()=>link.select();
 const copy=document.createElement('button');copy.textContent=t('room.copy');
 const native=document.createElement('button');native.textContent=t('nav.shareGame');native.hidden=!navigator.share;
 const status=document.createElement('p');status.setAttribute('role','status');
 copy.onclick=()=>{void navigator.clipboard.writeText(url.href).then(()=>{status.textContent=t('room.copy');link.select();}).catch(()=>{link.select();status.textContent=url.href;});};
 native.onclick=()=>{void navigator.share({title,url:url.href}).catch(()=>{});};
 const close=document.createElement('button');close.textContent='×';close.setAttribute('aria-label',t('nav.close'));close.onclick=()=>dialog.close();
 dialog.append(close,heading,link,copy,native,status);dialog.addEventListener('close',()=>{if(active===dialog)active=null;dialog.remove();opener?.focus();},{once:true});
 document.body.append(dialog);active=dialog;dialog.showModal();
}
