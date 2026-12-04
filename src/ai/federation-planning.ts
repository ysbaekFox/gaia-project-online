/** V21: distinguish power for the next federation from already committed power. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {technologyRaceAdjustment} from './technology-race-strategy.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../game/actions.ts';
import {upgradeCost} from '../game/main-actions.ts';
import {structurePower} from '../game/effects.ts';
import {distance} from '../map/layouts.ts';
import {openingEstimate,completeOpeningEffect} from './opening-evaluation.ts';
import {openingAdvice,openingHint,openingActionPlan} from './opening-policy.ts';

const cache=new WeakMap<GameState,Map<string,number>>();
/** Bounded geographic potential, NOT a legal federation quote. Nearer colonies
 * contribute more; power beyond the threshold earns nothing. Actual candidates
 * still go through the engine's adjacency, satellite and minimum-route checks. */
export function federationPreparation(s:GameState,id:string):number {
 if(s.round.phase==='ended'||s.main.passed.includes(id)&&s.round.number===6)return 0;
 let m=cache.get(s);if(!m){m=new Map();cache.set(s,m);}if(m.has(id))return m.get(id)!;
 const p=s.players.find(p=>p.id===id)!,old=s.main.federations.filter(f=>f.ownerId===id);
 const committed=new Set(old.flatMap(f=>f.structures));
 const oldPoints=old.flatMap(f=>[...f.satellites,...(f.stations??[]),...s.structures.filter(x=>f.structures.includes(x.id)).map(x=>x.position)]);
 const ivits=p.factionId==='ivits';
 const eligible=s.structures.filter(x=>x.ownerId===id&&(ivits||!committed.has(x.id)&&oldPoints.every(c=>distance(c,x.position)>1)));
 const threshold=p.factionId==='xenos'&&s.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute')?6:7;
 let power=0;
 if(ivits){
  // Hive expands the SAME federation. Existing upgrades and stations do help.
  power=Math.max(0,eligible.reduce((v,x)=>v+structurePower(s,x),0)+s.spaceStations.filter(x=>x.ownerId===id).length-7*s.main.federationTokens[id].filter(t=>t.source!=='research').length);
 }else for(const anchor of eligible){
  const local=eligible.reduce((v,x)=>{const d=distance(anchor.position,x.position);return v+structurePower(s,x)*(d<=2?1:d===3?.5:0);},0);
  power=Math.max(power,local);
 }
 // An isolated mine/large building is not a prepared federation. Saturation
 // avoids rewarding an eighth point or PI + academy simply for excess power.
 const readiness=ivits?Math.min(7,power)/7:eligible.length<2?0:Math.max(0,Math.min(threshold,power)-2)/(threshold-2);
 const value=4*readiness*readiness;
 m.set(id,value);return value;
}
export const federationEstimate=(s:GameState,id:string)=>openingEstimate(s,id)+federationPreparation(s,id);
const raceCache=new WeakMap<GameState,Map<string,number>>();
/** The bounded tech planner keeps representative routes. Equivalent immediate
 * upgrades must not lose their tech-race value merely because their coordinate
 * was omitted. Match engine cost, old building, target and academy side. */
function upgradeRace(s:GameState,id:string,a:RecordedAction):number|undefined {
 if(a.type!=='UPGRADE'||!['researchLab','academy'].includes(a.to))return;
 const from=s.structures.find(x=>x.ownerId===id&&distance(x.position,a.position)===0)?.type;
 const quote=previewGameAction(s,a);if(!quote.legal||!from)return;
 const cost=JSON.stringify(upgradeCost(s,id,a.position,from,a.to)),key=JSON.stringify([id,from,a.to,a.academy,cost]);
 let m=raceCache.get(s);if(!m){m=new Map();raceCache.set(s,m);}if(m.has(key))return m.get(key)!;
 const values=getLegalGameActions(s,id).filter(b=>b.type==='UPGRADE'&&b.to===a.to&&b.academy===a.academy&&s.structures.some(x=>x.ownerId===id&&x.type===from&&distance(x.position,b.position)===0)&&JSON.stringify(upgradeCost(s,id,b.position,from,b.to))===cost).map(b=>technologyRaceAdjustment(s,id,b));
 const result=Math.max(technologyRaceAdjustment(s,id,a),...values);m.set(key,result);return result;
}
export function federationAdvice(s:GameState,id:string,a:RecordedAction,n:GameState,_before?:number,_after?:number,deferCompletion=false){
 const base=openingAdvice(s,id,a,n),reasons:Record<string,number>={...base.reasons};
 const plan=a.type==='FREE_ACTION'?openingActionPlan(s,id,a):undefined;
 const race=upgradeRace(plan?.beforeGoal??s,id,plan?.reason==='fund-main-action'?plan.actions.at(-1)!:a);if(race!==undefined)reasons.technologyRace=race;
 const effect=plan?.reason==='fund-main-action'?plan.state:n;
 // Opening's mandatory completion already includes the chosen token's resources,
 // VP and effects. The older maximum-token heuristic must not be paid again.
 const done=!deferCompletion&&effect.main.pending.length?completeOpeningEffect(effect,id,federationEstimate):undefined;
 if(done){delete reasons.federationReward;reasons.completedEffect=federationEstimate(done.state,id)-federationEstimate(effect,id);}
 reasons.federationPreparation=federationPreparation(effect,id)-federationPreparation(s,id);
 return {...base,reasons,score:Object.values(reasons).reduce((sum,v)=>sum+v,0)};
}
export function federationHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='FREE_ACTION'){const plan=openingActionPlan(s,id,a);return plan?federationAdvice(s,id,a,plan.state).score:openingHint(s,id,a);}
 if(a.type!=='place-initial-structure'&&['UPGRADE','BUILD_MINE','FORM_FEDERATION','CHOOSE_FEDERATION','CHOOSE_TECH'].includes(a.type))return federationAdvice(s,id,a,executeGameAction(s,{...a,holdTurn:true})).score;
 return openingHint(s,id,a);
}
