import {validateFixedSetup} from './fixed-setup.ts';
import type {FixedSetup} from './fixed-setup.ts';
import {ECONOMY_VERSION,ECONOMY_TARGET} from '../src/ai/economy-objective.ts';
import {WIN_VALUE_VERSION} from '../src/ai/win-objective.ts';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {runSelfPlayBatch} from './self-play.ts';
import {loadValueModel} from './value-client.ts';
import {aiRoot,setupGroup,stable} from './ai-store.ts';
import type {AiSettings} from '../src/ai/types.ts';
import type {BatchProgress} from './self-play-progress.ts';

export function promotionGate(blocks:number[],failed:number,modelCalls:number){
 const mean=blocks.reduce((a,b)=>a+b,0)/Math.max(1,blocks.length);
 const variance=blocks.reduce((a,b)=>a+(b-mean)**2,0)/Math.max(1,blocks.length-1);
 // Conservative one-sided Hoeffding bound across independent setup blocks.
 const lowerBound=blocks.length?Math.max(0,mean-Math.sqrt(Math.log(20)/(2*blocks.length))):0;
 const accepted=blocks.length>=8&&failed===0&&modelCalls>0&&lowerBound>.5;
 return {accepted,setupBlocks:blocks.length,meanPairwiseScore:mean,standardError:Math.sqrt(variance/Math.max(1,blocks.length)),lowerBound95:lowerBound,reason:failed?'failed-games':!modelCalls?'model-not-used':blocks.length<8?'insufficient-independent-setups':lowerBound<=.5?'improvement-not-established':'gate-passed',criterion:'setup-block-hoeffding-95-v1'};
}
/** Compare joint-win indicators, never pairwise rank or VP as a substitute. */
export function winPromotionGate(blocks:number[],failed:number,modelCalls:number){
 const mean=blocks.reduce((a,b)=>a+b,0)/Math.max(1,blocks.length);
 // Per-setup candidate-win minus mean opponent-win lies in [-1,1].
 const lower=blocks.length?mean-Math.sqrt(2*Math.log(20)/blocks.length):-1;
 const accepted=blocks.length>=8&&failed===0&&modelCalls>0&&lower>0;
 return {accepted,setupBlocks:blocks.length,meanWinAdvantage:mean,lowerBound95:lower,reason:failed?'failed-games':!modelCalls?'model-not-used':blocks.length<8?'insufficient-independent-setups':lower<=0?'win-improvement-not-established':'gate-passed',criterion:'joint-win-setup-hoeffding-95-v1'};
}
export function economyPromotionGate(blocks:number[],failed:number,modelCalls:number,meanVP:number,opponentMeanVP:number){
 const gate=winPromotionGate(blocks,failed,modelCalls);
 const scoreNonRegression=Number.isFinite(meanVP)&&Number.isFinite(opponentMeanVP)&&meanVP>=opponentMeanVP;
 if(gate.accepted&&!scoreNonRegression){gate.accepted=false;gate.reason='mean-score-regression';}
 return {...gate,scoreNonRegression,criterion:gate.criterion+'-score-nonregression'};
}
export async function runArena(o:{fixedSetup?:FixedSetup;candidate:Omit<AiSettings,'seed'>;incumbent:Omit<AiSettings,'seed'>;seeds:string[];mode:'base'|'lost-fleet';players:2|3|4;concurrency:number;out:string;seed:string},log?:(p:BatchProgress)=>void,control:{resume?:boolean;signal?:AbortSignal}={}){
 if(o.fixedSetup){validateFixedSetup(o.fixedSetup,o.mode,o.players);if(o.seeds.length!==1||o.seeds[0]!==o.fixedSetup.seed)throw new Error('고정 셋업 비교에는 같은 셋업 1개가 필요합니다.');}
 if(!o.candidate.search?.valueModelVersion)throw new Error('평가할 후보 모델이 없습니다.');
 if(o.candidate.search.valueModelVersion===o.incumbent.search?.valueModelVersion)throw new Error('후보와 기준 모델이 동일합니다.');
 const budget=(p:Omit<AiSettings,'seed'>)=>({candidates:p.maxCandidates,timeout:p.timeoutMs,iterations:p.search?.iterations,depth:p.search?.depth,branching:p.search?.branching,rollout:p.search?.rollout});
 for(const p of [o.candidate,o.incumbent])if(p.search?.valueModelVersion){const m=loadValueModel(p.search.valueModelVersion);if(p.search.encoderVersion!==m.encoderVersion||p.search.strategyVersion!==m.strategyVersion||(p.search.valueVersion===WIN_VALUE_VERSION)!==(m.target==='win-and-final-vp-v1')||(p.search.valueVersion===ECONOMY_VERSION)!==(m.target===ECONOMY_TARGET)||(m.target===ECONOMY_TARGET&&(p.search.economyWeight??1)!==m.economyWeight)||m.actionEncoderVersion!==p.search.policyEncoderVersion||m.policyMode!==p.search.policyMode)throw new Error('모델과 평가 정책 설정이 다릅니다.');}
 if(stable(budget(o.candidate))!==stable(budget(o.incumbent)))throw new Error('후보와 기준 정책의 탐색 예산이 다릅니다.');
 // Exclude every source setup, including supervised validation, from gameplay evaluation.
 for(const version of [o.candidate.search.valueModelVersion,o.incumbent.search?.valueModelVersion])if(version){
  const model=loadValueModel(version);if(model.format!=='gaia-policy-value-model')throw new Error('정책·가치 모델이 필요합니다.');
  if(o.fixedSetup){if(model.fixedSetupFingerprint!==o.fixedSetup.fingerprint)throw new Error('고정 셋업 평가 모델 불일치');continue;}
  if(model.fixedSetupFingerprint)throw new Error('고정 셋업 모델은 진단 평가 모드로 비교하세요.');
  if(['win-and-final-vp-v1',ECONOMY_TARGET].includes(model.target)){if(o.seeds.some(seed=>model.seenSetupGroups.includes(setupGroup(seed,o.mode,o.players))))throw new Error('학습/검증 셋업을 평가 대국에 재사용할 수 없습니다.');continue;}
  const dataset=JSON.parse(readFileSync(join(aiRoot(),'policy-datasets',model.datasetVersion,'manifest.json'),'utf8'));
  const seen=new Set(dataset.records.map((r:any)=>r.setupGroup));
  if(o.seeds.some(seed=>seen.has(setupGroup(seed,o.mode,o.players))))throw new Error('학습/검증 셋업을 평가 대국에 재사용할 수 없습니다.');
 }
 const batch=await runSelfPlayBatch({...(o.fixedSetup?{fixedSetup:o.fixedSetup}:{}),games:o.seeds.length*o.players,concurrency:o.concurrency,mode:o.mode,players:o.players,seed:o.seed,out:o.out,profile:o.incumbent,evaluation:true,evaluationMatch:{candidate:o.candidate,setupSeeds:o.seeds},progressSeconds:30},log,control);
 const games:any[]=[],blocks:number[]=[];let modelCalls=0;
 for(const result of batch.results){
  const room=JSON.parse(readFileSync(join(o.out,`${result.id}.room.json`),'utf8'));
  const seat=room.seats.find((s:any)=>s.ai?.search?.valueModelVersion===o.candidate.search!.valueModelVersion);
  if(!seat)throw new Error('후보 좌석을 확인할 수 없습니다.');
  modelCalls+=room.record.decisions.filter((d:any)=>d.playerId===seat.playerId).reduce((n:number,d:any)=>n+(d.analysis?.search?.valueModel?.policyCalls??0),0);
  if(result.status!=='completed'){games.push({id:result.id,setupSeed:result.setupSeed,status:result.status,failure:result.failure});continue;}
  const players=room.game.players,own=players.find((p:any)=>p.id===seat.playerId),opponents=players.filter((p:any)=>p.id!==seat.playerId),vp=own.resources.vp;
  const pairwise=opponents.reduce((n:number,p:any)=>n+(vp>p.resources.vp?1:vp===p.resources.vp?.5:0),0)/opponents.length;
  const rank=1+opponents.filter((p:any)=>p.resources.vp>vp).length,win=rank===1?1/players.filter((p:any)=>p.resources.vp===vp).length:0;
  const best=Math.max(...players.map((p:any)=>p.resources.vp)),jointWin=Number(vp===best),opponentWins=opponents.reduce((n:number,p:any)=>n+Number(p.resources.vp===best),0)/opponents.length;
  games.push({id:result.id,setupSeed:result.setupSeed,status:'completed',playerId:seat.playerId,faction:own.factionId,vp,opponentMeanVP:opponents.reduce((n:number,p:any)=>n+p.resources.vp,0)/opponents.length,pairwise,rank,win,jointWin,reached150:vp>=150,scoreMargin:vp-Math.max(...opponents.map((p:any)=>p.resources.vp)),winAdvantage:jointWin-opponentWins});
 }
 for(const seed of o.seeds){const group=games.filter(g=>g.setupSeed===seed&&g.status==='completed');if(group.length===o.players)blocks.push(group.reduce((n,g)=>n+([WIN_VALUE_VERSION,ECONOMY_VERSION].includes(o.candidate.search?.valueVersion??'')?g.winAdvantage:g.pairwise),0)/o.players);}
 const complete=games.filter(g=>g.status==='completed'),mean=(key:string)=>complete.reduce((n,g)=>n+g[key],0)/Math.max(1,complete.length);
 const winners=complete.filter(g=>g.jointWin);
 const scoreMetrics={reached150Rate:complete.filter(g=>g.reached150).length/Math.max(1,complete.length),winnerMeanVP:winners.length?winners.reduce((n,g)=>n+g.vp,0)/winners.length:null,winnerReached150Rate:winners.length?winners.filter(g=>g.reached150).length/winners.length:null,maxVP:complete.length?Math.max(...complete.map(g=>g.vp)):null,meanScoreMargin:mean('scoreMargin')};
 const gate=o.candidate.search?.valueVersion===ECONOMY_VERSION?economyPromotionGate(blocks,batch.failed,modelCalls,mean('vp'),mean('opponentMeanVP')):(o.candidate.search?.valueVersion===WIN_VALUE_VERSION?winPromotionGate:promotionGate)(blocks,batch.failed,modelCalls);
 if(o.fixedSetup){gate.accepted=false;gate.reason='fixed-setup-diagnostic-only';}
 const result={...(o.fixedSetup?{fixedSetupFingerprint:o.fixedSetup.fingerprint,scope:'training-setup-diagnostic',independentSetupBlocks:0}:{}),...scoreMetrics,format:'gaia-policy-arena',candidate:o.candidate,incumbent:o.incumbent,seeds:o.seeds,completed:batch.completed,failed:batch.failed,meanVP:mean('vp'),opponentMeanVP:mean('opponentMeanVP'),meanRank:mean('rank'),winShare:mean('win'),jointWinRate:mean('jointWin'),policyCalls:modelCalls,gate,games,wallMs:batch.wallMs};
 writeFileSync(join(o.out,'arena.json'),JSON.stringify(result,null,2)+'\n');return result;
}
