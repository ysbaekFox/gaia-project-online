import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGameSetup} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {playerIncome,turnLabel} from '../src/ui/player-display.ts';

test('forecast excludes unselected boosters and converts Gleens QIC income without mutating state',()=>{
  const game=createGameSetup({rulesMode:'base',playerCount:2,seed:'display'});
  game.players=createPlayers(['gleens','itars']);
  const p=game.players[0],before=JSON.stringify(game);
  assert.deepEqual(playerIncome(game,p).resource,{ore:1,credits:0,knowledge:1,qic:0});
  assert.equal(playerIncome(game,p).received,false);assert.equal(JSON.stringify(game),before);
  game.round.selectedBoosters[p.id]='base-02';
  assert.deepEqual(playerIncome(game,p).resource,{ore:2,credits:2,knowledge:1,qic:0});
  assert.equal(playerIncome(game,game.players[1]).tokens,1);
});
test('received income uses actual capped deltas and remains historical after later spending',()=>{
  const game=createGameSetup({rulesMode:'base',playerCount:2,seed:'display'}),p=game.players[0];
  game.round.incomeApplied=true;
  game.round.incomeRecords=[{playerId:p.id,sources:[{id:'board',name:'기본',income:{ore:4,credits:5,knowledge:3,qic:1}}],before:{resources:{ore:14,credits:29,knowledge:15,qic:2,vp:10},power:structuredClone(p.power)},after:{resources:{ore:15,credits:30,knowledge:15,qic:3,vp:10},power:structuredClone(p.power)}}];
  p.resources.ore=9;p.resources.credits=20;
  assert.deepEqual(playerIncome(game,p).resource,{ore:1,credits:1,knowledge:0,qic:1});
  assert.equal(playerIncome(game,p).received,true);
});
test('pending token income and charge stay separate from processed power icons',()=>{
  const game=createGameSetup({rulesMode:'base',playerCount:2,seed:'power-display'}),p=game.players[0];
  const snap={resources:structuredClone(p.resources),power:structuredClone(p.power)};
  game.round.incomeRecords=[{playerId:p.id,sources:[{id:'board',name:'보드',income:{tokens:1,charge:4}}],before:snap,after:structuredClone(snap)}];
  game.round.pendingIncome=[{id:'token',playerId:p.id,source:'보드',kind:'tokens',amount:1},{id:'charge',playerId:p.id,source:'보드',kind:'charge',amount:4}];
  assert.equal(playerIncome(game,p).pendingTokens,1);assert.equal(playerIncome(game,p).pendingCharge,4);
  game.round.pendingIncome.shift();
  assert.equal(playerIncome(game,p).pendingTokens,0);assert.equal(playerIncome(game,p).pendingCharge,4);
});
test('one turn label uses faction name, with player number only when needed',()=>{
  const game=createGameSetup({rulesMode:'base',playerCount:2,seed:'turn-display'});
  game.players=createPlayers(['itars','terrans']);
  assert.equal(turnLabel(game,game.players[0]),'아이타 차례');
  game.players[1].factionId='itars';assert.equal(turnLabel(game,game.players[1]),'P2 아이타 차례');
});
