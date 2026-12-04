import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {firstRoundIncome,startIncome,getLegalRoundActions,executeRoundAction} from '../src/game/round.ts';
import {playerIncome} from '../src/ui/player-display.ts';

for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: Nevlas laboratories give separate power icons, not knowledge`,()=>{
 let initial=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'nevlas-income'}),createPlayers((['nevlas','terrans','xenos','ambas'] as const).slice(0,count)),'p1');
 while(currentStep(initial)){const step=currentStep(initial)!;initial=applyInitialPlacement(initial,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:initial.placement.index,structureType:step.structureType,position:legalInitialCells(initial)[0]});}
 const unoccupied=getCells(initial.map).filter(c=>c.kind==='Main'&&c.planet&&c.planet!=='transdim'&&!initial.structures.some(x=>x.position.q===c.q&&x.position.r===c.r));
 for(const labs of [0,1,2,3]){
  const s=structuredClone(initial),p=s.players[0];p.resources.knowledge=0;p.power.bowls=[12,0,0];
  for(let i=0;i<labs;i++){const c=unoccupied[i];assert.ok(c);s.structures.push({id:`nevlas-lab-${i}`,type:'researchLab',ownerId:p.id,position:{q:c.q,r:c.r}});p.supply.researchLab--;}
  const sources=firstRoundIncome(s,p),labSources=sources.filter(x=>x.name.startsWith('연구소'));
  assert.equal(labSources.length,labs,'each uncovered icon remains an independent income choice');
  assert.ok(labSources.every(x=>x.income.charge===2&&!x.income.knowledge&&!x.income.tokens));
  const expectedKnowledge=sources.reduce((sum,x)=>sum+(x.income.knowledge??0),0);assert.equal(expectedKnowledge,2,'only basic board and science level 1 give knowledge');
  const charge=labSources.reduce((sum,x)=>sum+x.income.charge!,0);
  assert.equal(charge,2*labs);
  assert.equal(playerIncome(s,p).charge,charge);assert.equal(playerIncome(s,p).resource.knowledge,2);
  const institute=structuredClone(s);institute.structures.find(x=>x.ownerId===p.id&&x.type==='mine')!.type='planetaryInstitute';
  assert.deepEqual(firstRoundIncome(institute,institute.players[0]).filter(x=>x.name.startsWith('연구소')),labSources,'institute doubles spending value, not charge income');
  if(labs){
   const academy=structuredClone(s);academy.structures.find(x=>x.id==='nevlas-lab-0')!.type='academy';academy.main.academy[p.id]=['knowledge'];
   assert.equal(playerIncome(academy,academy.players[0]).charge,2*(labs-1));assert.equal(playerIncome(academy,academy.players[0]).resource.knowledge,4);
  }
  startIncome(s);assert.equal(p.resources.knowledge,2);assert.deepEqual(p.power.bowls,[12,0,0],'charge waits for the income selection');
  const icons=s.round.pendingIncome.filter(i=>i.playerId===p.id&&i.source.startsWith('연구소'));assert.equal(icons.length,labs);assert.equal(new Set(icons.map(i=>i.id)).size,labs);
  assert.equal(playerIncome(s,p).pendingCharge,charge);
  let next=s;
  for(const icon of icons){const action=getLegalRoundActions(next).find(a=>a.type==='RESOLVE_INCOME'&&a.iconId===icon.id)!;assert.ok(action);const serialized=JSON.parse(JSON.stringify(next));next=executeRoundAction(next,action);assert.deepEqual(executeRoundAction(serialized,action),next);}
  assert.deepEqual(next.players[0].power.bowls,[12-charge,charge,0]);assert.equal(next.players[0].resources.knowledge,2);assert.equal(playerIncome(next,next.players[0]).pendingCharge,0);
 }
});
