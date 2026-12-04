import {horizonCounter} from './ai-horizon-progress.ts';
import {validateFixedSetup,startFixedRoom,fixedTrainingSplit} from './fixed-setup.ts';
import type {FixedSetup} from './fixed-setup.ts';
import {stable,sha} from './ai-store.ts';
import {MAX_AI_CONCURRENCY,MAX_SELF_PLAY_GAMES} from './ai-limits.ts';
import {mkdirSync,writeFileSync,renameSync,appendFileSync,readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {createRoom,startRoom} from '../src/multiplayer/room.ts';
import type {Room} from '../src/multiplayer/room.ts';
import type {AiSettings} from '../src/ai/types.ts';
import {aiMatchExport} from '../src/multiplayer/ai-room.ts';
import {pinAiProfile,assertSameModelSeats} from './ai-profile.ts';
import {createAiScheduler} from './ai-scheduler.ts';
import {createAiWorkerPool} from './ai-worker-pool.ts';
import type {AiRunner} from './ai-scheduler.ts';
import {saveCompletedStates} from './completed-states.ts';
import {workerTiming,progressRates} from './self-play-progress.ts';
import type {BatchProgress} from './self-play-progress.ts';

export interface BatchOptions {sameGeneration?:boolean;fixedSetup?:FixedSetup;games:number;concurrency:number;mode:'base'|'lost-fleet';players:2|3|4;seed:string;out:string;profile:Omit<AiSettings,'seed'>;evaluation?:boolean;progressSeconds?:number;setupSeeds?:string[];opponent?:Omit<AiSettings,'seed'>;evaluationMatch?:{candidate:Omit<AiSettings,'seed'>;setupSeeds:string[]}}
export function validateBatchOptions(options:BatchOptions){
 const {games,concurrency,mode,players,seed,progressSeconds=30}=options;
 if(options.sameGeneration&&(!options.profile.search?.valueModelVersion||options.opponent||options.evaluationMatch))throw new Error('같은 세대 대국은 하나의 모델만 사용합니다.');
 if(options.fixedSetup){validateFixedSetup(options.fixedSetup,mode,players);if(options.setupSeeds||options.evaluationMatch&&(options.evaluationMatch.setupSeeds.length!==1||options.evaluationMatch.setupSeeds[0]!==options.fixedSetup.seed))throw new Error('고정 셋업과 다른 셋업 시드를 혼합할 수 없습니다.');}
 if(!Number.isInteger(games)||games<1||games>MAX_SELF_PLAY_GAMES||!Number.isInteger(concurrency)||concurrency<1||concurrency>MAX_AI_CONCURRENCY||!['base','lost-fleet'].includes(mode)||![2,3,4].includes(players)||!seed)throw new Error('잘못된 자가 대국 실행 설정입니다.');
 if(!Number.isInteger(progressSeconds)||progressSeconds<0||progressSeconds>3600)throw new Error('progress-seconds: 0~3600 정수가 필요합니다.');
 if(options.setupSeeds&&(options.setupSeeds.length!==games||new Set(options.setupSeeds).size!==games||options.setupSeeds.some(s=>!s)))throw new Error('수집 셋업 시드가 올바르지 않습니다.');
 if(options.evaluation&&options.opponent)throw new Error('평가와 수집 상대 설정을 혼합할 수 없습니다.');
 if(options.evaluation&&options.profile.search?.exploration)throw new Error('평가 전용 대국은 확률 탐색을 끈 설정으로 실행하세요.');
 if(options.evaluationMatch&&(!options.evaluation||options.evaluationMatch.candidate.search?.exploration||options.games!==options.evaluationMatch.setupSeeds.length*players||!options.evaluationMatch.setupSeeds.length||options.evaluationMatch.setupSeeds.some(s=>!s)||new Set(options.evaluationMatch.setupSeeds).size!==options.evaluationMatch.setupSeeds.length))throw new Error('평가 셋업별 모든 좌석 교대가 필요합니다.');
}
/** Authoritative rooms and the production worker/scheduler, without a browser or a second engine. */
export async function runSelfPlayBatch(options:BatchOptions,onProgress?:(progress:BatchProgress)=>void,control:{resume?:boolean;signal?:AbortSignal}={}){
 const {games,concurrency,mode,players,seed,out,profile}=options;
 validateBatchOptions(options);control.signal?.throwIfAborted();
 const resuming=!!control.resume&&existsSync(join(out,'config.json'));
 if(resuming&&stable(JSON.parse(readFileSync(join(out,'config.json'),'utf8')))!==stable(options))throw new Error('재개할 배치 설정이 다릅니다.');
 if(resuming&&existsSync(join(out,'report.json')))return JSON.parse(readFileSync(join(out,'report.json'),'utf8'));
 const pool=createAiWorkerPool(concurrency);
 try{for(const version of [profile.search?.valueModelVersion,options.evaluationMatch?.candidate.search?.valueModelVersion,options.opponent?.search?.valueModelVersion])if(version)await pool.prepareValue(version);}catch(e){pool.close();throw e;}
 try{
  mkdirSync(out,{recursive:true});
  // Refuse to overwrite a previous batch, even when the same seed is intentionally reused.
  if(!resuming)writeFileSync(join(out,'config.json'),JSON.stringify(options,null,2),{flag:'wx',mode:0o600});
 }catch(e){pool.close();throw e;}
 const rooms=new Map<string,Room>(),began=new Map<string,number>(),usedIds=new Set<string>(),timing=workerTiming(),results:{id:string;setupSeed:string;status:string;elapsedMs:number;decisions:number;scores?:number[];failure?:unknown;nonGreedySelections:number;sampledSelections:number;actionTypes:Record<string,number>}[]=[];
 const horizons=horizonCounter(),countedDecisions=new Map<string,number>();
 const deadline={decisions:0,fallbacks:0,searchTimeouts:0,workerTimeouts:0,withoutSearchRoots:0,phasesMs:{} as Record<string,number>};
 let issued=0,active=0,peakWorkers=0,completedCount=0,resolveDone:()=>void,rejectDone:(e:unknown)=>void;
 const priorElapsed=resuming&&existsSync(join(out,'progress.json'))?JSON.parse(readFileSync(join(out,'progress.json'),'utf8')).elapsedMs:0;
 const started=performance.now()-priorElapsed,done=new Promise<void>((resolve,reject)=>{resolveDone=resolve;rejectDone=reject;});
 const write=(name:string,data:unknown)=>{const path=join(out,name);writeFileSync(`${path}.tmp`,JSON.stringify(data),{mode:0o600});renameSync(`${path}.tmp`,path);};
 function emit(event:BatchProgress['event'],extra:Pick<BatchProgress,'game'|'error'>={}){
  const elapsedMs=Math.round(performance.now()-started),stats=timing.snapshot(),rounds:Record<string,number>={};
  for(const room of rooms.values()){const round=room.game?.round.phase==='initial-placement'?'setup':room.game?.round.number||'setup';rounds[round]=(rounds[round]??0)+1;}
  const progress:BatchProgress={event,timestamp:new Date().toISOString(),total:games,completed:completedCount,failed:results.length-completedCount,finished:results.length,running:rooms.size,queued:games-issued,elapsedMs,...progressRates(completedCount,results.length,games,elapsedMs),workerDecisions:stats.count,meanWorkerMs:stats.meanMs,rounds,...(horizons.snapshot().decisions?{horizon:horizons.snapshot()}:{}),...extra};
  progress.deadline=structuredClone(deadline);
  appendFileSync(join(out,'progress.jsonl'),JSON.stringify(progress)+'\n',{mode:0o600});write('progress.json',progress);onProgress?.(progress);
 }
 const runner:AiRunner=room=>{
  const start=performance.now(),task=pool.run(room);active++;peakWorkers=Math.max(peakWorkers,active);
  return {promise:task.promise.finally(()=>{active--;timing.add(performance.now()-start);}),cancel:task.cancel};
 };
 runner.isolatesInput=true;
 const scheduler=createAiScheduler({getRoom:id=>rooms.get(id),saveRoom:save,runner,delayMs:0,concurrency});
 function launch(){
  while(issued<games&&rooms.size<concurrency){
   const index=issued++,identitySeed=`${seed}:game:${index}`,setupSeed=options.fixedSetup?.seed??options.evaluationMatch?.setupSeeds[Math.floor(index/players)]??options.setupSeeds?.[index]??identitySeed,hash=createHash('sha256').update(identitySeed).digest('hex');
   // Keep existing seeded room IDs, but never overwrite a room on a short-hash collision.
   let id=hash.slice(0,8);if(usedIds.has(id))id=`${hash}-${index}`;usedIds.add(id);
   if(resuming&&existsSync(join(out,`${id}.room.json`))){const stored=JSON.parse(readFileSync(join(out,`${id}.room.json`),'utf8')) as Room;if(stored.record?.setupSeed!==setupSeed)throw new Error('재개 상태 셋업 불일치');if(options.fixedSetup&&(sha(stored.record!.initialState)!==options.fixedSetup.fingerprint||stored.record!.fixedSetup?.fingerprint!==options.fixedSetup.fingerprint||!options.evaluation&&stored.record!.fixedSetup?.split!==fixedTrainingSplit(index,games)))throw new Error('재개 상태 고정 셋업 불일치');began.set(id,performance.now());save(stored);continue;}
   let room=pinAiProfile(createRoom(id,'자가 대국','batch-owner',mode,players,false,'self-play'),profile);
   room=pinAiProfile(options.fixedSetup?startFixedRoom(room,options.fixedSetup):startRoom(room,'batch-owner',0,setupSeed));
   if(options.fixedSetup&&!options.evaluation)room.record!.fixedSetup!.split=fixedTrainingSplit(index,games);
   if(options.evaluationMatch){
    const candidate=pinAiProfile(room,options.evaluationMatch.candidate);
    room.seats=room.seats!.map((seat,i)=>({...seat,ai:{...(i===index%players?candidate.seats![i].ai!:seat.ai!),seed:`${setupSeed}:${seat.playerId}`}}));
    if(room.seats.some((s,i)=>s.ai?.search?.valueModelVersion!==(i===index%players?options.evaluationMatch!.candidate:profile).search?.valueModelVersion||s.ai?.search?.policyEncoderVersion!==(i===index%players?options.evaluationMatch!.candidate:profile).search?.policyEncoderVersion))throw new Error('평가 좌석 모델 고정 실패');
    room.record!.seats=structuredClone(room.seats);
   }
   if(options.opponent){const old=pinAiProfile(room,options.opponent);room.seats=room.seats!.map((seat,i)=>i===index%players?old.seats![i]:seat);room.record!.seats=structuredClone(room.seats);}
   if(options.evaluation)room.record!.purpose='evaluation';began.set(id,performance.now());save(room);
  }
 }
 function save(room:Room){
  const decisions=room.record?.decisions??[];
  for(const d of decisions.slice(countedDecisions.get(room.id)??0)){
   const search=d.analysis?.search,detail=search?.deadline;
   for(const root of search?.roots??[])if(root.horizonCoverage)horizons.add(root.horizonCoverage);
   if(detail){deadline.decisions++;if(detail.reason)deadline.fallbacks++;if(detail.reason==='search-timeout')deadline.searchTimeouts++;if(detail.reason==='worker-timeout')deadline.workerTimeouts++;if(!search!.roots.length)deadline.withoutSearchRoots++;
    for(const [stage,ms] of Object.entries(detail.phasesMs))deadline.phasesMs[stage]=(deadline.phasesMs[stage]??0)+ms;
   }
  }
  countedDecisions.set(room.id,decisions.length);
  if(options.sameGeneration)assertSameModelSeats(room,profile.search!.valueModelVersion!);
  const completed=room.record?.status==='completed'?aiMatchExport(room):null;
  if(completed)saveCompletedStates(completed,join(out,'states'));
  write(`${room.id}.room.json`,room);rooms.set(room.id,room);
  if(room.record?.status==='completed'||room.ai?.failure){
   if(completed)write(`${room.id}.record.json`,completed);
   const roots=room.record!.decisions.flatMap(d=>d.analysis?.search?.roots??[]),sampled=roots.filter(r=>r.temperature!==undefined);
   const actionTypes:Record<string,number>={};for(const d of room.record!.decisions)for(const a of d.requests)actionTypes[a.type]=(actionTypes[a.type]??0)+1;
   results.push({id:room.id,setupSeed:room.record!.setupSeed,status:room.record!.status,elapsedMs:Math.round(performance.now()-began.get(room.id)!),decisions:room.record!.decisions.length,
    ...(room.record?.status==='completed'?{scores:room.game!.players.map(p=>p.resources.vp)}:{failure:room.ai?.failure}),sampledSelections:sampled.length,
    nonGreedySelections:sampled.filter(r=>{const c=r.visits.find(v=>JSON.stringify(v.action)===JSON.stringify(r.selected));return c&&c.visits<Math.max(...r.visits.map(v=>v.visits));}).length,actionTypes});
   // Let the scheduler finish the current job before retiring the room and starting another.
   if(completed)completedCount++;
   queueMicrotask(()=>{try{rooms.delete(room.id);began.delete(room.id);if(results.length<games)launch();emit(completed?'game-completed':'game-failed',{game:{id:room.id,decisions:room.record!.decisions.length,...(completed?{scores:room.game!.players.map(p=>p.resources.vp)}:{failure:room.ai?.failure})}});if(results.length===games)resolveDone();}catch(e){rejectDone(e);}});
  }else scheduler.notify(room.id);
 }
 const abort=()=>rejectDone(control.signal?.reason??new Error('자가 대국 중단'));control.signal?.addEventListener('abort',abort,{once:true});
 const watchdog=setInterval(()=>{for(const id of rooms.keys()){const error=scheduler.storageError(id);if(error)rejectDone(new Error(error));}},100);
 const progressSeconds=options.progressSeconds??30;
 const progressTimer=progressSeconds?setInterval(()=>{try{emit('progress');}catch(e){rejectDone(e);}},progressSeconds*1000):undefined;
 try{control.signal?.throwIfAborted();launch();emit('started');await done;}catch(e){try{emit('error',{error:String(e)});}catch{/* Preserve the original failure if storage itself failed. */}throw e;}finally{control.signal?.removeEventListener('abort',abort);clearInterval(watchdog);clearInterval(progressTimer);scheduler.stop();pool.close();}
 const wallMs=Math.round(performance.now()-started),stats=timing.snapshot(),completed=completedCount;
 const report={config:options,wallMs,completed,failed:games-completed,peakWorkers,workers:pool.stats,valueBackend:pool.valueStats(),completedGamesPerHour:completed*3600000/Math.max(1,wallMs),
  workerDecisions:stats.count,meanWorkerMs:stats.meanMs,p95WorkerMs:timing.p95(),
  horizon:horizons.snapshot(),deadline,retrievalEnabled:!!profile.search?.datasetVersion,results};
 write('report.json',report);emit('finished');return report;
}
