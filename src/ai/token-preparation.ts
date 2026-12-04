/** V14: bounded token preparation for plausible passive charging or a depleted cycle.
 * Forecasts are comparisons, never resources granted to the committed state. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import type {Power} from '../game/resources.ts';
import {executeGameAction,previewGameAction} from '../game/actions.ts';
import {PUBLIC_SPACES} from '../game/main-actions.ts';
import {structurePower} from '../game/effects.ts';
import {firstRoundIncome} from '../game/round.ts';
import {powerOptions,freeChargeOptions} from '../game/power.ts';
import {getCells} from '../map/state.ts';
import {distance} from '../map/layouts.ts';
import {openingPlan} from './expert-strategy.ts';
import {freeActionPlan,allowPlannedAction,plannedActionAdvice,plannedActionHint} from './free-action-plan.ts';
import type {FreeActionPlan} from './free-action-plan.ts';
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const capacity=(p:Power)=>2*p.bowls[0]+p.bowls[1]+(p.brainstone===0?2:p.brainstone===1?1:0);
const ordinary=(p:Power)=>p.bowls.reduce((n,x)=>n+x,0);
const view=(s:GameState,id:string):GameState=>({...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}});
export interface TokenOutlook {offers:{playerId:string;power:number;probability:number}[];incomeCharge:number;incomeTokens:number;incomeTokensIII:number;returningTokens:number;neededPower:number;effectivePool:number;shortage:number;expectedPassive:number}
const forecasts=new WeakMap<GameState,Map<string,TokenOutlook>>();
const multiplier=(s:GameState,id:string)=>player(s,id).factionId==='nevlas'&&s.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute')?2:1;
function powerValue(s:GameState,id:string,p:Power){const m=multiplier(s,id);return m*(p.bowls[2]+.3*p.bowls[1])+(p.brainstone===2?3:p.brainstone===1?.9:0);}
/** At most one construction opportunity per unpassed opponent, in turn order.
 * Current resources/range/supply must support the actual build or upgrade. */
