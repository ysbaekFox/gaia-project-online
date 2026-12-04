import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {distance} from '../src/map/layouts.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {firstRoundIncome} from '../src/game/round.ts';
import {finishRoundOne} from './round-helpers.ts';
import {activationAdvice,activationHint,activationBenefits,completedEffect} from '../src/ai/activation-strategy.ts';
import {researchPressureAdvice} from '../src/ai/research-pressure-strategy.ts';
import {ACTIVATION_STRATEGY,planningEstimate,continueToOwnAction} from '../src/ai/planning-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import type {GameState} from '../src/game/setup.ts';
function fixture(count:2|3|4=4,mode:'base'|'lost-fleet'='lost-fleet'){
 const map=generateMap({rulesMode:mode,playerCount:count,seed:'public-priority'}),asteroids=getCells(map).filter(c=>c.planet==='asteroid');
 let s=createInitialGame(map,createPlayers((['ambas','xenos','terrans','nevlas'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!,cells=legalInitialCells(s);if(step.ownerId==='p1')cells.sort((a,b)=>Math.min(...asteroids.map(c=>distance(a,c)))-Math.min(...asteroids.map(c=>distance(b,c))));s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:cells[0]});}
 s=finishRoundOne(s);s.main.roundScoring=Array(6).fill('research');s.main.finalScoring=['satellites','distance'];s.main.artifacts=[];
 for(const p of s.players){p.resources={ore:0,credits:12,knowledge:0,qic:1,vp:20};p.power.bowls=[8,2,0];}
 const upgraded=s.structures.find(x=>x.ownerId==='p1')!;upgraded.type='tradingStation';s.players[0].supply.mine++;s.players[0].supply.tradingStation--;
 s.players[0].research.navigation=2;if(mode==='lost-fleet'){s.main.explored.p1=['eclipse','twilight'];s.main.shipSlots.eclipse=['p1'];s.main.shipSlots.twilight=['p1'];}
 return s;
}
const income=(s:GameState,id:string,r:'ore'|'knowledge')=>firstRoundIncome(s,s.players.find(p=>p.id===id)!).reduce((n,x)=>n+(x.income[r]??0),0);
for(const count of [2,3,4] as const)test(`expansion/${count}: Eclipse ranking includes its completed mine, not only six credits paid`,()=>{
 const s=fixture(count),original=structuredClone(s),a=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='eclipse-asteroid')!;assert.ok(a);
 const pending=executeGameAction(s,{...a,holdTurn:true}),done=completedEffect(pending,'p1')!;assert.ok(done);
 const fresh=activationAdvice(s,'p1',a,pending),old=researchPressureAdvice(s,'p1',a,pending);
 assert.equal(fresh.reasons.completedEffect,planningEstimate(done,'p1')-planningEstimate(pending,'p1'));assert.ok(fresh.reasons.completedEffect>0);assert.ok(fresh.score>old.score);
 assert.equal(done.players[0].resources.credits,s.players[0].resources.credits-6);assert.equal(done.players[0].resources.ore,0);assert.equal(done.players[0].gaiaformers.available,s.players[0].gaiaformers.available);
 assert.equal(income(done,'p1','ore'),income(s,'p1','ore')+1);assert.deepEqual(s,original);
 console.log(JSON.stringify({count,before:old.score,after:fresh.score,completion:fresh.reasons.completedEffect}));
});
for(const count of [2,3,4] as const)test(`expansion/${count}: six real tokens buy resources that enable an additional legal build`,()=>{
 const s=fixture(count);s.main.artifacts=['ore-credits-a'];s.players[0].resources.credits=0;s.players[0].resources.ore=1;
 const a=getLegalGameActions(s).find(a=>a.type==='ARTIFACT')!;assert.ok(a);
 const next=executeGameAction(s,{...a,holdTurn:true}),b=activationBenefits(s,'p1',a,next);
 assert.equal(next.players[0].power.bowls.reduce((x,y)=>x+y,0),4);assert.equal(next.players[0].resources.ore,3);assert.equal(next.players[0].resources.credits,5);assert.ok(b.resourceUse>0);assert.ok(b.construction>0);
 assert.equal(income(next,'p1','ore'),income(s,'p1','ore'));
 const view={...next,main:{...next.main,postAction:false,pending:[]},action:{...next.action,currentPlayerId:'p1',pendingPower:[]}};
 const build=getLegalGameActions(view).find(a=>a.type==='BUILD_MINE'||a.type==='UPGRADE')!;assert.ok(build);executeGameAction(view,build);
});
test('income artifacts are recurring income; token income is not an immediate refill',()=>{
 for(const artifact of ['income-knowledge-ore','income-tokens']){
  const s=fixture();s.main.artifacts=[artifact];const a=getLegalGameActions(s).find(a=>a.type==='ARTIFACT')!;assert.ok(a);
  const next=executeGameAction(s,{...a,holdTurn:true}),b=activationBenefits(s,'p1',a,next);
  assert.deepEqual(next.players[0].resources,s.players[0].resources);assert.equal(next.players[0].power.bowls.reduce((x,y)=>x+y,0),4);assert.equal(b.resourceUse,0);assert.ok(b.netEffect>0);
  if(artifact==='income-knowledge-ore'){assert.equal(income(next,'p1','ore'),income(s,'p1','ore')+1);assert.equal(income(next,'p1','knowledge'),income(s,'p1','knowledge')+1);}
  else assert.ok(firstRoundIncome(next,next.players[0]).some(x=>x.income.tokensIII===2));
 }
});
test('legality remains authoritative: access, actual tokens, price, action use and mine supply',()=>{
 for(const kind of ['access','tokens','credits','used','supply']){
  const s=fixture();s.main.artifacts=['ore-credits-a'];
  if(kind==='access')s.main.explored.p1=[];if(kind==='tokens')s.players[0].power.bowls=[5,0,0];if(kind==='credits')s.players[0].resources.credits=5;if(kind==='used')s.main.used.push('eclipse-asteroid');if(kind==='supply')s.players[0].supply.mine=0;
  const actions=getLegalGameActions(s);
  if(kind==='access'||kind==='tokens')assert.ok(!actions.some(a=>a.type==='ARTIFACT'));
  if(kind!=='tokens')assert.ok(!actions.some(a=>a.type==='PUBLIC_ACTION'&&a.id==='eclipse-asteroid'),kind);
 }
});
test('capped immediate rewards get no resource/construction/contest premium and spent private actions disappear',()=>{
 const s=fixture();s.main.artifacts=['ore-credits-a'];s.players[0].resources.ore=15;s.players[0].resources.credits=30;
 s.main.explored.p2=['twilight'];s.main.shipSlots.twilight.push('p2');
 const a=getLegalGameActions(s).find(a=>a.type==='ARTIFACT')!,b=activationBenefits(s,'p1',a);assert.equal(b.resourceUse,0);assert.equal(b.construction,0);assert.equal(b.artifactRace,0);
 const special=fixture();special.main.technologies.p1=[{id:'action-ore',covered:false}];
 const gain=getLegalGameActions(special).find(a=>a.type==='SPECIAL_ACTION'&&a.id==='action-ore')!;assert.ok(gain);assert.ok(activationHint(special,'p1',gain)>0);
 const next=executeGameAction(special,{...gain,holdTurn:true});assert.equal(next.players[0].resources.ore,3);const later={...next,main:{...next.main,postAction:false}};assert.ok(!getLegalGameActions(later).some(a=>a.type==='SPECIAL_ACTION'&&a.id==='action-ore'));
});
test('real search spends spare credits on an Eclipse mine instead of premature passing',async()=>{
 const s=fixture();s.main.explored.p1.push('rebellion');s.main.shipSlots.rebellion.push('p1');const original=structuredClone(s);
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'early-eclipse',maxCandidates:24,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:ACTIVATION_STRATEGY,iterations:8,depth:1,branching:8,rollout:0}});
 const actions=r.command.kind==='draft'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];
 assert.ok(actions[0]?.type==='PUBLIC_ACTION'&&actions[0].id==='eclipse-asteroid',JSON.stringify(actions));
 let next=s;for(const a of actions)next=executeGameAction(next,a);assert.ok(next.structures.length>s.structures.length);assert.deepEqual(s,original);
});
test('root search retains different artifacts and private actions by ID',async()=>{
 const s=fixture();s.main.artifacts=['ore-credits-a','income-knowledge-ore','income-tokens'];s.players[0].resources.credits=0;
 s.main.technologies.p1=[{id:'action-ore',covered:false},{id:'action-knowledge',covered:false}];
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'early-options',maxCandidates:32,timeoutMs:20000,search:{...defaultSearch(),strategyVersion:ACTIVATION_STRATEGY,iterations:12,depth:1,branching:12,rollout:0}});
 const root=r.analysis.search!.roots[0];
 for(const id of s.main.artifacts)assert.ok(root.visits.some(v=>v.action.type==='ARTIFACT'&&v.action.id===id),id);
 for(const id of ['action-ore','action-knowledge'])assert.ok(root.visits.some(v=>v.action.type==='SPECIAL_ACTION'&&v.action.id===id),id);
 const first=r.command.kind==='draft'?r.command.actions[0]:r.command.kind==='action'?r.command.action:null;
 assert.notEqual(first?.type,'PASS');
});
test('artifact choice continues through real opponent turns to an additional building',async()=>{
 const s=fixture();s.main.artifacts=['ore-credits-a'];s.players[0].resources.credits=0;s.players[0].resources.ore=1;
 s.main.explored.p1.push('rebellion');s.main.shipSlots.rebellion.push('p1');
 for(const p of s.players.slice(1)){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:20};p.power.bowls=[0,0,0];}
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'artifact-then-build',maxCandidates:24,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:ACTIVATION_STRATEGY,iterations:8,depth:1,branching:8,rollout:0}});
 const actions=r.command.kind==='draft'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];
 assert.ok(actions[0]?.type==='ARTIFACT'&&actions[0].id==='ore-credits-a',JSON.stringify(actions));
 let next=s;for(const a of actions)next=executeGameAction(next,a);
 const chain=continueToOwnAction(next,'p1',()=>{},32,{hint:activationHint,advice:activationAdvice,separatePublic:true,separateConsumables:true});
 assert.ok(chain.requests.some(a=>'playerId' in a&&a.playerId!=='p1'));
 assert.ok(chain.requests.some(a=>'playerId' in a&&a.playerId==='p1'&&(a.type==='BUILD_MINE'||a.type==='UPGRADE')),JSON.stringify(chain.requests));
 assert.ok(chain.state.main.ownedArtifacts.p1.includes('ore-credits-a'));
});
test('a mine slot without ore income does not receive fictitious recurring income',()=>{
 const s=fixture(),x=s.structures.find(x=>x.ownerId==='p1'&&x.type==='tradingStation')!;x.type='mine';s.players[0].supply.mine--;s.players[0].supply.tradingStation++;
 const a=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='eclipse-asteroid')!;assert.ok(a);
 const done=completedEffect(executeGameAction(s,{...a,holdTurn:true}),'p1')!;assert.equal(income(done,'p1','ore'),income(s,'p1','ore'));
});
for(const artifact of ['income-knowledge-ore','income-tokens'])test(`real search invests in ${artifact} in round one`,async()=>{
 const s=fixture();s.main.artifacts=[artifact];s.players[0].resources={ore:0,credits:0,knowledge:0,qic:0,vp:20};s.main.explored.p1.push('rebellion');s.main.shipSlots.rebellion.push('p1');
 for(const p of s.players.slice(1)){p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:20};p.power.bowls=[0,0,0];}
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:`early-${artifact}`,maxCandidates:16,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:ACTIVATION_STRATEGY,iterations:6,depth:1,branching:6,rollout:0}});
 const first=r.command.kind==='draft'?r.command.actions[0]:r.command.kind==='action'?r.command.action:null;
 assert.ok(first?.type==='ARTIFACT'&&first.id===artifact,JSON.stringify(first));
});
test('base booster action is evaluated through its legal paid mine follow-up',()=>{
 const s=fixture(2,'base');s.players[0].resources.ore=4;s.round.selectedBoosters.p1='base-04';
 const a=getLegalGameActions(s).find(a=>a.type==='SPECIAL_ACTION'&&a.id==='booster-terraform')!;assert.ok(a);
 const pending=executeGameAction(s,{...a,holdTurn:true}),done=completedEffect(pending,'p1')!;
 assert.ok(done);assert.equal(done.structures.length,s.structures.length+1);assert.ok(done.players[0].resources.ore<s.players[0].resources.ore);assert.ok(done.players[0].resources.credits<s.players[0].resources.credits);
 assert.equal(activationBenefits(s,'p1',a,pending).completion,planningEstimate(done,'p1')-planningEstimate(pending,'p1'));
});
