import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {createRoomServer as rawServer} from '../server/app.ts';
import {AccountStore} from '../server/accounts.ts';
import {client} from './account-helpers.ts';
import {dirname} from 'node:path';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {aiSeatToAct} from '../src/multiplayer/ai-room.ts';
import {replayGame} from '../src/game/replay.ts';
import {BASELINE_VERSION} from '../src/ai/types.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {readCompletedStates} from '../server/completed-states.ts';
import {loadOrCreateFixedSetup} from '../server/fixed-setup.ts';
const runner=(r:any)=>({promise:Promise.resolve(chooseAiDecision(r.game,aiSeatToAct(r)!.ai!)),cancel(){}});
const clients=new WeakMap<ReturnType<typeof rawServer>,ReturnType<typeof client>>();
async function createRoomServer(options:Parameters<typeof rawServer>[0]){
 const store=new AccountStore(join(dirname(options!.file!),'accounts.json'));if(!existsSync(store.file))await store.bootstrap('admin','test-admin-password');
 const server=rawServer({...options,factionBidding:false}),request=client(server);await request('POST','/api/auth/login',{username:'admin',password:'test-admin-password'});clients.set(server,request);return server;
}
function request(server:ReturnType<typeof rawServer>,method:string,url:string,body?:unknown,token?:string){return clients.get(server)!(method,url,body,token);}
async function waitFor(read:()=>Promise<any>,accept:(r:any)=>boolean){for(let i=0;i<3000;i++){const r=await read();if(r.ai?.failure)throw new Error(r.ai.failure.message);if(accept(r))return r;await sleep(5);}throw new Error('AI room did not reach expected state');}
test('HTTP fixed practice metadata and start restore the training setup; incompatible room rejected',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-practice-http-')),fixed=loadOrCreateFixedSetup(join(dir,'fixed.json'),'fixed-board-01','lost-fleet',4),server=await createRoomServer({file:join(dir,'rooms.json'),fixedHumanSetup:fixed,aiDelayMs:60000,aiRunner:runner});
 try{
  const info=await request(server,'GET','/api/ai');assert.equal(info.status,200);assert.deepEqual(info.body.practice,{seed:fixed.seed,mode:'lost-fleet',count:4});
  const {token,room}=(await request(server,'POST','/api/rooms',{nickname:'나',mode:'lost-fleet',count:4,aiMode:'opponents'})).body;
  const started=await request(server,'POST',`/api/rooms/${room.id}/start`,{revision:room.revision},token);assert.equal(started.status,200);assert.deepEqual(started.body.room.game,fixed.initialState);
  const other=(await request(server,'POST','/api/rooms',{nickname:'나',mode:'base',count:2,aiMode:'opponents'})).body;
  assert.equal((await request(server,'POST',`/api/rooms/${other.room.id}/start`,{revision:other.room.revision},other.token)).status,400);
 }finally{server.close();await sleep(10);rmSync(dir,{recursive:true,force:true});}
});
for(const mode of ['base','lost-fleet'] as const)test(`HTTP actual AI room ${mode}/4: auto progress, export and persisted completed reconnect`,async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-ai-http-')),file=join(dir,'rooms.json');let server=await createRoomServer({file,aiDelayMs:0,aiRunner:runner});
 try{
  const created=await request(server,'POST','/api/rooms',{nickname:'관전',mode,count:4,aiMode:'self-play'});assert.equal(created.status,201);
  const {token,room}=created.body,id=room.id;assert.equal(room.you,'observer');assert.equal(room.seats.length,4);
  const outsider=client(server);const store=new AccountStore(join(dir,'accounts.json'));await store.bootstrap('outsider','test-outsider-password');await outsider('POST','/api/auth/login',{username:'outsider',password:'test-outsider-password'});assert.equal((await outsider('POST',`/api/rooms/${id}/join`,{nickname:'fake'})).status,400);
  let r=(await request(server,'POST',`/api/rooms/${id}/start`,{revision:room.revision},token)).body.room;
  assert.equal(existsSync(join(dir,'completed-states')),false,'no per-action snapshot files before completion');
  const forged=chooseAiDecision(r.game,r.seats[0].ai);
  assert.equal((await request(server,'POST',`/api/rooms/${id}/command`,{revision:r.revision,command:forged.command},token)).status,400);
  const read=async()=>(await request(server,'GET',`/api/rooms/${id}`,undefined,token)).body.room;
  r=await waitFor(read,r=>r.game.round.phase==='ended');assert.equal(r.recordStatus,'completed');assert.equal(r.aiThinking,undefined);
  const exported=await request(server,'GET',`/api/rooms/${id}/record`,undefined,token);assert.equal(exported.status,200);assert.deepEqual(replayGame(exported.body.replay),r.game);
  const stateDir=join(dir,'completed-states'),manifest=JSON.parse(readFileSync(join(stateDir,readdirSync(stateDir).find(f=>f.endsWith('.json'))!),'utf8'));
  const states=readCompletedStates(stateDir,manifest).states;assert.equal(states.length,exported.body.replay.decisions.length+1);assert.deepEqual(states.at(-1).state,r.game);
  assert.equal(exported.body.record.source,'self-play');assert.equal(exported.body.record.outcome.length,4);assert.ok(!JSON.stringify(exported.body).includes('credential'));assert.ok(!JSON.stringify(exported.body).includes(token));
  assert.equal((await request(server,'GET',`/api/rooms/${id}/record`)).status,401);
  const saved=readFileSync(file,'utf8');assert.ok(!saved.includes(token));server.close();await sleep(5);server=await createRoomServer({file,aiDelayMs:0,aiRunner:runner});
  const restored=await read();assert.deepEqual(restored.game,r.game);assert.equal(restored.you,'observer');await sleep(10);assert.deepEqual((await read()).game,r.game);
 }finally{server.close();await sleep(10);rmSync(dir,{recursive:true,force:true});}
});
test('HTTP mixed game waits for human through final scoring and records human decisions',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-ai-mixed-')),file=join(dir,'rooms.json'),server=await createRoomServer({file,aiDelayMs:0,aiRunner:runner});
 try{
  const {token,room}= (await request(server,'POST','/api/rooms',{nickname:'나',mode:'lost-fleet',count:4,aiMode:'opponents'})).body,id=room.id;
  await request(server,'POST',`/api/rooms/${id}/start`,{revision:room.revision},token);
  const read=async()=>(await request(server,'GET',`/api/rooms/${id}`,undefined,token)).body.room;
  let r=await read(),human=0;
  while(r.game.round.phase!=='ended'){
   r=await waitFor(read,r=>r.game.round.phase==='ended'||actingPlayer(r.game)===room.you);if(r.game.round.phase==='ended')break;
   assert.ok(human++<300);const revision=r.revision;await sleep(8);assert.equal((await read()).revision,revision,'no automatic human choice');
   const decision=chooseAiDecision(r.game,{policyVersion:BASELINE_VERSION,seed:'human-driver',maxCandidates:160,timeoutMs:15000});
   const response=await request(server,'POST',`/api/rooms/${id}/command`,{revision,command:decision.command},token);assert.equal(response.status,200,JSON.stringify(response.body));r=response.body.room;
  }
  const exported=(await request(server,'GET',`/api/rooms/${id}/record`,undefined,token)).body;
  assert.equal(exported.record.source,'human-ai');assert.ok(human>10);assert.ok(exported.record.decisions.some((d:any)=>d.controller==='human'));assert.deepEqual(replayGame(exported.replay),r.game);
  const archive=join(dir,'human-games','general'),files=readdirSync(archive).filter(f=>f.endsWith('.record.json'));assert.equal(files.length,1);
  const stored=JSON.parse(readFileSync(join(archive,files[0]),'utf8'));assert.deepEqual(replayGame(stored.replay),r.game);assert.ok(stored.record.seats.every((s:any)=>s.nickname===s.playerId.toUpperCase()));
 }finally{server.close();await sleep(10);rmSync(dir,{recursive:true,force:true});}
});
test('HTTP pause survives server restart; resume starts from the saved next choice without duplicate requests',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-ai-restart-')),file=join(dir,'rooms.json');let server=await createRoomServer({file,aiDelayMs:20,aiRunner:runner});
 try{
  const {token,room}=(await request(server,'POST','/api/rooms',{nickname:'host',mode:'base',count:2,aiMode:'self-play'})).body,id=room.id;
  let r=(await request(server,'POST',`/api/rooms/${id}/start`,{revision:room.revision},token)).body.room;
  const read=async()=>(await request(server,'GET',`/api/rooms/${id}`,undefined,token)).body.room;
  r=await waitFor(read,r=>r.game.structures.length>=1);
  const paused=await request(server,'POST',`/api/rooms/${id}/ai-control`,{revision:r.revision,operation:'pause'},token);assert.equal(paused.status,200);r=paused.body.room;
  await sleep(40);assert.deepEqual((await read()).game,r.game);assert.equal((await request(server,'POST',`/api/rooms/${id}/ai-control`,{revision:r.revision-1,operation:'resume'},token)).status,400);
  server.close();await sleep(5);server=await createRoomServer({file,aiDelayMs:20,aiRunner:runner});await sleep(35);
  assert.deepEqual((await read()).game,r.game);assert.equal((await read()).ai.paused,true);
  const resumed=await request(server,'POST',`/api/rooms/${id}/ai-control`,{revision:r.revision,operation:'resume'},token);assert.equal(resumed.status,200);
  const next=await waitFor(read,n=>n.game.history.length>r.game.history.length);assert.equal(next.game.history[r.game.history.length].id,r.game.history.at(-1).id+1);
  server.close();await sleep(5);const saved=JSON.parse(readFileSync(file,'utf8'))[0][1];server=await createRoomServer({file,aiDelayMs:20,aiRunner:runner});
  const after=await waitFor(read,n=>n.game.history.length>saved.game.history.length);assert.equal(after.game.history[saved.game.history.length].id,saved.game.history.at(-1).id+1);
 }finally{server.close();await sleep(10);rmSync(dir,{recursive:true,force:true});}
});
