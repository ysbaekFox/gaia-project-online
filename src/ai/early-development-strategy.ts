/** V9: finish technology-granting upgrades and plan usable instant-Gaia boosters.
 * Forecast views never leave this module; actual turns and costs remain engine-owned. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import type {StrategyAdvice} from './expert-strategy.ts';
import {boosterPreference} from './expert-strategy.ts';
import {executeGameAction} from '../game/actions.ts';
import {getLegalMainActions} from '../game/main-actions.ts';
import {getLegalActions as builds} from '../game/build-mine.ts';
import {startIncome} from '../game/round.ts';
import {planetAt} from '../game/effects.ts';
import {completedEffect} from './activation-strategy.ts';
import {powerCirculationAdvice,powerCirculationHint} from './power-circulation-strategy.ts';
import {planningEstimate} from './planning-strategy.ts';
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const horizon=(round:number)=>Math.max(0,6-round)/5;
const key=(a:RecordedAction)=>JSON.stringify(a);
const samePosition=(a:{q:number;r:number},b:{q:number;r:number})=>a.q===b.q&&a.r===b.r;
function attempt(s:GameState,a:GameAction){try{const n=executeGameAction(s,{...a,holdTurn:true});n.history=[];return n;}catch{return undefined;}}
/** Opportunity after the intervening turns, not permission to execute another main action. */
function view(s:GameState,id:string):GameState{return {...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,postAction:false,holdTurn:true}};}
function request(s:GameState,id:string,a:Record<string,unknown>):GameAction{return {...a,playerId:id,turn:s.action.turn,revision:s.main.revision} as GameAction;}
function upgrades(s:GameState,id:string){return s.structures.filter(x=>x.ownerId===id&&x.type==='tradingStation'&&!x.shared&&!x.lost).map(x=>request(s,id,{type:'UPGRADE',position:x.position,to:'researchLab'}));}
const completionCache=new WeakMap<GameState,Map<string,number>>();
export function technologyCompletion(s:GameState,id:string,a:RecordedAction,next?:GameState){
 if(!['UPGRADE','PUBLIC_ACTION','CHOOSE_MINE'].includes(a.type))return 0;
 let cache=completionCache.get(s);if(!cache){cache=new Map();completionCache.set(s,cache);}const k=`${id}:${key(a)}`;
 if(cache.has(k))return cache.get(k)!;
 const n=next??attempt(s,a as GameAction);let gain=0;
 if(n?.main.pending[0]?.playerId===id&&n.main.pending[0].kind==='technology'){
  const done=completedEffect(n,id);if(done)gain=planningEstimate(done,id)-planningEstimate(n,id);
 }
 cache.set(k,gain);return gain;
}
export interface GaiaExpansion {first?:GameAction;mine:GameAction;asteroid?:GameAction;state:GameState;premium:number;preparation:boolean}
const gaiaCache=new WeakMap<GameState,Map<string,GaiaExpansion|undefined>>();
/** Resolve only a legal route to a former: fixed Gaia tile or free tile + Gaia research.
 * Never edit research levels or grant a former in a forecast. */
