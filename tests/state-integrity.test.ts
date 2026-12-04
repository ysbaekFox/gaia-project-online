import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGameSetup,applyInitialPlacement} from '../src/game/setup.ts';
import {createGameSnapshot,serializeGameSnapshot} from '../src/game/snapshot.ts';
import {loadGameSnapshot,loadGameSnapshotDetailed} from '../src/game/load-snapshot.ts';
import {validateGameState} from '../src/game/state-validation.ts';
import {snapshotVersions} from '../src/game/compatibility.ts';
import {createGameReplay,replayGame,replayFromHistory} from '../src/game/replay.ts';
import {technologyScenario} from '../scripts/technology-scenario.ts';

const original=JSON.parse(readFileSync(new URL('../public/test-states/final-round.json',import.meta.url),'utf8'));
const corruptions:Record<string,(x:any)=>void>={
 negativeOre:x=>x.gameState.players[0].resources.ore=-1,
 research99:x=>x.gameState.players[0].research.science=99,
 duplicateOrder:x=>x.gameState.playerOrder.fill('p1'),
 offBoard:x=>x.gameState.structures[0].position={q:999,r:999},
 shuttleMismatch:x=>x.gameState.main.shipSlots.twilight=[],
 negativeSupply:x=>x.gameState.main.technologySlots[0].remaining=-1,
 unknownPending:x=>x.gameState.main.pending=[{playerId:'p1',kind:'unknown'}],
 generatorVersion:x=>x.versions.mapGenerator='future',
 academyMismatch:x=>x.gameState.main.academy.p1=[],
 unknownPhase:x=>x.gameState.round.phase='unknown',
 stockMismatch:x=>x.gameState.players[0].supply.mine++,
 unknownFaction:x=>x.gameState.players[0].factionId='unknown',
 invalidBrainstone:x=>x.gameState.players[0].power.brainstone=1,
 malformedBowls:x=>x.gameState.players[0].power.bowls=[1,2],
 negativeGaiaPower:x=>x.gameState.players[0].gaiaPower=-1,
 infiniteQic:x=>x.gameState.players[0].resources.qic=Infinity,
 fractionalResource:x=>x.gameState.players[0].resources.ore=.5,
 unknownOwner:x=>x.gameState.structures[0].ownerId='p999',
 duplicateBuildingId:x=>x.gameState.structures[1].id=x.gameState.structures[0].id,
 duplicateBuildings:x=>x.gameState.structures[1].position=x.gameState.structures[0].position,
 wrongSharedFaction:x=>x.gameState.structures[0].shared=true,
 nonexistentFederationBuilding:x=>x.gameState.main.federations[0].structures=['missing'],
 unknownTech:x=>x.gameState.main.technologies.p1.push({id:'unknown',covered:false}),
 missingCoveredTech:x=>x.gameState.main.technologies.p1[0].covers='unknown',
 duplicateArtifacts:x=>x.gameState.main.artifacts=['proto','proto'],
 unknownSelectedBooster:x=>x.gameState.round.selectedBoosters.p1='unknown',
 duplicateScoring:x=>x.gameState.main.roundScoring.fill(x.gameState.main.roundScoring[0]),
 invalidPendingPlayer:x=>x.gameState.main.pending=[{playerId:'p999',kind:'research'}],
 missingChargeOptions:x=>x.gameState.main.pending=[{playerId:'p1',kind:'charge'}],
 missingTerraforming:x=>x.gameState.terraforming.expensivePlanets={},
 missingPlayerSlice:x=>delete x.gameState.main.ownedArtifacts.p1,
 mismatchedPlacement:x=>x.gameState.placement.index=0,
 historyMismatch:x=>x.gameState.history[0].request.ownerId='p999',
 missingRequestFields:x=>x.gameState.history[0].request={type:'place-initial-structure'},
 unknownRequest:x=>x.gameState.history[0].request.type='UNKNOWN',
 engineVersion:x=>x.versions.engine='future',
 rulesVersion:x=>x.versions.rules='future',
 catalogVersion:x=>x.versions.catalog='future',
 missingVersions:x=>delete x.versions,
 futureFormat:x=>x.schemaVersion=999,
};
for(const [name,mutate] of Object.entries(corruptions))test(`state integrity rejects ${name}`,()=>{
 const x=structuredClone(original);mutate(x);assert.throws(()=>loadGameSnapshot(JSON.stringify(x)));
 if(!name.toLowerCase().includes('version')&&!['futureFormat','missingVersions'].includes(name))assert.throws(()=>serializeGameSnapshot(x.gameState));
});
test('legacy v1 validates state, reports unknown engine, preserves old display-only history',()=>{
 const x=structuredClone(original);x.schemaVersion=1;x.versions={setup:x.versions.setup,mapGenerator:x.versions.mapGenerator};
 x.gameState.history.forEach((h:any)=>delete h.request);
 const loaded=loadGameSnapshotDetailed(JSON.stringify(x));assert.equal(loaded.compatibility,'legacy-unverified-engine');assert.equal(loaded.warnings.length,1);assert.deepEqual(loaded.gameState,x.gameState);
 x.gameState.players[0].resources.ore=-1;assert.throws(()=>loadGameSnapshot(JSON.stringify(x)));
 x.gameState=original.gameState;x.versions.setup='old-unknown';assert.throws(()=>loadGameSnapshot(JSON.stringify(x)));
});
test('current save is versioned; derived tampering has no authority; copies remain independent',()=>{
 const x=structuredClone(original);x.derived={legalActions:[{type:'WIN_GAME'}]};
 const loaded=loadGameSnapshotDetailed(JSON.stringify(x));assert.equal(loaded.compatibility,'current');assert.deepEqual(loaded.warnings,[]);
 assert.deepEqual(snapshotVersions(),x.versions);assert.deepEqual(loaded.gameState,x.gameState);
 loaded.gameState.players[0].resources.ore=0;assert.notDeepEqual(loaded.gameState,x.gameState);
 assert.equal(createGameSnapshot(x.gameState).derived.actionSpace.exhaustive,false);
});
test('310 exact requests reproduce the full game; changed request, version, result and missing legacy actions fail',()=>{
 const {state,replay}=technologyScenario();
 const record=replayFromHistory(replay.initial,state),json=JSON.parse(JSON.stringify(record));
 assert.equal(record.decisions.length,310);assert.deepEqual(replayGame(json),state);
 // Persist every choice, including token allocation/Brainstone options if present.
 assert.deepEqual(record.decisions.map(d=>d.request),replay.steps);
 const changed=structuredClone(json);changed.decisions[0].request.position={q:999,r:999};assert.throws(()=>replayGame(changed));
 const outcome=structuredClone(json);outcome.decisions[1].after='wrong';assert.throws(()=>replayGame(outcome));
 const future=structuredClone(json);future.versions.engine='future';assert.throws(()=>replayGame(future));
 const old=structuredClone(state);delete old.history![0].request;assert.throws(()=>replayFromHistory(replay.initial,old),/원본 행동/);
 const checkpoint=applyInitialPlacement(replay.initial,replay.steps[0] as any);
 assert.deepEqual(replayGame(replayFromHistory(checkpoint,state)),state);
});
test('recorded request is isolated from caller mutation; invalid requests never become history',()=>{
 const initial=createGameSetup({rulesMode:'base',playerCount:2,seed:'exact-requests'});
 const request=createGameSnapshot(initial).derived.initialPlacementActions[0];
 const next=applyInitialPlacement(initial,request),saved=structuredClone(next.history!.at(-1)!.request);
 request.position.q=999;assert.deepEqual(next.history!.at(-1)!.request,saved);
 assert.throws(()=>createGameReplay(initial,[request]));assert.deepEqual(initial.history,[]);
 assert.doesNotThrow(()=>validateGameState(next));
});
