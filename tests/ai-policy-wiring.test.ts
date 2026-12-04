import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement,type GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';import {generateMap} from '../src/map/state.ts';
import {finishRoundOne} from './round-helpers.ts';
import {executeGameAction,previewGameAction,type GameAction} from '../src/game/actions.ts';
import {PUBLIC_SPACES,passPoints} from '../src/game/main-actions.ts';
import {createFrontier,frontierActionScore} from '../src/ai/frontier-rollout.ts';
import {strategicActionFamily} from '../src/ai/action-families.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {completeTacticalEffect} from '../src/ai/technology-choices.ts';
import {scoringConversionAdvice,scoringConversionEconomy} from '../src/ai/scoring-conversion.ts';
import {tacticalStateTerms} from '../src/ai/tactical-state.ts';
import {ownedTechnologyRunway} from '../src/ai/technology-return.ts';
import {developmentBoosterPreference} from '../src/ai/early-development-strategy.ts';
import {firstRoundIncome} from '../src/game/round.ts';
import {researchPressureHint} from '../src/ai/research-pressure-strategy.ts';
import {navigationHint} from '../src/ai/navigation-strategy.ts';
import {timingAdjustments} from '../src/ai/action-timing.ts';
function setup(){
 let s=createInitialGame(generateMap({rulesMode:'base',playerCount:2,seed:'policy-wiring'}),createPlayers(['ambas','xenos']),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}return s;
}
function actionState(){const s=finishRoundOne(setup());s.action.currentPlayerId='p1';s.main.holdTurn=true;return s;}
const req=(s:GameState,a:Record<string,unknown>)=>({...a,playerId:'p1',turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
function frontier(s:GameState,n=1){const c=createFrontier(s,'p1',7,()=>0,n),deadline=Date.now()+15000;let r=c.snapshot();while(!r.done&&Date.now()<deadline)r=c.resume(deadline);assert.ok(r.done);let replay=s;for(const a of r.actions){assert.notEqual(a.type,'place-initial-structure');assert.ok(previewGameAction(replay,a as GameAction).legal);replay=executeGameAction(replay,a as GameAction);}replay.history=[];assert.deepEqual(replay,r.state);return r;}
test('semantic families preserve booster, academy side, cover, rescore, charge and income choices',()=>{
 const s=actionState(),pairs=[
  [{type:'SELECT_BOOSTER',boosterId:'base-01'},{type:'SELECT_BOOSTER',boosterId:'base-02'}],
  [{type:'PASS',boosterId:'base-01'},{type:'PASS',boosterId:'base-02'}],
  [{type:'UPGRADE',to:'academy',academy:'knowledge'},{type:'UPGRADE',to:'academy',academy:'qic'}],
  [{type:'UPGRADE',to:'academy'},{type:'UPGRADE',to:'researchLab'}],
  [{type:'CHOOSE_TECH',id:'pass-labs',cover:'vp7'},{type:'CHOOSE_TECH',id:'pass-labs',cover:'income-credits'}],
  [{type:'CHOOSE_RESCORE',index:0},{type:'CHOOSE_RESCORE',index:1}],
  [{type:'CHOOSE_CHARGE',option:0},{type:'CHOOSE_CHARGE',option:1}],
  [{type:'RESOLVE_INCOME',iconId:'a',option:0},{type:'RESOLVE_INCOME',iconId:'b',option:0}],
  [{type:'PUBLIC_ACTION',id:'power-ore',useBrainstone:false},{type:'PUBLIC_ACTION',id:'power-ore',useBrainstone:true}],
 ];
 for(const [a,b] of pairs)assert.notEqual(strategicActionFamily(req(s,a)),strategicActionFamily(req(s,b)),JSON.stringify(a));
});
test('booster selection compares every remaining tile regardless of list order',()=>{
 const s=setup();s.round.availableBoosters=['base-10','base-02'];const id=s.round.boosterOrder[0];
 const expected=[...s.round.availableBoosters].sort((a,b)=>developmentBoosterPreference(s,id,b)-developmentBoosterPreference(s,id,a))[0];assert.equal(expected,'base-02');
 const reversed=structuredClone(s);reversed.round.availableBoosters.reverse();
 for(const state of [s,reversed]){const a=frontier(state).actions[0];assert.ok(a.type==='SELECT_BOOSTER');assert.equal(a.boosterId,expected);}
});
test('passing chooses its next booster, without adding a positive reward for early pass',()=>{
 const s=actionState();s.round.number=3;s.round.availableBoosters=['base-10','base-01'];const p=s.players[0];p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:20};p.power.bowls=[0,0,0];p.gaiaformers.available=0;
 const best=req(s,{type:'PASS',boosterId:'base-01'}),bad=req(s,{type:'PASS',boosterId:'base-10'});
 assert.ok(frontierActionScore(s,'p1',best,executeGameAction(s,best))<0);
 assert.ok(frontierActionScore(s,'p1',best,executeGameAction(s,best))>frontierActionScore(s,'p1',bad,executeGameAction(s,bad)));
 const picked=frontier(s).actions[0];assert.ok(picked.type==='PASS');assert.equal(picked.boosterId,'base-01');
});
test('a free exchange funds a previously illegal research request using its NEW revision and budget',()=>{
 const s=actionState();s.round.number=6;const p=s.players[0];p.resources={ore:0,credits:0,knowledge:3,qic:0,vp:20};p.power.bowls=[0,0,4];p.gaiaformers.available=0;
 for(const k of Object.keys(p.research) as (keyof typeof p.research)[])p.research[k]=5;p.research.science=2;
 for(const k of Object.keys(p.supply) as (keyof typeof p.supply)[])p.supply[k]=0;
 s.main.used=PUBLIC_SPACES.map(x=>x.id);s.main.federationTokens.p1=[];s.round.selectedBoosters.p1='base-01';
 assert.equal(previewGameAction(s,req(s,{type:'RESEARCH',track:'science'})).legal,false);
 const r=frontier(s,2);assert.equal(r.actions[0].type,'FREE_ACTION');assert.equal(r.actions[1].type,'RESEARCH');
 assert.equal(r.state.players[0].research.science,3);assert.equal(r.state.players[0].resources.knowledge,0);
});
test('advanced technology acquisition preserves current pass and repeat returns in root and tactical evaluation',()=>{
 const {state:s,request:a}=JSON.parse(readFileSync(new URL('./fixtures/ai-technology-return/before-lab-tech.json',import.meta.url),'utf8')) as {state:GameState;request:GameAction};
 s.round.number=3;const original=structuredClone(s),c=completeTacticalEffect(s,'p2',a)!;assert.ok(c);
 assert.equal(c.reasons.technologyRunway,ownedTechnologyRunway(c.state,'p2')-ownedTechnologyRunway(s,'p2'));assert.ok(c.reasons.technologyRunway>0);assert.ok(c.reasons.passRewards>0);
 for(const term of ['technologyPreparation','qicConversion','federationFunding','resourceStock','expansionOptions','developmentEconomy','researchLandmarks'])assert.ok(term in c.reasons,term);
 const root=scoringConversionAdvice(s,'p2',a,executeGameAction(s,a));assert.deepEqual(root.reasons,c.reasons);assert.deepEqual(s,original);
});
test('last-round pass rewards are paid exactly once, with no imaginary future passes',()=>{
 const {state:s,request:a}=JSON.parse(readFileSync(new URL('./fixtures/ai-technology-return/before-last-pass.json',import.meta.url),'utf8')) as {state:GameState;request:GameAction};
 const n=executeGameAction(s,a);assert.equal(tacticalStateTerms(s,'p2').passRewards,passPoints(s,s.players[1]));assert.equal(tacticalStateTerms(n,'p2').passRewards,0);
 assert.equal(ownedTechnologyRunway(s,'p2'),0);assert.equal(n.players[1].resources.vp-s.players[1].resources.vp,6);
});
test('laboratory upgrades in future play include the selected technology AND its research',()=>{
 const s=actionState(),x=s.structures.find(x=>x.ownerId==='p1')!;x.type='tradingStation';s.players[0].supply.mine++;s.players[0].supply.tradingStation--;
 s.players[0].resources={ore:5,credits:15,knowledge:4,qic:3,vp:20};
 const a=req(s,{type:'UPGRADE',position:x.position,to:'researchLab'}),n=executeGameAction(s,a),c=completeTacticalEffect(s,'p1',a)!;
 assert.equal(n.main.pending[0].kind,'technology');assert.ok(c.state.main.technologies.p1.length>s.main.technologies.p1.length);assert.equal(c.state.main.pending.length,0);
 assert.ok(c.actions.some(a=>a.type==='CHOOSE_TECH'));assert.ok(c.tracks.length);
 assert.equal(frontierActionScore(s,'p1',a,n),c.score);assert.equal(n.main.technologies.p1.length,s.main.technologies.p1.length,'forecast does not commit future choices');
});
test('candidate pruning preserves distinct academy sides and upgrade kinds before extra coordinates',()=>{
 const s=actionState(),own=s.structures.filter(x=>x.ownerId==='p1');own[0].type='researchLab';own[1].type='tradingStation';
 s.players[0].supply.mine+=2;s.players[0].supply.researchLab--;s.players[0].supply.tradingStation--;
 s.players[0].resources={ore:15,credits:30,knowledge:0,qic:0,vp:20};
 const result=generateCandidates(s,'p1',{maxCandidates:8,maxExpandedChecks:1,family:strategicActionFamily,rank:a=>a.type==='UPGRADE'?100:0});
 const upgrades=result.candidates.map(x=>x.action).filter(a=>a.type==='UPGRADE');
 assert.ok(upgrades.some(a=>a.to==='academy'&&a.academy==='knowledge'));assert.ok(upgrades.some(a=>a.to==='academy'&&a.academy==='qic'));assert.ok(upgrades.some(a=>a.to==='planetaryInstitute'));assert.ok(upgrades.some(a=>a.to==='researchLab'));
});
test('shared search terms do not change GameState income, costs or the versioned learned return',()=>{
 const s=actionState(),before=structuredClone(s),income=firstRoundIncome(s,s.players[0]),phi=scoringConversionEconomy(s,'p1');
 tacticalStateTerms(s,'p1');assert.deepEqual(s,before);assert.deepEqual(firstRoundIncome(s,s.players[0]),income);assert.deepEqual(scoringConversionEconomy(s,'p1'),phi);
 const ended=structuredClone(s);ended.round.phase='ended';const terms=tacticalStateTerms(ended,'p1');assert.equal(terms.state,s.players[0].resources.vp);
 for(const [key,value] of Object.entries(terms))if(key!=='state')assert.ok(value===0,key);
});
test('fast research completion preserves rival technology pressure and public-action timing',()=>{
 const s=actionState();s.round.number=2;s.main.pending=[{kind:'research',playerId:'p1'}];
 s.main.technologySlots=[{id:'action-ore',advanced:true,track:'economy',remaining:1},{id:'income-credits',track:'economy',remaining:2}];
 for(const p of s.players){p.research.economy=p.id==='p1'?3:4;p.resources={ore:5,credits:12,knowledge:4,qic:4,vp:30};p.power.bowls=[4,4,0];s.main.technologies[p.id]=[{id:'charge4',covered:false}];s.main.federationTokens[p.id]=[{id:'ore',green:true,source:'federation'}];const b=s.structures.find(x=>x.ownerId===p.id)!;b.type='tradingStation';p.supply.mine++;p.supply.tradingStation--;}
 const a=req(s,{type:'CHOOSE_RESEARCH',track:'economy'}),c=completeTacticalEffect(s,'p1',a)!;
 const expected=researchPressureHint(s,'p1',a)-navigationHint(s,'p1',a);
 assert.ok(expected<0,'rival can acquire the destination first');assert.equal(c.reasons.technologyRace,expected);
 const paid=JSON.parse(readFileSync(new URL('./fixtures/ai-planning/opportunity/ivits-main.json',import.meta.url),'utf8')).state as GameState;
 const research={...req(paid,{type:'RESEARCH',track:'gaiaProject'}),playerId:'p3'},completed=completeTacticalEffect(paid,'p3',research)!;
 const timing=timingAdjustments(paid,'p3',research,completed.state);assert.equal(timing.deferrableResearchTiming,-3);
 for(const [key,value] of Object.entries(timing))assert.equal(completed.reasons[key],value,key);
});
