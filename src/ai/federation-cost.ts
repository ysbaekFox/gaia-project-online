import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {tokenCombinations} from '../game/effects.ts';
import {firstRoundIncome} from '../game/round.ts';

/** Search opportunity costs, not game VP or new legality rules. Satellite
 * objectives still earn their actual objective value; they do not make the
 * consumed tokens free. Baseline state value separately prices charged power. */
export function federationCostReasons(s:GameState,id:string,a:RecordedAction,completed?:GameState):Record<string,number>{
 if(a.type!=='FORM_FEDERATION')return {};
 const p=s.players.find(p=>p.id===id)!,count=a.satellites.length,future=Math.max(0,6-s.round.number)/5;
 if(p.factionId==='ivits')return {federationQicOpportunity:-count*(.5+future)};
 const allocation=a.tokens??tokenCombinations(p,count)[0];
 if(!allocation)return {satellites:-count*(.5+future)}; // Unaffordable proposals are rejected by the engine.
 const income=s.round.number<6?firstRoundIncome(s,p).filter(x=>x.id!=='booster'):[];
 const incoming=income.reduce((v,x)=>v+(x.income.tokens??0)+(x.income.tokensIII??0),0)+(s.round.number<6?p.gaiaPower:0);
 const multiplier=p.factionId==='nevlas'&&s.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute')?2:1;
 const ordinary=p.power.bowls.reduce((v,x)=>v+x,0),brain=typeof p.power.brainstone==='number'?3:0;
 const before=(ordinary+incoming)*multiplier+brain;
 let after=(ordinary-allocation.slice(0,3).reduce((v,x)=>v+x,0)+incoming)*multiplier+brain-3*allocation[3];
 if(completed){
  // A token reward can replenish the cycle immediately. Price the actual
  // completed reward rather than assuming every federation leaves it depleted.
  const np=completed.players.find(p=>p.id===id)!;
  const nextIncome=s.round.number<6?firstRoundIncome(completed,np).filter(x=>x.id!=='booster'):[];
  const nextIncoming=nextIncome.reduce((v,x)=>v+(x.income.tokens??0)+(x.income.tokensIII??0),0)+(s.round.number<6?np.gaiaPower:0);
  after=(np.power.bowls.reduce((v,x)=>v+x,0)+nextIncoming)*multiplier+(typeof np.power.brainstone==='number'?3:0);
 }
 return {satellites:-count*(.5+future),
  federationCycle:-1.5*future*Math.max(0,Math.max(0,4-after)-Math.max(0,4-before)),
  federationBrainstone:-3*(.5+future)*allocation[3]};
}
export const federationCost=(s:GameState,id:string,a:RecordedAction,completed?:GameState)=>Math.max(0,-Object.values(federationCostReasons(s,id,a,completed)).reduce((v,x)=>v+x,0));
export const federationRouteHint=(s:GameState,id:string,a:RecordedAction)=>12-federationCost(s,id,a);
