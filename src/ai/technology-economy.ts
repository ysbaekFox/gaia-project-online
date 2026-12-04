/** Persistent search potential for repeatable basic technologies. This is not
 * income paid now, a learned return, or a guarantee of future power spending. */
import type {GameState} from '../game/setup.ts';
import type {Power} from '../game/resources.ts';
import {firstRoundIncome} from '../game/round.ts';
import {freeChargeOptions,hasInstitute} from '../game/power.ts';
import {ownsTech} from '../game/effects.ts';
import {remainingIncome} from './economy-objective.ts';

export function chargeProgress(s:GameState,id:string,power:Power){
 const p=s.players.find(p=>p.id===id)!,multiplier=p.factionId==='nevlas'&&hasInstitute(s,id)?2:1;
 return power.bowls[1]*.35+power.bowls[2]*1.3*multiplier+(power.brainstone===2?3.9:power.brainstone===1?1.05:0);
}
export function chargeTechnologyValue(s:GameState,id:string){
 if(s.round.phase==='ended')return 0;
 const p=s.players.find(p=>p.id===id)!,power=p.power;
 const now=s.main.passed.includes(id)||s.main.used.includes(`${id}:charge4`)?0:
  Math.max(0,...freeChargeOptions(power,4).map(x=>chargeProgress(s,id,x)-chargeProgress(s,id,power)));
 const pool=power.bowls.reduce((a,b)=>a+b,0)+(typeof power.brainstone==='number'?1:0);
 const income=firstRoundIncome(s,p).filter(x=>x.id!=='booster').reduce((n,x)=>n+(x.income.charge??0),0);
 // At most one use per later round, bounded by the existing pool. Other charge
 // income competes for that capacity. Do not assume six full four-charge uses.
 const later=Math.max(0,6-s.round.number)*Math.min(4,pool*2)*.45*.6/(1+income/6);
 return now+later;
}
export function technologyEconomy(s:GameState,id:string){
 if(s.round.phase==='ended')return {payments:0,incomeReinvestment:0,chargeCycles:0,value:0};
 const p=s.players.find(p=>p.id===id)!,payments=remainingIncome(s);
 // Baseline already prices nominal future income. Add only its opportunity to
 // fund further development, not another full resource/income valuation.
 const incomeReinvestment=firstRoundIncome(s,p).filter(x=>x.id.startsWith('income-')&&ownsTech(s,id,x.id)).reduce((v,x)=>
  v+payments*((x.income.ore??0)+(x.income.credits??0)*.25+(x.income.knowledge??0)*.8+(x.income.charge??0)*.35),0);
 const chargeCycles=ownsTech(s,id,'charge4')?chargeTechnologyValue(s,id):0;
 return {payments,incomeReinvestment,chargeCycles,value:incomeReinvestment+chargeCycles};
}
export const technologyEconomyValue=(s:GameState,id:string)=>technologyEconomy(s,id).value;
