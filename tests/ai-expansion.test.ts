import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createInitialGame,applyInitialPlacement,currentStep,legalInitialCells} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {finishRoundOne} from './round-helpers.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import {previewBuildMine} from '../src/game/build-mine.ts';
import {quoteGaiaProject} from '../src/game/main-actions.ts';
import {expansionRoutes,expansionPortfolio,expansionPotential,shipOpportunities,opportunityView} from '../src/ai/expansion-opportunities.ts';
import {freeTerraformPriority,expansionAdvice,expansionPlacementEvaluation} from '../src/ai/expansion-strategy.ts';
import {EXPANSION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {distance} from '../src/map/layouts.ts';
import {key} from '../src/map/hex.ts';
function fixture(mode:'base'|'lost-fleet'='lost-fleet',count:2|3|4=4){
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'route-opportunities'}),createPlayers(['terrans','geodens','taklons','xenos'].slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);const p=s.players[0];p.resources={ore:10,credits:20,knowledge:8,qic:8,vp:20};p.power.bowls=[6,0,6];return s;
}
const request=(s:GameState,a:Record<string,unknown>):GameAction=>({...a,playerId:'p1',turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: direct opportunity costs agree with real legal builds and never mutate state`,()=>{
 const s=fixture(mode,count),copy=structuredClone(s),v=opportunityView(s,'p1');
 const routes=expansionRoutes(s,'p1').filter(r=>['direct','asteroid-former'].includes(r.kind)&&r.funded);
 assert.ok(routes.length);
 for(const r of routes){const a=request(v,{type:'BUILD_MINE',position:r.position}),q=previewBuildMine(v,a as any);assert.ok(q.legal);assert.deepEqual(r.cost,q.cost.total);assert.ok(previewGameAction(v,a).legal);const n=executeGameAction(v,a);assert.equal(n.players[0].resources.qic,s.players[0].resources.qic-r.cost.qic!);}
 assert.equal(new Set(expansionPortfolio(s,'p1').map(r=>key(r.position))).size,expansionPortfolio(s,'p1').length);assert.deepEqual(s,copy);
});
test('one-step free terraform saves real ore, retains mine cost and improves early priority only for valid targets',()=>{
 const s=fixture(),r=expansionRoutes(s,'p1').find(r=>r.source==='power-terraform1'&&r.steps===1&&r.funded)!;assert.ok(r);
 assert.equal(r.savedOre,3);assert.equal(r.cost.ore,1);assert.equal(r.cost.credits,2);assert.equal(r.cost.power,3);
 const a=request(s,{type:'PUBLIC_ACTION',id:'power-terraform1'}),n=executeGameAction(s,a),build=request(n,{type:'CHOOSE_MINE',position:r.position});
 assert.ok(previewGameAction(n,build).legal);const done=executeGameAction(n,build);assert.equal(done.players[0].resources.ore,s.players[0].resources.ore-1);
 assert.ok(freeTerraformPriority(s,'p1',a)>0);assert.ok(freeTerraformPriority(n,'p1',build,done)>0);
 const advanced=structuredClone(s);advanced.players[0].research.terraforming=3;assert.ok(freeTerraformPriority(advanced,'p1',a)<freeTerraformPriority(s,'p1',a));
 const used=structuredClone(s);used.main.used.push('power-terraform1');assert.equal(freeTerraformPriority(used,'p1',a),0);
 const empty=structuredClone(s);empty.players[0].supply.mine=0;assert.equal(freeTerraformPriority(empty,'p1',a),0);
 const late=structuredClone(s);late.round.number=6;assert.equal(freeTerraformPriority(late,'p1',a),0);
});
test('Gaia habitation distinguishes Gleens and expansion faction QIC costs; terraforming costs track research',()=>{
 for(const [factionId,qic,ore] of [['gleens',0,2],['moweyds',1,1],['darkanians',2,1],['tinkeroids',2,1],['space-giants',2,1]] as const){
  const s=fixture(),p=s.players[0];p.factionId=factionId;s.terraforming.expensivePlanets.p1=['terra','oxide','ice'];
  const r=expansionRoutes(s,'p1').find(r=>r.kind==='direct'&&getCells(s.map).find(c=>key(c)===key(r.position))?.planet==='gaia')!;assert.ok(r);
  const quote=previewBuildMine(opportunityView(s,'p1'),request(s,{type:'BUILD_MINE',position:r.position}) as any);assert.ok(quote.legal);assert.equal(r.cost.qic,quote.cost.range.qic+qic);assert.equal(r.cost.ore,ore);
 }
});
test('Gaia project quote and actual start agree; later mine reserves its former and never double-pays QIC',()=>{
 const s=fixture(),p=s.players[0],r=expansionRoutes(s,'p1').find(r=>r.kind==='gaia-project'&&r.funded)!;assert.ok(r);
 const q=quoteGaiaProject(s,p,r.position);assert.equal(r.cost.tokens,6);assert.equal(r.cost.qic,q.qic);assert.equal(r.cost.gaiaformers,undefined);assert.equal(r.delay,1);
 const n=executeGameAction(s,request(s,{type:'GAIA_PROJECT',position:r.position}));assert.equal(n.players[0].gaiaPower,p.gaiaPower+6);
 const reserved=expansionRoutes(n,'p1').find(x=>key(x.position)===key(r.position)&&x.kind==='gaia-project')!;assert.ok(reserved);assert.equal(reserved.cost.qic,undefined);
 // Complete the actual round, income and Gaia phase via engine requests.
 let after=n;for(let i=0;i<150&&(after.round.number<2||after.round.phase!=='action'||after.action.currentPlayerId!=='p1');i++){
  const legal=getLegalGameActions(after);const a=legal.find(x=>x.type==='END_TURN')??legal.find(x=>x.type==='PASS')??legal[0];assert.ok(a);after=executeGameAction(after,a);
 }
 assert.equal(after.round.number,2);const mine=request(after,{type:'BUILD_MINE',position:r.position});const preview=previewBuildMine(after,mine as any);assert.ok(preview.legal);assert.equal(preview.cost.total.qic,0);assert.equal(preview.rewards.returnedGaiaformers,1);assert.ok(executeGameAction(after,mine));
 const last=structuredClone(s);last.round.number=6;assert.ok(!expansionRoutes(last,'p1').some(x=>x.kind==='gaia-project'));
});
test('asteroid compares permanent former loss with Eclipse six credits and explicit research/exploration requirements',()=>{
 const s=fixture();s.main.explored.p1=['eclipse'];
 const rows=expansionRoutes(s,'p1'),former=rows.find(r=>r.kind==='asteroid-former')!,eclipse=rows.find(r=>r.kind==='eclipse'&&key(r.position)===key(former.position))!;
 assert.ok(former&&eclipse);assert.equal(former.cost.gaiaformers,1);assert.equal(former.cost.ore,0);assert.equal(former.cost.credits,0);assert.equal(eclipse.cost.gaiaformers,0);assert.equal(eclipse.cost.credits,6);
 const pending=executeGameAction(s,request(s,{type:'PUBLIC_ACTION',id:'eclipse-asteroid'}));assert.ok(executeGameAction(pending,request(pending,{type:'CHOOSE_MINE',position:eclipse.position})));
 const locked=structuredClone(s);locked.main.explored.p1=[];locked.players[0].gaiaformers.available=0;locked.players[0].research.gaiaProject=0;
 const forecast=expansionRoutes(locked,'p1');assert.ok(forecast.some(r=>r.kind==='asteroid-former'&&r.requirements.includes('research:gaiaProject:1')&&r.cost.knowledge===4&&!r.funded));assert.ok(forecast.some(r=>r.kind==='eclipse'&&r.requirements.includes('explore:eclipse')&&!r.funded));
 assert.equal(locked.players[0].gaiaformers.available,0);assert.equal(locked.players[0].research.gaiaProject,0);
});
test('free terraforming booster, instantaneous Gaia, and consumed actions have distinct routes',()=>{
 const s=fixture();s.round.selectedBoosters.p1='base-04';assert.ok(expansionRoutes(s,'p1').some(r=>r.source==='booster-terraform'&&r.savedOre>0&&!r.cost.power));
 const gaia=structuredClone(s);gaia.round.selectedBoosters.p1='lost-fleet-04';gaia.round.number=6;
 const r=expansionRoutes(gaia,'p1').find(r=>r.kind==='instant-gaia')!;assert.ok(r);assert.equal(r.cost.tokens,0);assert.equal(r.delay,0);
 const used=structuredClone(gaia);used.main.used.push('p1:booster-gaia');assert.ok(!expansionRoutes(used,'p1').some(r=>r.kind==='instant-gaia'));
});
test('fleet exclusivity falls with explored rivals; no phantom ships or spare shuttles',()=>{
 const s=fixture();s.main.explored.p1=['rebellion'];
 const alone=shipOpportunities(s,'p1').find(x=>x.ship==='rebellion')!;
 const contested=structuredClone(s);contested.main.explored.p2=['rebellion'];const crowded=shipOpportunities(contested,'p1').find(x=>x.ship==='rebellion')!;
 assert.ok(crowded.pressure>alone.pressure);assert.ok(crowded.value<alone.value);
 const spent=structuredClone(s);spent.main.explored.p1=['twilight','eclipse','tfmars'];assert.ok(!shipOpportunities(spent,'p1').some(x=>x.ship==='rebellion'));
 const two=fixture('lost-fleet',2);assert.ok(!shipOpportunities(two,'p1').some(x=>x.ship==='rebellion'));assert.deepEqual(shipOpportunities(fixture('base',2),'p1'),[]);
});
test('initial placement forecasts are explicit and terminal opportunities are zero',()=>{
 const s=JSON.parse(readFileSync(new URL('./fixtures/ai-opening/bal-taks-setup.json',import.meta.url),'utf8')).state as GameState,copy=structuredClone(s),step=currentStep(s)!;
 const result=expansionPlacementEvaluation(s,step.ownerId,legalInitialCells(s)[0]);assert.ok(Number.isFinite(result.score));assert.ok(result.routes.length);assert.ok(result.ships.length);assert.deepEqual(s,copy);
 const end=fixture();end.round.phase='ended';assert.equal(expansionPotential(end,'p1'),0);
});
test('v22 root guidance includes expansion and free-step opportunities, legal engine continuation',async()=>{
 const s=fixture('base',2),original=structuredClone(s);
 const decision=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'route-check',maxCandidates:12,timeoutMs:30000,search:{...defaultSearch(),strategyVersion:EXPANSION_STRATEGY,iterations:2,depth:1,branching:6,rollout:0}});
 assert.equal(decision.analysis.search?.strategyVersion,EXPANSION_STRATEGY);assert.ok(decision.analysis.search?.roots[0].visits.some(x=>x.guidance&&'expansionOptions' in x.guidance.reasons));
 const commands=decision.command.kind==='draft'?decision.command.actions:decision.command.kind==='action'?[decision.command.action]:[];assert.ok(commands.length);
 let next=s;for(const a of commands){assert.ok(previewGameAction(next,a).legal);next=executeGameAction(next,a);}assert.deepEqual(s,original);
});
test('range and terraforming research change engine-quoted routes only at their real breakpoints',()=>{
 const s=fixture(),routes=expansionRoutes(s,'p1').filter(r=>r.kind==='direct'),higher=structuredClone(s);higher.players[0].research.navigation=2;higher.players[0].research.terraforming=3;
 const next=expansionRoutes(higher,'p1');let saved=0;
 for(const r of routes){const n=next.find(x=>x.kind==='direct'&&key(x.position)===key(r.position));if(!n)continue;assert.ok(n.cost.qic!<=r.cost.qic!);assert.ok(n.cost.ore!<=r.cost.ore!);saved+=r.cost.ore!-n.cost.ore!;}
 assert.ok(saved>0);
});
test('permanently lost Brainstone is not a hypothetical new exploration route',()=>{
 const s=fixture();s.players[0].factionId='taklons';s.players[0].power.brainstone=null;s.main.explored.p1=['twilight'];
 assert.ok(shipOpportunities(s,'p1').every(x=>x.explored));assert.ok(!expansionRoutes(s,'p1').some(x=>x.requirements.includes('explore:eclipse')));
});
