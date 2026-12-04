import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supportedSelection} from '../src/ai/selection-support.ts';
import type {SelectionEvidence} from '../src/ai/selection-support.ts';
import type {HorizonSample} from '../src/ai/round-horizon.ts';
import {evidencePolicyWeights,validatedEvidencePolicy,sampleIndex} from '../src/ai/exploration.ts';
import {seededRandom} from '../src/map/state.ts';
import {initialPlacementEvaluation} from '../src/ai/placement.ts';
import {previewGameAction,executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {applyInitialPlacement} from '../src/game/setup.ts';
const fixture=(name:string)=>JSON.parse(readFileSync(new URL(`./fixtures/ai-selection-support/${name}.json`,import.meta.url),'utf8'));
for(const name of ['hive-placement','nevlas-pass'])test(`recorded ${name}: unsupported weak choice gets zero probability across 10,000 draws`,()=>{
 const f=fixture(name),root=f.analysis.search.roots[0],original=structuredClone(root),actor=f.state.players.findIndex((p:any)=>p.id===root.playerId);
 const rows:SelectionEvidence[]=root.visits.map((r:any)=>({...r,score:r.guidance.score,mean:r.mean[actor]}));
 const selected=rows.findIndex(r=>JSON.stringify(r.action)===JSON.stringify(root.selected));assert.ok(selected>=0);
 const out=supportedSelection(rows,evidencePolicyWeights(root.visits),1);
 assert.ok(root.visits[selected].probability>0);assert.equal(out.probabilities[selected],0);
 assert.ok(out.probabilities.filter(p=>p>0).length>=2);assert.ok(Math.abs(out.probabilities.reduce((a,b)=>a+b)-1)<1e-12);
 const random=seededRandom(name);for(let i=0;i<10000;i++)assert.ok(out.probabilities[sampleIndex(out.probabilities,random)]>0);
 assert.deepEqual(root,original);validatedEvidencePolicy(root.visits);
});
const action=(type:'PASS'|'END_TURN')=>({type,playerId:'p1',turn:1,revision:1,boosterId:'base-01'} as const);
const rows=():SelectionEvidence[]=>[{action:action('END_TURN'),visits:2,score:20,mean:.4},{action:action('PASS'),visits:2,score:0,mean:.6}];
const sample=(targetRound=2,reached=true):HorizonSample=>({targetRound,reachedRound:reached?targetRound:1,completedOwnActions:reached?1:0,requests:20,reached,terminal:false,stop:reached?'target':'time',incomeRounds:[],gaiaRounds:[],ownActionsByRound:{}});
test('strong repeated comparable continuations can overturn the guide; partial, mismatched or single completions cannot',()=>{
 const r=rows();r[0].horizon=[sample(),sample()];r[1].horizon=[sample(),sample()];
 assert.ok(supportedSelection(r,[1,2],1).probabilities[1]>0);
 for(const samples of [[sample()],[sample(3),sample(3)],[sample(2,false),sample(2,false)]]){r[1].horizon=samples;assert.equal(supportedSelection(r,[1,2],1).probabilities[1],0);}
 r[1].horizon=[sample(),sample()];r[1].mean=NaN;assert.equal(supportedSelection(r,[1,2],1).probabilities[1],0);
 r[1].mean=.3;assert.equal(supportedSelection(r,[1,2],1).probabilities[1],0);
});
test('legitimate best pass and competitive randomness remain; deterministic choice also respects exclusions',()=>{
 const r=rows();assert.deepEqual(supportedSelection(r,[1,100],0).probabilities,[1,0]);
 r[1].score=21;assert.ok(supportedSelection(r,[1,2],1).probabilities.every(p=>p>0));
 r[0].score=0;assert.deepEqual(supportedSelection(r,[1,2],1).probabilities,[0,1]);
 assert.throws(()=>supportedSelection(r,[1],1));
});
test('Hive institute receives no fictitious trading-station discount; real opponent contact remains valuable',()=>{
 const {state,selected}=fixture('hive-placement'),original=structuredClone(state),pos={q:4,r:-1};
 const near=initialPlacementEvaluation(state,'p4',pos);assert.equal(near.tradingCredits,null);assert.deepEqual(near.nearbyOpponents,['p2']);
 const far=structuredClone(state);far.structures=far.structures.filter((x:any)=>x.ownerId!=='p2');
 const alone=initialPlacementEvaluation(far,'p4',pos);assert.equal(alone.tradingCredits,null);assert.ok(near.score>alone.score);assert.ok(near.score-alone.score<=8);
 const placed=applyInitialPlacement(state,{...selected,position:pos});assert.equal(placed.placement.status,'complete');assert.deepEqual(state,original);
});
test('Nevlas actual pass state can legally invest remaining resources; PASS legality is untouched',()=>{
 const {state}=fixture('nevlas-pass'),original=structuredClone(state),legal=getLegalGameActions(state,'p2');
 const pass=legal.find((a:any)=>a.type==='PASS')!;assert.equal(previewGameAction(state,pass).legal,true);
 const upgrade=legal.find((a:any)=>a.type==='UPGRADE'&&a.position.q===1&&a.position.r===3)!;
 assert.ok(upgrade);const next=executeGameAction(state,{...upgrade,holdTurn:true});
 const p=next.players.find((p:any)=>p.id==='p2')!;assert.equal(p.resources.ore,5);assert.equal(p.resources.credits,14);assert.deepEqual(state,original);
});
