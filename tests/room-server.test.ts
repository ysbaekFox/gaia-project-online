import {replayFromHistory,replayGame} from '../src/game/replay.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {currentStep,legalInitialCells} from '../src/game/setup.ts';
import {createRoomServer} from '../server/app.ts';
import {client,http} from './account-helpers.ts';
import {AccountStore} from '../server/accounts.ts';
test('HTTP create/join/auth/start, persisted reconnect, credentials excluded and stale requests rejected',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-rooms-')),file=join(dir,'rooms.json');
 try{
  const accounts=new AccountStore(join(dir,'accounts.json'));await accounts.bootstrap('host','test-host-password');await accounts.bootstrap('guest','test-guest-password');await accounts.bootstrap('late','test-late-password');
  let server=createRoomServer({file,factionBidding:false}),host=client(server),guest=client(server),late=client(server);
  const login=async()=>{await host('POST','/api/auth/login',{username:'host',password:'test-host-password'});await guest('POST','/api/auth/login',{username:'guest',password:'test-guest-password'});await late('POST','/api/auth/login',{username:'late',password:'test-late-password'});};await login();
  const created=await host('POST','/api/rooms',{nickname:'host',mode:'base',count:2});assert.equal(created.status,201);
  const {token,room}=created.body,id=room.id;assert.ok(!JSON.stringify(room).includes('credential'));
  assert.equal((await http(server,'GET',`/api/rooms/${id}`)).status,401);
  const joined=await guest('POST',`/api/rooms/${id}/join`,{nickname:'guest'});assert.equal(joined.status,200);assert.equal(joined.body.room.you,'p2');
  assert.ok(!JSON.stringify(joined.body.room).includes(token));
  const start=await host('POST',`/api/rooms/${id}/start`,{revision:1},token);assert.equal(start.status,200);assert.ok(start.body.room.game);
  assert.equal((await late('POST',`/api/rooms/${id}/join`,{nickname:'late'})).status,400);
  const invalid=await host('POST',`/api/rooms/${id}/command`,{revision:0,command:{kind:'draft',actions:[]}},token);assert.equal(invalid.status,400);
  const step=currentStep(start.body.room.game)!;
  const command={kind:'placement',action:{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:0,structureType:step.structureType,position:legalInitialCells(start.body.room.game)[0]}};
  const ownerToken=step.ownerId==='p1'?token:joined.body.token;
  const duplicates=await Promise.all([1,2].map(()=>(step.ownerId==='p1'?host:guest)('POST',`/api/rooms/${id}/command`,{revision:start.body.room.revision,command},ownerToken)));
  assert.deepEqual(duplicates.map(r=>r.status).sort(),[200,400]);
  const accepted=duplicates.find(r=>r.status===200)!.body.room;
  assert.equal(accepted.game.structures.length,1);
  const unchanged=await host('GET',`/api/rooms/${id}?revision=${accepted.revision}`,undefined,token);assert.deepEqual(unchanged.body,{revision:accepted.revision});
  assert.ok(!readFileSync(file,'utf8').includes(token));
  const persisted=JSON.parse(readFileSync(file,'utf8')).find(([key]:[string,unknown])=>key===id)[1];
  assert.deepEqual(persisted.recordInitialState,start.body.room.game);assert.deepEqual(persisted.game,accepted.game);
  assert.deepEqual(replayGame(replayFromHistory(persisted.recordInitialState,persisted.game)),accepted.game);
  assert.equal(accepted.recordInitialState,undefined,'initial archive is not repeated in room views');
  const exported=await host('GET',`/api/rooms/${id}/record`,undefined,token);assert.equal(exported.status,200);assert.deepEqual(replayGame(exported.body.replay),accepted.game);

  server.close();server=createRoomServer({file,factionBidding:false});host=client(server);guest=client(server);late=client(server);await login();
  const restored=await guest('GET',`/api/rooms/${id}`,undefined,joined.body.token);assert.equal(restored.status,200);assert.equal(restored.body.room.you,'p2');assert.deepEqual(restored.body.room.game,accepted.game);
  assert.equal((await host('GET',`/api/rooms/${id}`,undefined,'f'.repeat(64))).status,403);server.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
