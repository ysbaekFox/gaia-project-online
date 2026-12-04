import test from 'node:test';import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement,type GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';import {generateMap} from '../src/map/state.ts';
import {finishRoundOne} from './round-helpers.ts';import {completeTacticalEffect} from '../src/ai/technology-choices.ts';
import {researchStepAssessment,navigationRunway} from '../src/ai/research-landmarks.ts';
import {executeGameAction,previewGameAction,type GameAction} from '../src/game/actions.ts';
import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';import {navigationRange} from '../src/game/terraforming.ts';
function fixture(mode:'base'|'lost-fleet'='base',count:2|3|4=2){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'research-landmarks'}),createPlayers((['terrans','xenos','ambas','nevlas'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.action.currentPlayerId='p1';s.main.holdTurn=true;s.players[0].resources={ore:10,credits:25,knowledge:4,qic:12,vp:20};s.players[0].power.bowls=[0,0,8];s.main.technologySlots=s.main.technologySlots.filter(t=>!t.advanced);return s;
}
function research(s:GameState,track:'navigation'|'economy'){
 const a:GameAction={type:'RESEARCH',playerId:'p1',turn:s.action.turn,revision:s.main.revision,track};
 const done=completeTacticalEffect(s,'p1',a)!;assert.ok(done);return {a,...done,assessment:researchStepAssessment(s,'p1',done.state)};
}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: economic landmarks use actual marginal income, including expansion overlays`,()=>{
 for(const side of (mode==='base'?['A']:['A','B']) as ('A'|'B')[]){
  const s=fixture(mode,count);s.main.economySide=side;s.players[0].research.economy=1;
  const a=research(s,'economy');assert.equal(a.assessment.incomeDelta.ore,1);assert.equal(a.assessment.incomeDelta.credits,0);assert.equal(a.assessment.incomeDelta.charge,1);
  const third=structuredClone(s);third.players[0].research.economy=2;const b=research(third,'economy');
  assert.equal(b.assessment.incomeDelta.ore,0);assert.equal(b.assessment.incomeDelta.credits,mode==='lost-fleet'&&side==='A'?0:1);
  assert.equal(b.assessment.incomeDelta.charge,mode==='lost-fleet'&&side==='B'?-2:1);assert.equal(b.assessment.incomeDelta.vp,mode==='lost-fleet'&&side==='B'?1:0);
 }
});
test('navigation 3 gives QIC and track points but no invented range; an unfunded plateau has a smaller prior',()=>{
 const s=fixture();s.players[0].research.navigation=2;const original=structuredClone(s),r=research(s,'navigation');
 assert.equal(r.assessment.rangeGain,0);assert.equal(navigationRange(r.state.players[0].research.navigation),2);assert.equal(r.assessment.qicGain,1);assert.equal(r.assessment.powerGain,0);assert.ok(r.assessment.plateau<0);
 assert.equal(r.state.players[0].resources.knowledge,0);assert.equal(s.players[0].resources.vp,r.state.players[0].resources.vp,'endgame research points are not immediate VP');
 assert.deepEqual(s,original);
 const funded=structuredClone(s);funded.players[0].resources.knowledge=8;const f=research(funded,'navigation');
 assert.ok(navigationRunway(f.state,'p1').nextRangeTargets>0);assert.equal(f.assessment.plateau,0);assert.ok(f.assessment.bridge>r.assessment.bridge);
});
test('usable three-power charge, a needed QIC, and an available advanced target independently justify the plateau',()=>{
 const base=fixture();base.players[0].research.navigation=2;
 const charge=structuredClone(base);charge.players[0].power.bowls=[0,3,5];const c=research(charge,'navigation');assert.ok(c.assessment.powerGain>2);assert.equal(c.assessment.plateau,0);
 const qic=structuredClone(base);qic.players[0].resources.qic=3;const q=research(qic,'navigation');assert.ok(q.assessment.qicPurpose>0);assert.equal(q.assessment.plateau,0);
 const goal=structuredClone(base);goal.main.technologySlots.push({id:'pass-labs',advanced:true,track:'navigation',remaining:1});goal.main.technologies.p1.push({id:'ore-qic',covered:false});goal.main.federationTokens.p1.push({id:'ore',green:true,source:'synthetic-test'});
 const lab=goal.structures.find(x=>x.ownerId==='p1')!;lab.type='researchLab';goal.players[0].supply.mine++;goal.players[0].supply.researchLab--;
 assert.ok(research(goal,'navigation').assessment.plateau>research(base,'navigation').assessment.plateau);
});
test('lost-planet runway requires a green token, a free top slot, real empty space and two further research budgets',()=>{
 const s=fixture();s.players[0].research.navigation=3;s.players[0].resources.knowledge=8;s.main.federationTokens.p1=[{id:'ore',green:true,source:'synthetic-test'}];
 assert.ok(navigationRunway(s,'p1').lostPlanetReadiness>0);
 const noToken=structuredClone(s);noToken.main.federationTokens.p1[0].green=false;assert.equal(navigationRunway(noToken,'p1').lostPlanetReadiness,0);
 const taken=structuredClone(s);taken.players[1].research.navigation=5;assert.equal(navigationRunway(taken,'p1').lostPlanetReadiness,0);
 const poor=structuredClone(s);poor.players[0].resources.knowledge=0;assert.equal(navigationRunway(poor,'p1').lostPlanetReadiness,0);
 const full=structuredClone(s);full.spaceStations=generateEmptyBlockers(full);assert.equal(navigationRunway(full,'p1').lostPlanetReadiness,0);
});
import {getCells} from '../src/map/state.ts';
function generateEmptyBlockers(s:GameState){return getCells(s.map).filter(c=>!c.planet).map(c=>({ownerId:'p2',position:{q:c.q,r:c.r}}));}
test('paid, free and fixed-tile advances share completed effects without charging knowledge twice',()=>{
 const paid=fixture();paid.players[0].research.navigation=2;paid.players[0].power.bowls=[0,3,5];const p=research(paid,'navigation');
 const free=structuredClone(paid);free.players[0].resources.knowledge=0;free.main.pending=[{kind:'research',playerId:'p1'}];
 const a:GameAction={type:'CHOOSE_RESEARCH',playerId:'p1',turn:free.action.turn,revision:free.main.revision,track:'navigation'};
 const f=completeTacticalEffect(free,'p1',a)!;assert.ok(f);assert.equal(f.state.players[0].resources.knowledge,0);assert.deepEqual(f.state.players[0].power,p.state.players[0].power);
 assert.equal(f.reasons.researchLandmarks,p.reasons.researchLandmarks);
 const fixed=structuredClone(free);fixed.main.pending=[{kind:'technology',playerId:'p1'}];const slot=fixed.main.technologySlots.find(t=>t.id==='charge4')!;slot.track='navigation';
 const tech:GameAction={...a,type:'CHOOSE_TECH',id:'charge4'};const t=completeTacticalEffect(fixed,'p1',tech)!;assert.ok(t);assert.equal(t.state.players[0].research.navigation,3);assert.equal(t.state.players[0].resources.knowledge,0);
 for(const [s,action,done] of [[paid,p.a,p],[free,a,f],[fixed,tech,t]] as const){const next=executeGameAction(s,action);assert.equal(scoringConversionAdvice(s,'p1',action,next).reasons.researchLandmarks,done.reasons.researchLandmarks);}
});
test('navigation 4 improves range and consumes the prepared bridge; level 5 remains illegal without its token',()=>{
 const s=fixture();s.players[0].research.navigation=3;const n=research(s,'navigation');assert.equal(n.assessment.rangeGain,1);assert.ok(n.assessment.bridge<0);assert.equal(n.assessment.plateau,0);
 const blocked=structuredClone(s);blocked.players[0].research.navigation=4;blocked.main.federationTokens.p1=[];assert.equal(previewGameAction(blocked,{type:'RESEARCH',playerId:'p1',turn:blocked.action.turn,revision:blocked.main.revision,track:'navigation'}).legal,false);
 const late=structuredClone(s);late.round.number=6;assert.equal(navigationRunway(late,'p1').score,0);assert.equal(research(late,'navigation').assessment.plateau,0);
});
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {PUBLIC_SPACES} from '../src/game/main-actions.ts';
test('v26 paid research gives every retained track a full completed-effect evaluation',async()=>{
 const s=fixture();s.players[0].resources.qic=0;s.players[0].power.bowls=[0,0,0];s.players[0].gaiaformers.available=0;
 for(const k of Object.keys(s.players[0].supply) as (keyof typeof s.players[0]['supply'])[])s.players[0].supply[k]=0;
 s.main.used=PUBLIC_SPACES.map(x=>x.id);const original=structuredClone(s);
 const d=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'research-landmarks',maxCandidates:80,timeoutMs:5000,search:{...defaultSearch(),strategyVersion:'expert-strategy-v26',iterations:1,depth:1,branching:16,rollout:0,valueVersion:'win-score-economy-v1',valueModelVersion:'f'.repeat(64),policyEncoderVersion:'action-features-v1',policyMode:'win-policy-v1'}},undefined,async(state,actions)=>({values:state.players.map(()=>100),wins:state.players.map(()=>.5),returns:state.players.map(()=>0),device:'test',...(actions?{policy:actions.map(()=>0)}:{})}));
 const rows=d.analysis.search!.roots[0].visits.filter(x=>x.action.type==='RESEARCH');assert.equal(rows.length,6);
 for(const r of rows){assert.ok('researchLandmarks' in r.guidance!.reasons);assert.ok(!('screenedState' in r.guidance!.reasons));}
 assert.deepEqual(s,original);
});
