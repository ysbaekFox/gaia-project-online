import {economyPromotionGate} from '../server/ai-arena.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {ECONOMY_VERSION,terminalUtilities,scoreUtility,remainingIncome,economyBreakdown,economyTransition,potentials} from '../src/ai/economy-objective.ts';
import {defaultLearning,validateLearning,replayCycleNumbers} from '../server/learning-loop.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers,FACTIONS} from '../src/game/factions.ts';
import type {FactionId} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {startIncome} from '../src/game/round.ts';
import {finishRoundOne} from './round-helpers.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';

function fixture(mode:'base'|'lost-fleet'='base',count:2|3|4=2,faction:FactionId='terrans'){
 const board=FACTIONS.find(f=>f.id===faction)!.boardId;
 const seen=new Set([board]);const others=FACTIONS.filter(f=>{if(f.expansion||seen.has(f.boardId))return false;seen.add(f.boardId);return true;});
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'economy-tests'}),createPlayers([faction,...others.slice(0,count-1).map(f=>f.id)]),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 return finishRoundOne(s);
}
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('terminal victory dominates realized loss, scores improve both sides of 150 with joint wins',()=>{
 for(const scores of [[149,120],[150,120],[151,120],[200,170,150],[180,180,140,120]]){
  const u=terminalUtilities(scores);scores.forEach((vp,i)=>close(u[i],Number(vp===Math.max(...scores))+scoreUtility(vp)));
 }
 assert.ok(scoreUtility(149)<scoreUtility(150)&&scoreUtility(150)<scoreUtility(151));
 assert.ok(terminalUtilities([50,40])[0]>terminalUtilities([10000,10001])[0]);
 assert.deepEqual(terminalUtilities([150,150]),[1.25,1.25]);assert.throws(()=>terminalUtilities([NaN,1]));
});
for(const mode of ['base','lost-fleet'] as const)for(const players of [2,3,4] as const)test(`${mode}/${players}: shaping telescopes, terminal has no extra research/resource scoring`,()=>{
 const a=fixture(mode,players),b=structuredClone(a),c=structuredClone(a);b.players[0].resources.credits+=2;
 c.round.number=6;c.round.phase='ended';c.players.forEach((p,i)=>p.resources.vp=170-i*10);
 const ab=economyTransition(a,b),bc=economyTransition(b,c),ac=economyTransition(a,c);
 for(let i=0;i<players;i++)close(ab.reward[i]+bc.reward[i],ac.reward[i]);
 assert.deepEqual(potentials(c),Array(players).fill(0));
 assert.deepEqual(economyTransition(c,c).reward,Array(players).fill(0));
 assert.deepEqual(economyTransition(a,c,0).reward,terminalUtilities(c.players.map(p=>p.resources.vp)));
 const terminal=potentials(c);c.players[0].research.science=5;c.players[0].resources.ore=15;assert.deepEqual(potentials(c),terminal);
});
test('income timing and engine faction conversion, caps and available power are represented',()=>{
 const s=fixture('base',2,'gleens');s.round.number=2;s.round.incomeApplied=false;
 assert.equal(remainingIncome(s),5);const before=structuredClone(s);
 const a=economyBreakdown(s,'p1');assert.deepEqual(s,before,'evaluation cannot mutate the game');
 s.round.incomeApplied=true;assert.equal(remainingIncome(s),4);assert.ok(a.futureIncome>economyBreakdown(s,'p1').futureIncome);
 s.round.number=6;assert.equal(remainingIncome(s),0);close(economyBreakdown(s,'p1').futureIncome,0);
 s.players[0].power.bowls=[0,0,4];const power=economyBreakdown(s,'p1').power;s.players[0].power.bowls=[4,0,0];assert.ok(economyBreakdown(s,'p1').power<power);
 s.round.incomeApplied=false;s.players[0].resources={ore:15,credits:30,knowledge:15,qic:0,vp:20};s.round.pendingIncome=[];
 const capped=economyBreakdown(s,'p1');assert.ok(capped.futureIncome>=0);s.players[0].resources.ore=0;assert.ok(economyBreakdown(s,'p1').futureIncome>capped.futureIncome);
});
test('resource income realization is a transfer, not two rewards',()=>{
 const s=fixture();s.round.number=6;s.round.incomeApplied=false;s.round.pendingIncome=[];s.players[0].resources={ore:1,credits:1,knowledge:1,qic:0,vp:20};
 const before=economyBreakdown(s,'p1');startIncome(s);const after=economyBreakdown(s,'p1');
 close(before.resources+before.futureIncome+before.currentVP,after.resources+after.futureIncome+after.currentVP);
});
test('splitting legal exchanges cannot accumulate more reward, reverse state cycle sums to zero',()=>{
 const s=fixture();s.players[0].resources.knowledge=5;s.players[0].resources.credits=0;
 const action=getLegalGameActions(s).find(a=>a.type==='FREE_ACTION'&&a.id==='knowledge-credit');assert.ok(action&&action.type==='FREE_ACTION');
 const once=executeGameAction(s,{...action,count:1,holdTurn:true});
 const next=getLegalGameActions(once).find(a=>a.type==='FREE_ACTION'&&a.id==='knowledge-credit');assert.ok(next&&next.type==='FREE_ACTION');
 const twice=executeGameAction(once,{...next,count:1,holdTurn:true});const both=executeGameAction(s,{...action,count:2,holdTurn:true});
 const x=economyTransition(s,once),y=economyTransition(once,twice),z=economyTransition(s,both),reverse=economyTransition(once,s);
 for(let i=0;i<s.players.length;i++){close(x.reward[i]+y.reward[i],z.reward[i]);close(x.reward[i]+reverse.reward[i],0);}
 assert.ok(z.reward[0]<0,'throwing away knowledge must not farm economic reward');
});
test('all faction forecasts are finite and separate current income from future income',()=>{
 for(const faction of FACTIONS){const s=fixture('lost-fleet',2,faction.id);const value=economyBreakdown(s,'p1');assert.ok(Number.isFinite(value.estimate));assert.equal(value.remainingIncome,5);}
});
test('new profile and replay selection retain independent older games reproducibly',()=>{
 assert.equal(defaultLearning.objective,ECONOMY_VERSION);assert.equal(defaultLearning.iterations,1024);
 const cycles=replayCycleNumbers(defaultLearning,30);assert.equal(cycles.length,8);assert.equal(new Set(cycles).size,8);assert.deepEqual(cycles.slice(0,4),[30,29,28,27]);assert.deepEqual(cycles,replayCycleNumbers(defaultLearning,30));assert.ok(cycles.some(c=>c<23));
 assert.deepEqual(replayCycleNumbers({...defaultLearning,objective:'win-first-v1',replayCycles:3},30),[30,29,28]);
 assert.throws(()=>validateLearning({...defaultLearning,economyWeight:.5}));
});
test('economy search consumes the return head and preserves action types',async()=>{
 const s=fixture();const id=actingPlayer(s);s.players.find(p=>p.id===id)!.resources={ore:15,credits:30,knowledge:15,qic:12,vp:40};
 const settings={policyVersion:'mcts-retrieval-v1',seed:'economy-search',maxCandidates:100,timeoutMs:15000,search:{...defaultSearch(),iterations:12,depth:2,rollout:0,branching:16,valueVersion:ECONOMY_VERSION,economyWeight:1,valueModelVersion:'f'.repeat(64),policyEncoderVersion:'action-features-v1',policyMode:'win-policy-v1'}};
 const evaluate=async(state:any,actions?:any[])=>({values:state.players.map(()=>100),wins:state.players.map(()=>.5),returns:state.players.map(()=>0),device:'test',...(actions?{policy:actions.map(()=>0)}:{})});
 const result=await chooseSearchDecision(s,settings,undefined,evaluate);assert.ok(result.analysis.search!.roots[0].stateFingerprint);assert.ok(result.analysis.search!.roots[0].visits.some(v=>v.visits>0&&v.mean.some(x=>x>0)));
 for(const a of getLegalGameActions(s))assert.ok(result.analysis.search!.roots[0].visits.some(v=>v.action.type===a.type)||result.analysis.search!.omittedActionTypes!.includes(a.type));
 await assert.rejects(chooseSearchDecision(s,settings,undefined,async(state,actions)=>({values:state.players.map(()=>1),wins:state.players.map(()=>.5),device:'test',...(actions?{policy:actions.map(()=>0)}:{})})),/반환 예측/);
});

