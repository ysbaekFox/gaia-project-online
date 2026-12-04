import {TECH_TIMING} from '../game/technology-timing.ts';
/** V26 tactical comparisons. Engine transitions provide effects and research;
 * estimates never grant future resources or authorize a second main action. */
import type {GameState} from '../game/setup.ts';
import {executeGameAction,previewGameAction,type GameAction} from '../game/actions.ts';
import {getLegalMainActions} from '../game/main-actions.ts';
import {TRACKS} from '../game/main-state.ts';
import {ownsTech} from '../game/effects.ts';
import {technologyValue,candidateHint} from './expert-strategy.ts';
import {navigationHint,navigationPlan} from './navigation-strategy.ts';
import {researchStepAssessment} from './research-landmarks.ts';
import {expansionDevelopmentReasons,isExpansionTactic} from './expansion-development.ts';
import {tacticalStateDelta} from './tactical-state.ts';
import {committedUpgradeCost} from './federation-balance.ts';
import {timingAdjustments} from './action-timing.ts';
import {resourceAdjustments} from './resource-planning.ts';
import {researchPressureHint} from './research-pressure-strategy.ts';
import {mineOpportunity} from './opportunity-strategy.ts';
import {federationCostReasons} from './federation-cost.ts';
import {startingMineCommitment,firstFederationBenefits} from './federation-tempo.ts';
const raceCache=new WeakMap<GameState,Map<string,number>>();
function raceCorrection(s:GameState,id:string,a:GameAction){
 let m=raceCache.get(s);if(!m){m=new Map();raceCache.set(s,m);}const key=JSON.stringify(a);if(m.has(key))return m.get(key)!;
 // The existing race planner reaches at most two main turns. Avoid running it
 // on unrelated opening tracks where neither seat is near qualification.
 const tracks=a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH'?(a.track?[a.track]:[]):a.type==='CHOOSE_TECH'?s.main.technologySlots.filter(t=>t.id===a.id&&t.track).map(t=>t.track!):[];
 const relevant=tracks.some(t=>s.players.some(p=>p.research[t]>=(p.id===id?2:3)));
 const value=relevant?researchPressureHint(s,id,a)-navigationHint(s,id,a):0;m.set(key,value);return value;
}

export {chargeProgress,chargeTechnologyValue} from './technology-economy.ts';
/** Immediate rewards are already in the engine result. Repeatable basic tiles
 * now have a persistent state potential, so no acquisition-only bonus is added. */
export const contextualTechnologyValue=(s:GameState,id:string,tech:string,acquiring=true)=>
 TECH_TIMING[tech]==='instant'||TECH_TIMING[tech]==='income'||tech==='charge4'?0:technologyValue(s,id,tech,acquiring);
