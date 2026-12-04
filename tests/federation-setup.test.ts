import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameSetup,currentStep,applyInitialPlacement,legalInitialCells} from '../src/game/setup.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {finishRoundOne} from './round-helpers.ts';
import {federationFile} from '../src/game/federation-assets.ts';
const ids=['knowledge','ore','credits','qic','tokens','vp'];
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`reserved federation ${rulesMode}/${playerCount}: setup, replay, level 5 claim`,()=>{
 let game=createGameSetup({rulesMode,playerCount,seed:'reserved-federation'});
 const reserved=game.main.reservedFederation;
 assert.ok(ids.includes(reserved));
 for(const id of ids){assert.equal(game.main.federationSupply[id],id===reserved?2:3);assert.match(federationFile(id)!,/^federation_tokens\/base\/.+\.png$/);}
 const replay=JSON.parse(JSON.stringify(game));
 assert.deepEqual(replay.main,game.main);
 while(currentStep(game)){const step=currentStep(game)!;game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]});}
 game=finishRoundOne(game);
 const p=game.players.find(p=>p.id===game.action.currentPlayerId)!;p.research.terraforming=4;p.resources.knowledge=10;
 game.main.federationTokens[p.id]=[];
 assert.ok(!getLegalGameActions(game).some(a=>a.type==='RESEARCH'&&a.track==='terraforming'));
 game.main.federationTokens[p.id]=[{id:'ore',green:true,source:'federation'}];
 const action=getLegalGameActions(game).find(a=>a.type==='RESEARCH'&&a.track==='terraforming');assert.ok(action);
 const next=executeGameAction(game,{...action,holdTurn:true});
 assert.equal(next.players.find(x=>x.id===p.id)!.research.terraforming,5);
 assert.equal(next.main.federationTokens[p.id][0].green,false);
 assert.deepEqual(next.main.federationTokens[p.id][1],{id:reserved,green:reserved!=='vp',source:'research'});
 assert.deepEqual(next.main.federationSupply,game.main.federationSupply);
 assert.equal(game.players.find(x=>x.id===p.id)!.research.terraforming,4);
 assert.ok(!getLegalGameActions(next).some(a=>a.type==='RESEARCH'&&a.track==='terraforming'));
});
test('different setup seeds draw different base federation rewards',()=>{
 const chosen=new Set(Array.from({length:20},(_,i)=>createGameSetup({rulesMode:'base',playerCount:2,seed:`federation-${i}`}).main.reservedFederation));
 assert.ok(chosen.size>1);assert.ok([...chosen].every(id=>ids.includes(id)));
});
