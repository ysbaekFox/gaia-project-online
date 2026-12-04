import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {finishRoundOne} from './round-helpers.ts';
import type {GameAction} from '../src/game/actions.ts';
import {getLegalGameActions,executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {PUBLIC_SPACES,finalScoreBonuses} from '../src/game/main-actions.ts';
import {freeActionPlan,allowPlannedAction,plannedActionAdvice,plannedActionHint} from '../src/ai/free-action-plan.ts';
import {FREE_PLAN_STRATEGY,continueToOwnAction} from '../src/ai/planning-strategy.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {defaultExploration,validatedEvidencePolicy} from '../src/ai/exploration.ts';
import {stageAction,confirmDraft} from '../src/ui/action-draft.ts';
import {encodeModelActions,encodingContract} from '../src/ai/model-encoding.ts';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-planning/xenos-free-action-chain.json',import.meta.url),'utf8')) as {initial:GameState;steps:{action:GameAction;afterPlayer:GameState['players'][number];selected:{probability:number;guidance:{score:number}}}[]};
const free=(s:GameState,id:string,count=1):Extract<GameAction,{type:'FREE_ACTION'}>=>({type:'FREE_ACTION',id,count,playerId:'p3',turn:s.action.turn,revision:s.main.revision});
const strip=(s:GameState)=>({...s,history:[]});
function funded(){
 const s=fixture().initial;s.history=[];s.main.postAction=false;s.main.used=PUBLIC_SPACES.filter(x=>x.id!=='power-credits').map(x=>x.id);s.main.artifacts=[];
 const p=s.players.find(x=>x.id==='p3')!;p.resources={ore:1,credits:0,knowledge:0,qic:0,vp:0};p.power.bowls=[0,0,3];p.supply.mine=0;p.supply.tradingStation=0;
 return s;
}
test('actual five-step Xenos waste chain replays exactly; every post-main conversion is now excluded',()=>{
 const f=fixture();let s=f.initial;const original=structuredClone(s);
 for(const step of f.steps){assert.ok(previewGameAction(s,step.action).legal);assert.ok(step.selected.probability>0);assert.ok(step.selected.guidance.score<0);assert.equal(s.main.postAction,true);
  assert.equal(allowPlannedAction(s,'p3',step.action),false);assert.equal(freeActionPlan(s,'p3',step.action),undefined);
  const cs=generateCandidates(s,'p3',{accept:a=>allowPlannedAction(s,'p3',a)}).candidates;assert.deepEqual(cs.map(x=>x.action.type),['END_TURN']);
  s=executeGameAction(s,step.action);assert.deepEqual(s.players.find(p=>p.id==='p3'),step.afterPlayer);
 }
 assert.equal(s.players.find(p=>p.id==='p3')!.resources.ore,4);assert.deepEqual(original,fixture().initial);
});
test('Xenos III purchase must fund a minimal real public action; useful faction ability stays legal',()=>{
 const s=funded(),original=structuredClone(s),a=free(s,'xenos-token'),plan=freeActionPlan(s,'p3',a)!;assert.ok(plan);assert.equal(plan.reason,'fund-main-action');
 assert.deepEqual(plan.actions.map(a=>[a.type,'id' in a?a.id:null]),[['FREE_ACTION','xenos-token'],['PUBLIC_ACTION','power-credits']]);
 let n=s;for(const a of plan.actions)n=executeGameAction(n,a);assert.deepEqual(strip(n),strip(plan.state));assert.equal(n.players.find(p=>p.id==='p3')!.resources.credits,7);assert.equal(n.players.find(p=>p.id==='p3')!.resources.ore,0);
 const extra=structuredClone(s);extra.players.find(p=>p.id==='p3')!.resources.ore=5;assert.equal(freeActionPlan(extra,'p3',free(extra,'xenos-token',2)),undefined);
 const used=structuredClone(s);used.main.used.push('power-credits');assert.equal(freeActionPlan(used,'p3',free(used,'xenos-token')),undefined);assert.deepEqual(s,original);
});
test('productive burning and research funding retain a concrete goal and never add another main action',()=>{
 const s=funded(),p=s.players.find(p=>p.id==='p3')!;p.resources.ore=0;p.power.bowls=[2,2,3];
 const plan=freeActionPlan(s,'p3',free(s,'burn'))!;assert.ok(plan);assert.equal(plan.actions.at(-1)!.type,'PUBLIC_ACTION');
 assert.equal(plan.actions.filter(a=>a.type!=='FREE_ACTION').length,1);assert.equal(plan.state.main.postAction,true);
 const research=funded(),rp=research.players.find(p=>p.id==='p3')!;research.main.used=PUBLIC_SPACES.map(x=>x.id);rp.resources.ore=0;rp.resources.knowledge=3;rp.power.bowls=[2,0,4];
 const r=freeActionPlan(research,'p3',free(research,'power-knowledge'))!;assert.ok(r);assert.equal(r.actions.at(-1)!.type,'RESEARCH');assert.equal(r.state.players.find(p=>p.id==='p3')!.resources.knowledge,0);
});
test('burn, power-to-ore and upgrade execute as one funded plan with all costs paid',()=>{
 const s=funded(),p=s.players.find(p=>p.id==='p3')!;s.main.used=PUBLIC_SPACES.map(x=>x.id);p.power.bowls=[2,2,2];p.resources.credits=12;p.supply.tradingStation=3;
 const plan=freeActionPlan(s,'p3',free(s,'burn'))!;assert.ok(plan);assert.equal(plan.actions.length,3);
 assert.deepEqual(plan.actions.slice(0,2).map(a=>'id' in a?a.id:null),['burn','power-ore']);assert.equal(plan.actions[2].type,'UPGRADE');
 assert.equal(plan.state.players.find(p=>p.id==='p3')!.resources.ore,0);assert.equal(plan.state.players.find(p=>p.id==='p3')!.power.bowls.reduce((n,x)=>n+x,0),5);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: post-main idle exchanges stay human-legal but AI ends its turn`,()=>{
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'free-plan-modes'}),createPlayers((['xenos','terrans','geodens','taklons'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.action.currentPlayerId='p1';s.main.postAction=true;s.main.holdTurn=true;s.players[0].power.bowls=[0,6,0];
 const legal=getLegalGameActions(s,'p1');assert.ok(legal.some(a=>a.type==='FREE_ACTION'&&a.id==='burn'));
 const cs=generateCandidates(s,'p1',{accept:a=>allowPlannedAction(s,'p1',a)}).candidates;assert.deepEqual(cs.map(x=>x.action.type),['END_TURN']);
});
test('full III discharge creates charging room; capped resources and idle burning are excluded',()=>{
 const s=fixture().initial,p=s.players.find(p=>p.id==='p3')!;p.power.bowls=[0,0,4];
 const a=free(s,'power-credit'),plan=freeActionPlan(s,'p3',a)!;assert.equal(plan.reason,'charge-capacity');assert.equal(plan.actions.length,1);
 assert.equal(freeActionPlan(plan.state,'p3',free(plan.state,'power-credit')),undefined);
 const capped=structuredClone(s);capped.players.find(p=>p.id==='p3')!.resources.credits=30;assert.equal(freeActionPlan(capped,'p3',free(capped,'power-credit')),undefined);
 const idle=fixture().initial;assert.equal(freeActionPlan(idle,'p3',free(idle,'burn')),undefined);
});
test('final liquidation must increase actual final VP, including a useful burn-to-credits chain',()=>{
 const s=fixture().initial;s.round.number=6;const p=s.players.find(p=>p.id==='p3')!;p.power.bowls=[0,2,0];p.resources={ore:0,credits:2,knowledge:0,qic:0,vp:10};
 const plan=freeActionPlan(s,'p3',free(s,'burn'))!;assert.equal(plan.reason,'final-liquidation');assert.equal(plan.actions.length,2);
 assert.ok(finalScoreBonuses(plan.state).p3>finalScoreBonuses(s).p3);
 const idle=structuredClone(s);idle.players.find(p=>p.id==='p3')!.resources.credits=0;assert.equal(freeActionPlan(idle,'p3',free(idle,'burn')),undefined);
});
test('rollout continuation executes the same funded plan rather than sampling its free steps independently',()=>{
 const s=funded(),original=structuredClone(s),r=continueToOwnAction(s,'p3',()=>{},1,{hint:plannedActionHint,advice:plannedActionAdvice,separatePublic:true,acceptAction:allowPlannedAction,planAction:freeActionPlan});
 assert.equal(r.requests[0]?.type,'FREE_ACTION');assert.equal(r.requests[1]?.type,'PUBLIC_ACTION');assert.equal(r.ownActions,1);
 let n=s;for(const a of r.requests)n=executeGameAction(n,a as GameAction);assert.deepEqual(strip(n),strip(r.state));assert.deepEqual(s,original);
});
for(const seed of ['xenos-a','xenos-b','xenos-c'])test(`actual post-action Xenos stochastic search ends turn without conversions: ${seed}`,async()=>{
 const s=fixture().initial,original=structuredClone(s),r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed,maxCandidates:24,timeoutMs:5000,search:{...defaultSearch(),strategyVersion:FREE_PLAN_STRATEGY,iterations:1,depth:1,rollout:0,exploration:defaultExploration()}});
 assert.equal(r.command.kind,'draft');if(r.command.kind!=='draft')throw new Error();assert.deepEqual(r.command.actions.map(a=>a.type),['END_TURN']);
 assert.ok(r.analysis.search!.filteredUnplannedFreeActions!>0);validatedEvidencePolicy(r.analysis.search!.roots[0].visits);assert.deepEqual(s,original);
});
test('MCTS commits a funded free/main action atomically and model features match one-request training',async()=>{
 const s=funded(),original=structuredClone(s),encoder='structured-state-v2',contract=encodingContract(encoder);let checked=0;
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'funded-plan',maxCandidates:24,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:FREE_PLAN_STRATEGY,iterations:1,depth:1,rollout:0,encoderVersion:encoder,valueModelVersion:'a'.repeat(64),policyEncoderVersion:contract.actionEncoderVersion,policyMode:'log-prior-residual-v1'}},undefined,async(state,actions,after)=>{
  if(actions){checked++;assert.deepEqual(encodeModelActions(state,actions,encoder,undefined,after),encodeModelActions(state,actions,encoder));}
  return {values:state.players.map(()=>0),device:'test-cpu',...(actions?{policy:actions.map(()=>0)}:{})};
 });
 assert.ok(checked);assert.equal(r.command.kind,'draft');if(r.command.kind!=='draft')throw new Error();assert.equal(r.command.actions[0].type,'FREE_ACTION');assert.equal(r.command.actions[1].type,'PUBLIC_ACTION');
 assert.equal(r.analysis.search!.freeActionPlans![0].reason,'fund-main-action');assert.deepEqual(r.analysis.search!.freeActionPlans![0].actions,r.command.actions);
 let draft=null;for(const a of r.command.actions)draft=stageAction(s,draft,a);const next=confirmDraft(s,draft!);assert.equal(next.main.postAction,true);assert.ok(next.main.used.includes('power-credits'));assert.deepEqual(s,original);
});
