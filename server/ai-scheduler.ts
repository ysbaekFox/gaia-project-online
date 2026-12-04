import {deadlineResult} from '../src/ai/deadline-decision.ts';
import {MAX_AI_CONCURRENCY} from './ai-limits.ts';
import {Worker} from 'node:worker_threads';
import type {Room} from '../src/multiplayer/room.ts';
import {aiSeatToAct,applyAiDecision,failAiRoom} from '../src/multiplayer/ai-room.ts';
import type {AiDecision} from '../src/ai/baseline.ts';
import {AiDecisionError} from '../src/ai/types.ts';
import {createAiWorkerPool} from './ai-worker-pool.ts';

export type AiRunner=((room:Room)=>{promise:Promise<AiDecision>;cancel:()=>void})&{isolatesInput?:boolean};
export const runAiWorker:AiRunner=room=>{
 const settings=aiSeatToAct(room)!.ai!;
 const worker=new Worker(new URL('./ai-worker.ts',import.meta.url),{workerData:{game:room.game,settings,checkpoints:true},execArgv:['--experimental-strip-types']});
 let rejectJob:(error:Error)=>void,resolveJob:(decision:AiDecision)=>void,checkpoint:AiDecision|undefined,settled=false;
 const promise=new Promise<AiDecision>((resolve,reject)=>{
  rejectJob=reject;resolveJob=resolve;
  worker.on('message',m=>{if(settled)return;if(m.kind==='checkpoint'){checkpoint=m.decision;return;}settled=true;m.ok?resolve(m.decision):reject(new AiDecisionError(m.code,m.message));});
  worker.once('error',e=>{settled=true;reject(e);});
  worker.once('exit',()=>{if(!settled){settled=true;reject(new Error('AI 작업자가 결과 없이 종료됐습니다.'));}});
 });
 const timeout=setTimeout(()=>{settled=true;if(checkpoint)resolveJob(deadlineResult(checkpoint,'worker-timeout'));else rejectJob(new AiDecisionError('timeout','AI 작업자 시간 제한에 도달했습니다.'));void worker.terminate();},settings.timeoutMs+2000);
 void promise.finally(()=>{clearTimeout(timeout);void worker.terminate();}).catch(()=>{});
 return {promise,cancel:()=>{settled=true;rejectJob(new Error('AI 작업 취소'));void worker.terminate();}};
};
type Job={revision:number;ready:boolean;running:boolean;timer?:ReturnType<typeof setTimeout>;cancel?:()=>void};
/** One job per room; bounded global worker count; latest revision wins. */
export function createAiScheduler({getRoom,saveRoom,runner,delayMs=1800,selfPlayDelayMs=delayMs,concurrency=2}:{getRoom:(id:string)=>Room|undefined;saveRoom:(room:Room)=>void;runner?:AiRunner;delayMs?:number;selfPlayDelayMs?:number;concurrency?:number}) {
 if(!Number.isInteger(concurrency)||concurrency<1||concurrency>MAX_AI_CONCURRENCY||[delayMs,selfPlayDelayMs].some(n=>!Number.isFinite(n)||n<0||n>60000))throw new Error('AI 실행 간격 또는 작업자 수가 올바르지 않습니다.');
 const pool=runner?undefined:createAiWorkerPool(concurrency),execute=runner??pool!.run;
 const jobs=new Map<string,Job>(),storageErrors=new Map<string,string>();let running=0,stopped=false;
 function cancel(id:string){const job=jobs.get(id);if(job){jobs.delete(id);clearTimeout(job.timer);job.cancel?.();}}
 function notify(id:string){
  if(stopped)return;
  const room=getRoom(id),seat=room&&aiSeatToAct(room),job=jobs.get(id);
  if(!room||!seat){cancel(id);return;}
  if(job?.revision===room.revision)return;
  cancel(id);storageErrors.delete(id);
  const next:Job={revision:room.revision,ready:false,running:false};jobs.set(id,next);
  next.timer=setTimeout(()=>{next.ready=true;pump();},room.ai!.mode==='self-play'?selfPlayDelayMs:delayMs);
 }
 function pump(){
  if(stopped)return;
  for(const [id,job] of jobs){
   if(running>=concurrency)break;
   if(!job.ready||job.running)continue;
   const room=getRoom(id);if(!room||room.revision!==job.revision||!aiSeatToAct(room)){cancel(id);continue;}
   job.running=true;running++;
   void (async()=>{
    try{
     // Custom runners keep the old isolation contract; postMessage clones the
     // production worker payload, so cloning the entire accumulated record is redundant.
     const task=execute(runner&&!runner.isolatesInput?structuredClone(room):room);job.cancel=task.cancel;const decision=await task.promise;
     if(stopped||jobs.get(id)!==job)return;
     const current=getRoom(id);if(!current||current.revision!==job.revision||!aiSeatToAct(current))return;
     const next=applyAiDecision(current,job.revision,decision);
     // Keep the job registered until persistence succeeds, so save errors stop the room.
     try{saveRoom(next);}catch(e){throw new AiDecisionError('persistence-error',`AI 결과 저장 실패: ${String(e)}`);}
    }catch(e){
     if(stopped||jobs.get(id)!==job)return;
     const current=getRoom(id);if(!current||current.revision!==job.revision)return;
     const code=e instanceof AiDecisionError?e.code:'engine-error';
     try{saveRoom(failAiRoom(current,code,e instanceof Error?e.message:String(e)));}
     catch(storageError){storageErrors.set(id,`AI 결과를 저장하지 못했습니다: ${String(storageError)}`);}
    }finally{
     if(jobs.get(id)===job){jobs.delete(id);if(!storageErrors.has(id))notify(id);}
     running--;pump();
    }
   })();
  }
 }
 return {notify,thinking:(id:string)=>{const room=getRoom(id);return jobs.has(id)&&room?aiSeatToAct(room)?.playerId:undefined;},storageError:(id:string)=>storageErrors.get(id),stop:()=>{stopped=true;for(const id of jobs.keys())cancel(id);pool?.close();}};
}
