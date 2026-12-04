import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {finishRoundOne} from './round-helpers.ts';
import type {GameAction} from '../src/game/actions.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {tokenPreparation,tokenOutlook,preparedActionPlan,allowPreparedAction,preparedActionAdvice} from '../src/ai/token-preparation.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {TOKEN_PREPARATION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {validatedEvidencePolicy} from '../src/ai/exploration.ts';
import {stageAction,confirmDraft} from '../src/ui/action-draft.ts';
const saved=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-planning/xenos-free-action-chain.json',import.meta.url),'utf8')) as {initial:GameState;steps:{action:GameAction}[]};
const p=(s:GameState)=>s.players.find(x=>x.id==='p3')!;
const free=(s:GameState,id='ore-token',count=1):GameAction=>({type:'FREE_ACTION',id,count,playerId:'p3',turn:s.action.turn,revision:s.main.revision});
function depleted(){const s=saved().initial;s.history=[];p(s).power.bowls=[0,1,0];return s;}
test('depleted cycle can buy regular or Xenos tokens without an immediately executable main action',()=>{
 const s=depleted(),original=structuredClone(s);assert.equal(s.main.postAction,true);assert.equal(tokenOutlook(s,'p3').shortage,3);
 for(const id of ['ore-token','xenos-token']){const a=free(s,id),r=tokenPreparation(s,'p3',a)!;assert.ok(r);assert.ok(r.plan.score>0);assert.equal(r.plan.actions.length,2);assert.equal(r.plan.actions[1].type,'END_TURN');assert.ok(allowPreparedAction(s,'p3',a));assert.equal(r.shortageRelief,1);}
 assert.equal(tokenPreparation(s,'p3',free(s,'xenos-token',4)),undefined);assert.deepEqual(s,original);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: depleted cycle preparation is engine-legal and bounded`,()=>{
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'token-preparation-modes'}),createPlayers((['xenos','terrans','geodens','taklons'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.action.currentPlayerId='p1';s.main.postAction=true;s.main.holdTurn=true;s.players[0].power.bowls=[0,1,0];s.players[0].resources.ore=6;
 const a:GameAction={type:'FREE_ACTION',id:'ore-token',count:3,playerId:'p1',turn:s.action.turn,revision:s.main.revision},r=tokenPreparation(s,'p1',a)!;assert.ok(r);assert.ok(previewGameAction(s,a).legal);assert.equal(r.plan.state.players[0].resources.ore,3);assert.deepEqual(r.plan.state.players[0].power.bowls,[3,1,0]);
 assert.equal(tokenPreparation(s,'p1',{...a,count:4}),undefined);
});
test('legally affordable adjacent builds create uncertain passive opportunities, not guaranteed charge',()=>{
 const s=saved().initial;p(s).power.bowls=[0,0,4];p(s).research.economy=3;s.main.economySide='A';
 const o=tokenOutlook(s,'p3'),r=tokenPreparation(s,'p3',free(s))!;assert.equal(o.shortage,0);assert.ok(o.offers.length);assert.ok(o.offers.every(x=>x.probability===.5));assert.ok(r);assert.ok(r.chargeGain>0);
 const before=structuredClone(s);let actual=s;for(const a of r.plan.actions)actual=executeGameAction(actual,a);
 assert.deepEqual(p(actual).power.bowls,[1,0,4]);assert.equal(p(actual).resources.ore,p(s).resources.ore-1);assert.equal(p(actual).resources.vp,p(s).resources.vp);
 assert.deepEqual(s,before);assert.equal(actual.main.postAction,false);
});
test('passed, unaffordable and distant opponents do not create passive-charge evidence',()=>{
 const s=saved().initial;assert.ok(tokenOutlook(s,'p3').offers.length);
 const passed=structuredClone(s);passed.main.passed=passed.players.filter(x=>x.id!=='p3').map(x=>x.id);assert.equal(tokenOutlook(passed,'p3').offers.length,0);
 const broke=structuredClone(s);for(const other of broke.players.filter(x=>x.id!=='p3'))other.resources={ore:0,credits:0,knowledge:0,qic:0,vp:0};assert.equal(tokenOutlook(broke,'p3').offers.length,0);
 const distant=structuredClone(s);for(const x of distant.structures.filter(x=>x.ownerId==='p3'))x.position={q:x.position.q+100,r:x.position.r};assert.equal(tokenOutlook(distant,'p3').offers.length,0);
});
test('next token income, Gaia returns, Nevlas institute and Brainstone reduce the reserve deficit',()=>{
 const income=depleted();income.main.ownedArtifacts.p3.push('income-tokens');assert.equal(tokenOutlook(income,'p3').shortage,1);
 assert.equal(tokenPreparation(income,'p3',free(income,'xenos-token',2)),undefined);
 const returning=depleted();p(returning).gaiaPower=3;assert.equal(tokenOutlook(returning,'p3').shortage,0);assert.equal(tokenPreparation(returning,'p3',free(returning,'xenos-token')),undefined);
 const nevlas=depleted();p(nevlas).factionId='nevlas';p(nevlas).power.bowls=[0,2,0];nevlas.structures.find(x=>x.ownerId==='p3')!.type='planetaryInstitute';assert.equal(tokenOutlook(nevlas,'p3').shortage,0);
 for(const brainstone of [0,'gaia'] as const){const stone=depleted();p(stone).factionId='taklons';p(stone).power.brainstone=brainstone;assert.equal(tokenOutlook(stone,'p3').shortage,0);}
});
test('known token income and unknown future boosters are not mistaken for already-received charge',()=>{
 const s=depleted(),o=tokenOutlook(s,'p3');assert.equal(o.incomeCharge,0);
 const b=structuredClone(s);b.round.selectedBoosters.p3='base-08';assert.equal(tokenOutlook(b,'p3').incomeCharge,0);
 const later=structuredClone(s);later.round.number=6;p(later).gaiaPower=4;later.main.ownedArtifacts.p3=['income-tokens'];const last=tokenOutlook(later,'p3');assert.equal(last.incomeTokensIII,0);assert.equal(last.returningTokens,0);
});
test('excess bowl-I backlog and scarce ore discourage buying; no purchases during passive response',()=>{
 const backlog=saved().initial;p(backlog).power.bowls=[8,2,0];assert.equal(tokenPreparation(backlog,'p3',free(backlog)),undefined);
 const poor=depleted();p(poor).resources.ore=1;assert.ok(previewGameAction(poor,free(poor)).legal);assert.equal(tokenPreparation(poor,'p3',free(poor)),undefined);
 const pending=depleted();pending.action.pendingPower=[{playerId:'p3',power:3}];assert.equal(tokenPreparation(pending,'p3',free(pending)),undefined);
 const passed=depleted();passed.main.passed.push('p3');assert.equal(tokenPreparation(passed,'p3',free(passed)),undefined);
});
test('a depleted cycle without neighbor opportunities can still recover before later rounds, but not stockpile after the last round',()=>{
 const s=depleted();s.main.passed=s.players.filter(x=>x.id!=='p3').map(x=>x.id);assert.equal(tokenOutlook(s,'p3').expectedPassive,0);assert.ok(tokenPreparation(s,'p3',free(s)));
 const last=structuredClone(s);last.round.number=6;assert.equal(tokenPreparation(last,'p3',free(last)),undefined);
});
test('original Xenos purchase/burn/exchange loop remains excluded at every recorded step',()=>{
 const f=saved();let s=f.initial;
 for(const step of f.steps){assert.equal(allowPreparedAction(s,'p3',step.action),false);s=executeGameAction(s,step.action);}
});
test('preparation score records additive costs and returns plus a bounded evidence-based quantity',()=>{
 const s=depleted(),a=free(s,'xenos-token',3),r=tokenPreparation(s,'p3',a)!;assert.ok(r);assert.equal(r.plan.evidence!.count,3);assert.equal(r.plan.evidence!.neededPower,4);
 const advice=preparedActionAdvice(s,'p3',a,r.plan.state);assert.ok(Math.abs(advice.score-Object.values(advice.reasons).reduce((n,x)=>n+x,0))<1e-9);
 const candidates=generateCandidates(s,'p3',{maxCandidates:100,accept:a=>allowPreparedAction(s,'p3',a)}).candidates;
 assert.ok(candidates.some(x=>x.action.type==='FREE_ACTION'&&x.action.id==='xenos-token'));assert.ok(!candidates.some(x=>x.action.type==='FREE_ACTION'&&x.action.id==='xenos-token'&&(x.action.count??1)>3));
});
test('actual V14 MCTS buys a bounded reserve and ends the turn in one replayable draft without imagined charging',async()=>{
 const s=depleted(),original=structuredClone(s),r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'token-preparation',maxCandidates:24,timeoutMs:8000,search:{...defaultSearch(),strategyVersion:TOKEN_PREPARATION_STRATEGY,iterations:1,depth:1,rollout:0}});
 assert.equal(r.command.kind,'draft');if(r.command.kind!=='draft')throw new Error();const actions=r.command.actions;
 assert.equal(actions[0].type,'FREE_ACTION');assert.equal(actions[1].type,'END_TURN');assert.equal(actions.length,2);
 const plan=preparedActionPlan(s,'p3',actions[0])!;assert.equal(plan.reason,'prepare-token-cycle');assert.ok(r.analysis.search!.freeActionPlans![0].evidence);validatedEvidencePolicy(r.analysis.search!.roots[0].visits);
 let draft=null;for(const a of actions)draft=stageAction(s,draft,a);const n=confirmDraft(s,draft!);assert.notEqual(n.action.currentPlayerId,'p3');assert.ok(p(n).resources.ore>=2);assert.equal(p(n).resources.vp,p(s).resources.vp);assert.deepEqual({...n,history:[]},{...plan.state,history:[]});assert.deepEqual(s,original);
});
