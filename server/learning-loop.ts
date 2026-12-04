import {SCORING_CONVERSION_STRATEGY,TECHNOLOGY_RETURN_STRATEGY,MULTI_FEDERATION_STRATEGY,FEDERATION_BALANCE_STRATEGY,supportedStrategy} from '../src/ai/planning-strategy.ts';
import {encodingContract} from '../src/ai/model-encoding.ts';
import {STRUCTURED_ENCODER} from '../src/ai/structured-encoding.ts';
import {loadOrCreateFixedSetup} from './fixed-setup.ts';
import {ECONOMY_VERSION,ECONOMY_TARGET} from '../src/ai/economy-objective.ts';
import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,appendFileSync,unlinkSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {runSelfPlayBatch} from './self-play.ts';
import {SAME_GENERATION,runGenerationEvaluation} from './generation-evaluation.ts';
import {buildWinDataset,winSplit} from './win-dataset.ts';
import {aiRoot,stable,setupGroup,sha} from './ai-store.ts';
import {loadValueModel,valuePython,valueScript,valueEnvironment} from './value-client.ts';
import {defaultSearch} from '../src/ai/search.ts';
import {defaultExploration} from '../src/ai/exploration.ts';
import {snapshotVersions} from '../src/game/compatibility.ts';
import {WIN_TARGET,WIN_VALUE_VERSION} from '../src/ai/win-objective.ts';
import {formatBatchProgress} from './self-play-progress.ts';
import type {AiSettings} from '../src/ai/types.ts';
export interface LearningConfig {humanSource?:string;humanFraction?:number;matchProtocol?:string;encoderVersion?:string;fixedSetupSeed?:string;seed:string;mode:'base'|'lost-fleet';players:2|3|4;cycles:number;games:number;concurrency:number;iterations:number;depth:number;branching:number;maxCandidates:number;timeoutMs:number;samplesPerGame:number;epochs:number;replayCycles:number;evalSetups:number;device:'cpu'|'mps'|'cuda';initialModel?:string;objective?:string;economyWeight?:number;strategyVersion?:string}
export const defaultLearning:LearningConfig={matchProtocol:SAME_GENERATION,encoderVersion:STRUCTURED_ENCODER,seed:'learning-01',mode:'lost-fleet',players:4,cycles:10,games:8,concurrency:4,iterations:1024,depth:12,branching:12,maxCandidates:80,timeoutMs:60000,samplesPerGame:64,epochs:5,replayCycles:8,evalSetups:2,device:'cpu',objective:ECONOMY_VERSION,economyWeight:1,strategyVersion:SCORING_CONVERSION_STRATEGY};
export function validateLearning(c:LearningConfig){
 if(c.matchProtocol!==SAME_GENERATION)throw new Error('이전 상대 혼합 방식의 실행은 재개하지 않습니다. 새 --out 경로에서 같은 세대 학습을 시작하세요.');
 if(c.humanSource!==undefined&&(typeof c.humanSource!=='string'||!c.humanSource.trim()))throw new Error('사람 대국 경로가 올바르지 않습니다.');
 if(c.humanFraction!==undefined&&(!c.humanSource||!Number.isFinite(c.humanFraction)||c.humanFraction<=0||c.humanFraction>=1))throw new Error('human-fraction은 human-source와 함께 0~1 사이로 지정하세요.');
 encodingContract(c.encoderVersion);
 if(c.fixedSetupSeed!==undefined&&(typeof c.fixedSetupSeed!=='string'||!c.fixedSetupSeed.trim()||c.evalSetups!==1))throw new Error('고정 셋업 시드와 --eval-setups 1이 필요합니다.');
 if(c.strategyVersion!==undefined&&!supportedStrategy(c.strategyVersion))throw new Error('알 수 없는 전략 버전');
 if(![WIN_VALUE_VERSION,ECONOMY_VERSION].includes(c.objective??WIN_VALUE_VERSION)||![0,1].includes(c.economyWeight??1))throw new Error('학습 목표/경제 평가 설정이 다릅니다.');
 for(const [key,min,max] of [['cycles',1,10000],['games',2,128],['concurrency',1,32],['iterations',1,4096],['depth',1,32],['branching',2,64],['maxCandidates',2,1000],['timeoutMs',1000,120000],['samplesPerGame',1,1024],['epochs',1,1000],['replayCycles',1,10],['evalSetups',1,128]] as const)if(!Number.isInteger(c[key])||c[key]<min||c[key]>max)throw new Error(`${key}: ${min}~${max}`);
 if((c.objective??WIN_VALUE_VERSION)!==ECONOMY_VERSION&&c.economyWeight===0)throw new Error('경제 평가 끄기는 win-score-economy-v1에서만 지원합니다.');
 if(c.initialModel&&!/^[a-f0-9]{64}$/.test(c.initialModel))throw new Error('잘못된 초기 모델 버전');
 if(!c.seed||!['base','lost-fleet'].includes(c.mode)||![2,3,4].includes(c.players)||!['cpu','mps','cuda'].includes(c.device))throw new Error('잘못된 학습 설정');
}
export function learningProfile(c:LearningConfig,version:string|null,explore=false):Omit<AiSettings,'seed'>{
 const model=version?loadValueModel(version):null;
 if(model&&model.encoderVersion!==encodingContract(c.encoderVersion).encoderVersion)throw new Error('모델과 입력 버전이 다릅니다. 새 실행을 사용하세요.');
 if(model&&model.strategyVersion!==c.strategyVersion)throw new Error('모델과 학습 전략 버전이 다릅니다. 새 실행을 사용하세요.');
 if(model&&(model.target!==(c.objective===ECONOMY_VERSION?ECONOMY_TARGET:WIN_TARGET)||(c.objective===ECONOMY_VERSION&&model.economyWeight!==(c.economyWeight??1))))throw new Error('승리 우선 모델이 필요합니다.');
 return {policyVersion:'mcts-retrieval-v1',maxCandidates:c.maxCandidates,timeoutMs:c.timeoutMs,search:{...defaultSearch(),iterations:c.iterations,depth:c.depth,rollout:0,branching:c.branching,...(model?{encoderVersion:model.encoderVersion,...(c.strategyVersion?{strategyVersion:c.strategyVersion}:{}),valueVersion:c.objective??WIN_VALUE_VERSION,...(c.objective===ECONOMY_VERSION?{economyWeight:c.economyWeight??1}:{}),valueModelVersion:version!,policyEncoderVersion:model.actionEncoderVersion,policyMode:model.policyMode}:{}),...(explore?{exploration:defaultExploration()}:{} )}};
}
/** Recent half plus reproducible historical sampling; original games remain immutable. */
export function replayCycleNumbers(c:LearningConfig,cycle:number){
 const count=Math.min(c.replayCycles,cycle);
 if(c.objective!==ECONOMY_VERSION)return Array.from({length:count},(_,i)=>cycle-i);
 const recent=Math.ceil(count/2),result=Array.from({length:recent},(_,i)=>cycle-i);
 const older=Array.from({length:cycle-recent},(_,i)=>i+1).sort((a,b)=>sha({seed:c.seed,cycle,a}).localeCompare(sha({seed:c.seed,cycle,a:b})));
 return [...result,...older.slice(0,count-recent)];
}
export function collectionSeeds(c:LearningConfig,cycle:number){
 const seeds:string[]=[];for(let i=0;seeds.length<c.games;i++){const s=`${c.seed}:learn:${cycle}:setup:${i}`;const split=seeds.length===c.games-1||seeds.length%5===4?'evaluation':'train';if(winSplit(setupGroup(s,c.mode,c.players))===split)seeds.push(s);}
 return seeds;
}
export function pythonModel(args:string[],signal?:AbortSignal){
 signal?.throwIfAborted();return new Promise<any>((resolve,reject)=>{
  const child=spawn(valuePython(),[valueScript,...args],{env:valueEnvironment(),stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  const abort=()=>child.kill('SIGTERM');signal?.addEventListener('abort',abort,{once:true});
  child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);child.on('error',reject);
  child.on('close',code=>{signal?.removeEventListener('abort',abort);if(signal?.aborted){reject(signal.reason);return;}if(code!==0){reject(new Error(stderr||stdout||`Python exit ${code}`));return;}try{resolve(JSON.parse(stdout.trim().split('\n').at(-1)!));}catch(e){reject(e);}});
 });
}
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
export function atomicJson(p:string,x:unknown){writeFileSync(p+'.tmp',JSON.stringify(x,null,2)+'\n');renameSync(p+'.tmp',p);}
/** Learner advances after valid training; every seat uses the current generation. */
export async function runLearning(c:LearningConfig,out:string,control:{resume?:boolean;signal?:AbortSignal;maxCyclesPerRun?:number}={},log:(line:string)=>void=console.log){
 validateLearning(c);out=resolve(out);process.env.GAIA_AI_DEVICE=c.device;control.signal?.throwIfAborted();
 await pythonModel(['check','--device',c.device],control.signal);
 mkdirSync(out,{recursive:true});const lock=join(out,'run.lock');
 if(existsSync(lock)){const pid=read(lock).pid;let live=true;try{process.kill(pid,0);}catch(e){if((e as NodeJS.ErrnoException).code==='ESRCH')live=false;}if(live)throw new Error(`학습 프로세스 ${pid}가 실행 중입니다.`);if(!control.resume)throw new Error('--resume으로 중단된 실행을 재개하세요.');unlinkSync(lock);}
 writeFileSync(lock,JSON.stringify({pid:process.pid}),{flag:'wx'});
 let checkpoint:any;
 const event=(stage:string,details:object={})=>{const line=JSON.stringify({at:new Date().toISOString(),stage,...details});appendFileSync(join(out,'progress.jsonl'),line+'\n');log(line);};
 try{
  const configFile=join(out,'config.json'),contract={format:'gaia-continuous-learning',schemaVersion:1,target:c.objective===ECONOMY_VERSION?ECONOMY_TARGET:WIN_TARGET,versions:snapshotVersions(),options:c};
  if(existsSync(configFile)){if(!control.resume||stable(read(configFile))!==stable(contract))throw new Error('기존 학습 설정/엔진과 다릅니다. --resume은 같은 설정에서만 가능합니다.');}else{if(control.resume)throw new Error('재개할 설정이 없습니다.');atomicJson(configFile,contract);}
  const fixed=c.fixedSetupSeed?loadOrCreateFixedSetup(join(out,'fixed-setup.json'),c.fixedSetupSeed,c.mode,c.players,!!control.resume):undefined;
  if(fixed)event('fixed-setup',{seed:fixed.seed,fingerprint:fixed.fingerprint,file:join(out,'fixed-setup.json'),validationScope:'same-setup-held-out-trajectories'});
  const fixedArgs=['--encoder-version',encodingContract(c.encoderVersion).encoderVersion,...(fixed?['--fixed-setup-fingerprint',fixed.fingerprint]:[])];
  const cp=join(out,'checkpoint.json');checkpoint=existsSync(cp)?read(cp):{completedCycles:0,learner:null,champion:null,models:[],cycles:[]};
  const save=()=>atomicJson(cp,checkpoint);
  atomicJson(join(out,'versions.json'),snapshotVersions());
  if(!checkpoint.learner&&c.initialModel){learningProfile(c,c.initialModel);if(loadValueModel(c.initialModel).fixedSetupFingerprint!==fixed?.fingerprint)throw new Error('초기 모델의 고정 셋업 실험 지문이 다릅니다.');checkpoint.learner=c.initialModel;checkpoint.models=[c.initialModel];save();}
  if(!checkpoint.learner){event('initializing');const m=await pythonModel(['init-win','--device',c.device,'--models',join(aiRoot(),'models'),'--versions',join(out,'versions.json'),'--seed','1','--reward-version',c.objective??WIN_VALUE_VERSION,'--economy-weight',String(c.economyWeight??1),'--strategy-version',c.strategyVersion??'none',...fixedArgs],control.signal);checkpoint.learner=m.version;checkpoint.models=[m.version];save();}
  for(const v of checkpoint.models)if(loadValueModel(v).fixedSetupFingerprint!==fixed?.fingerprint)throw new Error('모델의 고정 셋업 실험 지문이 다릅니다. 새 실행을 사용하세요.');
  let ran=0;
  for(let cycle=checkpoint.completedCycles+1;cycle<=c.cycles;cycle++){
   control.signal?.throwIfAborted();if(ran>=(control.maxCyclesPerRun??Infinity))break;
   const dir=join(out,`cycle-${cycle}`);mkdirSync(dir,{recursive:true});
   if(!checkpoint.current){checkpoint.current={cycle,sourceModel:checkpoint.learner,matchProtocol:SAME_GENERATION};save();}
   const current=checkpoint.current;if(current.cycle!==cycle||current.matchProtocol!==SAME_GENERATION||current.opponent||current.incumbent)throw new Error('같은 세대 체크포인트가 아닙니다. 새 실행을 사용하세요.');
   event('collection',{cycle,learner:current.sourceModel,matchProtocol:SAME_GENERATION,seatModel:current.sourceModel});
   const batch=await runSelfPlayBatch({sameGeneration:true,games:c.games,concurrency:c.concurrency,mode:c.mode,players:c.players,seed:`${c.seed}:learn:${cycle}`,...(fixed?{fixedSetup:fixed}:{setupSeeds:collectionSeeds(c,cycle)}),out:join(dir,'self-play'),profile:learningProfile(c,current.sourceModel,true)},p=>log(formatBatchProgress(p)),{resume:true,signal:control.signal});
   const collectionScores=batch.results.filter((r:{status:string})=>r.status==='completed').flatMap((r:{scores?:number[]})=>r.scores??[]) as number[];
   const collectionStats={playerResults:collectionScores.length,maxVP:collectionScores.length?Math.max(...collectionScores):null,meanVP:collectionScores.length?collectionScores.reduce((a,b)=>a+b,0)/collectionScores.length:null,reached150Rate:collectionScores.length?collectionScores.filter(v=>v>=150).length/collectionScores.length:null};
   event('collection-finished',{cycle,completed:batch.completed,failed:batch.failed,scores:collectionStats});control.signal?.throwIfAborted();
   const datasetFile=join(dir,'dataset.json');let dataset;
   if(existsSync(datasetFile))dataset=read(datasetFile);else{
    const sources=replayCycleNumbers(c,cycle).map(n=>join(out,`cycle-${n}`,'self-play'));
    const humanDirectory=c.humanSource?join(resolve(c.humanSource),fixed?.fingerprint??'general'):undefined;
    const humanSources=humanDirectory&&existsSync(humanDirectory)&&readdirSync(humanDirectory).some(f=>f.endsWith('.record.json'))?[humanDirectory]:[];
    dataset=buildWinDataset({encoderVersion:c.encoderVersion,sources,humanSources,humanFraction:c.humanFraction,samplesPerGame:c.samplesPerGame,seed:`${c.seed}:${cycle}`,signal:control.signal,objective:c.objective,economyWeight:c.economyWeight,strategyVersion:c.strategyVersion,fixedSetupFingerprint:fixed?.fingerprint});atomicJson(datasetFile,dataset);
   }
   event('training',{cycle,dataset:dataset.version,rows:dataset.rows,humanLearning:dataset.humanLearning??null,parent:current.sourceModel});
   const modelFile=join(dir,'model.json');let trained;
   if(existsSync(modelFile))trained=read(modelFile);else{
    trained=await pythonModel(['train-win','--device',c.device,'--dataset',join(aiRoot(),'policy-datasets',dataset.version),'--models',join(aiRoot(),'models'),'--parent',current.sourceModel,'--epochs',String(c.epochs),'--batch-size','32','--seed',String(cycle),'--reward-version',c.objective??WIN_VALUE_VERSION,'--economy-weight',String(c.economyWeight??1),'--strategy-version',c.strategyVersion??'none',...fixedArgs],control.signal);atomicJson(modelFile,trained);
   }
   const meta=loadValueModel(trained.version);if(meta.parentVersion!==current.sourceModel||meta.datasetVersion!==dataset.version)throw new Error('모델의 부모/데이터셋 불일치');
   checkpoint.learner=trained.version;if(!checkpoint.models.includes(trained.version))checkpoint.models.push(trained.version);save();
   event('learner-updated',{cycle,model:trained.version,parent:current.sourceModel,metrics:trained.metrics,selection:trained.selection});
   event('evaluation',{cycle,model:trained.version,matchProtocol:SAME_GENERATION,seatModel:trained.version});
   const evaluation=await runGenerationEvaluation({profile:learningProfile(c,trained.version),...(fixed?{fixedSetup:fixed}:{}),setups:c.evalSetups,mode:c.mode,players:c.players,concurrency:c.concurrency,out:join(dir,'evaluation'),seed:c.seed},p=>log(formatBatchProgress(p)),{resume:true,signal:control.signal});
   checkpoint.cycles.push({evaluationScope:evaluation.scope,matchProtocol:SAME_GENERATION,...(fixed?{fixedSetupFingerprint:fixed.fingerprint}:{}),cycle,sourceModel:current.sourceModel,learner:trained.version,champion:checkpoint.champion,
    gate:evaluation.gate,jointWinRate:null,meanVP:evaluation.meanVP,reached150Rate:evaluation.reached150Rate,winnerMeanVP:evaluation.winnerMeanVP,winnerReached150Rate:evaluation.winnerReached150Rate,maxVP:evaluation.maxVP,
    meanTechnologies:evaluation.meanTechnologies,meanAdvancedTechnologies:evaluation.meanAdvancedTechnologies,meanResearchLevels:evaluation.meanResearchLevels,meanFederations:evaluation.meanFederations,passivePower:evaluation.passivePower,
    completed:evaluation.completed,failed:evaluation.failed,collectionFailed:batch.failed,collectionScores:collectionStats});
   checkpoint.completedCycles=cycle;delete checkpoint.current;save();ran++;
   atomicJson(join(out,'champion.json'),{modelVersion:checkpoint.champion,globalActivation:false});atomicJson(join(out,'report.json'),{options:c,...checkpoint,globalActivation:false});
   event('cycle-finished',checkpoint.cycles.at(-1));
  }
  atomicJson(join(out,'champion.json'),{modelVersion:checkpoint.champion,globalActivation:false});
  atomicJson(join(out,'report.json'),{options:c,...checkpoint,globalActivation:false});
  const stage=checkpoint.completedCycles===c.cycles?'finished':'checkpointed';event(stage,{completedCycles:checkpoint.completedCycles,learner:checkpoint.learner,champion:checkpoint.champion,globalActivation:false});atomicJson(join(out,'status.json'),{stage,completedCycles:checkpoint.completedCycles});return checkpoint;
 }catch(e){const stage=control.signal?.aborted?'interrupted':'error';event(stage,{message:String(e),completedCycles:checkpoint?.completedCycles??0});atomicJson(join(out,'status.json'),{stage,message:String(e),completedCycles:checkpoint?.completedCycles??0});throw e;}finally{unlinkSync(lock);}
}
