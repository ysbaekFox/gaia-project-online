import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRoom,startRoom,roomView,migrateRoom,actingPlayer,applyRoomCommand} from '../src/multiplayer/room.ts';
import type {Room} from '../src/multiplayer/room.ts';
import {aiSeatToAct,applyAiDecision} from '../src/multiplayer/ai-room.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {loadOrCreateFixedSetup} from '../server/fixed-setup.ts';
import {startHumanPractice} from '../server/human-games.ts';

for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: human seat varies independently of setup; host auth and reconnect retain it`,()=>{
 const seats=new Map<string,Room>();
 for(let n=0;n<64;n++){
  const id=`human-seat-test-${n}`,room=createRoom(id,'사람','host',mode,count,false,'opponents'),view=roomView(room,'host');
  assert.equal(view.isHost,true);assert.equal(view.seats.filter(s=>s.controller==='human').length,1);assert.equal(view.seats.filter(s=>s.controller==='ai').length,count-1);
  assert.equal(view.seats.find(s=>s.controller==='human')!.playerId,view.you);
  assert.equal(roomView(createRoom(id,'사람','host',mode,count,false,'opponents'),'host').you,view.you);
  seats.set(view.you,room);
 }
 assert.deepEqual([...seats.keys()].sort(),Array.from({length:count},(_,i)=>`p${i+1}`));
 let room=startRoom(seats.get(`p${count}`)!,'host',0,'human-seat-board'),human=roomView(room,'host').you;
 assert.equal(room.game!.firstPlayerId,'p1');assert.notEqual(actingPlayer(room.game!),human);
 const first=chooseAiDecision(room.game!,aiSeatToAct(room)!.ai!);assert.throws(()=>applyRoomCommand(room,'host',room.revision,first.command));
 for(let n=0;actingPlayer(room.game!)!==human;n++){
  assert.ok(n<30);const decision=chooseAiDecision(room.game!,aiSeatToAct(room)!.ai!);room=applyAiDecision(room,room.revision,decision);
 }
 const decision=chooseAiDecision(room.game!,{policyVersion:'baseline-v2',seed:'human',maxCandidates:30,timeoutMs:15000});
 room=applyRoomCommand(room,'host',room.revision,decision.command);assert.equal(room.record!.decisions.at(-1)!.controller,'human');assert.equal(room.record!.decisions.at(-1)!.playerId,human);
 const restored=migrateRoom(JSON.parse(JSON.stringify(room))),view=roomView(restored,'host');assert.equal(view.you,human);assert.equal(view.isHost,true);assert.deepEqual(restored.game,room.game);
 assert.equal(roomView(createRoom('normal','사람','host',mode,count),'host').you,'p1');
 assert.equal(roomView(createRoom('solo','사람','host',mode,count,true),'host').you,'p1');
 assert.equal(roomView(createRoom('self','사람','host',mode,count,false,'self-play'),'host').you,'observer');
});

test('fixed practice varies human ownership while preserving the exact training GameState and fingerprint',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-human-seat-fixed-'));try{
  const fixed=loadOrCreateFixedSetup(join(dir,'fixed.json'),'fixed-board-01','lost-fleet',4),before=JSON.stringify(fixed),seen=new Set<string>();
  for(let n=0;n<32;n++){
   const room=startHumanPractice(createRoom(`fixed-human-${n}`,'사람','host','lost-fleet',4,false,'opponents'),'host',0,`ignored-${n}`,fixed);
   seen.add(roomView(room,'host').you);assert.deepEqual(room.game,fixed.initialState);assert.equal(room.record!.fixedSetup!.fingerprint,fixed.fingerprint);assert.deepEqual(room.record!.seats,room.seats);
  }
  assert.equal(seen.size,4);assert.equal(JSON.stringify(fixed),before);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
