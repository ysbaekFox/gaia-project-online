import { finishRoundOne } from './round-helpers.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGameSetup,createInitialGame,currentStep,legalInitialCells,applyInitialPlacement } from '../src/game/setup.ts';
import type { GameState } from '../src/game/setup.ts';
import { createPlayers,FACTIONS } from '../src/game/factions.ts';
import type { FactionId } from '../src/game/factions.ts';
import { startingEconomy } from '../src/game/resources.ts';
import { createTerraformingSetup,PLANET_WHEEL,terraformingSteps,navigationRange } from '../src/game/terraforming.ts';
import { previewBuildMine,getLegalActions,executeBuildMine,effectivePlanet } from '../src/game/build-mine.ts';
import type { BuildMineAction } from '../src/game/build-mine.ts';
import { powerOptions,resolvePower } from '../src/game/power.ts';
import { generateMap,getCells,serializeMap,deserializeMap } from '../src/map/state.ts';
import { key } from '../src/map/hex.ts';
import { distance } from '../src/map/layouts.ts';
import type { Planet } from '../src/map/catalog.ts';
function freeze<T>(value:T):T {if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
function complete(state:GameState):GameState {
  while(currentStep(state)) {const s=currentStep(state)!;state=applyInitialPlacement(state,{type:'place-initial-structure',ownerId:s.ownerId,stepIndex:state.placement.index,structureType:s.structureType,position:legalInitialCells(state)[0]});}
  return state;
}
// Resource-rich fixtures are confined to unit tests. Production setup always uses printed values.
function fixture(id:FactionId='terrans',planet:Planet='terra') {
  const ids:[FactionId,FactionId]=[id,['ivits','hadsch-hallas'].includes(id)?'xenos':'ivits'];
  const state=complete(createInitialGame(generateMap({rulesMode:'lost-fleet',playerCount:2,seed:'build-fixture'}),createPlayers(ids),'p1'));
  state.round.phase='action'; // Isolated BUILD_MINE cost fixtures; full round flow is covered below.
  const cells=getCells(state.map),target=cells.find(c=>c.planet===planet)!;
  assert.ok(target,`fixture planet ${planet}`);
  const origin=cells.filter(c=>c.planet&&key(c)!==key(target)).sort((a,b)=>distance(a,target)-distance(b,target))[0];
  state.structures=[{id:'origin',ownerId:'p1',type:'mine',position:{q:origin.q,r:origin.r}}];
  state.players[0].resources={ore:15,credits:30,qic:20,knowledge:3,vp:10};
  state.players[0].research.navigation=5;
  state.players[0].research.terraforming=0;
  const action:BuildMineAction={type:'BUILD_MINE',playerId:'p1',turn:0,position:{q:target.q,r:target.r}};
  return {state,target,action};
}
function rejects(state:GameState,action:BuildMineAction) {
  const before=JSON.stringify(state);freeze(state);
  assert.equal(previewBuildMine(state,action).legal,false);assert.throws(()=>executeBuildMine(state,action));assert.equal(JSON.stringify(state),before);
}
for(const [planet,steps] of [['terra',0],['ice',1],['titanium',2],['swamp',3]] as const)for(const level of [0,1,2,3,4,5])test(`${planet}: ${steps} terraform steps at level ${level}, list/preview/execution costs match`,()=>{
  const {state,action}=fixture('terrans',planet);state.players[0].research.terraforming=level;
  const expected=steps*(level<2?3:level===2?2:1),quote=previewBuildMine(state,action);assert.ok(quote.legal);
  assert.equal(quote.cost.terraforming.ore,expected);assert.equal(quote.cost.total.ore,expected+1);assert.equal(quote.cost.total.credits,2);
  const listed=getLegalActions(state).find(a=>key(a.position)===key(action.position));assert.ok(listed);assert.deepEqual(listed.cost,quote.cost);
  const before=JSON.stringify(state);freeze(state);
  const next=executeBuildMine(state,JSON.parse(JSON.stringify({...listed,cost:{total:{ore:0,credits:0,qic:0}}})));
  assert.equal(next.players[0].resources.ore,15-expected-1);assert.equal(next.players[0].resources.credits,28);
  assert.equal(next.players[0].supply.mine,state.players[0].supply.mine-1);assert.equal(JSON.stringify(state),before);
  assert.equal(effectivePlanet(next,action.position),planet,'original planet type survives terraforming');
  assert.deepEqual(next.map,state.map);assert.equal(next.action.currentPlayerId,'p2');assert.equal(next.action.turn,1);
});
test('printed starting resources, immediate research rewards, expansion adjustments and no first income',()=>{
  assert.deepEqual(startingEconomy('terrans').resources,{ore:4,credits:15,knowledge:3,qic:1,vp:10});
  assert.equal(startingEconomy('terrans').gaiaformers.available,1);
  assert.equal(startingEconomy('geodens').resources.ore,6);
  assert.equal(startingEconomy('gleens').resources.ore,5);assert.equal(startingEconomy('gleens').resources.qic,0);
  assert.equal(startingEconomy('ambas').resources.qic,2);
  assert.equal(startingEconomy('xenos').resources.qic,2,'AI level 1 immediate QIC bonus');
  assert.equal(startingEconomy('hadsch-hallas').resources.credits,15,'economy income not paid during setup');
  assert.equal(startingEconomy('nevlas').resources.knowledge,2,'science income not paid during setup');
  assert.equal(startingEconomy('lantids').resources.credits,13);assert.equal(startingEconomy('firaks').resources.ore,3);
  assert.equal(startingEconomy('bescods').resources.knowledge,1);assert.equal(startingEconomy('bescods','lost-fleet').resources.knowledge,3);
  assert.deepEqual(startingEconomy('ivits').power.bowls,[2,4,0]);assert.deepEqual(startingEconomy('ivits','lost-fleet').power.bowls,[2,2,0]);
  assert.deepEqual(startingEconomy('moweyds').resources,{ore:6,credits:15,knowledge:5,qic:2,vp:10});
  assert.equal(startingEconomy('darkanians').resources.qic,2);assert.equal(startingEconomy('darkanians').research.economy,1);
  assert.equal(startingEconomy('space-giants').resources.qic,2);assert.equal(startingEconomy('tinkeroids').research.science,1);
  for(const f of FACTIONS)assert.ok(Object.values(startingEconomy(f.id).resources).every(Number.isInteger));
});
test('planet wheel and expansion tables are setup-dependent, deterministic, turn-ordered and serializable',()=>{
  const players=createPlayers(['moweyds','tinkeroids','terrans','geodens']),order=players.map(p=>p.id);
  const table=createTerraformingSetup(players,order,'p2','table');
  assert.deepEqual(table,createTerraformingSetup(players,order,'p2','table'));
  for(const p of players.slice(0,2)) {
    assert.equal(new Set(table.expensivePlanets[p.id]).size,3);
    assert.ok(table.expensivePlanets[p.id].includes('terra'));assert.ok(table.expensivePlanets[p.id].includes('volcanic'));
    for(const type of PLANET_WHEEL)assert.equal(terraformingSteps(p,type,table),table.expensivePlanets[p.id].includes(type)?3:1);
  }
  const remaining=table.colorOrder.filter(c=>!['terra','volcanic'].includes(c));
  assert.equal(table.expensivePlanets.p2[2],remaining[0]);assert.equal(table.expensivePlanets.p1[2],remaining[1]);
  const pair=createPlayers(['moweyds','tinkeroids']),pairTable=createTerraformingSetup(pair,['p1','p2'],'p1',1);
  assert.equal(new Set([...pairTable.expensivePlanets.p1,...pairTable.expensivePlanets.p2]).size,6);
  for(const id of ['darkanians','space-giants'] as const)for(const planet of PLANET_WHEEL)assert.equal(terraformingSteps(createPlayers([id])[0],planet,table),id==='darkanians'?1:2);
  for(const p of createPlayers(FACTIONS.map(f=>f.id)))assert.equal(terraformingSteps(p,'proto',table),3);
  assert.equal(terraformingSteps(createPlayers(['terrans'])[0],'desert',table),3);
  assert.equal(terraformingSteps(createPlayers(['terrans'])[0],'volcanic',table),2);
  const {state,action}=fixture('moweyds','swamp');assert.deepEqual(previewBuildMine(JSON.parse(JSON.stringify(state)),action),previewBuildMine(state,action));
});
test('navigation: actual shortest hex distance, minimum QIC in increments of two, all research levels',()=>{
  assert.deepEqual([0,1,2,3,4,5].map(navigationRange),[1,1,2,2,3,4]);
  for(const level of [0,1,2,3,4,5]) {
    const {state,action}=fixture();state.players[0].research.navigation=level;
    const far=getCells(state.map).filter(c=>c.planet&&key(c)!==key(action.position)).sort((a,b)=>distance(b,action.position)-distance(a,action.position))[0];
    state.structures[0].position=far;
    const quote=previewBuildMine(state,action);assert.ok(quote.legal);
    assert.equal(quote.cost.range.distance,distance(far,action.position));
    assert.equal(quote.cost.range.qic,Math.max(0,Math.ceil((distance(far,action.position)-navigationRange(level))/2)));
    const next=executeBuildMine(state,action);assert.equal(next.players[0].resources.qic,20-quote.cost.range.qic);
    state.players[0].resources.qic=quote.cost.range.qic-1;rejects(state,action);
  }
});
test('Ivits space stations extend range; Gaiaformers do not become range origins',()=>{
  const {state,action}=fixture('ivits');state.structures=[];state.players[0].research.navigation=0;state.players[0].resources.qic=0;
  const adjacent=getCells(state.map).find(c=>!c.planet&&distance(c,action.position)===1)!;assert.ok(adjacent);
  state.spaceStations=[{ownerId:'p1',position:adjacent}];assert.ok(previewBuildMine(state,action).legal);
  state.spaceStations=[];state.gaiaformersOnBoard=[{ownerId:'p1',position:adjacent}];rejects(state,action);
});
for(const id of ['terrans','gleens','moweyds','space-giants','darkanians','tinkeroids'] as const)test(`${id} Gaia cost and Gleens rewards`,()=>{
  const {state,action}=fixture(id,'gaia'),result=previewBuildMine(state,action);assert.ok(result.legal);
  assert.equal(result.cost.planet.qic,id==='gleens'?0:['terrans','moweyds'].includes(id)?1:2);
  assert.equal(result.cost.planet.ore,id==='gleens'?1:0);
  const next=executeBuildMine(state,action);assert.equal(next.players[0].resources.vp,id==='gleens'?12:10);
});
test('converted Gaia with own former: no QIC or range cost, return former, exclusive ownership, persistent override',()=>{
  const {state,action}=fixture('gleens','transdim');state.players[0].resources.qic=0;state.structures=[];
  state.planetOverrides=[{position:action.position,planet:'gaia'}];state.gaiaformersOnBoard=[{position:action.position,ownerId:'p1'}];
  const q=previewBuildMine(state,action);assert.ok(q.legal);assert.equal(q.cost.total.qic,0);assert.equal(q.cost.total.ore,1);
  const next=executeBuildMine(state,action);assert.equal(next.gaiaformersOnBoard.length,0);assert.equal(next.players[0].gaiaformers.available,state.players[0].gaiaformers.available+1);
  assert.equal(effectivePlanet(next,action.position),'gaia');assert.equal(getCells(next.map).find(c=>key(c)===key(action.position))!.planet,'transdim');
  assert.equal(next.players[0].resources.vp,12);
  state.gaiaformersOnBoard[0].ownerId='p2';rejects(state,action);
  const transdim=fixture('terrans','transdim');rejects(transdim.state,transdim.action);
});
for(const id of ['terrans','moweyds','space-giants','darkanians','tinkeroids'] as const)test(`${id}: protoplanet costs three steps, awards six VP; asteroid permanently consumes former and waives base cost`,()=>{
  const proto=fixture(id,'proto'),q=previewBuildMine(proto.state,proto.action);assert.ok(q.legal);assert.equal(q.cost.total.ore,10);
  assert.equal(executeBuildMine(proto.state,proto.action).players[0].resources.vp,16);
  const {state,action}=fixture(id,'asteroid');state.players[0].gaiaformers.available=1;
  state.players[0].resources.ore=0;state.players[0].resources.credits=0;
  const a=previewBuildMine(state,action);assert.ok(a.legal);assert.equal(a.cost.total.ore,0);assert.equal(a.cost.total.credits,0);assert.equal(a.cost.total.gaiaformers,1);
  const next=executeBuildMine(state,action);assert.equal(next.players[0].gaiaformers.available,0);assert.equal(next.players[0].gaiaformers.discarded,1);
  assert.equal(next.players[0].resources.vp,10);assert.equal(next.players[0].supply.mine,state.players[0].supply.mine-1);
  state.players[0].gaiaformers.available=0;rejects(state,action);
});
for(const planet of ['ice','gaia','proto','asteroid'] as const)test(`Lantids share ${planet}, waive habitability cost and planet rewards, retain ownership and range`,()=>{
  const {state,action}=fixture('lantids',planet);state.players[0].resources.ore=1;
  state.structures.push({id:'enemy',ownerId:'p2',type:'mine',position:action.position});state.structures[0].type='planetaryInstitute';
  const q=previewBuildMine(state,action);assert.ok(q.legal);assert.equal(q.cost.total.ore,1);assert.equal(q.cost.total.gaiaformers,0);assert.equal(q.rewards.knowledge,2);assert.equal(q.rewards.vp,0);
  const next=executeBuildMine(state,action);assert.equal(next.structures.filter(s=>key(s.position)===key(action.position)).length,2);assert.equal(next.structures.at(-1)!.shared,true);assert.equal(next.players[0].resources.knowledge,5);
  const repeat=structuredClone(next);repeat.action.pendingPower=[];repeat.action.currentPlayerId='p1';repeat.action.turn++;rejects(repeat,{...action,turn:repeat.action.turn});
});
test('Lantids can share Lost Planet, and shared mines are range origins',()=>{
  const {state,action}=fixture('lantids');state.planetOverrides=[{position:action.position,planet:'lost'}];state.structures.push({id:'lost',ownerId:'p2',type:'mine',position:action.position});
  assert.ok(previewBuildMine(state,action).legal);
  state.structures[0].shared=true;assert.ok(previewBuildMine(state,action).legal);
});
test('Lantids adjusted PI in two/three players; Geodens first planet type; Darkanians first sector rewards/caps',()=>{
  const home=fixture('lantids');home.state.structures[0].type='planetaryInstitute';assert.equal(executeBuildMine(home.state,home.action).players[0].resources.knowledge,5);
  const shared=fixture('lantids','ice');shared.state.map.playerCount=3;shared.state.structures[0].type='planetaryInstitute';shared.state.structures.push({id:'enemy',ownerId:'p2',type:'mine',position:shared.action.position});
  const next=executeBuildMine(shared.state,shared.action);assert.deepEqual(next.players[0].power.bowls,[3,1,0]);assert.equal(next.players[0].resources.knowledge,5);
  const geo=fixture('geodens','gaia');geo.state.structures[0].type='planetaryInstitute';geo.state.players[0].resources.knowledge=14;
  assert.equal(executeBuildMine(geo.state,geo.action).players[0].resources.knowledge,15);
  const dark=fixture('darkanians','gaia');dark.state.structures[0].type='planetaryInstitute';
  const different=getCells(dark.state.map).find(c=>c.planet&&c.sectorId!==dark.target.sectorId)!;dark.state.structures[0].position=different;
  const dq=previewBuildMine(dark.state,dark.action);assert.ok(dq.legal);assert.equal(dq.rewards.credits,2);assert.equal(dq.rewards.knowledge,1);
  assert.equal(executeBuildMine(dark.state,dark.action).players[0].resources.credits,30);
});
test('all malformed, stale, occupied and insufficient requests reject without any mutation',()=>{
  const good=fixture();
  for(const patch of [{type:'UPGRADE'}, {playerId:'p2'},{turn:99},{position:null},{position:{q:NaN,r:0}},{position:{q:0.1,r:0}},{position:{q:999,r:999}}])rejects(structuredClone(good.state),{...good.action,...patch} as BuildMineAction);
  for(const resource of ['ore','credits','qic'] as const){const {state,action}=fixture('terrans',resource==='qic'?'gaia':'terra');state.players[0].resources[resource]=0;rejects(state,action);}
  const supply=fixture();supply.state.players[0].supply.mine=0;rejects(supply.state,supply.action);
  for(const ownerId of ['p1','p2']){const f=fixture();f.state.structures.push({id:'occupied',ownerId,type:'mine',position:f.action.position});rejects(f.state,f.action);}
  const space=fixture();space.action.position=getCells(space.state.map).find(c=>!c.planet)!;rejects(space.state,space.action);
  const placement=createGameSetup({rulesMode:'base',playerCount:2,seed:99});rejects(placement,good.action);
});
test('power response holds turn, chooses highest structure (not sum), clockwise response and atomic rejection',()=>{
  const {state,action}=fixture('terrans','gaia');
  state.structures.push({id:'near-mine',ownerId:'p2',type:'mine',position:state.structures[0].position},{id:'near-pi',ownerId:'p2',type:'planetaryInstitute',position:state.structures[0].position});
  const next=executeBuildMine(state,action);assert.equal(next.action.currentPlayerId,'p1');assert.equal(next.action.turn,0);assert.deepEqual(next.action.pendingPower,[{playerId:'p2',power:3}]);
  assert.deepEqual(getLegalActions(next),[]);rejects(structuredClone(next),action);
  const before=JSON.stringify(next);freeze(next);
  assert.throws(()=>resolvePower(next,{type:'RESOLVE_POWER',playerId:'p1',turn:0,accept:true}));assert.throws(()=>resolvePower(next,{type:'RESOLVE_POWER',playerId:'p2',turn:9,accept:true}));
  assert.throws(()=>resolvePower(next,{type:'RESOLVE_POWER',playerId:'p2',turn:0,accept:true,option:999}));assert.equal(JSON.stringify(next),before);
  const accepted=resolvePower(next,{type:'RESOLVE_POWER',playerId:'p2',turn:0,accept:true});assert.equal(accepted.players[1].resources.vp,8);assert.equal(accepted.action.currentPlayerId,'p2');assert.equal(accepted.action.turn,1);
  const declined=resolvePower(next,{type:'RESOLVE_POWER',playerId:'p2',turn:0,accept:false});assert.deepEqual(declined.players[1],next.players[1]);assert.equal(declined.action.pendingPower.length,0);
});
test('power cap and VP exceptions; Taklons Brainstone paths and PI token timing, decline gains nothing',()=>{
  const {state}=fixture();state.action.pendingPower=[{playerId:'p2',power:3}];
  state.players[1].power.bowls=[0,1,5];assert.equal(powerOptions(state)[0].amount,1);assert.equal(powerOptions(state)[0].vp,0);
  state.players[1].power.bowls=[2,4,0];state.players[1].resources.vp=0;assert.equal(powerOptions(state)[0].amount,1);
  state.players[1]= {...createPlayers(['taklons'])[0],id:'p2',number:2};state.structures.push({id:'tak-pi',type:'planetaryInstitute',ownerId:'p2',position:state.structures[0].position});
  const options=powerOptions(state);assert.ok(options.some(o=>o.tokenTiming==='before'));assert.ok(options.some(o=>o.tokenTiming==='after'));assert.ok(new Set(options.map(o=>o.power.brainstone)).size>1);
  for(const option of options)assert.equal(option.power.bowls.reduce((a,b)=>a+b,0),7);
  const declined=resolvePower(state,{type:'RESOLVE_POWER',playerId:'p2',turn:0,accept:false});assert.deepEqual(declined.players[1].power,state.players[1].power);
});
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`real setup and BUILD_MINE ${rulesMode}/${playerCount}, JSON replay, stale actions and map roundtrip`,()=>{
  let executed=0;
  for(let seed=0;seed<6;seed++) {
    const setup=createGameSetup({rulesMode,playerCount,seed}),resources=structuredClone(setup.players.map(p=>p.resources));
    let state=complete(setup);assert.deepEqual(state.players.map(p=>p.resources),resources,'initial placement remains free, including expansion VP');
    state=finishRoundOne(state);
    const json=JSON.stringify(state),map=serializeMap(state.map),legal=getLegalActions(state);
    assert.deepEqual(getLegalActions(JSON.parse(json)),legal,'no random generation on game-state replay');
    assert.deepEqual(getLegalActions(state,'invalid'),[]);
    if(!legal.length)continue;
    const chosen=legal[0],before=state.players.find(p=>p.id===chosen.playerId)!;
    rejects(structuredClone(state),{...chosen,playerId:state.players.find(p=>p.id!==chosen.playerId)!.id});
    rejects(structuredClone(state),{...chosen,position:{q:999,r:999}});
    const exhausted=structuredClone(state);exhausted.players.find(p=>p.id===chosen.playerId)!.supply.mine=0;rejects(exhausted,chosen);
    const occupied=structuredClone(state);occupied.structures.push({id:'blocked',ownerId:chosen.playerId,type:'mine',position:chosen.position});rejects(occupied,chosen);
    freeze(state);
    const next=executeBuildMine(state,JSON.parse(JSON.stringify(chosen))),after=next.players.find(p=>p.id===chosen.playerId)!;
    assert.equal(after.resources.ore,before.resources.ore-chosen.cost.total.ore);
    assert.equal(after.resources.qic,before.resources.qic-chosen.cost.total.qic);
    assert.equal(after.resources.credits,Math.min(30,before.resources.credits-chosen.cost.total.credits+chosen.rewards.credits));
    assert.equal(next.structures.length,state.structures.length+1);assert.equal(JSON.stringify(state),json);assert.equal(serializeMap(next.map),map);
    assert.deepEqual(getCells(deserializeMap(map)),getCells(next.map));rejects(next,chosen);executed++;
  }
  assert.ok(executed>0,'each mode/count must perform a normal mine build with actual starting resources');
});
for(const id of ['moweyds','tinkeroids','darkanians','space-giants'] as const)test(`${id}: all seven standard planets execute using the stored faction table`,()=>{
  for(const planet of PLANET_WHEEL) {
    const {state,action}=fixture(id,planet);state.players[0].research.terraforming=3;
    const expected=id==='darkanians'?1:id==='space-giants'?2:state.terraforming.expensivePlanets.p1.includes(planet)?3:1;
    const q=previewBuildMine(state,action);assert.ok(q.legal);assert.equal(q.cost.terraforming.steps,expected);
    assert.equal(executeBuildMine(state,action).players[0].resources.ore,15-1-expected);
  }
});
test('listed requests are revalidated after balances change; special planet and range QIC costs add up',()=>{
  const {state,action}=fixture('tinkeroids','gaia');state.players[0].research.navigation=0;
  const origin=getCells(state.map).find(c=>c.planet&&distance(c,action.position)===4)!;assert.ok(origin);state.structures[0].position=origin;
  const listed=getLegalActions(state).find(a=>key(a.position)===key(action.position))!;assert.ok(listed);
  assert.equal(listed.cost.range.qic,2);assert.equal(listed.cost.planet.qic,2);assert.equal(listed.cost.total.qic,4);
  state.players[0].resources.qic=3;rejects(state,listed);
});
test('multiple charge offers resolve clockwise before next player, and full bowls need no response',()=>{
  const {state,action}=fixture();const p3={...createPlayers(['xenos'])[0],id:'p3',number:3};state.players.push(p3);state.playerOrder=['p1','p3','p2'];
  for(const id of ['p2','p3'])state.structures.push({id:`${id}-near`,ownerId:id,type:'mine',position:state.structures[0].position});
  const built=executeBuildMine(state,action);assert.deepEqual(built.action.pendingPower.map(p=>p.playerId),['p3','p2']);
  const first=resolvePower(built,{type:'RESOLVE_POWER',playerId:'p3',turn:0,accept:true});assert.equal(first.action.currentPlayerId,'p1');assert.equal(first.action.turn,0);assert.equal(getLegalActions(first).length,0);
  const last=resolvePower(first,{type:'RESOLVE_POWER',playerId:'p2',turn:0,accept:false});assert.equal(last.action.currentPlayerId,'p3');assert.equal(last.action.turn,1);
  state.players[1].power.bowls=[0,0,6];state.players[2].power.bowls=[0,0,6];assert.equal(executeBuildMine(state,action).action.pendingPower.length,0);
});
test('Bescods PI boosts only gray structures; Moweyds power rings increase charge offers',()=>{
  const {state,action}=fixture();const origin=getCells(state.map).find(c=>c.planet==='titanium')!;
  state.players[1]={...createPlayers(['bescods'])[0],id:'p2',number:2};
  state.structures.push({id:'gray-pi',ownerId:'p2',type:'planetaryInstitute',position:origin});
  const target=getCells(state.map).find(c=>c.planet&&c.planet!=='transdim'&&c.planet!=='asteroid'&&key(c)!==key(origin)&&key(c)!==key(state.structures[0].position)&&distance(c,origin)<=2)!;
  assert.ok(target);action.position=target;state.players[0].research.terraforming=3;
  assert.equal(executeBuildMine(state,action).action.pendingPower[0].power,4);
  state.players[1]={...createPlayers(['moweyds'])[0],id:'p2',number:2};state.powerRings=[{ownerId:'p2',position:origin}];
  assert.equal(executeBuildMine(state,action).action.pendingPower[0].power,5);
});

