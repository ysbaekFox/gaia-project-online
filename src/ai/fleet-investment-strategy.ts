/** V10: exploration is an investment in shared actions and contingent federation rewards.
 * All payments/effects use the engine; forecast states are never committed. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {candidateHint,type StrategyAdvice} from './expert-strategy.ts';
import {executeGameAction,previewGameAction} from '../game/actions.ts';
import {PUBLIC_SPACES,getLegalMainActions} from '../game/main-actions.ts';
import {SHIPS} from '../game/main-state.ts';
import {startIncome,incomeOptions} from '../game/round.ts';
import {completedEffect} from './activation-strategy.ts';
import {earlyDevelopmentAdvice,earlyDevelopmentHint} from './early-development-strategy.ts';
import {planningEstimate} from './planning-strategy.ts';
import {structurePower} from '../game/effects.ts';
import {federationProposals} from './federation-candidates.ts';
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const horizon=(s:GameState)=>Math.max(0,6-s.round.number)/5;
const view=(s:GameState,id:string):GameState=>({...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}});
const request=(s:GameState,id:string,a:Record<string,unknown>):GameAction=>({...a,playerId:id,turn:s.action.turn,revision:s.main.revision} as GameAction);
function attempt(s:GameState,a:GameAction){try{const n=executeGameAction(s,{...a,holdTurn:true});n.history=[];return n;}catch{return undefined;}}
function liquidity(s:GameState,id:string,n:GameState){
 const before=player(s,id),after=player(n,id),targets={ore:4,credits:8,knowledge:4,qic:3},weights={ore:1.8,credits:.6,knowledge:1.3,qic:2};
 return Object.entries(targets).reduce((sum,[r,target])=>{const k=r as keyof typeof targets;return sum+Math.min(Math.max(0,after.resources[k]-before.resources[k]),Math.max(0,target-before.resources[k]))*weights[k];},0)*horizon(s);
}
/** One projected income, paid from actual board sources. Power icon order is one legal
 * forecast (tokens then charging), not a guarantee of optimal income choices or leech. */
