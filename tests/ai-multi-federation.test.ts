import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {federationPortfolio,multiFederationAdvice,multiFederationEstimate} from '../src/ai/multi-federation.ts';
import {firstFederationBenefits,startingMineMergeCost,startingMineCommitment} from '../src/ai/federation-tempo.ts';
import {federationPreparation} from '../src/ai/federation-planning.ts';
import {getCells} from '../src/map/state.ts';
import {distance} from '../src/map/layouts.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {MULTI_FEDERATION_STRATEGY} from '../src/ai/planning-strategy.ts';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-federation/decision-126.json',import.meta.url),'utf8')) as {state:GameState;request:GameAction};
// Edited rule-valid action positions from a recorded game. These controlled
// alternatives test policy, not claims that this opening occurred in self play.
function opening(){const {state:s,request:a}=fixture();s.round.number=1;
 for(const x of s.structures.filter(x=>x.ownerId==='p4'&&x.type==='tradingStation')){
  const old=x.id;x.id=`initial-${s.placement.steps.length+1}`;s.placement.steps.push({ownerId:'p4',stage:'first-mine',structureType:'mine',targetPlanet:'asteroid'});
  if(a.type==='FORM_FEDERATION')a.structureIds=a.structureIds.map(id=>id===old?x.id:id);
 }s.placement.index=s.placement.steps.length;return {s,a};}
function reward(s:GameState,a:GameAction,token='ore'){
 const formed=executeGameAction(s,{...a,holdTurn:true});
 const choice:GameAction={type:'CHOOSE_FEDERATION',playerId:'p4',id:token,turn:formed.action.turn,revision:formed.main.revision};
 assert.ok(previewGameAction(formed,choice).legal);return {formed,choice,n:executeGameAction(formed,choice)};
}
test('merging starting mines costs future options, without banning a legal federation',()=>{
 const {s,a}=opening(),copy=structuredClone(s);assert.equal(a.type,'FORM_FEDERATION');if(a.type!=='FORM_FEDERATION')return;
 assert.equal(startingMineMergeCost(s,'p4',a.structureIds),2);assert.equal(startingMineMergeCost(s,'p4',a.structureIds.slice(0,2)),0);
 assert.ok(previewGameAction(s,a).legal);const {formed}=reward(s,a);assert.equal(startingMineCommitment(formed,'p4'),2);
 const advice=multiFederationAdvice(s,'p4',a,formed);assert.equal(advice.reasons.startingMineMerge,-2);assert.deepEqual(s,copy);
});
test('resource reward without newly affordable development earns no snowball bonus',()=>{
 const {s,a}=opening(),p=s.players.find(p=>p.id==='p4')!;p.resources={ore:12,credits:25,knowledge:0,qic:8,vp:10};
 const {n}=reward(s,a);assert.deepEqual(firstFederationBenefits(s,'p4',n),{federationReinvestment:0,federationAdvancedAccess:0});
});
test('ore reward that unlocks a real research lab gets reinvestment, including at token selection',()=>{
 const {s,a}=opening(),p=s.players.find(p=>p.id==='p4')!;p.resources={ore:1,credits:10,knowledge:0,qic:0,vp:10};
 const {formed,n}=reward(s,a);assert.ok(firstFederationBenefits(s,'p4',n).federationReinvestment>0);
 assert.ok(firstFederationBenefits(formed,'p4',n).federationReinvestment>0);
 const noSupply=structuredClone(s);noSupply.players.find(p=>p.id==='p4')!.supply={mine:0,tradingStation:0,researchLab:0,planetaryInstitute:0,academy:0};
 assert.equal(firstFederationBenefits(noSupply,'p4',reward(noSupply,a).n).federationReinvestment,0);
});
test('a green token earns access only with an available tile and executable acquisition route',()=>{
 const {s,a}=opening(),p=s.players.find(p=>p.id==='p4')!;p.research.terraforming=4;p.resources={ore:4,credits:10,knowledge:0,qic:0,vp:10};
 s.main.technologies.p4=[{id:'vp7',covered:false}];
 const {n}=reward(s,a,'knowledge');const good=firstFederationBenefits(s,'p4',n);assert.ok(good.federationAdvancedAccess>0,JSON.stringify(good));
 const taken=structuredClone(s);taken.main.technologySlots.find(t=>t.advanced&&t.track==='terraforming')!.remaining=0;
 assert.equal(firstFederationBenefits(taken,'p4',reward(taken,a,'knowledge').n).federationAdvancedAccess,0);
 const poor=structuredClone(s);poor.players.find(p=>p.id==='p4')!.resources={ore:0,credits:0,knowledge:0,qic:0,vp:10};
 assert.equal(firstFederationBenefits(poor,'p4',reward(poor,a,'knowledge').n).federationAdvancedAccess,0);
 const covered=structuredClone(s);covered.main.technologies.p4[0].covered=true;
 assert.equal(firstFederationBenefits(covered,'p4',reward(covered,a,'knowledge').n).federationAdvancedAccess,0);
});
test('Hive, late rounds, and preexisting first federation do not get false early-opening incentives',()=>{
 const {s,a}=opening();s.players.find(p=>p.id==='p4')!.factionId='ivits';assert.equal(startingMineMergeCost(s,'p4',s.structures.map(x=>x.id)),0);
 const {s:t,a:b}=opening();t.round.number=6;const {n}=reward(t,b);assert.equal(startingMineCommitment(n,'p4'),0);assert.deepEqual(firstFederationBenefits(t,'p4',n),{federationReinvestment:0,federationAdvancedAccess:0});
 assert.deepEqual(firstFederationBenefits(n,'p4',n),{federationReinvestment:0,federationAdvancedAccess:0});
});
function districts(){const {state:s}=fixture();s.main.federations=[];s.structures=[];s.round.number=2;
 // Two separated connected clusters on actual map cells. Planet overrides make
 // these synthetic layouts deterministic without modifying sector assets.
 const cells=getCells(s.map),first=cells.find(c=>cells.filter(x=>distance(x,c)===1).length===6)!;
 const second=cells.find(c=>distance(c,first)>7&&cells.filter(x=>distance(x,c)===1).length===6)!;assert.ok(second);
 for(const [i,c] of [first,second].entries())for(const [j,pos] of [c,...cells.filter(x=>distance(x,c)===1).slice(0,2)].entries()){
  s.planetOverrides.push({position:{q:pos.q,r:pos.r},planet:'asteroid'});
  s.structures.push({id:`g${i}-${j}`,ownerId:'p4',type:j===0?(i===0?'planetaryInstitute':'academy'):'tradingStation',position:{q:pos.q,r:pos.r}});
 }return s;}
