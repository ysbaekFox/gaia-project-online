import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameSetup,currentStep,applyInitialPlacement,legalInitialCells} from '../src/game/setup.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import type {GameState} from '../src/game/setup.ts';
import {stageAction,rewindDraft,confirmDraft,draftState,draftCanContinue} from '../src/ui/action-draft.ts';
import {finishRoundOne} from './round-helpers.ts';
import {previewMainAction,actionLabel} from '../src/game/main-actions.ts';
function fixture(rulesMode:'base'|'lost-fleet',playerCount:2|3|4){
 let s=createGameSetup({rulesMode,playerCount,seed:'draft'});
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);
 for(const p of s.players){p.resources={ore:15,credits:30,knowledge:15,qic:20,vp:40};p.power.bowls=[12,12,12];}
 return s;
}
function request(s:GameState,id:string,type:'FREE_ACTION'|'PUBLIC_ACTION'='PUBLIC_ACTION'):GameAction{return {type,id,playerId:s.action.currentPlayerId,turn:s.action.turn,revision:s.main.revision};}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`draft ${mode}/${count}: staged costs, back, reset, replay, confirm and stale rejection`,()=>{
 const base=fixture(mode,count),original=JSON.stringify(base);
 const first=stageAction(base,null,request(base,'ore-credit','FREE_ACTION'));
 const second=stageAction(base,first,request(draftState(first),'power-ore'));
 assert.equal(JSON.stringify(base),original);
 assert.equal(draftState(second).main.used.includes('power-ore'),true);
 const back=rewindDraft(second,1)!;assert.deepEqual(draftState(back),draftState(first));
 assert.ok(!draftState(back).main.used.includes('power-ore'));
 assert.equal(rewindDraft(second,0),null);assert.equal(JSON.stringify(base),original);
 let expected=base;for(const action of second.actions)expected=executeGameAction(expected,action);
 assert.equal(expected.action.turn,base.action.turn);assert.equal(expected.main.postAction,true);
 assert.deepEqual(confirmDraft(base,second),expected);
 assert.deepEqual(confirmDraft(JSON.parse(original),JSON.parse(JSON.stringify(second))),expected);
 assert.throws(()=>confirmDraft({...base,action:{...base.action,turn:999}},second));
 const bad=request(draftState(first),'power-ore');bad.turn=-1;
 assert.throws(()=>stageAction(base,first,bad));assert.equal(first.actions.length,1);
});
test('technology and research follow-ups must finish before confirm; back restores supply and pending choice',()=>{
 const base=fixture('base',2);
 const first=stageAction(base,null,request(base,'qic-tech'));
 assert.equal(draftState(first).main.pending[0].kind,'technology');assert.throws(()=>confirmDraft(base,first));
 const tech=getLegalGameActions(draftState(first)).find(a=>a.type==='CHOOSE_TECH')!;assert.ok(tech);
 const second=stageAction(base,first,tech);
 assert.ok(draftState(second).main.technologies[tech.playerId].length>base.main.technologies[tech.playerId].length);
 assert.deepEqual(draftState(rewindDraft(second,1)!),draftState(first));
 let draft=second;
 while(draftState(draft).main.pending.length){const next=getLegalGameActions(draftState(draft))[0];assert.ok(next);draft=stageAction(base,draft,next);}
 assert.equal(confirmDraft(base,draft).action.turn,base.action.turn);assert.equal(confirmDraft(base,draft).main.postAction,true);
});
test('pass is only a preview until confirmation and cannot run the next player action',()=>{
 const base=fixture('base',2),action=getLegalGameActions(base).find(a=>a.type==='PASS')!;
 const draft=stageAction(base,null,action);assert.equal(draftCanContinue(draft),false);
 assert.ok(!base.main.passed.includes(action.playerId));
 assert.throws(()=>stageAction(base,draft,request(draftState(draft),'power-ore')));
 assert.ok(confirmDraft(base,draft).main.passed.includes(action.playerId));
});
test('opponent power response is held until confirmation and the offered build can be rolled back',()=>{
 const base=fixture('base',2),owner=base.action.currentPlayerId;
 const building=base.structures.find(s=>s.ownerId===owner)!;building.type='mine';
 const opponent=base.structures.find(s=>s.ownerId!==owner)!;
 opponent.position={q:building.position.q+1,r:building.position.r};
 const draft=stageAction(base,null,{type:'UPGRADE',to:'tradingStation',position:building.position,playerId:owner,turn:base.action.turn,revision:base.main.revision});
 assert.ok(draftState(draft).action.pendingPower.length);
 assert.equal(base.action.pendingPower.length,0);assert.equal(building.type,'mine');
 assert.equal(draftCanContinue(draft),false);assert.equal(rewindDraft(draft,0),null);
 const committed=confirmDraft(base,draft);
 assert.ok(committed.action.pendingPower.length);assert.equal(committed.action.currentPlayerId,owner);
 assert.equal(committed.structures.find(s=>s.id===building.id)!.type,'tradingStation');
});
test('last pass previews next-round income without committing it and reset restores the previous round',()=>{
 let base=fixture('base',2);
 base=executeGameAction(base,getLegalGameActions(base).find(a=>a.type==='PASS')!);
 const original=JSON.stringify(base),pass=getLegalGameActions(base).find(a=>a.type==='PASS')!;
 const draft=stageAction(base,null,pass);
 assert.equal(draftState(draft).round.number,2);assert.equal(draftCanContinue(draft),false);
 assert.equal(base.round.number,1);assert.equal(JSON.stringify(base),original);
 assert.equal(rewindDraft(draft,0),null);
 const confirmed=confirmDraft(base,draft);assert.equal(confirmed.round.number,2);assert.equal(confirmed.round.phase,'income');
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`build confirmation ${mode}/${count}: free actions remain until explicit end turn`,()=>{
 const base=fixture(mode,count),owner=base.action.currentPlayerId;
 const build=getLegalGameActions(base).find(a=>a.type==='BUILD_MINE');assert.ok(build);
 let state=confirmDraft(base,stageAction(base,null,build));
 assert.equal(state.action.currentPlayerId,owner);assert.equal(state.action.turn,base.action.turn);
 while(state.action.pendingPower.length){const decline=getLegalGameActions(state).find(a=>a.type==='RESOLVE_POWER'&&!a.accept)!;assert.ok(decline);state=executeGameAction(state,decline);}
 assert.equal(state.action.currentPlayerId,owner);assert.equal(state.main.postAction,true);
 assert.ok(!getLegalGameActions(state).some(a=>a.type==='BUILD_MINE'||a.type==='RESEARCH'));
 const free=getLegalGameActions(state).find(a=>a.type==='FREE_ACTION');assert.ok(free);
 state=confirmDraft(state,stageAction(state,null,free));assert.equal(state.action.currentPlayerId,owner);assert.equal(state.action.turn,base.action.turn);
 const end=getLegalGameActions(state).find(a=>a.type==='END_TURN');assert.ok(end);state=executeGameAction(state,end);
 assert.notEqual(state.action.currentPlayerId,owner);assert.equal(state.action.turn,base.action.turn+1);
});

for(const mode of ['base','lost-fleet'] as const)test(`repeat free exchanges ${mode}: current revision, resource limit, undo and batch confirmation`,()=>{
 const base=fixture(mode,2),owner=base.players.find(p=>p.id===base.action.currentPlayerId)!;
 owner.resources.ore=3;owner.resources.credits=10;
 let draft=stageAction(base,null,request(base,'ore-credit','FREE_ACTION'));
 for(let i=0;i<2;i++){
  assert.ok(draftCanContinue(draft));
  const state=draftState(draft);
  draft=stageAction(base,draft,request(state,'ore-credit','FREE_ACTION'));
 }
 const state=draftState(draft),player=state.players.find(p=>p.id===owner.id)!;
 assert.equal(player.resources.ore,0);assert.equal(player.resources.credits,13);
 assert.equal(state.action.turn,base.action.turn);assert.equal(state.main.postAction,false);
 assert.ok(!getLegalGameActions(state).some(a=>a.type==='FREE_ACTION'&&a.id==='ore-credit'));
 assert.throws(()=>stageAction(base,draft,request(state,'ore-credit','FREE_ACTION')));
 const undone=rewindDraft(draft,2)!;
 assert.equal(draftState(undone).players.find(p=>p.id===owner.id)!.resources.ore,1);
 assert.ok(getLegalGameActions(draftState(undone)).some(a=>a.type==='FREE_ACTION'&&a.id==='ore-credit'));
 assert.deepEqual(confirmDraft(base,draft),state);
 assert.equal(owner.resources.ore,3);assert.equal(owner.resources.credits,10);
});

for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`quantity exchange ${mode}/${count}: one draft and history entry, atomic failure`,()=>{
 const base=fixture(mode,count),owner=base.players.find(p=>p.id===base.action.currentPlayerId)!;
 owner.resources.knowledge=3;owner.resources.credits=10;
 const action={...request(base,'knowledge-credit','FREE_ACTION'),type:'FREE_ACTION' as const,id:'knowledge-credit',count:2};
 assert.equal(actionLabel(action),'지식 2 → 크레딧 2');
 const preview=previewMainAction(base,action);assert.ok(preview.legal);assert.deepEqual(preview.cost,{knowledge:2});
 const draft=stageAction(base,null,action),state=confirmDraft(base,draft),p=state.players.find(p=>p.id===owner.id)!;
 assert.equal(draft.actions.length,1);assert.equal(draft.states.length,1);
 assert.equal(state.history.length,base.history.length+1);assert.equal(state.history.at(-1)!.label,'지식 2 → 크레딧 2');
 assert.equal(p.resources.knowledge,1);assert.equal(p.resources.credits,12);
 assert.equal(state.action.turn,base.action.turn);assert.equal(state.main.postAction,false);
 assert.equal(rewindDraft(draft,0),null);assert.equal(owner.resources.knowledge,3);
 const original=JSON.stringify(base);
 for(const invalid of [0,-1,1.5,4,101,NaN,Infinity,null,'2']){
  const bad={...action,count:invalid as number};
  assert.equal(previewMainAction(base,bad).legal,false);
  assert.throws(()=>executeGameAction(base,bad));
  assert.equal(JSON.stringify(base),original);
 }
 assert.equal(actionLabel({...action,id:'hadsch-ore',count:3}),'크레딧 9 → 광석 3');
});
