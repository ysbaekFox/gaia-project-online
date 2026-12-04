import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {structurePower} from '../src/game/effects.ts';
import {minimumFederationRoute} from '../src/ai/federation-route.ts';
import {federationProposals,DEFAULT_ROUTE_BUDGET} from '../src/ai/federation-candidates.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {federationCostReasons,federationCost,federationRouteHint} from '../src/ai/federation-cost.ts';
import {multiFederationSubsetCost} from '../src/ai/multi-federation.ts';
import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
import {screenedAdvice} from '../src/ai/screened-evaluation.ts';
import {frontierActionScore} from '../src/ai/frontier-rollout.ts';
import {cachedTacticalEffect} from '../src/ai/technology-choices.ts';
type Federation=Extract<GameAction,{type:'FORM_FEDERATION'}>;
const fixture=(name:string)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-federation-cost/${name}.json`,import.meta.url),'utf8')) as {state:GameState;request:Federation};
function alternatives(s:GameState,id:string){
 return federationProposals(s,id,DEFAULT_ROUTE_BUDGET,()=>{},ids=>multiFederationSubsetCost(s,id,ids)).actions.filter((a):a is Federation=>a.type==='FORM_FEDERATION'&&previewGameAction(s,a).legal);
}

test('minimum route witnesses agree with exhaustive connectors, including branches and blocked paths',()=>{
 // Small arbitrary graphs exercise the solver independently of its DP formula.
 for(let seed=1;seed<=48;seed++){
  let random=seed;const next=()=>{random=(Math.imul(random,1664525)+1013904223)>>>0;return random/2**32;};
  const n=9,adj:number[][]=Array.from({length:n},()=>[]),zero=new Set([0,3,7]),targets=[0,3,7];
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)if(next()<.25){adj[i].push(j);adj[j].push(i);}
  const optional=adj.flatMap((_,i)=>zero.has(i)?[]:[i]);
  const connected=(sat:number[])=>{const allowed=new Set([...zero,...sat]),seen=new Set([0]),queue=[0];for(const i of queue)for(const j of adj[i])if(allowed.has(j)&&!seen.has(j)){seen.add(j);queue.push(j);}return targets.every(i=>seen.has(i));};
  let best=Infinity;
  for(let mask=0;mask<1<<optional.length;mask++){const sat=optional.filter((_,i)=>mask&(1<<i));if(sat.length<best&&connected(sat))best=sat.length;}
  const route=minimumFederationRoute(adj,zero,targets,()=>{});
  assert.equal(route?.length??Infinity,best,`graph ${seed}`);if(route)assert.ok(connected(route));
 }
});
test('minimum-route work honors the decision deadline',()=>{
 assert.throws(()=>minimumFederationRoute([[1],[0,2],[1]],new Set([0,2]),[0,2],()=>{throw new Error('deadline');}),/deadline/);
});
for(const [name,before,after] of [['nine-satellites',9,6],['four-satellites',4,3]] as const){
 test(`recorded ${name}: cheaper seven-power group survives default budget and complete evaluation`,()=>{
  const {state:s,request:old}=fixture(name),copy=structuredClone(s),id=old.playerId;
  assert.ok(previewGameAction(s,old).legal);assert.equal(old.satellites.length,before);
  const candidates=alternatives(s,id),cheap=candidates[0];assert.ok(cheap);assert.equal(cheap.satellites.length,after);
  assert.equal(s.structures.filter(x=>cheap.structureIds.includes(x.id)).reduce((v,x)=>v+structurePower(s,x),0),7);
  const oldNext=executeGameAction(s,old),next=executeGameAction(s,{...cheap,holdTurn:true});
  const stock=(x:GameState)=>x.players.find(p=>p.id===id)!.power.bowls.reduce((v,n)=>v+n,0);
  assert.equal(stock(next)-stock(oldNext),before-after);
  const full=scoringConversionAdvice(s,id,cheap,next),screened=screenedAdvice(s,id,cheap,next);
  assert.equal(full.score,screened.score);assert.equal(frontierActionScore(s,id,cheap,next),full.score);
  assert.ok(full.score>scoringConversionAdvice(s,id,old,oldNext).score);
  for(const [k,v] of Object.entries(federationCostReasons(s,id,cheap)))assert.equal(full.reasons[k],v);
  const completed=cachedTacticalEffect(s,id,cheap)!;assert.ok(completed.actions.some(a=>a.type==='CHOOSE_FEDERATION'));
  let replay=s;for(const a of completed.actions){assert.ok(previewGameAction(replay,a).legal);replay=executeGameAction(replay,a);}
  assert.equal(replay.main.pending.length,0);assert.equal(replay.main.federations.at(-1)!.satellites.length,after);
  const generated=generateCandidates(s,id,{maxCandidates:80,maxExpandedChecks:128,rank:a=>a.type==='FORM_FEDERATION'?federationRouteHint(s,id,a):0,federationSubsetCost:ids=>multiFederationSubsetCost(s,id,ids)});
  assert.ok(generated.candidates.some(c=>c.action.type==='FORM_FEDERATION'&&c.action.satellites.length===after));
  assert.deepEqual(s,copy);
 });
}
test('satellite objective does not erase replacement cost; a depleted power cycle costs more',()=>{
 const {state:s,request:a}=fixture('nine-satellites'),id=a.playerId;
 const goal=structuredClone(s);goal.main.finalScoring=['satellites'];
 const noGoal=structuredClone(s);noGoal.main.finalScoring=['structures'];
 assert.deepEqual(federationCostReasons(goal,id,a),federationCostReasons(noGoal,id,a));
 const rich=structuredClone(s);rich.players.find(p=>p.id===id)!.power.bowls=[20,2,0];
 assert.ok(federationCost(s,id,a)>federationCost(rich,id,a));
 const free={...a,satellites:[],tokens:[0,0,0,0]};assert.equal(federationCost(s,id,free),0);
});
test('Hive spends QIC, and deleting the Taklons brainstone has an explicit cost',()=>{
 const {state:s,request:a}=fixture('four-satellites'),id=a.playerId;
 const hive=structuredClone(s);hive.players.find(p=>p.id===id)!.factionId='ivits';
 const h=federationCostReasons(hive,id,a);assert.ok(h.federationQicOpportunity<0);assert.equal(h.federationCycle,undefined);
 const taklons=structuredClone(s),p=taklons.players.find(p=>p.id===id)!;p.factionId='taklons';p.power.brainstone=2;p.power.bowls=[6,0,0];
 const ordinary={...a,tokens:[4,0,0,0]},brain={...a,tokens:[3,0,0,1]};
 assert.ok(federationCost(taklons,id,brain)>federationCost(taklons,id,ordinary));
 assert.ok(federationCostReasons(taklons,id,brain).federationBrainstone<0);
});
test('the real two-token federation reward replenishes the depleted cycle',()=>{
 const {state:s,request:a}=fixture('nine-satellites'),id=a.playerId;
 const formed=executeGameAction(s,{...a,holdTurn:true});
 const choice:GameAction={type:'CHOOSE_FEDERATION',playerId:id,id:'tokens',turn:formed.action.turn,revision:formed.main.revision,holdTurn:true};
 assert.ok(previewGameAction(formed,choice).legal);const rewarded=executeGameAction(formed,choice);
 assert.ok(federationCostReasons(s,id,a,rewarded).federationCycle>federationCostReasons(s,id,a,formed).federationCycle);
 assert.equal(federationCostReasons(s,id,a,rewarded).satellites,federationCostReasons(s,id,a,formed).satellites);
});
