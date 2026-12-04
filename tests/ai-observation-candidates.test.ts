import test from 'node:test';
import assert from 'node:assert/strict';
import {observeGame} from '../src/ai/observation.ts';
import {generateCandidates,candidateFamily} from '../src/ai/candidates.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {BASELINE_VERSION} from '../src/ai/types.ts';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers,FACTIONS} from '../src/game/factions.ts';
import type {FactionId} from '../src/game/factions.ts';
import {generateMap,getCells} from '../src/map/state.ts';
import {distance} from '../src/map/layouts.ts';
import {key} from '../src/map/hex.ts';
import {getLegalGameActions,executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {tokenCombinations} from '../src/game/effects.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
import {finishRoundOne} from './round-helpers.ts';

// Deliberately resource-rich unit fixtures test candidate coverage, not AI performance.
function fixture(mode:'base'|'lost-fleet'='base',count:2|3|4=2,faction:FactionId='terrans'){
 const boards=new Set([FACTIONS.find(x=>x.id===faction)!.boardId]);
 const other=FACTIONS.filter(f=>{if(f.expansion||boards.has(f.boardId))return false;boards.add(f.boardId);return true;});
 const ids:[FactionId,...FactionId[]]=[faction,...other.slice(0,count-1).map(f=>f.id)];
 let s=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'ai-candidates'}),createPlayers(ids),'p1');
 while(currentStep(s)){const step=currentStep(s)!;s=applyInitialPlacement(s,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:legalInitialCells(s)[0]});}
 s=finishRoundOne(s);s.history=[];
 for(const p of s.players){p.resources={ore:15,credits:30,knowledge:15,qic:12,vp:40};p.power.bowls=[4,4,4];p.gaiaformers.available=1;p.research.gaiaProject=3;p.research.navigation=4;}
 return s;
}
test('observation retains all six research levels, geometry, faction state and current input perspective',()=>{
 const s=fixture('lost-fleet',4,'taklons');s.players[0].power.brainstone=1;
 s.action.pendingPower=[{playerId:'p2',power:2}];
 const before=structuredClone(s),o=observeGame(s);
 assert.equal(o.perspective,'p2');assert.equal(o.activePlayerId,'p2');assert.deepEqual(o.relativePlayers,['p2','p3','p4','p1']);
 assert.equal(o.state.action.currentPlayerId,'p1');assert.deepEqual(o.state.players.find(p=>p.id==='p1')!.research,s.players[0].research);
 assert.equal(o.players[0].research.length,6);assert.ok(o.board.some(c=>c.spaceshipId));assert.deepEqual(s,before);
 const changed=structuredClone(s);[changed.players[0].research.science,changed.players[0].research.economy]=[2,1];
 const a=contentFingerprint(observeGame(changed));[changed.players[0].research.science,changed.players[0].research.economy]=[1,2];
 assert.notEqual(contentFingerprint(observeGame(changed)),a,'equal total research is not equal strategic state');
 const old=contentFingerprint(observeGame(changed));changed.structures[0].position.q++;assert.notEqual(contentFingerprint(observeGame(changed)),old,'positions cannot collapse into colony totals');
 o.state.players[0].resources.ore=0;o.state.main.used.push('fake');assert.deepEqual(s,before,'observation is detached');
});
test('observation excludes history, revision counters, names, display color and income prose',()=>{
 const s=fixture(),o=observeGame(s);s.action.turn+=99;s.main.revision+=50;s.round.revision++;
 s.history=[{description:'PRIVATE DISPLAY TEXT'} as any];s.players[0].color='PRIVATE COLOR';s.players[0].number=99;
 for(const r of s.round.incomeRecords)for(const source of r.sources)source.name='PRIVATE INCOME';
 assert.deepEqual(observeGame(s),o);assert.ok(!JSON.stringify(o).includes('PRIVATE'));
 assert.throws(()=>observeGame(s,'unknown'));
 const changed=structuredClone(s);changed.main.used.push('power-ore');assert.notDeepEqual(observeGame(changed),o);
 changed.main.used=[];changed.main.postAction=true;assert.notDeepEqual(observeGame(changed),o);
});
for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4] as const)test(`${mode}/${count} expanded candidates: legal, deterministic, bounded, preserve default families`,()=>{
 const s=fixture(mode,count),before=structuredClone(s);
 const batch=generateCandidates(s,'p1',{maxCandidates:1000,maxExpandedChecks:1500});
 assert.deepEqual(generateCandidates(s,'p1',{maxCandidates:1000,maxExpandedChecks:1500}),batch);
 assert.equal(batch.report.exhaustive,false);assert.ok(batch.report.expandedLegal>0);
 for(const c of batch.candidates)assert.equal(previewGameAction(s,c.action).legal,true);
 const families=new Set(batch.candidates.map(c=>candidateFamily(c.action)));
 for(const a of getLegalGameActions(s))assert.ok(families.has(candidateFamily(a)));
 const exchange=batch.candidates.find(c=>c.action.type==='FREE_ACTION'&&c.action.id==='knowledge-credit'&&c.action.count===4)!;assert.ok(exchange);
 const next=executeGameAction(s,exchange.action);assert.equal(next.players[0].resources.knowledge,11);assert.equal(next.players[0].resources.credits,30,'resource cap stays engine-owned');
 assert.deepEqual(s,before);
 const small=generateCandidates(s,'p1',{maxCandidates:3,maxExpandedChecks:1});assert.equal(small.candidates.length,3);assert.ok(small.report.omittedLegal>0&&small.report.omittedFamilies.length>0);assert.ok(small.report.omissions.includes('candidate-limit'));
});
test('Gaia project offers every affordable token/Brainstone allocation and distinguishes spending the stone',()=>{
 const s=fixture('base',2,'taklons');s.players[0].power={bowls:[2,2,2],brainstone:2};
 const batch=generateCandidates(s,'p1',{maxCandidates:1000,maxExpandedChecks:5000});
 const a=batch.candidates.find(c=>c.action.type==='GAIA_PROJECT')!.action;assert.equal(a.type,'GAIA_PROJECT');
 const tokens=batch.candidates.filter(c=>c.action.type==='GAIA_PROJECT'&&key(c.action.position)===key(a.position)&&c.source==='token-allocation');
 assert.deepEqual(new Set(tokens.map(c=>JSON.stringify((c.action as any).tokens))),new Set(tokenCombinations(s.players[0],4).map(x=>JSON.stringify(x))));
 for(const use of [true,false])assert.ok(batch.candidates.some(c=>c.action.type==='FREE_ACTION'&&c.action.id==='power-credit'&&c.action.useBrainstone===use));
 const stone=tokens.find(c=>(c.action as any).tokens[3]===1)!;assert.equal(executeGameAction(s,stone.action).players[0].power.brainstone,'gaia');
});
function star(s:GameState){
 const cells=getCells(s.map),center=cells.find(c=>!c.planet&&c.kind!=='Interspace'&&cells.filter(x=>distance(c,x)===1).length===6)!;
 const ring=cells.filter(c=>distance(c,center)===1);let selected:typeof ring=[];
 outer:for(const a of ring)for(const b of ring.filter(x=>distance(x,a)===2))for(const c of ring.filter(x=>distance(x,a)===2&&distance(x,b)===2)){selected=[a,b,c];break outer;}
 s.structures=selected.map((c,i)=>({id:`fed-${i}`,ownerId:'p1',position:{q:c.q,r:c.r},type:i===0?'planetaryInstitute':'tradingStation'}));
 s.planetOverrides=selected.filter(c=>!c.planet).map(c=>({position:{q:c.q,r:c.r},planet:'gaia'}));
 return center;
}
for(const mode of ['base','lost-fleet'] as const)test(`${mode}: finds an indispensable one-satellite federation missing from defaults`,()=>{
 const s=fixture(mode);const center=star(s);assert.ok(!getLegalGameActions(s).some(a=>a.type==='FORM_FEDERATION'));
 const before=structuredClone(s),batch=generateCandidates(s,'p1',{maxCandidates:1000,maxExpandedChecks:3000});
 const route=batch.candidates.find(c=>c.action.type==='FORM_FEDERATION'&&c.action.satellites.length===1&&key(c.action.satellites[0])===key(center))!;assert.ok(route);
 const next=executeGameAction(s,route.action);assert.equal(next.main.pending[0].kind,'federation-token');assert.equal(next.main.federations.length,1);assert.deepEqual(s,before);
 assert.ok(batch.report.omissions.includes('federation-rooted-path-heuristic'));
 s.players[0].power.bowls=[0,0,0];assert.ok(!generateCandidates(s,'p1').candidates.some(c=>c.action.type==='FORM_FEDERATION'));
});
test('Ivits route includes old federation satellites and stations; engine owns QIC cost and extension threshold',()=>{
 const s=fixture('base',2,'ivits'),center=star(s);s.spaceStations=[{ownerId:'p1',position:{q:center.q,r:center.r}}];
 let batch=generateCandidates(s,'p1',{maxCandidates:1000});
 assert.ok(batch.candidates.some(c=>c.action.type==='FORM_FEDERATION'&&c.action.satellites.length===0),'station connects the first federation without tokens');
 s.main.federations=[{ownerId:'p1',structures:s.structures.map(x=>x.id),satellites:[],stations:[{q:center.q,r:center.r}]}];s.main.federationTokens.p1=[{id:'ore',green:true,source:'federation'}];
 batch=generateCandidates(s,'p1',{maxCandidates:1000});assert.ok(!batch.candidates.some(c=>c.action.type==='FORM_FEDERATION'),'old federation alone does not meet 14');
});
test('pending choices and passed player responses keep engine ownership; no free actions during input',()=>{
 const s=fixture('lost-fleet',2,'taklons');s.main.passed=['p2'];s.action.pendingPower=[{playerId:'p2',power:2}];
 assert.equal(generateCandidates(s,'p1').candidates.length,0);
 const response=generateCandidates(s,'p2');assert.ok(response.candidates.length>0);assert.ok(response.candidates.every(c=>c.action.type==='RESOLVE_POWER'));
 s.action.pendingPower=[];s.main.pending=[{playerId:'p1',kind:'technology'}];
 assert.ok(generateCandidates(s,'p1').candidates.every(c=>c.action.type==='CHOOSE_TECH'));
});
test('v2 records candidate provenance; v1 remains selectable without changing a running policy',()=>{
 const s=fixture(),settings={policyVersion:BASELINE_VERSION,seed:'test',maxCandidates:160,timeoutMs:15000};
 const d=chooseAiDecision(s,settings);assert.equal(d.analysis.observation?.perspective,'p1');assert.ok(d.analysis.candidateBatches?.length);
 assert.ok(d.analysis.candidateBatches!.every(b=>b.candidates.length===b.report.returned));
 const old=chooseAiDecision(s,{...settings,policyVersion:'baseline-v1'});assert.equal(old.analysis.policyVersion,'baseline-v1');assert.equal(old.analysis.candidateBatches,undefined);
 assert.throws(()=>generateCandidates(s,'p1',{maxCandidates:0}));
});
test('all 18 factions retain every engine action family including institute abilities',()=>{
 for(const f of FACTIONS){
  const s=fixture('lost-fleet',2,f.id);
  const own=s.structures.find(x=>x.ownerId==='p1')!;own.type='planetaryInstitute';
  s.players[0].supply.planetaryInstitute=0;s.players[0].power.bowls=[3,4,6];
  const batch=generateCandidates(s,'p1',{maxCandidates:1000,maxExpandedChecks:1200});
  const retained=new Set(batch.candidates.map(c=>candidateFamily(c.action)));
  for(const a of getLegalGameActions(s,'p1'))assert.ok(retained.has(candidateFamily(a)),`${f.id}: ${candidateFamily(a)}`);
  assert.ok(batch.candidates.every(c=>previewGameAction(s,c.action).legal),f.id);
 }
});
test('expansion exploration and artifacts enumerate bowl allocations; Gaia range bonus also expands',()=>{
 for(const faction of ['nevlas','itars'] as const){
  const s=fixture('lost-fleet',2,faction),batch=generateCandidates(s,'p1',{maxCandidates:1000,maxExpandedChecks:5000});
  const explore=batch.candidates.filter(c=>c.action.type==='EXPLORE'&&c.action.ship==='twilight'&&c.source==='token-allocation');
  assert.equal(explore.length,3,faction); // remove one token from any of three populated bowls
  s.main.explored.p1=['twilight'];s.main.shipSlots.twilight=['p1'];
  const artifacts=generateCandidates(s,'p1',{maxCandidates:1000,maxExpandedChecks:5000}).candidates.filter(c=>c.action.type==='ARTIFACT'&&c.source==='token-allocation');
  assert.ok(artifacts.length>3);assert.ok(artifacts.every(c=>previewGameAction(s,c.action).legal));
 }
 const s=fixture();s.main.pending=[{playerId:'p1',kind:'range',bonus:{range:3}}];
 assert.ok(generateCandidates(s,'p1',{maxCandidates:1000,maxExpandedChecks:5000}).candidates.some(c=>c.action.type==='CHOOSE_RANGE'&&c.action.action==='gaia'&&c.source==='token-allocation'));
});
test('observation preserves spent actions, fleet slots, income choices and covered technology independently',()=>{
 const s=fixture('lost-fleet',2,'moweyds'),base=observeGame(s);
 assert.equal(base.players[0].availableShuttles,1,'starting T F Mars shuttle counts against the two-player supply');
 const variations=[
  (s:GameState)=>{s.main.technologies.p1=[{id:'income-credits',covered:true},{id:'mines-vp',covered:false,covers:'income-credits'}];},
  (s:GameState)=>{s.round.pendingIncome=[{id:'p1:board:tokens',playerId:'p1',source:'display',kind:'tokens',amount:1}];},
  (s:GameState)=>{s.players[0].gaiaPower++;},
  (s:GameState)=>{s.main.federationTokens.p1=[{id:'ore',green:false,source:'federation'}];},
  (s:GameState)=>{s.main.explored.p1.push('twilight');s.main.shipSlots.twilight.push('p1');}
 ];
 for(const mutate of variations){const next=structuredClone(s);mutate(next);assert.notDeepEqual(observeGame(next),base);}
});
