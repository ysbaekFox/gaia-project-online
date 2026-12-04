import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {finishRoundOne} from './round-helpers.ts';
import {technologyRoutes,technologyRace,routeWins,raceTime} from '../src/ai/technology-race.ts';
import {technologyRaceAdvice,technologyRaceHint} from '../src/ai/technology-race-strategy.ts';
import {navigationHint} from '../src/ai/navigation-strategy.ts';
import {TECHNOLOGY_RACE_STRATEGY} from '../src/ai/planning-strategy.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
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
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count}: paid tech plus lab advances and acquires in two turns without double-spending`,()=>{
 const s=fixture(mode,count),original=structuredClone(s);const start=performance.now(),routes=technologyRoutes(s,'p1','economy');
 assert.ok(routes.some(r=>r.turns===2&&r.actions.includes(mode==='lost-fleet'&&count===2?'RESEARCH:economy':`PUBLIC_ACTION:${mode==='base'?'qic-tech':'rebellion-tech'}`)&&r.actions.includes('UPGRADE:researchLab')&&r.actions.includes('CHOOSE_TECH:action-ore')));
 for(const r of routes)assert.ok(r.shared.filter(x=>x.id==='rebellion-tech'||x.id==='qic-tech').length<=1);
 assert.deepEqual(s,original);assert.strictEqual(technologyRoutes(s,'p1','economy'),routes);
 console.log(JSON.stringify({mode,count,routeCount:routes.length,routeMs:Math.round(performance.now()-start)}));
});
test('academy is a technology acquisition route and requires its actual resources and supply',()=>{
 const s=fixture();const x=s.structures.find(x=>x.ownerId==='p1'&&x.type==='tradingStation')!;x.type='researchLab';s.players[0].supply.tradingStation++;s.players[0].supply.researchLab--;s.players[0].research.economy=4;s.players[0].resources={ore:6,credits:6,knowledge:0,qic:0,vp:30};
 assert.ok(technologyRoutes(s,'p1','economy').some(r=>r.turns===1&&r.actions[0]==='UPGRADE:academy'));
 for(const which of ['ore','credits','supply']){const n=structuredClone(s);if(which==='supply')n.players[0].supply.academy=0;else n.players[0].resources[which as 'ore'|'credits']=5;assert.equal(technologyRoutes(n,'p1','economy').length,0,which);}
});
test('Rebellion access, used space and QIC affordability cannot be invented',()=>{
 const s=fixture();s.players[0].resources.ore=0;s.players[0].research.economy=4;
 assert.ok(technologyRoutes(s,'p1','economy').some(r=>r.turns===1));
 for(const which of ['access','used','qic']){const n=structuredClone(s);if(which==='access')n.main.explored.p1=[];if(which==='used')n.main.used.push('rebellion-tech');if(which==='qic')n.players[0].resources.qic=2;assert.equal(technologyRoutes(n,'p1','economy').length,0,which);}
});
test('turn order resolves equal acquisition timing and shared Rebellion contention',()=>{
 const s=fixture();const race=technologyRace(s,'p1','economy');
 const first=race.routes.find(r=>r.first.type==='PUBLIC_ACTION')!,late=race.routes.find(r=>r.first.type==='UPGRADE')!;
 assert.ok(first&&late);assert.ok(routeWins(s,first,race.rivals));assert.ok(!routeWins(s,late,race.rivals));
 const reverse=structuredClone(s);reverse.action.currentPlayerId='p2';
 const other=technologyRace(reverse,'p1','economy');assert.ok(!other.routes.some(r=>routeWins(reverse,r,other.rivals)));
 const passed=structuredClone(reverse);passed.main.passed=passed.players.filter(p=>p.id!=='p1').map(p=>p.id);const safe=technologyRace(passed,'p1','economy');assert.equal(safe.rivals.length,0);assert.ok(safe.routes.some(r=>routeWins(passed,r,safe.rivals)));
});
test('current pending research is free this turn, not an extra main action',()=>{
 const s=fixture();s.main.pending=[{kind:'research',playerId:'p1'}];
 const routes=technologyRoutes(s,'p1','economy');assert.ok(routes.some(r=>r.turns===1&&r.first.type==='CHOOSE_RESEARCH'&&r.first.track==='economy'));
 assert.equal(raceTime(s,'p1',1),s.players.length);assert.equal(raceTime(s,'p2',1),1);
 const n=structuredClone(s);n.main.pending=[];n.main.postAction=true;assert.equal(raceTime(n,'p1',1),n.players.length);
});
test('level four is not enough without a green token and uncovered basic tile',()=>{
 const s=fixture();s.players[0].research.economy=4;s.players[0].resources.ore=0;
 const n=structuredClone(s);n.main.federationTokens.p1=[];assert.equal(technologyRoutes(n,'p1','economy').length,0);
 const covered=structuredClone(s);covered.main.technologies.p1[0].covered=true;assert.equal(technologyRoutes(covered,'p1','economy').length,0);
 const taken=structuredClone(s);taken.main.technologySlots[0].remaining=0;assert.equal(technologyRoutes(taken,'p1','economy').length,0);
});
test('a legal federation can precede technology, but unavailable green tokens cannot',()=>{
 const s=fixture();s.main.federationTokens.p1=[];s.players[0].research.economy=4;
 // Actual map planets, joined by engine-validated satellite proposals.
 const cells=getCells(s.map).filter(c=>c.planet&&!s.structures.some(x=>x.ownerId!=='p1'&&x.position.q===c.q&&x.position.r===c.r));
 const first=cells[0],near=cells.sort((a,b)=>(Math.abs(a.q-first.q)+Math.abs(a.r-first.r))-(Math.abs(b.q-first.q)+Math.abs(b.r-first.r))).slice(0,3);
 const old=s.structures.find(x=>x.ownerId==='p1')!;s.structures=s.structures.filter(x=>x.ownerId!=='p1');
 for(let i=0;i<3;i++)s.structures.push({...old,id:`race-fed-${i}`,type:i===0?'planetaryInstitute':'tradingStation',position:{q:near[i].q,r:near[i].r}});
 s.players[0].power.bowls=[12,4,0];
 const routes=technologyRoutes(s,'p1','economy');assert.ok(routes.some(r=>r.turns===2&&r.first.type==='FORM_FEDERATION'),JSON.stringify(routes));
 const noToken=structuredClone(s);for(const id of Object.keys(noToken.main.federationSupply))noToken.main.federationSupply[id]=0;
 assert.equal(technologyRoutes(noToken,'p1','economy').length,0);
});
test('a rival already able to take one advanced tile changes research selection',()=>{
 const s=fixture();s.main.pending=[{kind:'research',playerId:'p1'}];s.players[1].research.economy=4;s.players[1].research.science=0;
 const choices=getLegalGameActions(s).filter(a=>a.type==='CHOOSE_RESEARCH');
 const econ=choices.find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='economy')!,science=choices.find(a=>a.type==='CHOOSE_RESEARCH'&&a.track==='science')!;
 assert.ok(technologyRaceHint(s,'p1',econ)<navigationHint(s,'p1',econ));
 assert.ok(technologyRaceHint(s,'p1',science)>technologyRaceHint(s,'p1',econ));
 const next=executeGameAction(s,{...econ,holdTurn:true});assert.ok(technologyRaceAdvice(s,'p1',econ,next).reasons.technologyRace<0);
});
for(const mode of ['base','lost-fleet'] as const)test(`${mode}: V5 actual search commits a legal research choice, retaining competitive reasons`,async()=>{
 const s=fixture(mode,4);s.main.pending=[{kind:'research',playerId:'p1'}];s.players[1].research.economy=4;s.players[1].research.science=0;
 const original=structuredClone(s),start=performance.now();
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'tech-race-check',maxCandidates:20,timeoutMs:15000,search:{...defaultSearch(),strategyVersion:TECHNOLOGY_RACE_STRATEGY,iterations:8,depth:1,branching:8,rollout:0}});
 const first=result.command.kind==='draft'?result.command.actions[0]:result.command.kind==='action'?result.command.action:null;
 assert.ok(first?.type==='CHOOSE_RESEARCH'&&first.track==='science',JSON.stringify(first));executeGameAction(s,first);assert.deepEqual(s,original);
 console.log(JSON.stringify({searchMs:Math.round(performance.now()-start),iterations:result.analysis.search?.iterations}));
});
test('an opponent with no funded acquisition route is not a certain winner merely at level four',()=>{
 const s=fixture();s.main.pending=[{kind:'research',playerId:'p1'}];
 for(const p of s.players.slice(1)){p.research.economy=4;p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:30};}
 const race=technologyRace(s,'p1','economy');assert.equal(race.rivals.length,0);assert.ok(race.routes.some(r=>routeWins(s,r,race.rivals)));
});
test('free research cannot acquire an advanced tile in the very same basic-tech event',()=>{
 const s=fixture();s.main.pending=[{kind:'technology',playerId:'p1'}];
 const routes=technologyRoutes(s,'p1','economy');assert.ok(routes.length);assert.ok(routes.every(r=>r.turns>=1));
 const advanced=getLegalGameActions(s).filter(a=>a.type==='CHOOSE_TECH'&&a.id==='action-ore');assert.equal(advanced.length,0);
});
test('a consumed singleton federation reward is contested in chronological order',()=>{
 const s=fixture();const action=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech')!;
 const own={playerId:'p1',tileId:'action-ore',value:10,turns:2,first:action,actions:[],shared:[{id:'federation:rebellion:gold-tech',step:1}]};
 const rival={...own,playerId:'p2'};
 assert.ok(routeWins(s,own,[rival]));
 const n=structuredClone(s);n.action.currentPlayerId='p2';assert.ok(!routeWins(n,own,[rival]));
});
test('the earliest shared-action conflict wins even if a later planned conflict points the other way',()=>{
 const s=fixture();const action=getLegalGameActions(s).find(a=>a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech')!;
 const own={playerId:'p1',tileId:'action-ore',value:10,turns:2,first:action,actions:[],shared:[{id:'rebellion-tech',step:1},{id:'eclipse-research',step:2}]};
 const rival={...own,playerId:'p2',shared:[{id:'rebellion-tech',step:2},{id:'eclipse-research',step:1}]};
 assert.ok(routeWins(s,own,[rival]));
});

test('technology value includes laboratories built along the acquisition route',()=>{
 const s=fixture();s.players[0].research.economy=4;s.main.technologySlots[0].id='pass-labs';
 assert.equal(s.structures.filter(x=>x.ownerId==='p1'&&x.type==='researchLab').length,0);
 const routes=technologyRoutes(s,'p1','economy'),lab=routes.find(r=>r.first.type==='UPGRADE'&&r.first.to==='researchLab')!;
 assert.ok(lab&&lab.value>0);
 const next=executeGameAction(s,{...lab.first,holdTurn:true});assert.ok(technologyRaceAdvice(s,'p1',lab.first,next).reasons.technologyRace>0);
});
