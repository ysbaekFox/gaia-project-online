import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoom,joinRoom,startRoom,roomView,applyRoomCommand,actingPlayer} from '../src/multiplayer/room.ts';
import type {Room} from '../src/multiplayer/room.ts';
import {currentStep,legalInitialCells} from '../src/game/setup.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {previewIncomePlan} from '../src/ui/income-plan.ts';
import {incomeOptions,roundPlayer} from '../src/game/round.ts';
import {stageAction,draftState,confirmDraft} from '../src/ui/action-draft.ts';
import type {ActionDraft} from '../src/ui/action-draft.ts';
function ready(mode:'base'|'lost-fleet',count:2|3|4){let r=createRoom('1234abcd','방장','p1',mode,count);for(let i=2;i<=count;i++)r=joinRoom(r,`참가자 ${i}`,`p${i}`);return startRoom(r,'p1',r.revision,'rooms');}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`room ${mode}/${count}: all seats, authorized setup, income, atomic draft, replay`,()=>{
 let room=ready(mode,count);assert.equal(room.members.length,count);
 assert.ok(!JSON.stringify(roomView(room,'p1')).includes('credential'));
 assert.throws(()=>roomView(room,'intruder'));
 while(currentStep(room.game!)){
  const game=room.game!,step=currentStep(game)!,action={type:'place-initial-structure' as const,ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]};
  const command={kind:'placement' as const,action},before=JSON.stringify(room),other=step.ownerId==='p1'?'p2':'p1';
  assert.throws(()=>applyRoomCommand(room,other,room.revision,command));assert.equal(JSON.stringify(room),before);
  const next=applyRoomCommand(room,step.ownerId,room.revision,command);
  assert.throws(()=>applyRoomCommand(next,step.ownerId,room.revision,command));room=next;
 }
 for(let n=0;room.game!.round.phase!=='action';n++){
  assert.ok(n<100);const game=room.game!,owner=actingPlayer(game),action=getLegalGameActions(game)[0];assert.ok(action);
  if(action.type==='RESOLVE_INCOME'){
   let plan=previewIncomePlan(game,[]);
   while(!plan.complete){const icon=plan.state.round.pendingIncome.find(i=>i.playerId===owner)!;plan=previewIncomePlan(game,[...plan.selections,{iconId:icon.id,power:incomeOptions(plan.state,icon)[0]}]);}
   room=applyRoomCommand(room,owner,room.revision,{kind:'income',actions:plan.actions});
  }else room=applyRoomCommand(room,owner,room.revision,{kind:'action',action});
 }
 const base=room.game!,owner=actingPlayer(base);base.players.find(p=>p.id===owner)!.resources.knowledge=12;
 const research=getLegalGameActions(base).find(a=>a.type==='RESEARCH');assert.ok(research);
 let draft=stageAction(base,null,research);
 while(draftState(draft).main.pending.length){const a=getLegalGameActions(draftState(draft))[0];assert.equal(a.playerId,owner);draft=stageAction(base,draft,a);}
 const original=JSON.stringify(room);
 const tampered=structuredClone(draft.actions);tampered[0].playerId=owner==='p1'?'p2':'p1';
 assert.throws(()=>applyRoomCommand(room,owner,room.revision,{kind:'draft',actions:tampered}));assert.equal(JSON.stringify(room),original);
 const next=applyRoomCommand(room,owner,room.revision,{kind:'draft',actions:draft.actions});
 assert.deepEqual(next.game,confirmDraft(base,draft));assert.deepEqual(JSON.parse(JSON.stringify(next)),next);
 assert.throws(()=>applyRoomCommand(next,owner,room.revision,{kind:'draft',actions:draft.actions}));
});
test('lobby rejects invalid configuration, full/started rooms, non-host start and early start',()=>{
 assert.throws(()=>createRoom('r',' ','secret','base',2));assert.throws(()=>createRoom('r','x','secret','bad' as any,2));
 let r=createRoom('r','host','one','base',2);assert.throws(()=>startRoom(r,'one',r.revision,'seed'));
 r=joinRoom(r,'guest','two');assert.throws(()=>joinRoom(r,'third','three'));assert.throws(()=>startRoom(r,'two',r.revision,'seed'));assert.throws(()=>startRoom(r,'one',0,'seed'));
 r=startRoom(r,'one',r.revision,'seed');assert.throws(()=>joinRoom(r,'third','three'));assert.throws(()=>startRoom(r,'one',r.revision,'seed'));
});
test('power response belongs to the responder, not the active builder',()=>{
 const room=ready('base',2),game=room.game!;game.placement.status='complete';game.placement.index=game.placement.steps.length;game.round.phase='action';game.action.currentPlayerId='p1';
 game.action.pendingPower=[{playerId:'p2',power:2} as any];
 const action=getLegalGameActions(game).find(a=>a.type==='RESOLVE_POWER'&&!a.accept)!;assert.ok(action);assert.equal(actingPlayer(game),'p2');
 assert.throws(()=>applyRoomCommand(room,'p1',room.revision,{kind:'action',action}));
 const next=applyRoomCommand(room,'p2',room.revision,{kind:'action',action});assert.equal(next.game!.action.pendingPower.length,0);
});
test('full-table passes transfer income authority and continue into round two',()=>{
 let room=ready('base',2);
 while(currentStep(room.game!)){const s=currentStep(room.game!)!;room=applyRoomCommand(room,s.ownerId,room.revision,{kind:'placement',action:{type:'place-initial-structure',ownerId:s.ownerId,stepIndex:room.game!.placement.index,structureType:s.structureType,position:legalInitialCells(room.game!)[0]}});}
 function finishIncome(r:Room){for(let i=0;r.game!.round.phase!=='action';i++){assert.ok(i<100);r=applyRoomCommand(r,actingPlayer(r.game!),r.revision,{kind:'action',action:getLegalGameActions(r.game!)[0]});}return r;}
 room=finishIncome(room);
 const initialRound=room.game!.round.number;
 for(let n=0;n<2;n++){
  const owner=actingPlayer(room.game!),pass=getLegalGameActions(room.game!).find(a=>a.type==='PASS')!;
  room=applyRoomCommand(room,owner,room.revision,{kind:'draft',actions:[pass]});
  if(n===0)assert.equal(room.game!.round.number,initialRound);
 }
 assert.equal(room.game!.round.number,initialRound+1);room=finishIncome(room);assert.equal(room.game!.round.phase,'action');
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`solo room ${mode}/${count}: host starts alone and controls every seat`,()=>{
 let room=createRoom('solo','혼자','host',mode,count,true);
 assert.throws(()=>joinRoom(room,'guest','guest'));
 room=startRoom(room,'host',0,'solo-rooms');assert.equal(room.members.length,1);assert.equal(room.game!.players.length,count);
 const actors=new Set<string>();
 while(currentStep(room.game!)){
  const step=currentStep(room.game!)!;actors.add(step.ownerId);
  room=applyRoomCommand(room,'host',room.revision,{kind:'placement',action:{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:room.game!.placement.index,structureType:step.structureType,position:legalInitialCells(room.game!)[0]}});
 }
 assert.equal(actors.size,count);
 for(let n=0;room.game!.round.phase!=='action';n++){assert.ok(n<100);const action=getLegalGameActions(room.game!)[0];room=applyRoomCommand(room,'host',room.revision,{kind:'action',action});}
 const pass=getLegalGameActions(room.game!).find(a=>a.type==='PASS')!;
 assert.throws(()=>applyRoomCommand(room,'guest',room.revision,{kind:'draft',actions:[pass]}));
 room=applyRoomCommand(room,'host',room.revision,{kind:'draft',actions:[pass]});
 assert.notEqual(actingPlayer(room.game!),pass.playerId);
 const next=getLegalGameActions(room.game!).find(a=>a.type==='PASS')!;
 room=applyRoomCommand(room,'host',room.revision,{kind:'draft',actions:[next]});
 const restored=JSON.parse(JSON.stringify(room));assert.equal(roomView(restored,'host').solo,true);
});