function prepareChoices(s:GameState,id:string):GameState[]{
 let queue=[s],done:GameState[]=[];let checked=0;
 for(let depth=0;depth<5&&queue.length;depth++){
  const next:GameState[]=[];
  for(const q of queue){
   if(!q.main.pending.length){if(player(q,id).gaiaformers.available>0)done.push(q);continue;}
   if(q.main.pending[0].playerId!==id)continue;
   let choices=getLegalMainActions(q,id);
   if(q.main.pending[0].kind==='technology')choices=choices.filter(a=>a.type==='CHOOSE_TECH'&&q.main.technologySlots.some(t=>t.id===a.id&&!t.advanced&&(t.track==='gaiaProject'||!t.track))).slice(0,4);
   if(q.main.pending[0].kind==='research')choices=choices.filter(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='gaiaProject');
   for(const a of choices){if(checked++>=20)break;const n=attempt(q,a);if(n)next.push(n);}
  }
  queue=next.slice(0,4);
 }
 return done.slice(0,4);
}
/** Same-round future colony opportunity, with real mine costs and former recovery. */
function colonyContinuation(converted:GameState,id:string,position:{q:number;r:number}){
 const mineState=view(converted,id),mine=builds(mineState,id).find(a=>samePosition(a.position,position));if(!mine)return undefined;
 const built=attempt(mineState,mine),done=built&&completedEffect(built,id);if(!done)return undefined;
 const asteroidState=view(done,id);let end=done,asteroid:GameAction|undefined;
 for(const a of builds(asteroidState,id).filter(a=>planetAt(asteroidState,a.position)==='asteroid').slice(0,6)){
  const n=attempt(asteroidState,a),finish=n&&completedEffect(n,id);
  if(finish&&planningEstimate(finish,id)>planningEstimate(end,id)){end=finish;asteroid=a;}
 }
 return {mine,asteroid,state:end,gain:planningEstimate(end,id)-planningEstimate(converted,id)};
}
export function instantGaiaExpansion(s:GameState,id:string):GaiaExpansion|undefined{
 let cache=gaiaCache.get(s);if(!cache){cache=new Map();gaiaCache.set(s,cache);}if(cache.has(id))return cache.get(id);cache.set(id,undefined);
 if(s.map.rulesMode!=='lost-fleet'||s.round.selectedBoosters[id]!=='lost-fleet-04'||s.round.phase!=='action'||s.main.passed.includes(id))return undefined;
 const p=player(s,id),ready:{state:GameState;first?:GameAction}[]=[];
 if(s.main.pending.length){for(const n of prepareChoices(s,id))ready.push({state:n});}
 else if(p.gaiaformers.available>0)ready.push({state:s});
 else{
  const base=view(s,id),prep=[request(base,id,{type:'RESEARCH',track:'gaiaProject'}),...upgrades(base,id),request(base,id,{type:'PUBLIC_ACTION',id:s.map.rulesMode==='lost-fleet'?'rebellion-tech':'qic-tech'})];
  for(const a of prep.slice(0,5)){const n=attempt(base,a);if(n)for(const done of prepareChoices(n,id))ready.push({state:done,first:a});}
 }
 let best:GaiaExpansion|undefined,checked=0;
 for(const r of ready){
  const base=view(r.state,id),special=request(base,id,{type:'SPECIAL_ACTION',id:'booster-gaia'}),pending=attempt(base,special);if(!pending)continue;
  for(const target of getLegalMainActions(pending,id)){
   if(target.type!=='CHOOSE_GAIA'||checked++>=16)continue;
   const converted=attempt(pending,target);if(!converted)continue;
   const colony=colonyContinuation(converted,id,target.position);if(!colony)continue;
   const {mine,asteroid,state:end}=colony;
   const gain=planningEstimate(end,id)-planningEstimate(base,id);
   if(gain<=0)continue;
   // Strong conditional early option: includes real costs, research preparation discount,
   // and mine stock/income. It is not fictitious VP or a promise opponents leave the cell.
   const preparation=!!r.first||!p.gaiaformers.available;
   const premium=(8+12*horizon(s.round.number)+Math.min(6,gain))*(preparation?.75:1);
   if(!best||premium>best.premium)best={first:r.first,mine,asteroid,state:end,premium,preparation};
  }
 }
 cache.set(id,best);return best;
}
const boosterCache=new WeakMap<GameState,Map<string,number>>();
export function developmentBoosterPreference(s:GameState,id:string,tile:string,round=s.round.number){
 if(tile!=='lost-fleet-04')return boosterPreference(s,id,tile,round);
 let cache=boosterCache.get(s);if(!cache){cache=new Map();boosterCache.set(s,cache);}const k=`${id}:${round}`;if(cache.has(k))return cache.get(k)!;
 // Forecast this player's scheduled next income once. Do not borrow future research,
 // QIC, charge choices or income from an unbuilt lab.
 const forecast=structuredClone(s);forecast.history=[];forecast.round.number=round;forecast.round.selectedBoosters[id]=tile;
 if(s.round.phase==='booster-selection'||round>s.round.number){forecast.round.incomeApplied=false;startIncome(forecast);}
 forecast.round.phase='action';forecast.main.passed=[];forecast.main.pending=[];forecast.main.postAction=false;
 if(round>s.round.number)forecast.main.used=[];
 forecast.action.currentPlayerId=id;forecast.action.pendingPower=[];
 const plan=instantGaiaExpansion(forecast,id),value=2*(.6+1.8*horizon(round))+(plan?.premium??0);
 cache.set(k,value);return value;
}
const passCache=new WeakMap<GameState,Map<string,number>>();
function forgoneDevelopment(s:GameState,id:string){
 if(s.round.number!==1||s.main.postAction||s.main.pending.length||s.action.pendingPower.length)return 0;
 let cache=passCache.get(s);if(!cache){cache=new Map();passCache.set(s,cache);}if(cache.has(id))return cache.get(id)!;
 let gain=0;
 for(const a of upgrades(s,id)){
  const n=attempt(s,a),done=n&&completedEffect(n,id);if(done)gain=Math.max(gain,planningEstimate(done,id)-planningEstimate(s,id));
 }
 // No automatic penalty for a trading station: require an affordable, beneficial upgrade.
 const value=Math.min(12,Math.max(0,gain));cache.set(id,value);return value;
}
function same(a:RecordedAction,b:GameAction){return a.type===b.type&&('track' in a?a.track===('track' in b?b.track:null):'position' in a&&a.position?'position' in b&&!!b.position&&samePosition(a.position,b.position)&&('to' in a?a.to===('to' in b?b.to:null):true):'id' in a?a.id===('id' in b?b.id:null):true);}
function gaiaPurpose(s:GameState,id:string,a:RecordedAction,next?:GameState){
 if(s.round.selectedBoosters[id]!=='lost-fleet-04'||!['RESEARCH','CHOOSE_RESEARCH','CHOOSE_TECH','UPGRADE','PUBLIC_ACTION','SPECIAL_ACTION','CHOOSE_GAIA'].includes(a.type))return 0;
 if(a.type==='SPECIAL_ACTION'&&a.id==='booster-gaia')return instantGaiaExpansion(s,id)?.premium??0;
 if(a.type==='CHOOSE_GAIA'){const converted=next??attempt(s,a),colony=converted&&colonyContinuation(converted,id,a.position);return colony?Math.min(12,Math.max(0,colony.gain))*(.5+.5*horizon(s.round.number)):0;}
 const plan=instantGaiaExpansion(s,id);
 if(plan?.first&&same(a,plan.first))return plan.premium*.4;
 if(next&&player(next,id).gaiaformers.available>player(s,id).gaiaformers.available)return (instantGaiaExpansion(view(next,id),id)?.premium??0)*.4;
 return 0;
}
export function earlyDevelopmentHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='SELECT_BOOSTER')return developmentBoosterPreference(s,id,a.boosterId);
 const next=(a.type==='CHOOSE_RESEARCH'&&a.track==='gaiaProject'||a.type==='CHOOSE_TECH'&&s.main.technologySlots.some(t=>t.id===a.id&&t.track==='gaiaProject'&&!t.advanced))?attempt(s,a):undefined;
 return powerCirculationHint(s,id,a)+technologyCompletion(s,id,a)+gaiaPurpose(s,id,a,next)-(a.type==='PASS'?forgoneDevelopment(s,id):0);
}
export function earlyDevelopmentAdvice(s:GameState,id:string,a:RecordedAction,next:GameState,before=planningEstimate(s,id),after=planningEstimate(next,id)):StrategyAdvice{
 const base=powerCirculationAdvice(s,id,a,next,before,after),reasons={...base.reasons};
 const completion=technologyCompletion(s,id,a,next);if(completion)reasons.technologyCompletion=completion;
 if(a.type==='SELECT_BOOSTER')reasons.booster=developmentBoosterPreference(s,id,a.boosterId);
 if(a.type==='PASS'){
  reasons.forgoneDevelopment=-forgoneDevelopment(s,id);
  if(a.boosterId)reasons.nextBooster=developmentBoosterPreference(s,id,a.boosterId,Math.min(6,s.round.number+1))*.25;
 }
 if(a.type==='SPECIAL_ACTION'&&a.id==='booster-gaia')delete reasons.gaiaChain;
 const purpose=gaiaPurpose(s,id,a,next);if(purpose)reasons.gaiaDevelopment=purpose;
 return {...base,reasons,score:Object.values(reasons).reduce((n,v)=>n+v,0)};
}