export function tokenOutlook(s:GameState,id:string):TokenOutlook{
 let entries=forecasts.get(s);if(!entries){entries=new Map();forecasts.set(s,entries);}const cached=entries.get(id);if(cached)return cached;
 const p=player(s,id),own=s.structures.filter(x=>x.ownerId===id),offerAt=(position:{q:number;r:number})=>Math.max(0,...own.filter(x=>distance(x.position,position)<=2).map(x=>structurePower(s,x)));
 const index=s.playerOrder.indexOf(id),order=[...s.playerOrder.slice(index+1),...s.playerOrder.slice(0,index)];
 const offers:TokenOutlook['offers']=[];
 for(const other of order){
  if(s.main.passed.includes(other))continue;const future=view(s,other);let power=0;
  const can=(a:Record<string,unknown>)=>previewGameAction(future,{...a,playerId:other,turn:future.action.turn,revision:future.main.revision} as GameAction).legal;
  for(const x of s.structures.filter(x=>x.ownerId===other)){
   const amount=offerAt(x.position);if(amount<=power)continue;
   const upgrades=x.type==='mine'?['tradingStation']:x.type==='tradingStation'?['researchLab','planetaryInstitute']:x.type==='researchLab'?['academy']:[];
   if(upgrades.some(to=>can({type:'UPGRADE',position:x.position,to,...(to==='academy'?{academy:'knowledge'}:{})})))power=amount;
  }
  for(const cell of getCells(s.map)){
   const amount=cell.planet?offerAt(cell):0;if(amount<=power)continue;
   if(can({type:'BUILD_MINE',position:{q:cell.q,r:cell.r}}))power=amount;
  }
  if(power)offers.push({playerId:other,power,probability:.5});
 }
 // The next booster is unknown. Gaia tokens return after income, not before charging.
 const income=s.round.number<6?firstRoundIncome(s,p).filter(x=>x.id!=='booster'):[];
 const incomeCharge=income.reduce((n,x)=>n+(x.income.charge??0),0),incomeTokens=income.reduce((n,x)=>n+(x.income.tokens??0),0),incomeTokensIII=income.reduce((n,x)=>n+(x.income.tokensIII??0),0);
 const returningTokens=s.round.number<6?p.gaiaPower:0;
 const neededPower=Math.max(...PUBLIC_SPACES.filter(x=>['power-ore','power-credits'].includes(x.id)).map(x=>x.cost.power??0));
 const effectivePool=multiplier(s,id)*(ordinary(p.power)+incomeTokens+incomeTokensIII+returningTokens)+(typeof p.power.brainstone==='number'||s.round.number<6&&p.power.brainstone==='gaia'?3:0);
 const result={offers,incomeCharge,incomeTokens,incomeTokensIII,returningTokens,neededPower,effectivePool,shortage:Math.max(0,neededPower-effectivePool),expectedPassive:offers.reduce((n,o)=>n+o.power*o.probability,0)};
 entries.set(id,result);return result;
}
/** Enumerate build/no-build branches (at most 8), using engine VP/capacity/Taklons rules. */
function projectedValue(s:GameState,id:string,o:TokenOutlook){
 const initial=player(s,id);let branches=[{power:initial.power,vp:initial.resources.vp,weight:1}];
 for(const offer of o.offers){const next:typeof branches=[];
  for(const b of branches){next.push({...b,weight:b.weight*(1-offer.probability)});
   const projected={...s,players:s.players.map(p=>p.id===id?{...p,power:b.power,resources:{...p.resources,vp:b.vp}}:p)};
   const options=powerOptions(projected,{playerId:id,power:offer.power});
   const option=options.sort((a,b)=>powerValue(s,id,b.power)-b.vp-(powerValue(s,id,a.power)-a.vp))[0];
   next.push(option?{power:option.power,vp:b.vp-option.vp,weight:b.weight*offer.probability}:{...b,weight:b.weight*offer.probability});
  }branches=next;
 }
 let value=0,vpCost=0;
 for(const b of branches){const current=powerValue(s,id,b.power),income=structuredClone(b.power);income.bowls[0]+=o.incomeTokens;income.bowls[2]+=o.incomeTokensIII;
  const best=Math.max(...freeChargeOptions(income,o.incomeCharge).map(p=>powerValue(s,id,p)));
  value+=b.weight*(current+.35*(best-current));vpCost+=b.weight*(initial.resources.vp-b.vp);
 }
 return {value,vpCost};
}
export interface TokenPreparation {plan:FreeActionPlan;outlook:TokenOutlook;chargeGain:number;shortageRelief:number;oreCost:number;reservePenalty:number;reasons:Record<string,number>}
const preparations=new WeakMap<GameState,Map<string,TokenPreparation|undefined>>();
export function tokenPreparation(s:GameState,id:string,a:RecordedAction):TokenPreparation|undefined{
 if(a.type!=='FREE_ACTION'||!['ore-token','xenos-token'].includes(a.id)||s.round.phase!=='action'||!s.main.postAction||s.main.pending.length||s.action.pendingPower.length||s.action.currentPlayerId!==id||s.main.passed.includes(id))return;
 let entries=preparations.get(s);if(!entries){entries=new Map();preparations.set(s,entries);}const key=`${id}:${a.id}:${a.count??1}`;if(entries.has(key))return entries.get(key);entries.set(key,undefined);
 const o=tokenOutlook(s,id),p=player(s,id),count=a.count??1,m=multiplier(s,id),horizon=(6-s.round.number)/5;
 const shortage=s.round.number<6?o.shortage:0;
 const capacityNeed=a.id==='ore-token'?Math.max(0,o.expectedPassive+.35*o.incomeCharge-capacity(p.power)-2*o.incomeTokens):0;
 if(count>Math.max(Math.ceil(shortage/m),Math.ceil(capacityNeed/2)))return;
 let n:GameState;const action={...a,holdTurn:true};try{n=executeGameAction(s,action);}catch{return;}
 const np=player(n,id),before=projectedValue(s,id,o),after=projectedValue(n,id,o);
 // Newly created Xenos III power is not itself evidence of future charging.
 const chargeGain=after.value-before.value-(powerValue(n,id,np.power)-powerValue(s,id,p.power));
 const shortageRelief=Math.min(shortage,count*m),oreCost=p.resources.ore-np.resources.ore,reservePenalty=Math.max(0,2-np.resources.ore)*.9*oreCost;
 const reasons={preparationCharge:chargeGain*(1.5+1.5*horizon),preparationShortage:shortageRelief*(.5+1.5*horizon),preparationOre:-oreCost*1.3,preparationReserve:-reservePenalty,preparationVp:-(after.vpCost-before.vpCost)*(1.5-.5*horizon)};
 const score=Object.values(reasons).reduce((n,x)=>n+x,0);
 if(score<=0)return;
 // Finish this turn with the purchase; do not immediately burn/spend it back in a random loop.
 const end:GameAction={type:'END_TURN',playerId:id,turn:n.action.turn,revision:n.main.revision,holdTurn:true};
 try{const state=executeGameAction(n,end);state.history=[];const plan:FreeActionPlan={reason:'prepare-token-cycle',actions:[action,end],state,score,evidence:{expectedPassive:o.expectedPassive,incomeCharge:o.incomeCharge,incomeTokens:o.incomeTokens+o.incomeTokensIII,returningTokens:o.returningTokens,effectivePool:o.effectivePool,neededPower:o.neededPower,shortage,count}};const result={plan,outlook:o,chargeGain,shortageRelief,oreCost,reservePenalty,reasons};entries.set(key,result);return result;}catch{return;}
}
export const preparedActionPlan=(s:GameState,id:string,a:RecordedAction)=>freeActionPlan(s,id,a)??tokenPreparation(s,id,a)?.plan;
export const allowPreparedAction=(s:GameState,id:string,a:GameAction)=>a.type==='FREE_ACTION'?!!preparedActionPlan(s,id,a):allowPlannedAction(s,id,a);
export function preparedActionAdvice(s:GameState,id:string,a:RecordedAction,n:GameState,_before?:number,_after?:number){
 if(freeActionPlan(s,id,a))return plannedActionAdvice(s,id,a,n);
 const p=tokenPreparation(s,id,a);if(!p)return plannedActionAdvice(s,id,a,n);
 return {score:p.plan.score,reasons:p.reasons,opening:openingPlan(s,id).opening};
}
export function preparedActionHint(s:GameState,id:string,a:RecordedAction){const p=tokenPreparation(s,id,a);return p?p.plan.score:plannedActionHint(s,id,a);}
