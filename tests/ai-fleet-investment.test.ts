import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers,type FactionId} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {distance} from '../src/map/layouts.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../src/game/actions.ts';
import type {GameAction} from '../src/game/actions.ts';
import {PUBLIC_SPACES} from '../src/game/main-actions.ts';
import {finishRoundOne} from './round-helpers.ts';
import {fleetInvestmentAdvice,fleetInvestmentHint,fleetBenefits,fleetFederationOptions} from '../src/ai/fleet-investment-strategy.ts';
import {earlyDevelopmentAdvice,earlyDevelopmentHint} from '../src/ai/early-development-strategy.ts';
import {completedEffect} from '../src/ai/activation-strategy.ts';
import {planningEstimate,FLEET_INVESTMENT_STRATEGY} from '../src/ai/planning-strategy.ts';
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



function fleetFixture(count:2|3|4=4,first:FactionId='ambas'){
 const s=fixture(count,'lost-fleet',first);s.main.explored.p1=[];for(const ship of Object.keys(s.main.shipSlots))s.main.shipSlots[ship]=s.main.shipSlots[ship].filter(id=>id!=='p1');
 s.players[0].resources={ore:3,credits:12,knowledge:2,qic:4,vp:20};s.players[0].power.bowls=[2,2,4];return s;
}
const req=(s:GameState,a:Record<string,unknown>):GameAction=>({...a,playerId:'p1',turn:s.action.turn,revision:s.main.revision} as GameAction);
for(const count of [2,3,4] as const)test(`lost-fleet/${count}: five VP are paid once and concrete action access offsets the investment`,()=>{
 const s=fleetFixture(count),original=structuredClone(s),a=req(s,{type:'EXPLORE',ship:'twilight'});assert.equal(previewGameAction(s,a).legal,true);
 const n=executeGameAction(s,{...a,holdTurn:true}),refunded=structuredClone(n);refunded.players[0].resources.vp+=5;
 assert.equal(n.players[0].resources.vp,s.players[0].resources.vp-5);assert.equal(planningEstimate(refunded,'p1')-planningEstimate(n,'p1'),5);
 const b=fleetBenefits(s,'p1',a,n),fresh=fleetInvestmentAdvice(s,'p1',a,n),old=earlyDevelopmentAdvice(s,'p1',a,n);
 assert.ok(b.immediate>0);assert.ok(b.recurring>0);assert.ok(fresh.score>old.score);assert.equal(fresh.reasons.state,old.reasons.state);assert.deepEqual(s,original);
 console.log(JSON.stringify({count,old:old.score,new:fresh.score,benefits:b}));
});
test('used public actions are unavailable now but reset for future opportunity, not in the real state',()=>{
 const s=fleetFixture();s.main.used.push(...PUBLIC_SPACES.filter(x=>x.ship==='twilight').map(x=>x.id));
 const a=req(s,{type:'EXPLORE',ship:'twilight'}),b=fleetBenefits(s,'p1',a);assert.equal(b.immediate,0);assert.ok(b.recurring>0);assert.equal(s.main.used.length,3);
});
test('last-round exploration has no recurring-income promise',()=>{
 const s=fleetFixture();s.round.number=6;const b=fleetBenefits(s,'p1',req(s,{type:'EXPLORE',ship:'twilight'}));assert.equal(b.recurring,0);
});
test('future shared-action competition includes players who have passed this round',()=>{
 const solo=fleetFixture(),contested=structuredClone(solo);contested.main.explored.p2=['twilight'];contested.main.shipSlots.twilight.push('p2');contested.main.passed.push('p2');
 const a=req(solo,{type:'EXPLORE',ship:'twilight'});assert.ok(fleetBenefits(contested,'p1',a).recurring<fleetBenefits(solo,'p1',a).recurring);
});
test('unreachable, exhausted and already explored ships have no fictitious investment value',()=>{
 for(const kind of ['vp','repeat','shuttles']){const s=fleetFixture(2);
  if(kind==='vp')s.players[0].resources.vp=4;
  if(kind==='repeat')s.main.explored.p1=['twilight'];
  if(kind==='shuttles')s.main.explored.p1=['eclipse','tfmars'];
  const a=req(s,{type:'EXPLORE',ship:'twilight'});assert.equal(previewGameAction(s,a).legal,false);assert.equal(fleetBenefits(s,'p1',a).immediate,0);
 }
 const base=fixture(2,'base');assert.equal(fleetBenefits(base,'p1',req(base,{type:'EXPLORE',ship:'twilight'})).recurring,0);
});
test('unique artifacts never become a repeating ship payout',()=>{
 const s=fleetFixture();s.main.artifacts=['income-knowledge-ore'];s.main.used.push(...PUBLIC_SPACES.filter(x=>x.ship==='twilight').map(x=>x.id));s.players[0].resources={ore:0,credits:0,knowledge:0,qic:0,vp:20};s.players[0].power.bowls=[8,0,0];s.players[0].research.navigation=4;
 const b=fleetBenefits(s,'p1',req(s,{type:'EXPLORE',ship:'twilight'}));assert.ok(b.immediate>0);assert.equal(b.nextAction,'income-knowledge-ore');assert.notEqual(b.futureAction,'income-knowledge-ore');
});
function rewardMenu(token:string){const s=fleetFixture();s.main.explored.p1=['twilight'];s.main.shipSlots.twilight=['p1'];
 for(const k of Object.keys(s.main.federationSupply))if(k.includes(':'))delete s.main.federationSupply[k];s.main.federationSupply[`twilight:${token}`]=1;
 s.main.pending=[{playerId:'p1',kind:'federation-token'}];return s;
}
for(const token of ['gold-tech','gold-mine','gold-terraform'])test(`${token}: federation choice includes its completed effect, not an empty reward`,()=>{
 const s=rewardMenu(token),a=req(s,{type:'CHOOSE_FEDERATION',id:`twilight:${token}`}),n=executeGameAction(s,{...a,holdTurn:true});
 const option=fleetFederationOptions(s,'p1').find(x=>x.id===`twilight:${token}`);assert.ok(option);assert.ok(option.completion>0);
 const fresh=fleetInvestmentAdvice(s,'p1',a,n),old=earlyDevelopmentAdvice(s,'p1',a,n);assert.ok(fresh.score>old.score);assert.equal(option.state.main.pending.length,0);assert.equal(option.state.main.federationSupply[`twilight:${token}`],0);
 assert.ok(option.state.main.federationTokens.p1.some(t=>t.id===token&&t.green));
 if(token==='gold-tech')assert.ok(option.state.main.technologies.p1.length>0);else assert.equal(option.state.structures.length,s.structures.length+1);
});
test('gold rewards are compared by effects and stock, not universally preferred',()=>{
 const s=rewardMenu('gold-credits');s.players[0].resources.credits=0;const options=fleetFederationOptions(s,'p1');assert.ok(options.find(x=>x.id==='twilight:gold-credits')!.value>options.find(x=>x.id==='credits')!.value);
 const capped=rewardMenu('gold-credits');capped.players[0].resources.credits=30;const c=fleetFederationOptions(capped,'p1');assert.ok(c.find(x=>x.id==='vp')!.value>c.find(x=>x.id==='twilight:gold-credits')!.value);
 const absent=rewardMenu('gold-tech');absent.main.federationSupply['twilight:gold-tech']=0;assert.ok(!fleetFederationOptions(absent,'p1').some(x=>x.id==='twilight:gold-tech'));
 const inaccessible=rewardMenu('gold-tech');inaccessible.main.explored.p1=[];assert.ok(!fleetFederationOptions(inaccessible,'p1').some(x=>x.id==='twilight:gold-tech'));
});
test('exploration only opens federation access: it never awards the token or a free technology',()=>{
 const s=fleetFixture(),a=req(s,{type:'EXPLORE',ship:'twilight'}),before=structuredClone(s),b=fleetBenefits(s,'p1',a),n=executeGameAction(s,{...a,holdTurn:true});
 assert.deepEqual(s,before);assert.deepEqual(n.main.federationSupply,s.main.federationSupply);assert.equal(n.main.federationTokens.p1.length,0);assert.equal(n.main.technologies.p1.length,0);assert.ok(b.federation>=0);
});
test('Bal Taks, Taklons and Itars keep their real exploration costs',()=>{
 for(const faction of ['bal-taks','taklons','itars','nevlas'] as const){const s=fleetFixture(2,faction);if(faction==='taklons')s.players[0].power.brainstone=0;if(faction==='bal-taks'){s.players[0].research.navigation=0;s.players[0].resources.qic=8;}
  const a=req(s,{type:'EXPLORE',ship:'twilight'}),n=executeGameAction(s,{...a,holdTurn:true});fleetBenefits(s,'p1',a,n);
  assert.equal(n.players[0].resources.vp,s.players[0].resources.vp-(faction==='bal-taks'?7:5));
  if(faction==='taklons')assert.equal(n.players[0].power.brainstone,'gaia');
  if(faction==='itars'||faction==='nevlas')assert.equal(n.players[0].power.bowls.reduce((a,b)=>a+b,0),s.players[0].power.bowls.reduce((a,b)=>a+b,0)-1);
 }
});
test('real V10 MCTS enters a useful ship in round two and keeps different ship candidates',async()=>{
 const s=fleetFixture();s.round.number=2;s.players[0].resources={ore:2,credits:6,knowledge:2,qic:4,vp:20};
 const r=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'round-two-fleet',maxCandidates:40,timeoutMs:25000,search:{...defaultSearch(),strategyVersion:FLEET_INVESTMENT_STRATEGY,iterations:24,depth:1,branching:12,rollout:0}});
 const actions=r.command.kind==='draft'?r.command.actions:r.command.kind==='action'?[r.command.action]:[];
 console.log(JSON.stringify({chosen:actions,ships:r.analysis.search!.roots[0].visits.filter(x=>x.action.type==='EXPLORE').map(x=>({action:x.action,visits:x.visits}))}));
 assert.ok(actions[0]?.type==='EXPLORE',JSON.stringify(actions));let n=s;for(const a of actions)n=executeGameAction(n,a);assert.equal(n.main.explored.p1.length,1);
 assert.ok(r.analysis.search!.roots[0].visits.filter(x=>x.action.type==='EXPLORE').length>=2);
});

