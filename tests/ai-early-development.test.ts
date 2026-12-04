import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers,type FactionId} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {distance} from '../src/map/layouts.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import {finishRoundOne} from './round-helpers.ts';
import {earlyDevelopmentAdvice,earlyDevelopmentHint,technologyCompletion,instantGaiaExpansion,developmentBoosterPreference} from '../src/ai/early-development-strategy.ts';
import {powerCirculationAdvice} from '../src/ai/power-circulation-strategy.ts';
import {completedEffect} from '../src/ai/activation-strategy.ts';
import {boosterPreference} from '../src/ai/expert-strategy.ts';
import {planningEstimate,EARLY_DEVELOPMENT_STRATEGY} from '../src/ai/planning-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
function fixture(count:2|3|4=4,mode:'base'|'lost-fleet'='lost-fleet',first:FactionId='ambas'){
 const map=generateMap({rulesMode:mode,playerCount:count,seed:'public-priority'}),asteroids=getCells(map).filter(c=>c.planet==='asteroid');
 let s=createInitialGame(map,createPlayers(([first,first==='xenos'?'ambas':'xenos','terrans','nevlas'] as const).slice(0,count)),'p1');
 while(currentStep(s)){const step=currentStep(s)!,cells=legalInitialCells(s);if(step.ownerId==='p1')cells.sort((a,b)=>Math.min(...asteroids.map(c=>distance(a,c)))-Math.min(...asteroids.map(c=>distance(b,c))));s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:cells[0]});}
 s=finishRoundOne(s);s.main.roundScoring=Array(6).fill('research');s.main.finalScoring=['satellites','distance'];s.main.artifacts=[];
 for(const p of s.players){p.resources={ore:0,credits:12,knowledge:0,qic:1,vp:20};p.power.bowls=[8,2,0];}
 const upgraded=s.structures.find(x=>x.ownerId==='p1')!;upgraded.type='tradingStation';s.players[0].supply.mine++;s.players[0].supply.tradingStation--;
 s.players[0].research.navigation=2;if(mode==='lost-fleet'){s.main.explored.p1=['eclipse','twilight'];s.main.shipSlots.eclipse=['p1'];s.main.shipSlots.twilight=['p1'];}
 return s;
}


