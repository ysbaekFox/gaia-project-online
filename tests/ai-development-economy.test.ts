import test from 'node:test';import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement,type GameState} from '../src/game/setup.ts';
import {createPlayers,FACTIONS,type FactionId,type StructureType} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';import {finishRoundOne} from './round-helpers.ts';
import {firstRoundIncome} from '../src/game/round.ts';import {upgradeTargets} from '../src/game/main-actions.ts';
import {executeGameAction,previewGameAction,type GameAction} from '../src/game/actions.ts';
import {developmentEconomy,developmentEconomyValue,developmentEconomyDelta} from '../src/ai/development-economy.ts';
import {scoringConversionAdvice,scoringConversionEstimate,scoringConversionEconomy,scoringConversionExtra} from '../src/ai/scoring-conversion.ts';
import {technologyReturnEconomy} from '../src/ai/technology-return.ts';import {completeTacticalEffect} from '../src/ai/technology-choices.ts';
import {baselineValue} from '../src/ai/baseline.ts';
function fixture(f:FactionId='bescods',mode:'base'|'lost-fleet'='lost-fleet',count:2|3|4=2){
 const others: FactionId[]=['terrans','geodens','xenos','nevlas'].filter(id=>FACTIONS.find(x=>x.id===id)!.planet!==FACTIONS.find(x=>x.id===f)!.planet) as FactionId[];
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'development-economy'}),createPlayers([f,...others.slice(0,count-1)]),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.action.currentPlayerId='p1';s.action.pendingPower=[];s.main.holdTurn=true;
 s.players[0].resources={ore:10,credits:8,knowledge:8,qic:3,vp:20};return s;
}
// Synthetic comparison snapshots: conserve building supply while varying board topology.
function structure(s:GameState,type:StructureType){const n=structuredClone(s),x=n.structures.find(x=>x.ownerId==='p1')!,p=n.players[0];p.supply[x.type]++;p.supply[type]--;x.type=type;return n;}
const request=(s:GameState,a:Partial<GameAction>)=>({...a,playerId:'p1',turn:s.action.turn,revision:s.main.revision,holdTurn:true}) as GameAction;
test('knowledge income is more valuable when it closes a real research budget than when stock is abundant',()=>{
 const base=fixture('terrans');base.players[0].resources.knowledge=0;const lab=structure(base,'researchLab');
 const low=developmentEconomyDelta(base,'p1',lab),rich=structuredClone(base);rich.players[0].resources.knowledge=12;
 const high=developmentEconomyDelta(rich,'p1',structure(rich,'researchLab'));
 assert.ok(low>high);assert.ok(developmentEconomy(base,'p1').knowledgeTarget>=4);
 // This snapshot swaps a mine for a lab WITHOUT awarding a technology. The
 // knowledge icon alone need not outweigh the lost ore; real paid acquisition
 // and its technology/research are tested separately below.
 assert.ok(developmentEconomy(lab,'p1').nextIncome.knowledge>developmentEconomy(base,'p1').nextIncome.knowledge);
});
test('credit-producing Bescods labs support expansion budgets, while an alternate credit engine reduces dependence',()=>{
 const base=fixture(),lab=structure(base,'researchLab'),pi=structure(lab,'planetaryInstitute');
 assert.deepEqual(firstRoundIncome(lab,lab.players[0]).find(x=>x.id==='labs')!.income,{credits:3});
 const keep=developmentEconomyValue(lab,'p1')-developmentEconomyValue(pi,'p1');assert.ok(keep>0);
 const covered=structuredClone(lab);covered.main.technologies.p1.push({id:'income-credits',covered:false});
 const coveredLoss=developmentEconomyValue(covered,'p1')-developmentEconomyValue(structure(covered,'planetaryInstitute'),'p1');
 assert.ok(coveredLoss<keep);assert.deepEqual(upgradeTargets(lab,'p1','researchLab'),['planetaryInstitute']);
 assert.deepEqual(upgradeTargets(lab,'p1','tradingStation'),['academy','researchLab']);
});
test('ore and QIC funding constrain credit demand; shared budgets are not summed across alternative builds',()=>{
 const s=structure(fixture(),'researchLab'),poor=structuredClone(s);poor.players[0].resources.ore=0;poor.players[0].resources.qic=0;
 const a=developmentEconomy(s,'p1'),b=developmentEconomy(poor,'p1');assert.ok(a.creditTarget>b.creditTarget);
 assert.equal(a.creditTarget,Math.min(30,2*Math.max(0,...a.plans.map(x=>x.creditsNeeded))));
});
test('navigation and available advanced destinations expand knowledge demand; blocked tracks do not',()=>{
 const s=fixture('terrans');s.players[0].research.artificialIntelligence=2;
 const slot=s.main.technologySlots.find(x=>x.advanced&&x.track==='artificialIntelligence')!;assert.ok(slot);slot.remaining=1;
 assert.equal(developmentEconomy(s,'p1').knowledgeTarget,8);
 const gone=structuredClone(s);gone.main.technologySlots.find(x=>x.id===slot.id)!.remaining=0;
 assert.equal(developmentEconomy(gone,'p1').knowledgeTarget,4);
 const blocked=structuredClone(s);for(const t of Object.keys(blocked.players[0].research) as (keyof typeof blocked.players[0]['research'])[])blocked.players[0].research[t]=4;
 blocked.main.federationTokens.p1=[];assert.equal(developmentEconomy(blocked,'p1').knowledgeTarget,0);
});
test('additional credits and knowledge remain beneficial; the correction telescopes over resource cycles',()=>{
 for(const round of [1,3,5])for(const resource of ['credits','knowledge'] as const){
  const s=structure(fixture('terrans'),'researchLab');s.round.number=round;s.players[0].resources[resource]=3;
  const n=structuredClone(s);n.players[0].resources[resource]++;
  assert.ok(baselineValue(n,'p1')+developmentEconomyValue(n,'p1')>baselineValue(s,'p1')+developmentEconomyValue(s,'p1'));
  assert.ok(scoringConversionEstimate(n,'p1')>scoringConversionEstimate(s,'p1'));
  assert.ok(Math.abs(developmentEconomyDelta(s,'p1',n)+developmentEconomyDelta(n,'p1',s))<1e-9);
 }
});
test('booster income is not multiplied into future rounds, and no development premium survives the final round',()=>{
 const s=fixture();s.round.selectedBoosters.p1='base-01';const other=structuredClone(s);other.round.selectedBoosters.p1='base-02';
 assert.deepEqual(developmentEconomy(s,'p1').projected,developmentEconomy(other,'p1').projected);
 const last=structuredClone(s);last.round.number=6;assert.equal(developmentEconomyValue(last,'p1'),0);const ended=structuredClone(last);ended.round.phase='ended';assert.equal(developmentEconomyValue(ended,'p1'),0);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: paid lab acquisition completes its actual technology and research before evaluation`,()=>{
 const s=structure(fixture('bescods',mode,count),'tradingStation'),original=structuredClone(s),a=request(s,{type:'UPGRADE',position:s.structures.find(x=>x.ownerId==='p1')!.position,to:'researchLab'});
 assert.ok(previewGameAction(s,a).legal);const pending=executeGameAction(s,a);assert.equal(pending.main.pending[0].kind,'technology');
 const done=completeTacticalEffect(s,'p1',a)!;assert.ok(done);assert.equal(done.state.main.pending.length,0);assert.ok(done.state.main.technologies.p1.length>s.main.technologies.p1.length);
 assert.ok(Object.values(done.state.players[0].research).reduce((a,b)=>a+b,0)>Object.values(s.players[0].research).reduce((a,b)=>a+b,0));
 assert.equal(done.reasons.developmentEconomy,developmentEconomyDelta(s,'p1',done.state));
 assert.ok(Number.isFinite(scoringConversionAdvice(s,'p1',a,pending).reasons.developmentEconomy));assert.deepEqual(s,original);
 const poor=structuredClone(s);poor.players[0].resources.ore=0;assert.equal(previewGameAction(poor,request(poor,{type:'UPGRADE',position:a.type==='UPGRADE'?a.position:{q:0,r:0},to:'researchLab'})).legal,false);
});
test('all factions use their actual board income instead of a hardcoded research-lab reward',()=>{
 for(const f of FACTIONS){const s=structure(fixture(f.id),'researchLab'),original=structuredClone(s),e=developmentEconomy(s,'p1');
  for(const k of ['ore','credits','knowledge','qic'] as const){const expected=firstRoundIncome(s,s.players[0]).filter(x=>x.id!=='booster').reduce((n,x)=>n+(x.income[k]??0),0);assert.equal(e.nextIncome[k],expected,`${f.id}/${k}`);}
  assert.ok(Number.isFinite(e.score));assert.deepEqual(s,original);
 }
});
test('saved training-return contract is unchanged while live strategic search gains the connected evaluator',()=>{
 const s=fixture();assert.equal(scoringConversionEconomy(s,'p1').estimate,technologyReturnEconomy(s,'p1').estimate+scoringConversionExtra(s,'p1'));
 assert.notEqual(developmentEconomyValue(s,'p1'),0);
});
