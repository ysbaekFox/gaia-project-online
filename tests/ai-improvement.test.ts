import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeAction,ACTION_ENCODER_VERSION} from '../src/ai/action-encoding.ts';
import {promotionGate} from '../server/ai-arena.ts';
import {assertTrainingRecord} from '../server/policy-dataset.ts';
import {validateBatchOptions} from '../server/self-play.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {createRoom,startRoom} from '../src/multiplayer/room.ts';
import {aiSeatToAct,applyAiDecision} from '../src/multiplayer/ai-room.ts';
import {pinAiProfile} from '../server/ai-profile.ts';
import {SEARCH_POLICY} from '../src/ai/experience.ts';
import {baselineValue} from '../src/ai/baseline.ts';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {snapshotVersions} from '../src/game/compatibility.ts';
import {createAiWorkerPool} from '../server/ai-worker-pool.ts';
import {ADVANCED_TECH,EXP_ADVANCED} from '../src/game/main-state.ts';

test('action features retain choices and positions but ignore player, revision and display metadata',()=>{
 const a:any={type:'CHOOSE_TECH',playerId:'p1',id:'action-ore',cover:'charge4',turn:1,revision:4};
 assert.deepEqual(encodeAction(a),encodeAction({...a,playerId:'p4',turn:80,revision:500,holdTurn:true,cost:{ore:2}}));
 assert.notDeepEqual(encodeAction(a),encodeAction({...a,id:'action-knowledge'}));
 assert.notDeepEqual(encodeAction(a),encodeAction({...a,cover:'vp7'}));
 assert.notDeepEqual(encodeAction({type:'BUILD_MINE',position:{q:1,r:2}} as any),encodeAction({type:'BUILD_MINE',position:{q:2,r:1}} as any));
 assert.throws(()=>encodeAction({...a,count:NaN}));
 const advanced=[...ADVANCED_TECH,...EXP_ADVANCED];assert.equal(new Set(advanced.map(id=>JSON.stringify(encodeAction({...a,id})))).size,advanced.length);
});
test('promotion requires independent setup evidence, no failures and actual policy use',()=>{
 assert.equal(promotionGate([1,1],0,100).accepted,false);
 assert.equal(promotionGate(Array(100).fill(.5),0,100).accepted,false);
 assert.equal(promotionGate(Array(100).fill(.9),0,100).accepted,true);
 assert.equal(promotionGate(Array(100).fill(.9),1,100).accepted,false);
 assert.equal(promotionGate(Array(100).fill(.9),0,0).accepted,false);
});
test('evaluation data and incomplete records cannot become learning targets',()=>{
 assert.throws(()=>assertTrainingRecord({record:{purpose:'evaluation',status:'completed'},finalState:{round:{phase:'ended'}}} as any),/학습용/);
 assert.throws(()=>assertTrainingRecord({record:{status:'playing'},finalState:{round:{phase:'action'}}} as any),/학습용/);
});
test('arena batches require complete seat rotations and disabled exploration',()=>{
 const p={policyVersion:SEARCH_POLICY,maxCandidates:40,timeoutMs:15000,search:defaultSearch()};
 const o:any={games:8,concurrency:4,mode:'lost-fleet',players:4,seed:'arena',out:'unused',profile:p,evaluation:true,evaluationMatch:{candidate:p,setupSeeds:['a','b']}};
 validateBatchOptions(o);
 assert.throws(()=>validateBatchOptions({...o,games:7}));assert.throws(()=>validateBatchOptions({...o,evaluation:false}));
 assert.throws(()=>validateBatchOptions({...o,evaluationMatch:{candidate:p,setupSeeds:['a','a']}}));
});
test('pinning the candidate after setup replaces the incumbent search profile and keeps record seats consistent',()=>{
 const baseline={policyVersion:SEARCH_POLICY,maxCandidates:40,timeoutMs:15000,search:defaultSearch()};
 const original=pinAiProfile(startRoom(pinAiProfile(createRoom('pin','host','host','lost-fleet',4,false,'self-play'),baseline),'host',0,'pin'));
 const candidate={...baseline,search:{...baseline.search,valueModelVersion:'e'.repeat(64),policyEncoderVersion:ACTION_ENCODER_VERSION}};
 const updated=pinAiProfile(original,candidate);
 assert.ok(updated.seats!.every(s=>s.ai?.search?.valueModelVersion===candidate.search.valueModelVersion));
 assert.ok(updated.seats!.every(s=>s.ai?.search?.setupGroup));assert.deepEqual(updated.record!.seats,updated.seats);
 assert.ok(original.seats!.every(s=>!s.ai?.search?.valueModelVersion));
 assert.deepEqual(pinAiProfile(original).seats,original.seats);
});
test('joint policy records actual calls and rejects mismatched or invalid predictions',async()=>{
 const version='d'.repeat(64),profile={policyVersion:SEARCH_POLICY,maxCandidates:16,timeoutMs:15000,search:{...defaultSearch(),iterations:4,depth:2,rollout:0,branching:4,valueModelVersion:version,policyEncoderVersion:ACTION_ENCODER_VERSION}};
 const room=pinAiProfile(startRoom(pinAiProfile(createRoom('joint','host','host','base',2,false,'self-play'),profile),'host',0,'joint'));
 let calls=0;const evaluate=async(s:any,actions?:any[])=>({values:s.players.map(()=>100),device:'test-double',...(actions?{policy:actions.map((_,i)=>{calls++;return i===actions.length-1?100:-100;})}:{})});
 const d=await chooseSearchDecision(room.game!,aiSeatToAct(room)!.ai!,undefined,evaluate);
 assert.ok(calls>0);assert.ok(d.analysis.search!.valueModel!.policyCalls!>0);assert.equal(d.analysis.search!.valueModel!.policyEncoderVersion,ACTION_ENCODER_VERSION);applyAiDecision(room,room.revision,d);
 const bad=structuredClone(d);bad.analysis.search!.valueModel!.policyEncoderVersion='wrong';assert.throws(()=>applyAiDecision(room,room.revision,bad),/행동 모델/);
 await assert.rejects(chooseSearchDecision(room.game!,aiSeatToAct(room)!.ai!,undefined,async s=>({values:s.players.map(()=>1),device:'test-double',policy:[NaN]})),/후보 예측/);
});
test('zero policy residual retains heuristic priors instead of replacing them with uniform choices',async()=>{
 const profile={policyVersion:SEARCH_POLICY,maxCandidates:16,timeoutMs:15000,search:{...defaultSearch(),iterations:4,depth:2,rollout:0,branching:4}};
 const room=pinAiProfile(startRoom(pinAiProfile(createRoom('residual','host','host','base',2,false,'self-play'),profile),'host',0,'residual'));
 const settings=aiSeatToAct(room)!.ai!,before=await chooseSearchDecision(room.game!,settings);
 const learned={...settings,search:{...settings.search!,valueModelVersion:'f'.repeat(64),policyEncoderVersion:ACTION_ENCODER_VERSION,policyMode:'log-prior-residual-v1'}};
 const after=await chooseSearchDecision(room.game!,learned,undefined,async(s,actions)=>({device:'test-double',values:s.players.map(p=>baselineValue(s,p.id)-p.resources.vp),...(actions?{policy:actions.map(()=>0)}:{})}));
 const a=before.analysis.search!.roots[0].visits,b=after.analysis.search!.roots[0].visits;
 assert.equal(a.length,b.length);a.forEach((v,i)=>{assert.deepEqual(v.action,b[i].action);assert.ok(Math.abs(v.prior-b[i].prior)<1e-10);});
 assert.equal(after.analysis.search!.valueModel!.policyMode,'log-prior-residual-v1');
});
test('worker rejects residual weights paired with absolute policy settings before starting any worker',()=>{
 const root=mkdtempSync(join(tmpdir(),'gaia-policy-contract-')),previous=process.env.GAIA_AI_STORE,version='a'.repeat(64),pool=createAiWorkerPool(1);
 try{
  process.env.GAIA_AI_STORE=root;const directory=join(root,'models',version);mkdirSync(directory,{recursive:true});const weights=Buffer.from('contract-test');writeFileSync(join(directory,'model.pt'),weights);
  writeFileSync(join(directory,'manifest.json'),JSON.stringify({version,format:'gaia-policy-value-model',versions:snapshotVersions(),encoderVersion:'strategic-vector-v1',vectorSize:4352,actionEncoderVersion:ACTION_ENCODER_VERSION,actionVectorSize:256,policyMode:'log-prior-residual-v1',target:'remaining-vp-v1',scale:250,weightsSha:createHash('sha256').update(weights).digest('hex')}));
  const profile={policyVersion:SEARCH_POLICY,maxCandidates:16,timeoutMs:15000,search:{...defaultSearch(),valueModelVersion:version,policyEncoderVersion:ACTION_ENCODER_VERSION}};
  const room=pinAiProfile(startRoom(pinAiProfile(createRoom('contract','host','host','base',2,false,'self-play'),profile),'host',0,'contract'));
  assert.throws(()=>pool.run(room),/모델 가중치/);assert.equal(pool.stats.created,0);
 }finally{pool.close();if(previous===undefined)delete process.env.GAIA_AI_STORE;else process.env.GAIA_AI_STORE=previous;rmSync(root,{recursive:true,force:true});}
});
