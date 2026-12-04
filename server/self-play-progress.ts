import type {HorizonProgress} from './ai-horizon-progress.ts';
export interface BatchProgress {
 event:'started'|'progress'|'game-completed'|'game-failed'|'finished'|'error';
 timestamp:string;total:number;completed:number;failed:number;finished:number;
 running:number;queued:number;elapsedMs:number;completedGamesPerHour:number;
 etaMs:number|null;workerDecisions:number;meanWorkerMs:number;
 deadline?:{decisions:number;fallbacks:number;searchTimeouts:number;workerTimeouts:number;withoutSearchRoots:number;phasesMs:Record<string,number>};
 horizon?:HorizonProgress;rounds:Record<string,number>;game?:{id:string;decisions:number;scores?:number[];failure?:unknown};error?:string;
}
/** Integer-ms histogram avoids retaining a duration for every decision in long runs. */
export function workerTiming(){
 const histogram=new Map<number,number>();let count=0,totalMs=0;
 return {
  add(ms:number){if(!Number.isFinite(ms)||ms<0)throw new Error('잘못된 작업자 시간입니다.');count++;totalMs+=ms;const bucket=Math.ceil(ms);histogram.set(bucket,(histogram.get(bucket)??0)+1);},
  snapshot(){return {count,meanMs:totalMs/Math.max(1,count)};},
  p95(){let seen=0;for(const [ms,n] of [...histogram].sort((a,b)=>a[0]-b[0])){seen+=n;if(seen>=Math.ceil(count*.95))return ms;}return 0;},
  bucketCount:()=>histogram.size,
 };
}
export function progressRates(completed:number,finished:number,total:number,elapsedMs:number){
 return {completedGamesPerHour:completed*3600000/Math.max(1,elapsedMs),etaMs:finished>=total?0:finished>0?Math.round(elapsedMs/finished*(total-finished)):null};
}
export function formatDuration(ms:number){
 const seconds=Math.floor(ms/1000),days=Math.floor(seconds/86400),hours=Math.floor(seconds/3600)%24,minutes=Math.floor(seconds/60)%60;
 return `${days?`${days}일 `:''}${hours?`${hours}시간 `:''}${minutes}분 ${seconds%60}초`;
}
export function formatBatchProgress(p:BatchProgress){
 const phase=Object.entries(p.rounds).map(([round,n])=>`${round==='setup'?'셋업':`${round}R`}:${n}`).join(' ');
 const reach=p.horizon?` | 다음 행동 ${p.horizon.nextRate===null?'—':(p.horizon.nextRate*100).toFixed(0)+'%'} · +2R ${p.horizon.deepRate===null?'—':(p.horizon.deepRate*100).toFixed(0)+'%'} · 전개 시간 제한 ${p.horizon.timeouts}/${p.horizon.samples}`:'';
 const deadlines=p.deadline?.decisions?` | 예비 행동 ${p.deadline.fallbacks}/${p.deadline.decisions} · 작업자 제한 ${p.deadline.workerTimeouts}`:'';
 const event=p.event==='finished'?'종료':p.event==='error'?'오류':p.event==='game-failed'?`대국 실패 ${p.game?.id}`:p.event==='game-completed'?`대국 완료 ${p.game?.id}`:p.event==='started'?'시작':'진행';
 return `[${formatDuration(p.elapsedMs)}] ${event} | 처리 ${p.finished}/${p.total} (${(p.finished/p.total*100).toFixed(1)}%) · 완료 ${p.completed} · 실패 ${p.failed} | 진행 ${p.running} · 대기 ${p.queued}${phase?` [${phase}]`:''} | ${p.completedGamesPerHour.toFixed(1)}판/시간 · 남은 시간 ${p.etaMs===null?'계산 중':`약 ${formatDuration(p.etaMs)}`} | 판단 ${p.workerDecisions}회 · 평균 ${(p.meanWorkerMs/1000).toFixed(2)}초${reach}${deadlines}${p.game?.failure?` | ${JSON.stringify(p.game.failure)}`:''}${p.error?` | ${p.error}`:''}`;
}
