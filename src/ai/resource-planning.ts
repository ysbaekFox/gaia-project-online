/** V18: continuous stock value and engine-quoted cumulative construction budgets. */
import type {GameState} from '../game/setup.ts';
import type {StructureType} from '../game/factions.ts';
import type {Axial} from '../map/hex.ts';
import type {RecordedAction} from '../game/replay.ts';
import {getCells} from '../map/state.ts';
import {quoteBuildMines} from '../game/build-mine.ts';
import {upgradeCost,upgradeTargets} from '../game/main-actions.ts';
import {executeGameAction} from '../game/actions.ts';
import {planningEstimate} from './planning-strategy.ts';
import {timingAdvice,timingHint} from './action-timing.ts';
import {efficientActionPlan} from './opportunity-strategy.ts';
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const horizon=(s:GameState)=>s.round.phase==='ended'?0:Math.max(0,6-s.round.number)/5;
const stockWeights={ore:1.2,credits:.25,knowledge:.6,qic:1.2};
/** No target threshold: another received resource retains value. Engine caps still apply.
 * This state potential, not a positive-only reward, makes exchange loops telescope. */
export function stockValue(s:GameState,id:string){const p=player(s,id);return horizon(s)*(Object.keys(stockWeights) as (keyof typeof stockWeights)[]).reduce((n,r)=>n+p.resources[r]*stockWeights[r],0);}
export const resourceEstimate=(s:GameState,id:string)=>planningEstimate(s,id)+stockValue(s,id);
export interface ConstructionBudget {position:Axial;target:StructureType;steps:StructureType[];cost:{ore:number;credits:number;qic:number};missing:{ore:number;credits:number;qic:number};funded:boolean}
const cache=new WeakMap<GameState,Map<string,ConstructionBudget[]>>();
/** Up to three own main actions, current map/supply only. A quote is not an
 * executed plan: no invented resources, future income, technology or opponent passes. */
export function constructionBudgets(s:GameState,id:string):ConstructionBudget[]{
 let m=cache.get(s);if(!m){m=new Map();cache.set(s,m);}if(m.has(id))return m.get(id)!;
 const p=player(s,id),out:ConstructionBudget[]=[];
 if(!horizon(s)||s.placement.status!=='complete'){m.set(id,out);return out;}
 const v:GameState={...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false}};
 const add=(position:Axial,target:StructureType,steps:StructureType[],cost:ConstructionBudget['cost'])=>{
  const missing={ore:Math.max(0,cost.ore-p.resources.ore),credits:Math.max(0,cost.credits-p.resources.credits),qic:Math.max(0,cost.qic-p.resources.qic)};
  out.push({position:{...position},target,steps:[...steps],cost:{...cost},missing,funded:!Object.values(missing).some(Boolean)});
 };
 const walk=(position:Axial,from:StructureType,steps:StructureType[],cost:ConstructionBudget['cost'],supply:typeof p.supply)=>{
  if(steps.length>=3)return;
  for(const to of upgradeTargets(s,id,from)){
   if(supply[to]<=0||to==='academy'&&s.main.academy[id].length>=2)continue;
   const c=upgradeCost(s,id,position,from,to),total={ore:cost.ore+(c.ore??0),credits:cost.credits+(c.credits??0),qic:cost.qic+(c.qic??0)},path=[...steps,to];
   // Intermediate trading stations are prerequisites, not a substitute for the lab budget.
   if(to!=='tradingStation')add(position,to,path,total);
   walk(position,to,path,total,{...supply,[from]:supply[from]+1,[to]:supply[to]-1});
  }
 };
 for(const x of s.structures.filter(x=>x.ownerId===id&&!x.shared&&!x.lost))walk(x.position,x.type,[],{ore:0,credits:0,qic:0},p.supply);
 const requests=getCells(s.map).map(c=>({type:'BUILD_MINE' as const,playerId:id,turn:v.action.turn,revision:v.main.revision,position:{q:c.q,r:c.r}}));
 const quotes=quoteBuildMines(v,requests);
 quotes.forEach((q,i)=>{
  if(!q)return;const position=requests[i].position,cost={ore:q.cost.total.ore,credits:q.cost.total.credits,qic:q.cost.total.qic};
  add(position,'mine',['mine'],cost);
  if(!q.shared)walk(position,'mine',['mine'],cost,{...p.supply,mine:p.supply.mine-1});
 });
 // Keep the cheapest current route for each target, rather than accumulating
 // mutually exclusive plans or rewarding expensive detours to manufacture need.
 const weighted=(b:ConstructionBudget)=>b.cost.ore+b.cost.credits*.25+b.cost.qic*2;
 const result=[...new Set(out.map(x=>x.target))].flatMap(target=>out.filter(x=>x.target===target).sort((a,b)=>weighted(a)-weighted(b)||a.steps.length-b.steps.length).slice(0,1));
 m.set(id,result);return result;
}
export function budgetRelief(s:GameState,id:string,n:GameState){
 const p=player(s,id),np=player(n,id);let best=0;
 const weights={ore:2,credits:.5,qic:3};
 for(const b of constructionBudgets(s,id)){
  // Assess both gains and payments against the SAME original plan.
  const deficit=(r:typeof p.resources)=>(Object.keys(weights) as (keyof typeof weights)[]).reduce((sum,k)=>sum+Math.max(0,b.cost[k]-r[k])*weights[k],0);
  best=Math.max(best,(deficit(p.resources)-deficit(np.resources))*(b.target==='mine'?.5:1));
 }
 return Math.min(6,Math.max(0,best)*2)*horizon(s);
}
const receipts=new Set(['PUBLIC_ACTION','SPECIAL_ACTION','ARTIFACT','CHOOSE_TECH','CHOOSE_FEDERATION','CHOOSE_RESCORE']);
/** Additional stock value applies to costs too. Receipts get a bounded budget
 * prior, not a claim that an unfunded build or its technology has been completed. */
export function resourceAdjustments(s:GameState,id:string,a:RecordedAction,n:GameState){
 return {resourceStockChange:stockValue(n,id)-stockValue(s,id),constructionBudget:receipts.has(a.type)&&s.round.phase==='action'?budgetRelief(s,id,n):0};
}
export function resourceAdvice(s:GameState,id:string,a:RecordedAction,n:GameState){
 const base=timingAdvice(s,id,a,n),extra=resourceAdjustments(s,id,a,n),reasons:Record<string,number>={...base.reasons,...extra};
 // Replace the old ore<4 / credit<8 receipt bonuses, not add on top of them.
 delete reasons.resourceBottleneck;delete reasons.resourceUse;
 if((reasons.constructionOpportunity??0)>0){reasons.constructionBudget=Math.max(reasons.constructionOpportunity,reasons.constructionBudget);delete reasons.constructionOpportunity;}
 const plan=a.type==='FREE_ACTION'?efficientActionPlan(s,id,a):undefined;
 if(plan?.reason==='fund-main-action'&&plan.beforeGoal)reasons.constructionBudget=Math.max(reasons.constructionBudget,budgetRelief(plan.beforeGoal,id,plan.state));
 return {...base,reasons,score:Object.values(reasons).reduce((sum,x)=>sum+x,0)};
}
export function resourceHint(s:GameState,id:string,a:RecordedAction){
 if(a.type!=='place-initial-structure'&&receipts.has(a.type)){const n=executeGameAction(s,{...a,holdTurn:true});return resourceAdvice(s,id,a,n).score;}
 return timingHint(s,id,a);
}
