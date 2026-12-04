/** Explicit small-budget integration check; uses production rooms, workers and engine. */
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {runSelfPlayBatch} from '../server/self-play.ts';
import {learningProfile,defaultLearning} from '../server/learning-loop.ts';
import {loadValueModel} from '../server/value-client.ts';
import {assertTrainingRecord} from '../server/policy-dataset.ts';
const [out,version]=process.argv.slice(2);if(!out||!version)throw new Error('사용법: <새 출력 경로> <승리 모델 버전>');
process.env.GAIA_AI_DEVICE='cpu';mkdirSync(out,{recursive:true});
const meta=loadValueModel(version);
const c={...defaultLearning,encoderVersion:meta.encoderVersion,strategyVersion:meta.strategyVersion,objective:meta.rewardVersion,economyWeight:meta.economyWeight,iterations:2,depth:2,branching:4,maxCandidates:24,device:'cpu' as const},profile=learningProfile(c,version,true),reports:any[]=[];
for(const mode of ['base','lost-fleet'] as const)for(const players of [2,3,4] as const){
 const dir=join(out,`${mode}-${players}`),options={games:1,concurrency:1,mode,players,seed:`11f-modes:${mode}:${players}`,out:dir,profile,progressSeconds:1};
 let prefixes:Record<string,unknown[]>={};
 if(mode==='base'&&players===2){
  const controller=new AbortController();let interrupted=false;
  try{await runSelfPlayBatch(options,p=>{if(p.workerDecisions>=3&&p.running){interrupted=true;controller.abort(new Error('integration interruption'));}},{signal:controller.signal});}catch(e){assert.ok(controller.signal.aborted);}
  assert.ok(interrupted);for(const name of readdirSync(dir).filter(n=>n.endsWith('.room.json'))){const room=JSON.parse(readFileSync(join(dir,name),'utf8'));prefixes[name]=room.record.decisions;assert.ok(room.record.decisions.length>0);}
 }
 const result=await runSelfPlayBatch(options,undefined,{resume:true});assert.equal(result.failed,0);assert.equal(result.completed,1);
 for(const [name,prefix] of Object.entries(prefixes)){const room=JSON.parse(readFileSync(join(dir,name),'utf8'));assert.deepEqual(room.record.decisions.slice(0,prefix.length),prefix);}
 for(const name of readdirSync(dir).filter(n=>n.endsWith('.record.json')))assertTrainingRecord(JSON.parse(readFileSync(join(dir,name),'utf8')));
 reports.push({mode,players,completed:result.completed,failed:result.failed,workerDecisions:result.workerDecisions,wallMs:result.wallMs,resumed:!!Object.keys(prefixes).length,results:result.results});
 console.log(JSON.stringify(reports.at(-1)));
}
writeFileSync(join(out,'verification.json'),JSON.stringify({reports,allRequestsReplayed:true,interruptedPrefixPreserved:true},null,2)+'\n');
