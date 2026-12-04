import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {finishRoundOne} from './round-helpers.ts';
import {researchPressureAdvice,researchPressureHint} from '../src/ai/research-pressure-strategy.ts';
import {technologyRaceAdvice,technologyRaceAdjustment} from '../src/ai/technology-race-strategy.ts';
import {navigationAdvice,navigationHint} from '../src/ai/navigation-strategy.ts';
import {planningEstimate,RESEARCH_PRESSURE_STRATEGY} from '../src/ai/planning-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {firstRoundIncome} from '../src/game/round.ts';
import type {GameState} from '../src/game/setup.ts';
function fixture(mode:'base'|'lost-fleet'='lost-fleet',count:2|3|4=3){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'public-priority'}),createPlayers((['terrans','xenos','ambas','nevlas'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.round.number=2;s.main.roundScoring=Array(6).fill('research');
 s.main.technologySlots=[{id:'action-ore',advanced:true,track:'economy',remaining:1},{id:'action-knowledge',advanced:true,track:'science',remaining:1},{id:'income-credits',track:'economy',remaining:count},{id:'income-credits-knowledge',track:'science',remaining:count},{id:'charge4',remaining:count},{id:'ore-qic',remaining:count},{id:'vp7',remaining:count}];
 for(const p of s.players){
  p.resources={ore:3,credits:5,knowledge:mode==='lost-fleet'&&count===2?4:0,qic:mode==='base'?4:3,vp:30};p.research.economy=3;p.research.science=3;p.research.navigation=2;
  p.power.bowls=[4,4,0];s.main.technologies[p.id]=[{id:'charge4',covered:false}];s.main.federationTokens[p.id]=[{id:'ore',green:true,source:'federation'}];
  const building=s.structures.find(x=>x.ownerId===p.id)!;building.type='tradingStation';p.supply.mine++;p.supply.tradingStation--;
  if(mode==='lost-fleet'&&count>2){s.main.explored[p.id]=['rebellion'];s.main.shipSlots.rebellion.push(p.id);}
 }
 return s;
}
function pressure(mode:'base'|'lost-fleet',count:2|3|4){
 const s=fixture(mode,count);s.main.technologySlots=s.main.technologySlots.filter(t=>!t.advanced||t.track==='economy');
 s.main.pending=[{kind:'research',playerId:'p1'}];s.main.roundScoring=Array(6).fill('mine');
 s.players[0].research.science=4;
 for(const p of s.players.slice(1))p.research.economy=4;
 return s;
}
function withoutPrize(s:GameState){const n=structuredClone(s);n.main.technologySlots.filter(t=>t.advanced&&t.track==='economy').forEach(t=>t.remaining=0);return n;}
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: losing the tile preserves independent economy advancement value`,()=>{
 const s=pressure(mode,count),original=structuredClone(s),a=getLegalGameActions(s).find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='economy')!;
 const next=executeGameAction(s,{...a,holdTurn:true}),old=technologyRaceAdvice(s,'p1',a,next),fresh=researchPressureAdvice(s,'p1',a,next);
 assert.ok(technologyRaceAdjustment(s,'p1',a)<0);
 const intrinsic=navigationAdvice(withoutPrize(s),'p1',a,withoutPrize(next),planningEstimate(s,'p1'),planningEstimate(next,'p1'));
 assert.equal(fresh.score,intrinsic.score);assert.equal(fresh.reasons.state,old.reasons.state);assert.equal(fresh.reasons.technologyRace,0);
 assert.equal(researchPressureHint(s,'p1',a),navigationHint(withoutPrize(s),'p1',a));
 assert.ok(fresh.score>0);assert.deepEqual(s,original);
 console.log(JSON.stringify({mode,count,v5:old.score,v6:fresh.score,stateValue:fresh.reasons.state}));
});
for(const mode of ['base','lost-fleet'] as const)test(`${mode}: actual MCTS can choose economy even though the rival can take its advanced tile first`,async()=>{
 const s=pressure(mode,mode==='base'?2:4);
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'income-with-pressure',maxCandidates:20,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:RESEARCH_PRESSURE_STRATEGY,iterations:8,depth:1,branching:8,rollout:0}});
 const a=result.command.kind==='draft'?result.command.actions[0]:result.command.kind==='action'?result.command.action:null;
 assert.ok(a?.type==='CHOOSE_RESEARCH'&&a.track==='economy',JSON.stringify(a));executeGameAction(s,a);
});
test('pressure grants no fabricated benefit when an unavailable target cannot threaten anyone',()=>{
 const s=withoutPrize(pressure('lost-fleet',3)),a=getLegalGameActions(s).find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='economy')!;
 const next=executeGameAction(s,{...a,holdTurn:true});assert.deepEqual(researchPressureAdvice(s,'p1',a,next),navigationAdvice(s,'p1',a,next));
});
test('a winnable acquisition route still has its race priority',()=>{
 const s=fixture('lost-fleet',3),a=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech')!;
 const next=executeGameAction(s,{...a,holdTurn:true});assert.ok(technologyRaceAdjustment(s,'p1',a)>0);
 assert.deepEqual(researchPressureAdvice(s,'p1',a,next),technologyRaceAdvice(s,'p1',a,next));
});
test('rushing the opponent technology really pays QIC, flips a green token and covers income',()=>{
 let s=pressure('lost-fleet',3);s.main.pending=[];s.action.currentPlayerId='p2';s.main.technologies.p2=[{id:'income-credits',covered:false}];
 const income=(state:GameState)=>firstRoundIncome(state,state.players[1]).reduce((n,x)=>n+(x.income.credits??0),0),before=income(s),qic=s.players[1].resources.qic;
 const buy=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech')!;
 s=executeGameAction(s,{...buy,holdTurn:true});
 const take=getLegalGameActions(s).find(a=>a.type==='CHOOSE_TECH'&&a.id==='action-ore'&&a.cover==='income-credits')!;assert.ok(take);
 s=executeGameAction(s,{...take,holdTurn:true});
 assert.equal(s.players[1].resources.qic,qic-3);assert.equal(s.main.federationTokens.p2[0].green,false);assert.equal(income(s),before-4);
});
test('independent income is valued for remaining rounds, not a permanent economy bonus',()=>{
 const s=pressure('base',2),a=getLegalGameActions(s).find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='economy')!;
 const early=researchPressureAdvice(s,'p1',a,executeGameAction(s,{...a,holdTurn:true}));
 const late=structuredClone(s);late.round.number=6;
 const lateAction=getLegalGameActions(late).find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='economy')!;
 const end=researchPressureAdvice(late,'p1',lateAction,executeGameAction(late,{...lateAction,holdTurn:true}));
 assert.ok(early.reasons.state>end.reasons.state);
});
test('our track income remains after the opponent actually takes its advanced tile',()=>{
 let s=pressure('lost-fleet',3);
 const advance=getLegalGameActions(s).find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='economy')!;
 s=executeGameAction(s,{...advance,holdTurn:true});
 const income=(state:GameState)=>firstRoundIncome(state,state.players[0]);const ownIncome=income(s);
 const end=getLegalGameActions(s).find(a=>a.type==='END_TURN');if(end)s=executeGameAction(s,end);
 assert.equal(s.action.currentPlayerId,'p2');
 const buy=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech')!;s=executeGameAction(s,{...buy,holdTurn:true});
 const take=getLegalGameActions(s).find(a=>a.type==='CHOOSE_TECH'&&a.id==='action-ore')!;s=executeGameAction(s,{...take,holdTurn:true});
 assert.equal(s.main.technologySlots.find(t=>t.id==='action-ore')!.remaining,0);
 assert.equal(s.players[0].research.economy,4);assert.deepEqual(income(s),ownIncome);
});
test('a paid, unproductive final-round research does not get a pressure subsidy',()=>{
 const s=pressure('base',2);s.round.number=6;s.main.pending=[];s.players[0].research.economy=0;s.players[0].resources.knowledge=4;
 const a=getLegalGameActions(s).find(a=>a.type==='RESEARCH'&&a.track==='economy')!;assert.ok(a);
 const next=executeGameAction(s,{...a,holdTurn:true}),fresh=researchPressureAdvice(s,'p1',a,next);
 assert.ok(fresh.score<0);assert.equal(fresh.reasons.technologyRace,0);
});
