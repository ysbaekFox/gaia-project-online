import {SCORING_CONVERSION_STRATEGY,TECHNOLOGY_RETURN_STRATEGY,MULTI_FEDERATION_STRATEGY,FEDERATION_BALANCE_STRATEGY,EXPANSION_STRATEGY,FEDERATION_PLANNING_STRATEGY,SETUP_SEARCH_STRATEGY,OPENING_ORDER_STRATEGY,RESOURCE_PLANNING_STRATEGY,ACTION_TIMING_STRATEGY,OPPORTUNITY_STRATEGY,ROUND_HORIZON_STRATEGY,supportedStrategy} from '../src/ai/planning-strategy.ts';
import {ECONOMY_VERSION,ECONOMY_TARGET} from '../src/ai/economy-objective.ts';
import {MAX_AI_CONCURRENCY} from './ai-limits.ts';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {aiRoot,loadDataset,setupGroup} from './ai-store.ts';
import {SEARCH_POLICY} from '../src/ai/experience.ts';
import {defaultSearch} from '../src/ai/search.ts';
import {defaultExploration} from '../src/ai/exploration.ts';
import type {AiSettings} from '../src/ai/types.ts';
import type {Room} from '../src/multiplayer/room.ts';
import {loadValueModel} from './value-client.ts';
export function loadAiProfile():Omit<AiSettings,'seed'> {
 if(process.env.GAIA_AI_POLICY==='baseline-v2')return {policyVersion:'baseline-v2',maxCandidates:160,timeoutMs:15000};
 if(process.env.GAIA_AI_POLICY&&process.env.GAIA_AI_POLICY!==SEARCH_POLICY)throw new Error('지원하지 않는 GAIA_AI_POLICY입니다.');
 const root=aiRoot(),file=join(root,'active.json');let datasetVersion:string|null=null;
 const explore=process.env.GAIA_AI_SELF_PLAY_EXPLORATION??'1';
 if(!['0','1'].includes(explore))throw new Error('GAIA_AI_SELF_PLAY_EXPLORATION은 0 또는 1이어야 합니다.');
 const valueModelVersion=process.env.GAIA_AI_VALUE_MODEL,model=valueModelVersion?loadValueModel(valueModelVersion):undefined;
 const requested=process.env.GAIA_AI_STRATEGY;
 if(requested&&requested!=='none'&&!supportedStrategy(requested))throw new Error('알 수 없는 GAIA_AI_STRATEGY');
 const strategyVersion=requested==='none'?undefined:requested??(model?model.strategyVersion:SCORING_CONVERSION_STRATEGY);
 if(model&&strategyVersion!==model.strategyVersion)throw new Error('모델과 요청한 전략 버전이 다릅니다.');
 if(!strategyVersion&&model?.target!==ECONOMY_TARGET&&model?.target!=='win-and-final-vp-v1'&&existsSync(file)){datasetVersion=JSON.parse(readFileSync(file,'utf8')).version;loadDataset(root,datasetVersion!);}
 return {policyVersion:SEARCH_POLICY,maxCandidates:strategyVersion?80:40,timeoutMs:(strategyVersion===FEDERATION_BALANCE_STRATEGY||strategyVersion===EXPANSION_STRATEGY||strategyVersion===FEDERATION_PLANNING_STRATEGY||strategyVersion===SETUP_SEARCH_STRATEGY||strategyVersion===OPENING_ORDER_STRATEGY||strategyVersion===RESOURCE_PLANNING_STRATEGY||strategyVersion===ACTION_TIMING_STRATEGY||strategyVersion===ROUND_HORIZON_STRATEGY||strategyVersion===OPPORTUNITY_STRATEGY)?60000:15000,search:{...defaultSearch(),...(strategyVersion?{strategyVersion,iterations:(strategyVersion===FEDERATION_BALANCE_STRATEGY||strategyVersion===EXPANSION_STRATEGY||strategyVersion===FEDERATION_PLANNING_STRATEGY||strategyVersion===SETUP_SEARCH_STRATEGY||strategyVersion===OPENING_ORDER_STRATEGY||strategyVersion===RESOURCE_PLANNING_STRATEGY||strategyVersion===ACTION_TIMING_STRATEGY||strategyVersion===ROUND_HORIZON_STRATEGY||strategyVersion===OPPORTUNITY_STRATEGY)?1024:64,depth:(strategyVersion===FEDERATION_BALANCE_STRATEGY||strategyVersion===EXPANSION_STRATEGY||strategyVersion===FEDERATION_PLANNING_STRATEGY||strategyVersion===SETUP_SEARCH_STRATEGY||strategyVersion===OPENING_ORDER_STRATEGY||strategyVersion===RESOURCE_PLANNING_STRATEGY||strategyVersion===ACTION_TIMING_STRATEGY||strategyVersion===ROUND_HORIZON_STRATEGY||strategyVersion===OPPORTUNITY_STRATEGY)?12:4,branching:12,rollout:0}:{}),datasetVersion,...(explore==='1'?{exploration:defaultExploration()}:{}),...(valueModelVersion?{encoderVersion:model.encoderVersion,...(model.target===ECONOMY_TARGET?{valueVersion:ECONOMY_VERSION,economyWeight:model.economyWeight,datasetVersion:null}:{}),...(model.target==='win-and-final-vp-v1'?{valueVersion:'win-first-v1',datasetVersion:null}:{}),valueModelVersion,...(model?.actionEncoderVersion?{policyEncoderVersion:model.actionEncoderVersion,...(model.policyMode?{policyMode:model.policyMode}:{})}:{})}:{})}};
}
export function pinAiProfile(room:Room,profile?:Omit<AiSettings,'seed'>):Room {
 if(!room.ai)return room;
 if(profile){profile=structuredClone(profile);if(room.ai.mode!=='self-play'&&profile.search)delete profile.search.exploration;}
 const seats=room.seats!.map(s=>{
  if(!s.ai)return s;
  const ai=profile?{...structuredClone(profile),seed:s.ai.seed}:structuredClone(s.ai);
  if(room.record&&ai.search)ai.search.setupGroup=setupGroup(room.record.setupSeed,room.mode,room.count);
  return {...s,nickname:profile?.policyVersion===SEARCH_POLICY?`AI ${s.playerId.slice(1)} · 탐색`:s.nickname,ai};
 });
 return {...room,seats,...(room.record?{record:{...room.record,seats:structuredClone(seats)}}:{})};
}
/** Enforce the pinned generation on both live seats and the replay's seat contract. */
export function assertSameModelSeats(room:Room,version:string):void {
 for(const seats of [room.seats,room.record?.seats])if(!seats||seats.length!==room.count||seats.some(s=>s.controller!=='ai'||s.ai?.search?.valueModelVersion!==version))throw new Error('같은 세대 대국에 다른 모델/사람 좌석이 섞였습니다.');
}
/** Runtime scheduling settings do not rewrite any seat's pinned search policy. */
export function loadAiRuntime(env:Record<string,string|undefined>=process.env){
 const integer=(name:string,fallback:number,min:number,max:number)=>{
  const raw=env[name],value=raw===undefined?fallback:Number(raw);
  if(raw?.trim()===''||!Number.isInteger(value)||value<min||value>max)throw new Error(`${name}: ${min}~${max} 정수가 필요합니다.`);
  return value;
 };
 return {aiConcurrency:integer('GAIA_AI_CONCURRENCY',2,1,MAX_AI_CONCURRENCY),aiDelayMs:integer('GAIA_AI_DELAY_MS',1800,0,60000),aiSelfPlayDelayMs:integer('GAIA_AI_SELF_PLAY_DELAY_MS',0,0,60000)};
}
