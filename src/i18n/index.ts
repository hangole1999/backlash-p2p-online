import ru from './locales/ru.json' with {type:'json'};
import uz from './locales/uz.json' with {type:'json'};
import hi from './locales/hi.json' with {type:'json'};
import id from './locales/id.json' with {type:'json'};
import vi from './locales/vi.json' with {type:'json'};
import it from './locales/it.json' with {type:'json'};
import tr from './locales/tr.json' with {type:'json'};
import { localeHint } from '../locale-hint.ts';
import ko from './locales/ko.json' with {type:'json'};
import en from './locales/en.json' with {type:'json'};
import ja from './locales/ja.json' with {type:'json'};
import hans from './locales/zh-Hans.json' with {type:'json'};
import hant from './locales/zh-Hant.json' with {type:'json'};
import es from './locales/es.json' with {type:'json'};
import pt from './locales/pt-BR.json' with {type:'json'};
import fr from './locales/fr.json' with {type:'json'};
import de from './locales/de.json' with {type:'json'};
export const LOCALES=[['ko','한국어'],['en','English'],['ja','日本語'],['zh-Hans','简体中文'],['zh-Hant','繁體中文'],['es','Español'],['pt-BR','Português (Brasil)'],['fr','Français'],['de','Deutsch'],['ru','Русский'],['uz','O‘zbekcha'],['hi','हिन्दी'],['id','Bahasa Indonesia'],['vi','Tiếng Việt'],['it','Italiano'],['tr','Türkçe']] as const;
export type Locale=typeof LOCALES[number][0];export type Key=keyof typeof en;
export const MESSAGES:Record<Locale,Record<Key,string>>={ko,en,ja,'zh-Hans':hans,'zh-Hant':hant,es,'pt-BR':pt,fr,de,ru,uz,hi,id,vi,it,tr};
export const LOCALE_KEY='bump-bounce.locale.v1';
let locale:Locale='ko';
const listeners=new Set<()=>void>();
const bindings=new Map<HTMLElement,{key:Key,params:Record<string,string|number>}>();
export function matchLocale(value:unknown):Locale|null{
 if(typeof value!=='string'||value.length>40)return null;
 const tag=value.replaceAll('_','-').toLowerCase();
 if(/^zh(?:-|$)/.test(tag)){if(/(?:^|-)hans(?:-|$)/.test(tag))return'zh-Hans';if(/(?:^|-)(hant|tw|hk|mo)(?:-|$)/.test(tag))return'zh-Hant';return'zh-Hans';}
 const base=tag.split('-')[0];if(base==='pt')return'pt-BR';if(base==='in')return'id';
 return (LOCALES.find(([id])=>id===base)?.[0])??null;
}
export function resolveLocale(saved:unknown,languages:readonly string[]):Locale{
 if(typeof saved==='string'&&LOCALES.some(([id])=>id===saved))return saved as Locale;
 for(const language of languages){const found=matchLocale(language);if(found)return found;}
 return'en';
}
export function getLocale(){return locale;}
export function translate(language:Locale,key:Key,params:Record<string,string|number>={}){
 return MESSAGES[language][key].replace(/\{(\w+)\}/g,(token,name)=>Object.hasOwn(params,name)?String(params[name]):token);
}
export function t(key:Key,params:Record<string,string|number>={}){return translate(locale,key,params);}
export function onLanguageChange(listener:()=>void){listeners.add(listener);return()=>listeners.delete(listener);}
export function put(node:HTMLElement,key:Key|null,params:Record<string,string|number>={}){
 if(key===null){bindings.delete(node);node.textContent='';return;}
 bindings.set(node,{key,params});node.textContent=t(key,params);
}
export function colorName(index:number){return t((['color.yellow','color.blue','color.red','color.green'] as const)[index]);}
export function playerName(index:number,solo:boolean){return index===0||index===1&&!solo?t('player',{n:index+1}):t('cpu',{n:solo?index:index-1});}
export function applyCopy(){
 if(typeof document==='undefined')return;
 document.documentElement.lang=locale;document.body.dataset.language=locale;
 for(const [attribute,target] of [['data-i18n',null],['data-i18n-aria','aria-label'],['data-i18n-placeholder','placeholder'],['data-i18n-title','title']] as const){
  for(const node of document.querySelectorAll<HTMLElement>(`[${attribute}]`)){
   const key=node.getAttribute(attribute) as Key;if(!Object.hasOwn(en,key))continue;
   if(target)node.setAttribute(target,t(key));else node.textContent=t(key);
  }
 }
 for(const node of document.querySelectorAll<HTMLElement>('[data-player]'))node.textContent=t('player',{n:Number(node.dataset.player)+1});
 for(const [node,{key,params}] of bindings)node.textContent=t(key,params);
 for(const selector of ['meta[name="description"]','meta[property="og:description"]','meta[name="twitter:description"]'])document.querySelector(selector)?.setAttribute('content',t('meta.description'));
 for(const selector of ['meta[property="og:image:alt"]','meta[name="twitter:image:alt"]'])document.querySelector(selector)?.setAttribute('content','Backlash — '+t('aria.arena'));
 document.querySelector('meta[property="og:locale"]')?.setAttribute('content',({'ko':'ko_KR','en':'en_US','ja':'ja_JP','zh-Hans':'zh_CN','zh-Hant':'zh_TW','es':'es_ES','pt-BR':'pt_BR','fr':'fr_FR','de':'de_DE', 'ru':'ru_RU','uz':'uz_UZ','hi':'hi_IN','id':'id_ID','vi':'vi_VN','it':'it_IT','tr':'tr_TR'} as const)[locale]);
 const select=document.getElementById('language') as HTMLSelectElement|null;if(select)select.value=locale;
}
export function setLocale(value:string,persist=true){
 if(!LOCALES.some(([id])=>id===value))return false;
 locale=value as Locale;let saved=true;
 if(persist){try{if(typeof localStorage!=='undefined')localStorage.setItem(LOCALE_KEY,locale);}catch{saved=false;}}
 applyCopy();for(const listener of listeners)listener();return saved;
}
export function initI18n(){
 let saved:unknown;try{saved=localStorage.getItem(LOCALE_KEY);}catch{}
 const hinted=localeHint(LOCALES.map(([id])=>id));
 locale=resolveLocale(saved,hinted?[hinted]:navigator.languages?.length?navigator.languages:[navigator.language]);
 const select=document.getElementById('language') as HTMLSelectElement;
 for(const [id,name] of LOCALES){const option=document.createElement('option');option.value=id;option.textContent=name;option.lang=id;select.append(option);}
 select.onchange=()=>{const saved=setLocale(select.value);put(document.getElementById('option-status')!,saved?null:'language.sessionOnly');};
 applyCopy();
}
/** Error codes stay local; peer packets never carry translated prose. */
export class UiError extends Error {readonly key:Key;constructor(key:Key){super(t(key));this.key=key;this.name='UiError';}}
