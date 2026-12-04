import type {GameState} from '../game/setup.ts';
import {currentStep,legalInitialCells,applyInitialPlacement} from '../game/setup.ts';
import {getLegalGameActions,executeGameAction,previewGameAction} from '../game/actions.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {actingPlayer} from '../multiplayer/room.ts';
import type {RoomCommand} from '../multiplayer/room.ts';
import {baselineValue} from './baseline.ts';
import type {AiDecision} from './baseline.ts';
import {initialPlacementEvaluation} from './placement.ts';
import {federationProposals} from './federation-candidates.ts';
import {AiDecisionError} from './types.ts';
import {technologyChoice} from './technology-choices.ts';
import {developmentBoosterPreference} from './early-development-strategy.ts';
import {mineOpportunity} from './opportunity-strategy.ts';
import {federationCost} from './federation-cost.ts';

/** Cheap, explicit emergency policy. Never invent visits, resources, or a forced pass.
 * Free conversions are omitted to avoid unplanned conversion loops. Real MCTS still
 * searches complete conversion plans. All requests use the authoritative engine. */
function choose(state:GameState,owner:string,compareTechnology=false):GameAction {
 const legal=getLegalGameActions(state,owner);
 const actions=legal.filter(a=>a.type!=='FREE_ACTION');
 if(!actions.length)throw new AiDecisionError('no-candidates','시간 제한용 합법 행동이 없습니다.');
 const end=actions.find(a=>a.type==='END_TURN');if(end)return end;
 if(compareTechnology&&['technology','research'].includes(state.main.pending[0]?.kind??'')){
  const compared=actions.map(a=>({a,choice:technologyChoice(state,owner,a)})).filter(x=>x.choice).sort((a,b)=>b.choice!.score-a.choice!.score);
  if(compared.length)return compared[0].a;
 }
 const before=baselineValue(state,owner);
 let best:GameAction=actions[0],score=-Infinity;
 // Bound scoring, retaining one representative of every action family first.
 const groups=new Map<string,GameAction[]>();
 for(const a of actions){const k=[a.type,'id' in a?a.id:'','ship' in a?a.ship:''].join(':');const g=groups.get(k)??[];g.push(a);groups.set(k,g);}
 const candidates:GameAction[]=[];
 while(candidates.length<32&&[...groups.values()].some(g=>g.length))for(const g of groups.values())if(g.length&&candidates.length<32)candidates.push(g.shift()!);
 for(const a of candidates){
  const next=executeGameAction(state,{...a,holdTurn:true});
  let value=baselineValue(next,owner)-before;
  if(compareTechnology)value+=Object.values(mineOpportunity(state,owner,a)).reduce((v,x)=>v+x,0)-federationCost(state,owner,a,next);
  if(compareTechnology&&a.type==='SELECT_BOOSTER')value=developmentBoosterPreference(state,owner,a.boosterId);
  if(a.type==='PASS')value=-.1;
  if(a.type==='RESOLVE_POWER'&&state.round.number<=2)value=a.accept?100+(next.players.find(p=>p.id===owner)!.power.bowls[2]):0;
  if(value>score){best=a;score=value;}
 }
 return best;
}

