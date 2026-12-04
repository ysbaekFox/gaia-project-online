import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {finishRoundOne} from './round-helpers.ts';
import {getLegalMainActions,previewMainAction,actionLabel} from '../src/game/main-actions.ts';
import type {MainAction} from '../src/game/main-actions.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {validateRecordedRequest} from '../src/game/state-validation.ts';
import {stageAction,rewindDraft,confirmDraft,draftState} from '../src/ui/action-draft.ts';
import {encodeStructuredAction,STRUCTURED_LAYOUT} from '../src/ai/structured-encoding.ts';
import {semanticActionKey} from '../src/ai/model-encoding.ts';
function fixture(mode:'base'|'lost-fleet',count:2|3|4){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'nevlas-free'}),createPlayers((['nevlas','xenos','ambas','terrans'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);const p=s.players[0],mine=s.structures.find(x=>x.ownerId===p.id)!;
 mine.type='planetaryInstitute';p.supply.mine++;p.supply.planetaryInstitute--;
 p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};p.power.bowls=[0,0,12];return s;
}
const exchanges=[
 ['power-credit','nevlas',1,{credits:2},'III 토큰 1 → 크레딧 2'],
 ['power-ore','nevlas',3,{ore:2},'III 토큰 3 → 광석 2'],
 ['power-knowledge','nevlas',2,{knowledge:1},'III 토큰 2 → 지식 1'],
 ['power-qic','nevlas',2,{qic:1},'III 토큰 2 → QIC 1'],
 ['power-ore','nevlas-ore-credit',2,{ore:1,credits:1},'III 토큰 2 → 광석 1 · 크레딧 1'],
] as const;
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: Nevlas institute exchanges share query/preview/execution, amounts and rejection`,()=>{
 const s=fixture(mode,count),original=JSON.stringify(s),legal=getLegalMainActions(s);
 for(const [id,powerExchange,tokens,rewards,label] of exchanges){
  const action=legal.find(a=>a.type==='FREE_ACTION'&&a.id===id&&a.powerExchange===powerExchange)!;assert.ok(action);assert.equal(actionLabel(action),label);
  for(const quantity of [1,3]){
   const a={...action,count:quantity} as MainAction;validateRecordedRequest(a,'request');
   const preview=previewMainAction(s,a);assert.equal(preview.legal,true);assert.equal(preview.cost!.power,tokens*2*quantity);
   const next=executeGameAction(s,a);assert.deepEqual(next.players[0].power.bowls,[tokens*quantity,0,12-tokens*quantity]);
   for(const [resource,amount] of Object.entries(rewards))assert.equal(next.players[0].resources[resource as keyof typeof rewards],amount*quantity);
   assert.equal(next.action.currentPlayerId,s.action.currentPlayerId);assert.equal(next.action.turn,s.action.turn);
   assert.deepEqual(executeGameAction(JSON.parse(original),JSON.parse(JSON.stringify(a))),next);
   assert.equal(next.history!.at(-1)!.label,actionLabel(a));
  }
  const low=structuredClone(s);low.players[0].power.bowls=[0,0,tokens-1];const before=JSON.stringify(low);
  assert.equal(previewMainAction(low,action).legal,false);assert.throws(()=>executeGameAction(low,action));assert.equal(JSON.stringify(low),before);
  assert.ok(!getLegalMainActions(low).some(a=>semanticActionKey(a)===semanticActionKey(action)));
  for(const invalid of ['no-institute','other-faction'] as const){const denied=structuredClone(s);if(invalid==='no-institute')denied.structures.find(x=>x.type==='planetaryInstitute'&&x.ownerId==='p1')!.type='mine';else denied.players[0].factionId='terrans';assert.equal(previewMainAction(denied,action).legal,false);assert.throws(()=>executeGameAction(denied,action));assert.ok(!getLegalMainActions(denied).some(a=>a.type==='FREE_ACTION'&&a.powerExchange));}
 }
 assert.equal(JSON.stringify(s),original);
 const mixed=legal.find(a=>a.type==='FREE_ACTION'&&a.powerExchange==='nevlas-ore-credit')!;
 const draft=stageAction(s,null,mixed);assert.equal(draftState(draft).players[0].resources.ore,1);assert.equal(rewindDraft(draft,0),null);assert.equal(confirmDraft(s,draft).players[0].resources.credits,1);
 const afterMain=structuredClone(s);afterMain.main.postAction=true;assert.ok(getLegalMainActions(afterMain).some(a=>a.type==='FREE_ACTION'&&a.powerExchange==='nevlas-ore-credit'));
 const doubleOre=legal.find(a=>a.type==='FREE_ACTION'&&a.id==='power-ore'&&a.powerExchange==='nevlas')!;
 assert.notDeepEqual(encodeStructuredAction(s,mixed),encodeStructuredAction(s,doubleOre));
 assert.equal(encodeStructuredAction(s,mixed).length,STRUCTURED_LAYOUT.actionVectorSize);
});
test('Nevlas power spending, token transfer and legacy recorded exchanges remain distinct',()=>{
 const s=fixture('base',2),base={playerId:'p1',turn:s.action.turn,revision:s.main.revision};
 const legacy=executeGameAction(s,{...base,type:'FREE_ACTION',id:'power-credit'});assert.equal(legacy.players[0].resources.credits,1);assert.deepEqual(legacy.players[0].power.bowls,[1,0,11]);
 const moved=executeGameAction(s,{...base,type:'FREE_ACTION',id:'nevlas'});assert.equal(moved.players[0].resources.knowledge,1);assert.equal(moved.players[0].gaiaPower,s.players[0].gaiaPower+1);
 s.players[0].power.bowls=[0,0,4];const publicAction=executeGameAction(s,{...base,type:'PUBLIC_ACTION',id:'power-knowledge3',holdTurn:true});assert.equal(publicAction.players[0].resources.knowledge,3);assert.deepEqual(publicAction.players[0].power.bowls,[4,0,0]);
 assert.ok(!getLegalMainActions(publicAction).some(a=>a.type==='FREE_ACTION'&&a.powerExchange),'unused odd power cannot fund another action');
 const forged={...base,type:'FREE_ACTION',id:'ore-credit',powerExchange:'nevlas'} as MainAction;assert.equal(previewMainAction(s,forged).legal,false);
 assert.throws(()=>validateRecordedRequest({...forged,powerExchange:'unknown'},'request'));
});