// Fixed expected table, independent of PLANET_WHEEL and the implementation's distance formula.
// Base p.12 habitat diagram: blue-white-black-brown-yellow-orange-red-blue.
const HABITATS=['terra','desert','swamp','oxide','volcanic','titanium','ice'] as const;
const PRINTED_STEPS={
  terra:   [0,3,3,1,2,2,1],
  desert:  [3,0,1,2,1,2,3],
  swamp:   [3,1,0,3,2,1,2],
  oxide:   [1,2,3,0,1,3,2],
  volcanic:[2,1,2,1,0,3,3],
  titanium:[2,2,1,3,3,0,1],
  ice:     [1,3,2,2,3,1,0],
};
for(const f of FACTIONS.filter(f=>!f.expansion))test(`${f.id}: all seven printed habitat distances and actual construction costs`,()=>{
  const expected=PRINTED_STEPS[f.planet as keyof typeof PRINTED_STEPS];
  for(const [i,planet] of HABITATS.entries()) {
    const {state,action}=fixture(f.id,planet);
    assert.equal(terraformingSteps(state.players[0],planet,state.terraforming),expected[i]);
    const quote=previewBuildMine(state,action);assert.ok(quote.legal);
    assert.equal(quote.cost.terraforming.steps,expected[i]);assert.equal(quote.cost.total.ore,1+3*expected[i]);
    const listed=getLegalActions(state).find(a=>key(a.position)===key(action.position))!;assert.ok(listed);assert.deepEqual(listed.cost,quote.cost);
    assert.equal(executeBuildMine(state,action).players[0].resources.ore,15-1-3*expected[i]);
  }
});
