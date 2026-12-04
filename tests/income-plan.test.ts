import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameSetup,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {incomeOptions} from '../src/game/round.ts';
import {previewIncomePlan,confirmIncomePlan} from '../src/ui/income-plan.ts';
function fixture(mode:'base'|'lost-fleet',count:2|3|4){
 let s=createGameSetup({rulesMode:mode,playerCount:count,seed:'income-plan'});
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,structureType:step.structureType,stepIndex:s.placement.index,position:legalInitialCells(s)[0]});}
 while(s.round.phase==='booster-selection')s=executeGameAction(s,getLegalGameActions(s)[0]);
 s.players[0].power={bowls:[0,1,0],brainstone:null};
 s.round.pendingIncome=[{id:'tokens',playerId:s.players[0].id,source:'토큰',kind:'tokens',amount:1},{id:'charge',playerId:s.players[0].id,source:'충전',kind:'charge',amount:2},{id:'other',playerId:s.players[1].id,source:'충전',kind:'charge',amount:1}];
 return s;
}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`income plan ${mode}/${count}: select, deselect, renumber, confirm once`,()=>{
 const base=fixture(mode,count),original=JSON.stringify(base),[tokens,charge]=base.round.pendingIncome;
 const first=previewIncomePlan(base,[{iconId:tokens.id,power:incomeOptions(base,tokens)[0]}]);
 const second=previewIncomePlan(base,[...first.selections,{iconId:charge.id,power:incomeOptions(first.state,charge)[0]}]);
 assert.ok(second.complete);assert.equal(JSON.stringify(base),original);
 assert.deepEqual(second.selections.map(s=>s.iconId),['tokens','charge']);
 const removed=previewIncomePlan(base,second.selections.filter(s=>s.iconId!=='tokens'));
 assert.deepEqual(removed.selections.map(s=>s.iconId),['charge']);assert.ok(!removed.complete);
 const reordered=previewIncomePlan(base,[...removed.selections,{iconId:tokens.id,power:incomeOptions(removed.state,tokens)[0]}]);
 assert.ok(reordered.complete);assert.notDeepEqual(reordered.state.players[0].power,second.state.players[0].power);
 assert.equal(previewIncomePlan(base,[]).state,base);
 assert.throws(()=>confirmIncomePlan(base,first.actions));assert.equal(JSON.stringify(base),original);
 const result=confirmIncomePlan(base,second.actions);assert.deepEqual(result,second.state);
 assert.deepEqual(result.round.pendingIncome.map(i=>i.id),['other']);
 assert.equal(result.history!.length,base.history!.length+2);
 assert.throws(()=>confirmIncomePlan(result,second.actions));
 assert.deepEqual(confirmIncomePlan(JSON.parse(original),JSON.parse(JSON.stringify(second.actions))),result);
});
test('removing a predecessor requires a fresh Brainstone choice if its previous outcome is no longer valid',()=>{
 const base=fixture('base',2);base.players[0].power={bowls:[0,3,0],brainstone:1};
 const [tokens,charge]=base.round.pendingIncome;
 const first=previewIncomePlan(base,[{iconId:tokens.id,power:incomeOptions(base,tokens)[0]}]);
 const options=incomeOptions(first.state,charge);assert.ok(options.length>1);
 const second=previewIncomePlan(base,[...first.selections,{iconId:charge.id,power:options[0]}]);assert.ok(second.complete);
 const removed=previewIncomePlan(base,second.selections.filter(s=>s.iconId!=='tokens'));
 assert.equal(removed.selections.length,0);assert.equal(removed.state,base);
});
