/** V19 opening forecasts. Actual final scoring and game transitions are unchanged. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../game/actions.ts';
import {finalObjectiveBonuses,upgradeCost,getLegalMainActions,PUBLIC_SPACES} from '../game/main-actions.ts';
import {finalObjectiveValue,structurePower} from '../game/effects.ts';
import {distance} from '../map/layouts.ts';
import {resourceEstimate,resourceAdvice,constructionBudgets} from './resource-planning.ts';
import {tokenOutlook} from './token-preparation.ts';
import {freeChargeOptions} from '../game/power.ts';
import {firstRoundIncome} from '../game/round.ts';
import type {Power} from '../game/resources.ts';
import {fleetBenefits} from './fleet-investment-strategy.ts';
import {SHIPS} from '../game/main-state.ts';
import {previewBuildMine} from '../game/build-mine.ts';
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const h=(s:GameState)=>Math.max(0,6-s.round.number)/5;
const view=(s:GameState,id:string):GameState=>({...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}});
export function keepsEarlyBrainstone(s:GameState,id:string,n:GameState){
 const p=player(s,id);if(s.round.number>2||p.factionId!=='taklons'||typeof p.power.brainstone!=='number')return true;
 if(typeof player(n,id).power.brainstone==='number')return true;
 // Exploration is an investment, not forbidden: compare charging with ship access.
 return player(n,id).power.brainstone==='gaia'&&n.main.explored[id].length>s.main.explored[id].length;
}
const powerValue=(p:Power)=>p.bowls[2]+.3*p.bowls[1]+(p.brainstone===2?3:p.brainstone===1?.9:0);
/** Known board income, excluding the booster which will be exchanged on passing.
 * Both token-before-charge and charge-before-token are legal icon orders. The
 * ordinary pool is identical in the two counterfactuals; Gaia returns AFTER them. */
export function brainstoneIncomeOpportunity(s:GameState,id:string){
 const p=player(s,id);if(p.factionId!=='taklons'||typeof p.power.brainstone!=='number'||s.round.number>=6)return 0;
 const sources=firstRoundIncome(s,p).filter(x=>x.id!=='booster'),charge=sources.reduce((n,x)=>n+(x.income.charge??0),0),tokens=sources.reduce((n,x)=>n+(x.income.tokens??0),0),tokensIII=sources.reduce((n,x)=>n+(x.income.tokensIII??0),0);
 const value=(away:boolean)=>{
  let best=-Infinity;
  for(const tokensFirst of [false,true]){
   const power=structuredClone(p.power);if(away)power.brainstone='gaia';power.bowls[2]+=tokensIII;if(tokensFirst)power.bowls[0]+=tokens;
   for(const n of freeChargeOptions(power,charge)){if(!tokensFirst)n.bowls[0]+=tokens;if(away)n.brainstone=0;best=Math.max(best,powerValue(n));}
  }
  return best;
 };
 // Current stone readiness is already charged by the state delta, only add the
 // incremental opportunity lost during next income. Never charge 5 VP twice.
 return Math.max(0,Math.round((value(false)-value(true)-(p.power.brainstone===2?3:p.power.brainstone===1?.9:0))*1e6)/1e6);
}
export function brainstoneFleetReasons(s:GameState,id:string,a:RecordedAction,n:GameState):Record<string,number>{
 if(player(s,id).factionId!=='taklons'||n.main.explored[id].length<=s.main.explored[id].length)return {};
 const b=fleetBenefits(s,id,a,n,openingEstimate),outlook=tokenOutlook(s,id);
 const chargeAction:GameAction={type:'SPECIAL_ACTION',id:'charge4',playerId:id,turn:s.action.turn,revision:s.main.revision};
 const ownCharge=previewGameAction(s,chargeAction).legal?4:0;
 // Bounded estimates, not guaranteed opponent charging or a blanket early ban.
 // Once per round: skipping this window cannot be recovered with two ships next round.
 const access=b.immediate+b.recurring,remaining=(s.map.playerCount===2?2:3)-s.main.explored[id].length;
 return {brainstoneCurrentCharging:-Math.min(2.5,(outlook.expectedPassive+ownCharge*.5)*.7)*h(s),
  brainstoneIncomeOpportunity:-brainstoneIncomeOpportunity(s,id)*.65*h(s),
  fleetRoundWindow:s.round.number<6?Math.min(3,access*.2)*Math.min(1,remaining/Math.max(1,6-s.round.number)):0};
}
const values=new WeakMap<GameState,Map<string,number>>();
export function openingEstimate(s:GameState,id:string){
 let m=values.get(s);if(!m){m=new Map();values.set(s,m);}if(m.has(id))return m.get(id)!;
 let value=resourceEstimate(s,id);
 if(s.round.phase!=='ended'&&s.round.number<6){
  const weight=[0,.1,.2,.35,.55,.8,1][s.round.number],rank=finalObjectiveBonuses(s)[id];
  const progress=s.main.finalScoring.reduce((sum,goal)=>sum+.75*Math.min(18,finalObjectiveValue(s,id,goal)),0);
  value+=(1-weight)*(progress-rank);
 }
 m.set(id,value);return value;
}
export interface OpeningCompletion {state:GameState;actions:GameAction[]}
const completionCaches=new Map<typeof openingEstimate,WeakMap<GameState,Map<string,OpeningCompletion|undefined>>>();
/** Bounded mandatory choices only. Same cost/stage valuation as the root, so a
 * paid terraform action cannot borrow the value of a different, expensive target. */