test('portfolio preserves multiple independent regions without sharing buildings or satellites',()=>{
 const s=districts(),copy=structuredClone(s),p=federationPortfolio(s,'p4');assert.equal(p.plans.length,2);assert.equal(p.value,8);
 for(const x of p.plans)for(const y of p.plans)if(x!==y)assert.ok(x.points.every(a=>y.points.every(b=>distance(a,b)>1)));
 const one=structuredClone(s);one.structures=one.structures.filter(x=>x.id.startsWith('g0'));assert.ok(federationPortfolio(one,'p4').value<p.value);
 assert.deepEqual(s,copy);assert.equal(federationPortfolio(s,'p4'),p);
});
test('existing federation and adjacent buildings are excluded; excess power is not rewarded',()=>{
 const s=districts(),n=structuredClone(s);n.main.federations=[{ownerId:'p4',structures:n.structures.filter(x=>x.id.startsWith('g0')).map(x=>x.id),satellites:[],stations:[]}];
 const p=federationPortfolio(n,'p4');assert.equal(p.plans.length,1);assert.ok(p.plans.every(p=>p.structures.every(id=>id.startsWith('g1'))));
 const extra=structuredClone(s);extra.main.technologies.p4.push({id:'structure-power',covered:false});assert.equal(federationPortfolio(extra,'p4').value,federationPortfolio(s,'p4').value);
});
test('portfolio uses shared supply and resources; Hive retains cumulative evaluation',()=>{
 const s=districts();for(const x of s.structures)if(x.type==='planetaryInstitute'||x.type==='academy')x.type='tradingStation';
 const p=s.players.find(p=>p.id==='p4')!;p.supply.planetaryInstitute=1;p.supply.academy=0;p.supply.researchLab=0;
 const plans=federationPortfolio(s,'p4').plans;assert.ok(plans.reduce((sum,p)=>sum+p.demand.planetaryInstitute,0)<=1);
 const rich=structuredClone(s);rich.players.find(p=>p.id==='p4')!.resources.ore=15;rich.players.find(p=>p.id==='p4')!.resources.credits=30;
 const poor=structuredClone(s);poor.players.find(p=>p.id==='p4')!.resources.ore=0;poor.players.find(p=>p.id==='p4')!.resources.credits=0;
 assert.ok(federationPortfolio(rich,'p4').value>federationPortfolio(poor,'p4').value);
 const hive=structuredClone(s);hive.players.find(p=>p.id==='p4')!.factionId='ivits';assert.equal(federationPortfolio(hive,'p4').kind,'hive-expansion');assert.equal(federationPortfolio(hive,'p4').value,federationPreparation(hive,'p4'));
});
test('v24 search emits a complete, engine-replayable command and explicit portfolio reasons',async()=>{
 const {state:s}=fixture(),copy=structuredClone(s);
 const result=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'multi-v24',maxCandidates:8,timeoutMs:25000,search:{...defaultSearch(),strategyVersion:MULTI_FEDERATION_STRATEGY,iterations:1,depth:1,branching:4,rollout:0}});
 assert.equal(result.analysis.search?.strategyVersion,MULTI_FEDERATION_STRATEGY);
 assert.ok(result.analysis.search?.roots[0]?.visits.some(v=>v.guidance&&'multiFederationPreparation' in v.guidance.reasons));
 const actions=result.command.kind==='draft'?result.command.actions:result.command.kind==='action'?[result.command.action]:[];assert.ok(actions.length);
 let n=s;for(const a of actions){assert.ok(previewGameAction(n,a).legal);n=executeGameAction(n,a);}assert.deepEqual(s,copy);assert.ok(Number.isFinite(multiFederationEstimate(n,'p4')));
});
test('green-token access can outweigh merge cost; an already available green token gives no artificial rush bonus',()=>{
 const {s,a}=opening(),p=s.players.find(p=>p.id==='p4')!;p.research.terraforming=4;p.resources={ore:4,credits:10,knowledge:0,qic:0,vp:10};s.main.technologies.p4=[{id:'vp7',covered:false}];
 const {n}=reward(s,a,'knowledge'),v=firstFederationBenefits(s,'p4',n);
 assert.ok(v.federationAdvancedAccess+v.federationReinvestment>startingMineCommitment(n,'p4'));
 const available=structuredClone(s);available.main.federationTokens.p4=[{id:'ore',green:true,source:'research'}];
 assert.equal(firstFederationBenefits(available,'p4',reward(available,a,'knowledge').n).federationAdvancedAccess,0);
});
test('Xenos institute uses six power; setup and portfolio stay finite across all factions and both modes',async()=>{
 const {createInitialGame,applyInitialPlacement,currentStep,legalInitialCells}=await import('../src/game/setup.ts');
 const {FACTIONS,createPlayers}=await import('../src/game/factions.ts');const {generateMap}=await import('../src/map/state.ts');
 for(const faction of FACTIONS){
  const opponent=FACTIONS.find(f=>f.boardId!==faction.boardId&&!f.expansion)!;
  for(const mode of faction.expansion?['lost-fleet'] as const:['base','lost-fleet'] as const){
   let s=createInitialGame(generateMap({rulesMode:mode,playerCount:2,seed:'multi-factions'}),createPlayers([faction.id,opponent.id]),'p1');
   while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
   const portfolio=federationPortfolio(s,'p1');assert.ok(Number.isFinite(portfolio.value),faction.id);assert.equal(portfolio.kind,faction.id==='ivits'?'hive-expansion':'independent');
  }
 }
 const s=districts();s.players.find(p=>p.id==='p4')!.factionId='xenos';s.structures.find(x=>x.id==='g0-1')!.type='mine';
 const first=federationPortfolio(s,'p4').plans.find(p=>p.structures.includes('g0-0'))!;assert.equal(first.power,6);assert.equal(first.missingPower,0);assert.equal(first.actions,0);
});
test('v24 round continuation replays engine actions and setup evaluates real placements',async()=>{
 const {continueToRound}=await import('../src/ai/round-horizon.ts');const {continueSetup}=await import('../src/ai/setup-horizon.ts');
 const {createInitialGame,applyInitialPlacement}=await import('../src/game/setup.ts');const {createPlayers}=await import('../src/game/factions.ts');const {generateMap}=await import('../src/map/state.ts');
 const {state:s}=fixture(),copy=structuredClone(s);
 const result=continueToRound(s,'p4',s.round.number,()=>{},()=>0,6,true,true,true,true,1,true,true,true,true);
 let n=s;for(const a of result.actions){assert.ok(previewGameAction(n,a).legal);n=executeGameAction(n,a);n.history=[];}assert.deepEqual(n,result.state);assert.deepEqual(s,copy);
 for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const){
  const setup=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'multi-setup'}),createPlayers((['terrans','xenos','taklons','hadsch-hallas'] as const).slice(0,count)),'p1');
  const forecast=continueSetup(setup,'p1',1,()=>{},()=>0,1,1,true,true,true,true);assert.equal(forecast.actions.length,1);
  const action=forecast.actions[0];assert.equal(action.type,'place-initial-structure');if(action.type==='place-initial-structure'){const n=applyInitialPlacement(setup,action);n.history=[];assert.deepEqual(n,forecast.state);}
 }
});

test('Hive later expansions do not masquerade as its first federation at token choice',()=>{
 const {s,a}=opening();const {formed,n}=reward(s,a);formed.players.find(p=>p.id==='p4')!.factionId='ivits';n.players.find(p=>p.id==='p4')!.factionId='ivits';
 formed.main.federationTokens.p4.push({id:'ore',green:false,source:'federation'});
 n.main.federationTokens.p4.push({id:'ore',green:false,source:'federation'});
 assert.deepEqual(firstFederationBenefits(formed,'p4',n),{federationReinvestment:0,federationAdvancedAccess:0});
});
