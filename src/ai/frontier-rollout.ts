/** Resumable representative engine play. Heavy strategic analysis belongs at the
 * root/leaf, not inside every simulated candidate. No forced passes/phase jumps. */
import type {GameState} from '../game/setup.ts';
import {currentStep,legalInitialCells,applyInitialPlacement} from '../game/setup.ts';
import {executeGameAction,getLegalGameActions,previewGameAction,type GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {actingPlayer} from '../multiplayer/room.ts';
import {mainActionProposals,upgradeTargets,upgradeCost,canAdvance,PUBLIC_SPACES} from '../game/main-actions.ts';
import {pay} from '../game/effects.ts';
import {getLegalActions as buildActions} from '../game/build-mine.ts';
import {candidateHint} from './expert-strategy.ts';
import {networkPlacementEvaluation} from './placement-network.ts';
import {tacticalTechnologyHint,cachedTacticalEffect} from './technology-choices.ts';
import {powerActionUseReasons} from './power-action-use.ts';
import {isExpansionTactic} from './expansion-development.ts';
import {strategicActionFamily} from './action-families.ts';
import {tacticalStateValue} from './tactical-state.ts';
import {developmentBoosterPreference} from './early-development-strategy.ts';
import {baselineValue} from './baseline.ts';
import {committedUpgradeCost} from './federation-balance.ts';
import {mineOpportunity} from './opportunity-strategy.ts';
import {federationProposals} from './federation-candidates.ts';
import {federationRouteHint} from './federation-cost.ts';
import {allowEarlyChargeAction} from './early-charge-policy.ts';
import {openingSafety} from './opening-policy.ts';
import type {HorizonSample} from './round-horizon.ts';
import type {SetupHorizonSample} from './setup-horizon.ts';
export const FRONTIER_VERSION='resumable-engine-frontier-v3';
const nonMain=new Set(['PASS','FREE_ACTION','END_TURN','RESOLVE_POWER']);
const bind=(s:GameState,a:GameAction):GameAction=>({...a,turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
const family=strategicActionFamily;
const key=(a:GameAction)=>{const {turn,revision,holdTurn,cost,rewards,...rest}=a as GameAction&{turn?:number;cost?:unknown;rewards?:unknown};return JSON.stringify(rest);};
const value=tacticalStateValue;
export const frontierActionScore=(s:GameState,id:string,a:GameAction,n:GameState)=>{
  const use=Object.values(powerActionUseReasons(s,id,a)).reduce((a,b)=>a+b,0);
  if(a.type==='SELECT_BOOSTER')return developmentBoosterPreference(s,id,a.boosterId);
  if(a.type==='PASS'){
   const booster=a.boosterId?developmentBoosterPreference(s,id,a.boosterId,Math.min(6,s.round.number+1)):0;
   return -.1+.05*booster/(1+Math.abs(booster)); // Rank boosters without making early passing productive.
  }
  if(a.type==='END_TURN')return 0;
  if(a.type==='RESEARCH'||a.type==='CHOOSE_TECH'||a.type==='CHOOSE_RESEARCH'||isExpansionTactic(a))return tacticalTechnologyHint(s,id,a);
  if(a.type==='PUBLIC_ACTION'||n.main.pending.length&&n.main.pending[0].playerId===id)return (cachedTacticalEffect(s,id,a)?.score??-100)+use;
  let v=value(n,id)-value(s,id)+candidateHint(s,id,a)*.15+Object.values(mineOpportunity(s,id,a)).reduce((v,x)=>v+x,0);
  v+=use;
  if(a.type==='UPGRADE'&&s.round.number<=2)v+=a.to==='tradingStation'?2:a.to==='researchLab'?4:5;
  if(a.type==='EXPLORE')v+=s.round.number<=3?4:1;
  if(a.type==='RESOLVE_POWER'&&a.accept)v+=s.round.number===1?2:0;
  return v;
 };
export interface FrontierAudit {menus:number;federationCandidates:Record<string,number>;federations:Record<string,number>;advancedTechnologies:Record<string,string[]>;units:number;resumes:number}
export interface FrontierSnapshot {state:GameState;actions:RecordedAction[];sample:SetupHorizonSample;audit:FrontierAudit;done:boolean}
/** A generator yield retains even a partially evaluated menu. Resuming does not
 * consume extra random choices or count another search visit. */
export function createFrontier(input:GameState,owner:string,targetRound:number,random:()=>number=()=>0,maxRequests=768){
 let state=input,placements=0,startedOwn:number|undefined,stop:HorizonSample['stop']='time',done=false;
 const actions:RecordedAction[]=[],incomeRounds:number[]=[],gaiaRounds:number[]=[],ownActionsByRound:Record<string,number>={};
 const audit:FrontierAudit={menus:0,federationCandidates:{},federations:{},advancedTechnologies:{},units:0,resumes:0};
 if(state.action.currentPlayerId===owner&&state.round.phase==='action'&&(state.main.pending.length||state.main.postAction||state.action.pendingPower.length))startedOwn=state.round.number;
 function* menu(s:GameState,id:string,free=false):Generator<void,GameAction[]>{
  audit.menus++;
  // Default menu includes connected federations. Explicit route expansion is
  // mandatory for every player's main turn (including after a funding exchange).
  if(s.main.postAction&&!s.main.pending.length&&!s.action.pendingPower.length){
   const a:GameAction={type:'END_TURN',playerId:id,turn:s.action.turn,revision:s.main.revision};
   if(previewGameAction(s,a).legal)return [a];
  }
  const main=s.main.pending.length||s.round.phase==='action'&&!s.action.pendingPower.length;
  const proposals:GameAction[]=main?mainActionProposals(s,id):getLegalGameActions(s,id);yield;
  if(main&&!s.main.pending.length)proposals.push(...buildActions(s,id));yield;
  const p=s.players.find(p=>p.id===id)!;
  const affordable=(cost:Parameters<typeof pay>[2],a:GameAction)=>{try{pay(s,structuredClone(p),cost,'useBrainstone' in a?a.useBrainstone:undefined);return true;}catch{return false;}};
  const impossible=(a:GameAction)=>{
   if(a.type==='RESEARCH')return !canAdvance(s,p,a.track)||!affordable({knowledge:4},a);
   if(a.type==='UPGRADE'){
    const x=s.structures.find(x=>x.ownerId===id&&x.position.q===a.position.q&&x.position.r===a.position.r);
    return !x||x.shared||x.lost||!p.supply[a.to]||!upgradeTargets(s,id,x.type).includes(a.to)||!affordable(upgradeCost(s,id,a.position,x.type,a.to),a);
   }
   if(a.type==='PUBLIC_ACTION'){
    const space=PUBLIC_SPACES.find(x=>x.id===a.id);return !space||s.main.used.includes(a.id)||!!space.ship&&!s.main.explored[id].includes(space.ship)||!affordable(space.cost,a);
   }
   return false;
  };
  const grouped=new Map<string,GameAction[]>();
  for(const a of proposals){if(free&&nonMain.has(a.type)||impossible(a))continue;const f=family(a),g=grouped.get(f)??[];g.push(a);grouped.set(f,g);}
  const all:GameAction[]=[];
  for(const g of grouped.values()){
   // Compare locations within each family; allocations use a legal
   // representative. No legality rule is approximated.
   // A conversion target determines the next mine and asteroid reach. Compare
   // every legal Gaia target rather than always committing the first map cell.
   let representative:GameAction|undefined,best=-Infinity;
   for(const a of g){
    const valid=previewGameAction(s,a).legal;yield;
    if(!valid||!openingSafety(s,id,a)||a.type==='RESOLVE_POWER'&&!allowEarlyChargeAction(s,id,a))continue;
    if(a.type==='CHOOSE_GAIA'){all.push(a);continue;}
    if('position' in a&&a.position){
     // Bound distant play to one location per semantic effect, but choose it by
     // actual cost/reward, not map enumeration. Heavy geography remains at root.
     const n=executeGameAction(s,{...a,holdTurn:true}),v=baselineValue(n,id)-committedUpgradeCost(s,id,n)+Object.values(mineOpportunity(s,id,a)).reduce((v,x)=>v+x,0);
     if(v>best){best=v;representative=a;}yield;continue;
    }
    representative=a;break;
   }
   if(representative)all.push(representative);
  }
  const seen=new Set(all.map(key));
  if(s.round.phase==='action'&&!s.main.pending.length&&!s.main.postAction&&!s.action.pendingPower.length){
   const routes=federationProposals(s,id,{maxGroups:5,maxSubsets:8,maxRoots:6,maxRoutes:2},()=>{});yield;
   for(const a of routes.actions){if(!seen.has(key(a))&&previewGameAction(s,a).legal&&openingSafety(s,id,a)){seen.add(key(a));all.push(a);}yield;}
  }
  const groups=new Map<string,{a:GameAction;hint:number}>();
  for(const a of all){
   const f=family(a),hint=a.type==='FORM_FEDERATION'?federationRouteHint(s,id,a):tacticalTechnologyHint(s,id,a);
   if(!groups.has(f)||groups.get(f)!.hint<hint)groups.set(f,{a,hint});yield;
  }
  const out=[...groups.values()].map(x=>x.a);
  const federations=out.filter(a=>a.type==='FORM_FEDERATION');
  if(federations.length)audit.federationCandidates[id]=(audit.federationCandidates[id]??0)+federations.length;
  // No global size cap can displace federation/technology/research families.
  return out;
 }
 const score=frontierActionScore;
 function* play():Generator<void,void>{
  while(actions.length<maxRequests){
   if(state.round.phase==='ended'){stop='terminal';return;}
   if((ownActionsByRound[targetRound]??0)>=1&&!state.main.pending.length&&!state.action.pendingPower.length&&!state.main.postAction){stop='target';return;}
   if(state.round.number>targetRound||state.round.number===targetRound&&state.main.passed.includes(owner)){stop='passed-target';return;}
   const step=currentStep(state);
   if(step){
    const ranked:{position:{q:number;r:number};score:number}[]=[];
    for(const position of legalInitialCells(state,step.ownerId)){ranked.push({position,score:networkPlacementEvaluation(state,step.ownerId,position).score});yield;}
    ranked.sort((a,b)=>b.score-a.score);if(!ranked.length){stop='no-candidates';return;}
    const close=ranked.filter(x=>x.score>=ranked[0].score-5).slice(0,3),pick=close[Math.min(close.length-1,Math.floor(random()*close.length))];
    const a:RecordedAction={type:'place-initial-structure',ownerId:step.ownerId,stepIndex:state.placement.index,structureType:step.structureType,position:pick.position};
    state=applyInitialPlacement(state,a);state.history=[];actions.push(a);placements++;yield;continue;
   }
   const id=actingPlayer(state),candidates=yield* menu(state,id),end=candidates.find(a=>a.type==='END_TURN');
   const ranked:{actions:GameAction[];state:GameState;score:number}[]=[];
   const ordered=end?[end]:[...candidates.filter(a=>a.type!=='FREE_ACTION'),...candidates.filter(a=>a.type==='FREE_ACTION')];
   for(const a of ordered){
    // Funding is a fallback policy in distant play. Evaluate direct productive
    // actions (including every legal federation family) first. Full funding plans
    // remain in the root search; never exchange merely to prolong a rollout.
    if(a.type==='FREE_ACTION'&&ranked.some(x=>x.score>0))continue;
    const request={...a,holdTurn:true},next=executeGameAction(state,request);next.history=[];yield;
    if(a.type==='FREE_ACTION'){
     if(state.main.postAction)continue;
     // No stand-alone exchange loops. One affordable exchange must unlock a
     // concrete main action, including satellite federations, then execute both.
     const goals=yield* menu(next,id,true);
     for(const goal of goals){
      if(previewGameAction(state,bind(state,goal)).legal){yield;continue;}
      const g={...goal,holdTurn:true},after=executeGameAction(next,g);after.history=[];
      // g belongs to the post-exchange state/revision and was deliberately
      // illegal before funding. Validate/complete there, then charge the exchange.
      const v=score(next,id,g,after)+value(next,id)-value(state,id)-.8;
      if(v>0)ranked.push({actions:[request,g],state:after,score:v});yield;
     }
     continue;
    }
    ranked.push({actions:[request],state:next,score:score(state,id,a,next)});yield;
   }
   ranked.sort((a,b)=>b.score-a.score);if(!ranked.length){stop='no-candidates';return;}
   const close=ranked.filter(x=>x.score>=ranked[0].score-1&&(ranked[0].score<=0||x.score>0)).slice(0,2),choice=close[Math.min(close.length-1,Math.floor(random()*close.length))];
   if(actions.length+choice.actions.length>maxRequests){stop='request-limit';return;}
   if(id===owner&&state.round.phase==='action'&&!state.main.pending.length&&!state.action.pendingPower.length&&!state.main.postAction&&choice.actions.some(a=>!nonMain.has(a.type)))startedOwn=state.round.number;
   for(const a of choice.actions){
    if(a.type==='FORM_FEDERATION')audit.federations[id]=(audit.federations[id]??0)+1;
    if(a.type==='CHOOSE_TECH'&&state.main.technologySlots.some(t=>t.id===a.id&&t.advanced))(audit.advancedTechnologies[id]??=[]).push(a.id);
   }
   const previous=state;state=choice.state;actions.push(...choice.actions);
   if(previous.round.phase!=='income'&&state.round.phase==='income'&&!incomeRounds.includes(state.round.number))incomeRounds.push(state.round.number);
   if(previous.round.phase==='gaia'&&state.round.phase!=='gaia'||previous.round.phase==='income'&&state.round.phase==='action')gaiaRounds.push(state.round.number);
   if(startedOwn!==undefined&&!state.main.pending.length&&!state.action.pendingPower.length&&!state.main.postAction){ownActionsByRound[startedOwn]=(ownActionsByRound[startedOwn]??0)+1;startedOwn=undefined;}
   yield;
  }
  stop='request-limit';
 }
 const generator=play();
 const snapshot=():FrontierSnapshot=>({state,actions:[...actions],done,audit:structuredClone(audit),sample:{targetRound,targetOwnActions:1,placements,setupComplete:state.placement.status==='complete',incomeComplete:state.placement.status==='complete'&&(state.round.number>1||!!state.round.incomeApplied&&['gaia','action','ended'].includes(state.round.phase)),reachedRound:state.round.number,completedOwnActions:ownActionsByRound[targetRound]??0,requests:actions.length,reached:stop==='target',terminal:stop==='terminal',stop,incomeRounds:[...incomeRounds],gaiaRounds:[...gaiaRounds],ownActionsByRound:{...ownActionsByRound}}});
 return {snapshot,resume(deadline:number,maxUnits=256){audit.resumes++;for(let i=0;!done&&i<maxUnits&&Date.now()<deadline;i++){done=!!generator.next().done;audit.units++;}return snapshot();}};
}
export type Frontier=ReturnType<typeof createFrontier>;
