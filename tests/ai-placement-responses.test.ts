import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {networkPlacementEvaluation} from '../src/ai/placement-network.ts';
import {anticipatedPlacementNeighbors} from '../src/ai/placement-responses.ts';
import {initialPlacementEvaluation} from '../src/ai/placement.ts';
import {applyInitialPlacement,legalInitialCells,type GameState} from '../src/game/setup.ts';
import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-placement-responses/geodens.json',import.meta.url),'utf8')) as {state:GameState;selected:Parameters<typeof applyInitialPlacement>[1]};
const eq=(a:{q:number;r:number},b:{q:number;r:number})=>a.q===b.q&&a.r===b.r;
test('actual Geodens alternatives receive a bounded Moweyds reply forecast over every legal proto planet',()=>{
 const {state:s}=fixture(),original=structuredClone(s);
 for(const position of [{q:1,r:1},{q:0,r:3},{q:-3,r:4}]){
  const e=networkPlacementEvaluation(s,'p4',position),r=e.response.replies.find(x=>x.playerId==='p2')!;
  assert.ok(r);assert.equal(r.candidates.length,5);assert.ok(r.neighborProbability>.4&&r.neighborProbability<1);
  assert.ok(Math.abs(r.candidates.reduce((n,x)=>n+x.probability,0)-1)<1e-10);
  assert.deepEqual(r.candidates.filter(x=>x.neighbor).map(x=>x.position),[{q:-1,r:3}]);
  assert.ok(r.confidence<1);assert.ok(r.newPower>0);assert.ok(r.discount>0);assert.ok(e.response.score>1.5);
 }
 assert.deepEqual(s,original);
});
test('nearby placement improves the rival target relative to distant alternative without committing their move',()=>{
 const {state:s,selected}=fixture();
 const forecast=(pos:{q:number;r:number})=>{const next=applyInitialPlacement(s,{...selected,position:pos});return anticipatedPlacementNeighbors(s,'p4',pos,next,(v,id,c)=>initialPlacementEvaluation(v,id,c).score);};
 const near=forecast({q:1,r:1}).replies.find(x=>x.playerId==='p2')!;
 // The same engine comparison without our new structure isolates the attraction.
 const next=applyInitialPlacement(s,{...selected,position:{q:1,r:1}});
 const noNew={...next,structures:s.structures};
 const without=anticipatedPlacementNeighbors(s,'p4',{q:1,r:1},noNew,(v,id,c)=>initialPlacementEvaluation(v,id,c).score).replies.find(x=>x.playerId==='p2')!;
 assert.ok(near.neighborProbability>without.neighborProbability);
});
test('root advice ranks an attractive future neighbor as a competitive opening, not a guaranteed arrival',()=>{
 const {state:s,selected}=fixture();const rows=legalInitialCells(s).map(c=>{const a={...selected,position:{q:c.q,r:c.r}};return {position:a.position,score:scoringConversionAdvice(s,'p4',a,applyInitialPlacement(s,a)).score};});
 assert.ok(rows.find(x=>eq(x.position,{q:1,r:1}))!.score>rows.find(x=>eq(x.position,selected.position))!.score);
});
test('finished opponents and occupied targets are excluded; a repeated placement is not counted twice',()=>{
 const {state:s,selected}=fixture(),pos={q:1,r:1},next=applyInitialPlacement(s,{...selected,position:pos});
 const evaluate=(v:GameState,id:string,c:{q:number;r:number})=>initialPlacementEvaluation(v,id,c).score;
 const done={...next,placement:{...next.placement,status:'complete' as const}};
 assert.equal(anticipatedPlacementNeighbors(s,'p4',pos,done,evaluate).score,0);
 const emptySupply=structuredClone(next);emptySupply.players.find(x=>x.id==='p2')!.supply.mine=0;
 assert.ok(!anticipatedPlacementNeighbors(s,'p4',pos,emptySupply,evaluate).replies.some(x=>x.playerId==='p2'));
 const occupied={...next,structures:[...next.structures,{id:'occupied-proto',ownerId:'p1',type:'mine' as const,position:{q:-1,r:3}}]};
 assert.ok(!anticipatedPlacementNeighbors(s,'p4',pos,occupied,evaluate).replies.some(x=>x.playerId==='p2'));
 const repeated={...next,placement:{...next.placement,steps:[...next.placement.steps,next.placement.steps.at(-1)!]}};
 assert.equal(anticipatedPlacementNeighbors(s,'p4',pos,repeated,evaluate).replies.filter(x=>x.playerId==='p2').length,1);
});
test('existing coverage cannot receive a second charge forecast or stack a trading discount',()=>{
 const {state:s,selected}=fixture(),pos={q:1,r:1};
 const covered=structuredClone(s);covered.structures.find(x=>x.ownerId==='p4')!.position={q:0,r:3};
 const e=networkPlacementEvaluation(covered,'p4',pos),r=e.response.replies.find(x=>x.playerId==='p2')!;
 assert.equal(r.newPower,0);assert.ok(r.discount<=3*r.confidence);
 const withNeighbor=structuredClone(s);withNeighbor.structures.find(x=>x.ownerId==='p1')!.position={q:1,r:0};
 const f=networkPlacementEvaluation(withNeighbor,'p4',pos);assert.ok(f.response.replies.every(x=>x.discount===0));
});
test('a tempting distant alternative lowers the forecast and all quotes use legal engine placement',()=>{
 const {state:s,selected}=fixture(),pos={q:1,r:1},next=applyInitialPlacement(s,{...selected,position:pos});
 const run=(tempting:boolean)=>anticipatedPlacementNeighbors(s,'p4',pos,next,(v,id,c,after)=>{
  assert.ok(legalInitialCells(v,id).some(x=>eq(x,c)));assert.equal(after.structures.length,v.structures.length+1);
  return tempting&&eq(c,{q:9,r:1})?100:0;
 }).replies.find(x=>x.playerId==='p2')!;
 assert.ok(run(true).neighborProbability<run(false).neighborProbability);
});
