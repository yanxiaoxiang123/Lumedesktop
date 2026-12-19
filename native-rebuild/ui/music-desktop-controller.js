// Desktop-music widget controller, independent from settings-page rendering.
import {validMusicDesktopCommand,validMusicDesktopMessage} from './music-desktop-protocol.js';

export function createMusicDesktop({send,onChange,onError}={}) {
  let state={enabled:false,running:false,error:'',pending:false},disposed=false;
  const emit=()=>onChange?.({...state});
  function post(action,fields={}) {
    if(disposed||!validMusicDesktopCommand(action,fields))return false;
    if(action!=='snapshot'&&state.pending)return false;
    state={...state,pending:action!=='snapshot'};emit();
    try {if(send?.(action,fields)===true)return true;}catch{}
    state={...state,pending:false,error:'unavailable'};emit();onError?.(state.error);return false;
  }
  return {
    get state(){return {...state};},
    load:()=>post('snapshot'),
    setEnabled:value=>post('setEnabled',{value}),
    setMaterial:value=>post('setMaterial',{value}),
    receive(message) {
      if(disposed||!validMusicDesktopMessage(message))return false;
      state={...message,pending:false};emit();
      if(message.error)onError?.(message.error);
      return true;
    },
    dispose(){disposed=true;},
  };
}
