/** V4: early research needs an expansion route or a concrete advanced-tech destination.
 * These are search priors, not rules, VP or learned rewards. V1–V3 remain reproducible. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import type {Research} from '../game/resources.ts';
import {ownsTech,planetAt} from '../game/effects.ts';
import {navigationRange} from '../game/terraforming.ts';
import {canAdvance,previewMainAction} from '../game/main-actions.ts';
import {getCells} from '../map/state.ts';
import {distance} from '../map/layouts.ts';
import {SHIPS,TRACKS} from '../game/main-state.ts';
import {technologyValue} from './expert-strategy.ts';
import {competitionAdvice,competitionHint} from './competition-strategy.ts';
import {planningEstimate} from './planning-strategy.ts';

const early=(s:GameState)=>Math.max(0,4-s.round.number)/3;
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const plans=new WeakMap<GameState,Map<string,ReturnType<typeof computePlan>>>();
function computePlan(s:GameState,id:string){
 const p=player(s,id),range=navigationRange(p.research.navigation)+(ownsTech(s,id,'lf-range')?1:0);
 const exception=p.factionId==='ivits'||p.factionId==='bal-taks';
 const origins=[...s.structures.filter(x=>x.ownerId===id),...s.spaceStations.filter(x=>x.ownerId===id)].map(x=>x.position);
 // Geographic opportunities, not a claim that every planet is immediately affordable.
 const newTargets=getCells(s.map).filter(c=>
  (planetAt(s,c)&&!s.structures.some(x=>distance(x.position,c)===0)&&!s.gaiaformersOnBoard.some(x=>distance(x.position,c)===0))||
  (c.kind==='Interspace'&&SHIPS.includes(c.sectorId)&&!s.main.explored[id].includes(c.sectorId)))
  .filter(c=>{const d=Math.min(...origins.map(o=>distance(o,c)));return d>range&&d<=range+1;}).length;
 // Evaluate access on a future main-action slot, even while choosing a technology.
 // The engine still checks ship access, remaining use, payment and follow-up targets.
 const view={...s,action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false}};
 const request={playerId:id,turn:s.action.turn,revision:s.main.revision};
 const temporary=range<2&&!exception&&!s.main.passed.includes(id)&&(
  previewMainAction(view,{...request,type:'PUBLIC_ACTION',id:'twilight-range'}).legal||
  previewMainAction(view,{...request,type:'SPECIAL_ACTION',id:'booster-range'}).legal);
 const gap=range>=2||exception?0:temporary?.5:1;
 return {range,exception,temporary,gap,newTargets};
}
export function navigationPlan(s:GameState,id:string){
 let entries=plans.get(s);if(!entries){entries=new Map();plans.set(s,entries);}
 let plan=entries.get(id);if(!plan){plan=computePlan(s,id);entries.set(id,plan);}return plan;
}
/** Available tile, useful effect, distance to level four, and qualification/competition. */
export function advancedResearchTarget(s:GameState,id:string,track:keyof Research){
 const p=player(s,id),level=p.research[track];
 // Reaching 4 already unlocks the tile; 4→5 does not bring acquisition closer.
 if(level>=4)return 0;
 const tile=s.main.technologySlots.find(t=>t.advanced&&t.track===track&&t.remaining>0&&!s.main.technologies[id].some(x=>x.id===t.id));
 if(!tile)return 0;
 const basic=s.main.technologies[id].some(t=>!t.covered&&!s.main.technologySlots.find(x=>x.id===t.id)?.advanced);
 const ready=s.main.federationTokens[id].some(t=>t.green)&&basic;
 const rivals=s.players.filter(r=>r.id!==id&&r.research[track]>=4&&s.main.federationTokens[r.id].some(t=>t.green)&&s.main.technologies[r.id].some(t=>!t.covered&&!s.main.technologySlots.find(x=>x.id===t.id)?.advanced)).length;
 const race=rivals?(level===3&&ready?1.25:.4):1;
 return Math.min(10,technologyValue(s,id,tile.id)*.6/(4-level)*(ready?1:.35)*race);
}
function researchAdjustment(s:GameState,id:string,track:keyof Research){
 const f=early(s);if(!f)return 0;
 const p=player(s,id),plan=navigationPlan(s,id),target=advancedResearchTarget(s,id,track);
 if(track==='navigation')return f*(target+plan.gap*(p.research.navigation===1?12:8)*(.5+Math.min(4,plan.newTargets)/8));
 // Income remains in the engine-based state value. Only unfunded navigation delay is discounted.
 const delay=(track==='economy'||track==='science'?8:2)*plan.gap;
 return f*(target-delay);
}
function rangeTileAdjustment(s:GameState,id:string){
 const p=player(s,id);if(ownsTech(s,id,'lf-range'))return 0;
 return early(s)*(navigationRange(p.research.navigation)<2?(p.factionId==='bal-taks'?12:p.factionId==='ivits'?3:8):2);
}
export function navigationHint(s:GameState,id:string,a:RecordedAction){
 let hint=competitionHint(s,id,a);
 if((a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')&&a.track)hint+=researchAdjustment(s,id,a.track);
 if(a.type==='CHOOSE_TECH'){
  if(a.id==='lf-range')hint+=rangeTileAdjustment(s,id);
  const slot=s.main.technologySlots.find(t=>t.id===a.id);
  if(slot?.track&&!slot.advanced&&canAdvance(s,player(s,id),slot.track))hint+=researchAdjustment(s,id,slot.track);
 }
 return hint;
}
export function navigationAdvice(s:GameState,id:string,a:RecordedAction,next:GameState,before=planningEstimate(s,id),after=planningEstimate(next,id)){
 const advice=competitionAdvice(s,id,a,next,before,after),reasons={...advice.reasons};
 if(!early(s))return advice;
 const p=player(s,id),np=player(next,id);
 // Actual deltas include automatic research under basic tiles and faction/artifact choices.
 for(const track of TRACKS)if(np.research[track]>p.research[track])reasons.navigationPlan=(reasons.navigationPlan??0)+researchAdjustment(s,id,track);
 if(!ownsTech(s,id,'lf-range')&&ownsTech(next,id,'lf-range'))reasons.rangeTechnology=rangeTileAdjustment(s,id);
 if(ownsTech(s,id,'lf-range')&&!ownsTech(next,id,'lf-range')&&navigationRange(np.research.navigation)<2&&!navigationPlan(s,id).exception)reasons.lostRange=-8*early(s);
 return {...advice,reasons,score:Object.values(reasons).reduce((sum,v)=>sum+v,0)};
}
