/** Synthetic human-seat test driver + real neural self-play, training and evaluation. */
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {exampleGame} from '../tests/human-learning-helpers.ts';
import {saveHumanGame} from '../server/human-games.ts';
import {defaultLearning,runLearning} from '../server/learning-loop.ts';
import {setupGroup} from '../server/ai-store.ts';
import {winSplit} from '../server/win-dataset.ts';
import {loadValueModel,createValueClient} from '../server/value-client.ts';
import {readJsonLines} from '../server/json-lines.ts';
import {replayGame} from '../src/game/replay.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
const root=mkdtempSync(join(tmpdir(),'gaia-human-integration-')),previous=process.env.GAIA_AI_STORE;process.env.GAIA_AI_STORE=join(root,'ai');
try{
 const humanRoot=join(root,'human-games');let syntheticRequests=0;
 for(const split of ['train','evaluation'] as const){let seed='';for(let i=0;;i++){seed=`human-integration-demo-${i}`;if(winSplit(setupGroup(seed,'base',2))===split)break;}const e=(await exampleGame(seed)).exported;saveHumanGame(e,humanRoot);syntheticRequests+=e.replay.decisions.length;}
 const run=join(root,'learning');const config={...defaultLearning,strategyVersion:'expert-strategy-v2',mode:'base' as const,players:2 as const,seed:'human-integration',cycles:1,games:2,concurrency:2,iterations:1,depth:1,branching:4,maxCandidates:12,samplesPerGame:16,epochs:3,evalSetups:1,device:'cpu' as const,humanSource:humanRoot,humanFraction:.2};
 const cp=await runLearning(config,run);assert.equal(cp.completedCycles,1);
 const dataset=JSON.parse(readFileSync(join(run,'cycle-1/dataset.json'),'utf8')),model=loadValueModel(cp.learner),parent=loadValueModel(model.parentVersion);
 assert.ok(dataset.humanLearning);assert.equal(model.humanLearning.fraction,.2);assert.notEqual(model.weightsSha,parent.weightsSha);
 const rows=[...readJsonLines(join(root,'ai','policy-datasets',dataset.version,'rows.jsonl'))],human=rows.filter(r=>r.policySource==='human-choice-v1');assert.ok(human.length);assert.ok(human.every(r=>!r.visits&&r.policyTargets[0]===1));
 let requests=syntheticRequests,completed=2;
 for(const kind of ['self-play','evaluation'])for(const file of readdirSync(join(run,'cycle-1',kind)).filter(f=>f.endsWith('.record.json'))){const e=JSON.parse(readFileSync(join(run,'cycle-1',kind,file),'utf8'));assert.equal(contentFingerprint(replayGame(e.replay)),contentFingerprint(e.finalState));requests+=e.replay.decisions.length;completed++;}
 const client=createValueClient('cpu');try{const p=await client.predict(model.version,human[0].vector,human[0].actions);assert.ok(p.values.every(Number.isFinite));assert.equal(p.policy!.length,human[0].actions.length);}finally{client.close();}
 mkdirSync('test-results/ai-human-learning',{recursive:true});writeFileSync('test-results/ai-human-learning/integration.json',JSON.stringify({syntheticHumanDriver:true,realUserExamples:false,device:'cpu',completedGames:completed,requests,rows:dataset.rows,humanRows:human.length,sourceWeights:dataset.humanLearning,weightsChanged:true,parentVersion:model.parentVersion,modelVersion:model.version,inferenceVerified:true,evaluation:cp.cycles[0],globalActivation:false},null,2)+'\n');
 console.log(JSON.stringify({completedGames:completed,requests,humanRows:human.length,weightsChanged:true}));
}finally{if(previous===undefined)delete process.env.GAIA_AI_STORE;else process.env.GAIA_AI_STORE=previous;rmSync(root,{recursive:true,force:true});}