export function completeOpeningEffect(input:GameState,id:string,estimate=openingEstimate):OpeningCompletion|undefined{
 let completions=completionCaches.get(estimate);if(!completions){completions=new WeakMap();completionCaches.set(estimate,completions);}
 let m=completions.get(input);if(!m){m=new Map();completions.set(input,m);}if(m.has(id))return m.get(id);
 let frontier:OpeningCompletion[]=[{state:input,actions:[]}],best:OpeningCompletion|undefined,score=-Infinity,checks=0;
 for(let depth=0;frontier.length&&depth<8;depth++){
  const next:OpeningCompletion[]=[];
  for(const item of frontier){const s=item.state;
   if(!s.main.pending.length){const v=estimate(s,id);if(v>score){best=item;score=v;}continue;}
   if(s.main.pending[0].playerId!==id)continue;
   for(const a of getLegalMainActions(s,id)){
    if(checks++>=64)break;
    const action={...a,holdTurn:true},n=executeGameAction(s,action);n.history=[];
    if(keepsEarlyBrainstone(s,id,n))next.push({state:n,actions:[...item.actions,action]});
   }
  }
  frontier=next.sort((a,b)=>estimate(b.state,id)-estimate(a.state,id)).slice(0,4);
 }
 m.set(id,best);return best;
}
const institutes=new WeakMap<GameState,Map<string,GameState|undefined>>();
/** Feasibility of our two own upgrades, not a prediction of opponents' turns. */
function instituteRoute(s:GameState,id:string){
 let m=institutes.get(s);if(!m){m=new Map();institutes.set(s,m);}if(m.has(id))return m.get(id);m.set(id,undefined);
 if(player(s,id).factionId!=='lantids'||s.round.number>2||s.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute'))return;
 const budget=constructionBudgets(s,id).find(b=>b.target==='planetaryInstitute'&&b.funded&&b.steps.length<=2&&!b.steps.includes('mine'));
 if(!budget)return;let state=s;
 for(const to of budget.steps){state=view(state,id);const a:GameAction={type:'UPGRADE',playerId:id,turn:state.action.turn,revision:state.main.revision,position:budget.position,to,holdTurn:true};if(!previewGameAction(state,a).legal)return;state=executeGameAction(state,a);}
 m.set(id,state);return state;
}
export function openingOrderReasons(s:GameState,id:string,a:RecordedAction,n:GameState):Record<string,number>{
 const reasons:Record<string,number>={};if(s.round.phase!=='action'||s.round.number>2)return reasons;
 const p=player(s,id);
 if(a.type==='UPGRADE'&&a.to==='tradingStation'){
  const cost=upgradeCost(s,id,a.position,'mine','tradingStation').credits??0;
  const cheap=getLegalGameActions(s,id).filter(x=>x.type==='UPGRADE'&&x.to==='tradingStation').map(x=>x.type==='UPGRADE'?upgradeCost(s,id,x.position,'mine','tradingStation').credits??0:cost);
  const extra=Math.max(0,cost-Math.min(cost,...cheap));
  const cluster=s.structures.filter(x=>x.ownerId===id&&distance(x.position,a.position)>0&&distance(x.position,a.position)<=2).reduce((v,x)=>v+structurePower(s,x),0);
  // A local federation cluster or PI/academy distance objective can justify the location.
  reasons.extraTradingCredits=s.main.finalScoring.includes('distance')?0:-extra*1.5*h(s)*Math.max(0,1-cluster/3);
 }
 const route=p.factionId==='lantids'?instituteRoute(s,id):undefined;
 if(route){
  if(a.type==='UPGRADE'&&['tradingStation','planetaryInstitute'].includes(a.to)&&route.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute'&&distance(x.position,a.position)===0)){
   const v=view(route,id),rewards=s.structures.filter(x=>x.ownerId!==id).map(x=>previewBuildMine(v,{type:'BUILD_MINE',playerId:id,turn:v.action.turn,revision:v.main.revision,position:x.position}));
   reasons.instituteActivation=Math.min(3,Math.max(0,...rewards.filter(q=>q.legal&&q.shared).map(q=>q.legal?q.rewards.knowledge*1.5:0)))*h(s);
  }
  const added=n.structures.filter(x=>x.ownerId===id&&x.shared&&!s.structures.some(y=>y.id===x.id));
  for(const x of added){const v=view(route,id),quote=previewBuildMine(v,{type:'BUILD_MINE',playerId:id,turn:v.action.turn,revision:v.main.revision,position:x.position});
   if(quote.legal)reasons.missedInstituteKnowledge=(reasons.missedInstituteKnowledge??0)-quote.rewards.knowledge*2*h(s);
  }
  if(!n.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute')){
   const b=constructionBudgets(n,id).find(x=>x.target==='planetaryInstitute');
   if(b&&!b.funded)reasons.instituteBudgetLost=-Math.min(6,b.missing.ore*2+b.missing.credits*.75+b.missing.qic*3)*h(s);
  }
 }
 return reasons;
}
const forgone=new WeakMap<GameState,Map<string,number>>();
function forgoneOpeningFleet(s:GameState,id:string){
 if(s.map.rulesMode!=='lost-fleet'||s.round.number>2||s.main.postAction||s.main.pending.length||s.action.pendingPower.length)return 0;
 let m=forgone.get(s);if(!m){m=new Map();forgone.set(s,m);}if(m.has(id))return m.get(id)!;
 let best=0;
 for(const ship of SHIPS){
  const a:GameAction={type:'EXPLORE',ship,playerId:id,turn:s.action.turn,revision:s.main.revision,holdTurn:true};
  if(!previewGameAction(s,a).legal)continue;
  const n=executeGameAction(s,a),done=completeOpeningEffect(n,id);if(!done)continue;
  const b=fleetBenefits(s,id,a,n,openingEstimate),cost=Object.values(brainstoneFleetReasons(s,id,a,done.state)).reduce((v,x)=>v+x,0);
  best=Math.max(best,openingEstimate(done.state,id)-openingEstimate(s,id)+b.immediate+b.recurring+b.federation+cost);
 }
 const value=Math.min(8,best)*h(s);m.set(id,value);return value;
}
export function openingActionAdvice(s:GameState,id:string,a:RecordedAction,n:GameState){
 const base=resourceAdvice(s,id,a,n),reasons:Record<string,number>={...base.reasons};
 // All state and mandatory-effect terms use one estimator, including real resource costs.
 if(a.type==='PASS')reasons.forgoneFleet=-forgoneOpeningFleet(s,id);
 const oldCompletion=['completedEffect','technologyCompletion','choiceCompletion','federationCompletion'];
 for(const k of oldCompletion)delete reasons[k];
 delete reasons.resourceStockChange;
 reasons.state=openingEstimate(n,id)-openingEstimate(s,id);
 const done=n.main.pending.length?completeOpeningEffect(n,id):undefined;
 if(done)reasons.completedEffect=openingEstimate(done.state,id)-openingEstimate(n,id);
 Object.assign(reasons,openingOrderReasons(s,id,a,done?.state??n),brainstoneFleetReasons(s,id,a,done?.state??n));
 if(a.type==='EXPLORE'||a.type==='CHOOSE_RANGE'&&a.action==='explore'){
  const b=fleetBenefits(s,id,a,n,openingEstimate);
  Object.assign(reasons,{fleetCharge:0,fleetImmediateUse:b.immediate,fleetRecurringUse:b.recurring,fleetFederationOption:b.federation});
 }
 if(a.type==='PUBLIC_ACTION'&&n.main.pending[0]?.bonus?.steps&&done){
  const mine=done.actions.find(x=>x.type==='CHOOSE_MINE'&&x.position);
  if(mine?.type==='CHOOSE_MINE'&&mine.position){
   const direct=previewBuildMine(s,{type:'BUILD_MINE',playerId:id,turn:s.action.turn,revision:s.main.revision,position:mine.position});
   if(direct.legal&&direct.cost.terraforming.steps===0)reasons.unusedTerraformFee=-(PUBLIC_SPACES.find(x=>x.id===a.id)?.cost.credits??0)*.5;
  }
 }
 return {...base,reasons,score:Object.values(reasons).reduce((sum,x)=>sum+x,0)};
}
/** Cheap rollout gets only new terms; it does not re-enter conversion planning. */
export function openingRolloutExtras(s:GameState,id:string,a:RecordedAction,n:GameState,estimate=openingEstimate){
 const reasons={...openingOrderReasons(s,id,a,n),...brainstoneFleetReasons(s,id,a,n)};
 if(a.type==='PASS')reasons.forgoneFleet=-forgoneOpeningFleet(s,id);
 if(n.main.pending.length){const done=completeOpeningEffect(n,id,estimate);if(done){reasons.completedEffect=estimate(done.state,id)-estimate(n,id);Object.assign(reasons,openingOrderReasons(s,id,a,done.state));}}
 if(a.type==='EXPLORE'||a.type==='CHOOSE_RANGE'&&a.action==='explore'){
  const b=fleetBenefits(s,id,a,n,openingEstimate);reasons.fleetImmediateUse=b.immediate;reasons.fleetRecurringUse=b.recurring;
 }
 return Object.values(reasons).reduce((sum,x)=>sum+x,0);
}
