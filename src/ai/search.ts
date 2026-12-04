import {auctionActive} from '../game/faction-auction.ts';
import {createFrontier,FRONTIER_VERSION,type Frontier} from './frontier-rollout.ts';
import {supportedSelection} from './selection-support.ts';
import {federationRouteHint} from './federation-cost.ts';
import {SCORING_CONVERSION_POTENTIAL,scoringConversionEstimate,scoringConversionAdvice,scoringConversionHint,scoringConversionPotentials,qicConversionPotential} from './scoring-conversion.ts';
import {TECHNOLOGY_RETURN_POTENTIAL,technologyReturnEstimate,technologyReturnAdvice,technologyReturnHint,technologyReturnPotential,technologyReturnPotentials} from './technology-return.ts';
import {multiFederationEstimate,multiFederationAdvice,multiFederationHint,multiFederationSubsetCost} from './multi-federation.ts';
import {completeDeadlineCommand,deadlineResult,improveFederationDeadline} from './deadline-decision.ts';
import {technologyChoice} from './technology-choices.ts';
import {isExpansionTactic} from './expansion-development.ts';
import {strategicActionFamily} from './action-families.ts';
import {screenedAdvice,requiresCompleteComparison} from './screened-evaluation.ts';
import {balancedAdvice,balancedHint,balancedEstimate,federationSubsetCost} from './federation-balance.ts';
import {expansionAdvice,expansionHint,expansionEstimate} from './expansion-strategy.ts';
import {federationAdvice,federationHint,federationEstimate} from './federation-planning.ts';
import {continueSetup,setupCoverage} from './setup-horizon.ts';
import type {SetupHorizonSample} from './setup-horizon.ts';
import {openingEstimate} from './opening-evaluation.ts';
import {openingAdvice,openingHint,openingActionPlan,allowOpeningAction} from './opening-policy.ts';
import {resourceAdvice,resourceHint,resourceEstimate} from './resource-planning.ts';
import {timingAdvice,timingHint} from './action-timing.ts';
import {efficientActionPlan,allowEfficientAction,opportunityAdvice,opportunityHint} from './opportunity-strategy.ts';
import {continueToRound,shouldWiden,horizonCoverage} from './round-horizon.ts';
import type {HorizonSample} from './round-horizon.ts';
import {preparedActionPlan,allowPreparedAction,preparedActionAdvice,preparedActionHint} from './token-preparation.ts';
import {freeActionPlan,allowPlannedAction,plannedActionAdvice,plannedActionHint} from './free-action-plan.ts';
import {allowEarlyChargeAction} from './early-charge-policy.ts';
import {allowPurposefulTokenPurchase} from './token-purchase-policy.ts';
import {fleetInvestmentAdvice,fleetInvestmentHint} from './fleet-investment-strategy.ts';
import {earlyDevelopmentAdvice,earlyDevelopmentHint} from './early-development-strategy.ts';
import {powerCirculationAdvice,powerCirculationHint} from './power-circulation-strategy.ts';
import {activationAdvice,activationHint} from './activation-strategy.ts';
import {researchPressureAdvice,researchPressureHint} from './research-pressure-strategy.ts';
import {technologyRaceAdvice,technologyRaceHint} from './technology-race-strategy.ts';
import {navigationAdvice,navigationHint} from './navigation-strategy.ts';
import {competitionAdvice,competitionHint} from './competition-strategy.ts';
import {SCORING_CONVERSION_STRATEGY,TECHNOLOGY_RETURN_STRATEGY,MULTI_FEDERATION_STRATEGY,FEDERATION_BALANCE_STRATEGY,EXPANSION_STRATEGY,FEDERATION_PLANNING_STRATEGY,SETUP_SEARCH_STRATEGY,OPENING_ORDER_STRATEGY,RESOURCE_PLANNING_STRATEGY,ACTION_TIMING_STRATEGY,OPPORTUNITY_STRATEGY,ROUND_HORIZON_STRATEGY,TOKEN_PREPARATION_STRATEGY,FREE_PLAN_STRATEGY,EARLY_CHARGE_STRATEGY,usesEvidencePolicy,FLEET_INVESTMENT_STRATEGY,EARLY_DEVELOPMENT_STRATEGY,POWER_CIRCULATION_STRATEGY,ACTIVATION_STRATEGY,RESEARCH_PRESSURE_STRATEGY,TECHNOLOGY_RACE_STRATEGY,NAVIGATION_STRATEGY,COMPETITION_STRATEGY,isPlanningStrategy,PLANNING_POTENTIAL,planningPotentials,planningEstimate,planningAdvice,continueToOwnAction,supportedStrategy} from './planning-strategy.ts';
import {encodingContract} from './model-encoding.ts';
import {EXPERT_STRATEGY,EXPERT_MODEL_WEIGHT,expertEstimate,expertUtilities,openingPlan,candidateHint,actionAdvice} from './expert-strategy.ts';
import type {StrategyAdvice} from './expert-strategy.ts';
import {ECONOMY_VERSION,potentials,terminalUtilities} from './economy-objective.ts';
import {WIN_VALUE_VERSION,terminalWins,selectWinFirst} from './win-objective.ts';
import type {GameState} from '../game/setup.ts';
import {currentStep,legalInitialCells,applyInitialPlacement} from '../game/setup.ts';
import {executeGameAction,previewGameAction} from '../game/actions.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {actingPlayer} from '../multiplayer/room.ts';
import type {RoomCommand} from '../multiplayer/room.ts';
import {generateCandidates,cleanAction} from './candidates.ts';
import {baselineValue,chooseAiDecision} from './baseline.ts';
import type {AiDecision} from './baseline.ts';
import {initialPlacementEvaluation} from './placement.ts';
import {seededRandom} from '../map/state.ts';
import {contentFingerprint} from '../game/compatibility.ts';
import {ENCODER_VERSION} from './encoding.ts';
import {SEARCH_POLICY,VALUE_VERSION,compatibleNeighbors,retrievalQuery} from './experience.ts';
import type {Retriever,Neighbor} from './experience.ts';
import type {AiSettings,DecisionSummary} from './types.ts';
import {AiDecisionError} from './types.ts';
import {validateExploration,diverseCandidates,visitProbabilities,sampleIndex,evidencePolicyWeights,EVIDENCE_POLICY_TARGET} from './exploration.ts';
import {ACTION_ENCODER_VERSION} from './action-encoding.ts';

export const defaultSearch=()=>({iterations:24,depth:6,rollout:2,branching:8,encoderVersion:ENCODER_VERSION,valueVersion:VALUE_VERSION,datasetVersion:null as string|null});
const moveKey=(a:RecordedAction)=>{
 const clean=a.type==='place-initial-structure'?{...a,position:{q:a.position.q,r:a.position.r}}:cleanAction(a);
 const {playerId,ownerId,turn,revision,stepIndex,holdTurn,...move}=clean as RecordedAction&{playerId?:string;ownerId?:string;turn?:number;revision?:number;stepIndex?:number;holdTurn?:boolean};
 const sorted=(v:unknown):unknown=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,sorted(x)])):v;
 return JSON.stringify(sorted(move));
};
/** Only stable semantic requests may be transferred; option indices refer to another
 * state's charge/rescore menu and are deliberately excluded. Every proposal is revalidated. */
