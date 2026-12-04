import test from 'node:test';
import assert from 'node:assert/strict';
import {technologyScenario} from '../scripts/technology-scenario.ts';
import {createGameSnapshot,serializeGameSnapshot} from '../src/game/snapshot.ts';
import {loadGameSnapshot} from '../src/game/load-snapshot.ts';
import {applyInitialPlacement,createGameSetup,currentStep,legalInitialCells} from '../src/game/setup.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
const stripHistory=(s:GameState)=>({...s,history:[]});
function restored(s:GameState){const copy=loadGameSnapshot(serializeGameSnapshot(s));assert.deepEqual(copy,s);assert.deepEqual(getLegalGameActions(copy),getLegalGameActions(s));assert.deepEqual(createGameSnapshot(copy).derived,createGameSnapshot(s).derived);return copy;}
test('actual replay checkpoints preserve pending decisions, action results, and independence from display history',()=>{
 const {replay}=technologyScenario();let s=replay.initial;const seen=new Set<string>();
 for(const raw of replay.steps){
  const a=raw as GameAction|Parameters<typeof applyInitialPlacement>[1];
  const signature=[s.round.number,s.round.phase,s.main.pending[0]?.kind??'',s.action.pendingPower.length?'power':'',s.main.postAction].join(':');
  if(!seen.has(signature)){
   const copy=restored(s);
   const apply=(state:GameState)=>a.type==='place-initial-structure'?applyInitialPlacement(state,a):executeGameAction(state,a);
   assert.deepEqual(apply(copy),apply(s));
   assert.deepEqual(stripHistory(apply(stripHistory(s))),stripHistory(apply(s)));
   seen.add(signature);
  }
  s=a.type==='place-initial-structure'?applyInitialPlacement(s,a):executeGameAction(s,a);
 }
 const finalPass=getLegalGameActions(s).find(a=>a.type==='PASS')!;
 const ended=executeGameAction(restored(s),finalPass);assert.equal(ended.round.phase,'ended');restored(ended);
 assert.ok([...seen].some(x=>x.includes('technology')));assert.ok([...seen].some(x=>x.includes(':power:')));
 console.log('Audit checkpoint signatures:',[...seen].join(', '));
});
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`snapshot continues setup/booster/income/first action: ${rulesMode}/${playerCount}`,()=>{
 let s=createGameSetup({rulesMode,playerCount,seed:'state-completeness'});restored(s);
 while(currentStep(s)){const st=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:st.ownerId,stepIndex:s.placement.index,structureType:st.structureType,position:legalInitialCells(s)[0]});}
 restored(s);let count=0;
 while(s.round.phase!=='action'&&count++<100){const action=getLegalGameActions(s)[0];assert.ok(action);const copy=restored(s);s=executeGameAction(s,action);assert.deepEqual(executeGameAction(copy,action),s);}
 assert.equal(s.round.phase,'action');const action=getLegalGameActions(s)[0];assert.ok(action);assert.deepEqual(executeGameAction(restored(s),action),executeGameAction(s,action));
});