test('economy search evaluates technology and research after mandatory choices, at depth one',async()=>{
 const s=fixture();s.main.pending=[{playerId:'p1',kind:'technology'}];s.main.holdTurn=true;
 const settings={policyVersion:'mcts-retrieval-v1',seed:'followup-search',maxCandidates:24,timeoutMs:15000,search:{...defaultSearch(),iterations:4,depth:1,rollout:0,branching:6,valueVersion:ECONOMY_VERSION,economyWeight:1,valueModelVersion:'f'.repeat(64),policyEncoderVersion:'action-features-v1',policyMode:'win-policy-v1'}};
 let leaves=0;
 const result=await chooseSearchDecision(s,settings,undefined,async(state,actions)=>{
  if(!actions){leaves++;assert.equal(state.main.pending.length,0,'do not value a half-completed technology reward');}
  return {values:state.players.map(()=>100),wins:state.players.map(()=>.5),returns:state.players.map(()=>0),device:'test',...(actions?{policy:actions.map(()=>0)}:{})};
 });
 assert.ok(leaves>0);assert.equal(result.command.kind,'draft');
 if(result.command.kind==='draft'){let next=s;for(const action of result.command.actions)next=executeGameAction(next,action);assert.equal(next.main.pending.length,0);}
});

test('deployment requires win evidence and no mean score regression, not 150 points alone',()=>{
 assert.equal(economyPromotionGate([1,1],0,10,200,150).accepted,false);
 assert.equal(economyPromotionGate(Array(100).fill(0),0,10,200,150).accepted,false);
 assert.equal(economyPromotionGate(Array(100).fill(.4),0,10,150,160).accepted,false);
 assert.equal(economyPromotionGate(Array(100).fill(.4),0,10,150,140).accepted,true);
});
test('paid upgrade is evaluated with the resulting infrastructure, not resource loss alone',()=>{
 const s=fixture();s.players[0].resources.ore=10;s.players[0].resources.credits=20;
 const action=getLegalGameActions(s).find(a=>a.type==='UPGRADE'&&a.to==='tradingStation');assert.ok(action);
 const next=executeGameAction(s,{...action,holdTurn:true});assert.ok(next.players[0].resources.ore<s.players[0].resources.ore);
 const spentOnly=structuredClone(s);spentOnly.players[0].resources=structuredClone(next.players[0].resources);
 assert.ok(economyBreakdown(next,'p1').potential>economyBreakdown(spentOnly,'p1').potential);
});

