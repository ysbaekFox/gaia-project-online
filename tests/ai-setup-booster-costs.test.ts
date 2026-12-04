import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {applyInitialPlacement,type GameState} from '../src/game/setup.ts';
import {executeGameAction,getLegalGameActions,previewGameAction,type GameAction} from '../src/game/actions.ts';
import {previewBuildMine} from '../src/game/build-mine.ts';
import {networkPlacementEvaluation} from '../src/ai/placement-network.ts';
import {setupBoosterChoice} from '../src/ai/setup-booster-planning.ts';
import {developmentBoosterPreference} from '../src/ai/early-development-strategy.ts';
import {scoringConversionHint,scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
import {screenedAdvice} from '../src/ai/screened-evaluation.ts';
import {frontierActionScore,createFrontier} from '../src/ai/frontier-rollout.ts';
import {completeTacticalEffect} from '../src/ai/technology-choices.ts';
import {mineOpportunity} from '../src/ai/opportunity-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {completeDeadlineCommand} from '../src/ai/deadline-decision.ts';
const read=(name:string)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-setup-booster/${name}.json`,import.meta.url),'utf8')) as {state:GameState;request:GameAction};
test('Gleens second site includes first-pick instant Gaia option without granting a booster or future structures',()=>{
 const {state:s}=read('gleens-second'),original=structuredClone(s);
 const e=networkPlacementEvaluation(s,'p4',{q:-3,r:1}),far=networkPlacementEvaluation(s,'p4',{q:6,r:-7});
 assert.equal(e.booster.firstPick,true);assert.equal(e.booster.earlierPicks,0);assert.equal(e.booster.options[0].id,'lost-fleet-04');assert.ok(e.network.boosterChoice>10);assert.ok(e.score>far.score);
 const next=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:'p4',stepIndex:s.placement.index,structureType:'mine',position:{q:-3,r:1}});
 assert.equal(next.structures.length,s.structures.length+1);assert.equal(next.round.selectedBoosters.p4,undefined);assert.equal(next.players[3].gaiaformers.available,0);assert.deepEqual(s,original);
});
test('later picks cannot guarantee the best booster; absent or already taken tiles create no access',()=>{
 const {state:s}=read('gleens-booster');const first=setupBoosterChoice(s,'p4');assert.equal(first.guaranteedValue,first.options[0].value);
 const later=structuredClone(s);later.round.boosterOrder=['p1','p2','p3','p4'];const q=setupBoosterChoice(later,'p4');assert.equal(q.earlierPicks,3);assert.equal(q.guaranteedValue,q.options[3].value);assert.ok(q.value<first.value);
 const absent=structuredClone(s);absent.round.availableBoosters=absent.round.availableBoosters.filter(x=>x!=='lost-fleet-04');assert.ok(setupBoosterChoice(absent,'p4').options.every(x=>x.id!=='lost-fleet-04'));
 const selected=structuredClone(s);selected.round.selectedBoosters.p4='base-06';assert.equal(setupBoosterChoice(selected,'p4').value,0);
 const noOrigin=structuredClone(s);noOrigin.structures=noOrigin.structures.filter(x=>x.ownerId!=='p4');assert.equal(setupBoosterChoice(noOrigin,'p4').value,0);
});
test('booster candidate screening and full comparison both retain the actual preparation chain',()=>{
 const {state:s}=read('gleens-booster'),a:GameAction={type:'SELECT_BOOSTER',playerId:'p4',revision:s.round.revision,boosterId:'lost-fleet-04'};
 const preference=developmentBoosterPreference(s,'p4',a.boosterId);assert.ok(preference>20);assert.equal(scoringConversionHint(s,'p4',a),preference);
 assert.equal(scoringConversionAdvice(s,'p4',a,executeGameAction(s,a)).reasons.booster,preference);
 const emergency=completeDeadlineCommand(s,[],true);assert.equal(emergency.kind,'action');if(emergency.kind==='action'){assert.equal(emergency.action.type,'SELECT_BOOSTER');assert.equal((emergency.action as {boosterId:string}).boosterId,'lost-fleet-04');executeGameAction(s,emergency.action);}
});
test('actual v26 booster menu compares every tile equally, independent of enumeration order',async()=>{
 for(const reverse of [false,true]){
  const {state:s}=read('gleens-booster');if(reverse)s.round.availableBoosters.reverse();const original=structuredClone(s);
  const d=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'booster-costs',maxCandidates:40,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:'expert-strategy-v26',iterations:7,branching:12,depth:4,rollout:0}});
  assert.equal(d.analysis.search!.choicePlanningVersion,'setup-booster-costs-v3');const root=d.analysis.search!.roots[0];assert.equal(root.visits.length,7);assert.equal(d.analysis.search!.choiceComparisons,7);
  for(const row of root.visits){assert.ok(row.action.type==='SELECT_BOOSTER');assert.equal(row.guidance!.reasons.booster,developmentBoosterPreference(s,'p4',row.action.boosterId));assert.equal(row.guidance!.reasons.screenedState,undefined);}
  assert.equal(d.command.kind,'action');if(d.command.kind==='action'){assert.equal((d.command.action as {boosterId:string}).boosterId,'lost-fleet-04');executeGameAction(s,d.command.action);}assert.deepEqual(s,original);
 }
});
test('observed round-one 3-ore terraform retains its cost in full, screened, tactical and frontier paths',()=>{
 const {state:s,request:a}=read('gleens-expensive-mine'),original=structuredClone(s);assert.equal(a.type,'BUILD_MINE');if(a.type!=='BUILD_MINE')return;
 const preview=previewBuildMine(s,a);assert.ok(preview.legal);assert.equal(preview.cost.terraforming.ore,3);assert.equal(s.main.roundScoring[0],'terraform');
 const n=executeGameAction(s,a),cheap=screenedAdvice(s,'p4',a,n),full=scoringConversionAdvice(s,'p4',a,n),completed=completeTacticalEffect(s,'p4',a)!;
 for(const r of [cheap.reasons,full.reasons,completed.reasons])assert.equal(r.paidTerraformOpportunity,-6);
 assert.ok(cheap.score<0);const better=getLegalGameActions(s,'p4').find(a=>a.type==='BUILD_MINE'&&a.position.q===4&&a.position.r===-4)!;assert.ok(better);const b=executeGameAction(s,better);
 assert.ok(screenedAdvice(s,'p4',better,b).score>cheap.score);assert.ok(frontierActionScore(s,'p4',better,b)>frontierActionScore(s,'p4',a,n));
 assert.equal(n.players[3].resources.ore,s.players[3].resources.ore-4);assert.equal(n.players[3].resources.vp,s.players[3].resources.vp+2);assert.deepEqual(s,original);
 const cursor=createFrontier(s,'p4',2,()=>0,1),deadline=Date.now()+15000;let result=cursor.snapshot();while(!result.done&&Date.now()<deadline)result=cursor.resume(deadline);assert.ok(result.done);
 const chosen=result.actions[0];assert.notEqual(chosen.type,'place-initial-structure');if(chosen.type==='place-initial-structure')return;
 const chosenState=executeGameAction(s,chosen);chosenState.history=[];assert.deepEqual(chosenState,result.state);assert.ok(frontierActionScore(s,'p4',chosen,chosenState)>frontierActionScore(s,'p4',a,n));
 if(chosen.type==='BUILD_MINE')assert.equal(mineOpportunity(s,'p4',chosen).paidTerraformOpportunity,0);
});
test('free terraform and improved research use actual paid ore, and mandatory mining costs are not lost',()=>{
 const {state:s,request:raw}=read('gleens-expensive-mine');if(raw.type!=='BUILD_MINE')throw new Error();
 const free=structuredClone(s);free.players[3].power.bowls=[0,0,8];free.main.used=free.main.used.filter(x=>x!=='power-terraform1');
 const action=getLegalGameActions(free,'p4').find(a=>a.type==='PUBLIC_ACTION'&&a.id==='power-terraform1')!;assert.ok(action);
 const pending=executeGameAction(free,{...action,holdTurn:true}),choice:GameAction={type:'CHOOSE_MINE',position:raw.position,playerId:'p4',turn:pending.action.turn,revision:pending.main.revision};assert.ok(previewGameAction(pending,choice).legal);
 assert.equal(mineOpportunity(pending,'p4',choice).paidTerraformOpportunity,0);assert.equal(completeTacticalEffect(pending,'p4',choice)!.reasons.paidTerraformOpportunity,0);
 const improved=structuredClone(s);improved.players[3].research.terraforming=3;assert.equal(mineOpportunity(improved,'p4',raw).paidTerraformOpportunity,0);
 const costly=structuredClone(pending);costly.main.pending[0].bonus={steps:0};assert.ok(previewGameAction(costly,choice).legal);assert.equal(completeTacticalEffect(costly,'p4',choice)!.reasons.paidTerraformOpportunity,-6);
});
