import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRoomServer} from '../server/app.ts';
import {AccountStore} from '../server/accounts.ts';
import {client} from './account-helpers.ts';
import {legalAuctionActions} from '../src/game/faction-auction.ts';
import {currentStep,legalInitialCells} from '../src/game/setup.ts';
import {applyAiDecision,aiMatchExport,aiSeatToAct} from '../src/multiplayer/ai-room.ts';
import {createRoom,startRoom} from '../src/multiplayer/room.ts';
import {pinAiProfile} from '../server/ai-profile.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {defaultExploration} from '../src/ai/exploration.ts';
import {replayGame} from '../src/game/replay.ts';
import {loadOrCreateFixedSetup} from '../server/fixed-setup.ts';
import {startHumanPractice} from '../server/human-games.ts';
const password='auction-test-password';
for(const mode of ['base','lost-fleet'] as const)test(`HTTP ${mode}: room bidding option persists and controls the starting phase`,async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-bidding-option-')),file=join(dir,'rooms.json'),accountFile=join(dir,'accounts.json');
 await new AccountStore(accountFile).bootstrap('host',password);
 let server=createRoomServer({file,accountFile}),host=client(server);
 try{
  await host('POST','/api/auth/login',{username:'host',password});
  for(const value of [null,'false',0,{}])assert.equal((await host('POST','/api/rooms',{mode,count:2,solo:true,factionBidding:value})).status,400);
  for(const factionBidding of [false,true]){
   const created=await host('POST','/api/rooms',{mode,count:2,solo:true,factionBidding});
   assert.equal(created.status,201);assert.equal(created.body.room.factionBidding,factionBidding);
   const {token,room}=created.body;
   server.close();server=createRoomServer({file,accountFile});host=client(server);
   await host('POST','/api/auth/login',{username:'host',password});
   const restored=await host('GET',`/api/rooms/${room.id}`,undefined,token);
   assert.equal(restored.body.room.factionBidding,factionBidding);
   const started=await host('POST',`/api/rooms/${room.id}/start`,{revision:room.revision},token);
   assert.equal(started.status,200);
   const game=started.body.room.game;
   assert.equal(game.round.phase,factionBidding?'faction-auction':'initial-placement');
   assert.equal(!!game.factionAuction,factionBidding);
   if(!factionBidding){
    const step=currentStep(game)!;
    const placed=await host('POST',`/api/rooms/${room.id}/command`,{revision:started.body.room.revision,command:{kind:'placement',action:{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:0,structureType:step.structureType,position:legalInitialCells(game)[0]}}},token);
    assert.equal(placed.status,200);assert.equal(placed.body.room.game.structures.length,1);
   }
  }
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});
for(const mode of ['base','lost-fleet'] as const)test(`HTTP ${mode}: real accounts bid in turn, reconnect and place only after all choices`,async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-auction-http-')),file=join(dir,'rooms.json'),accountFile=join(dir,'accounts.json'),accounts=new AccountStore(accountFile);
 await accounts.bootstrap('host',password);await accounts.bootstrap('guest',password);let server=createRoomServer({file,accountFile});let host=client(server),guest=client(server);
 const login=async()=>{await host('POST','/api/auth/login',{username:'host',password});await guest('POST','/api/auth/login',{username:'guest',password});};
 try{
  await login();const created=await host('POST','/api/rooms',{nickname:'방장',mode,count:2}),id=created.body.room.id,hostToken=created.body.token;
  const joined=await guest('POST',`/api/rooms/${id}/join`,{nickname:'손님'}),guestToken=joined.body.token;
  let r=(await host('POST',`/api/rooms/${id}/start`,{revision:joined.body.room.revision},hostToken)).body.room;
  assert.equal(r.game.round.phase,'faction-auction');assert.equal(r.game.structures.length,0);
  const action={type:'FACTION_BID',playerId:'p1',revision:0,amount:20};
  assert.equal((await guest('POST',`/api/rooms/${id}/command`,{revision:r.revision,command:{kind:'action',action}},guestToken)).status,400);
  const responses=await Promise.all([1,2].map(()=>host('POST',`/api/rooms/${id}/command`,{revision:r.revision,command:{kind:'action',action}},hostToken)));assert.deepEqual(responses.map(x=>x.status).sort(),[200,400]);r=responses.find(x=>x.status===200)!.body.room;
  const before=structuredClone(r.game);server.close();server=createRoomServer({file,accountFile});host=client(server);guest=client(server);await login();r=(await guest('GET',`/api/rooms/${id}`,undefined,guestToken)).body.room;assert.deepEqual(r.game,before);
  while(r.game.round.phase==='faction-auction'){
   const actions=legalAuctionActions(r.game),next=actions.find(a=>a.type==='FACTION_PASS')??actions[0],request=next.playerId==='p1'?host:guest,token=next.playerId==='p1'?hostToken:guestToken;
   const response=await request('POST',`/api/rooms/${id}/command`,{revision:r.revision,command:{kind:'action',action:next}},token);assert.equal(response.status,200,JSON.stringify(response.body));r=response.body.room;
  }
  assert.deepEqual(r.game.players.map((p:any)=>p.resources.vp),[10,10]);assert.equal(r.game.factionAuction.choices[0].bid,20);
  const step=currentStep(r.game)!;const response=await (step.ownerId==='p1'?host:guest)('POST',`/api/rooms/${id}/command`,{revision:r.revision,command:{kind:'placement',action:{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:0,structureType:step.structureType,position:legalInitialCells(r.game)[0]}}},step.ownerId==='p1'?hostToken:guestToken);assert.equal(response.status,200);assert.equal(response.body.room.game.structures.length,1);
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});
test('search-profile AI bidding preserves profile/exploration contracts and exact replay',async()=>{
 let r=createRoom('auction-ai','observer','host','lost-fleet',4,false,'self-play');r.factionBidding=true;
 r=pinAiProfile(r,{policyVersion:'mcts-retrieval-v1',maxCandidates:20,timeoutMs:15000,search:{...defaultSearch(),iterations:1,depth:1,rollout:0,branching:2,exploration:defaultExploration()}});r=startRoom(r,'host',0,'auction-search');
 for(let i=0;r.game!.round.phase==='faction-auction';i++){
  assert.ok(i<100);const seat=aiSeatToAct(r)!;assert.ok(seat);const d=await chooseSearchDecision(r.game!,seat.ai!);assert.equal(d.analysis.search?.fallback,'baseline-v2');r=applyAiDecision(r,r.revision,d);
 }
 assert.equal(r.game!.factionAuction!.choices.length,4);assert.deepEqual(replayGame(aiMatchExport(r).replay),r.game);
});
test('fixed human practice preserves the board but does not mislabel reselected factions as a fixed training state',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-auction-fixed-'));
 try{
  const fixed=loadOrCreateFixedSetup(join(dir,'fixed.json'),'auction-fixed','lost-fleet',4),room=createRoom('fixed-ai','human','host','lost-fleet',4,false,'opponents');room.factionBidding=true;
  const r=startHumanPractice(room,'host',0,'unused',fixed);assert.equal(r.game!.round.phase,'faction-auction');assert.deepEqual(r.game!.map,fixed.initialState.map);assert.equal(r.record!.fixedSetup,undefined);assert.deepEqual(r.record!.initialState,r.game);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