function nextIncome(s:GameState,id:string,restoreBrainstone=false){
 const n=structuredClone(s);n.history=[];n.round.number++;n.round.incomeApplied=false;n.main.passed=[];n.main.used=[];delete n.round.selectedBoosters[id];startIncome(n);
 const p=player(n,id),icons=n.round.pendingIncome.filter(x=>x.playerId===id).sort((a,b)=>Number(a.kind==='charge')-Number(b.kind==='charge'));
 for(const icon of icons){const options=incomeOptions(n,icon);options.sort((a,b)=>(b.bowls[2]*3+b.bowls[1]+(b.brainstone===2?9:0))-(a.bowls[2]*3+a.bowls[1]+(a.brainstone===2?9:0)));if(options[0])p.power=options[0];}
 n.round.pendingIncome=[];
 // V19 forecasts restore the Taklons stone only AFTER income, as the engine does.
 if(restoreBrainstone&&p.factionId==='taklons'&&p.power.brainstone==='gaia'){
  n.round.phase='gaia';n.main.postAction=false;n.main.pending=[{kind:'gaia-return',playerId:id}];n.action.pendingPower=[];
  return view(executeGameAction(n,{type:'GAIA_RETURN',playerId:id,turn:n.action.turn,revision:n.main.revision}),id);
 }
 n.round.phase='action';return view(n,id);
}
/** Small beam for investment forecasts; real reward choice uses the fuller resolver. */
function completeForecast(input:GameState,id:string,estimate=planningEstimate){
 let frontier=[input],best:GameState|undefined,score=-Infinity,checked=0;
 for(let depth=0;depth<7&&frontier.length;depth++){
  const next:GameState[]=[];
  for(const s of frontier){
   if(!s.main.pending.length){const v=estimate(s,id);if(v>score){score=v;best=s;}continue;}
   if(s.main.pending[0].playerId!==id)continue;
   const choices=getLegalMainActions(s,id).sort((a,b)=>candidateHint(s,id,b)-candidateHint(s,id,a)).slice(0,4);
   for(const a of choices){if(checked++>=24)break;const n=attempt(s,a);if(n)next.push(n);}
  }
  frontier=next.sort((a,b)=>estimate(b,id)-estimate(a,id)).slice(0,3);
 }
 return best;
}
function bestShipAction(s:GameState,id:string,ship:string,artifacts=true,estimate=planningEstimate){
 const base=view(s,id);let best=0,bestId:string|undefined,bestState:GameState|undefined;
 const candidates:GameAction[]=[...PUBLIC_SPACES.filter(x=>x.ship===ship).map(x=>request(base,id,{type:'PUBLIC_ACTION',id:x.id})),...(artifacts&&ship==='twilight'?base.main.artifacts.map(artifact=>request(base,id,{type:'ARTIFACT',id:artifact})):[])];
 for(const a of candidates){const pending=attempt(base,a),done=pending&&completeForecast(pending,id,estimate);if(!done)continue;
  const value=estimate(done,id)-estimate(base,id)+(estimate===planningEstimate?liquidity(base,id,done):0);
  if(value>best){best=value;bestId='id' in a?a.id:undefined;bestState=done;}
 }
 return {value:best,id:bestId,state:bestState};
}
interface FederationOption {id:string;state:GameState;completion:number;value:number}
const federationCache=new WeakMap<GameState,Map<string,FederationOption[]>>();
/** This helper requires a real or explicitly hypothetical federation reward menu. */
export function fleetFederationOptions(s:GameState,id:string):FederationOption[]{
 let cache=federationCache.get(s);if(!cache){cache=new Map();federationCache.set(s,cache);}if(cache.has(id))return cache.get(id)!;
 const options:FederationOption[]=[];cache.set(id,options);
 if(s.main.pending[0]?.kind!=='federation-token'||s.main.pending[0].playerId!==id)return options;
 for(const a of getLegalMainActions(s,id)){
  if(a.type!=='CHOOSE_FEDERATION')continue;
  const pending=attempt(s,a),done=pending&&completedEffect(pending,id);if(!done||!pending)continue;
  options.push({id:a.id,state:done,completion:planningEstimate(done,id)-planningEstimate(pending,id),value:planningEstimate(done,id)-planningEstimate(s,id)+liquidity(s,id,done)});
 }
 return options;
}
function federationOpportunity(s:GameState,id:string,ship:string){
 if(!Object.entries(s.main.federationSupply).some(([k,v])=>v>0&&k.startsWith(`${ship}:`)))return 0;
 const base=view(s,id),menu={...base,main:{...base.main,pending:[{kind:'federation-token' as const,playerId:id}]}};
 const options=fleetFederationOptions(menu,id),ordinary=Math.max(0,...options.filter(x=>!x.id.includes(':')).map(x=>x.value)),fleet=Math.max(0,...options.filter(x=>x.id.startsWith(`${ship}:`)).map(x=>x.value));
 const advantage=Math.max(0,fleet-ordinary);if(!advantage)return 0;
 // A token remains contingent on actually forming a federation; failed bounded proposals
 // mean unknown, so retain only a small, discounted future option value.
 let ready=false;
 if(base.structures.filter(x=>x.ownerId===id).reduce((n,x)=>n+structurePower(base,x),0)>=7){
  const proposals=federationProposals(base,id,{maxGroups:2,maxSubsets:4,maxRoots:4,maxRoutes:1},()=>{});
  ready=proposals.actions.some(a=>previewGameAction(base,a).legal);
 }
 return Math.min(6,advantage)*(ready?.8:.2*horizon(s));
}
export interface FleetBenefits {charge:number;immediate:number;recurring:number;federation:number;nextAction?:string;futureAction?:string}
const benefitsCache=new WeakMap<GameState,Map<string,FleetBenefits>>();
const empty=():FleetBenefits=>({charge:0,immediate:0,recurring:0,federation:0});
const shipOf=(a:RecordedAction)=>a.type==='EXPLORE'?a.ship:a.type==='CHOOSE_RANGE'&&a.action==='explore'?a.ship:undefined;
export function fleetBenefits(s:GameState,id:string,a:RecordedAction,next?:GameState,estimate=planningEstimate):FleetBenefits{
 const ship=shipOf(a);if(!ship||s.map.rulesMode!=='lost-fleet')return empty();
 let cache=benefitsCache.get(s);if(!cache){cache=new Map();benefitsCache.set(s,cache);}const k=JSON.stringify([id,a.type,ship,'tokens' in a?a.tokens??null:null,estimate!==planningEstimate]);if(cache.has(k))return cache.get(k)!;
 cache.set(k,empty());const n=next??attempt(s,a as GameAction),done=n&&(estimate===planningEstimate?completedEffect(n,id):completeForecast(n,id,estimate));if(!n||!done)return empty();
 const now=bestShipAction(done,id,ship,true,estimate),future=s.round.number<6?bestShipAction(nextIncome(now.state??done,id,estimate!==planningEstimate),id,ship,false,estimate):{value:0,id:undefined};
 const rivals=s.players.filter(p=>p.id!==id&&s.main.explored[p.id].includes(ship)).length;
 const years=6-s.round.number,marginal=s.main.explored[id].length<2?1:.55;
 // Best single use, not the sum of all actions; future uses are discounted for competition.
 // A unique artifact cannot be repeated as a recurring ship action.
 const publicFuture=PUBLIC_SPACES.some(x=>x.ship===ship&&x.id===future.id);
 const result:FleetBenefits={charge:estimate(done,id)-estimate(n,id),immediate:Math.min(12,now.value)*.65*marginal,
  recurring:publicFuture?Math.min(6,future.value)*Math.min(2,years*.4)*marginal/(1+.3*rivals):0,
  federation:federationOpportunity(done,id,ship),nextAction:now.id,futureAction:future.id};
 cache.set(k,result);return result;
}
function sum(b:FleetBenefits){return b.charge+b.immediate+b.recurring+b.federation;}
function preparation(s:GameState,id:string,a:RecordedAction,n:GameState){
 if(s.map.rulesMode!=='lost-fleet'||s.main.explored[id].length>=2||s.round.number>2||!['RESEARCH','CHOOSE_RESEARCH','CHOOSE_TECH'].includes(a.type))return 0;
 const p=player(s,id),np=player(n,id);if(np.research.navigation<=p.research.navigation&&np.resources.qic<=p.resources.qic)return 0;
 const before=view(s,id),after=view(n,id);if(after.main.pending.length||n.main.pending.length)return 0;
 let best=0;
 for(const ship of SHIPS){const old=request(before,id,{type:'EXPLORE',ship}),fresh=request(after,id,{type:'EXPLORE',ship});
  if(previewGameAction(before,old).legal||!previewGameAction(after,fresh).legal)continue;
  best=Math.max(best,3+PUBLIC_SPACES.filter(x=>x.ship===ship).length);
 }
 return Math.min(6,best*.35)*horizon(s);
}
const passCache=new WeakMap<GameState,Map<string,number>>();
function forgoneFleet(s:GameState,id:string){
 if(s.map.rulesMode!=='lost-fleet'||s.round.number>2||s.main.explored[id].length>=2||s.main.postAction||s.main.pending.length||s.action.pendingPower.length)return 0;
 let cache=passCache.get(s);if(!cache){cache=new Map();passCache.set(s,cache);}if(cache.has(id))return cache.get(id)!;
 let best=0;
 for(const ship of SHIPS){const a=request(s,id,{type:'EXPLORE',ship}),n=attempt(s,a);if(!n)continue;
  best=Math.max(best,planningEstimate(n,id)-planningEstimate(s,id)+sum(fleetBenefits(s,id,a,n)));
 }
 const value=Math.min(8,Math.max(0,best))*horizon(s);cache.set(id,value);return value;
}
export function fleetInvestmentHint(s:GameState,id:string,a:RecordedAction){
 let hint=earlyDevelopmentHint(s,id,a);if(a.type==='PASS')hint-=forgoneFleet(s,id);
 const ship=shipOf(a);if(ship){const canonical=a.type==='EXPLORE'?{...a,tokens:undefined}:a;hint+=sum(fleetBenefits(s,id,canonical));}
 if(a.type==='CHOOSE_FEDERATION'){const option=fleetFederationOptions(s,id).find(x=>x.id===a.id);if(option)hint+=option.value;}
 return hint;
}
export function fleetInvestmentAdvice(s:GameState,id:string,a:RecordedAction,n:GameState,before=planningEstimate(s,id),after=planningEstimate(n,id)):StrategyAdvice{
 const base=earlyDevelopmentAdvice(s,id,a,n,before,after),reasons={...base.reasons};
 if(shipOf(a)){const b=fleetBenefits(s,id,a,n);Object.assign(reasons,{fleetCharge:b.charge,fleetImmediateUse:b.immediate,fleetRecurringUse:b.recurring,fleetFederationOption:b.federation});}
 if(a.type==='CHOOSE_FEDERATION'){
  const option=fleetFederationOptions(s,id).find(x=>x.id===a.id);
  if(option){reasons.federationCompletion=option.completion;reasons.federationLiquidity=liquidity(s,id,option.state);}
 }
 if(a.type==='FORM_FEDERATION'&&n.main.pending[0]?.kind==='federation-token'){
  const options=fleetFederationOptions(n,id);reasons.federationReward=Math.max(0,...options.map(x=>x.value));
 }
 if(a.type==='PASS')reasons.forgoneFleet=-forgoneFleet(s,id);
 const prepare=preparation(s,id,a,n);if(prepare)reasons.fleetPreparation=prepare;
 return {...base,reasons,score:Object.values(reasons).reduce((n,v)=>n+v,0)};
}
