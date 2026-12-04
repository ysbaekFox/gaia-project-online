import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FACTIONS,assignFactions,createPlayers,faction,validateAssignments} from '../src/game/factions.ts';
import type {FactionId} from '../src/game/factions.ts';
import {createGameSetup,createInitialGame,placementSteps,currentStep,legalInitialCells,applyInitialPlacement,canCompletePlacement} from '../src/game/setup.ts';
import type {GameState,InitialPlacementAction} from '../src/game/setup.ts';
import {generateMap,getCells,serializeMap,deserializeMap} from '../src/map/state.ts';
import type {RulesMode,PlayerCount} from '../src/map/state.ts';
import {key} from '../src/map/hex.ts';
function action(state:GameState,index=0):InitialPlacementAction {
  const step=currentStep(state)!;return {type:'place-initial-structure',ownerId:step.ownerId,structureType:step.structureType,stepIndex:state.placement.index,position:legalInitialCells(state)[index]};
}
function freeze<T>(value:T):T {if(value&&typeof value==='object'){for(const v of Object.values(value))freeze(v);Object.freeze(value);}return value;}
function preset(ids:FactionId[],mode:RulesMode='base',first='p1'):GameState {
  return createInitialGame(generateMap({rulesMode:mode,playerCount:ids.length as PlayerCount,seed:'preset'}),createPlayers(ids),first);
}
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`complete initial placement ${rulesMode}/${playerCount}: 30 seeds, reproducibility, legal cells, supplies and map JSON`,()=>{
  for(let seed=0;seed<30;seed++) {
    let state=createGameSetup({rulesMode,playerCount,seed});
    assert.deepEqual(createGameSetup({rulesMode,playerCount,seed}),state);
    assert.equal(state.firstPlayerId,'p1');
    assert.equal(currentStep(state)!.ownerId,'p1');
    const drawn=assignFactions(rulesMode,playerCount,`number:${seed}:factions`);
    assert.deepEqual(state.players.map(p=>p.factionId).sort(),drawn.map(p=>p.factionId).sort());
    const assignments=structuredClone(state.players),mapJson=serializeMap(state.map),plan=structuredClone(state.placement.steps);
    validateAssignments(rulesMode,state.players);assert.ok(canCompletePlacement(state));
    while(currentStep(state)) {
      const before=state,step=currentStep(state)!,legal=legalInitialCells(state);
      assert.ok(legal.length>0);assert.ok(legal.every(c=>c.planet===step.targetPlanet));
      const nextAction=action(state,seed%legal.length);freeze(before);
      state=applyInitialPlacement(before,nextAction);
      assert.equal(state.placement.index,before.placement.index+1);
      assert.equal(before.structures.length,state.structures.length-1);
      assert.equal(state.players.find(p=>p.id===step.ownerId)!.supply[step.structureType],before.players.find(p=>p.id===step.ownerId)!.supply[step.structureType]-1);
      assert.ok(canCompletePlacement(state));
    }
    assert.equal(state.placement.status,'complete');assert.equal(state.structures.length,plan.length);
    assert.equal(new Set(state.structures.map(s=>key(s.position))).size,plan.length);
    assert.equal(legalInitialCells(state).length,0);
    assert.equal(serializeMap(state.map),mapJson);assert.deepEqual(getCells(deserializeMap(mapJson)),getCells(state.map));
    for(const p of state.players) {
      const original=assignments.find(x=>x.id===p.id)!;assert.equal(p.factionId,original.factionId);
      for(const type of ['mine','planetaryInstitute'] as const)assert.equal(p.supply[type],original.supply[type]-state.structures.filter(s=>s.ownerId===p.id&&s.type===type).length);
    }
  }
});
test('all 14/18 factions are candidates; physical boards, base-only restrictions and seed types',()=>{
  for(const mode of ['base','lost-fleet'] as const) {
    const seen=new Set<FactionId>();
    for(let seed=0;seed<300;seed++) {
      const players=assignFactions(mode,4,seed);validateAssignments(mode,players);
      assert.equal(new Set(players.map(p=>faction(p.factionId).boardId)).size,4);
      players.forEach(p=>seen.add(p.factionId));assert.deepEqual(assignFactions(mode,4,seed),players);
    }
    assert.equal(seen.size,mode==='base'?14:18);
  }
  for(const board of new Set(FACTIONS.map(f=>f.boardId))) {
    const pair=FACTIONS.filter(f=>f.boardId===board);assert.equal(pair.length,2);
    assert.throws(()=>validateAssignments('lost-fleet',createPlayers(pair.map(f=>f.id))),/중복/);
  }
  assert.throws(()=>validateAssignments('base',createPlayers(['terrans','tinkeroids'])),/확장/);
  assert.throws(()=>validateAssignments('base',createPlayers(['terrans','terrans'])),/중복/);
  assert.equal(faction('ivits').name,'하이브');
  assert.notDeepEqual(createGameSetup({rulesMode:'base',playerCount:4,seed:10}),createGameSetup({rulesMode:'base',playerCount:4,seed:'10'}));
});
test('ordinary snake order starts at the supplied first player; Xenos extra, then Ivits PI',()=>{
  const players=createPlayers(['xenos','terrans','ivits','geodens']);
  const steps=placementSteps('base',players,'p2');
  assert.deepEqual(steps.map(s=>s.ownerId),['p2','p4','p1','p1','p4','p2','p1','p3']);
  assert.deepEqual(steps.map(s=>s.stage),['first-mine','first-mine','first-mine','second-mine','second-mine','second-mine','xenos-extra','ivits']);
  assert.equal(steps.at(-1)!.structureType,'planetaryInstitute');assert.equal(steps.at(-1)!.targetPlanet,'oxide');
  assert.ok(steps.slice(0,-1).every(s=>s.structureType==='mine'));
  const normal=createPlayers(['terrans','geodens','taklons']);
  assert.deepEqual(placementSteps('base',normal,'p3',['p1','p3','p2']).map(s=>s.ownerId),['p3','p2','p1','p1','p2','p3']);
  assert.throws(()=>placementSteps('base',normal,'missing'));
  assert.throws(()=>placementSteps('base',normal,'p1',['p1','p1','p3']));
});
test('mixed expansion: base mines including Xenos, clockwise expansion structures, then Ivits',()=>{
  const players=createPlayers(['xenos','moweyds','tinkeroids','ivits']);
  const steps=placementSteps('lost-fleet',players,'p3');
  assert.deepEqual(steps.map(s=>[s.ownerId,s.structureType,s.targetPlanet]),[
    ['p1','mine','desert'],['p1','mine','desert'],['p1','mine','desert'],
    ['p3','planetaryInstitute','asteroid'],['p2','mine','proto'],['p4','planetaryInstitute','oxide'],
  ]);
  assert.deepEqual(steps.map(s=>s.stage),['first-mine','second-mine','xenos-extra','expansion','expansion','ivits']);
});
for(const [id,type,planet]of [['moweyds','mine','proto'],['space-giants','mine','proto'],['darkanians','mine','asteroid'],['tinkeroids','planetaryInstitute','asteroid']] as const)test(`${id}: one ${type} on ${planet}, including Interspace and Deep Space`,()=>{
  let state=preset([id,'ivits'],'lost-fleet','p2');
  const step=currentStep(state)!;assert.equal(step.ownerId,'p1');assert.equal(step.structureType,type);assert.equal(step.targetPlanet,planet);
  assert.equal(state.placement.steps.filter(s=>s.ownerId==='p1').length,1);
  const legal=legalInitialCells(state);assert.ok(legal.every(c=>c.planet===planet));assert.ok(legal.some(c=>c.kind==='Interspace'));
  const cell=legal.find(c=>c.kind==='Interspace')!;
  state=applyInitialPlacement(state,{...action(state),position:cell});
  assert.equal(state.structures[0].type,type);assert.equal(state.players[0].supply[type],type==='mine'?7:0);
  assert.equal(currentStep(state)!.ownerId,'p2');assert.equal(currentStep(state)!.stage,'ivits');
  // Check any eligible Deep Space cells are also offered; no invented ban on the outer tiles.
  const fresh=preset([id,'ivits'],'lost-fleet');
  for(const c of getCells(fresh.map).filter(c=>c.kind==='DeepSpace'&&c.planet===planet))assert.ok(legalInitialCells(fresh).some(x=>key(x)===key(c)));
});
test('reject invalid requests atomically: wrong owner, stale step, kind, target, occupied, fractional and absent cells',()=>{
  let state=preset(['terrans','geodens']);
  function rejects(s:GameState,a:InitialPlacementAction) {
    const before=JSON.stringify(s);freeze(s);assert.throws(()=>applyInitialPlacement(s,a));assert.equal(JSON.stringify(s),before);
  }
  const valid=action(state),wrong=getCells(state.map).find(c=>c.planet!==currentStep(state)!.targetPlanet)!;
  rejects(state,{...valid,ownerId:'p2'});rejects(state,{...valid,stepIndex:1});
  rejects(state,{...valid,structureType:'planetaryInstitute'});rejects(state,{...valid,position:wrong});
  rejects(state,{...valid,position:{q:999,r:999}});rejects(state,{...valid,position:{q:0.5,r:0}});
  rejects(state,{...valid,position:{q:NaN,r:0}});
  assert.deepEqual(legalInitialCells(state,'p2'),[]);
  state=applyInitialPlacement(state,valid);const p2first=action(state);state=applyInitialPlacement(state,p2first);
  assert.equal(currentStep(state)!.ownerId,'p2');
  rejects(state,p2first); // Same owner consecutive turns still cannot replay a stale request.
  rejects(state,{...action(state),position:p2first.position});
  const exhausted=structuredClone(state);exhausted.players[1].supply.mine=0;rejects(exhausted,action(state));
  while(currentStep(state))state=applyInitialPlacement(state,action(state));
  rejects(state,valid);
});
test('setup capacity checks supplies and remaining target counts; failure never mutates provided map/players',()=>{
  const state=preset(['xenos','ivits']);
  const insufficient=structuredClone(state);insufficient.players[0].supply.mine=2;
  assert.equal(canCompletePlacement(insufficient),false);
  const before=JSON.stringify(insufficient);assert.throws(()=>createInitialGame(insufficient.map,insufficient.players,'p1'),/부족/);assert.equal(JSON.stringify(insufficient),before);
  const crowded=structuredClone(state);
  crowded.structures=getCells(crowded.map).filter(c=>c.planet==='desert').slice(1).map((c,i)=>({id:`occupied-${i}`,type:'mine',ownerId:'p1',position:c}));
  assert.equal(canCompletePlacement(crowded),false);
  assert.throws(()=>createGameSetup({rulesMode:'lost-fleet',playerCount:4,seed:3,maxAttempts:0}),/현재 상태를 유지/);
  assert.throws(()=>createGameSetup({rulesMode:'base',playerCount:2,seed:3,firstPlayerId:'missing'}));
});
test('initial placement neither deducts resources nor charges opponents; state is isolated from setup inputs',()=>{
  const map=generateMap({rulesMode:'base',playerCount:2,seed:22}),players=createPlayers(['terrans','geodens']);
  let state=createInitialGame(map,players,'p1');map.sectors[0].rotation=17;players[0].supply.mine=0;
  assert.notEqual(state.map.sectors[0].rotation,17);assert.equal(state.players[0].supply.mine,8);
  const withResources={...state,players:state.players.map(p=>({...p,resources:{...p.resources,credits:15,ore:4}}))};
  const resources=withResources.players.map(p=>structuredClone(p.resources));
  const next=applyInitialPlacement(withResources,action(withResources));
  assert.deepEqual(next.players.map(p=>(p as typeof withResources.players[number]).resources),resources);
});
test('provided structure PNGs are real 256px assets',()=>{
  for(const file of ['mine','planetary_institute']){const png=readFileSync(new URL(`../structures/${file}.png`,import.meta.url));assert.equal(png.subarray(1,4).toString(),'PNG');assert.equal(png.readUInt32BE(16),256);assert.equal(png.readUInt32BE(20),256);}
});
