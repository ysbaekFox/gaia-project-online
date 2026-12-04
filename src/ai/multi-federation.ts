/** V24 bounded, disjoint federation preparation. Forecasts, never rule authorization. */
import type {GameState} from '../game/setup.ts';
import {applyInitialPlacement,currentStep} from '../game/setup.ts';
import type {StructureType} from '../game/factions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction} from '../game/actions.ts';
import {upgradeCost,upgradeTargets} from '../game/main-actions.ts';
import {structurePower,planetAt} from '../game/effects.ts';
import {SHIPS} from '../game/main-state.ts';
import {firstFederationBenefits,startingMineCommitment,startingMineMergeCost} from './federation-tempo.ts';
export {firstFederationTempo} from './federation-tempo.ts';
import {getCells} from '../map/state.ts';
import {key,DIRECTIONS,type Axial} from '../map/hex.ts';
import {distance} from '../map/layouts.ts';
import {balancedEstimate,balancedAdvice,balancedHint,committedUpgradeCost,federationSubsetCost} from './federation-balance.ts';
import {federationPreparation} from './federation-planning.ts';
import {completeOpeningEffect} from './opening-evaluation.ts';
import {openingActionPlan} from './opening-policy.ts';
import {expansionPlacementEvaluation,freeTerraformPriority} from './expansion-strategy.ts';
const types:StructureType[]=['mine','tradingStation','researchLab','planetaryInstitute','academy'];
type Demand=Record<StructureType,number>;
const empty=():Demand=>({mine:0,tradingStation:0,researchLab:0,planetaryInstitute:0,academy:0});
interface Investment {ore:number;credits:number;actions:number;demand:Demand}
export interface FederationPlan extends Investment {
 structures:string[];points:Axial[];power:number;missingPower:number;satellites:number;value:number;canReachPower:boolean;
}
export interface FederationPortfolio {value:number;plans:FederationPlan[];candidates:number;kind:'independent'|'hive-expansion';bounded:true}
const caches=new WeakMap<GameState,Map<string,FederationPortfolio>>();
const cost=(v:Investment)=>v.ore*.12+v.credits*.035+v.actions*.3;
const sumDemand=(a:Demand,b:Demand)=>Object.fromEntries(types.map(t=>[t,a[t]+b[t]])) as Demand;

/** Costed upgrade chains use engine paths/costs/power and current supply. No future
 * technology/PI abilities or resource income is assumed. A small beam bounds work. */
function investment(s:GameState,id:string,ids:string[],need:number):Investment[] {
 if(need===0)return [{ore:0,credits:0,actions:0,demand:empty()}];
 const p=s.players.find(p=>p.id===id)!;
 let states=[{gain:0,ore:0,credits:0,actions:0,demand:empty()}];
 for(const x of s.structures.filter(x=>ids.includes(x.id))){
  const choices=[{gain:0,ore:0,credits:0,actions:0,demand:empty()}];
  if(!x.shared&&!x.lost){
   const walk=(from:StructureType,ore:number,credits:number,actions:number,demand:Demand)=>{
    if(actions>=3)return;
    for(const to of upgradeTargets(s,id,from)){
     if(p.supply[to]-demand[to]<=0)continue;
     const q=upgradeCost(s,id,x.position,from,to),d={...demand};d[from]--;d[to]++;
     const next={ore:ore+(q.ore??0),credits:credits+(q.credits??0),actions:actions+1,demand:d};
     const gain=structurePower(s,{...x,type:to})-structurePower(s,x);
     if(gain>0)choices.push({...next,gain});walk(to,next.ore,next.credits,next.actions,d);
    }
   };
   walk(x.type,0,0,0,empty());
  }
  const expanded=states.flatMap(a=>choices.map(b=>({gain:Math.min(need,a.gain+b.gain),ore:a.ore+b.ore,credits:a.credits+b.credits,actions:a.actions+b.actions,demand:sumDemand(a.demand,b.demand)})))
   .filter(a=>types.every(t=>a.demand[t]<=p.supply[t]));
  const unique=new Map<string,typeof states[number]>();
  for(const a of expanded){const k=`${a.gain}:${types.map(t=>a.demand[t]).join(',')}`;if(!unique.has(k)||cost(a)<cost(unique.get(k)!))unique.set(k,a);}
  // Preserve each attainable power level, then the cheapest alternatives.
  const ordered=[...unique.values()].sort((a,b)=>cost(a)-cost(b));const kept=new Set<typeof states[number]>();
  for(let gain=0;gain<=need;gain++){const a=ordered.find(a=>a.gain===gain);if(a)kept.add(a);}
  for(const a of ordered){if(kept.size>=24)break;kept.add(a);}states=[...kept];
 }
 return states.filter(a=>a.gain>=need).sort((a,b)=>cost(a)-cost(b)).slice(0,4);
}

