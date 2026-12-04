import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {applyInitialPlacement,legalInitialCells,type GameState} from '../src/game/setup.ts';
import {networkPlacementEvaluation} from '../src/ai/placement-network.ts';
import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
import {distance} from '../src/map/layouts.ts';
const fixture=(name:string)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-placement-taklons-bescods/${name}.json`,import.meta.url),'utf8')) as {state:GameState;selected:Parameters<typeof applyInitialPlacement>[1]};
test('actual Taklons opening does not count the same enemy upgrade as a second charge source',()=>{
 const {state:s,selected}=fixture('taklons'),original=structuredClone(s),e=networkPlacementEvaluation(s,'p3',selected.position);
 const enemy=s.structures.find(x=>x.ownerId==='p1')!,own=s.structures.find(x=>x.ownerId==='p3')!;
 assert.ok(distance(enemy.position,own.position)<=2&&distance(enemy.position,selected.position)<=2);
 // Only a conditional second discount; future replies are accounted separately.
 assert.equal(e.network.neighborhood,3);
 const alternative={...selected,position:{q:0,r:1}},next=applyInitialPlacement(s,alternative);
 assert.ok(scoringConversionAdvice(s,'p3',alternative,next).score>scoringConversionAdvice(s,'p3',selected,applyInitialPlacement(s,selected)).score);
 assert.deepEqual(s,original);
});
test('a different building of the SAME opponent still adds a charge opportunity',()=>{
 const {state:s,selected}=fixture('taklons'),before=networkPlacementEvaluation(s,'p3',selected.position);
 const changed=structuredClone(s);changed.structures.push({...changed.structures[0],id:'distinct-enemy',position:{q:7,r:-4}});
 const after=networkPlacementEvaluation(changed,'p3',selected.position);
 assert.equal(after.network.neighborhood-before.network.neighborhood,4);
});
test('the first discounted opening is retained when the old mine had no neighbor',()=>{
 const {state:s,selected}=fixture('taklons');s.structures.find(x=>x.ownerId==='p1')!.position={q:9,r:-5};
 const e=networkPlacementEvaluation(s,'p3',selected.position);assert.equal(e.tradingCredits,3);assert.ok(e.network.neighborhood>=20);
});
test('actual Bescods outer mine stays inferior without suppressing self-play exploration',()=>{
 const {state:s,selected}=fixture('bescods'),original=structuredClone(s),bad=networkPlacementEvaluation(s,'p2',selected.position);
 assert.equal(bad.network.newFleetAccess,0);
 const alternative={...selected,position:{q:-2,r:0}},better=networkPlacementEvaluation(s,'p2',alternative.position);
 assert.ok(better.network.newFleetAccess>4);assert.ok(better.network.newExpansion>bad.network.newExpansion);
 assert.ok(scoringConversionAdvice(s,'p2',alternative,applyInitialPlacement(s,alternative)).score>scoringConversionAdvice(s,'p2',selected,applyInitialPlacement(s,selected)).score);
 for(const c of legalInitialCells(s,'p2'))assert.doesNotThrow(()=>applyInitialPlacement(s,{...selected,position:c}));
 assert.deepEqual(s,original);
});
