import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {initialPlacementEvaluation} from '../scripts/initial-placement-planning.ts';
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`planned initial placement stays legal: ${rulesMode}/${playerCount}`,()=>{
 let s=createInitialGame(generateMap({rulesMode,playerCount,seed:'opening-test'}),createPlayers((rulesMode==='base'?['geodens','hadsch-hallas','terrans','xenos'] as const:['moweyds','darkanians','geodens','hadsch-hallas'] as const).slice(0,playerCount)),'p1');
 while(currentStep(s)){
  const st=currentStep(s)!,cells=legalInitialCells(s);
  const ranked=cells.map(position=>({position,v:initialPlacementEvaluation(s,st.ownerId,position)})).sort((a,b)=>b.v.score-a.v.score);
  assert.ok(ranked.length);assert.ok(Number.isFinite(ranked[0].v.score));
  s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:st.ownerId,stepIndex:s.placement.index,structureType:st.structureType,position:ranked[0].position});
 }
 assert.equal(s.placement.status,'complete');
});
test('discount needs an opponent within distance two; possible future neighbors are not counted as a discount',()=>{
 const s=createInitialGame(generateMap({rulesMode:'lost-fleet',playerCount:4,seed:'economic-opening'}),createPlayers(['moweyds','darkanians','geodens','hadsch-hallas']),'p1');
 const pos=legalInitialCells(s)[0],id=currentStep(s)!.ownerId,enemy=s.players.find(p=>p.id!==id)!.id;
 assert.equal(initialPlacementEvaluation(s,id,pos).tradingCredits,6);
 s.structures=[{id:'neighbor',ownerId:enemy,type:'mine',position:{q:pos.q+2,r:pos.r}}];
 const near=initialPlacementEvaluation(s,id,pos);assert.equal(near.tradingCredits,3);assert.deepEqual(near.nearbyOpponents,[enemy]);
 s.structures[0].position.q++;assert.equal(initialPlacementEvaluation(s,id,pos).tradingCredits,6);
 s.structures[0].position.q--;s.structures[0].ownerId=id;assert.equal(initialPlacementEvaluation(s,id,pos).tradingCredits,6);
});
test('ship access uses navigation and two distance per QIC, and records existing exploration',()=>{
 const s=createInitialGame(generateMap({rulesMode:'lost-fleet',playerCount:4,seed:'economic-opening'}),createPlayers(['moweyds','darkanians','geodens','hadsch-hallas']),'p1');
 const p=s.players[0],pos=legalInitialCells(s)[0];p.research.navigation=2;
 const v=initialPlacementEvaluation(s,p.id,pos);assert.equal(v.shipAccess.length,4);
 for(const ship of v.shipAccess)assert.equal(ship.qic,Math.max(0,Math.ceil((ship.distance-2)/2)));
 assert.equal(v.shipAccess.find(x=>x.ship==='tfmars')!.alreadyExplored,true);
});
