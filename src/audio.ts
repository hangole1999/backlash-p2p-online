import {AUDIO_ASSETS} from './audio-assets.ts';
export type Track='menu'|'game'|'win'|'lose';
export type Effect='select'|'confirm'|'cancel'|'clash'|'move';
type Name=Track|Effect;
const CHANNEL:Record<Name,number>={menu:2,game:1,win:1,lose:1,select:3,confirm:3,cancel:3,clash:4,move:5};
type Voice={name:Name;source:AudioBufferSourceNode;gain:GainNode;start:number};
/** Original channel ownership + sample-sized PCM playback. Opt-in gesture unlocks Web Audio. */
export class BacklashAudio{
 private enabled=false;private current:Track='menu';private context:AudioContext|null=null;private sleeping=false;
 private voices=new Map<number,Voice>();private generations=new Map<number,number>();private buffers=new Map<Name,Promise<AudioBuffer>>();private lastError='';
 private makeContext:()=>AudioContext;
 constructor(makeContext:()=>AudioContext=()=>new AudioContext({sampleRate:44100})){this.makeContext=makeContext;}
 get on(){return this.enabled;}
 toggle(){this.enabled=!this.enabled;if(this.enabled){this.context??=this.makeContext();if(!this.sleeping)void this.context.resume();this.track(this.current,true);for(const name of Object.keys(AUDIO_ASSETS)as Name[])void this.buffer(name).catch(()=>{});}else this.stopAll();return this.enabled;}
 private stop(channel:number){this.generations.set(channel,(this.generations.get(channel)??0)+1);const voice=this.voices.get(channel);if(voice){this.voices.delete(channel);try{voice.source.stop();}catch{}voice.source.disconnect();voice.gain.disconnect();}}
 private stopAll(){for(let c=1;c<=5;c++)this.stop(c);}
 private fade(channel:number,seconds:number){this.generations.set(channel,(this.generations.get(channel)??0)+1);const voice=this.voices.get(channel),ctx=this.context;if(!voice||!ctx)return;voice.gain.gain.cancelScheduledValues(ctx.currentTime);voice.gain.gain.setValueAtTime(voice.gain.gain.value,ctx.currentTime);voice.gain.gain.linearRampToValueAtTime(0,ctx.currentTime+seconds);voice.source.stop(ctx.currentTime+seconds);}
 private buffer(name:Name){let cached=this.buffers.get(name);if(!cached){cached=fetch('/backlash/'+AUDIO_ASSETS[name].file).then(r=>{if(!r.ok)throw new Error('Sound asset load failed');return r.arrayBuffer();}).then(bytes=>this.context!.decodeAudioData(bytes));this.buffers.set(name,cached);cached.catch(()=>this.buffers.delete(name));}return cached;}
 private play(name:Name,fadeIn=0){if(!this.enabled||!this.context)return;const channel=CHANNEL[name];this.stop(channel);const token=this.generations.get(channel),ctx=this.context;
  void this.buffer(name).then(buffer=>{if(!this.enabled||token!==this.generations.get(channel)||this.context!==ctx)return;
   const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;source.loop=AUDIO_ASSETS[name].loop;source.loopStart=0;source.loopEnd=AUDIO_ASSETS[name].duration;
   gain.gain.setValueAtTime(fadeIn?0:2/7,ctx.currentTime);if(fadeIn)gain.gain.linearRampToValueAtTime(2/7,ctx.currentTime+fadeIn);
   source.connect(gain);gain.connect(ctx.destination);const voice={name,source,gain,start:ctx.currentTime};this.voices.set(channel,voice);
   source.onended=()=>{if(this.voices.get(channel)===voice)this.voices.delete(channel);source.disconnect();gain.disconnect();};source.start();this.lastError='';
  }).catch(()=>{this.lastError='Sound asset decode/load failed';});
 }
 track(name:Track,force=false){if(this.current===name&&!force)return;this.current=name;if(!this.enabled)return;if(name==='menu'){this.stop(1);this.play(name,.001);}else{if(name==='game')this.fade(2,2);else this.stop(2);this.play(name,name==='game'?.01:0);}}
 effect(name:Effect){if(name==='clash'){const voice=this.voices.get(4);if(voice&&this.context&&this.context.currentTime-voice.start<=.23)return;}this.play(name);}
 suspend(){if(this.sleeping)return;this.sleeping=true;if(this.context)void this.context.suspend();}
 resume(){if(!this.sleeping)return;this.sleeping=false;if(this.enabled&&this.context)void this.context.resume();}
 /** Read-only QA surface; no telemetry or persistent state. */
 diagnostics(){return{enabled:this.enabled,state:this.context?.state??'locked',error:this.lastError,voices:[...this.voices].map(([channel,v])=>({channel,name:v.name,loop:v.source.loop,loopEnd:v.source.loopEnd,duration:v.source.buffer?.duration,elapsed:(this.context?.currentTime??v.start)-v.start}))};}
 destroy(){this.stopAll();this.enabled=false;if(this.context)void this.context.close();this.context=null;this.buffers.clear();}
}
