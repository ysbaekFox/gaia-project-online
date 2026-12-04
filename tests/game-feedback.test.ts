import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameSetup,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {gameFeedback} from '../src/ui/game-feedback.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {finishRoundOne} from './round-helpers.ts';
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`feedback ${mode}/${count}: committed placement, next input, resource/research changes`,()=>{
 let game=createGameSetup({rulesMode:mode,playerCount:count,seed:'feedback'});
 assert.equal(gameFeedback(null,game),null);assert.equal(gameFeedback(game,structuredClone(game)),null);
 const step=currentStep(game)!,position=legalInitialCells(game)[0],before=JSON.stringify(game);
 const next=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position});
 const feedback=gameFeedback(game,next)!;assert.ok(feedback);assert.equal(feedback.sound,'build');assert.deepEqual(feedback.positions,[{q:position.q,r:position.r}]);assert.equal(feedback.turnPlayer,currentStep(next)?.ownerId);assert.deepEqual(feedback.actors,[step.ownerId]);assert.equal(JSON.stringify(game),before);
 assert.equal(gameFeedback(next,JSON.parse(JSON.stringify(next))),null);assert.equal(gameFeedback(next,game),null);
 game=next;
 while(currentStep(game)){const s=currentStep(game)!;game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:s.ownerId,stepIndex:game.placement.index,structureType:s.structureType,position:legalInitialCells(game)[0]});}
 game=finishRoundOne(game);const owner=game.action.currentPlayerId,p=game.players.find(p=>p.id===owner)!;p.resources.knowledge=12;p.resources.ore=4;p.research.artificialIntelligence=0;
 const action=getLegalGameActions(game).find(a=>a.type==='RESEARCH'&&a.track==='artificialIntelligence')!;assert.ok(action);
 const after=executeGameAction(game,action),research=gameFeedback(game,after)!;
 assert.ok(research.research.some(c=>c.playerId===owner&&c.track==='artificialIntelligence'));
 assert.ok(research.resources.some(c=>c.playerId===owner&&c.resource==='knowledge'&&c.delta===-4));
 assert.ok(research.resources.some(c=>c.playerId===owner&&c.resource===(p.factionId==='gleens'?'ore':'qic')&&c.delta===1));assert.equal(research.sound,'research');
});
test('replaced games and unrelated history do not replay effects',()=>{
 const game=createGameSetup({rulesMode:'base',playerCount:2,seed:'feedback-one'}),other=createGameSetup({rulesMode:'base',playerCount:2,seed:'feedback-two'});
 const s=currentStep(other)!;const changed=applyInitialPlacement(other,{type:'place-initial-structure',ownerId:s.ownerId,stepIndex:0,structureType:s.structureType,position:legalInitialCells(other)[0]});
 assert.equal(gameFeedback(game,changed),null);assert.equal(gameFeedback(game,null),null);
});
test('power feedback follows changed bowls and Brainstone movement without highlighting the container',()=>{
 const before=createGameSetup({rulesMode:'base',playerCount:2,seed:'power-feedback'}),after=structuredClone(before);
 before.players[0].power={bowls:[0,4,0],brainstone:1};after.players[0].power={bowls:[0,2,2],brainstone:2};
 after.history=[{id:1,round:1,turn:0,playerId:'p1',type:'RESOLVE_POWER',label:'파워 충전',changes:[]}];
 assert.deepEqual(gameFeedback(before,after)!.power,[{playerId:'p1',zone:'II'},{playerId:'p1',zone:'III'}]);
 after.players[0].power={bowls:[0,4,0],brainstone:1};after.players[0].gaiaPower=before.players[0].gaiaPower+1;
 assert.deepEqual(gameFeedback(before,after)!.power,[{playerId:'p1',zone:'가이아'}]);
});
test('new action covers animate once, with a cover cue, and reset silently',()=>{
 const before=createGameSetup({rulesMode:'lost-fleet',playerCount:2,seed:'cover-feedback'}),after=structuredClone(before);
 before.main.used=['already-used'];after.main.used=['already-used','p1:tech-power','power-action'];
 after.history=[{id:1,round:1,turn:0,playerId:'p1',type:'SPECIAL_ACTION',label:'특별 행동',changes:[]}];
 assert.deepEqual(gameFeedback(before,after)!.covers,['p1:tech-power','power-action']);
 assert.equal(gameFeedback(before,after)!.sound,'cover');
 assert.equal(gameFeedback(after,structuredClone(after)),null);
 const reset=structuredClone(after);reset.main.used=[];reset.history.push({...reset.history[0],id:2,type:'END_TURN'});
 assert.deepEqual(gameFeedback(after,reset)!.covers,[]);
});
