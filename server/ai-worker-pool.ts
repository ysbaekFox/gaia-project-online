import {deadlineResult} from '../src/ai/deadline-decision.ts';
import {ECONOMY_VERSION,ECONOMY_TARGET} from '../src/ai/economy-objective.ts';
import {MAX_AI_CONCURRENCY} from './ai-limits.ts';
import {Worker} from 'node:worker_threads';
import {aiSeatToAct} from '../src/multiplayer/ai-room.ts';
import {AiDecisionError} from '../src/ai/types.ts';
import type {AiDecision} from '../src/ai/baseline.ts';
import type {AiRunner} from './ai-scheduler.ts';
import {createValueClient,loadValueModel} from './value-client.ts';

type Task={id:number;payload:unknown;timeoutMs:number;done:boolean;resolve:(d:AiDecision)=>void;reject:(e:Error)=>void;slot?:Slot;checkpoint?:AiDecision;timer?:ReturnType<typeof setTimeout>};
type Slot={worker:Worker;task?:Task};
/** Warm workers retain loaded engine modules, never room state. Cancellation kills
 * only the affected worker; its replacement is created on the next dispatch. */
export function createAiWorkerPool(size:number,workerUrl=new URL('./ai-worker.ts',import.meta.url)){
 if(!Number.isInteger(size)||size<1||size>MAX_AI_CONCURRENCY)throw new Error(`AI 작업자 풀 크기는 1~${MAX_AI_CONCURRENCY}입니다.`);
 const slots=new Set<Slot>(),queue:Task[]=[];let stopped=false,sequence=0;
 let valueClient:ReturnType<typeof createValueClient>|undefined;
 const models=new Map<string,ReturnType<typeof loadValueModel>>();
 const model=(version:string)=>{if(!models.has(version))models.set(version,loadValueModel(version));return models.get(version)!;};
 const stats={created:0,completed:0,cancelled:0,peakBusy:0};
 function finish(task:Task,error?:Error,decision?:AiDecision,destroy=false){
  if(task.done)return;task.done=true;clearTimeout(task.timer);
  const slot=task.slot;if(slot){slot.task=undefined;if(destroy){slots.delete(slot);void slot.worker.terminate();}}
  if(error)task.reject(error);else{stats.completed++;task.resolve(decision!);}queueMicrotask(pump);
 }
 function make(){
  const worker=new Worker(workerUrl,{workerData:{persistent:true,checkpoints:true},execArgv:['--experimental-strip-types']});
  const slot:Slot={worker};slots.add(slot);stats.created++;
  worker.on('message',m=>{const task=slot.task;if(!task||m.id!==task.id)return;
   if(m.kind==='checkpoint'){task.checkpoint=m.decision;return;}
   if(m.kind==='value'){
    if(m.version!==(task.payload as any).settings.search?.valueModelVersion){finish(task,new Error('고정 모델과 GPU 요청이 다릅니다.'),undefined,true);return;}
    valueClient??=createValueClient();
    void valueClient.predict(m.version,m.vector,m.actions).then(result=>{if(slot.task===task&&!task.done)worker.postMessage({kind:'value-result',requestId:m.requestId,...result});},error=>{if(slot.task===task&&!task.done)worker.postMessage({kind:'value-result',requestId:m.requestId,error:String(error)});});return;
   }
   finish(task,m.ok?undefined:new AiDecisionError(m.code??'engine-error',m.message),m.decision);});
  worker.on('error',error=>{if(slot.task)finish(slot.task,error,undefined,true);else{slots.delete(slot);void worker.terminate();}});
  worker.on('exit',()=>{slots.delete(slot);if(slot.task)finish(slot.task,new Error('AI 작업자가 결과 없이 종료됐습니다.'),undefined,true);});
  return slot;
 }
 function pump(){
  if(stopped)return;
  while(queue.length){
   if(queue[0].done){queue.shift();continue;}
   const slot=[...slots].find(s=>!s.task)??(slots.size<size?make():undefined);if(!slot)return;
   const task=queue.shift()!;slot.task=task;task.slot=slot;stats.peakBusy=Math.max(stats.peakBusy,[...slots].filter(s=>s.task).length);
   task.timer=setTimeout(()=>task.checkpoint
    ?finish(task,undefined,deadlineResult(task.checkpoint,'worker-timeout'),true)
    :finish(task,new AiDecisionError('timeout','AI 작업자 시간 제한에 도달했습니다.'),undefined,true),task.timeoutMs+2000);
   try{slot.worker.postMessage({id:task.id,...task.payload as object});}catch(e){finish(task,e instanceof Error?e:new Error(String(e)),undefined,true);}
  }
 }
 const run:AiRunner=room=>{
  const settings=aiSeatToAct(room)?.ai;if(!settings)throw new Error('현재 AI 선택 차례가 아닙니다.');
  if(settings.search?.valueModelVersion){const meta=model(settings.search.valueModelVersion);if(settings.search.encoderVersion!==meta.encoderVersion||settings.search.strategyVersion!==meta.strategyVersion||settings.search.policyEncoderVersion!==meta.actionEncoderVersion||settings.search.policyMode!==meta.policyMode||(settings.search.valueVersion===ECONOMY_VERSION)!==(meta.target===ECONOMY_TARGET)||(meta.target===ECONOMY_TARGET&&(settings.search.economyWeight??1)!==meta.economyWeight)||(settings.search.valueVersion==='win-first-v1')!==(meta.target==='win-and-final-vp-v1'))throw new AiDecisionError('incompatible-policy','모델 가중치와 고정된 행동 모델 설정이 다릅니다.');}
  const payload=slots.size>=size&&[...slots].every(s=>s.task)?structuredClone({game:room.game,settings}):{game:room.game,settings};
  let task:Task;const promise=new Promise<AiDecision>((resolve,reject)=>{task={id:++sequence,payload,timeoutMs:settings.timeoutMs,done:false,resolve,reject};});
  if(stopped)finish(task!,new Error('AI 작업자 풀이 종료됐습니다.'));else{queue.push(task!);pump();}
  return {promise,cancel:()=>{if(!task!.done){stats.cancelled++;finish(task!,new Error('AI 작업 취소'),undefined,true);}}};
 };
 run.isolatesInput=true;
 return {run,stats,prepareValue:async(version:string)=>{model(version);valueClient??=createValueClient();await valueClient.ready;},valueStats:()=>valueClient?.stats,close:()=>{if(stopped)return;stopped=true;valueClient?.close();for(const task of queue.splice(0))finish(task,new Error('AI 작업자 풀 종료'));for(const slot of [...slots]){if(slot.task)finish(slot.task,new Error('AI 작업자 풀 종료'),undefined,true);else{slots.delete(slot);void slot.worker.terminate();}}}};
}
