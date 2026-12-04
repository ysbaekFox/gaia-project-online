/** V8: conserve ore and use conversions to fund concrete actions, not token inventory.
 * All chains run through the engine. No resource injection or forced opponent charging. */
import type {StrategyAdvice} from './expert-strategy.ts';
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import type {GameAction} from '../game/actions.ts';
import type {MainRequest} from '../game/main-actions.ts';
import {executeGameAction,previewGameAction} from '../game/actions.ts';
import {PUBLIC_SPACES} from '../game/main-actions.ts';
import {getLegalActions as buildActions} from '../game/build-mine.ts';
import {firstRoundIncome} from '../game/round.ts';
import {distance} from '../map/layouts.ts';
import {activationAdvice,activationHint,completedEffect} from './activation-strategy.ts';
import {planningEstimate} from './planning-strategy.ts';

type Free=Extract<GameAction,{type:'FREE_ACTION'}>;
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const horizon=(s:GameState)=>Math.max(0,6-s.round.number)/5;
export function powerCirculation(s:GameState,id:string){
 const p=player(s,id),income=firstRoundIncome(s,p);
 const nextCharge=s.round.number<6?income.reduce((n,x)=>n+(x.income.charge??0),0):0;
 const incomingTokens=s.round.number<6?income.reduce((n,x)=>n+(x.income.tokens??0)+(x.income.tokensIII??0),0):0;
 const own=s.structures.filter(x=>x.ownerId===id);
 const neighbors=s.players.filter(p=>p.id!==id&&!s.main.passed.includes(p.id)&&s.structures.some(x=>x.ownerId===p.id&&own.some(o=>distance(o.position,x.position)<=2))).length;
 const queued=p.power.bowls[0]+(p.power.brainstone===0?1:0);
 const waiting=queued+p.power.bowls[1]+(p.power.brainstone===1?1:0);
 return {pool:p.power.bowls.reduce((a,b)=>a+b,0)+(typeof p.power.brainstone==='number'?1:0),queued,nextCharge,incomingTokens,neighbors,
  chargesToNextIII:waiting?queued+1:null,slow:nextCharge<=queued&&neighbors===0};
}
const bind=(s:GameState,id:string,a:GameAction):GameAction=>({...a,playerId:id,turn:s.action.turn,...('revision' in a?{revision:s.main.revision}:{})} as GameAction);
function attempt(s:GameState,a:GameAction){try{const n=executeGameAction(s,{...a,holdTurn:true});n.history=[];return n;}catch{return undefined;}}
function requests(s:GameState,id:string):GameAction[]{
 const base={playerId:id,turn:s.action.turn,revision:s.main.revision};
 const raw:MainRequest[]=[...PUBLIC_SPACES.map(x=>({type:'PUBLIC_ACTION' as const,id:x.id})),...s.main.artifacts.map(id=>({type:'ARTIFACT' as const,id}))];
 for(const x of s.structures.filter(x=>x.ownerId===id&&!x.shared&&!x.lost)){
  if(x.type==='mine')raw.push({type:'UPGRADE',position:x.position,to:'tradingStation'});
  if(x.type==='tradingStation')for(const to of ['researchLab','planetaryInstitute'] as const)raw.push({type:'UPGRADE',position:x.position,to});
  if(x.type==='researchLab')for(const academy of ['knowledge','qic'] as const)raw.push({type:'UPGRADE',position:x.position,to:'academy',academy});
 }
 return [...raw.map(a=>({...a,...base})),...buildActions(s,id)];
}
export interface ConversionRoute {score:number;goal:GameAction;exchange?:Free;state:GameState}
const cache=new WeakMap<GameState,Map<string,ConversionRoute|undefined>>();
/** A main action must become newly legal, and one fewer conversion must not suffice. */
function bestGoal(root:GameState,after:GameState,less:GameState|undefined,id:string,exchange?:Free){
 let best:ConversionRoute|undefined,completed=0;
 for(const a of requests(after,id)){
  if(previewGameAction(root,bind(root,id,a)).legal||less&&previewGameAction(less,bind(less,id,a)).legal)continue;
  const pending=attempt(after,a);if(!pending)continue;
  if(completed++>=8)break;
  const done=completedEffect(pending,id);if(!done)continue;
  // Use the actual full chain cost; V7 supplies the action's non-state strategic reasons.
  const advice=activationAdvice(after,id,a,pending);
  const completion=planningEstimate(done,id)-planningEstimate(pending,id)-(advice.reasons.completedEffect??0);
  const score=advice.score+completion+planningEstimate(after,id)-planningEstimate(root,id);
  if(score>0&&(!best||score>best.score))best={score,goal:a,exchange,state:done};
 }
 return best;
}
export function conversionRoute(s:GameState,id:string,a:Free,next?:GameState){
 let entries=cache.get(s);if(!entries){entries=new Map();cache.set(s,entries);}
 const key=`${id}:${JSON.stringify(a)}`;if(entries.has(key))return entries.get(key);
 entries.set(key,undefined);
 if(s.round.phase!=='action'||s.main.postAction||s.main.pending.length||s.action.pendingPower.length||s.action.currentPlayerId!==id)return undefined;
 const after=next??attempt(s,a);if(!after)return undefined;
 const count=a.count??1,less=count===1?s:attempt(s,{...a,count:count-1});
 let best=bestGoal(s,after,less,id);
 // Burning can fund a power conversion and then a building, all before ending this turn.
 // No ore→token→burn cycles and no stock-only conversion are rewarded.
 if(a.id.startsWith('burn')){
  const p=player(after,id),doubled=p.factionId==='nevlas'&&after.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute');
  const exchanges=[...['power-ore','power-credit','power-qic','power-knowledge'].map(id=>({id,...(doubled?{powerExchange:'nevlas' as const}:{})})),...(doubled?[{id:'power-ore',powerExchange:'nevlas-ore-credit' as const}]:[])];
  let checked=0;
  for(const option of exchanges)for(let amount=1;amount<=6;amount++){
   if(checked++>=24)break;
   const exchange:Free={type:'FREE_ACTION',...option,count:amount,playerId:id,turn:after.action.turn,revision:after.main.revision};
   const converted=attempt(after,exchange);if(!converted)break;
   const fewer=less?attempt(less,bind(less,id,exchange)):undefined;
   const oneLess=amount===1?after:attempt(after,{...exchange,count:amount-1});
   const candidate=bestGoal(s,converted,fewer,id,exchange);
   if(candidate&&oneLess&&previewGameAction(oneLess,bind(oneLess,id,candidate.goal)).legal)continue;
   if(candidate&&(!best||candidate.score>best.score))best=candidate;
  }
 }
 entries.set(key,best);return best;
}
function relevant(a:RecordedAction):a is Free{return a.type==='FREE_ACTION'&&(a.id==='ore-token'||a.id==='xenos-token'||a.id.startsWith('burn')||a.id.startsWith('power-')||a.id==='nevlas');}
function guidance(s:GameState,id:string,a:Free,next?:GameState){
 const count=a.count??1,f=horizon(s),route=conversionRoute(s,id,a,next),outlook=powerCirculation(s,id);
 const ore=(a.id==='ore-token'||a.id==='xenos-token')?-(3+f)*count:0;
 // New bowl-I tokens postpone reaching bowl III. Nearby opponents indicate opportunity,
 // never guaranteed charge; no fixed universal 'ideal token count' is imposed.
 const congestion=f>0&&a.id==='ore-token'?-count*f*(outlook.slow?1:outlook.neighbors ? .25 : .5):0;
 const idle=f>0&&!route&&a.id.startsWith('power-')?-.75*count*f:0;
 return {ore,congestion,idle,route:route?Math.min(6,route.score)*(0.5+0.5*f):0,productive:!!route};
}
export function powerCirculationHint(s:GameState,id:string,a:RecordedAction){
 if(!relevant(a))return activationHint(s,id,a);
 const g=guidance(s,id,a);
 // Productive free actions must survive the old generic -10-count pruning hint.
 return g.productive?g.ore+g.congestion+g.route:activationHint(s,id,a)+g.ore+g.congestion+g.idle;
}
export function powerCirculationAdvice(s:GameState,id:string,a:RecordedAction,next:GameState,before=planningEstimate(s,id),after=planningEstimate(next,id)):StrategyAdvice{
 const base=activationAdvice(s,id,a,next,before,after);if(!relevant(a))return base;
 const g=guidance(s,id,a,next),reasons:Record<string,number>={...base.reasons};
 if(g.productive&&a.id.startsWith('burn'))delete reasons.tokens;
 Object.assign(reasons,{oreForTokens:g.ore,chargeCongestion:g.congestion,idlePowerConversion:g.idle,conversionRoute:g.route});
 return {...base,reasons,score:Object.values(reasons).reduce((n,v)=>n+v,0)};
}