test('preserving action types does not consume all reserved random exploration slots',async()=>{
 const s=fixture('lost-fleet',4);s.players[0].resources={ore:15,credits:30,knowledge:15,qic:12,vp:40};
 const settings={policyVersion:'mcts-retrieval-v1',seed:'random-slots',maxCandidates:80,timeoutMs:15000,search:{...defaultSearch(),iterations:24,depth:2,rollout:0,branching:12,valueVersion:ECONOMY_VERSION,economyWeight:1,valueModelVersion:'f'.repeat(64),policyEncoderVersion:'action-features-v1',policyMode:'win-policy-v1',exploration:{version:'self-play-exploration-v1' as const,candidateFraction:.25,earlyTemperature:1,lateTemperature:.25,coolingRound:4}}};
 const result=await chooseSearchDecision(s,settings,undefined,async(state,actions)=>({values:state.players.map(()=>100),wins:state.players.map(()=>.5),returns:state.players.map(()=>0),device:'test',...(actions?{policy:actions.map((_,i)=>-i)}:{})}));
 assert.equal(result.analysis.search!.roots[0].randomCandidates!.length,3);
 for(const a of result.analysis.search!.roots[0].randomCandidates!)assert.ok(result.analysis.search!.roots[0].visits.some(v=>JSON.stringify(v.action)===JSON.stringify(a)&&v.visits>0));
});
