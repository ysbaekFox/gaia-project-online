import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import {previewBuildMine} from '../src/game/build-mine.ts';
import {finishRoundOne} from './round-helpers.ts';
import {efficientActionPlan,allowEfficientAction,mineOpportunity,opportunityAdvice,completeChoice} from '../src/ai/opportunity-strategy.ts';
import {preparedActionPlan,preparedActionAdvice} from '../src/ai/token-preparation.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {OPPORTUNITY_STRATEGY} from '../src/ai/planning-strategy.ts';
import {validatedEvidencePolicy} from '../src/ai/exploration.ts';
const saved=(name:string)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-planning/opportunity/${name}.json`,import.meta.url),'utf8')) as {state:GameState;action:GameAction};
const act=(s:GameState,id:string,type:string,extra:object={}):GameAction=>({type,playerId:id,turn:s.action.turn,revision:s.main.revision,...extra} as GameAction);
for(const name of ['dakanian-mine','dakanian-second-mine'])test(`${name}: actual three-ore terraforming is costly guidance, not an illegal move`,()=>{
 const {state:s,action:a}=saved(name),original=structuredClone(s);assert.equal(a.type,'BUILD_MINE');if(a.type!=='BUILD_MINE')throw new Error();const p=previewBuildMine(s,a);assert.ok(p.legal);assert.equal(p.cost.terraforming.ore,3);
 const n=executeGameAction(s,a),old=preparedActionAdvice(s,'p2',a,n),fresh=opportunityAdvice(s,'p2',a,n);assert.equal(fresh.reasons.paidTerraformOpportunity,-6);assert.ok(fresh.score<old.score);assert.ok(allowEfficientAction(s,'p2',a));assert.ok(previewGameAction(s,a).legal);assert.deepEqual(s,original);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: actual ore efficiency improves with terraforming research`,()=>{
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'opportunity-modes'}),createPlayers((['terrans','geodens','taklons','xenos'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}s=finishRoundOne(s);s.players[0].resources={ore:15,credits:30,knowledge:8,qic:8,vp:10};
 const a=getLegalGameActions(s,'p1').find(a=>a.type==='BUILD_MINE'&&mineOpportunity(s,'p1',a).paidTerraformOpportunity<0)!;assert.ok(a);const bad=mineOpportunity(s,'p1',a).paidTerraformOpportunity;
 const improved=structuredClone(s);improved.players[0].research.terraforming=3;assert.ok(previewGameAction(improved,a).legal);assert.equal(mineOpportunity(improved,'p1',a).paidTerraformOpportunity,0);assert.ok(bad<0);
});
test('free terraforming from a public action is not charged an imaginary three ore',()=>{
 let {state:s,action:raw}=saved('dakanian-mine');if(raw.type!=='BUILD_MINE')throw new Error();s.players[1].power.bowls=[0,0,8];const publicAction=getLegalGameActions(s,'p2').find(a=>a.type==='PUBLIC_ACTION'&&a.id==='power-terraform1')!;assert.ok(publicAction);
 s=executeGameAction(s,{...publicAction,holdTurn:true});const choice=act(s,'p2','CHOOSE_MINE',{position:raw.position});assert.ok(previewGameAction(s,choice).legal);assert.equal(mineOpportunity(s,'p2',choice).paidTerraformOpportunity,0);
});
test('actual Ivits idle discharge remains human-legal but no longer destroys next-turn public options',()=>{
 const {state:s,action:a}=saved('ivits-discharge'),original=structuredClone(s);assert.equal(s.main.postAction,true);assert.equal(preparedActionPlan(s,'p3',a)?.reason,'charge-capacity');assert.ok(previewGameAction(s,a).legal);assert.equal(efficientActionPlan(s,'p3',a),undefined);assert.equal(allowEfficientAction(s,'p3',a),false);assert.deepEqual(s,original);
 const next=executeGameAction(s,a);assert.equal(next.players[2].power.bowls[2],2);assert.equal(next.players[2].resources.ore,6);
});
test('V16 search excludes the actual idle power-to-ore exchange from both choices and execution',async()=>{
 const {state:s}=saved('ivits-discharge');
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'ivits-preserve-public',maxCandidates:24,timeoutMs:8000,search:{...defaultSearch(),strategyVersion:OPPORTUNITY_STRATEGY,iterations:3,branching:12,depth:4,rollout:0}});
 const idle=(a:{type:string;id?:string})=>a.type==='FREE_ACTION'&&a.id==='power-ore';
 assert.ok(!r.analysis.search!.roots[0].visits.some(v=>idle(v.action)));
 assert.notEqual(r.command.kind,'placement');
 const actions=r.command.kind==='draft'||r.command.kind==='income'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];
 assert.ok(actions.length);assert.ok(!actions.some(idle));
 let n=s;for(const a of actions)n=executeGameAction(n,a);
 assert.ok(n.players[2].power.bowls[2]>=s.players[2].power.bowls[2]);
});
test('charge room still permits the least-power discharge when public options survive',()=>{
 const {state:s}=saved('ivits-discharge');s.players[2].power.bowls=[0,0,10];
 const credit=act(s,'p3','FREE_ACTION',{id:'power-credit'}),ore=act(s,'p3','FREE_ACTION',{id:'power-ore'});
 assert.equal(efficientActionPlan(s,'p3',credit)?.reason,'charge-capacity');assert.equal(efficientActionPlan(s,'p3',ore),undefined);
});
test('no predicted passive charging means no speculative capacity-only conversion',()=>{
 const {state:s}=saved('ivits-discharge');s.players[2].power.bowls=[0,0,10];s.main.passed=['p1','p2','p4'];assert.equal(efficientActionPlan(s,'p3',act(s,'p3','FREE_ACTION',{id:'power-credit'})),undefined);
});
test('conversions funding a real main action and final scoring liquidation remain available',()=>{
 const {state:s}=saved('dakanian-mine');s.players[1].resources.ore=0;s.players[1].power.bowls=[0,0,12];const a=act(s,'p2','FREE_ACTION',{id:'power-ore',count:1});assert.equal(efficientActionPlan(s,'p2',a)?.reason,'fund-main-action');
 const {state:last}=saved('ivits-discharge');last.round.number=6;const cash=act(last,'p3','FREE_ACTION',{id:'power-credit',count:2});assert.equal(efficientActionPlan(last,'p3',cash)?.reason,'final-liquidation');
});
test('Ivits stations have actual federation/access value, not phantom resource or VP gains',()=>{
 const {state:s}=saved('ivits-main'),a=getLegalGameActions(s,'p3').find(a=>a.type==='SPECIAL_ACTION'&&a.id==='ivits')!;assert.ok(a);const n=executeGameAction(s,{...a,holdTurn:true}),before=s.players[2],after=n.players[2];
 assert.equal(n.spaceStations.length,s.spaceStations.length+1);assert.equal(after.resources.vp,before.resources.vp);assert.equal(after.resources.ore,before.resources.ore);assert.ok(opportunityAdvice(s,'p3',a,n).reasons.stationAccess>0);
});
test('free-track technology receives the actual follow-up research reward in its prior',()=>{
 const {state:s}=saved('bal-taks-tech'),a=getLegalGameActions(s,'p4').find(a=>a.type==='CHOOSE_TECH'&&a.id==='income-credits')!;const n=executeGameAction(s,{...a,holdTurn:true});assert.ok(n.main.pending.length);
 const done=completeChoice(n,'p4')!;assert.equal(done.main.pending.length,0);assert.ok(opportunityAdvice(s,'p4',a,n).reasons.choiceCompletion>3);assert.equal(n.players[3].research.economy,0,'preview does not apply hypothetical completion to the real successor');
});
test('V16 technology decisions retain a wide menu and measure next-round continuation',async()=>{
 const {state:s}=saved('bal-taks-tech'),original=structuredClone(s);
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'tech-completion',maxCandidates:24,timeoutMs:12000,search:{...defaultSearch(),strategyVersion:OPPORTUNITY_STRATEGY,iterations:3,branching:12,depth:4,rollout:0}});
 const root=r.analysis.search!.roots[0];assert.equal(root.horizonCoverage?.candidateCount,9);assert.ok(root.visits.some(v=>v.horizon?.length));assert.ok(root.visits.some(v=>v.action.type==='CHOOSE_TECH'&&v.action.id==='income-credits'&&v.guidance!.reasons.choiceCompletion>0));validatedEvidencePolicy(root.visits);
 assert.equal(r.command.kind,'draft');if(r.command.kind==='draft'){let n=s;for(const a of r.command.actions)n=executeGameAction(n,a);assert.equal(n.main.pending.length,0);}assert.deepEqual(s,original);
});