export interface ChoiceCompletion {state:GameState;actions:GameAction[];score:number;reasons:Record<string,number>;tracks:string[]}
function reasons(before:GameState,id:string,after:GameState,first:GameAction,mineCosts:Record<string,number>){
 const p=before.players.find(p=>p.id===id)!,n=after.players.find(p=>p.id===id)!;
 const changed=TRACKS.filter(t=>n.research[t]>p.research[t]);
 // The acquired tile is already active when research is awarded. In particular,
 // +1 range can solve the navigation gap before choosing a free track advance.
 const context={...before,main:{...before.main,technologies:after.main.technologies,federationTokens:after.main.federationTokens}};
 const research=changed.reduce((v,track)=>v+navigationHint(context,id,{type:'CHOOSE_RESEARCH',playerId:id,turn:before.action.turn,revision:before.main.revision,track}),0);
 const added=after.main.technologies[id].filter(t=>!before.main.technologies[id].some(x=>x.id===t.id));
 const covered=after.main.technologies[id].filter(t=>t.covered&&before.main.technologies[id].some(x=>x.id===t.id&&!x.covered));
 const rangeAction:GameAction={type:'CHOOSE_TECH',id:'lf-range',playerId:id,turn:before.action.turn,revision:before.main.revision};
 const rangeTechnology=!ownsTech(before,id,'lf-range')&&ownsTech(after,id,'lf-range')?navigationHint(before,id,rangeAction)-candidateHint(before,id,rangeAction):0;
 const lostRange=ownsTech(before,id,'lf-range')&&!ownsTech(after,id,'lf-range')&&navigationPlan(after,id).gap>0?-8*Math.max(0,4-before.round.number)/3:0;
 const delta=tacticalStateDelta(before,id,after);
 // researchStepAssessment includes the runway delta already present in delta.
 delete delta.navigationRunway;
 const federation=first.type==='FORM_FEDERATION'?{...federationCostReasons(before,id,first,after),startingMineMerge:startingMineCommitment(before,id)-startingMineCommitment(after,id),...firstFederationBenefits(before,id,after)}:{};
 return {...delta,...mineCosts,...federation,...expansionDevelopmentReasons(before,id,after),...timingAdjustments(before,id,first,after),technologyRace:raceCorrection(before,id,first),constructionBudget:resourceAdjustments(before,id,first,after).constructionBudget,researchLandmarks:researchStepAssessment(before,id,after).score,research,rangeTechnology,lostRange,committedUpgrade:-committedUpgradeCost(before,id,after),
  technology:added.reduce((v,t)=>v+contextualTechnologyValue(before,id,t.id)*.2,0),
  cover:-covered.reduce((v,t)=>v+contextualTechnologyValue(before,id,t.id,false)*.2,0)};
}
/** Resolve mandatory choices only; compare every legal research destination
 * before beam pruning. The three-path beam is not an exhaustive game search. */
export function completeTacticalEffect(before:GameState,id:string,first:GameAction,check=()=>{}):ChoiceCompletion|undefined{
 if(!previewGameAction(before,first).legal)return;
 const request={...first,holdTurn:true};let frontier=[{state:executeGameAction(before,request),actions:[request],mineCosts:mineOpportunity(before,id,first)}];
 let best:ChoiceCompletion|undefined;
 for(let depth=0;frontier.length&&depth<10;depth++){
  const next:typeof frontier=[];
  for(const path of frontier){
   check();path.state.history=[];
   if(!path.state.main.pending.length){
    const terms=reasons(before,id,path.state,first,path.mineCosts),score=Object.values(terms).reduce((a,b)=>a+b,0);
    if(!best||score>best.score)best={...path,score,reasons:terms,tracks:TRACKS.filter(t=>path.state.players.find(p=>p.id===id)!.research[t]>before.players.find(p=>p.id===id)!.research[t])};
    continue;
   }
   if(path.state.main.pending[0].playerId!==id)continue;
   for(const action of getLegalMainActions(path.state,id)){
    check();const a={...action,holdTurn:true},mineCosts={...path.mineCosts};
    for(const [k,v] of Object.entries(mineOpportunity(path.state,id,a)))mineCosts[k]=(mineCosts[k]??0)+v;
    next.push({state:executeGameAction(path.state,a),actions:[...path.actions,a],mineCosts});
   }
  }
  frontier=next.map(x=>({x,v:Object.values(reasons(before,id,x.state,first,x.mineCosts)).reduce((a,b)=>a+b,0)})).sort((a,b)=>b.v-a.v).slice(0,3).map(x=>x.x);
 }
 return best;
}
const choices=new WeakMap<GameState,Map<string,ChoiceCompletion|undefined>>();
export function cachedTacticalEffect(s:GameState,id:string,a:GameAction,check=()=>{}){
 let map=choices.get(s);if(!map){map=new Map();choices.set(s,map);}const k=JSON.stringify(a);
 if(!map.has(k))map.set(k,completeTacticalEffect(s,id,a,check));return map.get(k);
}
export const technologyChoice=cachedTacticalEffect;
export function tacticalTechnologyHint(s:GameState,id:string,a:GameAction){
 if(a.type==='RESEARCH'||a.type==='CHOOSE_TECH'||a.type==='CHOOSE_RESEARCH'||isExpansionTactic(a))return technologyChoice(s,id,a)?.score??-100;
 return candidateHint(s,id,a);
}
