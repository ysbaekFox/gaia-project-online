import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoom,startRoom,roomView,applyRoomCommand,actingPlayer,controlAiRoom,migrateRoom,roomSeats,joinRoom} from '../src/multiplayer/room.ts';
import type {Room} from '../src/multiplayer/room.ts';
import {applyAiDecision,aiSeatToAct,aiMatchExport,failAiRoom} from '../src/multiplayer/ai-room.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {BASELINE_VERSION} from '../src/ai/types.ts';
import {replayGame} from '../src/game/replay.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {createPlayers,FACTIONS} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
const settings={policyVersion:BASELINE_VERSION,seed:'test',maxCandidates:160,timeoutMs:15000};
const ready=(mode:'base'|'lost-fleet'='base',count:2|3|4=4,ai:'self-play'|'opponents'='self-play')=>startRoom(createRoom('ai-room','방장','host',mode,count,false,ai,'p1'),'host',0,`ai-${mode}-${count}`);

test('AI lobby: host is a spectator in self-play and cannot impersonate AI; mixed host controls only P1',()=>{
 const s=ready(),view=roomView(s,'host');assert.equal(view.you,'observer');assert.equal(view.isHost,true);assert.equal(view.seats.filter(s=>s.controller==='ai').length,4);
 assert.ok(!JSON.stringify(view).includes('credential'));assert.ok(!('record' in view));
 assert.throws(()=>joinRoom(s,'guest','guest'));
 const d=chooseAiDecision(s.game!,settings);assert.throws(()=>applyRoomCommand(s,'host',s.revision,d.command));
 const next=applyAiDecision(s,s.revision,d);assert.throws(()=>applyAiDecision(next,s.revision,d));assert.equal(next.game!.structures.length,1);
 assert.throws(()=>createRoom('x','n','secret','base',4,true,'self-play'));
 const mixed=ready('base',4,'opponents');assert.equal(roomView(mixed,'host').you,'p1');assert.equal(roomSeats(mixed).filter(s=>s.controller==='ai').length,3);
 const a=chooseAiDecision(mixed.game!,settings);assert.equal(a.playerId,'p1');assert.equal(aiSeatToAct(mixed),null);assert.throws(()=>applyAiDecision(mixed,mixed.revision,a));
 assert.equal(applyRoomCommand(mixed,'host',mixed.revision,a.command).game!.structures.length,1);
});
test('pause, errors, resume and legacy migration preserve game and record origins',()=>{
 let r=ready();const before=structuredClone(r.game),d=chooseAiDecision(r.game!,settings);
 assert.throws(()=>controlAiRoom(r,'intruder',r.revision,'pause'));
 r=controlAiRoom(r,'host',r.revision,'pause');assert.equal(aiSeatToAct(r),null);assert.deepEqual(r.game,before);assert.throws(()=>applyAiDecision(r,r.revision,d));
 r=controlAiRoom(r,'host',r.revision,'resume');assert.ok(aiSeatToAct(r));
 r=failAiRoom(r,'timeout','test deadline');assert.equal(r.record!.status,'failed');assert.equal(r.record!.outcome,undefined);assert.deepEqual(r.game,before);
 r=controlAiRoom(r,'host',r.revision,'resume');assert.equal(r.ai!.failure,undefined);assert.equal(r.record!.events!.filter(e=>e.type==='failure').length,1);
 assert.throws(()=>applyAiDecision(r,r.revision,{...d,analysis:{...d.analysis,policyVersion:'future'}}));
 const old=createRoom('old','host','x','base',2,true);delete old.hostId;old.members.forEach(m=>delete m.id);
 const restored=migrateRoom(JSON.parse(JSON.stringify(old)));assert.equal(restored.solo,true);assert.ok(roomView(restored,'x').isHost);assert.ok(roomSeats(restored).every(s=>s.controller==='human'));
 assert.ok(startRoom(restored,'x',restored.revision,'legacy').game);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`AI room full game ${mode}/${count}: authoritative commands, persistence and exact replay`,()=>{
 let room=ready(mode,count),actors=new Set<string>();const types=new Set<string>();
 for(let i=0;room.game!.round.phase!=='ended';i++){
  assert.ok(i<1500,'finite full game');const seat=aiSeatToAct(room)!;assert.ok(seat);actors.add(seat.playerId);
  const before=structuredClone(room.game),d=chooseAiDecision(room.game!,seat.ai!);assert.deepEqual(room.game,before);
  if(i===0)assert.deepEqual(chooseAiDecision(room.game!,seat.ai!),d,'deterministic policy and seed');
  room=applyAiDecision(room,room.revision,d);
  for(const a of room.record!.decisions.at(-1)!.requests)types.add(a.type);
  if(i%30===0)room=migrateRoom(JSON.parse(JSON.stringify(room)));
 }
 assert.equal(actors.size,count);assert.equal(room.record!.status,'completed');assert.equal(room.record!.completionVerification,'replayed-identical-state');assert.equal(room.record!.outcome!.length,count);assert.equal(aiSeatToAct(room),null);
 // A bonus mine is still a constructed colony; expanded candidates can prefer it.
 assert.ok(types.has('PASS')&&(types.has('BUILD_MINE')||types.has('CHOOSE_MINE'))&&types.has('END_TURN'));assert.equal(room.game!.round.number,6);
 const exported=aiMatchExport(room);assert.deepEqual(replayGame(exported.replay),room.game);assert.ok(!JSON.stringify(exported).includes('credential'));
 assert.deepEqual(exported.record.outcome?.map(x=>x.vp),room.game!.players.map(p=>p.resources.vp));
});
for(const mode of ['base','lost-fleet'] as const)test(`human + 3 AI ${mode}: human commands and AI commands finish the same game`,()=>{
 let r=ready(mode,4,'opponents'),human=0,ai=0,responses=0;
 for(let i=0;r.game!.round.phase!=='ended';i++){
  assert.ok(i<1500);const owner=actingPlayer(r.game!),d=chooseAiDecision(r.game!,settings);
  if(owner==='p1'){
   assert.equal(aiSeatToAct(r),null,'scheduler waits for the human');assert.throws(()=>applyAiDecision(r,r.revision,d));
   if(r.game!.action.pendingPower.length)responses++;
   r=applyRoomCommand(r,'host',r.revision,d.command);human++;
  }else{assert.throws(()=>applyRoomCommand(r,'host',r.revision,d.command));r=applyAiDecision(r,r.revision,d);ai++;}
 }
 assert.ok(human>10&&ai>30);assert.equal(r.record!.source,'human-ai');assert.deepEqual(replayGame(aiMatchExport(r).replay),r.game);
 console.log(`${mode} mixed room: ${human} human commands, ${ai} AI commands, ${responses} human power responses`);
});
test('passed human still owns a passive power response; no candidates/unknown policy leave input unchanged',()=>{
 let r=ready('base',2,'opponents');
 while(currentStep(r.game!)){const d=chooseAiDecision(r.game!,settings);r=d.playerId==='p1'?applyRoomCommand(r,'host',r.revision,d.command):applyAiDecision(r,r.revision,d);}
 while(r.game!.round.phase!=='action'){const d=chooseAiDecision(r.game!,settings);r=d.playerId==='p1'?applyRoomCommand(r,'host',r.revision,d.command):applyAiDecision(r,r.revision,d);}
 const g=r.game!;g.main.passed=['p1'];g.action.currentPlayerId='p2';g.action.pendingPower=[{playerId:'p1',power:2}];
 assert.equal(actingPlayer(g),'p1');assert.equal(aiSeatToAct(r),null);
 const a=getLegalGameActions(g).find(a=>a.type==='RESOLVE_POWER'&&!a.accept)!;assert.ok(a);const before=structuredClone(g);
 assert.throws(()=>chooseAiDecision(g,{...settings,policyVersion:'unknown'}));assert.deepEqual(g,before);
 const next=applyRoomCommand(r,'host',r.revision,{kind:'action',action:a});assert.equal(next.game!.action.pendingPower.length,0);assert.equal(aiSeatToAct(next)?.playerId,'p2');
});
for(const f of FACTIONS)test(`baseline faction ${f.id}: setup and every generated pending choice through first main action`,()=>{
 const other=FACTIONS.find(x=>!x.expansion&&x.boardId!==f.boardId)!;
 let s=createInitialGame(generateMap({rulesMode:f.expansion?'lost-fleet':'base',playerCount:2,seed:'faction-audit'}),createPlayers([f.id,other.id]),'p1');
 let room=ready(f.expansion?'lost-fleet':'base',2);room.game=s;room.record!.initialState=structuredClone(s);
 for(let i=0;i<150;i++){
  const d=chooseAiDecision(room.game!,settings);room=applyAiDecision(room,room.revision,d);
  if(room.game!.round.phase==='action'&&room.game!.main.postAction&&!room.game!.main.pending.length)break;
 }
 assert.equal(room.game!.round.phase,'action');assert.ok(room.game!.history!.some(h=>['BUILD_MINE','UPGRADE','RESEARCH','PUBLIC_ACTION','EXPLORE','SPECIAL_ACTION','GAIA_PROJECT','ARTIFACT','FORM_FEDERATION'].includes(h.type)));
 assert.deepEqual(replayGame(aiMatchExport(room).replay),room.game);
});