/** Complete the selected prefix atomically, leaving other players' power responses alone. */
export function completeDeadlineCommand(input:GameState,prefix:RecordedAction[]=[],compareTechnology=false):RoomCommand {
 const owner=actingPlayer(input),base:GameState={...input,history:[]},step=currentStep(base);
 if(step){
  let first=prefix[0];
  if(!first){
   const ranked=legalInitialCells(base,owner).map(position=>({position,score:initialPlacementEvaluation(base,owner,position).score})).sort((a,b)=>b.score-a.score);
   if(!ranked.length)throw new AiDecisionError('no-candidates','합법 초기 배치가 없습니다.');
   const {q,r}=ranked[0].position;
   first={type:'place-initial-structure',ownerId:owner,stepIndex:base.placement.index,structureType:step.structureType,position:{q,r}};
  }
  if(first.type!=='place-initial-structure'||prefix.length>1)throw new AiDecisionError('engine-error','잘못된 초기 배치 예비 행동');
  applyInitialPlacement(base,first);return {kind:'placement',action:first};
 }
 const first=prefix[0]??choose(base,owner,compareTechnology);
 if(first.type==='place-initial-structure')throw new AiDecisionError('engine-error','본게임에 초기 배치 요청');
 const income=first.type==='RESOLVE_INCOME',draft=base.round.phase==='action'&&(!base.action.pendingPower.length||!!base.main.pending.length);
 let state=base;const actions:GameAction[]=[];
 const append=(raw:RecordedAction)=>{
  if(raw.type==='place-initial-structure'||actingPlayer(state)!==owner)throw new AiDecisionError('engine-error','후속 선택 소유자 불일치');
  if(income&&raw.type!=='RESOLVE_INCOME')throw new AiDecisionError('engine-error','잘못된 수입 후속 선택');
  const a={...raw,holdTurn:true};state=executeGameAction(state,a);state.history=[];actions.push(a);
 };
 for(const a of prefix.length?prefix:[first])append(a);
 while(income?state.round.pendingIncome.some(i=>i.playerId===owner):draft&&state.main.pending.length>0){
  if(actions.length>=100)throw new AiDecisionError('execution-limit','예비 행동 후속 선택 제한');
  append(choose(state,owner,compareTechnology));
 }
 return income?{kind:'income',actions:actions as Extract<GameAction,{type:'RESOLVE_INCOME'}>[]}:
  draft?{kind:'draft',actions}:{kind:'action',action:actions[0]};
}

export function deadlineResult(decision:AiDecision,reason:'search-timeout'|'worker-timeout'):AiDecision {
 const copy=structuredClone(decision),search=copy.analysis.search;
 if(!search)throw new Error('검색 예비 결과 메타데이터 누락');
 search.budgetLimited=true;search.deadline={...search.deadline!,reason};
 return copy;
}

/** Refine the already-published fallback with affordable satellite federations.
 * Complete the token/effect choices before publishing; no imaginary search visits.
 * A local limit returns the best completed command, never an incomplete draft. */
export function improveFederationDeadline(input:GameState,fallback:RoomCommand,deadline:number,onImprovement?:(command:RoomCommand)=>void,compareTechnology=false):RoomCommand {
 const id=actingPlayer(input);
 if(currentStep(input)||input.round.phase!=='action'||input.main.postAction||input.main.pending.length||input.action.pendingPower.length)return fallback;
 const base:GameState={...input,history:[]};
 const list=(c:RoomCommand)=>c.kind==='placement'?[]:c.kind==='action'?[c.action]:c.actions;
 const score=(c:RoomCommand)=>{
  const actions=list(c);if(actions[0]?.type==='PASS')return -.1;
  let n=base;for(const a of actions)n=executeGameAction(n,a);
  return baselineValue(n,id)-baselineValue(base,id)-(compareTechnology?actions.reduce((v,a)=>v+federationCost(base,id,a,n),0):0);
 };
 let best=fallback,bestScore=score(fallback);
 const check=()=>{if(Date.now()>=deadline)throw new AiDecisionError('timeout','연방 예비 명령 예산');};
 try{
  const proposals=federationProposals(base,id,{maxGroups:5,maxSubsets:8,maxRoots:8,maxRoutes:2},check);
  for(const a of proposals.actions){
   check();if(!previewGameAction(base,a).legal)continue;
   const command=completeDeadlineCommand(base,[a],compareTechnology),value=score(command);
   if(value>bestScore){best=command;bestScore=value;onImprovement?.(command);}
  }
 }catch(error){if(!(error instanceof AiDecisionError)||error.code!=='timeout')throw error;}
 return best;
}
