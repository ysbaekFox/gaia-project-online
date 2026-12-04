import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement,type GameState} from '../src/game/setup.ts';
import {generateMap} from '../src/map/state.ts';import {createPlayers} from '../src/game/factions.ts';
import {finishRoundOne} from './round-helpers.ts';
import {executeGameAction,previewGameAction,type GameAction} from '../src/game/actions.ts';
import {getLegalMainActions} from '../src/game/main-actions.ts';
import {technologyChoice,chargeTechnologyValue,completeTacticalEffect} from '../src/ai/technology-choices.ts';
import {chargeUse,powerActionUseReasons,publicUseOptions} from '../src/ai/power-action-use.ts';
import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
import {completeDeadlineCommand} from '../src/ai/deadline-decision.ts';
import {createFrontier} from '../src/ai/frontier-rollout.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {expansionRoutes} from '../src/ai/expansion-opportunities.ts';
import {navigationPlan} from '../src/ai/navigation-strategy.ts';
const fixture=(name:string)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-technology-use/${name}.json`,import.meta.url),'utf8')) as {state:GameState;selected:GameAction};
const request=(s:GameState,type:'CHOOSE_TECH',id:string):Extract<GameAction,{type:'CHOOSE_TECH'}>=>({type,id,playerId:s.action.currentPlayerId,turn:s.action.turn,revision:s.main.revision});
const replay=(s:GameState,actions:GameAction[])=>{let n=s;for(const a of actions){assert.ok(previewGameAction(n,a).legal);n=executeGameAction(n,a);n.history=[];}return n;};

for(const id of ['p1','p2','p4'])test(`actual ${id} technology decision compares income plus chosen track against charge4`,()=>{
 const {state:s}=fixture(`${id}-technology`),original=structuredClone(s),charge=technologyChoice(s,id,request(s,'CHOOSE_TECH','charge4'))!;
 const income=technologyChoice(s,id,request(s,'CHOOSE_TECH','income-ore-power'))!;
 assert.ok(income.score>charge.score);assert.ok(chargeTechnologyValue(s,id)<18.5);assert.equal(income.tracks.length,1);
 assert.ok(income.actions.some(a=>a.type==='CHOOSE_RESEARCH'&&a.track===income.tracks[0]));
 // Compare the free Gaia alternative explicitly; do not require a frozen winner
 // when resource/QIC/federation terms are restored to the joint evaluation.
 if(id==='p4'){
  const pending=executeGameAction(s,{...request(s,'CHOOSE_TECH','income-ore-power'),holdTurn:true});
  const gaia=completeTacticalEffect(pending,id,{type:'CHOOSE_RESEARCH',playerId:id,turn:pending.action.turn,revision:pending.main.revision,track:'gaiaProject'})!;
  assert.ok(gaia.reasons.researchExpansion>0);assert.ok(expansionRoutes(gaia.state,id).some(r=>r.kind==='asteroid-former'&&r.funded));
 }
 assert.deepEqual(replay(s,income.actions),income.state);assert.deepEqual(s,original);
});
test('fixed-track technology cannot borrow another track; changing the slot changes the evaluated reward',()=>{
 const {state:s}=fixture('p4-technology'),a=request(s,'CHOOSE_TECH','charge4');
 const nav=technologyChoice(s,'p4',a)!;assert.deepEqual(nav.tracks,['navigation']);assert.equal(nav.actions.filter(a=>a.type==='CHOOSE_RESEARCH').length,0);
 const changed=structuredClone(s);changed.main.technologySlots.find(x=>x.id==='charge4')!.track='science';
 const science=technologyChoice(changed,'p4',a)!;assert.deepEqual(science.tracks,['science']);assert.notEqual(science.score,nav.score);
 assert.equal(science.state.players[3].research.navigation,s.players[3].research.navigation);
 assert.deepEqual(replay(changed,science.actions),science.state);
});
test('unavailable top-level advancement grants no invented research or green token',()=>{
 const {state:s}=fixture('p4-technology');s.players[3].research.navigation=4;s.main.federationTokens.p4=[];
 const c=technologyChoice(s,'p4',request(s,'CHOOSE_TECH','charge4'))!;
 assert.deepEqual(c.tracks,[]);assert.equal(c.reasons.research,0);assert.equal(c.state.players[3].research.navigation,4);assert.deepEqual(c.state.main.federationTokens.p4,[]);
});
test('acquiring +1 range can fund a different research plan instead of scoring the old navigation gap twice',()=>{
 const {state:s}=fixture('p2-technology'),c=technologyChoice(s,'p2',request(s,'CHOOSE_TECH','lf-range'))!;
 assert.ok(c.reasons.rangeTechnology>0);assert.ok(navigationPlan(s,'p2').gap>0);assert.equal(navigationPlan(c.state,'p2').gap,0);assert.equal(c.tracks.length,1);
 assert.deepEqual(replay(s,c.actions),c.state);
 const pending=executeGameAction(s,{...request(s,'CHOOSE_TECH','lf-range'),holdTurn:true});
 const gaia=completeTacticalEffect(pending,'p2',{type:'CHOOSE_RESEARCH',playerId:'p2',turn:pending.action.turn,revision:pending.main.revision,track:'gaiaProject'})!;
 assert.equal(gaia.reasons.researchExpansion,0,'range from the tile must not become a second Gaia research bonus');
});
test('advanced target availability changes the value of the same automatic track advance',()=>{
 const {state:s}=fixture('p4-technology');s.players[3].research.artificialIntelligence=3;
 s.main.federationTokens.p4=[{id:'ore',green:true,source:'synthetic-test'}];s.main.technologies.p4.push({id:'ore-qic',covered:false});
 const a=request(s,'CHOOSE_TECH','income-credits-knowledge'),available=technologyChoice(s,'p4',a)!;
 const taken=structuredClone(s);taken.main.technologySlots.find(x=>x.id==='pass-labs')!.remaining=0;
 const gone=technologyChoice(taken,'p4',a)!;
 assert.deepEqual(available.tracks,['artificialIntelligence']);assert.ok(available.reasons.research>gone.reasons.research);assert.ok(available.score>gone.score);
});
test('advanced acquisition pays its token and cover before evaluating optional level-five research',()=>{
 const {state:s}=fixture('p4-technology');s.players[3].research.artificialIntelligence=4;s.players[3].research.science=4;
 s.main.federationTokens.p4=[{id:'ore',green:true,source:'synthetic-test'}];s.main.technologies.p4.push({id:'charge4',covered:false});
 const a:GameAction={...request(s,'CHOOSE_TECH','pass-labs'),type:'CHOOSE_TECH',id:'pass-labs',cover:'charge4'};
 const c=technologyChoice(s,'p4',a)!;assert.ok(c);assert.ok(c.state.main.technologies.p4.find(x=>x.id==='charge4')!.covered);
 assert.equal(c.state.main.federationTokens.p4[0].green,false);assert.equal(c.state.players[3].research.science,4);assert.equal(c.state.players[3].research.artificialIntelligence,4);
 assert.ok(c.actions.some(a=>a.type==='CHOOSE_RESEARCH'));assert.deepEqual(replay(s,c.actions),c.state);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: every legal technology comparison completes through the shared engine`,()=>{
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'technology-choice-modes'}),createPlayers((['terrans','geodens','taklons','xenos'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.main.pending=[{kind:'technology',playerId:'p1'}];s.main.holdTurn=true;s.action.currentPlayerId='p1';
 const original=structuredClone(s),actions=getLegalMainActions(s,'p1');assert.ok(actions.length>=9);
 for(const a of actions){const c=technologyChoice(s,'p1',a)!;assert.ok(c,JSON.stringify(a));assert.equal(c.state.main.pending.length,0);assert.deepEqual(replay(s,c.actions),c.state);}
 assert.deepEqual(s,original);
});
test('charge valuation uses actual bowls, used marker and remaining rounds',()=>{
 const {state:s}=fixture('p4-technology');s.players[3].power={bowls:[0,5,0],brainstone:null};
 const ready=chargeTechnologyValue(s,'p4');const full=structuredClone(s);full.players[3].power.bowls=[0,0,5];assert.ok(chargeTechnologyValue(full,'p4')<ready);
 const used=structuredClone(s);used.main.used.push('p4:charge4');assert.ok(chargeTechnologyValue(used,'p4')<ready);
 const empty=structuredClone(s);empty.players[3].power.bowls=[0,0,0];assert.equal(chargeTechnologyValue(empty,'p4'),0);
 full.round.number=6;assert.equal(chargeTechnologyValue(full,'p4'),0);s.round.number=6;assert.ok(chargeTechnologyValue(s,'p4')>0);
});
test('charging remains selectable when late-game charge is usable and income has no future payment',()=>{
 const {state:s}=fixture('p4-technology');s.round.number=6;s.players[3].power.bowls=[0,5,0];
 const charge=technologyChoice(s,'p4',request(s,'CHOOSE_TECH','charge4'))!,income=technologyChoice(s,'p4',request(s,'CHOOSE_TECH','income-ore-power'))!;
 assert.ok(charge.score>income.score);assert.ok(charge.reasons.technologyEconomy>0);assert.equal(charge.reasons.technology,0);assert.equal(income.reasons.technologyEconomy,0);assert.equal(income.reasons.technology,0);
});
test('actual pre-pass charge opens a legal fleet use, without spending a second main action in the real state',()=>{
 const {state:s,selected:pass}=fixture('ambas-before-pass'),original=structuredClone(s),use=chargeUse(s,'p4');
 assert.ok(use.gain>0);assert.ok(use.value>0);assert.ok(use.nextAction);
 assert.deepEqual(powerActionUseReasons(s,'p4',pass),{});
 const a:GameAction={type:'SPECIAL_ACTION',id:'charge4',playerId:'p4',turn:s.action.turn,revision:s.main.revision,holdTurn:true};
 const done=completeTacticalEffect(s,'p4',a)!;
 assert.ok(done.state.main.postAction);assert.deepEqual(done.state.players[3].power.bowls,[0,1,4]);
 assert.ok(!previewGameAction(done.state,{type:'PUBLIC_ACTION',id:use.nextAction!,playerId:'p4',turn:done.state.action.turn,revision:done.state.main.revision}).legal);
 const future={...done.state,action:{...done.state.action,currentPlayerId:'p4',pendingPower:[]},main:{...done.state.main,postAction:false}};
 assert.ok(publicUseOptions(future,'p4').some(a=>a.id===use.nextAction));
 assert.ok(publicUseOptions(future,'p4').some(a=>a.id==='rebellion-upgrade'),'fleet alternative is retained even if another public action ranks first');
 assert.ok(scoringConversionAdvice(s,'p4',a,done.state).score>scoringConversionAdvice(s,'p4',pass,executeGameAction(s,pass)).score);
 assert.deepEqual(s,original);
});
test('used or covered charging does not create an imaginary preparation',()=>{
 const {state:s}=fixture('ambas-before-pass');s.main.used.push('p4:charge4');assert.equal(chargeUse(s,'p4').value,0);
 const {state:covered}=fixture('ambas-before-pass');covered.main.technologies.p4.find(x=>x.id==='charge4')!.covered=true;assert.equal(chargeUse(covered,'p4').value,0);
 const {state:full}=fixture('ambas-before-pass');full.players[3].power.bowls=[0,0,5];assert.equal(chargeUse(full,'p4').value,0);
});
test('public-use estimates preserve used spaces, fleet access, and actual payment',()=>{
 const {state:s}=fixture('ambas-before-pass');s.players[3].power.bowls=[0,0,6];
 s.main.used=s.main.used.filter(x=>x!=='rebellion-upgrade');const options=publicUseOptions(s,'p4');assert.ok(options.some(x=>x.id==='rebellion-upgrade'));
 const used=structuredClone(s);used.main.used.push('rebellion-upgrade');assert.ok(!publicUseOptions(used,'p4').some(x=>x.id==='rebellion-upgrade'));
 const noAccess=structuredClone(s);noAccess.main.explored.p4=[];assert.ok(!publicUseOptions(noAccess,'p4').some(x=>x.id.startsWith('rebellion')));
 const noPower=structuredClone(s);noPower.players[3].power.bowls=[6,0,0];assert.ok(!publicUseOptions(noPower,'p4').some(x=>x.id==='rebellion-upgrade'));
});
test('deadline completion uses the same tile and track comparison and remains replayable',()=>{
 const {state:s}=fixture('p4-technology'),command=completeDeadlineCommand(s,[],true);
 assert.equal(command.kind,'draft');if(command.kind!=='draft')return;
 assert.equal(command.actions[0].type,'CHOOSE_TECH');assert.equal((command.actions[0] as {id:string}).id,'income-ore-power');
 const expected=technologyChoice(s,'p4',request(s,'CHOOSE_TECH','income-ore-power'))!;
 assert.deepEqual(command.actions.filter(a=>a.type==='CHOOSE_RESEARCH').map(a=>a.track),expected.tracks);assert.equal(replay(s,command.actions).main.pending.length,0);
});
test('frontier uses the actual charge before passing the observed opening',()=>{
 const {state:s}=fixture('ambas-before-pass'),cursor=createFrontier(s,'p4',2,()=>0,1),deadline=Date.now()+10000;
 let result=cursor.snapshot();while(!result.done&&Date.now()<deadline)result=cursor.resume(deadline);
 assert.ok(result.done);assert.equal(result.actions[0].type,'SPECIAL_ACTION');assert.equal((result.actions[0] as {id:string}).id,'charge4');
 assert.deepEqual(replay(s,result.actions as GameAction[]),result.state);
});
test('a short technology search compares every retained tile before deep future play',async()=>{
 const {state:s}=fixture('p4-technology'),count=getLegalMainActions(s,'p4').length;
 const d=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'choice-survey',timeoutMs:15000,maxCandidates:80,search:{...defaultSearch(),strategyVersion:'expert-strategy-v26',iterations:count,depth:6,branching:16,rollout:0}});
 const root=d.analysis.search!.roots[0];assert.equal(root.visits.filter(v=>v.visits>0).length,count);assert.ok(d.analysis.search!.choiceComparisons!>=count);
 assert.equal(root.horizonCoverage?.sampleCount,0); // shallow is not a claimed R+1 result
 assert.ok(root.visits.every(v=>v.guidance?.reasons.research!==undefined));
 assert.equal(d.command.kind,'draft');if(d.command.kind==='draft')assert.equal(replay(s,d.command.actions).main.pending.length,0);
});
