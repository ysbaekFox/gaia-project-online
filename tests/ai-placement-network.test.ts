import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {networkPlacementEvaluation} from '../src/ai/placement-network.ts';import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
import {initialPlacementEvaluation} from '../src/ai/placement.ts';import {expansionRoutes} from '../src/ai/expansion-opportunities.ts';
import {createInitialGame,createInitialGame as initial,applyInitialPlacement,currentStep,legalInitialCells,type GameState} from '../src/game/setup.ts';
import {generateMap} from '../src/map/state.ts';import {createPlayers} from '../src/game/factions.ts';import {key} from '../src/map/hex.ts';
const read=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-placement-network/independent-outpost.json',import.meta.url),'utf8')) as {state:GameState;selected:Parameters<typeof applyInitialPlacement>[1]};
const position={q:8,r:-4},id='p3';
test('an isolated outpost with no possible starting neighbors can win through new fleet and cheap planets',()=>{
 const {state:s,selected}=read(),original=structuredClone(s);
 const ranked=legalInitialCells(s,id).map(p=>{const a={...selected,position:{q:p.q,r:p.r}},n=applyInitialPlacement(s,a);return {p,e:networkPlacementEvaluation(s,id,p,n),score:scoringConversionAdvice(s,id,a,n).score};}).sort((a,b)=>b.score-a.score);
 assert.deepEqual({q:ranked[0].p.q,r:ranked[0].p.r},position);const e=ranked[0].e;
 assert.equal(e.nearbyOpponents.length,0);assert.equal(e.possibleNeighbors.length,0);assert.equal(e.network.neighborhood,0);assert.ok(e.network.newFleetAccess>10);assert.ok(e.planets.some(p=>p.steps===1));assert.ok(e.network.newExpansion>0);assert.deepEqual(s,original);
});
test('a second foothold adds opportunities rather than paying again for existing access',()=>{
 const {state:s}=read(),fresh=networkPlacementEvaluation(s,id,position),overlapping=structuredClone(s);
 overlapping.structures.find(x=>x.ownerId===id)!.position={q:8,r:0};
 const covered=networkPlacementEvaluation(overlapping,id,position);assert.ok(covered.network.newFleetAccess<fresh.network.newFleetAccess);assert.ok(covered.network.newExpansion<fresh.network.newExpansion);
 assert.equal(new Set(fresh.planets.map(p=>key(p.position))).size,fresh.planets.length);
});
test('same-planet alternate terraforming routes do not grant duplicate expansion slots',()=>{
 const {state:s,selected}=read(),n=applyInitialPlacement(s,{...selected,position}),routes=expansionRoutes(n,id),e=networkPlacementEvaluation(s,id,position,n);
 assert.ok(routes.length>new Set(routes.map(x=>key(x.position))).size);assert.equal(new Set(e.planets.map(p=>key(p.position))).size,e.planets.length);
 assert.ok(e.planets.length<=6);assert.ok(!e.planets.some(p=>key(p.position)===key(position)));
});
test('remaining shuttle slots cap access and explored ships are not new targets',()=>{
 const {state:s}=read();s.main.explored[id]=['rebellion','twilight','eclipse'];const e=networkPlacementEvaluation(s,id,position);assert.equal(e.network.newFleetAccess,0);assert.ok(e.ships.every(x=>x.ship==='tfmars'));
});
test('distance alone is not rewarded, and first foothold replaces only hypothetical neighbor value',()=>{
 const {state:s}=read(),good=networkPlacementEvaluation(s,id,position),poor=networkPlacementEvaluation(s,id,{q:-4,r:7});assert.ok(good.score>poor.score);assert.equal(good.network.overlap,0);assert.equal(poor.network.overlap,0);
 const first=initial(generateMap({rulesMode:'base',playerCount:2,seed:'network-first'}),createPlayers(['terrans','xenos']),'p1');
 for(const p of legalInitialCells(first,'p1')){const e=networkPlacementEvaluation(first,'p1',p),old=initialPlacementEvaluation(first,'p1',p);assert.ok(Math.abs(e.score-(old.score-old.possibleNeighbors.length*1.5+e.response.score+e.network.boosterChoice))<1e-9);assert.equal(e.tradingCredits,old.tradingCredits);}
});
test('Gaia and one-step expansion retain engine cost and resource requirements',()=>{
 const {state:s}=read();const q={q:8,r:-5};s.planetOverrides=s.planetOverrides.filter(x=>key(x.position)!==key(q));s.planetOverrides.push({position:q,planet:'gaia'});
 const e=networkPlacementEvaluation(s,id,position);const gaia=e.planets.find(x=>key(x.position)===key(q));assert.ok(gaia,JSON.stringify(e.planets));
 assert.ok(expansionRoutes(applyInitialPlacement(s,{type:'place-initial-structure',ownerId:id,stepIndex:s.placement.index,structureType:'mine',position}),id).some(x=>key(x.position)===key(q)&&x.cost.qic===1&&x.cost.ore===1&&x.cost.credits===2));
 const poor=structuredClone(s);poor.players.find(p=>p.id===id)!.resources.qic=0;const weak=networkPlacementEvaluation(poor,id,position).planets.find(x=>key(x.position)===key(q));assert.ok((weak?.gain??0)<gaia.gain);
});
test('base-game second placements have no imaginary fleet value and stay legal',()=>{
 let s=createInitialGame(generateMap({rulesMode:'base',playerCount:2,seed:'network-base'}),createPlayers(['terrans','xenos']),'p1');
 while(currentStep(s)&&!s.structures.some(x=>x.ownerId===currentStep(s)!.ownerId)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 const step=currentStep(s)!;for(const position of legalInitialCells(s)){const n=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position});const e=networkPlacementEvaluation(s,step.ownerId,position,n);assert.equal(e.network.newFleetAccess,0);assert.ok(Number.isFinite(e.score));}
});
