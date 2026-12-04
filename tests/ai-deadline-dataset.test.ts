import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {createRoom,startRoom} from '../src/multiplayer/room.ts';
import {aiSeatToAct,applyAiDecision,aiMatchExport} from '../src/multiplayer/ai-room.ts';
import {pinAiProfile} from '../server/ai-profile.ts';
import {buildWinDataset,winSplit} from '../server/win-dataset.ts';
import {setupGroup} from '../server/ai-store.ts';

test('completed games keep fallback requests for replay but exclude them from policy labels',async()=>{
 const root=mkdtempSync(join(tmpdir(),'gaia-deadline-dataset-'));mkdirSync(join(root,'games'));
 const excluded=new Set<string>();let expected=0;
 try{
  for(const split of ['train','evaluation']){
   let seed='';for(let i=0;;i++){seed=`deadline-data-${i}`;if(winSplit(setupGroup(seed,'base',2))===split)break;}
   const profile={policyVersion:'mcts-retrieval-v1',maxCandidates:6,timeoutMs:15000,search:{...defaultSearch(),iterations:1,depth:1,rollout:0,branching:2,valueVersion:'win-first-v1',valueModelVersion:'f'.repeat(64),policyEncoderVersion:'action-features-v1',policyMode:'win-policy-v1'}};
   let room=pinAiProfile(startRoom(pinAiProfile(createRoom(seed,'test','credential','base',2,false,'self-play'),profile),'credential',0,seed),profile);
   for(let i=0;room.game!.round.phase!=='ended';i++){
    assert.ok(i<1000);
    const cfg=aiSeatToAct(room)!.ai!;
    const decision=await chooseSearchDecision(room.game!,cfg,undefined,async(s,actions)=>({values:s.players.map(()=>100),wins:s.players.map(()=>.5),device:'test',...(actions?{policy:actions.map(()=>0)}:{})}));
    room=applyAiDecision(room,room.revision,decision);
   }
   const e=aiMatchExport(room),d=e.record.decisions[0],fingerprint=d.analysis!.search!.roots[0].stateFingerprint!;
   // Synthetic fallback metadata: same engine requests, no invented search labels.
   excluded.add(fingerprint);d.analysis!.search!.roots=[];d.analysis!.search!.iterations=0;
   d.analysis!.search!.deadline={version:'complete-command-v1',reason:'search-timeout',preparationMs:1,stage:'candidate-generation',phasesMs:{}};
   expected+=e.record.decisions.reduce((n,d)=>n+(d.analysis?.search?.roots.length??0),0);
   writeFileSync(join(root,'games',`${split}.record.json`),JSON.stringify(e));
  }
  const dataset=buildWinDataset({sources:[join(root,'games')],samplesPerGame:1024,seed:'deadline-data',root:join(root,'ai'),encoderVersion:'strategic-vector-v1'});
  assert.equal(dataset.rows,expected);
  const rows=readFileSync(join(root,'ai','policy-datasets',dataset.version,'rows.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  assert.ok(rows.every(r=>!excluded.has(r.stateFingerprint)));
  assert.ok(rows.every(r=>r.visits.some((n:number)=>n>0)));
 }finally{rmSync(root,{recursive:true,force:true});}
});