export function federationPortfolio(s:GameState,id:string):FederationPortfolio {
 let cache=caches.get(s);if(!cache){cache=new Map();caches.set(s,cache);}const hit=cache.get(id);if(hit)return hit;
 const p=s.players.find(p=>p.id===id)!,hive=p.factionId==='ivits';
 const result: FederationPortfolio={value:0,plans:[],candidates:0,kind:hive?'hive-expansion':'independent',bounded:true};cache.set(id,result);
 if(s.round.phase==='ended'||s.round.number===6&&s.main.passed.includes(id))return result;
 // Hive retains its cumulative threshold evaluation; independent districts would be wrong.
 if(hive){result.value=federationPreparation(s,id);return result;}
 const own=s.structures.filter(x=>x.ownerId===id),old=s.main.federations.filter(f=>f.ownerId===id);
 const committed=new Set(old.flatMap(f=>f.structures));const oldPoints=old.flatMap(f=>[...f.satellites,...(f.stations??[]),...own.filter(x=>f.structures.includes(x.id)).map(x=>x.position)]);
 const eligible=own.filter(x=>!committed.has(x.id)&&oldPoints.every(c=>distance(c,x.position)>1));
 if(!eligible.length)return result;
 const threshold=p.factionId==='xenos'&&own.some(x=>x.type==='planetaryInstitute')?6:7;
 const cells=getCells(s.map),byKey=new Map(cells.map(c=>[key(c),c])),at=new Map(eligible.map(x=>[key(x.position),x]));
 const allowed=new Set(cells.filter(c=>oldPoints.every(x=>distance(x,c)>1)&&(at.has(key(c))||!planetAt(s,c)&&!(c.kind==='Interspace'&&SHIPS.includes(c.sectorId)))).map(key));
 const neighbors=(k:string)=>{const c=byKey.get(k)!;return DIRECTIONS.map(d=>key({q:c.q+d.q,r:c.r+d.r})).filter(k=>allowed.has(k));};
 const seen=new Set<string>(),candidates:FederationPlan[]=[];
 const tokens=p.power.bowls.reduce((a,b)=>a+b,0)+(typeof p.power.brainstone==='number'?1:0);
 for(const anchor of eligible){
  const footprint=new Set([key(anchor.position)]);
  // Adjacent own colonies are indivisible, including colonies adjoining satellites.
  const closure=()=>{let changed=true;while(changed){changed=false;for(const k of [...footprint])for(const n of neighbors(k))if(at.has(n)&&!footprint.has(n)){footprint.add(n);changed=true;}}};
  for(let grow=0;grow<5;grow++){
   closure();const selected=[...footprint].flatMap(k=>at.has(k)?[at.get(k)!]:[]),ids=selected.map(x=>x.id).sort();
   const sats=[...footprint].filter(k=>!at.has(k)).length,power=selected.reduce((a,x)=>a+structurePower(s,x),0);
   if(sats>6)break;
   const signature=ids.join('|')+':'+[...footprint].sort().join('|');
   if(!seen.has(signature)){
    seen.add(signature);const missing=Math.max(0,threshold-power),investments=investment(s,id,ids,missing);
    for(const invest of investments.length?investments:[undefined]){
    const cheap=invest??{ore:0,credits:0,actions:0,demand:empty()},readiness=Math.min(1,power/threshold);
    const shortage=Math.max(0,cheap.ore-p.resources.ore)*.12+Math.max(0,cheap.credits-p.resources.credits)*.025+Math.max(0,sats-tokens)*.25;
    const time=invest?1/(1+cheap.actions/(Math.max(1,7-s.round.number)*2)):0.35;
    const value=4*readiness*readiness*time/(1+cost(cheap)+sats*.18+shortage);
    candidates.push({...cheap,structures:ids,points:[...footprint].map(k=>{const c=byKey.get(k)!;return {q:c.q,r:c.r};}),power,missingPower:missing,satellites:sats,value,canReachPower:!!invest});
    }
   }
   // A ready plan must not absorb another district just for surplus power.
   if(power>=threshold)break;
   // 0/1 shortest path to the next own group; occupied planets/ships/old federations block paths.
   const queue=[...footprint],dist=new Map(queue.map(k=>[k,0])),prev=new Map<string,string>(),done=new Set<string>();let target:string|undefined;
   while(queue.length){const k=queue.shift()!;if(done.has(k))continue;done.add(k);if(at.has(k)&&!footprint.has(k)){target=k;break;}
    for(const n of neighbors(k)){const d=dist.get(k)!+(at.has(n)||footprint.has(n)?0:1);if(d+sats>6||d>=(dist.get(n)??Infinity))continue;dist.set(n,d);prev.set(n,k);if(at.has(n))queue.unshift(n);else queue.push(n);}
   }
   if(!target)break;for(let k:string|undefined=target;k&&!footprint.has(k);k=prev.get(k))footprint.add(k);
  }
 }
 result.candidates=candidates.length;
 // Disjoint set packing: no shared buildings, satellites, or direct adjacency.
 // Shared stock and supply are evaluated over the entire portfolio, not per plan.
 const groups=new Map<string,FederationPlan[]>();
 for(const plan of candidates.sort((a,b)=>b.value-a.value)){const k=plan.structures.join('|');groups.set(k,[...(groups.get(k)??[]),plan]);}
 // Round-robin alternatives so supply variants cannot crowd out geography.
 const ordered=[0,1,2,3].flatMap(i=>[...groups.values()].flatMap(g=>g[i]?[g[i]]:[])).slice(0,48);
 type Bundle={plans:FederationPlan[];value:number;ore:number;credits:number;satellites:number;demand:Demand};
 let beam:Bundle[]=[{plans:[],value:0,ore:0,credits:0,satellites:0,demand:empty()}];
 for(const plan of ordered){
  const added:Bundle[]=[];
  for(const b of beam){
   if(b.plans.length>=5||b.plans.some(x=>x.points.some(a=>plan.points.some(c=>distance(a,c)<=1))))continue;
   const demand=sumDemand(b.demand,plan.demand);if(types.some(t=>demand[t]>p.supply[t]))continue;
   const ore=b.ore+plan.ore,credits=b.credits+plan.credits,satellites=b.satellites+plan.satellites;
   const additionalShortage=Math.max(0,ore-p.resources.ore)-Math.max(0,b.ore-p.resources.ore)-Math.max(0,plan.ore-p.resources.ore);
   const additionalTokens=Math.max(0,satellites-tokens)-Math.max(0,b.satellites-tokens)-Math.max(0,plan.satellites-tokens);
   const additionalCredits=Math.max(0,credits-p.resources.credits)-Math.max(0,b.credits-p.resources.credits)-Math.max(0,plan.credits-p.resources.credits);
   const marginal=plan.value/(1+Math.max(0,additionalShortage)*.12+Math.max(0,additionalCredits)*.025+Math.max(0,additionalTokens)*.25);
   added.push({plans:[...b.plans,plan],value:b.value+marginal,ore,credits,satellites,demand});
  }
  beam=[...beam,...added].sort((a,b)=>b.value-a.value).slice(0,32);
 }
 result.value=beam[0].value;result.plans=beam[0].plans;return result;
}
export const multiFederationPotential=(s:GameState,id:string)=>federationPortfolio(s,id).value;
export const multiFederationEstimate=(s:GameState,id:string)=>balancedEstimate(s,id)-federationPreparation(s,id)+multiFederationPotential(s,id)-startingMineCommitment(s,id);
export function multiFederationAdvice(s:GameState,id:string,a:RecordedAction,n:GameState,_before?:number,_after?:number,completionEstimate=multiFederationEstimate){
 const base=balancedAdvice(s,id,a,n,undefined,undefined,true),reasons={...base.reasons};
 const plan=a.type==='FREE_ACTION'?openingActionPlan(s,id,a):undefined,effect=plan?.reason==='fund-main-action'?plan.state:n;
 delete reasons.federationPreparation;
 reasons.multiFederationPreparation=multiFederationPotential(effect,id)-multiFederationPotential(s,id);
 const done=effect.main.pending.length?completeOpeningEffect(effect,id,completionEstimate):undefined;
 if(done){reasons.committedUpgrade=-committedUpgradeCost(s,id,done.state);delete reasons.federationReward;reasons.completedEffect=multiFederationEstimate(done.state,id)-multiFederationEstimate(effect,id);
  if('freeTerraformExpansion' in reasons&&effect.main.pending[0]?.bonus?.steps){const choice=done.actions.find(x=>x.type==='CHOOSE_MINE'&&x.position);reasons.freeTerraformExpansion=choice?freeTerraformPriority(effect,id,choice,done.state):0;}
 }
 reasons.startingMineMerge=startingMineCommitment(s,id)-startingMineCommitment(effect,id);
 Object.assign(reasons,firstFederationBenefits(s,id,done?.state??effect));
 return {...base,reasons,score:Object.values(reasons).reduce((x,y)=>x+y,0)};
}
export function multiFederationHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='FREE_ACTION'){const plan=openingActionPlan(s,id,a);return plan?multiFederationAdvice(s,id,a,plan.state).score:balancedHint(s,id,a);}
 if(a.type!=='place-initial-structure'&&['UPGRADE','FORM_FEDERATION','BUILD_MINE','CHOOSE_MINE','CHOOSE_FEDERATION','CHOOSE_TECH','CHOOSE_RESEARCH','PUBLIC_ACTION','SPECIAL_ACTION'].includes(a.type))return multiFederationAdvice(s,id,a,executeGameAction(s,{...a,holdTurn:true})).score;
 return balancedHint(s,id,a);
}
/** Cheap subset ordering before expensive route validation; actual route impact is
 * assessed by the real post-declaration state during candidate evaluation. */
export function multiFederationSubsetCost(s:GameState,id:string,ids:string[]){
 const portfolio=federationPortfolio(s,id);if(portfolio.kind==='hive-expansion')return 0;
 const touched=portfolio.plans.filter(p=>p.structures.some(x=>ids.includes(x)));
 return federationSubsetCost(s,id,ids)+startingMineMergeCost(s,id,ids)+Math.max(0,touched.length-1)*1.5;
}

export function multiFederationPlacementEvaluation(s:GameState,id:string,position:Axial){
 const old=expansionPlacementEvaluation(s,id,position),step=currentStep(s)!;
 const next=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:id,stepIndex:s.placement.index,structureType:step.structureType,position});
 return {...old,score:old.score+multiFederationPotential(next,id)-multiFederationPotential(s,id)};
}
