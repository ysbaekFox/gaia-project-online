import {auctionActive,legalAuctionActions} from '../game/faction-auction.ts';
import type {GameState} from '../game/setup.ts';
import {currentStep,legalInitialCells} from '../game/setup.ts';
import {getLegalGameActions,executeGameAction} from '../game/actions.ts';
import type {GameAction} from '../game/actions.ts';
import {firstRoundIncome} from '../game/round.ts';
import {booster} from '../game/boosters.ts';
import {colonyCounts,finalObjectiveValue} from '../game/effects.ts';
import {seededRandom} from '../map/state.ts';
import {stageAction,draftState} from '../ui/action-draft.ts';
import {actingPlayer} from '../multiplayer/room.ts';
import type {RoomCommand} from '../multiplayer/room.ts';
import {initialPlacementEvaluation} from './placement.ts';
import {AiDecisionError} from './types.ts';
import type {AiSettings,DecisionSummary} from './types.ts';
import {observeGame} from './observation.ts';
import {contentFingerprint} from '../game/compatibility.ts';
import {generateCandidates} from './candidates.ts';

export interface AiDecision {playerId:string;command:RoomCommand;analysis:DecisionSummary}
/** Hand-authored baseline, not a trained policy or MCTS. Rules/costs stay in the engine. */
export function baselineValue(s:GameState,id:string):number {
 const p=s.players.find(p=>p.id===id)!,future=6-s.round.number,c=colonyCounts(s,id);
 if(s.round.phase==='ended')return p.resources.vp;
 const weight={ore:1.2,credits:.4,knowledge:1.3,qic:1.7,charge:.3,tokens:.25,tokensIII:1};
 let score=p.resources.vp;
 for(const k of ['ore','credits','knowledge','qic'] as const)score+=p.resources[k]*weight[k]*(s.round.number===6?.25:.7);
 for(const src of firstRoundIncome(s,p))for(const k of Object.keys(weight) as (keyof typeof weight)[])score+=(src.income[k]??0)*weight[k]*future*.9;
 score+=p.power.bowls[0]*.1+p.power.bowls[1]*.25+p.power.bowls[2]*.65+(p.power.brainstone===2?1.5:0);
 score+=Object.values(p.research).reduce((n,l)=>n+Math.max(0,l-2)*4+l*.4,0);
 score+=s.main.technologies[id].filter(t=>!t.covered).length*(1+future*.4);
 score+=s.main.explored[id].length*(1+future)+s.main.federationTokens[id].filter(t=>t.green).length*2;
 score+=s.structures.filter(x=>x.ownerId===id).length*(.4+future*.35);
 score+=s.gaiaformersOnBoard.filter(x=>x.ownerId===id).length*future;
 const pass:Record<string,number>={'base-06':c.mines,'base-07':c.labs*3,'base-08':c.trading*2,'base-09':c.large*4,'base-10':c.gaia,'lost-fleet-02':c.types,'lost-fleet-03':c.deep*2};
 if(!s.main.passed.includes(id))score+=pass[s.round.selectedBoosters[id]]??0;
 for(const objective of s.main.finalScoring)score+=Math.min(12,finalObjectiveValue(s,id,objective))*.4;
 // A pending reward has value before its own follow-up choices are selected.
 for(const q of s.main.pending.filter(q=>q.playerId===id))score+=({technology:5+future,research:4,mine:3+future,gaia:future,range:2,'federation-token':10,rescore:8,'lost-planet':6} as Record<string,number>)[q.kind]??0;
 return score;
}
function boosterScore(s:GameState,id:string,tile:string){
 const b=booster(tile),p=s.players.find(p=>p.id===id)!;
 return (b.income.ore??0)*2+(b.income.credits??0)*.7+(b.income.knowledge??0)*2+(b.income.qic??0)*2.5+(b.income.charge??0)*.4+(b.income.tokens??0)*.4+(b.income.tokensIII??0)*1.2+(b.income.vp??0)+(p.resources.qic<2?(b.income.qic??0)*2:0);
}
export function chooseAiDecision(input:GameState,settings:AiSettings):AiDecision {
 if(!['baseline-v1','baseline-v2'].includes(settings.policyVersion))throw new AiDecisionError('incompatible-policy',`지원하지 않는 기준선 정책: ${settings.policyVersion}`);
 if(!Number.isInteger(settings.maxCandidates)||settings.maxCandidates<1||settings.maxCandidates>1000||!Number.isFinite(settings.timeoutMs)||settings.timeoutMs<1||settings.timeoutMs>60000)throw new AiDecisionError('incompatible-policy','AI 계산 예산이 올바르지 않습니다.');
 // History is preserved by the authoritative commit, not cloned for every hypothetical candidate.
 const s={...input,history:[]},owner=actingPlayer(s),deadline=Date.now()+settings.timeoutMs;
 const random=seededRandom(`${settings.seed}:${input.history?.length??0}:${s.round.revision}:${s.main.revision}:${s.placement.index}`);
 let candidateCount=0,evaluatedCount=0,chosenScore=0;
 const expanded=settings.policyVersion==='baseline-v2';
 const observed=expanded?observeGame(s,owner):undefined;
 const candidateBatches:NonNullable<DecisionSummary['candidateBatches']>=[];
 let initialPlacement:DecisionSummary['initialPlacement'];
 const budget=()=>{if(Date.now()>deadline)throw new AiDecisionError('timeout','AI 판단 시간 제한에 도달했습니다. 게임 상태를 유지합니다.');};
 const result=(command:RoomCommand):AiDecision=>({playerId:owner,command,analysis:{candidateCount,evaluatedCount,score:chosenScore,policyVersion:settings.policyVersion,exhaustive:false,...(observed?{observation:{version:observed.version,perspective:observed.perspective,fingerprint:contentFingerprint(observed)},candidateBatches,...(initialPlacement?{initialPlacement}:{})}:{})}});
 if(auctionActive(s)){
  const actions=legalAuctionActions(s),auction=s.factionAuction!;
  candidateCount=actions.length;
  const preference=seededRandom(`${settings.seed}:auction:${auction.round}`),ceiling=Math.floor(preference()*4);
  const choices=actions.filter(a=>a.type==='CHOOSE_FACTION');
  const action=choices.length?choices[Math.floor(preference()*choices.length)]:actions.find(a=>a.type==='FACTION_BID'&&a.amount<=ceiling)??actions.find(a=>a.type==='FACTION_PASS');
  if(!action)throw new AiDecisionError('no-candidates','종족 비딩 후보가 없습니다.');evaluatedCount=actions.length;
  return result({kind:'action',action});
 }
 const placement=currentStep(s);
 if(placement){
  const cells=legalInitialCells(s,owner);candidateCount=cells.length;
  const ranked=cells.map(cell=>{budget();evaluatedCount++;return {cell,score:initialPlacementEvaluation(s,owner,cell).score+random()*.01};}).sort((a,b)=>b.score-a.score);
  if(!ranked.length)throw new AiDecisionError('no-candidates','시작 구조물을 놓을 합법 칸이 없습니다.');
  chosenScore=ranked[0].score;const {q,r}=ranked[0].cell;
  const action={type:'place-initial-structure' as const,ownerId:owner,stepIndex:s.placement.index,structureType:placement.structureType,position:{q,r}};
  if(expanded)initialPlacement={actions:cells.map(({q,r})=>({...action,position:{q,r}})),selected:action,exhaustive:true};
  return result({kind:'placement',action});
 }
 function choose(state:GameState):GameAction {
  budget();const generated=expanded?generateCandidates(state,owner,{maxCandidates:settings.maxCandidates,checkBudget:budget}):undefined;
  const actions=generated?generated.candidates.map(c=>c.action):getLegalGameActions(state,owner);candidateCount+=generated?.report.legalBeforePruning??actions.length;
  if(!actions.length)throw new AiDecisionError('no-candidates','현재 선택에 대한 합법 후보가 없습니다.');
  // Round-robin categories avoid a large cell list hiding every research/pass choice.
  const groups=new Map<string,GameAction[]>();
  for(const a of actions){const group=groups.get(a.type)??[];group.push(a);groups.set(a.type,group);}
  const candidates:GameAction[]=[];
  while(candidates.length<settings.maxCandidates&&[...groups.values()].some(g=>g.length))for(const group of groups.values())if(group.length&&candidates.length<settings.maxCandidates)candidates.push(group.shift()!);
  let best:GameAction|undefined,bestScore=-Infinity;const before=baselineValue(state,owner);
  for(const raw of candidates){
   budget();const a={...raw,holdTurn:true},next=executeGameAction(state,a);evaluatedCount++;
   let score=baselineValue(next,owner)-before;
   if(a.type==='SELECT_BOOSTER')score=boosterScore(state,owner,a.boosterId);
   if(a.type==='PASS')score=-.1+(a.boosterId?boosterScore(state,owner,a.boosterId)*.03:0);
   if(a.type==='END_TURN')score=0;
   if(a.type==='FREE_ACTION')score-=.3;
   if(a.type==='RESOLVE_INCOME')score+=(state.round.pendingIncome.find(i=>i.id===a.iconId)?.kind==='tokens'?.5:0);
   if(a.type==='RESOLVE_POWER')score+=(a.accept&&state.round.number<5?.15:0);
   // Bounded exploratory preferences; these never alter resources or game rewards.
   if(a.type==='EXPLORE'&&state.round.number<=4)score+=3;
   if(a.type==='GAIA_PROJECT'&&state.round.number<=4)score+=2;
   if(a.type==='BUILD_MINE'&&state.round.number<=3)score+=2;
   score+=random()*.0001;
   if(score>bestScore){best=a;bestScore=score;}
  }
  if(generated)candidateBatches.push({...generated,selected:best!});
  chosenScore=bestScore;return best!;
 }
 const first=choose(s);
 if(first.type==='RESOLVE_INCOME'){
  const actions=[first];let state=executeGameAction(s,first);
  while(state.round.pendingIncome.some(i=>i.playerId===owner)){
   if(actions.length>=100)throw new AiDecisionError('execution-limit','수입 선택 제한을 초과했습니다.');
   const a=choose(state);if(a.type!=='RESOLVE_INCOME')throw new AiDecisionError('engine-error','수입 처리 중 다른 행동이 생성되었습니다.');
   actions.push(a);state=executeGameAction(state,a);
  }
  return result({kind:'income',actions});
 }
 if(s.round.phase==='action'&&(!s.action.pendingPower.length||s.main.pending.length)){
  let draft=stageAction(s,null,first);
  while(draftState(draft).main.pending.length){
   budget();if(draft.actions.length>=100)throw new AiDecisionError('execution-limit','후속 선택 제한을 초과했습니다.');
   const state=draftState(draft);if(actingPlayer(state)!==owner)throw new AiDecisionError('engine-error','확정 전에 다른 플레이어의 후속 입력이 필요합니다.');
   draft=stageAction(s,draft,choose(state));
  }
  return result({kind:'draft',actions:draft.actions});
 }
 return result({kind:'action',action:first});
}
