/** V3 priors: public-action competition and resource bottlenecks. No game rewards change. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction} from '../game/actions.ts';
import {previewMainAction,PUBLIC_SPACES} from '../game/main-actions.ts';
import {candidateHint} from './expert-strategy.ts';
import {planningAdvice,planningEstimate} from './planning-strategy.ts';

// A per-position cache; it never spans states or changes stored GameState.
const cache=new WeakMap<GameState,Map<string,{liquidity:number;competition:number}>>();
function sharedValue(s:GameState,id:string,a:Extract<RecordedAction,{type:'PUBLIC_ACTION'}>,next?:GameState){
 let entries=cache.get(s);if(!entries){entries=new Map();cache.set(s,entries);}
 const key=`${id}:${a.id}:${a.useBrainstone}`;const cached=entries.get(key);if(cached)return cached;
 const zero={liquidity:0,competition:0};
 if(s.round.number===6||s.main.used.includes(a.id)||!previewMainAction(s,a).legal)return zero;
 const after=next??executeGameAction(s,{...a,holdTurn:true}),p=s.players.find(p=>p.id===id)!,np=after.players.find(p=>p.id===id)!;
 const horizon=(6-s.round.number)/5;
 // Only fill a concrete resource shortage, and only count resources actually received.
 // Excess at storage caps and already-rich inventories get no liquidity premium.
 const targets={ore:4,credits:8,knowledge:4,qic:3},weights={ore:1.8,credits:.6,knowledge:1.3,qic:2};
 let liquidity=0,gain=0;
 for(const resource of ['ore','credits','knowledge','qic'] as const){
  const received=Math.max(0,np.resources[resource]-p.resources[resource]);gain+=received;
  liquidity+=Math.min(received,Math.max(0,targets[resource]-p.resources[resource]))*weights[resource]*horizon;
 }
 const space=PUBLIC_SPACES.find(x=>x.id===a.id)!;
 const resourceOnly=['ore2','credits7','knowledge2','knowledge3','tokens2','credits-qic'].includes(space.effect);
 // Power tokens are not in the resource inventory. Other actions have concrete follow-ups/VP.
 const useful=!resourceOnly||gain>0||space.effect==='tokens2';
 let rivals=0;
 if(useful)for(const rival of s.players){
  if(rival.id===id||s.main.passed.includes(rival.id))continue;
  // Ask the shared engine whether the rival could use this space on their turn,
  // including ship access, costs, building supply and required continuation targets.
  const view={...s,action:{...s.action,currentPlayerId:rival.id}};
  if(previewMainAction(view,{...a,playerId:rival.id}).legal)rivals++;
 }
 const result={liquidity,competition:useful?Math.min(2,rivals)*3*horizon:0};entries.set(key,result);return result;
}
export function competitionHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='PUBLIC_ACTION'){const v=sharedValue(s,id,a);return candidateHint(s,id,a)+v.liquidity+v.competition;}
 if(a.type==='BUILD_MINE')return 1; // Real costs, income, missions and geography are evaluated after execution.
 return candidateHint(s,id,a);
}
export function competitionAdvice(s:GameState,id:string,a:RecordedAction,next:GameState,before=planningEstimate(s,id),after=planningEstimate(next,id)){
 const advice=planningAdvice(s,id,a,next,before,after),reasons={...advice.reasons};
 if('expansion' in reasons){
  // No flat five-point reward just for choosing a mine-shaped action (some CHOOSE_MINEs upgrade).
  const mines=(state:GameState)=>state.structures.filter(x=>x.ownerId===id&&x.type==='mine').length;
  reasons.expansion=mines(next)>mines(s)?.5*Math.max(0,6-s.round.number)/5:0;
 }
 if(a.type==='PUBLIC_ACTION'&&s.round.number<6){
  const shared=sharedValue(s,id,a,next);
  delete reasons.race; // Replace the old affordability-only race prior instead of stacking it.
  reasons.resourceBottleneck=shared.liquidity;reasons.sharedRace=shared.competition;
 }
 return {...advice,reasons,score:Object.values(reasons).reduce((sum,v)=>sum+v,0)};
}
