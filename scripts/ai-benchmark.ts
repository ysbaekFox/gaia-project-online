import {readFileSync,writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {createRoom,actingPlayer,executeOwnedCommand} from '../src/multiplayer/room.ts';
import {runAiWorker} from '../server/ai-scheduler.ts';
import {createAiWorkerPool} from '../server/ai-worker-pool.ts';
import {chooseSearchDecision} from '../src/ai/search.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
const [positionsPath,out,mode='worker']=process.argv.slice(2);
if(!positionsPath||!out||!['worker','direct','pool'].includes(mode))throw new Error('사용법: ai-benchmark.ts <positions.json> <report.json> [worker|direct|pool]');
const positions=JSON.parse(readFileSync(positionsPath,'utf8')),rows=[];
const pool=mode==='pool'?createAiWorkerPool(1):undefined;
try{
for(let repeat=0;repeat<3;repeat++)for(const p of positions){
 const room=createRoom('benchmark','benchmark','benchmark',p.game.map.rulesMode,p.game.players.length,false,'self-play');room.game=p.game;room.seats=p.policies.map((s:any)=>({...s,nickname:s.playerId}));
 const settings=room.seats!.find(s=>s.playerId===actingPlayer(room.game!))!.ai!,before=contentFingerprint(room.game),t=performance.now();
 const decision=mode==='worker'?await runAiWorker(room).promise:pool?await pool.run(room).promise:await chooseSearchDecision(room.game!,settings),ms=performance.now()-t;
 if(contentFingerprint(room.game)!==before)throw new Error('벤치마크 입력 상태가 변경됐습니다.');
 const next=executeOwnedCommand(room,decision.playerId,decision.command,'ai',decision.analysis);
 rows.push({repeat,index:p.index,round:p.game.round.number,ms,iterations:decision.analysis.search?.iterations,budgetLimited:decision.analysis.search?.budgetLimited,decisionHash:contentFingerprint(decision),resultHash:contentFingerprint(next.game)});
}
}finally{pool?.close();}
const report={mode,rows,totalMs:rows.reduce((n,r)=>n+r.ms,0),...(pool?{workers:pool.stats}:{})};writeFileSync(out,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
