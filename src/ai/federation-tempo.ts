/** Strategy priors, not federation rules. Every development route uses the engine. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import {executeGameAction,previewGameAction,getLegalGameActions} from '../game/actions.ts';
import {getLegalActions as mineActions} from '../game/build-mine.ts';
import {upgradeTargets} from '../game/main-actions.ts';
import {firstRoundIncome} from '../game/round.ts';
import {technologyRoutes} from './technology-race.ts';
const weight=(s:GameState)=>Math.max(0,6-s.round.number)/5;
export function startingMineMergeCost(s:GameState,id:string,ids:string[]){
 if(s.players.find(p=>p.id===id)!.factionId==='ivits'||s.round.phase==='ended')return 0;
 const initial=s.placement.steps.flatMap((step,i)=>step.ownerId===id&&step.structureType==='mine'?[`initial-${i+1}`]:[]);
 return 2*weight(s)*Math.max(0,initial.filter(x=>ids.includes(x)).length-1);
}
export const startingMineCommitment=(s:GameState,id:string)=>s.main.federations.filter(f=>f.ownerId===id).reduce((v,f)=>v+startingMineMergeCost(s,id,f.structures),0);
function view(s:GameState,id:string):GameState {
 return {...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}};
}
const income=(s:GameState,id:string)=>firstRoundIncome(s,s.players.find(p=>p.id===id)!).reduce((sum,x)=>sum+(x.income.ore??0)+(x.income.credits??0)*.3+(x.income.knowledge??0)*.8+(x.income.qic??0)*.8+(x.income.charge??0)*.2+(x.income.tokens??0)*.1,0);
export interface FederationBenefits {federationReinvestment:number;federationAdvancedAccess:number}
const cache=new WeakMap<GameState,WeakMap<GameState,Map<string,FederationBenefits>>>();
/** Only the first, early federation. Positive resources alone earn nothing:
 * compare real post-reward possibilities with the same board without that gain.
 * This is an optimistic next-own-turn forecast; opponents still act in MCTS. */
export function firstFederationBenefits(s:GameState,id:string,n:GameState):FederationBenefits {
 let byNext=cache.get(s);if(!byNext){byNext=new WeakMap();cache.set(s,byNext);}let byId=byNext.get(n);if(!byId){byId=new Map();byNext.set(n,byId);}const hit=byId.get(id);if(hit)return hit;
 const result={federationReinvestment:0,federationAdvancedAccess:0};byId.set(id,result);
 const old=s.main.federations.filter(f=>f.ownerId===id),next=n.main.federations.filter(f=>f.ownerId===id);
 const selecting=old.length===1&&s.main.pending[0]?.kind==='federation-token'&&s.main.pending[0].playerId===id;
 if(s.round.number>3||s.round.phase!=='action'||next.length!==1||old.length&&!selecting||n.main.pending.length||s.main.federationTokens[id].some(t=>t.source==='federation'))return result;
 const p=s.players.find(p=>p.id===id)!,np=n.players.find(p=>p.id===id)!;
 const before=view(n,id),after=view(n,id);
 // Keep spent resources spent; remove only the actual positive reward. Do not
 // grant hypothetical income or refill any resource to make a route succeed.
 before.players=n.players.map(x=>x.id!==id?x:{...x,resources:{...np.resources,ore:Math.min(np.resources.ore,p.resources.ore),credits:Math.min(np.resources.credits,p.resources.credits),qic:Math.min(np.resources.qic,p.resources.qic),knowledge:Math.min(np.resources.knowledge,p.resources.knowledge)}});
 before.main={...before.main,federationTokens:{...before.main.federationTokens,[id]:s.main.federationTokens[id]}};
 if((['ore','credits','qic'] as const).some(k=>np.resources[k]>p.resources[k])){
  const upgrades:GameAction[]=after.structures.filter(x=>x.ownerId===id&&!x.shared&&!x.lost).flatMap(x=>upgradeTargets(after,id,x.type).flatMap(to=>(to==='academy'?['knowledge','qic'] as const:[undefined]).map(academy=>({type:'UPGRADE' as const,playerId:id,turn:after.action.turn,revision:after.main.revision,position:x.position,to,...(academy?{academy}:{}),holdTurn:true}))));
  const options=[...mineActions(after,id),...upgrades];let checks=0;
  const baseline=income(after,id);
  for(const action of options){
   if(previewGameAction(before,action).legal||!previewGameAction(after,action).legal)continue;
   const built=executeGameAction(after,{...action,holdTurn:true});
   // Net income includes the mine/TS income lost on an upgrade. Mines with no
   // uncovered income slot retain a small expansion value, not fictitious ore.
   const expansion=action.type==='BUILD_MINE'?.25:0;
   const technology=built.main.pending[0]?.kind==='technology'&&getLegalGameActions(built,id).some(a=>a.type==='CHOOSE_TECH')?.75:0;
   result.federationReinvestment=Math.max(result.federationReinvestment,Math.min(3,Math.max(0,income(built,id)-baseline)*(6-s.round.number)*.5+expansion+technology));
   if(++checks>=16)break;
  }
 }
 const greenGained=n.main.federationTokens[id].filter(t=>t.green).length>s.main.federationTokens[id].filter(t=>t.green).length;
 if(greenGained||np.resources.qic>p.resources.qic||np.resources.ore>p.resources.ore||np.resources.credits>p.resources.credits||np.resources.knowledge>p.resources.knowledge){
  for(const slot of n.main.technologySlots.filter(t=>t.advanced&&t.track&&t.remaining>0&&np.research[t.track]>=3)){
   const routes=technologyRoutes(after,id,slot.track!);if(!routes.length)continue;
   const oldTurns=Math.min(Infinity,...technologyRoutes(before,id,slot.track!).map(r=>r.turns));
   for(const route of routes)if(route.turns<oldTurns)result.federationAdvancedAccess=Math.max(result.federationAdvancedAccess,Math.min(3,Math.max(0,route.value)*.2)/(Math.max(1,route.turns)) * weight(s));
  }
 }
 return result;
}
export function firstFederationTempo(s:GameState,id:string,n:GameState){return Object.values(firstFederationBenefits(s,id,n)).reduce((a,b)=>a+b,0);}