test('future lab use cannot upgrade the same consumed trading station twice',()=>{
 const s=fleetFixture();const b=fleetBenefits(s,'p1',req(s,{type:'EXPLORE',ship:'twilight'}));assert.equal(b.nextAction,'twilight-upgrade');assert.notEqual(b.futureAction,'twilight-upgrade');
});
test('early pass accounts for a useful legal ship, not simply the absence of shuttles',()=>{
 const s=fleetFixture();s.round.number=2;const a=getLegalGameActions(s).find(a=>a.type==='PASS')!,n=executeGameAction(s,a);assert.ok(fleetInvestmentAdvice(s,'p1',a,n).reasons.forgoneFleet<0);
 const poor=fleetFixture();poor.players[0].resources.vp=4;const pa=getLegalGameActions(poor).find(a=>a.type==='PASS')!,pn=executeGameAction(poor,pa);assert.equal(fleetInvestmentAdvice(poor,'p1',pa,pn).reasons.forgoneFleet||0,0);
});
test('entered ship action can be executed on the next real turn with its real cost',()=>{
 const s=fleetFixture();s.main.passed=['p2','p3','p4'];const a=req(s,{type:'EXPLORE',ship:'twilight'}),b=fleetBenefits(s,'p1',a);assert.equal(b.nextAction,'twilight-upgrade');
 let n=executeGameAction(s,{...a,holdTurn:true});n=executeGameAction(n,req(n,{type:'END_TURN'}));assert.equal(n.action.currentPlayerId,'p1');assert.ok(n.action.turn>s.action.turn);
 const before=n.players[0].resources.ore;n=executeGameAction(n,{...req(n,{type:'PUBLIC_ACTION',id:b.nextAction}),holdTurn:true});const done=completedEffect(n,'p1');assert.ok(done);assert.equal(done.players[0].resources.ore,before-2);assert.ok(done.structures.some(x=>x.ownerId==='p1'&&x.type==='researchLab'));assert.ok(done.main.used.includes('twilight-upgrade'));
});
