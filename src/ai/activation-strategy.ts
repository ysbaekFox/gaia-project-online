/** V7: evaluate forced effects before pruning, and fund concrete early construction.
 * Bonuses are bounded search priors, never rewards or additional resources. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import type {GameAction} from '../game/actions.ts';
import {executeGameAction,getLegalGameActions} from '../game/actions.ts';
import {getLegalMainActions,previewMainAction} from '../game/main-actions.ts';
import {getLegalActions as getBuildActions} from '../game/build-mine.ts';
import {planningEstimate} from './planning-strategy.ts';
import {researchPressureAdvice,researchPressureHint} from './research-pressure-strategy.ts';

const horizon=(s:GameState)=>Math.max(0,6-s.round.number)/5;
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const view=(s:GameState,id:string):GameState=>({...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}});
const key=(a:RecordedAction)=>JSON.stringify(a);
const cache=new WeakMap<GameState,Map<string,ReturnType<typeof compute>>>();
/** Only mandatory choices for this player; no free main actions or hypothetical income.
 * Opponent charging remains for real search. Limit work and never value an unfinished effect. */
export function completedEffect(input:GameState,id:string):GameState|undefined{
 let frontier=[input],best:GameState|undefined,score=-Infinity,checks=0;
 for(let depth=0;frontier.length&&depth<8;depth++){
  const next:GameState[]=[];
  for(const s of frontier){
   if(!s.main.pending.length){const value=planningEstimate(s,id);if(value>score){score=value;best=s;}continue;}
   if(s.main.pending[0].playerId!==id)continue;
   for(const a of getLegalMainActions(s,id)){
    if(checks++>=64)break;
    const n=executeGameAction(s,{...a,holdTurn:true});n.history=[];next.push(n);
   }
  }
  frontier=next.sort((a,b)=>planningEstimate(b,id)-planningEstimate(a,id)).slice(0,4);
 }
 return best;
}
function resourceValue(s:GameState,id:string,n:GameState){
 const p=player(s,id),np=player(n,id),targets={ore:4,credits:8,knowledge:4,qic:3},weights={ore:1.8,credits:.6,knowledge:1.3,qic:2};
 return (Object.keys(targets) as (keyof typeof targets)[]).reduce((sum,r)=>sum+Math.min(Math.max(0,np.resources[r]-p.resources[r]),Math.max(0,targets[r]-p.resources[r]))*weights[r],0)*horizon(s);
}
/** Does the actual receipt enable a build that was unaffordable before it?
 * This is a future opportunity, not a promise opponents leave the planet available. */
function constructionOpportunity(s:GameState,id:string,n:GameState){
 if(!horizon(s))return 0;
 const before=view(s,id),after=view(n,id),p=player(after,id);
 const actions:GameAction[]=[...getBuildActions(after,id)];
 for(const x of after.structures.filter(x=>x.ownerId===id)){
  const targets=x.type==='mine'?['tradingStation'] as const:x.type==='tradingStation'?['researchLab'] as const:[];
  for(const to of targets)if(p.supply[to]){
   const a={type:'UPGRADE' as const,playerId:id,turn:after.action.turn,revision:after.main.revision,position:x.position,to};
   if(previewMainAction(after,a).legal)actions.push(a);
  }
 }
 let best=0;
 for(const a of actions.slice(0,16)){
  const previous={...a,turn:before.action.turn,...('revision' in a?{revision:before.main.revision}:{})};
  // Supply, navigation, planet status and costs are all validated by the shared engine.
  if(getLegalGameActions(before,id,[previous]).length)continue;
  const built=completedEffect(executeGameAction(after,{...a,holdTurn:true}),id);
  if(!built)continue;
  const gain=planningEstimate(built,id)-planningEstimate(after,id);
  best=Math.max(best,Math.max(0,gain));
 }
 return Math.min(4,best*.5)*horizon(s);
}
function compute(s:GameState,id:string,a:RecordedAction,next?:GameState){
 const zero={netEffect:0,completion:0,resourceUse:0,construction:0,artifactRace:0};
 if(!('playerId' in a)||s.round.phase!=='action'||!['PUBLIC_ACTION','SPECIAL_ACTION','ARTIFACT'].includes(a.type))return zero;
 let n:GameState;try{n=next??executeGameAction(s,{...a,holdTurn:true});}catch{return zero;}
 const choice=n.main.pending[0];
 // Technology/research destinations retain V6's separate race and navigation guidance.
 const complete=choice?.playerId===id&&['mine','range','gaia'].includes(choice.kind)?completedEffect(n,id):undefined;
 const result={...zero,netEffect:planningEstimate(n,id)-planningEstimate(s,id),completion:complete?planningEstimate(complete,id)-planningEstimate(n,id):0};
 if((a.type==='ARTIFACT'||a.type==='SPECIAL_ACTION')&&horizon(s)){
  result.resourceUse=resourceValue(s,id,n);
  if(result.resourceUse>0)result.construction=constructionOpportunity(s,id,n);
 }
 if(a.type==='ARTIFACT'&&horizon(s)&&(result.netEffect>0||result.resourceUse>0||result.completion>0)){
  let rivals=0;
  for(const rival of s.players){if(rival.id===id||s.main.passed.includes(rival.id))continue;
   const other=view(s,rival.id);
   if(previewMainAction(other,{type:'ARTIFACT',id:a.id,playerId:rival.id,turn:other.action.turn,revision:other.main.revision}).legal)rivals++;
  }
  result.artifactRace=Math.min(2,rivals)*1.5*horizon(s);
 }
 return result;
}
export function activationBenefits(s:GameState,id:string,a:RecordedAction,next?:GameState){
 let entries=cache.get(s);if(!entries){entries=new Map();cache.set(s,entries);}
 const k=`${id}:${key(a)}`;let value=entries.get(k);if(!value){value=compute(s,id,a,next);entries.set(k,value);}return value;
}
export function activationHint(s:GameState,id:string,a:RecordedAction){
 // Allocation variants retain their real cost in advice; rank the action family using
 // its legal default allocation once instead of repeating expensive lookahead per token mix.
 const rankAction=a.type==='ARTIFACT'?{...a,tokens:undefined}:a;
 const b=activationBenefits(s,id,rankAction);
 return researchPressureHint(s,id,a)+b.netEffect+b.completion+b.resourceUse+b.construction+b.artifactRace;
}
export function activationAdvice(s:GameState,id:string,a:RecordedAction,next:GameState,before=planningEstimate(s,id),after=planningEstimate(next,id)){
 const base=researchPressureAdvice(s,id,a,next,before,after),b=activationBenefits(s,id,a,next);
 const reasons={...base.reasons,completedEffect:b.completion,resourceUse:b.resourceUse,constructionOpportunity:b.construction,artifactRace:b.artifactRace};
 return {...base,reasons,score:Object.values(reasons).reduce((sum,x)=>sum+x,0)};
}
