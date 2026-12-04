/** Two real generations, including checkpoint resume; deliberately tiny CPU validation. */
import {existsSync,readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {defaultLearning,runLearning} from '../server/learning-loop.ts';
import {SAME_GENERATION} from '../server/generation-evaluation.ts';
import {assertSameModelSeats} from '../server/ai-profile.ts';
import {replayGame} from '../src/game/replay.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
const out=process.argv[2];if(!out||existsSync(out))throw new Error('새 출력 경로를 지정하세요.');
const c={...defaultLearning,strategyVersion:'expert-strategy-v2',mode:'base' as const,players:2 as const,fixedSetupSeed:'same-generation-smoke-board',evalSetups:1,seed:'same-generation-smoke',cycles:2,games:2,concurrency:2,iterations:1,depth:1,branching:4,maxCandidates:12,samplesPerGame:16,epochs:1,device:'cpu' as const};
await runLearning(c,out,{maxCyclesPerRun:1});
const cp=await runLearning(c,out,{resume:true});assert.equal(cp.completedCycles,2);assert.equal(cp.cycles[1].sourceModel,cp.cycles[0].learner);
const games=[];
for(const cycle of cp.cycles){assert.equal(cycle.matchProtocol,SAME_GENERATION);assert.equal(cycle.jointWinRate,null);assert.equal(cycle.gate.accepted,false);
 for(const sub of ['self-play','evaluation']){const dir=join(out,`cycle-${cycle.cycle}`,sub),version=sub==='self-play'?cycle.sourceModel:cycle.learner;
  for(const file of readdirSync(dir).filter(f=>f.endsWith('.room.json'))){const room=JSON.parse(readFileSync(join(dir,file),'utf8'));assertSameModelSeats(room,version);assert.equal(room.record.status,'completed');
   assert.ok(room.record.decisions.every((d:any)=>d.analysis?.search?.valueModel?.version===version),'actual decisions must use the pinned generation');
   const calls=room.record.decisions.reduce((n:number,d:any)=>n+(d.analysis.search.valueModel.calls??0)+(d.analysis.search.valueModel.policyCalls??0),0);assert.ok(calls>0);
   const e=JSON.parse(readFileSync(join(dir,file.replace('.room.json','.record.json')),'utf8'));assert.equal(contentFingerprint(replayGame(e.replay)),contentFingerprint(e.finalState));
   games.push({roomId:room.id,cycle:cycle.cycle,kind:sub,modelVersion:version,requests:e.replay.decisions.length,seatVersions:room.seats.map((s:any)=>s.ai.search.valueModelVersion),modelCalls:calls,replayed:true});
  }
 }
}
assert.equal(games.length,8);assert.equal(cp.champion,null);
mkdirSync('test-results/ai-same-generation',{recursive:true});writeFileSync('test-results/ai-same-generation/integration.json',JSON.stringify({protocol:SAME_GENERATION,device:'cpu',config:c,completedCycles:2,games,cycles:cp.cycles,globalActivation:false},null,2)+'\n');
console.log(JSON.stringify({verifiedGames:games.length,requests:games.reduce((n,g)=>n+g.requests,0),resumeVerified:true}));