const request=(s:GameState,a:Record<string,unknown>):GameAction=>({...a,playerId:'p1',turn:s.action.turn,revision:s.main.revision} as GameAction);
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: a laboratory is valued through technology and research completion`,()=>{
 const s=fixture(count,mode);s.players[0].resources={ore:3,credits:5,knowledge:0,qic:0,vp:20};const original=structuredClone(s);
 const a=getLegalGameActions(s).find(a=>a.type==='UPGRADE'&&a.to==='researchLab')!;assert.ok(a);
 const pending=executeGameAction(s,{...a,holdTurn:true}),done=completedEffect(pending,'p1')!;
 const fresh=earlyDevelopmentAdvice(s,'p1',a,pending),old=powerCirculationAdvice(s,'p1',a,pending);
 assert.ok(fresh.reasons.technologyCompletion>0);assert.equal(fresh.reasons.technologyCompletion,planningEstimate(done,'p1')-planningEstimate(pending,'p1'));assert.ok(fresh.score>old.score);
 const pass=getLegalGameActions(s).find(a=>a.type==='PASS')!,passed=executeGameAction(s,pass),pd=earlyDevelopmentAdvice(s,'p1',pass,passed);
 assert.ok(pd.reasons.forgoneDevelopment<0);assert.ok(fresh.score>pd.score);assert.deepEqual(s,original);
});
test('unaffordable or exhausted labs do not create a fictitious pass penalty',()=>{
 for(const kind of ['ore','credits','supply']){
  const s=fixture(2,'base');s.players[0].resources.ore=3;s.players[0].resources.credits=5;
  if(kind==='ore')s.players[0].resources.ore=2;if(kind==='credits')s.players[0].resources.credits=4;if(kind==='supply')s.players[0].supply.researchLab=0;
  const a=getLegalGameActions(s).find(a=>a.type==='PASS')!,n=executeGameAction(s,a);assert.equal(earlyDevelopmentAdvice(s,'p1',a,n).reasons.forgoneDevelopment||0,0);
 }
});
function gaiaFixture(){const s=fixture(2);s.round.selectedBoosters.p1='lost-fleet-04';s.players[0].resources={ore:6,credits:15,knowledge:4,qic:2,vp:20};s.players[0].research.gaiaProject=0;s.players[0].gaiaformers.available=0;return s;}
test('instant Gaia booster plans actual research, paid mine and former recovery',()=>{
 const s=gaiaFixture(),original=structuredClone(s),p=instantGaiaExpansion(s,'p1');assert.ok(p);assert.ok(p.preparation);assert.ok(p.first);assert.ok(p.state.structures.length>s.structures.length);
 assert.ok(p.state.players[0].research.gaiaProject>0);assert.ok(p.state.players[0].resources.ore<s.players[0].resources.ore);assert.ok(p.state.players[0].resources.credits<s.players[0].resources.credits);
 assert.deepEqual(s,original);console.log(JSON.stringify({gaiaFirst:p.first,asteroid:!!p.asteroid,premium:p.premium}));
});
test('lab technology can prepare the former even without four knowledge',()=>{
 const s=gaiaFixture();s.players[0].resources.knowledge=0;const p=instantGaiaExpansion(s,'p1');assert.ok(p);assert.ok(p.first?.type==='UPGRADE');assert.ok(p.state.main.technologies.p1.length>0);assert.ok(p.state.players[0].research.gaiaProject>0);
});
test('booster selection sees scheduled first income, but no invented future lab income',()=>{
 const s=gaiaFixture();s.round.phase='booster-selection';s.round.incomeApplied=false;s.players[0].resources={ore:3,credits:4,knowledge:3,qic:1,vp:20};
 const fresh=developmentBoosterPreference(s,'p1','lost-fleet-04'),old=boosterPreference(s,'p1','lost-fleet-04');assert.ok(fresh>old+10,`${fresh} > ${old}`);
 const empty=gaiaFixture();empty.players[0].resources={ore:0,credits:0,knowledge:0,qic:0,vp:20};empty.players[0].supply.researchLab=0;
 assert.equal(instantGaiaExpansion(empty,'p1'),undefined);assert.ok(developmentBoosterPreference(empty,'p1','lost-fleet-04')<fresh);
});
test('used action, absent planets or unavailable mines remove the conditional Gaia premium',()=>{
 for(const kind of ['used','planets','mines']){
  const s=gaiaFixture();if(kind==='used')s.main.used.push('p1:booster-gaia');
  if(kind==='planets')s.planetOverrides.push(...getCells(s.map).filter(c=>c.planet==='transdim').map(c=>({position:{q:c.q,r:c.r},planet:'gaia' as const})));
  if(kind==='mines')s.players[0].supply.mine=0;
  assert.equal(instantGaiaExpansion(s,'p1'),undefined,kind);
 }
});
test('Gaia research advances gain purpose only with a usable owned booster',()=>{
 const s=gaiaFixture(),a=request(s,{type:'RESEARCH',track:'gaiaProject'}),n=executeGameAction(s,{...a,holdTurn:true});assert.ok(earlyDevelopmentAdvice(s,'p1',a,n).reasons.gaiaDevelopment>0);
 const no=structuredClone(s);no.round.selectedBoosters.p1='base-02';const nn=executeGameAction(no,{...a,holdTurn:true});assert.equal(earlyDevelopmentAdvice(no,'p1',a,nn).reasons.gaiaDevelopment,undefined);
});
test('real V9 MCTS upgrades a ready trading station and completes the technology choice',async()=>{
 const s=fixture(2,'base');s.players[0].resources={ore:3,credits:5,knowledge:0,qic:0,vp:20};
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'finish-lab',maxCandidates:24,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:EARLY_DEVELOPMENT_STRATEGY,iterations:8,depth:1,branching:8,rollout:0}});
 const actions=r.command.kind==='draft'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];
 assert.ok(actions[0]?.type==='UPGRADE'&&actions[0].to==='researchLab',JSON.stringify(actions));assert.ok(actions.some(a=>a.type==='CHOOSE_TECH'));
 let next=s;for(const a of actions)next=executeGameAction(next,a);assert.ok(next.main.technologies.p1.length>0);assert.equal(next.main.pending.length,0);
});

test('instant conversion itself keeps the former on the planet; the mine pays and recovers it',()=>{
 const s=gaiaFixture();s.players[0].research.gaiaProject=1;s.players[0].gaiaformers.available=1;
 const initial=s.players[0].resources,tokenCount=s.players[0].power.bowls.reduce((a,b)=>a+b,0);
 const pending=executeGameAction(s,{...request(s,{type:'SPECIAL_ACTION',id:'booster-gaia'}),holdTurn:true});
 const choices=getLegalGameActions(pending).filter(a=>a.type==='CHOOSE_GAIA');assert.ok(choices.length);
 let found=false;
 for(const a of choices){const next=executeGameAction(pending,a),advice=earlyDevelopmentAdvice(pending,'p1',a,next);if(!advice.reasons.gaiaDevelopment)continue;
  assert.equal(next.players[0].gaiaformers.available,0);assert.equal(next.players[0].resources.ore,initial.ore);assert.equal(next.players[0].power.bowls.reduce((a,b)=>a+b,0),tokenCount);assert.equal(next.gaiaformersOnBoard.length,1);found=true;break;}
 assert.ok(found);
});
test('real V9 search selects an immediately usable Gaia booster action and a legal target',async()=>{
 const s=gaiaFixture();s.players[0].research.gaiaProject=1;s.players[0].gaiaformers.available=1;s.players[0].resources.knowledge=0;
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'use-instant-gaia',maxCandidates:24,timeoutMs:20000,search:{...defaultSearch(),strategyVersion:EARLY_DEVELOPMENT_STRATEGY,iterations:24,depth:1,branching:8,rollout:0}});
 const actions=r.command.kind==='draft'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];
 console.log(JSON.stringify({gaiaSearch:r.analysis.search?.roots[0].visits.map(v=>({action:v.action,visits:v.visits,prior:v.prior,mean:v.mean}))}));
 assert.ok(actions[0]?.type==='SPECIAL_ACTION'&&actions[0].id==='booster-gaia',JSON.stringify(actions));assert.ok(actions.some(a=>a.type==='CHOOSE_GAIA'));
 let next=s;for(const a of actions)next=executeGameAction(next,a);assert.equal(next.main.pending.length,0);assert.equal(next.gaiaformersOnBoard.length,1);assert.equal(next.players[0].gaiaformers.available,0);
});
