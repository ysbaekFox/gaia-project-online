import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {passPoints} from '../src/game/main-actions.ts';
import {ownedTechnologyRunway,technologyOpportunities,technologyPreparation,technologyReturnPotential,technologyReturnAdvice,technologyReturnEconomy,technologyReturnTransition,technologyReturnHint,TECHNOLOGY_RETURN_POTENTIAL} from '../src/ai/technology-return.ts';
import {planningEconomy,TECHNOLOGY_RETURN_STRATEGY,MULTI_FEDERATION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {terminalUtilities} from '../src/ai/economy-objective.ts';
const read=(name='before-last-pass')=>JSON.parse(readFileSync(new URL(`./fixtures/ai-technology-return/${name}.json`,import.meta.url),'utf8')) as {state:GameState;request:GameAction};
const id='p2';
test('recorded sixth-round pass really scores six; no invented 10-point floor or duplicate future reward',()=>{
 const {state:s,request:a}=read();assert.equal(passPoints(s,s.players[1]),6);assert.equal(ownedTechnologyRunway(s,id),0);
 const n=executeGameAction(s,a);assert.equal(n.players[1].resources.vp-s.players[1].resources.vp,6);assert.equal(ownedTechnologyRunway(n,id),0);
 const {state:pending}=read('before-lab-tech');assert.equal(technologyOpportunities(pending,id).find(t=>t.tile==='pass-labs')?.returnVP,3);
});
test('two maintained labs acquired in round three have 24 points of pass runway, including current pass once',()=>{
 const {state:s}=read();s.round.number=3;const original=structuredClone(s);
 assert.equal(passPoints(s,s.players[1])+ownedTechnologyRunway(s,id),24);
 const next=structuredClone(s);next.main.passed.push(id);next.players[1].resources.vp+=6;
 assert.equal(ownedTechnologyRunway(next,id),18);assert.deepEqual(s,original);
 next.round.number=4;next.main.passed=[];assert.equal(ownedTechnologyRunway(next,id),12);
 const ended=structuredClone(s);ended.round.phase='ended';assert.equal(technologyReturnPotential(ended,id),0);
});
test('academy conversion loses nine future points per lab in round three, plus the current pass in the base estimator',()=>{
 const {state:s}=read();s.round.number=3;const x=s.structures.find(x=>x.ownerId===id&&x.type==='researchLab')!;
 const n=structuredClone(s);n.structures.find(q=>q.id===x.id)!.type='academy';
 assert.equal(ownedTechnologyRunway(n,id)-ownedTechnologyRunway(s,id),-9);
 const a:GameAction={type:'UPGRADE',playerId:id,position:x.position,to:'academy',academy:'qic',turn:s.action.turn,revision:s.main.revision};
 assert.equal(technologyReturnHint(s,id,a),5-12);
 const none=structuredClone(s);none.main.technologies[id]=none.main.technologies[id].filter(t=>t.id!=='pass-labs');assert.equal(technologyReturnHint(none,id,a),5);
});
test('legal academy upgrade keeps its rewards but explicitly charges the lost future lab passes',()=>{
 const {state:s}=read();s.round.number=3;const p=s.players.find(p=>p.id===id)!;p.resources={...p.resources,ore:15,credits:30,knowledge:4,qic:3};
 const x=s.structures.find(x=>x.ownerId===id&&x.type==='researchLab')!;
 const a:GameAction={type:'UPGRADE',playerId:id,position:x.position,to:'academy',academy:'qic',turn:s.action.turn,revision:s.main.revision,holdTurn:true};
 assert.ok(previewGameAction(s,a).legal);const n=executeGameAction(s,a);assert.equal(ownedTechnologyRunway(n,id)-ownedTechnologyRunway(s,id),-9);
 const advice=technologyReturnAdvice(s,id,a,n);assert.equal(advice.reasons.technologyRunway,-9);assert.ok(Number.isFinite(advice.reasons.completedEffect));
});
test('all five pass technologies count actual board features and exclude covered tiles/instant scoring',()=>{
 const {state:s}=read();s.round.number=2;s.main.technologies[id]=[];
 for(const tech of ['pass-labs','pass-federations','pass-types','pass-asteroid','pass-deep']){
  const n=structuredClone(s);n.main.technologySlots.push({id:tech,advanced:true,remaining:0});n.main.technologies[id]=[{id:tech,covered:false}];
  n.round.selectedBoosters[id]='base-01';const actual=passPoints(n,n.players[1]);assert.equal(ownedTechnologyRunway(n,id),actual*4);
  const covered=structuredClone(n);covered.main.technologies[id][0].covered=true;assert.equal(ownedTechnologyRunway(covered,id),0);
 }
 const instant=structuredClone(s);instant.main.technologies[id]=[{id:'mines-vp',covered:false}];assert.equal(ownedTechnologyRunway(instant,id),0);
});
test('extra fleet slot, green token and acquisition budget affect preparation; claimed tiles disappear',()=>{
 const {state:s}=read('before-lab-tech');const t=technologyOpportunities(s,id).find(t=>t.tile==='pass-labs')!;assert.ok(t.value>0);
 const noGreen=structuredClone(s);noGreen.main.federationTokens[id].forEach(t=>t.green=false);assert.ok(technologyOpportunities(noGreen,id).find(t=>t.tile==='pass-labs')!.value<t.value);
 const fewerShips=structuredClone(s);fewerShips.main.explored[id]=fewerShips.main.explored[id].slice(0,1);assert.ok(technologyOpportunities(fewerShips,id).find(t=>t.tile==='pass-labs')!.value<t.value);
 const taken=structuredClone(s);taken.main.technologySlots.find(t=>t.id==='pass-labs')!.remaining=0;assert.equal(technologyOpportunities(taken,id).some(t=>t.tile==='pass-labs'),false);
 const poor=structuredClone(s);poor.main.pending=[];poor.players[1].resources.ore=0;poor.players[1].resources.credits=0;poor.players[1].resources.qic=0;
 assert.ok(technologyOpportunities(poor,id).find(t=>t.tile==='pass-labs')!.readiness<t.readiness);
});
test('preparation counts one best target and does not leak into old model potential',()=>{
 const {state:s}=read('before-lab-tech');s.round.number=3;
 assert.equal(technologyPreparation(s,id),Math.max(...technologyOpportunities(s,id).map(t=>t.value)));
 const old=planningEconomy(s,id),newer=technologyReturnEconomy(s,id);assert.equal(newer.version,TECHNOLOGY_RETURN_POTENTIAL);assert.ok(Math.abs(newer.estimate-old.estimate-technologyReturnPotential(s,id))<1e-10);assert.notEqual(old.version,newer.version);
});
test('shaping telescopes to actual terminal wins/VP, never rewards ten-point targets as fake game points',()=>{
 const {state:s}=read();s.round.number=3;
 const middle=structuredClone(s);middle.round.number=4;middle.players[1].resources.vp+=6;
 const end=structuredClone(middle);end.round.phase='ended';end.players[1].resources.vp+=12;
 const a=technologyReturnTransition(s,middle),b=technologyReturnTransition(middle,end),terminal=terminalUtilities(end.players.map(p=>p.resources.vp));
 for(let i=0;i<4;i++)assert.ok(Math.abs(a.reward[i]+b.reward[i]-(terminal[i]-a.before[i]))<1e-12);
 assert.ok(b.after.every(x=>x===0));
});
test('recorded technology choice and mandatory research use the new evaluator and remain legal',()=>{
 const {state:s,request:a}=read('before-lab-tech');assert.ok(previewGameAction(s,a).legal);const n=executeGameAction(s,a);
 const advice=technologyReturnAdvice(s,id,a,n);assert.ok(Number.isFinite(advice.score));assert.ok('technologyRunway' in advice.reasons);assert.ok('technologyPreparation' in advice.reasons);
});
test('v25 search pins new potential contract and produces engine-valid complete command',async()=>{
 const {state:s}=read('before-lab-tech');
 const d=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'tech-return-test',maxCandidates:6,timeoutMs:20000,search:{...defaultSearch(),strategyVersion:TECHNOLOGY_RETURN_STRATEGY,iterations:2,depth:1,branching:3,rollout:0}});
 assert.equal(d.analysis.search?.strategyVersion,TECHNOLOGY_RETURN_STRATEGY);assert.equal(d.analysis.search?.potentialVersion,TECHNOLOGY_RETURN_POTENTIAL);
 assert.notEqual(d.analysis.search?.strategyVersion,MULTI_FEDERATION_STRATEGY);
 const actions=d.command.kind==='draft'?d.command.actions:d.command.kind==='action'?[d.command.action]:[];assert.ok(actions.length);let next=s;for(const a of actions){assert.ok(previewGameAction(next,a).legal);next=executeGameAction(next,a);}assert.equal(next.main.pending.length,0);
 assert.ok(d.analysis.search?.roots.some(r=>r.visits.some(v=>v.guidance&&'technologyRunway' in v.guidance.reasons)));
});
