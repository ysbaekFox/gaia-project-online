import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {navigationAdvice,navigationHint,navigationPlan,advancedResearchTarget} from '../src/ai/navigation-strategy.ts';
import {competitionAdvice,competitionHint} from '../src/ai/competition-strategy.ts';
import {NAVIGATION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {finishRoundOne} from './round-helpers.ts';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
function fixture(mode:'base'|'lost-fleet'='lost-fleet',count:2|3|4=4){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'public-priority'}),createPlayers((['terrans','xenos','ambas','nevlas'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.main.roundScoring=Array(6).fill('research');
 s.main.technologySlots=s.main.technologySlots.filter(t=>!t.advanced);
 s.players[0].resources={ore:4,credits:8,knowledge:4,qic:0,vp:20};s.players[0].research.navigation=0;
 s.main.pending=[{kind:'research',playerId:'p1'}];return s;
}
function score(s:GameState,a:GameAction){const n=executeGameAction(s,{...a,holdTurn:true});return navigationAdvice(s,'p1',a,n);}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: early research considers navigation before income without a destination`,()=>{
 const s=fixture(mode,count),original=structuredClone(s),actions=getLegalGameActions(s);
 const nav=actions.find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='navigation')!;
 assert.ok(nav);const n=score(s,nav);assert.ok(n.reasons.navigationPlan>0);
 for(const track of ['economy','science']){const a=actions.find(a=>a.type==='CHOOSE_RESEARCH'&&a.track===track)!;assert.ok(n.score>score(s,a).score,`${track}: ${n.score} <= ${score(s,a).score}`);}
 assert.deepEqual(s,original);
});
test('durable range removes delay; covered range does not; plentiful QIC is not perpetual range',()=>{
 const s=fixture();s.players[0].resources.qic=10;assert.equal(navigationPlan(s,'p1').gap,1);
 const nav=structuredClone(s);nav.players[0].research.navigation=2;assert.equal(navigationPlan(nav,'p1').gap,0);
 const tech=structuredClone(s);tech.main.technologies.p1.push({id:'lf-range',covered:false});assert.equal(navigationPlan(tech,'p1').gap,0);
 const covered=structuredClone(tech);covered.main.technologies.p1[0].covered=true;assert.equal(navigationPlan(covered,'p1').gap,1);
 const a=getLegalGameActions(nav).find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='economy')!;assert.equal(score(nav,a).reasons.navigationPlan,0);
});
test('Twilight/booster provide only a usable temporary bridge, not a permanent plan',()=>{
 const s=fixture();s.main.explored.p1=['twilight'];s.main.shipSlots.twilight=['p1'];
 assert.equal(navigationPlan(s,'p1').temporary,true);assert.equal(navigationPlan(s,'p1').gap,.5);
 for(const kind of ['used','no-knowledge','not-explored']){const n=structuredClone(s);if(kind==='used')n.main.used.push('twilight-range');if(kind==='no-knowledge')n.players[0].resources.knowledge=0;if(kind==='not-explored')n.main.explored.p1=[];assert.equal(navigationPlan(n,'p1').gap,1,kind);}
 const b=fixture('base',2);b.round.selectedBoosters.p1='base-05';assert.equal(navigationPlan(b,'p1').gap,.5);
 const spent=structuredClone(b);spent.main.used.push('p1:booster-range');assert.equal(navigationPlan(spent,'p1').gap,1);
});
test('Ivits and Bal Taks avoid mandatory navigation, Bal Taks strongly prefers range technology',()=>{
 for(const faction of ['ivits','bal-taks'] as const){const s=fixture();s.players[0].factionId=faction;assert.equal(navigationPlan(s,'p1').gap,0);if(faction==='bal-taks')assert.ok(!getLegalGameActions(s).some(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='navigation'));}
 const s=fixture();s.players[0].factionId='bal-taks';s.main.pending=[{kind:'technology',playerId:'p1'}];const slot=s.main.technologySlots.find(t=>t.id==='lf-range')!;s.main.explored.p1=[slot.ship!];s.main.shipSlots[slot.ship!]=['p1'];
 const a=getLegalGameActions(s).find(a=>a.type==='CHOOSE_TECH'&&a.id==='lf-range')!;assert.ok(a);assert.equal(score(s,a).reasons.rangeTechnology,12);
 const ordinary=structuredClone(s);ordinary.players[0].factionId='terrans';assert.ok(navigationHint(s,'p1',a)>navigationHint(ordinary,'p1',a));
 const noAccess=structuredClone(s);noAccess.main.explored.p1=[];assert.ok(!getLegalGameActions(noAccess).some(a=>a.type==='CHOOSE_TECH'&&a.id==='lf-range'));
});
test('valuable unclaimed advanced tile justifies a research destination; missing qualification and stolen tiles discount it',()=>{
 const s=fixture();s.players[0].research.science=3;s.main.technologySlots.push({id:'action-ore',advanced:true,track:'science',remaining:1});s.main.technologies.p1=[{id:'income-credits',covered:false}];s.main.federationTokens.p1=[{id:'ore',green:true,source:'federation'}];
 const target=advancedResearchTarget(s,'p1','science');assert.equal(target,10);
 const a=getLegalGameActions(s).find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='science')!;assert.ok(score(s,a).reasons.navigationPlan>0);
 const taken=structuredClone(s);taken.main.technologySlots.find(t=>t.id==='action-ore')!.remaining=0;assert.equal(advancedResearchTarget(taken,'p1','science'),0);assert.ok(score(taken,a).reasons.navigationPlan<0);
 const notReady=structuredClone(s);notReady.main.federationTokens.p1[0].green=false;assert.ok(advancedResearchTarget(notReady,'p1','science')<target);
 const unlocked=structuredClone(s);unlocked.players[0].research.science=4;assert.equal(advancedResearchTarget(unlocked,'p1','science'),0);
});
test('automatic basic-tile advancement uses the same plan; late game retains V3 scoring',()=>{
 const s=fixture();s.main.pending=[{kind:'technology',playerId:'p1'}];const slot=s.main.technologySlots.find(t=>t.track==='economy'&&!t.advanced)!;
 const a=getLegalGameActions(s).find(a=>a.type==='CHOOSE_TECH'&&a.id===slot.id)!;assert.ok(a);assert.equal(score(s,a).reasons.navigationPlan,-8);
 const late=structuredClone(s);late.round.number=6;const n=executeGameAction(late,{...a,holdTurn:true});assert.deepEqual(navigationAdvice(late,'p1',a,n),competitionAdvice(late,'p1',a,n));
});
for(const mode of ['base','lost-fleet'] as const)test(`${mode}: actual MCTS chooses a legal navigation preparation`,async()=>{
 const s=fixture(mode,mode==='base'?2:4),original=structuredClone(s);
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'navigation-check',maxCandidates:32,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:NAVIGATION_STRATEGY,iterations:12,depth:1,branching:8,rollout:0}});
 const first=result.command.kind==='draft'?result.command.actions[0]:result.command.kind==='action'?result.command.action:null;
 assert.ok(first?.type==='CHOOSE_RESEARCH'&&first.track==='navigation',JSON.stringify(first));executeGameAction(s,first);assert.deepEqual(s,original);
});
test('paid research and level-one preparation use the same navigation preference',()=>{
 const s=fixture('base',2);s.main.pending=[];s.players[0].research.navigation=1;
 const actions=getLegalGameActions(s),nav=actions.find(a=>a.type==='RESEARCH'&&a.track==='navigation')!,science=actions.find(a=>a.type==='RESEARCH'&&a.track==='science')!;
 assert.ok(nav&&science);assert.ok(navigationHint(s,'p1',nav)>navigationHint(s,'p1',science));assert.ok(score(s,nav).score>score(s,science).score);
});
for(const mode of ['base','lost-fleet'] as const)test(`${mode}: V4 still competes for public resources`,async()=>{
 const s=fixture(mode,4);s.main.pending=[];s.main.finalScoring=['satellites','distance'];
 for(const p of s.players){p.resources={ore:2,credits:3,knowledge:0,qic:4,vp:20};p.power.bowls=[2,2,4];}
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'public-check',maxCandidates:32,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:NAVIGATION_STRATEGY,iterations:8,depth:2,branching:8,rollout:0}});
 const first=result.command.kind==='draft'?result.command.actions[0]:result.command.kind==='action'?result.command.action:null;
 assert.equal(first?.type,'PUBLIC_ACTION');
});

test('blocked automatic advancement does not invent a research delay penalty',()=>{
 const s=fixture();s.players[0].research.economy=4;s.main.federationTokens.p1=[];s.main.pending=[{kind:'technology',playerId:'p1'}];
 const slot=s.main.technologySlots.find(t=>t.track==='economy'&&!t.advanced)!;
 const a=getLegalGameActions(s).find(a=>a.type==='CHOOSE_TECH'&&a.id===slot.id)!;assert.ok(a);
 assert.equal(navigationHint(s,'p1',a),competitionHint(s,'p1',a));assert.equal(score(s,a).reasons.navigationPlan,undefined);
});
