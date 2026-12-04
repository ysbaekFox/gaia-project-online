/** V26 search guidance: income sustains observable construction/research budgets.
 * No resources, technology, free advancement or future actions are granted here.
 * This is deliberately separate from the versioned training-return potential. */
import type {GameState} from '../game/setup.ts';
import {firstRoundIncome} from '../game/round.ts';
import {canAdvance} from '../game/main-actions.ts';
import {TRACKS} from '../game/main-state.ts';
import {ownsTech} from '../game/effects.ts';
import {navigationRange} from '../game/terraforming.ts';
import {constructionBudgets} from './resource-planning.ts';
import {remainingIncome} from './economy-objective.ts';

const cache=new WeakMap<GameState,Map<string,ReturnType<typeof compute>>>();
function compute(s:GameState,id:string){
 const p=s.players.find(x=>x.id===id)!;
 const active=s.placement.status==='complete'&&s.round.phase!=='ended'&&s.round.number<6;
 const horizon=active?(6-s.round.number)/5:0;
 const sources=firstRoundIncome(s,p);
 const projected={ore:0,credits:0,knowledge:0,qic:0},nextIncome={...projected};
 for(const source of sources){
  const times=source.id==='booster'?(s.round.incomeApplied?0:1):remainingIncome(s);
  for(const k of Object.keys(projected) as (keyof typeof projected)[]){
   let amount=source.income[k]??0;
   if(p.factionId==='gleens'&&!s.main.academy[id].includes('qic')){
    if(k==='qic')amount=0;if(k==='ore')amount+=source.income.qic??0;
   }
   projected[k]+=amount*times;if(times)nextIncome[k]+=amount;
  }
 }
 const legalTracks=TRACKS.filter(t=>canAdvance(s,p,t));
 const researchTargets:typeof legalTracks=[];
 const range=navigationRange(p.research.navigation)+(ownsTech(s,id,'lf-range')?1:0);
 if(range<2&&!['ivits','bal-taks'].includes(p.factionId)&&legalTracks.includes('navigation'))researchTargets.push('navigation');
 // A second concrete destination can justify retaining knowledge beyond four.
 // Do not always prefer economy/science merely because they grant income.
 for(const slot of s.main.technologySlots)if(slot.advanced&&slot.remaining>0&&slot.track&&
  !s.main.technologies[id].some(t=>t.id===slot.id)&&p.research[slot.track]>=2&&p.research[slot.track]<4&&
  legalTracks.includes(slot.track)&&!researchTargets.includes(slot.track))researchTargets.push(slot.track);
 const knowledgeTarget=active?4*Math.min(2,Math.max(legalTracks.length?1:0,researchTargets.length)):0;
 const plans=active?constructionBudgets(s,id).map(b=>{
  // One next-income forecast. An ore-starved or unreachable route is not a
  // reason to hoard credits for an imaginary fully funded construction chain.
  const ore=Math.min(15,p.resources.ore+nextIncome.ore),qic=p.resources.qic+nextIncome.qic;
  const readiness=1/(1+Math.max(0,b.cost.ore-ore)*.5+Math.max(0,b.cost.qic-qic));
  return {...b,readiness,creditsNeeded:b.cost.credits*readiness};
 }):[];
 // Alternative routes share ONE reserve, rather than adding every lab, academy
 // and institute budget together. Two cycles support sustained early expansion.
 const creditTarget=Math.min(30,Math.max(0,...plans.map(b=>b.creditsNeeded))*(remainingIncome(s)>1?2:1));
 const creditFunding=horizon*.2*(Math.min(creditTarget,p.resources.credits+projected.credits)-Math.min(creditTarget,p.resources.credits));
 // Replace part of the fixed knowledge-income premium. The first research
 // budget matters; surplus income retains value but is not another full advance.
 // The nearest income must support the next research, not a research paid for
 // five rounds later. Later unchanged income is useful but discounted. The
 // slope difference (.5) stays below the existing stock value (.6), so actually
 // gaining knowledge never loses more forecast value than the resource gained.
 const knowledgeUtility=(amount:number)=>Math.min(knowledgeTarget,amount)*.7+Math.max(0,amount-knowledgeTarget)*.2;
 const knowledgeIncome=horizon*(knowledgeUtility(p.resources.knowledge+nextIncome.knowledge)-knowledgeUtility(p.resources.knowledge)-.6*nextIncome.knowledge-.4*Math.max(0,projected.knowledge-nextIncome.knowledge));
 return {version:'development-economy-v1' as const,score:creditFunding+knowledgeIncome,creditFunding,knowledgeIncome,
  knowledgeTarget,creditTarget,researchTargets,legalTracks,projected,nextIncome,plans};
}
export function developmentEconomy(s:GameState,id:string){
 let byId=cache.get(s);if(!byId){byId=new Map();cache.set(s,byId);}let result=byId.get(id);
 if(!result){result=compute(s,id);byId.set(id,result);}return result;
}
export const developmentEconomyValue=(s:GameState,id:string)=>developmentEconomy(s,id).score;
export const developmentEconomyDelta=(before:GameState,id:string,after:GameState)=>developmentEconomyValue(after,id)-developmentEconomyValue(before,id);
