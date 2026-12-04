import type {GameState} from '../game/setup.ts';
import {firstRoundIncome} from '../game/round.ts';
import {colonyCounts,finalObjectiveValue} from '../game/effects.ts';
import {terminalWins} from './win-objective.ts';

export const ECONOMY_VERSION='win-score-economy-v1';
export const ECONOMY_TARGET='win-score-economy-return-v1';
export const ECONOMY_POTENTIAL='resource-income-potential-v1';
export const scoreUtility=(score:number)=>.5*Math.max(0,score)/(150+Math.max(0,score));
export function terminalUtilities(scores:number[]){return terminalWins(scores).map((win,i)=>win+scoreUtility(scores[i]));}
/** Actual income has six phases, not seven. Resource income is applied before power choices. */
export function remainingIncome(s:GameState){return s.round.phase==='ended'?0:Math.max(0,6-s.round.number)+(s.round.incomeApplied?0:1);}
/** Explainable bootstrap, not a rule or an additional game VP award. Terminal Phi is zero.
 * Components are a forecast under unchanged buildings/research, not guaranteed income.
 * Current booster only lasts until the next income, never all remaining rounds. */
export function economyBreakdown(s:GameState,id:string){
 const p=s.players.find(p=>p.id===id);if(!p)throw new Error('평가할 플레이어가 없습니다.');
 const future=remainingIncome(s),years=Math.max(0,6-s.round.number),active=s.round.phase!=='ended'&&!(s.round.number===6&&s.main.passed.includes(id));
 const stocks={ore:p.resources.ore,credits:p.resources.credits,knowledge:p.resources.knowledge,qic:p.resources.qic};
 const projected={...stocks},income={ore:0,credits:0,knowledge:0,qic:0,vp:0,charge:0,tokens:0,tokensIII:0};
 const sources=firstRoundIncome(s,p);
 for(const source of sources){
  const times=source.id==='booster'?(s.round.incomeApplied?0:1):future;
  const v={...source.income};if(p.factionId==='gleens'&&!s.main.academy[id].includes('qic')){v.ore=(v.ore??0)+(v.qic??0);v.qic=0;}
  for(const key of Object.keys(income) as (keyof typeof income)[]){
   let amount=v[key]??0;
   // The imminent receipt cannot exceed current free capacity. Later receipts assume spending.
   if(!s.round.incomeApplied&&['ore','credits','knowledge'].includes(key)){
    const resource=key as 'ore'|'credits'|'knowledge',cap=resource==='credits'?30:15;
    amount=Math.min(amount,Math.max(0,cap-projected[resource]));projected[resource]+=amount;
   }
   income[key]+=amount*Math.min(1,times)+(v[key]??0)*Math.max(0,times-1);
  }
 }
 // Pending charge/token icons have not yet become bowl contents; do not drop them mid-income.
 for(const icon of s.round.pendingIncome.filter(i=>i.playerId===id))income[icon.kind==='tokens'?'tokens':'charge']+=icon.amount;
 const capacity=2*p.power.bowls[0]+p.power.bowls[1]+(p.power.brainstone===0?2:p.power.brainstone===1?1:0);
 const spendPower=p.power.bowls[2]*(p.factionId==='nevlas'&&s.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute')?2:1)+(p.power.brainstone===2?3:0);
 const power=active? .2*p.power.bowls[0]+.6*p.power.bowls[1]+1.1*spendPower+.2*p.gaiaPower+
  .65*Math.min(income.charge,capacity+2*income.tokens+2*years)+.3*income.tokens+1.1*income.tokensIII:0;
 // Resource complementarity: ore alone does not fund a mine; this is only a small bonus.
 const resource=(v:typeof stocks)=>2*v.ore+.7*v.credits+2*v.knowledge+3*v.qic+.5*Math.min(v.ore,v.credits/2);
 const resources=active?resource(stocks):Math.floor((stocks.ore+stocks.credits+stocks.knowledge)/3);
 const futureIncome=resource({ore:stocks.ore+income.ore,credits:stocks.credits+income.credits,knowledge:stocks.knowledge+income.knowledge,qic:stocks.qic+income.qic})-resource(stocks)+income.vp;
 const research=Object.values(p.research).reduce((n,level)=>n+Math.max(0,level-2)*4+(active?level*.35:0),0);
 const c=colonyCounts(s,id);
 // Infrastructure represents access/position, excluding income already counted above.
 const development=active?s.structures.filter(x=>x.ownerId===id).length*1.5+
  s.main.explored[id].length*(2+years)+s.main.technologies[id].filter(t=>!t.covered).length*1.5+
  s.main.federationTokens[id].filter(t=>t.green).length*2+s.gaiaformersOnBoard.filter(x=>x.ownerId===id).length*(1+years):0;
 const pass:Record<string,number>={'base-06':c.mines,'base-07':c.labs*3,'base-08':c.trading*2,'base-09':c.large*4,'base-10':c.gaia,'lost-fleet-02':c.types,'lost-fleet-03':c.deep*2};
 const pendingPass=s.main.passed.includes(id)?0:pass[s.round.selectedBoosters[id]]??0;
 const objectives=s.main.finalScoring.reduce((n,objective)=>n+Math.min(18,finalObjectiveValue(s,id,objective))*.5,0);
 const estimate=Math.max(0,p.resources.vp+resources+futureIncome+power+research+development+pendingPass+objectives);
 return {version:ECONOMY_POTENTIAL,remainingIncome:future,currentVP:p.resources.vp,resources,futureIncome,power,research,development,pendingPass,objectives,estimate,potential:s.round.phase==='ended'?0:scoreUtility(estimate)};
}
export function potentials(s:GameState){return s.players.map(p=>economyBreakdown(s,p.id).potential);}
/** gamma=1, terminal Phi=0: sum of rewards = actual terminal utility - initial Phi.
 * No per-request discount, clipping or positive-only deltas; cycles telescope to zero. */
export function economyTransition(before:GameState,after:GameState,weight=1){
 if(![0,1].includes(weight))throw new Error('경제 보조 평가 가중치는 0 또는 1입니다.');
 const prev=potentials(before),next=before.players.map(p=>economyBreakdown(after,p.id).potential);
 const terminal=after.round.phase==='ended'&&before.round.phase!=='ended'?terminalUtilities(before.players.map(p=>after.players.find(q=>q.id===p.id)!.resources.vp)):before.players.map(()=>0);
 return {before:prev,after:next,delta:next.map((v,i)=>weight*(v-prev[i])),terminal,reward:next.map((v,i)=>terminal[i]+weight*(v-prev[i]))};
}
