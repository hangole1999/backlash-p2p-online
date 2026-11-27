import type {Game} from '../sim/game.ts';

/** Only the local simulation owner can pause a live round. Result animation must finish. */
export function canPauseRound(screen:'home'|'game',phase:Game['phase'],role?:'host'|'guest'){
 return screen==='game'&&phase!=='result'&&role!=='guest';
}

/** A touch/keyboard action is available only when it can actually resume this round. */
export function canResumeRound(context:{screen:'home'|'game';phase:Game['phase'];role?:'host'|'guest';paused:boolean;connected:boolean;synced:boolean;remotePaused:boolean;remoteHidden:boolean;blocked:boolean}){
 return canPauseRound(context.screen,context.phase,context.role)&&context.paused&&context.connected&&context.synced&&!context.remotePaused&&!context.remoteHidden&&!context.blocked;
}