export function rebindExperience(s:GameState,a:RecordedAction):RecordedAction|null {
 const id=actingPlayer(s),step=currentStep(s);
 if(a.type==='place-initial-structure'){
  if(!step)return null;const next={...a,ownerId:id,stepIndex:s.placement.index,structureType:step.structureType};
  try{applyInitialPlacement(s,next);return next;}catch{return null;}
 }
 if(step||['CHOOSE_CHARGE','RESOLVE_POWER','CHOOSE_RESCORE','FORM_FEDERATION'].includes(a.type))return null;
 const next={...cleanAction(a),playerId:id,turn:s.action.turn,revision:['SELECT_BOOSTER','RESOLVE_INCOME','FINISH_INCOME'].includes(a.type)?s.round.revision:s.main.revision,holdTurn:true};
 return previewGameAction(s,next).legal?next:null;
}
function advance(s:GameState,a:RecordedAction){const next=a.type==='place-initial-structure'?applyInitialPlacement(s,a):executeGameAction(s,{...a,holdTurn:true});next.history=[];return next;}
export type ValueEvaluator=(state:GameState,actions?:RecordedAction[],afterStates?:GameState[])=>Promise<{values:number[];device:string;policy?:number[];wins?:number[];returns?:number[]}>;
export function selectMaxN<T extends {visits:number;sum:number[];prior:number}>(children:T[],actor:number,parentVisits:number):T {
 return children.reduce((best,c)=>{
  const score=(x:T)=>x.sum[actor]/Math.max(1,x.visits)+1.1*x.prior*Math.sqrt(Math.max(1,parentVisits))/(1+x.visits);
  return score(c)>score(best)?c:best;
 });
}
interface Node {setupHorizon?:SetupHorizonSample[];horizon?:HorizonSample[];state:GameState;action?:RecordedAction;visits:number;sum:number[];vpSum:number[];prior:number;children:Node[];unexpanded?:{action:RecordedAction;state:GameState;prior:number}[];signature:string}
function signature(s:GameState){const g={...s,history:[],action:{...s.action,turn:0},round:{...s.round,revision:0},main:{...s.main,revision:0}};return contentFingerprint(g);}
export async function chooseSearchDecision(input:GameState,settings:AiSettings,retrieve?:Retriever,evaluate?:ValueEvaluator,onCheckpoint?:(decision:AiDecision)=>void):Promise<AiDecision> {
 if(!settings.search)throw new AiDecisionError('incompatible-policy','검색 설정이 없습니다.');
 const config=settings.search;let encoding;try{encoding=encodingContract(config.encoderVersion);}catch{throw new AiDecisionError('incompatible-policy','지원하지 않는 인코더');}if(config.encoderVersion!==ENCODER_VERSION&&config.datasetVersion)throw new AiDecisionError('incompatible-policy','새 인코더와 구형 Qdrant 검색을 혼합할 수 없습니다.');
 const scoringConversion=config.strategyVersion===SCORING_CONVERSION_STRATEGY,technologyReturn=scoringConversion||config.strategyVersion===TECHNOLOGY_RETURN_STRATEGY,multiFederation=technologyReturn||config.strategyVersion===MULTI_FEDERATION_STRATEGY,federationBalance=multiFederation||config.strategyVersion===FEDERATION_BALANCE_STRATEGY,expansionPlanning=federationBalance||config.strategyVersion===EXPANSION_STRATEGY,federationPlanning=expansionPlanning||config.strategyVersion===FEDERATION_PLANNING_STRATEGY,deepSetup=federationPlanning||config.strategyVersion===SETUP_SEARCH_STRATEGY,openingOrder=deepSetup||config.strategyVersion===OPENING_ORDER_STRATEGY,resourcePlanning=openingOrder||config.strategyVersion===RESOURCE_PLANNING_STRATEGY,timing=resourcePlanning||config.strategyVersion===ACTION_TIMING_STRATEGY,efficiency=timing||config.strategyVersion===OPPORTUNITY_STRATEGY,roundHorizon=efficiency||config.strategyVersion===ROUND_HORIZON_STRATEGY,preparation=roundHorizon||config.strategyVersion===TOKEN_PREPARATION_STRATEGY,freePlans=preparation||config.strategyVersion===FREE_PLAN_STRATEGY,earlyCharge=freePlans||config.strategyVersion===EARLY_CHARGE_STRATEGY,evidence=usesEvidencePolicy(config.strategyVersion),fleet=evidence||config.strategyVersion===FLEET_INVESTMENT_STRATEGY,development=fleet||config.strategyVersion===EARLY_DEVELOPMENT_STRATEGY,circulation=development||config.strategyVersion===POWER_CIRCULATION_STRATEGY,activation=circulation||config.strategyVersion===ACTIVATION_STRATEGY,pressure=activation||config.strategyVersion===RESEARCH_PRESSURE_STRATEGY,technologyRace=pressure||config.strategyVersion===TECHNOLOGY_RACE_STRATEGY,navigation=technologyRace||config.strategyVersion===NAVIGATION_STRATEGY,competition=navigation||config.strategyVersion===COMPETITION_STRATEGY,planning=isPlanningStrategy(config.strategyVersion),expert=planning||config.strategyVersion===EXPERT_STRATEGY,economy=config.valueVersion===ECONOMY_VERSION,winFirst=config.valueVersion===WIN_VALUE_VERSION||economy;
 if(config.strategyVersion!==undefined&&!expert)throw new AiDecisionError('incompatible-policy','알 수 없는 숙련자 전략 버전입니다.');
 if(expert&&config.datasetVersion)throw new AiDecisionError('incompatible-policy','숙련자 정책에 과거 Qdrant 평가값을 혼합하지 않습니다.');
 if(config.economyWeight!==undefined&&(!economy||![0,1].includes(config.economyWeight)))throw new AiDecisionError('incompatible-policy','경제 평가 가중치 설정이 다릅니다.');
 if(config.exploration)validateExploration(config.exploration);
 if(config.valueModelVersion&&(!/^[a-f0-9]{64}$/.test(config.valueModelVersion)||!evaluate))throw new AiDecisionError('incompatible-policy','고정된 가치 모델 평가 연결이 없습니다.');
 if(config.policyMode&&(!config.policyEncoderVersion||!['log-prior-residual-v1','win-policy-v1'].includes(config.policyMode)))throw new AiDecisionError('incompatible-policy','행동 모델 방식이 다릅니다.');
 if(config.policyEncoderVersion&&(config.policyEncoderVersion!==encoding.actionEncoderVersion||!config.valueModelVersion))throw new AiDecisionError('incompatible-policy','행동 모델 인코더가 다릅니다.');
 if(settings.policyVersion!==SEARCH_POLICY||!config||!([VALUE_VERSION,WIN_VALUE_VERSION,ECONOMY_VERSION].includes(config.valueVersion))||!(config.datasetVersion===null||/^[a-f0-9]{64}$/.test(config.datasetVersion)))throw new AiDecisionError('incompatible-policy','검색 AI 버전 또는 데이터셋이 올바르지 않습니다.');
 for(const [n,min,max] of [[config.iterations,1,4096],[config.depth,1,32],[config.rollout,0,8],[config.branching,1,64],[settings.maxCandidates,1,1000],[settings.timeoutMs,1,120000]])if(!Number.isInteger(n)||n<min||n>max)throw new AiDecisionError('incompatible-policy','MCTS 계산 예산이 올바르지 않습니다.');
 if(winFirst&&(!config.valueModelVersion||config.policyMode!=='win-policy-v1'||config.datasetVersion))throw new AiDecisionError('incompatible-policy','승리 우선 탐색은 승리 모델과 검색 비활성 설정이 필요합니다.');
 // Reserve time for the chosen action's technology/research and other mandatory
 // choices. A 15-second main search must not leave only one tile visit.
 const deadline=Date.now()+settings.timeoutMs;let searchDeadline=Date.now()+Math.floor(settings.timeoutMs*(deepSetup&&currentStep(input)?.95:efficiency&&!input.main.pending.length&&!input.main.postAction&&input.round.phase==='action'?(scoringConversion?.65:.55):roundHorizon?.85:winFirst?.5:.75));const owner=actingPlayer(input),base={...input,history:[]};
 const decisionSeed=`${settings.seed}:${input.history?.length??0}:${input.main.revision}:${input.placement.index}`;
 const random=seededRandom(decisionSeed),selectionRandom=seededRandom(`${decisionSeed}:selection`);
 const stats:NonNullable<DecisionSummary['search']>={iterations:0,nodes:0,depth:0,budgetLimited:false,valueVersion:config.valueVersion,encoderVersion:config.encoderVersion,datasetVersion:config.datasetVersion,roots:[],retrieval:{status:config.datasetVersion?'no-matches':'disabled',received:0,accepted:0,rejectedActions:0,priorApplications:0,valueApplications:0,recordIds:[]}};
 if(scoringConversion)stats.frontier={version:FRONTIER_VERSION,resumes:0,completed:0,partial:0,federationCandidates:{},federations:{},advancedTechnologies:{}};
 if(scoringConversion)stats.choicePlanningVersion='setup-booster-costs-v3';
 if(expert)stats.strategyVersion=config.strategyVersion;
 if(evidence)stats.policyTargetVersion=EVIDENCE_POLICY_TARGET;
 if(planning)stats.potentialVersion=scoringConversion?SCORING_CONVERSION_POTENTIAL:technologyReturn?TECHNOLOGY_RETURN_POTENTIAL:PLANNING_POTENTIAL;
 if(economy)stats.economyWeight=config.economyWeight??1;
 if(config.exploration)stats.exploration={settings:structuredClone(config.exploration),seed:decisionSeed};
 if(config.valueModelVersion)stats.valueModel={version:config.valueModelVersion,calls:0,device:null};
 if(config.policyEncoderVersion)Object.assign(stats.valueModel!,{policyEncoderVersion:config.policyEncoderVersion,policyCalls:0,...(config.policyMode?{policyMode:config.policyMode}:{})});
 if(auctionActive(input)){
  const decision=chooseAiDecision(input,{...settings,policyVersion:'baseline-v2',timeoutMs:Math.min(settings.timeoutMs,60000)});
  stats.fallback='baseline-v2';stats.retrieval.status='disabled';stats.retrieval.reason='종족 비딩은 별도의 초기 선택 정책을 사용합니다.';
  return {...decision,analysis:{...decision.analysis,policyVersion:SEARCH_POLICY,search:stats}};
 }
 let rootRandomCandidates:RecordedAction[]=[];
 let neighbors:Neighbor[]=[];
 if(config.datasetVersion){
  try{
   if(!retrieve||!config.setupGroup)throw new Error('검색 연결 또는 셋업 출처가 없습니다.');
   const query=retrievalQuery(base,owner,config.datasetVersion,config.setupGroup),received=await retrieve(query);
   stats.retrieval.received=received.length;neighbors=compatibleNeighbors(query,received);stats.retrieval.accepted=neighbors.length;
  }catch(e){
   const fallback=chooseAiDecision(input,{...settings,policyVersion:'baseline-v2'});
   stats.retrieval.status='failed';stats.retrieval.reason=e instanceof Error?e.message:String(e);stats.fallback='baseline-v2';
   return {...fallback,analysis:{...fallback.analysis,policyVersion:SEARCH_POLICY,search:stats}};
  }
 }
 let stage='preparation',stageAt=Date.now();const phasesMs:Record<string,number>={};
 const setStage=(next:string)=>{const now=Date.now();phasesMs[stage]=(phasesMs[stage]??0)+now-stageAt;stage=next;stageAt=now;};
 const preparedAt=Date.now(),prepared=completeDeadlineCommand(base,[],scoringConversion),preparationMs=Date.now()-preparedAt;
 const diagnostic=()=>({version:'complete-command-v1' as const,preparationMs,stage,phasesMs:{...phasesMs,[stage]:(phasesMs[stage]??0)+Date.now()-stageAt}});
 let checkpoint:AiDecision={playerId:owner,command:prepared,analysis:{candidateCount:0,evaluatedCount:0,score:0,policyVersion:SEARCH_POLICY,exhaustive:false,search:{...structuredClone(stats),deadline:diagnostic()}}};
 onCheckpoint?.(checkpoint);
 const publish=(prefix:RecordedAction[])=>{
  setStage('completion');const command=completeDeadlineCommand(base,prefix,scoringConversion);
  checkpoint={playerId:owner,command,analysis:{candidateCount,evaluatedCount,score:0,policyVersion:SEARCH_POLICY,exhaustive:false,search:{...structuredClone(stats),deadline:diagnostic()}}};
  onCheckpoint?.(checkpoint);
 };
 const check=()=>{if(Date.now()>Math.min(deadline,searchDeadline))throw new AiDecisionError('timeout','MCTS 판단 시간 제한에 도달했습니다.');};
 // These caches live for one decision only. Engine outputs are immutable inputs to
 // subsequent transitions, and random candidate selection is never cached.
 const valueCache=new WeakMap<GameState,Map<string,number>>(),transitionCache=new WeakMap<GameState,Map<string,GameState>>(),signatureCache=new WeakMap<GameState,string>();
 const value=(s:GameState,id:string)=>{let cache=valueCache.get(s);if(!cache){cache=new Map();valueCache.set(s,cache);}if(!cache.has(id))cache.set(id,baselineValue(s,id));return cache.get(id)!;};
 const expertCache=new WeakMap<GameState,Map<string,number>>(),adviceCache=new WeakMap<GameState,StrategyAdvice>();
 const strategicValue=(state:GameState,id:string)=>{let c=expertCache.get(state);if(!c){c=new Map();expertCache.set(state,c);}if(!c.has(id))c.set(id,(scoringConversion?scoringConversionEstimate:technologyReturn?technologyReturnEstimate:multiFederation?multiFederationEstimate:federationBalance?balancedEstimate:expansionPlanning?expansionEstimate:federationPlanning?federationEstimate:openingOrder?openingEstimate:resourcePlanning?resourceEstimate:planning?planningEstimate:expertEstimate)(state,id));return c.get(id)!;};
 const nextState=(s:GameState,a:RecordedAction)=>{let cache=transitionCache.get(s);if(!cache){cache=new Map();transitionCache.set(s,cache);}const k=JSON.stringify(a);if(!cache.has(k))cache.set(k,(freePlans?(openingOrder?openingActionPlan:efficiency?efficientActionPlan:preparation?preparedActionPlan:freeActionPlan)(s,actingPlayer(s),a)?.state:undefined)??advance(s,a));return cache.get(k)!;};
 const stateSignature=(s:GameState)=>{let result=signatureCache.get(s);if(!result){result=signature(s);signatureCache.set(s,result);}return result;};
 let candidateCount=0,evaluatedCount=0;
 const rootHints=new Map<string,Neighbor[]>();
 for(const hit of neighbors){const a=rebindExperience(base,hit.payload.action);if(!a){stats.retrieval.rejectedActions++;continue;}const k=moveKey(a),list=rootHints.get(k)??[];list.push(hit);rootHints.set(k,list);}
 if(rootHints.size){stats.retrieval.status='used';stats.retrieval.recordIds=[...new Set([...rootHints.values()].flat().map(h=>h.payload.recordId))];}
 const make=(s:GameState,action?:RecordedAction,prior=1):Node=>({state:s,action,prior,visits:0,sum:s.players.map(()=>0),vpSum:s.players.map(()=>0),children:[],signature:stateSignature(s)});
 async function options(s:GameState,isRoot:boolean,decisionRoot=false){
  setStage('candidate-generation');check();const id=actingPlayer(s),step=currentStep(s);
  const hints=new Map<GameAction,number>();const hint=(a:GameAction)=>{if(!hints.has(a))hints.set(a,multiFederation?(a.type==='FORM_FEDERATION'?(scoringConversion?federationRouteHint(s,id,a):12-a.satellites.length*.25):(scoringConversion?scoringConversionHint:technologyReturn?technologyReturnHint:candidateHint)(s,id,a)):(federationBalance?balancedHint:expansionPlanning?expansionHint:federationPlanning?federationHint:openingOrder?openingHint:resourcePlanning?resourceHint:timing?timingHint:efficiency?opportunityHint:preparation?preparedActionHint:freePlans?plannedActionHint:fleet?fleetInvestmentHint:development?earlyDevelopmentHint:circulation?powerCirculationHint:activation?activationHint:pressure?researchPressureHint:technologyRace?technologyRaceHint:navigation?navigationHint:competition?competitionHint:candidateHint)(s,id,a));return hints.get(a)!;};
  let actions:RecordedAction[]=step?legalInitialCells(s,id).map(({q,r})=>({type:'place-initial-structure',ownerId:id,stepIndex:s.placement.index,structureType:step.structureType,position:{q,r}})):generateCandidates(s,id,{...(scoringConversion?{family:strategicActionFamily}:{}),maxCandidates:multiFederation&&!decisionRoot?Math.min(12,settings.maxCandidates):settings.maxCandidates,checkBudget:check,...(multiFederation?{deferPolicyCheck:true,...(!decisionRoot?{maxExpandedChecks:32,routes:{maxGroups:5,maxSubsets:4,maxRoots:4,maxRoutes:1}}:{})}:{}),...(federationBalance?{federationSubsetCost:(ids:string[])=>(multiFederation?multiFederationSubsetCost:federationSubsetCost)(s,id,ids)}:{}),...(evidence?{accept:(a:GameAction)=>{const allowed=(openingOrder?allowOpeningAction:efficiency?allowEfficientAction:preparation?allowPreparedAction:freePlans?allowPlannedAction:earlyCharge?allowEarlyChargeAction:allowPurposefulTokenPurchase)(s,id,a);if(!allowed){if(openingOrder&&a.type!=='FREE_ACTION'&&a.type!=='RESOLVE_POWER')stats.filteredOpeningActions=(stats.filteredOpeningActions??0)+1;else if(a.type==='RESOLVE_POWER')stats.filteredEarlyChargeDeclines=(stats.filteredEarlyChargeDeclines??0)+1;else if(freePlans)stats.filteredUnplannedFreeActions=(stats.filteredUnplannedFreeActions??0)+1;else stats.filteredTokenPurchases=(stats.filteredTokenPurchases??0)+1;}return allowed;}}:{}),...(expert?{rank:hint}:{}),...(config.exploration||winFirst?{random}:{})}).candidates.map(c=>c.action);
  if(isRoot)for(const hits of rootHints.values()){const a=rebindExperience(s,hits[0].payload.action);if(a&&(!openingOrder||a.type==='place-initial-structure'||allowOpeningAction(s,id,a))&&!actions.some(x=>moveKey(x)===moveKey(a)))actions.push(a);}
  candidateCount+=actions.length;
  setStage('candidate-evaluation');const before=winFirst?0:value(s,id);let bestCompletedGain=-Infinity;const preciseByFamily=new Map<string,number>();let ranked=actions.map(action=>{
   check();const state=nextState(s,action);evaluatedCount++;
   let gain=winFirst?0:step?initialPlacementEvaluation(s,id,(action as {position:{q:number;r:number}}).position).score:value(state,id)-before;
   if(!winFirst){if(action.type==='PASS')gain=-.1;if(action.type==='END_TURN')gain=0;if(action.type==='FREE_ACTION')gain-=.3;}
   let completedStrategy=!expert;
   if(expert){
    const family=[action.type,'to' in action?action.to:'','id' in action?action.id:'','track' in action?action.track:'','ship' in action?action.ship:''].join(':');
    // Initial placements share one action type, but their geography IS the
    // decision. Screening later cells as equal stock changes discards neighbor,
    // trading cost, fleet and expansion preferences based on enumeration order.
    const count=preciseByFamily.get(family)??0,precise=!multiFederation||scoringConversion&&(['place-initial-structure','RESEARCH','CHOOSE_TECH','CHOOSE_RESEARCH'].includes(action.type)||action.type!=='place-initial-structure'&&(isExpansionTactic(action)||requiresCompleteComparison(action)))||decisionRoot&&count<2;
    completedStrategy=precise;let advice:StrategyAdvice;
    if(precise){
     preciseByFamily.set(family,count+1);
     advice=(scoringConversion?scoringConversionAdvice:technologyReturn?technologyReturnAdvice:multiFederation?multiFederationAdvice:federationBalance?balancedAdvice:expansionPlanning?expansionAdvice:federationPlanning?federationAdvice:openingOrder?openingAdvice:resourcePlanning?resourceAdvice:timing?timingAdvice:efficiency?opportunityAdvice:preparation?preparedActionAdvice:freePlans?plannedActionAdvice:fleet?fleetInvestmentAdvice:development?earlyDevelopmentAdvice:circulation?powerCirculationAdvice:activation?activationAdvice:pressure?researchPressureAdvice:technologyRace?technologyRaceAdvice:navigation?navigationAdvice:competition?competitionAdvice:planning?planningAdvice:actionAdvice)(s,id,action,state,strategicValue(s,id),strategicValue(state,id));
     stats.fullStrategyEvaluations=(stats.fullStrategyEvaluations??0)+1;
    }else if(scoringConversion&&action.type!=='place-initial-structure'){
     advice=screenedAdvice(s,id,action,state);
     stats.screenedEvaluations=(stats.screenedEvaluations??0)+1;
    }else{
     // Reserve expensive completed-effect/race planning for representative root
     // actions. Internal nodes still execute legal requests and use the model;
     // final leaves retain the full v24 strategic estimator.
     const delta=action.type==='PASS'?-.1:action.type==='END_TURN'?0:value(state,id)-value(s,id);
     const reasons={screenedState:delta,screeningHint:(scoringConversion?scoringConversionHint:technologyReturn?technologyReturnHint:candidateHint)(s,id,action)*.15,...(technologyReturn?{technologyReturn:technologyReturnPotential(state,id)-technologyReturnPotential(s,id)+(scoringConversion?qicConversionPotential(state,id)-qicConversionPotential(s,id):0)}:{})};
     advice={score:Object.values(reasons).reduce((a,b)=>a+b,0),reasons,opening:openingPlan(s,id).opening};
     stats.screenedEvaluations=(stats.screenedEvaluations??0)+1;
    }
    adviceCache.set(state,advice);gain=advice.score;
   }
   // Preserve useful, fully resolved work even if later candidates exhaust time.
   // PASS remains the initial safety net; it cannot overwrite a completed active choice.
   if(multiFederation&&isRoot&&!step&&completedStrategy&&action.type!=='PASS'&&gain>bestCompletedGain){
    const plan=action.type==='FREE_ACTION'?openingActionPlan(s,id,action):undefined;
    if(action.type!=='FREE_ACTION'||plan){publish(plan?.actions??[action]);bestCompletedGain=gain;setStage('candidate-evaluation');}
   }
   const hits=isRoot?rootHints.get(moveKey(action)):undefined;
   const prior=Math.exp(Math.max(-5,Math.min(5,gain/3)))+(hits?.reduce((n,h)=>n+Math.max(0,h.score)*2,0)??0);
   if(hits)stats.retrieval.priorApplications++;
   return {action,state,prior:prior+random()*.000001};
  }).sort((a,b)=>b.prior-a.prior);
  if(planning){const seen=new Set<string>();ranked=ranked.filter(c=>{const k=stateSignature(c.state);if(seen.has(k)){stats.duplicateSuccessors=(stats.duplicateSuccessors??0)+1;return false;}seen.add(k);return true;});}
  if(config.policyEncoderVersion&&ranked.length>1){
   // Keep model action deltas identical to training: one recorded request, not the whole plan.
   setStage('policy-model');const prediction=await evaluate!(s,ranked.map(c=>c.action),freePlans?ranked.map(c=>advance(s,c.action)):ranked.map(c=>c.state)),logits=prediction.policy;
   if(!logits||logits.length!==ranked.length||!logits.every(Number.isFinite))throw new AiDecisionError('engine-error','행동 모델의 후보 예측이 올바르지 않습니다.');
   const adjusted=logits.map((v,i)=>v+(config.policyMode==='log-prior-residual-v1'?Math.log(Math.max(1e-30,ranked[i].prior)):0));
   const maximum=Math.max(...adjusted),weights=adjusted.map(v=>Math.exp(v-maximum)),total=weights.reduce((a,b)=>a+b,0),oldTotal=ranked.reduce((a,b)=>a+b.prior,0);
   ranked.forEach((c,i)=>{c.prior=winFirst?weights[i]/total:.5*c.prior/oldTotal+.5*weights[i]/total;});ranked.sort((a,b)=>b.prior-a.prior);
   stats.valueModel!.policyCalls!++;stats.valueModel!.device=prediction.device;
  }
  if(expert&&ranked.length){
   const scores=ranked.map(c=>Math.max(-12,Math.min(24,adviceCache.get(c.state)!.score/5))),max=Math.max(...scores),weights=scores.map(v=>Math.exp(v-max)),total=weights.reduce((a,b)=>a+b,0),old=ranked.reduce((n,c)=>n+c.prior,0);
   ranked.forEach((c,i)=>c.prior=.85*weights[i]/total+.15*c.prior/old);ranked.sort((a,b)=>b.prior-a.prior);
  }
  // Ensure even a small iteration budget can visit the reserved random root slots.
  const width=planning&&!isRoot&&!(efficiency&&decisionRoot)?Math.min(4,config.branching):config.branching;
  const limit=isRoot&&config.exploration?Math.min(width,config.iterations):width;
  const mixed=diverseCandidates(ranked,limit,config.exploration?.candidateFraction??0,random);
  if(economy||expert){
   // Retain the best of each action type before filling policy/random slots.
   const family=(a:RecordedAction)=>fleet&&a.type==='EXPLORE'?`EXPLORE:${a.ship}`:activation&&(a.type==='ARTIFACT'||a.type==='SPECIAL_ACTION')?`${a.type}:${a.id}`:competition&&a.type==='PUBLIC_ACTION'?`${a.type}:${a.id}`:a.type;
   const kinds=[...new Set(ranked.map(c=>family(c.action)))];
   const representatives=kinds.map(kind=>ranked.find(c=>family(c.action)===kind)!);
   const selected=[...representatives.slice(0,limit)];
   for(const c of [...mixed.randomCandidates,...mixed.candidates,...ranked])if(selected.length<limit&&!selected.includes(c))selected.push(c);
   mixed.candidates=selected;mixed.randomCandidates=mixed.randomCandidates.filter(c=>selected.includes(c));
   stats.omittedActionTypes??=[];
   for(const kind of kinds)if(!selected.some(c=>family(c.action)===kind)&&!stats.omittedActionTypes.includes(kind))stats.omittedActionTypes.push(kind);
  }
  if(isRoot||efficiency&&decisionRoot)rootRandomCandidates=mixed.randomCandidates.map(c=>c.action);
  const total=mixed.candidates.reduce((n,c)=>n+c.prior,0);return mixed.candidates.map(c=>({...c,prior:c.prior/total}));
 }
 async function search(s:GameState,isRoot:boolean):Promise<RecordedAction> {
  let treeMaxRound=s.round.number;const ownerIndex=s.players.findIndex(p=>p.id===owner);
  const root=make(s);root.unexpanded=await options(s,isRoot,true);
  if(!root.unexpanded.length)throw new AiDecisionError('no-candidates','MCTS에 합법 후보가 없습니다.');
  const setupSearch=deepSetup&&(!!currentStep(s)||scoringConversion&&s.round.phase==='booster-selection')&&root.unexpanded.length>1;
  const strategicChoice=efficiency&&s.main.pending.some(p=>p.playerId===owner&&['technology','research','federation-token','rescore','mine','range','gaia','lost-planet'].includes(p.kind));
  const choiceRoot=scoringConversion&&(s.round.phase==='booster-selection'||['technology','research'].includes(s.main.pending[0]?.kind??''));
  const roundSearch=roundHorizon&&(s.round.phase==='action'||strategicChoice)&&(!s.action.pendingPower.length||strategicChoice)&&(efficiency?(strategicChoice||!s.main.pending.length&&(!s.main.postAction||root.unexpanded.length>1)):!s.main.pending.length&&!s.main.postAction);
  const iterationLimit=roundHorizon&&!roundSearch&&!setupSearch?Math.min(config.iterations,root.unexpanded.length):config.iterations;
  type Work={cursor:Frontier;path:Node[];depth:number;completedActions:number;requests:number};
  const pending:Work[]=[];
  // Keep time to evaluate unfinished frontiers honestly if no path can finish.
  const frontierDeadline=()=>searchDeadline-Math.min(4000,Math.max(500,settings.timeoutMs*.08));
  for(let iteration=0;iteration<iterationLimit;iteration++){
   try{
    setStage('tree');check();
    const survey=choiceRoot&&!!root.unexpanded?.length;
    if(!survey&&scoringConversion&&(setupSearch||roundSearch)&&Date.now()>=frontierDeadline()&&!pending.length&&root.children.some(c=>c.visits))break;
    // Cover each root first, then continue paused paths round-robin. A resume is
    // not a visit and never re-runs the already evaluated prefix/menu.
    const work=scoringConversion&&pending.length&&(!root.unexpanded?.length||Date.now()>=frontierDeadline())?pending.shift():undefined;
    let node=work?.path.at(-1)??root;const path=work?.path??[root];let depth=work?.depth??0,completedActions=work?.completedActions??0;
    while(!work&&((economy||expert)?completedActions:depth)<config.depth&&depth<((economy||expert)?64:config.depth)&&node.state.round.phase!=='ended'){
     node.unexpanded??=await options(node.state,false);
     const proposal=!roundHorizon||shouldWiden(node.children.length,node.visits,node===root)?node.unexpanded.shift():undefined;
     if(proposal){
      const child=make(proposal.state,proposal.action,proposal.prior);
      if(path.some(n=>n.signature===child.signature))continue;
      const finished=child.state.action.turn!==node.state.action.turn||child.state.round.number!==node.state.round.number||child.state.placement.index!==node.state.placement.index;
      node.children.push(child);node=child;path.push(node);depth++;if(finished)completedActions++;stats.nodes++;
      // Resolve mandatory own follow-ups before evaluating an incomplete reward.
      if(!survey&&(economy||expert)&&node.state.main.pending.length&&depth<64)continue;
      break;
     }
     if(!node.children.length)break;
     const previous=node;
     node=(winFirst?selectWinFirst:selectMaxN)(node.children,node.state.players.findIndex(p=>p.id===actingPlayer(node.state)),node.visits);path.push(node);depth++;
     if(node.state.action.turn!==previous.state.action.turn||node.state.round.number!==previous.state.round.number||node.state.placement.index!==previous.state.placement.index)completedActions++;
    }
    treeMaxRound=Math.max(treeMaxRound,...path.map(n=>n.state.round.number));
    let leaf=node.state;
    if(survey){
     const a=path[1]?.action;
     if(a?.type==='SELECT_BOOSTER')stats.choiceComparisons=(stats.choiceComparisons??0)+1;
     if(a?.type==='CHOOSE_TECH'||a?.type==='CHOOSE_RESEARCH'){
      const choice=technologyChoice(s,actingPlayer(s),a,check);
      if(choice){leaf=choice.state;stats.choiceComparisons=(stats.choiceComparisons??0)+1;}
     }
    }
    for(let i=0;!survey&&!work&&i<config.rollout&&leaf.round.phase!=='ended';i++){
     const choices=await options(leaf,false);if(!choices.length)break;
     const choice=choices[Math.floor(random()*Math.min(3,choices.length))];if(path.some(n=>n.signature===stateSignature(choice.state)))break;leaf=choice.state;
    }
    if(survey){
     // Evaluate actual completed choice states once across the candidate menu.
     // These are shallow comparisons, never claimed as next-round rollouts.
    }else if(scoringConversion&&(setupSearch||roundSearch)){
     const firstChild=path[1];
     const covered=root.children.every(c=>(setupSearch?c.setupHorizon:c.horizon)?.some(h=>h.reached||h.terminal||h.stop==='passed-target'))&&!root.unexpanded?.length;
     const important=root.children.filter(c=>c.visits).sort((a,b)=>b.sum[ownerIndex]/b.visits-a.sum[ownerIndex]/a.visits).slice(0,3).includes(firstChild);
     const target=setupSearch?(covered&&important?3:2):s.round.number===6?7:Math.min(6,s.round.number+(covered&&important?2:1));
     const current=work??{cursor:createFrontier(leaf,owner,Math.max(target,leaf.round.number),seededRandom(`${decisionSeed}:frontier:${stats.nodes}:${target}`)),path,depth,completedActions,requests:0};
     setStage('frontier-continuation');
     const result=current.cursor.resume(Math.min(frontierDeadline(),Date.now()+150),1024);
     stats.continuationRequests=(stats.continuationRequests??0)+result.actions.length-current.requests;current.requests=result.actions.length;
     if(!result.done&&Date.now()<frontierDeadline()){pending.push(current);iteration--;continue;}
     leaf=result.state;
     if(setupSearch)(firstChild.setupHorizon??=[]).push(result.sample);else(firstChild.horizon??=[]).push(result.sample);
     const audit=stats.frontier!;audit.resumes+=result.audit.resumes;result.done?audit.completed++:audit.partial++;
     for(const id of Object.keys(result.audit.federationCandidates))audit.federationCandidates[id]=(audit.federationCandidates[id]??0)+result.audit.federationCandidates[id];
     for(const id of Object.keys(result.audit.federations))audit.federations[id]=(audit.federations[id]??0)+result.audit.federations[id];
     for(const [id,tiles] of Object.entries(result.audit.advancedTechnologies))(audit.advancedTechnologies[id]??=[]).push(...tiles);
     if(!result.done)stats.budgetLimited=true;
    }else if(setupSearch){
     const firstChild=path[1],important=root.children.filter(c=>c.visits).sort((a,b)=>b.sum[ownerIndex]/b.visits-a.sum[ownerIndex]/a.visits||b.prior-a.prior).slice(0,3).includes(firstChild);
     const compared=root.children.every(c=>c.setupHorizon?.some(h=>h.reached||h.stop==='passed-target'))&&!root.unexpanded?.length;
     const extend=compared&&important&&firstChild.visits>0;
     const target=Math.max(leaf.round.number,extend?2:1),ownActions=target===1?3:1;
     const slots=Math.max(1,root.unexpanded?.length??0)+1;
     const pathDeadline=Math.min(searchDeadline,Date.now()+Math.max(1,(searchDeadline-Date.now())/slots));
     setStage('setup-continuation');const continuation=continueSetup(leaf,owner,target,()=>{check();if(Date.now()>pathDeadline)throw new AiDecisionError('timeout','초기 배치 전개 경로 예산');},random,384,ownActions,federationPlanning,expansionPlanning,federationBalance,multiFederation,technologyReturn,scoringConversion);
     leaf=continuation.state;if(firstChild)(firstChild.setupHorizon??=[]).push(continuation.sample);
     stats.continuationRequests=(stats.continuationRequests??0)+continuation.actions.length;
     if(continuation.sample.stop==='time')stats.budgetLimited=true;
    }else if(roundSearch){
     const firstChild=path[1];
     // First compare each root candidate at R+1, then deepen promising revisited paths.
     const important=root.children.filter(c=>c.visits).sort((a,b)=>b.prior-a.prior).slice(0,3).includes(firstChild);
     const extra=!root.unexpanded?.length&&important&&firstChild.visits>0&&(!firstChild.horizon?.some(h=>h.targetRound===s.round.number+2&&h.reached)||firstChild.visits%3===0)?2:1;
     const target=s.round.number===6?7:Math.min(6,s.round.number+extra);
     const slots=Math.max(1,root.unexpanded?.length??0)+2;
     const pathDeadline=Math.min(searchDeadline,Date.now()+Math.max(1,(searchDeadline-Date.now())/slots));
     setStage('round-continuation');const continuation=continueToRound(leaf,owner,target,()=>{check();if(Date.now()>pathDeadline)throw new AiDecisionError('timeout','라운드 전개 경로 예산');},random,384,efficiency,timing,resourcePlanning,openingOrder,1,federationPlanning,expansionPlanning,federationBalance,multiFederation,technologyReturn,scoringConversion);
     leaf=continuation.state;if(firstChild)(firstChild.horizon??=[]).push(continuation.sample);
     stats.continuationRequests=(stats.continuationRequests??0)+continuation.actions.length;
     if(continuation.sample.stop==='time')stats.budgetLimited=true;
    }else if(!roundHorizon&&planning&&leaf.round.phase==='action'){
     try {const continuation=continueToOwnAction(leaf,owner,check,24,competition?{hint:scoringConversion?scoringConversionHint:technologyReturn?technologyReturnHint:multiFederation?multiFederationHint:federationBalance?balancedHint:expansionPlanning?expansionHint:federationPlanning?federationHint:openingOrder?openingHint:resourcePlanning?resourceHint:timing?timingHint:efficiency?opportunityHint:preparation?preparedActionHint:freePlans?plannedActionHint:fleet?fleetInvestmentHint:development?earlyDevelopmentHint:circulation?powerCirculationHint:activation?activationHint:pressure?researchPressureHint:technologyRace?technologyRaceHint:navigation?navigationHint:competitionHint,advice:scoringConversion?scoringConversionAdvice:technologyReturn?technologyReturnAdvice:multiFederation?multiFederationAdvice:federationBalance?balancedAdvice:expansionPlanning?expansionAdvice:federationPlanning?federationAdvice:openingOrder?openingAdvice:resourcePlanning?resourceAdvice:timing?timingAdvice:efficiency?opportunityAdvice:preparation?preparedActionAdvice:freePlans?plannedActionAdvice:fleet?fleetInvestmentAdvice:development?earlyDevelopmentAdvice:circulation?powerCirculationAdvice:activation?activationAdvice:pressure?researchPressureAdvice:technologyRace?technologyRaceAdvice:navigation?navigationAdvice:competitionAdvice,separatePublic:true,separateConsumables:activation,separateShips:fleet,...(evidence?{acceptAction:openingOrder?allowOpeningAction:efficiency?allowEfficientAction:preparation?allowPreparedAction:freePlans?allowPlannedAction:earlyCharge?allowEarlyChargeAction:allowPurposefulTokenPurchase,...(freePlans?{planAction:openingOrder?openingActionPlan:efficiency?efficientActionPlan:preparation?preparedActionPlan:freeActionPlan}:{})}:{})}:undefined);leaf=continuation.state;stats.continuationRequests=(stats.continuationRequests??0)+continuation.requests.length;if(continuation.complete)stats.ownActionContinuations=(stats.ownActionContinuations??0)+1;}
     catch(e){if(e instanceof AiDecisionError&&e.code==='timeout')stats.budgetLimited=true;else throw e;}
    }
    let vp=leaf.players.map(p=>p.resources.vp);let score=economy?terminalUtilities(vp):winFirst?terminalWins(vp):leaf.players.map(p=>value(leaf,p.id)/250);
    if(config.valueModelVersion&&leaf.round.phase!=='ended'){
     setStage('value-model');const prediction=await evaluate!(leaf);
     if(prediction.values.length!==leaf.players.length||!prediction.values.every(Number.isFinite))throw new AiDecisionError('engine-error','가치 모델의 플레이어별 예측이 올바르지 않습니다.');
     stats.valueModel!.calls++;stats.valueModel!.device=prediction.device;
     if(winFirst){
      if(!prediction.wins||prediction.wins.length!==leaf.players.length||prediction.wins.some(v=>!Number.isFinite(v)||v<0||v>1))throw new AiDecisionError('engine-error','승리 예측이 올바르지 않습니다.');
      score=prediction.wins;vp=prediction.values;
      if(economy){
       if(!prediction.returns||prediction.returns.length!==leaf.players.length||!prediction.returns.every(Number.isFinite))throw new AiDecisionError('engine-error','경제 목표 반환 예측이 올바르지 않습니다.');
       const phi=(scoringConversion?scoringConversionPotentials:technologyReturn?technologyReturnPotentials:planning?planningPotentials:potentials)(leaf),weight=config.economyWeight??1;
       score=prediction.returns.map((v,i)=>v+weight*phi[i]);
      }
     }else score=score.map((v,i)=>.75*v+.25*(leaf.players[i].resources.vp+prediction.values[i])/250);
    }
    setStage('leaf-evaluation');
    if(expert){const guided=expertUtilities(leaf,leaf.players.map(p=>strategicValue(leaf,p.id)));score=leaf.round.phase==='ended'||!config.valueModelVersion?guided:score.map((v,i)=>EXPERT_MODEL_WEIGHT*v+(1-EXPERT_MODEL_WEIGHT)*guided[i]);}
    const hints=isRoot&&path[1]?.action?rootHints.get(moveKey(path[1].action)):undefined;
    if(hints?.length&&leaf.round.phase!=='ended'){
     const relative=[...s.playerOrder.slice(s.playerOrder.indexOf(owner)),...s.playerOrder.slice(0,s.playerOrder.indexOf(owner))];
     const weights=hints.map(h=>Math.max(.001,h.score)),total=weights.reduce((a,b)=>a+b,0);
     score=score.map((v,i)=>.75*v+.25*(s.players[i].resources.vp+hints.reduce((n,h,j)=>n+h.payload.remainingScores[relative.indexOf(s.players[i].id)]*weights[j],0)/total)/250);
     stats.retrieval.valueApplications++;
    }
    for(const n of path){n.visits++;score.forEach((v,i)=>n.sum[i]+=v);vp.forEach((v,i)=>n.vpSum[i]+=v);}stats.iterations++;stats.depth=Math.max(stats.depth,depth);if(economy||expert)stats.completedActionDepth=Math.max(stats.completedActionDepth??0,completedActions);
   }catch(e){if(e instanceof AiDecisionError&&e.code==='timeout'&&root.children.some(c=>c.visits)){stats.budgetLimited=true;break;}throw e;}
  }
  const actor=s.players.findIndex(p=>p.id===actingPlayer(s));
  // One rollout per candidate is not a converged value comparison. In v3's early
  // rounds, reconsider a cold-start pass using the prior rather than incomparable rollout
  // horizons (a passed player receives no own-action continuation). Preserve actual
  // terminal decisions, final-round scoring, and older strategy contracts.
  const coldStart=competition&&s.round.number<6&&root.children.every(c=>c.visits<=1&&c.state.round.phase!=='ended');
  const ordered=root.children.filter(c=>c.visits).sort((a,b)=>b.visits-a.visits||b.sum[actor]/b.visits-a.sum[actor]/a.visits||(winFirst?b.vpSum[actor]/b.visits-a.vpSum[actor]/a.visits:0)||b.prior-a.prior);
  if(coldStart&&ordered[0]?.action?.type==='PASS')ordered.sort((a,b)=>b.visits-a.visits||b.prior-a.prior);
  const exploration=config.exploration,temperature=exploration?(s.round.number<exploration.coolingRound?exploration.earlyTemperature:exploration.lateTemperature):0;
  const weights=evidence?evidencePolicyWeights(ordered):ordered.map(c=>c.visits);
  const supported=scoringConversion?supportedSelection(ordered.map(c=>({action:c.action!,visits:c.visits,mean:c.sum[actor]/c.visits,score:adviceCache.get(c.state)?.score,horizon:c.horizon,setupHorizon:c.setupHorizon})),weights,temperature):undefined;
  const probabilities=supported?.probabilities??visitProbabilities(weights,temperature);
  const best=evidence?ordered[sampleIndex(probabilities,exploration?selectionRandom:()=>0)]:exploration?ordered[sampleIndex(probabilities,selectionRandom)]:ordered[0];
  if(!best)throw new AiDecisionError('timeout','완료한 MCTS 탐색이 없습니다.');
  stats.roots.push({playerId:actingPlayer(s),...(supported?{selectionSupport:supported.audit}:{}),...(setupSearch?{setupCoverage:setupCoverage([...root.children,...(root.unexpanded??[]).map(()=>({}))])}:{}),...(roundSearch?{horizonCoverage:horizonCoverage(s.round.number,treeMaxRound,[...root.children,...(root.unexpanded??[]).map(()=>({}))])}:{}),...(winFirst?{stateFingerprint:contentFingerprint(s)}:{}),selected:best.action!,...(exploration?{temperature,randomCandidates:rootRandomCandidates}:{}),visits:[...root.children,...(winFirst?(root.unexpanded??[]).map(c=>make(c.state,c.action,c.prior)):[])].map(c=>({action:c.action!,visits:c.visits,...(c.horizon?{horizon:c.horizon}:{}),...(c.setupHorizon?{setupHorizon:c.setupHorizon}:{}),mean:c.sum.map(x=>x/Math.max(1,c.visits)),...(winFirst?{meanVP:c.vpSum.map(x=>x/Math.max(1,c.visits))}:{}),prior:c.prior,...(evidence?{policyWeight:weights[ordered.indexOf(c)]??0}:{}),...(expert?{guidance:adviceCache.get(c.state)}:{}),...(exploration?{probability:probabilities[ordered.indexOf(c)]??0}:{})}))});return best.action!;
 }
 try {
 if(multiFederation){
  setStage('federation-checkpoint');
  improveFederationDeadline(base,checkpoint.command,Math.min(searchDeadline,Date.now()+500),command=>{
   checkpoint={...checkpoint,command,analysis:{...checkpoint.analysis,search:{...structuredClone(stats),deadline:diagnostic()}}};onCheckpoint?.(checkpoint);
  },scoringConversion);
 }
 const first=await search(base,true);let command:RoomCommand;
 if(first.type==='place-initial-structure')command={kind:'placement',action:first};
 else{
  const plan=freePlans?(openingOrder?openingActionPlan:efficiency?efficientActionPlan:preparation?preparedActionPlan:freeActionPlan)(base,owner,first):undefined;
  const actions:GameAction[]=plan?plan.actions.map(a=>({...a})):[{...first,holdTurn:true}];let state:GameState=base;for(const a of actions)state=advance(state,a);
  publish(actions);
  if(plan)stats.freeActionPlans=[{reason:plan.reason,actions:structuredClone(actions),...(plan.evidence?{evidence:plan.evidence}:{})}];
  const income=first.type==='RESOLVE_INCOME',draft=base.round.phase==='action'&&(!base.action.pendingPower.length||!!base.main.pending.length);
  while(income?state.round.pendingIncome.some(i=>i.playerId===owner):draft&&state.main.pending.length>0){
   if(actions.length>=100||actingPlayer(state)!==owner)throw new AiDecisionError('engine-error','후속 선택의 소유자 또는 길이가 올바르지 않습니다.');
   if(Date.now()>deadline)throw new AiDecisionError('timeout','필수 후속 선택의 탐색 예산이 끝났습니다.');
   // Win-first policies search every mandatory own choice. Legacy policies retain
   // their original baseline completion; no partial drafts are committed.
   if(winFirst||expert){
    searchDeadline=Date.now()+Math.max(1,Math.floor((deadline-Date.now())*(efficiency?.65:.75)));
    const a=await search(state,false);if(a.type==='place-initial-structure'||income&&a.type!=='RESOLVE_INCOME')throw new AiDecisionError('engine-error','잘못된 후속 선택');
    actions.push({...a,holdTurn:true});state=advance(state,a);publish(actions);continue;
   }
   const follow=chooseAiDecision(state,{...settings,policyVersion:'baseline-v2',timeoutMs:Math.max(1,deadline-Date.now())});
   const list=follow.command.kind==='placement'?[]:follow.command.kind==='action'?[follow.command.action]:follow.command.actions;
   if(!list.length)throw new AiDecisionError('no-candidates','후속 선택이 없습니다.');
   for(const a of list){if(income&&a.type!=='RESOLVE_INCOME')throw new AiDecisionError('engine-error','잘못된 수입 선택입니다.');actions.push(a);state=advance(state,a);}
  }
  command=income?{kind:'income',actions:actions as Extract<GameAction,{type:'RESOLVE_INCOME'}>[]}:draft?{kind:'draft',actions}:{kind:'action',action:actions[0]};
 }
 if(onCheckpoint)stats.deadline=diagnostic();
 return {playerId:owner,command,analysis:{candidateCount,evaluatedCount,score:stats.roots[0].visits.find(v=>moveKey(v.action)===moveKey(first))?.mean[base.players.findIndex(p=>p.id===owner)]??0,policyVersion:SEARCH_POLICY,exhaustive:false,search:stats}};
 }catch(error){
  // Only an exhausted search budget is recoverable. Rule/model/storage faults stay errors.
  if(!(error instanceof AiDecisionError)||error.code!=='timeout')throw error;
  const result=deadlineResult(checkpoint,'search-timeout');result.analysis.search!.deadline={...diagnostic(),reason:'search-timeout'};return result;
 }
}
