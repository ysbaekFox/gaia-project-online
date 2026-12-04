import type {supportedSelection} from './selection-support.ts';
import type {SetupHorizonSample,SetupCoverage} from './setup-horizon.ts';
import type {HorizonSample,HorizonCoverage} from './round-horizon.ts';
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {InitialPlacementAction} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import type {snapshotVersions} from '../game/compatibility.ts';
import type {Candidate,CandidateReport} from './candidates.ts';
export const BASELINE_VERSION='baseline-v2';
export const SUPPORTED_POLICIES=['baseline-v1',BASELINE_VERSION,'mcts-retrieval-v1'];
export interface ExplorationSettings {version:'self-play-exploration-v1';candidateFraction:number;earlyTemperature:number;lateTemperature:number;coolingRound:number}
export interface AiSettings {policyVersion:string;seed:string;maxCandidates:number;timeoutMs:number;
 search?:{frontier?:{version:string;resumes:number;completed:number;partial:number;federationCandidates:Record<string,number>;federations:Record<string,number>;advancedTechnologies:Record<string,string[]>};iterations:number;depth:number;rollout:number;branching:number;encoderVersion:string;valueVersion:string;datasetVersion:string|null;setupGroup?:string;exploration?:ExplorationSettings;valueModelVersion?:string;policyEncoderVersion?:string;policyMode?:string;economyWeight?:number;strategyVersion?:string};
}
export interface Seat {playerId:string;controller:'human'|'ai';nickname:string;ai?:AiSettings}
export interface AiFailure {code:'timeout'|'no-candidates'|'execution-limit'|'repeated-state'|'engine-error'|'incompatible-policy'|'persistence-error';message:string;revision:number}
export interface AiControl {mode:'opponents'|'self-play';paused:boolean;failure?:AiFailure;recentPositions?:string[]}
export interface DecisionSummary {
 candidateCount:number;evaluatedCount:number;score:number;policyVersion:string;exhaustive:false;
 observation?:{version:string;perspective:string;fingerprint:string};
 initialPlacement?:{actions:InitialPlacementAction[];selected:InitialPlacementAction;exhaustive:true};
 candidateBatches?:{report:CandidateReport;candidates:Candidate[];selected:GameAction}[];
 search?:{frontier?:{version:string;resumes:number;completed:number;partial:number;federationCandidates:Record<string,number>;federations:Record<string,number>;advancedTechnologies:Record<string,string[]>};iterations:number;nodes:number;depth:number;potentialVersion?:string;duplicateSuccessors?:number;continuationRequests?:number;ownActionContinuations?:number;completedActionDepth?:number;omittedActionTypes?:string[];economyWeight?:number;strategyVersion?:string;budgetLimited:boolean;valueVersion:string;encoderVersion:string;datasetVersion:string|null;
  fullStrategyEvaluations?:number;screenedEvaluations?:number;
  choiceComparisons?:number;
  choicePlanningVersion?:'technology-research-use-v1'|'shared-tactical-state-v2'|'setup-booster-costs-v3';
  deadline?:{version:'complete-command-v1';reason?:'search-timeout'|'worker-timeout';preparationMs:number;stage:string;phasesMs:Record<string,number>};
  valueModel?:{version:string;calls:number;device:string|null;policyEncoderVersion?:string;policyMode?:string;policyCalls?:number};
  exploration?:{settings:ExplorationSettings;seed:string};
  policyTargetVersion?:'search-evidence-prior-v1';filteredOpeningActions?:number;filteredUnplannedFreeActions?:number;freeActionPlans?:{reason:string;actions:GameAction[];evidence?:Record<string,number>}[];filteredEarlyChargeDeclines?:number;filteredTokenPurchases?:number;
  roots:{playerId:string;selectionSupport?:ReturnType<typeof supportedSelection>['audit'];setupCoverage?:SetupCoverage;horizonCoverage?:HorizonCoverage;stateFingerprint?:string;visits:{action:RecordedAction;visits:number;horizon?:HorizonSample[];setupHorizon?:SetupHorizonSample[];mean:number[];meanVP?:number[];prior:number;probability?:number;policyWeight?:number;guidance?:{score:number;reasons:Record<string,number>;opening:string}}[];selected:RecordedAction;temperature?:number;randomCandidates?:RecordedAction[]}[];
  retrieval:{status:'used'|'no-matches'|'disabled'|'failed';reason?:string;received:number;accepted:number;rejectedActions:number;priorApplications:number;valueApplications:number;recordIds:string[]};fallback?:'baseline-v2'};
}
export interface MatchRecord {
 format:'gaia-ai-room-record';schemaVersion:1;source:'human-ai'|'self-play';setupSeed:string;
 purpose?:'evaluation';
 fixedSetup?:{fingerprint:string;split?:'train'|'evaluation'};
 versions:ReturnType<typeof snapshotVersions>;initialState:GameState;seats:Seat[];
 decisions:{revision:number;playerId:string;controller:'human'|'ai';requests:RecordedAction[];analysis?:DecisionSummary}[];
 status:'playing'|'paused'|'failed'|'completed';
 completionVerification?:'replayed-identical-state';
 events?:{revision:number;type:'pause'|'resume'|'failure';message?:string;code?:AiFailure['code']}[];
 outcome?:{playerId:string;vp:number;rank:number}[];
}
export class AiDecisionError extends Error {
 code:AiFailure['code'];
 constructor(code:AiFailure['code'],message:string){super(message);this.name='AiDecisionError';this.code=code;}
}
