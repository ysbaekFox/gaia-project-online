import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {finishRoundOne} from './round-helpers.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {previewBuildMine,quoteBuildMines} from '../src/game/build-mine.ts';
import {upgradeCost,upgradeTargets} from '../src/game/main-actions.ts';
import {constructionBudgets,resourceAdvice,stockValue,resourceEstimate,budgetRelief} from '../src/ai/resource-planning.ts';
import {timingAdvice} from '../src/ai/action-timing.ts';
import {planningEstimate,RESOURCE_PLANNING_STRATEGY} from '../src/ai/planning-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-planning/opportunity/ivits-main.json',import.meta.url),'utf8')).state as GameState;
const publicAction=(s:GameState,id:string)=>({type:'PUBLIC_ACTION' as const,playerId:'p3',turn:s.action.turn,revision:s.main.revision,id,holdTurn:true});
test('actual Ivits lab budget includes a new mine, both upgrades and missing range QIC',()=>{
 const s=fixture(),original=structuredClone(s),b=constructionBudgets(s,'p3').find(x=>x.target==='researchLab')!;
 assert.deepEqual(b.steps,['mine','tradingStation','researchLab']);assert.deepEqual(b.cost,{ore:6,credits:10,qic:2});assert.deepEqual(b.missing,{ore:1,credits:0,qic:2});assert.equal(b.funded,false);assert.deepEqual(s,original);
 const a=publicAction(s,'power-ore'),n=executeGameAction(s,a);assert.equal(constructionBudgets(n,'p3').find(x=>x.target==='researchLab')!.funded,false,'ore does not fabricate missing QIC');
});
test('actual resource choice reverses V17 preference without changing costs or granting a lab',()=>{
 const s=fixture(),ore=publicAction(s,'power-ore'),credits=publicAction(s,'power-credits'),o=executeGameAction(s,ore),c=executeGameAction(s,credits);
 assert.ok(timingAdvice(s,'p3',ore,o).score<timingAdvice(s,'p3',credits,c).score);
 const oa=resourceAdvice(s,'p3',ore,o),ca=resourceAdvice(s,'p3',credits,c);
 assert.ok(oa.score>ca.score);assert.equal(oa.reasons.constructionBudget,4);assert.equal(ca.reasons.constructionBudget,0);assert.ok(ca.reasons.resourceStockChange>0);
 assert.equal(oa.reasons.resourceBottleneck,undefined);assert.equal(oa.reasons.resourceUse,undefined);
 assert.equal(o.players[2].resources.ore,7);assert.equal(c.players[2].resources.credits,24);assert.deepEqual(o.structures,s.structures);
});
test('a funded quote pays the cumulative engine costs and still values completing the lab',()=>{
 let s=fixture();const b=constructionBudgets(s,'p3').find(x=>x.target==='researchLab')!;
 // A funded test position, not resources inserted into a live/search trajectory.
 s.players[2].resources={...s.players[2].resources,ore:b.cost.ore,credits:b.cost.credits,qic:b.cost.qic};
 for(const to of b.steps){
  s={...s,action:{...s.action,currentPlayerId:'p3',pendingPower:[]},main:{...s.main,postAction:false}};
  const base={playerId:'p3',turn:s.action.turn,revision:s.main.revision,position:b.position,holdTurn:true};
  const a=to==='mine'?{...base,type:'BUILD_MINE' as const}:{...base,type:'UPGRADE' as const,to};
  const n=executeGameAction(s,a);
  if(to==='researchLab')assert.ok(resourceAdvice(s,'p3',a,n).score>0,'stock value must not make spending for technology worthless');
  s=n;
 }
 assert.equal(s.players[2].resources.ore,0);assert.equal(s.players[2].resources.credits,0);assert.equal(s.players[2].resources.qic,0);
 assert.ok(s.structures.some(x=>x.ownerId==='p3'&&x.type==='researchLab'));assert.ok(s.main.pending.some(x=>x.kind==='technology'));
});
test('credits remain preferable when the construction budget actually lacks credits',()=>{
 const s=fixture();s.players[2].resources.ore=10;s.players[2].resources.credits=0;
 const ore=publicAction(s,'power-ore'),credits=publicAction(s,'power-credits');
 assert.ok(resourceAdvice(s,'p3',credits,executeGameAction(s,credits)).score>resourceAdvice(s,'p3',ore,executeGameAction(s,ore)).score);
});
for(const [r,start] of [['ore',4],['credits',8],['knowledge',4],['qic',3]] as const)test(`${r} keeps marginal stock value above the former threshold`,()=>{
 const s=fixture();s.players[2].resources[r]=start;const n=structuredClone(s),nn=structuredClone(s);n.players[2].resources[r]++;nn.players[2].resources[r]+=2;
 const first=stockValue(n,'p3')-stockValue(s,'p3'),second=stockValue(nn,'p3')-stockValue(n,'p3');assert.ok(first>0);assert.ok(Math.abs(first-second)<1e-9);
 assert.ok(resourceEstimate(nn,'p3')>resourceEstimate(n,'p3'));
});
test('resource caps use only actual receipt, and terminal state has no resource forecast premium',()=>{
 const s=fixture();s.players[2].resources.ore=15;const a=publicAction(s,'power-ore'),n=executeGameAction(s,a);assert.equal(resourceAdvice(s,'p3',a,n).reasons.resourceStockChange,0);assert.equal(budgetRelief(s,'p3',n),0);
 s.round.number=6;assert.equal(stockValue(s,'p3'),0);assert.equal(resourceEstimate(s,'p3'),planningEstimate(s,'p3'));s.round.phase='ended';assert.equal(resourceEstimate(s,'p3'),s.players[2].resources.vp);
});
test('quotes cannot authorize unaffordable construction or fabricate asteroid formers',()=>{
 const s=fixture(),original=structuredClone(s),v={...s,main:{...s.main,postAction:false}};
 const requests=getCells(s.map).map(c=>({type:'BUILD_MINE' as const,playerId:'p3',turn:s.action.turn,revision:s.main.revision,position:{q:c.q,r:c.r}}));
 const quotes=quoteBuildMines(v,requests),i=quotes.findIndex((q,i)=>q&&!previewBuildMine(v,requests[i]).legal);assert.ok(i>=0);assert.equal('legal' in quotes[i]!,false);assert.throws(()=>executeGameAction(v,requests[i]));
 for(let k=0;k<requests.length;k++)if(getCells(s.map)[k].planet==='asteroid')assert.equal(quotes[k],undefined);
 assert.deepEqual(s,original);
});
test('no supply means no imaginary upgrade chain, and faction paths come from the engine',()=>{
 const s=fixture();s.players[2].supply.tradingStation=0;assert.ok(!constructionBudgets(s,'p3').some(x=>x.target==='researchLab'));
 s.players[2].factionId='bescods';assert.deepEqual(upgradeTargets(s,'p3','researchLab'),['planetaryInstitute']);assert.deepEqual(upgradeTargets(s,'p3','tradingStation'),['academy','researchLab']);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: owned mine to lab uses engine cumulative cost and current supply`,()=>{
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'resource-budget'}),createPlayers((['terrans','geodens','taklons','xenos'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}s=finishRoundOne(s);
 const b=constructionBudgets(s,'p1').find(x=>x.target==='researchLab')!;assert.ok(b);assert.deepEqual(b.steps,['tradingStation','researchLab']);assert.equal(b.cost.ore,5);assert.equal(b.cost.credits,(upgradeCost(s,'p1',b.position,'mine','tradingStation').credits??0)+5);assert.equal(b.cost.qic,0);
});
test('V18 MCTS exposes resource and budget reasons and executes a legal complete request',async()=>{
 const s=fixture(),r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'resource-budget',maxCandidates:40,timeoutMs:20000,search:{...defaultSearch(),strategyVersion:RESOURCE_PLANNING_STRATEGY,iterations:3,depth:4,branching:12,rollout:0}});
 assert.ok(r.analysis.search!.roots[0].visits.some(v=>v.action.type==='PUBLIC_ACTION'&&v.action.id==='power-ore'&&v.guidance!.reasons.constructionBudget>0));
 const requests=r.command.kind==='draft'||r.command.kind==='income'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];assert.ok(requests.length);let n=s;for(const a of requests)n=executeGameAction(n,a);assert.equal(n.main.pending.length,0);
});
