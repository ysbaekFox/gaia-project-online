import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {key,type Axial} from '../src/map/hex.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {previewMainAction,type MainAction} from '../src/game/main-actions.ts';
import {finishRoundOne} from './round-helpers.ts';

// Controlled geometry matching the two examples on base rulebook PDF p.15.
// Use actual empty board cells for satellites; Gaia overrides supply the colonies.
function example(mode:'base'|'lost-fleet',redundant:boolean){
 const colonies:Axial[]=redundant
  ?[{q:-1,r:-1},{q:-1,r:0},{q:1,r:-2},{q:2,r:-1}]
  :[{q:-1,r:-1},{q:-1,r:0},{q:1,r:0},{q:1,r:-2}];
 const red:Axial[]=[{q:0,r:-1},{q:1,r:-1}];
 const blue:Axial[]=[{q:-1,r:1},{q:0,r:1}];
 const empties=redundant?red:[...red,...blue];
 for(let seed=0;seed<20;seed++){
  const map=generateMap({rulesMode:mode,playerCount:2,seed:`rulebook-federation-${seed}`});
  const cells=getCells(map),lookup=new Map(cells.map(c=>[key(c),c]));
  const safe=(p:Axial)=>{const c=lookup.get(key(p));return c&&c.kind!=='Interspace';};
  for(const center of cells){
   const shift=(p:Axial)=>({q:p.q+center.q,r:p.r+center.r});
   if(![...colonies,...empties,{q:0,r:0}].every(p=>safe(shift(p))))continue;
   if(!empties.every(p=>!lookup.get(key(shift(p)))!.planet))continue;
   let state=createInitialGame(map,createPlayers(['terrans','xenos']),'p1');
   while(currentStep(state)){
    const step=currentStep(state)!;
    state=applyInitialPlacement(state,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:state.placement.index,structureType:step.structureType,position:legalInitialCells(state)[0]});
   }
   state=finishRoundOne(state);
   state.action.currentPlayerId='p1';state.players[0].power.bowls=[12,0,0];
   state.structures=colonies.map((p,i)=>({id:`example-${i}`,ownerId:'p1',type:i===0?'planetaryInstitute':i===3?'mine':'tradingStation',position:shift(p)}));
   state.planetOverrides=[...colonies,{q:0,r:0}].map(p=>({position:shift(p),planet:'gaia'}));
   const action=(extra:boolean):MainAction=>({type:'FORM_FEDERATION',playerId:'p1',turn:state.action.turn,revision:state.main.revision,structureIds:state.structures.slice(0,extra?4:3).map(x=>x.id),satellites:(extra?red:redundant?red.slice(0,1):blue).map(shift)});
   return {state,action};
  }
 }
 throw new Error('No board location for the rulebook example');
}

for(const mode of ['base','lost-fleet'] as const){
 test(`${mode}: PDF p.15 allows both seven and eight power with two necessary satellites`,()=>{
  const {state,action}=example(mode,false),before=JSON.stringify(state);
  for(const extra of [false,true]){
   const request=action(extra),preview=previewMainAction(state,request);
   assert.equal(preview.legal,true,preview.reason);
   assert.deepEqual(getLegalGameActions(state,'p1',[request]),[request]);
   const next=executeGameAction(state,request);
   assert.equal(next.main.federations[0].structures.length,extra?4:3);
   assert.equal(next.main.federations[0].satellites.length,2);
   assert.equal(next.players[0].power.bowls.reduce((a,b)=>a+b),10);
  }
  assert.equal(JSON.stringify(state),before);
 });
 test(`${mode}: PDF p.15 rejects eight when a mine and satellite can be removed to leave seven`,()=>{
  const {state,action}=example(mode,true),before=JSON.stringify(state);
  const redundant=action(true),minimal=action(false);
  const preview=previewMainAction(state,redundant);
  assert.equal(preview.legal,false);
  assert.match(preview.reason!,/불필요한 행성·위성/);
  assert.deepEqual(getLegalGameActions(state,'p1',[redundant]),[]);
  assert.throws(()=>executeGameAction(state,redundant),/불필요한 행성·위성/);
  assert.equal(previewMainAction(state,minimal).legal,true);
  const next=executeGameAction(state,minimal);
  assert.equal(next.main.federations[0].structures.length,3);
  assert.equal(next.main.federations[0].satellites.length,1);
  assert.equal(JSON.stringify(state),before);
 });
}
