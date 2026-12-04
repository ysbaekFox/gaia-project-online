import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {qicOptions,qicConversionPotential,federationFunding,federationFundingPotential,scoringConversionAdvice,scoringConversionEconomy,scoringConversionTransition,SCORING_CONVERSION_POTENTIAL} from '../src/ai/scoring-conversion.ts';
import {technologyReturnEconomy,technologyReturnAdvice} from '../src/ai/technology-return.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {SCORING_CONVERSION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {getCells} from '../src/map/state.ts';
import {distance} from '../src/map/layouts.ts';
import {terminalUtilities} from '../src/ai/economy-objective.ts';
const read=(name='late-qic-liquidation')=>JSON.parse(readFileSync(new URL(`./fixtures/ai-scoring-conversion/${name}.json`,import.meta.url),'utf8')) as {state:GameState;request:GameAction};
const id='p3';
const ownTurn=(s:GameState)=>({...s,history:[],main:{...s.main,pending:[],postAction:false},action:{...s.action,pendingPower:[],currentPlayerId:id}});
test('recorded four-QIC liquidation gives up an accessible nine-point Eclipse action',()=>{
 const {state:s,request:a}=read(),n=executeGameAction(s,a),view=ownTurn(s);
 const action:GameAction={type:'PUBLIC_ACTION',id:'eclipse-types',playerId:id,turn:view.action.turn,revision:view.main.revision};
 assert.ok(previewGameAction(view,action).legal);const scored=executeGameAction(view,action);assert.equal(scored.players[2].resources.vp-view.players[2].resources.vp,9);
 assert.ok(qicConversionPotential(s,id)>5);assert.equal(qicConversionPotential(n,id),0);
 const revised=scoringConversionAdvice(s,id,a,n),old=technologyReturnAdvice(s,id,a,n);assert.ok(revised.reasons.qicConversion<-5);assert.ok(revised.score<old.score-5);
 const end:GameAction={type:'END_TURN',playerId:id,turn:s.action.turn,revision:s.main.revision};assert.ok(scoringConversionAdvice(s,id,end,executeGameAction(s,end)).score>revised.score);
});
test('one unusable last-round QIC has no phantom future budget; liquidation stays legal',()=>{
 const {state:s}=read(),p=s.players[2];p.resources.qic=1;p.resources.knowledge=0;p.power.bowls=[0,0,0];s.main.used.push('p3:academy-qic','rebellion-resources');
 assert.equal(qicConversionPotential(s,id),0);
 const a:GameAction={type:'FREE_ACTION',id:'qic-ore',count:1,playerId:id,turn:s.action.turn,revision:s.main.revision};assert.ok(previewGameAction(s,a).legal);
});
test('QIC preservation does not prohibit a recorded exchange that funds an early mine',()=>{
 const {state:s,request:a}=read('early-qic-mine'),n=executeGameAction(s,a),p=n.players.find(p=>p.id===a.playerId)!;
 const mine:GameAction={type:'BUILD_MINE',position:{q:4,r:0},playerId:p.id,turn:n.action.turn,revision:n.main.revision};
 assert.ok(previewGameAction(n,mine).legal);const built=executeGameAction(n,mine);
 assert.equal(built.structures.length,s.structures.length+1);
 assert.ok(Number.isFinite(scoringConversionAdvice(s,p.id,a,built).score));
});
test('last-round partial QIC gains value only with an affordable funding route',()=>{
 const {state:s}=read();s.players[2].resources.qic=1;s.players[2].resources.knowledge=0;s.players[2].power.bowls=[0,0,0];s.main.used.push('p3:academy-qic','rebellion-resources');assert.equal(qicConversionPotential(s,id),0);
 const funded=structuredClone(s);funded.players[2].power.bowls=[0,0,4];assert.ok(qicConversionPotential(funded,id)>0);
});
test('used or inaccessible fleet spaces never provide a current repeat or imaginary access',()=>{
 const {state:s}=read();s.main.used.push('eclipse-types','rebellion-tech','twilight-rescore','tfmars-tech-vp');assert.equal(qicConversionPotential(s,id),0);
 const nextYear=structuredClone(s);nextYear.round.number=5;assert.ok(qicOptions(nextYear,id).every(x=>x.availability===.3));
 const absent=read().state;absent.main.explored[id]=[];assert.equal(qicOptions(absent,id).length,0);
 const ended=read().state;ended.round.phase='ended';assert.equal(qicConversionPotential(ended,id),0);
});
test('only one QIC purchasing option is reserved; surplus stock does not create unlimited points',()=>{
 const {state:s}=read();const v=qicConversionPotential(s,id);const rich=structuredClone(s);rich.players[2].resources.qic=20;assert.equal(qicConversionPotential(rich,id),v);
 const p=structuredClone(s);p.main.passed.push(id);assert.equal(qicConversionPotential(p,id),0);
});
test('base mode uses base QIC costs and does not require fleet access',()=>{
 const {state:s}=read();s.map.rulesMode='base';s.main.explored[id]=[];
 const options=qicOptions(s,id);assert.ok(options.some(x=>x.id==='qic-tech'&&x.cost===4));assert.ok(options.some(x=>x.id==='qic-types'&&x.cost===2));assert.ok(options.every(x=>x.id.startsWith('qic-')));
});
function districts(){
 const {state:s}=read();s.round.number=3;s.main.federations=[];s.structures=[];const cells=getCells(s.map),a=cells.find(c=>cells.filter(n=>distance(n,c)===1).length===6)!,b=cells.find(c=>distance(c,a)>7&&cells.filter(n=>distance(n,c)===1).length===6)!;
 for(const [i,c] of [a,b].entries())for(const [j,p] of [c,...cells.filter(n=>distance(n,c)===1).slice(0,2)].entries()){
  s.planetOverrides.push({position:{q:p.q,r:p.r},planet:'asteroid'});s.structures.push({id:`region${i}-${j}`,ownerId:id,type:'tradingStation',position:{q:p.q,r:p.r}});
 }
 s.players[2].supply.planetaryInstitute=1;s.players[2].supply.researchLab=1;s.players[2].supply.academy=1;
 return s;
}
test('independent federation preparation accounts for actual rewards and shared resource deficits',()=>{
 const poor=districts();poor.players[2].resources.ore=0;poor.players[2].resources.credits=0;
 const rich=structuredClone(poor);rich.players[2].resources.ore=15;rich.players[2].resources.credits=30;
 assert.ok(federationFundingPotential(rich,id)>federationFundingPotential(poor,id));assert.ok(federationFunding(rich,id).every(p=>p.structures.length>1));
 const empty=structuredClone(rich);for(const k of Object.keys(empty.main.federationSupply))empty.main.federationSupply[k]=0;assert.equal(federationFundingPotential(empty,id),0);
 const hive=structuredClone(rich);hive.players[2].factionId='ivits';assert.equal(federationFundingPotential(hive,id),0);
 const ended=structuredClone(rich);ended.round.phase='ended';assert.equal(federationFundingPotential(ended,id),0);
});
test('existing federation districts are not funded a second time',()=>{
 const s=districts(),before=federationFundingPotential(s,id);s.main.federations=[{ownerId:id,structures:s.structures.map(x=>x.id),satellites:[],stations:[]}];
 // Evaluate immutable new state; caches intentionally use state identity.
 const next=structuredClone(s);assert.equal(federationFundingPotential(next,id),0);assert.ok(before>0);
});
test('one remaining federation token cannot fund rewards for two districts',()=>{
 const s=districts();s.players[2].resources.ore=15;s.players[2].resources.credits=30;
 s.main.federationSupply={ore:1};assert.equal(federationFunding(s,id).length,1);
 const more=structuredClone(s);more.main.federationSupply.ore=2;
 assert.equal(federationFunding(more,id).length,2);assert.ok(federationFundingPotential(more,id)>federationFundingPotential(s,id));
});
test('new training potential remains terminal-score preserving and separate from v25',()=>{
 const {state:s}=read();const n=executeGameAction(s,read().request),end=structuredClone(n);end.round.phase='ended';
 assert.equal(scoringConversionEconomy(s,id).version,SCORING_CONVERSION_POTENTIAL);assert.notEqual(scoringConversionEconomy(s,id).version,technologyReturnEconomy(s,id).version);
 const a=scoringConversionTransition(s,n),b=scoringConversionTransition(n,end),actual=terminalUtilities(end.players.map(p=>p.resources.vp));for(let i=0;i<4;i++)assert.ok(Math.abs(a.reward[i]+b.reward[i]-(actual[i]-a.before[i]))<1e-12);
});
test('v26 post-action search preserves QIC and emits a replayable turn-end command',async()=>{
 const {state:s}=read();const d=await chooseSearchDecision(s,{policyVersion:'mcts-retrieval-v1',seed:'qic-reserve',maxCandidates:8,timeoutMs:25000,search:{...defaultSearch(),strategyVersion:SCORING_CONVERSION_STRATEGY,iterations:3,depth:1,branching:3,rollout:0}});
 assert.equal(d.analysis.search?.potentialVersion,SCORING_CONVERSION_POTENTIAL);
 const actions=d.command.kind==='draft'?d.command.actions:d.command.kind==='action'?[d.command.action]:[];assert.ok(actions.length);let n=s;for(const a of actions){assert.ok(previewGameAction(n,a).legal);n=executeGameAction(n,a);}
 assert.equal(n.players[2].resources.qic,s.players[2].resources.qic);assert.ok(actions.some(a=>a.type==='END_TURN'));
});
