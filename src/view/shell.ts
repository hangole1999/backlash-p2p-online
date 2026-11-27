import {t,put,onLanguageChange} from '../i18n/index.ts';
/** Native page controls around the recovered game canvas. No storage or network requests. */
export function installShell(openOptions:()=>void,room:()=>string|null){
 const get=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
 get('more-button').onclick=openOptions;
 const originalNotice=get('original-notice');
 const measureOriginalNotice=()=>{const height=originalNotice.getBoundingClientRect().height;if(height>0)document.documentElement.style.setProperty('--original-notice-height',Math.ceil(height)+'px');};
 new ResizeObserver(measureOriginalNotice).observe(originalNotice);measureOriginalNotice();
 const touch=get<HTMLInputElement>('touch-toggle');touch.checked=matchMedia('(pointer:coarse)').matches;
 const updateTouch=()=>{document.body.dataset.touch=String(touch.checked);};touch.onchange=updateTouch;updateTouch();
 const viewport=()=>{const v=window.visualViewport;document.documentElement.style.setProperty('--visible-height',(v?.height??innerHeight)+'px');document.documentElement.style.setProperty('--visual-top',(v?.offsetTop??0)+'px');};
 const editing=()=>!!document.activeElement?.matches('input:not([type=checkbox]),textarea,select');
 const layout=()=>{if(!editing())document.body.dataset.layout=innerWidth>innerHeight?'landscape':'portrait';};
 document.addEventListener('focusin',()=>{if(editing()&&document.body.dataset.editing!=='true'){document.documentElement.style.setProperty('--game-width',get('app').getBoundingClientRect().width+'px');document.body.dataset.editing='true';}});
 document.addEventListener('focusout',()=>requestAnimationFrame(()=>{if(!editing()){document.body.dataset.editing='false';layout();}}));
 viewport();layout();window.visualViewport?.addEventListener('resize',viewport);window.visualViewport?.addEventListener('scroll',viewport);window.addEventListener('resize',()=>{viewport();layout();});
 const fullscreen=get<HTMLButtonElement>('fullscreen');fullscreen.hidden=!document.fullscreenEnabled;
 fullscreen.onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();get<HTMLDialogElement>('options').close();}catch{put(get('option-status'),'shell.fullscreenFailed');}};
 onLanguageChange(()=>{fullscreen.textContent=t(document.fullscreenElement?'nav.exitFullscreen':'nav.fullscreen');});
 document.addEventListener('fullscreenchange',()=>{fullscreen.textContent=t(document.fullscreenElement?'nav.exitFullscreen':'nav.fullscreen');});
 get('copy-room').onclick=async()=>{const code=room();if(!code)return;try{await navigator.clipboard.writeText(code);if(room()===code){put(get('copy-room'),'room.copied');put(get('shell-status'),'shell.copied');}}catch{put(get('shell-status'),'shell.manualCopy');}};
}
