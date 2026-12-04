import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../src/game/actions.ts';
import {finalObjectiveBonuses,finalScoreBonuses} from '../src/game/main-actions.ts';
import {getCells} from '../src/map/state.ts';
import {firstRoundIncome,startIncome} from '../src/game/round.ts';
import {resourceEstimate,resourceAdvice} from '../src/ai/resource-planning.ts';
import {openingEstimate,openingActionAdvice,completeOpeningEffect,brainstoneIncomeOpportunity,brainstoneFleetReasons} from '../src/ai/opening-evaluation.ts';
import {openingSafety,openingActionPlan,allowOpeningAction} from '../src/ai/opening-policy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {OPENING_ORDER_STRATEGY} from '../src/ai/planning-strategy.ts';
import {tokenOutlook} from '../src/ai/token-preparation.ts';
const fixture=(name:string)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-opening/${name}.json`,import.meta.url),'utf8')).state as GameState;
const req=(s:GameState,a:Record<string,unknown>):GameAction=>({...a,playerId:s.action.currentPlayerId,turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
const score=(s:GameState,a:GameAction)=>openingActionAdvice(s,a.playerId,a,executeGameAction(s,a));
const ownTurn=(s:GameState,id:string):GameState=>({...s,action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}});
test('actual Bal Taks: cheaper trading site beats the remote site; costly site stays legal',()=>{
 const s=fixture('bal-taks-trading'),original=structuredClone(s);
 const cheap=req(s,{type:'UPGRADE',position:{q:-1,r:-5},to:'tradingStation'}),costly=req(s,{type:'UPGRADE',position:{q:10,r:-6},to:'tradingStation'});
 assert.ok(score(s,cheap).score>score(s,costly).score);assert.equal(score(s,costly).reasons.extraTradingCredits,-4.5);
 assert.ok(previewGameAction(s,costly).legal&&allowOpeningAction(s,'p2',costly));assert.deepEqual(s,original);
 const distance=structuredClone(s);distance.main.finalScoring=['distance','structures'];assert.equal(score(distance,costly).reasons.extraTradingCredits,0);
});
test('actual Lantids: funded institute preparation beats sharing and paid terraform on a shared mine',()=>{
 const s=fixture('lantids-first-share'),original=structuredClone(s),upgrade=req(s,{type:'UPGRADE',position:{q:3,r:0},to:'tradingStation'}),share=req(s,{type:'BUILD_MINE',position:{q:3,r:1}}),paid=req(s,{type:'PUBLIC_ACTION',id:'tfmars-terraform'});
 const u=score(s,upgrade),b=score(s,share),p=score(s,paid);
 assert.equal(u.reasons.instituteActivation,3);assert.equal(b.reasons.missedInstituteKnowledge,-4);assert.ok(u.score>b.score&&b.score>p.score);assert.equal(p.reasons.unusedTerraformFee,-1.5);
 const pending=executeGameAction(s,paid),done=completeOpeningEffect(pending,'p1')!;assert.ok(done);let replay=pending;for(const a of done.actions)replay=executeGameAction(replay,a);assert.deepEqual(replay.players,done.state.players);
 assert.equal(p.reasons.completedEffect,openingEstimate(done.state,'p1')-openingEstimate(pending,'p1'));assert.deepEqual(s,original);
});
test('institute then two shared mines pays all four actions and earns actual 4 knowledge',()=>{
 let s=fixture('lantids-first-share');const knowledge=s.players[0].resources.knowledge;
 for(const a of [{type:'UPGRADE',position:{q:3,r:0},to:'tradingStation'},{type:'UPGRADE',position:{q:3,r:0},to:'planetaryInstitute'},{type:'BUILD_MINE',position:{q:3,r:1}},{type:'BUILD_MINE',position:{q:2,r:2}}]){s=ownTurn(s,'p1');s=executeGameAction(s,req(s,a));}
 assert.equal(s.players[0].resources.knowledge,knowledge+4);assert.equal(s.players[0].resources.ore,0);assert.equal(s.players[0].resources.credits,0);
});
test('unfunded institute does not promise knowledge from an imaginary upgrade',()=>{
 const s=fixture('lantids-second-share'),a=req(s,{type:'BUILD_MINE',position:{q:2,r:2}}),n=executeGameAction(s,a),fresh=openingActionAdvice(s,'p1',a,n);
 assert.equal(fresh.reasons.missedInstituteKnowledge,undefined);assert.ok(fresh.score<resourceAdvice(s,'p1',a,n).score);assert.equal(n.players[0].resources.knowledge,s.players[0].resources.knowledge);
});
test('early objective rank jumps are discounted, but round-six and terminal scoring remain exact',()=>{
 const s=fixture('lantids-second-share'),n=executeGameAction(s,req(s,{type:'BUILD_MINE',position:{q:2,r:2}}));
 const old=resourceEstimate(n,'p1')-resourceEstimate(s,'p1'),fresh=openingEstimate(n,'p1')-openingEstimate(s,'p1');assert.ok(fresh>0&&fresh<old);
 for(const state of [s,n]){const actual=finalScoreBonuses(state),goals=finalObjectiveBonuses(state);for(const p of state.players){const other=Object.values(p.research).reduce((sum,l)=>sum+Math.max(0,l-2)*4,0)+Math.floor((p.resources.ore+p.resources.knowledge+p.resources.credits)/3);assert.equal(actual[p.id],goals[p.id]+other);}
 const last=structuredClone(state);last.round.number=6;assert.equal(openingEstimate(last,'p1'),resourceEstimate(last,'p1'));const ended=structuredClone(last);ended.round.phase='ended';assert.equal(openingEstimate(ended,'p1'),ended.players[0].resources.vp);}
});
test('Taklons: early exploration is allowed even with charging opportunities, with explicit soft cost',()=>{
 const s=fixture('taklons-explore'),original=structuredClone(s),a=req(s,{type:'EXPLORE',ship:'rebellion'}),n=executeGameAction(s,a);
 assert.ok(tokenOutlook(s,'p4').expectedPassive>0);assert.ok(allowOpeningAction(s,'p4',a));const advice=openingActionAdvice(s,'p4',a,n);assert.ok(advice.reasons.brainstoneCurrentCharging<0);assert.ok(advice.reasons.fleetImmediateUse+advice.reasons.fleetRecurringUse>0);assert.ok(advice.reasons.fleetRoundWindow>0);
 assert.equal(n.players[3].power.brainstone,'gaia');assert.equal(n.players[3].resources.vp,s.players[3].resources.vp-5);assert.deepEqual(s,original);
});
test('Taklons: before passing with no further charge, there is no current-cycle penalty',()=>{
 const s=fixture('taklons-explore');s.main.passed=s.players.filter(p=>p.id!=='p4').map(p=>p.id);
 const a=req(s,{type:'EXPLORE',ship:'rebellion'}),n=executeGameAction(s,a),reasons=brainstoneFleetReasons(s,'p4',a,n);
 assert.ok(openingSafety(s,'p4',a));assert.equal(Math.abs(reasons.brainstoneCurrentCharging),0);assert.equal(brainstoneIncomeOpportunity(s,'p4'),0);assert.ok(reasons.fleetRoundWindow>0);
});
test('known next income is a bounded opportunity cost, not a prohibition on valuable fleet access',()=>{
 const s=fixture('taklons-explore');s.players[3].research.economy=2;s.players[3].power={bowls:[0,1,3],brainstone:1};s.main.passed=['p1','p2','p3'];
 const a=req(s,{type:'EXPLORE',ship:'rebellion'}),n=executeGameAction(s,a),r=score(s,a);
 assert.ok(brainstoneIncomeOpportunity(s,'p4')>0);assert.ok(r.reasons.brainstoneIncomeOpportunity<0);assert.ok(r.reasons.fleetImmediateUse+r.reasons.fleetRecurringUse>0);assert.ok(r.score>0,'valuable entry survives its charging cost');assert.ok(openingSafety(s,'p4',a));
 assert.equal(n.players[3].resources.vp,s.players[3].resources.vp-5);
 const last=structuredClone(s);last.round.number=6;assert.equal(brainstoneIncomeOpportunity(last,'p4'),0);assert.equal(score(last,req(last,{type:'EXPLORE',ship:'rebellion'})).reasons.fleetRoundWindow,0);
});
test('unused charge4 technology is a present charging opportunity, even after opponents pass',()=>{
 const s=fixture('taklons-explore');s.main.passed=['p1','p2','p3'];s.main.technologies.p4.push({id:'charge4',covered:false});
 const a=req(s,{type:'EXPLORE',ship:'rebellion'});assert.ok(score(s,a).reasons.brainstoneCurrentCharging<0);
});
test('actual Brainstone burn plan spends real tokens and power in a public action, without token purchases',()=>{
 const s=fixture('taklons-explore'),original=structuredClone(s),a=req(s,{type:'FREE_ACTION',id:'burn-brainstone'}),plan=openingActionPlan(s,'p4',a)!;assert.ok(plan);assert.equal(plan.reason,'fund-main-action');
 assert.ok(plan.actions.some(a=>a.type==='PUBLIC_ACTION'));assert.ok(!plan.actions.some(a=>a.type==='FREE_ACTION'&&a.id.includes('token')));
 let replay=s;for(const a of plan.actions){assert.ok(previewGameAction(replay,a).legal);replay=executeGameAction(replay,a);}
 assert.deepEqual(replay.players,plan.state.players);assert.equal(replay.players[3].power.brainstone,0);assert.ok(replay.players[3].power.bowls.reduce((a,b)=>a+b)<s.players[3].power.bowls.reduce((a,b)=>a+b));assert.deepEqual(s,original);
});
test('after a main action the Brainstone may buy ore, but cannot perform another main action',()=>{
 const s=fixture('taklons-explore');s.main.postAction=true;
 const plan=openingActionPlan(s,'p4',req(s,{type:'FREE_ACTION',id:'burn-brainstone'}))!;assert.ok(plan);assert.equal(plan.reason,'brainstone-cycle');assert.ok(plan.actions.every(a=>a.type==='FREE_ACTION'));assert.equal(plan.state.players[3].resources.ore,s.players[3].resources.ore+1);assert.equal(plan.state.players[3].power.brainstone,0);
 const capped=structuredClone(s);capped.players[3].resources.ore=15;assert.equal(openingActionPlan(capped,'p4',req(capped,{type:'FREE_ACTION',id:'burn-brainstone'})),undefined);
});
test('early permanent Brainstone disposal is filtered; ordinary burns and other factions are unaffected',()=>{
 const s=fixture('taklons-explore'),discard=req(s,{type:'FREE_ACTION',id:'burn-discard-brainstone'});assert.ok(previewGameAction(s,discard).legal);assert.equal(openingSafety(s,'p4',discard),false);assert.ok(openingSafety(s,'p4',req(s,{type:'FREE_ACTION',id:'burn-brainstone'})));
 const later=structuredClone(s);later.round.number=3;assert.ok(openingSafety(later,'p4',discard));const other=fixture('bal-taks-trading');for(const a of getLegalGameActions(other,'p2'))assert.ok(openingSafety(other,'p2',a));
});
test('ordinary-token Gaia payment remains allowed while early Brainstone Gaia payment is protected',()=>{
 const s=fixture('taklons-explore');s.players[3].research.gaiaProject=1;s.players[3].gaiaformers.available=1;s.players[3].resources.qic=5;s.players[3].power={bowls:[4,2,0],brainstone:0};
 const a=getCells(s.map).filter(c=>c.planet==='transdim').map(c=>req(s,{type:'GAIA_PROJECT',position:{q:c.q,r:c.r},tokens:[4,2,0,0]})).find(a=>previewGameAction(s,a).legal);assert.ok(a);assert.ok(openingSafety(s,'p4',a));
 const stone={...a,tokens:[4,1,0,1]} as GameAction;assert.ok(previewGameAction(s,stone).legal);assert.equal(openingSafety(s,'p4',stone),false);
});
test('engine permits only one Taklons exploration until Gaia return, after next income',()=>{
 let s=fixture('taklons-explore');s.players[3].resources.qic=2;s.players[3].research.economy=2;s=executeGameAction(s,req(s,{type:'EXPLORE',ship:'rebellion'}));s=completeOpeningEffect(s,'p4')!.state;s=ownTurn(s,'p4');
 assert.equal(previewGameAction(s,req(s,{type:'EXPLORE',ship:'twilight'})).legal,false);
 // Isolate the income/Gaia phases with the same board. No invented charging of the stone.
 s.round.number=2;s.round.incomeApplied=false;s.round.pendingIncome=[];s.round.incomeRecords=[];s.round.selectedBoosters={};startIncome(s);
 assert.ok(firstRoundIncome(s,s.players[3]).some(x=>x.income.charge));
 while(s.round.phase==='income'){const a=getLegalGameActions(s)[0];assert.ok(a);s=executeGameAction(s,a);assert.equal(s.players[3].power.brainstone,'gaia');}
 assert.equal(s.round.phase,'gaia');while(s.main.pending.length){const a=getLegalGameActions(s)[0];assert.ok(a);s=executeGameAction(s,a);}
 assert.equal(s.players[3].power.brainstone,0);s=ownTurn(s,'p4');assert.ok(previewGameAction(s,req(s,{type:'EXPLORE',ship:'twilight'})).legal);
});
test('V19 MCTS retains exploration and produces an executable decision with opening reasons',async()=>{
 const s=fixture('taklons-explore'),r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'opening-order',maxCandidates:40,timeoutMs:20000,search:{...defaultSearch(),strategyVersion:OPENING_ORDER_STRATEGY,iterations:3,depth:4,branching:12,rollout:0}});
 const visits=r.analysis.search!.roots[0].visits;assert.ok(visits.some(v=>v.action.type==='EXPLORE'&&v.guidance?.reasons.brainstoneCurrentCharging!==undefined));
 const requests=r.command.kind==='draft'||r.command.kind==='income'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];assert.ok(requests.length);let n=s;for(const a of requests)n=executeGameAction(n,a);assert.equal(n.main.pending.length,0);
});
