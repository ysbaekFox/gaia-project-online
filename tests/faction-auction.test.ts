import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameSetup,createInitialGame,currentStep,applyInitialPlacement,legalInitialCells,placementSteps} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {beginFactionAuction,legalAuctionActions,biddingScore} from '../src/game/faction-auction.ts';
import type {AuctionAction} from '../src/game/faction-auction.ts';
import {getLegalGameActions,executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {validateGameState} from '../src/game/state-validation.ts';
import {serializeGameSnapshot} from '../src/game/snapshot.ts';
import {loadGameSnapshot} from '../src/game/load-snapshot.ts';
import {replayFromHistory,replayGame} from '../src/game/replay.ts';
import {finalScoreBonuses} from '../src/game/main-actions.ts';
import {createPlayers,FACTIONS} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
const fixture=(count:2|3|4=4)=>beginFactionAuction(createGameSetup({rulesMode:'lost-fleet',playerCount:count,seed:'auction'}));
function bid(s:GameState,amount:number){return executeGameAction(s,{type:'FACTION_BID',playerId:s.factionAuction!.currentPlayerId,revision:s.factionAuction!.revision,amount});}
function pass(s:GameState){return executeGameAction(s,{type:'FACTION_PASS',playerId:s.factionAuction!.currentPlayerId,revision:s.factionAuction!.revision});}
function choose(s:GameState,index=0){return executeGameAction(s,legalAuctionActions(s).filter(a=>a.type==='CHOOSE_FACTION')[index]);}
function finish(s:GameState){for(let i=0;s.round.phase==='faction-auction';i++){assert.ok(i<100);s=s.factionAuction!.status==='choosing'?choose(s,legalAuctionActions(s).length-1):pass(s);validateGameState(s);}return s;}
test('ascending bids cycle; passes exclude only this auction; winners choose and leave later auctions',()=>{
 let s=fixture();assert.equal(s.factionAuction!.currentPlayerId,'p1');assert.equal(currentStep(s),null);assert.deepEqual(legalInitialCells(s),[]);
 s=bid(s,4);assert.equal(s.factionAuction!.currentPlayerId,'p2');s=pass(s);s=bid(s,5);s=pass(s);assert.equal(s.factionAuction!.currentPlayerId,'p1');
 s=bid(s,7);assert.equal(s.factionAuction!.currentPlayerId,'p3');s=pass(s);assert.equal(s.factionAuction!.status,'choosing');assert.equal(s.factionAuction!.currentPlayerId,'p1');
 const available=legalAuctionActions(s);s=choose(s,available.length-1);assert.equal(biddingScore(s,'p1'),7);assert.deepEqual(s.players.map(p=>p.resources.vp),[10,10,10,10]);
 assert.equal(s.factionAuction!.currentPlayerId,'p2');assert.deepEqual(s.factionAuction!.passed,[]);assert.equal(s.factionAuction!.bid,0);
 assert.ok(!legalAuctionActions(s,'p1').length);const done=finish(s);assert.equal(currentStep(done)?.ownerId,placementSteps(done.map.rulesMode,done.players,done.firstPlayerId,done.playerOrder)[0].ownerId);
 assert.equal(done.players[0].factionId,(available.at(-1) as Extract<AuctionAction,{type:'CHOOSE_FACTION'}>).factionId);assert.equal(done.players[0].resources.vp,10);
});
test('wrong turn, stale/equal/negative/fractional bids, early choice and construction reject without mutation',()=>{
 let s=bid(fixture(),10);const before=JSON.stringify(s),a=s.factionAuction!;
 const bad:unknown[]=[{type:'FACTION_BID',playerId:a.currentPlayerId,revision:a.revision,amount:10},{type:'FACTION_BID',playerId:a.currentPlayerId,revision:a.revision,amount:-1},{type:'FACTION_BID',playerId:a.currentPlayerId,revision:a.revision,amount:10.5},{type:'FACTION_BID',playerId:a.currentPlayerId,revision:a.revision,amount:Infinity},{type:'FACTION_PASS',playerId:'p1',revision:a.revision},{type:'FACTION_PASS',playerId:a.currentPlayerId,revision:0},{type:'CHOOSE_FACTION',playerId:a.currentPlayerId,revision:a.revision,factionId:a.candidates[0]},{type:'FINISH_INCOME',playerId:a.currentPlayerId,revision:0}];
 for(const action of bad){assert.equal(previewGameAction(s,action as any).legal,false);assert.throws(()=>executeGameAction(s,action as any));assert.equal(JSON.stringify(s),before);}
 assert.throws(()=>applyInitialPlacement(s,{type:'place-initial-structure',ownerId:'p1',stepIndex:0,structureType:'mine',position:{q:0,r:0}}));
 s=pass(s);s=pass(s);s=pass(s);s=choose(s);s=pass(s);s=pass(s);assert.throws(()=>executeGameAction(s,{type:'CHOOSE_FACTION',playerId:s.factionAuction!.currentPlayerId,revision:s.factionAuction!.revision,factionId:s.factionAuction!.choices[0].factionId}));
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`auction ${mode}/${count}: preserves public setup, finalizes all faction starts, places initial structures`,()=>{
 let initial=createGameSetup({rulesMode:mode,playerCount:count,seed:`auction-${mode}-${count}`}),s=finish(beginFactionAuction(initial));
 assert.deepEqual(s.map,initial.map);for(const k of ['technologySlots','federationSupply','reservedFederation','artifacts','roundScoring','finalScoring','economySide'] as const)assert.deepEqual(s.main[k],initial.main[k]);assert.deepEqual(s.round.availableBoosters,initial.round.availableBoosters);assert.deepEqual(s.terraforming.colorOrder,initial.terraforming.colorOrder);
 for(const p of s.players){const original=initial.players.find(x=>x.factionId===p.factionId)!;assert.deepEqual(p.resources,original.resources);assert.deepEqual(p.research,original.research);assert.deepEqual(p.power,original.power);assert.equal(s.main.explored[p.id].includes('tfmars'),p.factionId==='moweyds');}
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});validateGameState(s);}
 assert.equal(s.round.phase,'booster-selection');assert.deepEqual(replayGame(replayFromHistory(beginFactionAuction(initial),s)),s);
});
test('auction state JSON round-trip and replay preserve bids, passes, choices and next player',()=>{
 const initial=fixture();let s=bid(initial,24);s=pass(s);s=bid(s,30);
 assert.deepEqual(loadGameSnapshot(serializeGameSnapshot(s)),s);assert.deepEqual(replayGame(replayFromHistory(initial,s)),s);
 s=pass(s);s=pass(s);s=choose(s);const restored=loadGameSnapshot(serializeGameSnapshot(s));assert.deepEqual(finish(restored),finish(s));
 assert.equal(biddingScore(finish(restored),'p3'),30);assert.equal(finish(restored).players[2].resources.vp,10);
});
test('all-pass fallback and last remaining player choose for zero without deadlock',()=>{
 let s=fixture(2);s=pass(s);assert.equal(s.factionAuction!.status,'choosing');assert.equal(s.factionAuction!.currentPlayerId,'p2');s=choose(s);assert.equal(s.factionAuction!.currentPlayerId,'p1');assert.equal(s.factionAuction!.status,'choosing');s=choose(s);assert.equal(s.round.phase,'initial-placement');assert.deepEqual(s.factionAuction!.choices.map(c=>c.bid),[0,0]);
});
test('final scoring applies auction cost exactly once; starting/current points remain intact',()=>{
 let s=bid(fixture(2),100);s=pass(s);s=finish(choose(s));assert.equal(s.players[0].resources.vp,10);
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 while(s.round.phase!=='action'){const legal=getLegalGameActions(s);assert.ok(legal.length);s=executeGameAction(s,legal[0]);}
 s.round.number=6;const without=structuredClone(s);delete without.factionAuction;const gross=finalScoreBonuses(without),net=finalScoreBonuses(s);assert.equal(net.p1,gross.p1-100);assert.equal(net.p2,gross.p2);
 const before=s.players.map(p=>p.resources.vp);while(s.round.phase!=='ended'){const action=getLegalGameActions(s).find(a=>a.type==='PASS'||a.type==='END_TURN');assert.ok(action);s=executeGameAction(s,action);}
 assert.equal(s.main.finalScores.p1,net.p1);assert.ok(s.players[0].resources.vp<0);validateGameState(s);assert.deepEqual(loadGameSnapshot(serializeGameSnapshot(s)),s);assert.ok(before.every(v=>v===10));
 assert.throws(()=>executeGameAction(s,{type:'FACTION_BID',playerId:'p1',revision:s.factionAuction!.revision,amount:101}));
});
test('baseline AI completes bidding through the same legal engine',()=>{
 let s=fixture();for(let i=0;s.round.phase==='faction-auction';i++){assert.ok(i<100);const d=chooseAiDecision(s,{policyVersion:'baseline-v2',seed:'bid-ai',maxCandidates:40,timeoutMs:15000});assert.equal(d.command.kind,'action');if(d.command.kind==='action')s=executeGameAction(s,d.command.action);validateGameState(s);}assert.equal(s.factionAuction!.choices.length,4);
});
for(const f of FACTIONS)test(`auction reassignment respects ${f.id} starting resources, research and placement`,()=>{
 const other=FACTIONS.find(x=>!x.expansion&&x.boardId!==f.boardId)!,mode=f.expansion?'lost-fleet':'base';
 const initial=createInitialGame(generateMap({rulesMode:mode,playerCount:2,seed:'all-faction-auction'}),createPlayers([f.id,other.id]),'p1');
 let s=beginFactionAuction(initial);s=pass(s);s=choose(s,0);s=choose(s,0);validateGameState(s);
 const p=s.players[1];assert.equal(p.factionId,f.id);assert.deepEqual(p.resources,initial.players[0].resources);assert.deepEqual(p.research,initial.players[0].research);
 if(f.id==='moweyds'){assert.deepEqual(s.main.explored.p2,['tfmars']);assert.deepEqual(s.main.shipSlots.tfmars,['p2']);}
 if(f.id==='moweyds'||f.id==='tinkeroids')assert.equal(s.terraforming.expensivePlanets.p2.length,3);
 assert.deepEqual(s.placement.steps,placementSteps(mode,s.players,'p1'));
});
