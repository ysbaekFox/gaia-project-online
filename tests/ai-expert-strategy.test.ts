import {SCORING_CONVERSION_STRATEGY} from '../src/ai/planning-strategy.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {EXPERT_STRATEGY,FACTION_RESEARCH,actionAdvice,boosterPreference,researchPreference,technologyValue,expertEstimate,expertUtilities,objectiveRankValue} from '../src/ai/expert-strategy.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers,FACTIONS} from '../src/game/factions.ts';
import type {FactionId} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {finishRoundOne} from './round-helpers.ts';
import {defaultSearch,chooseSearchDecision} from '../src/ai/search.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {loadAiProfile} from '../server/ai-profile.ts';
import {defaultLearning,learningProfile} from '../server/learning-loop.ts';

function fixture(mode:'base'|'lost-fleet'='base',count:2|3|4=2,faction:FactionId='terrans'){
 const used=new Set([FACTIONS.find(f=>f.id===faction)!.boardId]);const others=FACTIONS.filter(f=>{if(f.expansion||used.has(f.boardId))return false;used.add(f.boardId);return true;});
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'expert-tests'}),createPlayers([faction,...others.slice(0,count-1).map(f=>f.id)]),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 return finishRoundOne(s);
}
const settings=(extra={})=>({policyVersion:'mcts-retrieval-v1',seed:'expert-check',maxCandidates:48,timeoutMs:15000,search:{...defaultSearch(),iterations:24,depth:2,branching:12,rollout:0,strategyVersion:EXPERT_STRATEGY,...extra}});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: expert search records reasons and commits legal requests without mutating input`,async()=>{
 const s=fixture(mode,count),original=structuredClone(s);const result=await chooseSearchDecision(s,settings());
 assert.deepEqual(s,original);assert.equal(result.analysis.search!.strategyVersion,EXPERT_STRATEGY);
 assert.ok(result.analysis.search!.roots[0].visits.some(v=>v.guidance&&Object.keys(v.guidance.reasons).length>0));
 const requests=result.command.kind==='placement'?[]:result.command.kind==='action'?[result.command.action]:result.command.actions;
 assert.ok(requests.length);let next=s;for(const a of requests)next=executeGameAction(next,a);
 assert.notDeepEqual(next,s);
});
test('first-round Rebellion survives candidate pruning and is selected',async()=>{
 const s=fixture('lost-fleet',4);s.players[0].resources={ore:12,credits:20,knowledge:8,qic:6,vp:25};s.main.explored.p1.push('rebellion');s.main.shipSlots.rebellion.push('p1');
 assert.ok(getLegalGameActions(s).some(a=>a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech'));
 const decision=await chooseSearchDecision(s,{...settings(),maxCandidates:12});
 const first=decision.command.kind==='draft'?decision.command.actions[0]:decision.command.kind==='action'?decision.command.action:null;
 assert.equal(first?.type,'PUBLIC_ACTION');assert.equal(first&&'id' in first?first.id:null,'rebellion-tech');
 const root=decision.analysis.search!.roots[0];assert.equal(root.visits.find(v=>v.action.type==='PUBLIC_ACTION'&&v.action.id==='rebellion-tech')!.guidance!.reasons.rebellion,100);
});
test('after main action, ore dumping loses to ending turn in real search',async()=>{
 const s=fixture();s.main.holdTurn=true;s.main.postAction=true;s.players[0].resources={ore:9,credits:17,knowledge:0,qic:2,vp:10};
 const actions=getLegalGameActions(s),trade=actions.find(a=>a.type==='FREE_ACTION'&&a.id==='ore-credit')!,end=actions.find(a=>a.type==='END_TURN')!;assert.ok(trade&&end);
 assert.ok(actionAdvice(s,'p1',trade,executeGameAction(s,trade)).score<actionAdvice(s,'p1',end,executeGameAction(s,end)).score);
 const r=await chooseSearchDecision(s,settings());const a=r.command.kind==='draft'?r.command.actions[0]:r.command.kind==='action'?r.command.action:null;assert.equal(a?.type,'END_TURN');
});
test('early affordable mine includes future income; later mine still has objective value',()=>{
 const s=fixture();s.players[0].resources={ore:15,credits:30,knowledge:5,qic:12,vp:20};s.main.roundScoring=Array(6).fill('research');
 const a=getLegalGameActions(s).find(a=>a.type==='BUILD_MINE')!;assert.ok(a);
 const first=actionAdvice(s,'p1',a,executeGameAction(s,{...a,holdTurn:true}));const late=structuredClone(s);late.round.number=6;
 const last=actionAdvice(late,'p1',a,executeGameAction(late,{...a,holdTurn:true}));assert.ok(first.score>last.score);
});
test('booster Gaia chain requires a reachable transformation target and a former/real preparation',()=>{
 const s=fixture('lost-fleet',4);s.players[0].resources.qic=12;s.players[0].gaiaformers.available=1;
 const yes=boosterPreference(s,'p1','lost-fleet-04');s.players[0].gaiaformers.available=0;s.players[0].resources.knowledge=0;
 const no=boosterPreference(s,'p1','lost-fleet-04');assert.ok(yes>no+10);
 const early=boosterPreference(s,'p1','base-02',1),late=boosterPreference(s,'p1','base-02',6);assert.ok(early>late);
});
test('advanced tiles vary with effect, holdings and remaining passes, and a stolen tile removes its research attraction',()=>{
 const s=fixture();s.main.federationTokens.p1=[{id:'ore',green:true,source:'test'}];
 const one=technologyValue(s,'p1','pass-federations');s.main.federationTokens.p1.push({id:'credits',green:true,source:'test'});assert.ok(technologyValue(s,'p1','pass-federations')>one);
 s.players[0].research.science=3;s.main.technologySlots=[{id:'pass-federations',track:'science',advanced:true,remaining:1}];
 const available=researchPreference(s,'p1','science');s.main.technologySlots[0].remaining=0;assert.ok(researchPreference(s,'p1','science')<available);
 s.round.number=6;assert.ok(technologyValue(s,'p1','pass-federations')<one);
});
test('all factions have finite, distinct, small research affinities and finite utilities',()=>{
 assert.deepEqual(Object.keys(FACTION_RESEARCH).sort(),FACTIONS.map(f=>f.id).sort());
 for(const f of FACTIONS){const s=fixture(f.expansion?'lost-fleet':'base',2,f.id);const values=s.players.map(p=>expertEstimate(s,p.id));assert.ok(values.every(Number.isFinite));assert.ok(expertUtilities(s,values).every(Number.isFinite));}
 assert.notDeepEqual(FACTION_RESEARCH.terrans,FACTION_RESEARCH['hadsch-hallas']);
});
test('terminal utility is actual outcome, not remaining guidance or ranking estimate',()=>{
 const s=fixture();s.round.phase='ended';s.players[0].resources.vp=150;s.players[1].resources.vp=100;
 assert.equal(expertEstimate(s,'p1'),150);assert.deepEqual(expertUtilities(s,[999,-20]),[1.25,.2]);
 assert.ok(Number.isFinite(objectiveRankValue(s,'p1','satellites')));
});
test('new learning opts into strategy, old null-model comparison stays frozen',()=>{
 assert.equal(defaultLearning.strategyVersion,SCORING_CONVERSION_STRATEGY);assert.equal(learningProfile({...defaultLearning,strategyVersion:undefined},null).search!.strategyVersion,undefined);
 const old=process.env.GAIA_AI_STRATEGY;try{process.env.GAIA_AI_STRATEGY='none';assert.equal(loadAiProfile().search!.strategyVersion,undefined);delete process.env.GAIA_AI_STRATEGY;assert.equal(loadAiProfile().search!.strategyVersion,SCORING_CONVERSION_STRATEGY);}finally{if(old===undefined)delete process.env.GAIA_AI_STRATEGY;else process.env.GAIA_AI_STRATEGY=old;}
});

test('navigation alternatives and asteroid objective change research preference',()=>{
 const s=fixture('lost-fleet',4);s.players[0].research.navigation=1;
 const plain=researchPreference(s,'p1','navigation');s.main.technologies.p1.push({id:'lf-range',covered:false});
 assert.ok(researchPreference(s,'p1','navigation')<plain);
 s.main.finalScoring=['sectors'];const noAsteroids=researchPreference(s,'p1','gaiaProject');s.main.finalScoring=['asteroid'];
 assert.ok(researchPreference(s,'p1','gaiaProject')>noAsteroids);
});
test('public races use actual costs and access, and do not treat personal actions as contested',()=>{
 const s=fixture('lost-fleet',2);s.players[0].power.bowls=[0,0,8];
 const a=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='power-credits')!;assert.ok(a);
 s.players[1].power.bowls=[0,0,3];s.players[1].power.brainstone=undefined;
 const scarce=actionAdvice(s,'p1',a,executeGameAction(s,{...a,holdTurn:true})).reasons.race;
 s.players[1].power.bowls=[0,0,4];const contested=actionAdvice(s,'p1',a,executeGameAction(s,{...a,holdTurn:true})).reasons.race;
 assert.ok(contested>scarce);s.main.passed.push('p2');assert.equal(actionAdvice(s,'p1',a,executeGameAction(s,{...a,holdTurn:true})).reasons.race,0);
});
test('late pass boosters depend on actual colonies rather than a fixed booster tier',()=>{
 const s=fixture();s.round.number=6;s.players[0].resources={ore:15,credits:30,knowledge:0,qic:12,vp:20};
 const low=boosterPreference(s,'p1','base-06'),mine=getLegalGameActions(s).find(a=>a.type==='BUILD_MINE')!;assert.ok(mine);
 const next=executeGameAction(s,{...mine,holdTurn:true});assert.ok(boosterPreference(next,'p1','base-06')>low);
});
test('legal ore conversions remain available despite strategic penalties',()=>{
 const s=fixture();s.players[0].resources.ore=5;s.players[0].resources.credits=0;
 const a=getLegalGameActions(s).find(a=>a.type==='FREE_ACTION'&&a.id==='ore-credit')!;assert.ok(a);
 const next=executeGameAction(s,{...a,holdTurn:true});assert.equal(next.players[0].resources.credits,1);
 assert.ok(actionAdvice(s,'p1',a,next).reasons.conserve<0);
});
test('strategy is rejected if unknown or combined with old retrieval targets',async()=>{
 const s=fixture();await assert.rejects(chooseSearchDecision(s,settings({strategyVersion:'unknown'})),/전략/);
 await assert.rejects(chooseSearchDecision(s,settings({datasetVersion:'a'.repeat(64)})),/Qdrant/);
});

test('spent technology has no phantom remaining use before passing or in the final round',()=>{
 const s=fixture();const unused=technologyValue(s,'p1','charge4',false);
 s.main.used.push('p1:charge4');const used=technologyValue(s,'p1','charge4',false);assert.ok(used<unused);
 s.main.passed.push('p1');assert.equal(technologyValue(s,'p1','charge4',false),used);
 s.round.number=6;s.main.passed=[];assert.equal(technologyValue(s,'p1','charge4',false),0);
});
test('when only wasteful conversions remain, pass without destroying ore or knowledge',async()=>{
 const s=fixture();s.round.selectedBoosters.p1='base-08';s.players[0].resources={ore:3,credits:0,knowledge:0,qic:0,vp:10};s.players[0].power.bowls=[0,0,0];
 const actions=getLegalGameActions(s);assert.ok(actions.every(a=>['PASS','FREE_ACTION'].includes(a.type)));
 const r=await chooseSearchDecision(s,settings({iterations:4,depth:2,branching:6}));
 const a=r.command.kind==='draft'?r.command.actions[0]:r.command.kind==='action'?r.command.action:null;assert.equal(a?.type,'PASS');
});
