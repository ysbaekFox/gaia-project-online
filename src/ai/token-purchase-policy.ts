/** V11 conservative candidate policy: buy bowl-I tokens only for a funded main action.
 * Human legality is unchanged. Unknown long-term uses are deliberately not sampled. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import {executeGameAction,previewGameAction} from '../game/actions.ts';
import {getLegalMainActions} from '../game/main-actions.ts';
import {structurePower} from '../game/effects.ts';
import {conversionRoute} from './power-circulation-strategy.ts';
import {completedEffect} from './activation-strategy.ts';
import {planningEstimate} from './planning-strategy.ts';
import {federationProposals} from './federation-candidates.ts';
const cache=new WeakMap<GameState,Map<string,boolean>>();
export function allowPurposefulTokenPurchase(s:GameState,id:string,a:GameAction):boolean{
 if(a.type!=='FREE_ACTION'||a.id!=='ore-token')return true;
 // A main action has already finished: defer purchases to the next turn, when their
 // purpose can actually be executed. No blanket ban on other free actions or burning.
 if(s.main.postAction||s.round.phase!=='action'||s.main.pending.length||s.action.pendingPower.length)return false;
 let entries=cache.get(s);if(!entries){entries=new Map();cache.set(s,entries);}const key=`${id}:${a.count??1}`;
 if(entries.has(key))return entries.get(key)!;entries.set(key,false);
 if(conversionRoute(s,id,a)){entries.set(key,true);return true;}
 let after:GameState,less:GameState;
 try{after=executeGameAction(s,{...a,holdTurn:true});less=(a.count??1)===1?s:executeGameAction(s,{...a,count:(a.count??1)-1,holdTurn:true});}catch{return false;}
 const p=after.players.find(p=>p.id===id);if(!p)return false;
 const candidates:GameAction[]=p.gaiaformers.available?getLegalMainActions(after,id).filter(x=>x.type==='GAIA_PROJECT'):[];
 if(after.structures.filter(x=>x.ownerId===id).reduce((n,x)=>n+structurePower(after,x),0)>=6){
  candidates.push(...federationProposals(after,id,{maxGroups:2,maxSubsets:4,maxRoots:4,maxRoutes:1},()=>{}).actions);
 }
 for(const goal of candidates){
  const smaller={...goal,turn:less.action.turn,revision:less.main.revision} as GameAction;
  if(previewGameAction(less,smaller).legal)continue;
  try{const pending=executeGameAction(after,{...goal,holdTurn:true}),done=completedEffect(pending,id);
   if(done&&planningEstimate(done,id)>planningEstimate(s,id)){entries.set(key,true);return true;}
  }catch{/* A proposed route still has to pass the authoritative engine. */}
 }
 return false;
}
