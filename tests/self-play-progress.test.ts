import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runSelfPlayBatch,validateBatchOptions} from '../server/self-play.ts';
import type {BatchOptions} from '../server/self-play.ts';
import {workerTiming,progressRates,formatBatchProgress} from '../server/self-play-progress.ts';
import type {BatchProgress} from '../server/self-play-progress.ts';
import {defaultSearch} from '../src/ai/search.ts';
import {SEARCH_POLICY} from '../src/ai/experience.ts';

const config=(out:string):BatchOptions=>({games:4,concurrency:2,mode:'base',players:2,seed:'batch-progress',out,progressSeconds:0,profile:{policyVersion:SEARCH_POLICY,maxCandidates:8,timeoutMs:15000,search:{...defaultSearch(),iterations:0}}});

test('long batches accept 1001 through 100000; invalid counts and log intervals fail before writing',async()=>{
 const out=mkdtempSync(join(tmpdir(),'gaia-batch-range-'));
 try{
  for(const games of [1001,10000,100000])validateBatchOptions({...config(out),games});
  for(const games of [0,100001,1.5,NaN,Infinity])await assert.rejects(runSelfPlayBatch({...config(out),games}),/설정/);
  for(const progressSeconds of [-1,3601,NaN,0.5])await assert.rejects(runSelfPlayBatch({...config(out),progressSeconds}),/progress-seconds/);
  assert.deepEqual(readdirSync(out),[]);
 }finally{rmSync(out,{recursive:true,force:true});}
});
test('progress persists consistent counters, failures and final snapshot without an interval',async()=>{
 const out=mkdtempSync(join(tmpdir(),'gaia-batch-progress-')),events:BatchProgress[]=[];
 try{
  const report=await runSelfPlayBatch(config(out),p=>events.push(p));
  assert.equal(report.failed,4);assert.equal(report.completed,0);
  assert.equal(events[0].event,'started');assert.equal(events[0].etaMs,null);
  assert.equal(events.filter(p=>p.event==='game-failed').length,4);assert.ok(events.filter(p=>p.event==='game-failed').every(p=>p.game?.failure));
  assert.equal(events.filter(p=>p.event==='progress').length,0);
  for(const [i,p] of events.entries()){
   assert.equal(p.finished,p.completed+p.failed);assert.equal(p.finished+p.running+p.queued,p.total);
   assert.equal(Object.values(p.rounds).reduce((a,b)=>a+b,0),p.running);
   if(i){assert.ok(p.finished>=events[i-1].finished);assert.ok(p.workerDecisions>=events[i-1].workerDecisions);}
  }
  const final=events.at(-1)!;assert.equal(final.event,'finished');assert.equal(final.etaMs,0);assert.equal(final.running,0);assert.equal(final.queued,0);
  assert.deepEqual(JSON.parse(readFileSync(join(out,'progress.json'),'utf8')),final);
  assert.deepEqual(readFileSync(join(out,'progress.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x)),events);
  const before=readFileSync(join(out,'progress.jsonl'),'utf8');await assert.rejects(runSelfPlayBatch(config(out)),/EEXIST/);assert.equal(readFileSync(join(out,'progress.jsonl'),'utf8'),before);
 }finally{rmSync(out,{recursive:true,force:true});}
});
test('ETA uses processed games, successful throughput excludes failures, terminal display handles days',()=>{
 assert.deepEqual(progressRates(0,0,10000,60000),{completedGamesPerHour:0,etaMs:null});
 assert.deepEqual(progressRates(8,10,100,600000),{completedGamesPerHour:48,etaMs:5400000});
 assert.equal(progressRates(8,10,10,600000).etaMs,0);
 const text=formatBatchProgress({event:'progress',timestamp:'test',total:10000,completed:8,failed:2,finished:10,running:10,queued:9980,elapsedMs:90061000,completedGamesPerHour:48,etaMs:null,workerDecisions:321,meanWorkerMs:1536,rounds:{setup:1,2:9}});
 assert.match(text,/1일 1시간 1분 1초/);assert.match(text,/处理|처리 10\/10000/);assert.match(text,/실패 2/);assert.match(text,/셋업:1/);assert.match(text,/계산 중/);assert.match(text,/1.54초/);
});
test('duration aggregation preserves mean and nearest-rank p95 within one ms without retaining every decision',()=>{
 const stats=workerTiming(),samples=Array.from({length:200},(_,i)=>(i%20)+0.25);
 for(let repeat=0;repeat<1000;repeat++)for(const x of samples)stats.add(x);
 const sorted=samples.sort((a,b)=>a-b),exact=sorted[Math.ceil(sorted.length*.95)-1];
 assert.equal(stats.snapshot().count,200000);assert.equal(stats.snapshot().meanMs,9.75);assert.equal(stats.p95(),Math.ceil(exact));assert.equal(stats.bucketCount(),20);
 assert.equal(workerTiming().p95(),0);assert.throws(()=>stats.add(NaN));
});
test('deadline recovery is visible in completed batch progress and survives replay export',async()=>{
 const out=mkdtempSync(join(tmpdir(),'gaia-deadline-progress-'));const events:BatchProgress[]=[];
 try{
  const report=await runSelfPlayBatch({...config(out),games:1,concurrency:1,profile:{policyVersion:SEARCH_POLICY,maxCandidates:8,timeoutMs:1,search:{...defaultSearch(),iterations:1,depth:1,rollout:0}}},p=>events.push(p));
  assert.equal(report.completed,1);assert.equal(report.failed,0);assert.ok(report.deadline.fallbacks>0);
  assert.equal(report.deadline.fallbacks,report.deadline.searchTimeouts+report.deadline.workerTimeouts);
  assert.deepEqual(events.at(-1)!.deadline,report.deadline);
  assert.match(formatBatchProgress(events.at(-1)!),/예비 행동/);
  assert.equal(readdirSync(out).filter(x=>x.endsWith('.record.json')).length,1);
 }finally{rmSync(out,{recursive:true,force:true});}
});
test('horizon progress labels measured next-round coverage and timeout counts',()=>{
 const p:BatchProgress={event:'progress',timestamp:'test',total:2,completed:0,failed:0,finished:0,running:2,queued:0,elapsedMs:1000,completedGamesPerHour:0,etaMs:null,workerDecisions:1,meanWorkerMs:1000,rounds:{1:2},horizon:{decisions:1,nextCandidates:12,nextReached:9,deepCandidates:12,deepReached:2,samples:20,timeouts:3,nextRate:.75,deepRate:1/6}};
 const text=formatBatchProgress(p);assert.match(text,/다음 행동 75%/);assert.match(text,/\+2R 17%/);assert.match(text,/전개 시간 제한 3\/20/);
 p.horizon!.nextRate=null;p.horizon!.deepRate=null;assert.match(formatBatchProgress(p),/다음 행동 — · \+2R —/);
});
