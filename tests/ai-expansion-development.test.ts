import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement,type GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {finishRoundOne} from './round-helpers.ts';
import {executeGameAction,getLegalGameActions,previewGameAction,type GameAction} from '../src/game/actions.ts';
import {PUBLIC_SPACES} from '../src/game/main-actions.ts';
import {instantFleetExpansion,recoveredFormerPlan,gaiaFollowupValue,terraformStagingValue,expansionDevelopmentReasons} from '../src/ai/expansion-development.ts';
import {completeTacticalEffect} from '../src/ai/technology-choices.ts';
import {scoringConversionAdvice,scoringConversionHint} from '../src/ai/scoring-conversion.ts';
import {opportunityView} from '../src/ai/expansion-opportunities.ts';
import {effectivePlanet,previewBuildMine} from '../src/game/build-mine.ts';
import {key} from '../src/map/hex.ts';
import {createFrontier} from '../src/ai/frontier-rollout.ts';
function fixture(mode:'base'|'lost-fleet'='lost-fleet',count:2|3|4=2){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'route-opportunities'}),createPlayers((['ambas','geodens','terrans','xenos'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.action.currentPlayerId='p1';s.main.holdTurn=true;
 s.players[0].resources={ore:6,credits:15,knowledge:8,qic:12,vp:20};s.players[0].power.bowls=[6,0,6];
 s.players[0].research.gaiaProject=0;s.players[0].gaiaformers.available=0;
 s.round.selectedBoosters.p1='base-02';
 if(mode==='lost-fleet'){s.main.explored.p1=['tfmars','eclipse'];s.main.shipSlots.tfmars=['p1'];s.main.shipSlots.eclipse=['p1'];}
 return s;
}
const request=(s:GameState,a:Record<string,unknown>)=>({...a,playerId:'p1',turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: research compares real terraforming discounts and newly funded Gaia routes`,()=>{
 const s=fixture(mode,count);s.players[0].research.terraforming=1;s.players[0].resources.ore=3;
 s.main.used=PUBLIC_SPACES.filter(x=>x.effect==='terraform').map(x=>x.id);
 const original=structuredClone(s),a=request(s,{type:'RESEARCH',track:'terraforming'}),done=completeTacticalEffect(s,'p1',a)!;
 assert.ok(done);assert.equal(done.state.players[0].research.terraforming,2);assert.ok(done.reasons.researchExpansion>0);
 assert.ok('expansionOptions' in done.reasons);
 const gaia=request(s,{type:'RESEARCH',track:'gaiaProject'}),g=completeTacticalEffect(s,'p1',gaia)!;
 assert.ok(g.reasons.researchExpansion>0);assert.equal(g.state.players[0].gaiaformers.available,1);
 assert.equal(scoringConversionAdvice(s,'p1',gaia,executeGameAction(s,gaia)).reasons.researchExpansion,g.reasons.researchExpansion);
 assert.deepEqual(s,original);
});
test('terraforming level one prepares a funded discount, but no invented level or colony',()=>{
 const s=fixture('base');s.players[0].research.terraforming=0;s.players[0].resources.ore=1;s.main.used=PUBLIC_SPACES.map(x=>x.id);
 const a=request(s,{type:'RESEARCH',track:'terraforming'}),n=executeGameAction(s,a);
 assert.equal(n.players[0].research.terraforming,1);assert.equal(n.players[0].resources.ore,3);assert.ok(terraformStagingValue(n,'p1')>0);assert.equal(n.structures.length,s.structures.length);
 const empty=structuredClone(n);empty.players[0].supply.mine=0;assert.equal(terraformStagingValue(empty,'p1'),0);
 const late=structuredClone(n);late.round.number=6;assert.equal(terraformStagingValue(late,'p1'),0);
});
for(const source of ['tfmars-gaia','booster-gaia'] as const)test(`${source}: a paid Gaia mine recovers the former before a free asteroid mine`,()=>{
 const s=fixture();s.players[0].research.gaiaProject=1;s.players[0].gaiaformers.available=1;
 if(source==='booster-gaia'){s.main.explored.p1=['eclipse'];s.round.selectedBoosters.p1='lost-fleet-04';}
 const original=structuredClone(s),plan=instantFleetExpansion(s,'p1');assert.ok(plan);assert.ok(plan.asteroid);assert.equal('id' in plan.actions[0]&&plan.actions[0].id,source);
 assert.equal(plan.state.structures.length,s.structures.length+2);
 assert.equal(plan.state.players[0].resources.ore,s.players[0].resources.ore-1);
 assert.equal(plan.state.players[0].resources.credits,s.players[0].resources.credits-2);
 assert.equal(plan.state.players[0].gaiaformers.available,0);assert.equal(plan.state.players[0].gaiaformers.discarded,1);
 assert.equal(plan.state.players[0].power.bowls[2],s.players[0].power.bowls[2]-(source==='tfmars-gaia'?2:0));
 assert.equal(plan.state.players[0].gaiaPower,s.players[0].gaiaPower);
 // Replay with actual intervening turns, opponent responses and pass. No forecast
 // view is applied to this game; the engine decides when the next own turn starts.
 let live=s;
 for(const planned of plan.actions){
  for(let i=0;i<60&&(live.main.postAction&&!live.main.pending.length||live.action.pendingPower.length||live.action.currentPlayerId!=='p1');i++){
   const legal=getLegalGameActions(live),a=legal.find(a=>a.type==='END_TURN')??legal.find(a=>a.type==='RESOLVE_POWER'&&!a.accept)??legal.find(a=>a.type==='PASS')??legal[0];assert.ok(a);live=executeGameAction(live,a);
  }
  const a={...planned,turn:live.action.turn,revision:live.main.revision};assert.ok(previewGameAction(live,a).legal);live=executeGameAction(live,a);
 }
 assert.equal(live.round.number,1);assert.equal(live.structures.length,s.structures.length+2);assert.equal(live.players[0].gaiaformers.discarded,1);
 assert.deepEqual(s,original);
});
test('fleet conversion and its chosen target retain the subsequent paid construction value',()=>{
 const s=fixture();s.players[0].research.gaiaProject=1;s.players[0].gaiaformers.available=1;
 const a=request(s,{type:'PUBLIC_ACTION',id:'tfmars-gaia'}),done=completeTacticalEffect(s,'p1',a)!;assert.ok(done);
 assert.ok(done.reasons.gaiaFollowup>0);assert.ok(done.actions.some(x=>x.type==='CHOOSE_GAIA'));assert.equal(done.state.structures.length,s.structures.length);
 const target=done.actions.find(x=>x.type==='CHOOSE_GAIA')!;assert.ok(target.type==='CHOOSE_GAIA');
 assert.ok(recoveredFormerPlan(done.state,'p1',target.position));assert.equal(scoringConversionHint(s,'p1',a),done.score);
 const mine=request(opportunityView(done.state,'p1'),{type:'BUILD_MINE',position:target.position}),built=executeGameAction(opportunityView(done.state,'p1'),mine);
 assert.ok(expansionDevelopmentReasons(done.state,'p1',built).gaiaFollowup<0,'consuming the planned reward cannot pay it twice');
});
test('Eclipse builds for six credits without a former; extra range QIC remains payable',()=>{
 const s=fixture(),a=request(s,{type:'PUBLIC_ACTION',id:'eclipse-asteroid'}),done=completeTacticalEffect(s,'p1',a)!;assert.ok(done);
 assert.equal(done.state.players[0].resources.credits,s.players[0].resources.credits-6);assert.equal(done.state.players[0].resources.ore,s.players[0].resources.ore);
 assert.equal(done.state.players[0].gaiaformers.discarded,0);assert.equal(done.state.structures.length,s.structures.length+1);
 const chosen=done.actions.find(x=>x.type==='CHOOSE_MINE');assert.ok(chosen?.type==='CHOOSE_MINE'&&chosen.position);assert.equal(effectivePlanet(s,chosen.position),'asteroid');
 assert.equal(scoringConversionAdvice(s,'p1',a,executeGameAction(s,a)).score,done.score);
});
test('used/inaccessible fleets, no former, no mine, no paid mine budget or occupied targets do not invent a chain',()=>{
 for(const kind of ['used','access','former','mine','ore','credits','targets'] as const){
  const s=fixture();s.players[0].research.gaiaProject=1;s.players[0].gaiaformers.available=1;
  if(kind==='used')s.main.used.push('tfmars-gaia');if(kind==='access')s.main.explored.p1=[];
  if(kind==='former')s.players[0].gaiaformers.available=0;if(kind==='mine')s.players[0].supply.mine=0;
  if(kind==='ore')s.players[0].resources.ore=0;if(kind==='credits')s.players[0].resources.credits=1;
  if(kind==='targets')s.planetOverrides.push(...getCells(s.map).filter(c=>c.planet==='transdim').map(c=>({position:{q:c.q,r:c.r},planet:'gaia' as const})));
  assert.equal(instantFleetExpansion(s,'p1'),undefined,kind);
 }
});
test('a recovered former cannot pay two asteroid costs, and no unfunded research expansion bonus',()=>{
 const s=fixture();s.players[0].research.gaiaProject=1;s.players[0].gaiaformers.available=1;
 const plan=instantFleetExpansion(s,'p1')!;assert.ok(plan?.asteroid);
 const v=opportunityView(plan.state,'p1'),target=getCells(s.map).find(c=>c.planet==='asteroid'&&!v.structures.some(x=>key(x.position)===key(c)))!;assert.ok(target);
 assert.equal(previewBuildMine(v,{type:'BUILD_MINE',playerId:'p1',turn:v.action.turn,position:target}).legal,false);
 const empty=fixture();empty.players[0].supply.mine=0;const a=request(empty,{type:'RESEARCH',track:'gaiaProject'}),n=executeGameAction(empty,a);
 assert.equal(expansionDevelopmentReasons(empty,'p1',n).researchExpansion,0);assert.equal(gaiaFollowupValue(n,'p1'),0);
});
test('frontier conversion selects the same funded colony continuation as tactical comparison',()=>{
 const s=fixture();s.players[0].research.gaiaProject=1;s.players[0].gaiaformers.available=1;
 const pending=executeGameAction(s,request(s,{type:'PUBLIC_ACTION',id:'tfmars-gaia'}));
 const candidates=getLegalGameActions(pending).filter(a=>a.type==='CHOOSE_GAIA');assert.ok(candidates.length>2);
 const best=Math.max(...candidates.map(a=>completeTacticalEffect(pending,'p1',a)!.score));
 const cursor=createFrontier(pending,'p1',2,()=>0,1),deadline=Date.now()+10000;let result=cursor.snapshot();
 while(!result.done&&Date.now()<deadline)result=cursor.resume(deadline);
 assert.ok(result.done);const chosen=result.actions[0] as GameAction;assert.equal(chosen.type,'CHOOSE_GAIA');
 assert.equal(completeTacticalEffect(pending,'p1',chosen)!.score,best);
});
test('the chain reserves real remaining mines and does not require permanent former disposal',()=>{
 const s=fixture();s.players[0].research.gaiaProject=1;s.players[0].gaiaformers.available=1;
 const full=instantFleetExpansion(s,'p1')!;assert.ok(full);
 const pending=executeGameAction(s,full.actions[0]),converted=executeGameAction(pending,full.actions[1]);
 const target=full.actions[1];assert.ok(target.type==='CHOOSE_GAIA');converted.players[0].supply.mine=1;
 const plan=recoveredFormerPlan(converted,'p1',target.position);assert.ok(plan);assert.equal(plan.asteroid,false);assert.equal(plan.state.players[0].gaiaformers.available,1);
 const late=structuredClone(s);late.round.number=6;
 assert.equal(expansionDevelopmentReasons(s,'p1',s).researchExpansion,0);
 assert.equal(terraformStagingValue(late,'p1'),0);
});
