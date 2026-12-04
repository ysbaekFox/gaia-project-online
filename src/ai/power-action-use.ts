/** Compare observable public effects and a charging preparation. Future own-turn
 * quotes keep current resources/used spaces; opponents still act in the search. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {previewGameAction,type GameAction} from '../game/actions.ts';
import {PUBLIC_SPACES} from '../game/main-actions.ts';
import {chargeProgress,cachedTacticalEffect} from './technology-choices.ts';
const ready=(s:GameState,id:string)=>s.round.phase==='action'&&!s.main.pending.length&&!s.main.postAction&&!s.action.pendingPower.length&&s.action.currentPlayerId===id&&!s.main.passed.includes(id);
const bind=(s:GameState,id:string,a:{type:'PUBLIC_ACTION'|'SPECIAL_ACTION';id:string}):GameAction=>({...a,playerId:id,turn:s.action.turn,revision:s.main.revision,holdTurn:true});
const publicCache=new WeakMap<GameState,Map<string,{id:string;value:number}[]>>();
export function publicUseOptions(s:GameState,id:string){
 let byId=publicCache.get(s);if(!byId){byId=new Map();publicCache.set(s,byId);}if(byId.has(id))return byId.get(id)!;
 const out:{id:string;value:number}[]=[];byId.set(id,out);if(!ready(s,id))return out;
 for(const space of PUBLIC_SPACES){
  if(s.main.used.includes(space.id)||space.ship&&!s.main.explored[id].includes(space.ship))continue;
  const a=bind(s,id,{type:'PUBLIC_ACTION',id:space.id});if(!previewGameAction(s,a).legal)continue;
  const done=cachedTacticalEffect(s,id,a);if(done&&done.score>0)out.push({id:space.id,value:done.score});
 }
 return out.sort((a,b)=>b.value-a.value);
}
const chargeCache=new WeakMap<GameState,Map<string,{value:number;gain:number;nextAction?:string}>>();
export function chargeUse(s:GameState,id:string){
 let byId=chargeCache.get(s);if(!byId){byId=new Map();chargeCache.set(s,byId);}const cached=byId.get(id);if(cached)return cached;
 const result:{value:number;gain:number;nextAction?:string}={value:0,gain:0};byId.set(id,result);
 if(!ready(s,id))return result;
 const a=bind(s,id,{type:'SPECIAL_ACTION',id:'charge4'});if(!previewGameAction(s,a).legal)return result;
 const done=cachedTacticalEffect(s,id,a);if(!done)return result;
 const gain=chargeProgress(s,id,done.state.players.find(p=>p.id===id)!.power)-chargeProgress(s,id,s.players.find(p=>p.id===id)!.power);
 if(gain<=0)return result;
 const next={...done.state,action:{...done.state.action,currentPlayerId:id,pendingPower:[]},main:{...done.state.main,postAction:false}};
 const before=publicUseOptions(s,id),options=publicUseOptions(next,id);
 const unlocked=options.filter(x=>!before.some(y=>y.id===x.id)).sort((a,b)=>b.value-a.value)[0];
 // Actual gain remains useful when today's public actions were taken: retain
 // charged power for next round, without promising that a specific space survives.
 result.gain=gain;result.value=Math.min(8,gain*.8+(unlocked?.value??0)*.35);result.nextAction=unlocked?.id;
 return result;
}
export function powerActionUseReasons(s:GameState,id:string,a:RecordedAction):Record<string,number>{
 if(!ready(s,id))return {};
 if(a.type==='SPECIAL_ACTION'&&a.id==='charge4')return {chargePreparation:chargeUse(s,id).value};
 if(a.type==='PUBLIC_ACTION')return {publicCompletedUse:Math.min(5,(publicUseOptions(s,id).find(x=>x.id===a.id)?.value??0)*.35)};
 // Availability is not a forgone reward. Passing can preserve III power for a
 // reset public space, save resources for another plan, or secure earlier order.
 // Compare those actual successor states in search; do not also penalize PASS.
 // Even cost-free charging earns its own action value, not a duplicate pass tax.
 return {};
}
