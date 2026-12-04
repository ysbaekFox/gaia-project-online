/** Read-only initial-placement search benchmark; never loads credentials or changes a room. */
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import type {GameState} from '../src/game/setup.ts';
import {currentStep,applyInitialPlacement} from '../src/game/setup.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {SETUP_SEARCH_STRATEGY,FEDERATION_PLANNING_STRATEGY,EXPANSION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {defaultExploration} from '../src/ai/exploration.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
const flags=new Map<string,string>();for(let i=2;i<process.argv.length;i+=2){const k=process.argv[i],v=process.argv[i+1];if(!['--state','--seconds','--out','--seed','--exploration','--strategy-version'].includes(k)||!v||flags.has(k))throw new Error('옵션: --state GameState.json --seconds 60,120 --out report.json --seed setup-search --exploration true|false');flags.set(k,v);}
const source=resolve(flags.get('--state')??'tests/fixtures/ai-opening/bal-taks-setup.json'),raw=JSON.parse(readFileSync(source,'utf8')),state:GameState=raw.state??raw;
if(!currentStep(state))throw new Error('초기 배치 단계의 GameState가 필요합니다.');
const seconds=(flags.get('--seconds')??'60').split(',').map(Number);if(seconds.some(n=>!Number.isFinite(n)||n<1||n>120))throw new Error('seconds: 1~120');
const exploration=flags.get('--exploration')??'false';if(!['true','false'].includes(exploration))throw new Error('exploration: true|false');
const seed=flags.get('--seed')??'setup-search-20',out=resolve(flags.get('--out')??'test-results/ai-setup-search/benchmark.json');mkdirSync(dirname(out),{recursive:true});
const fingerprint=contentFingerprint(state),sources=Object.fromEntries(['search.ts','setup-horizon.ts','round-horizon.ts','expansion-strategy.ts','expansion-opportunities.ts'].map(n=>[n,createHash('sha256').update(readFileSync(new URL(`../src/ai/${n}`,import.meta.url))).digest('hex')]));
const strategy=flags.get('--strategy-version')??SETUP_SEARCH_STRATEGY;if(![SETUP_SEARCH_STRATEGY,FEDERATION_PLANNING_STRATEGY,EXPANSION_STRATEGY].includes(strategy))throw new Error('strategy-version: expert-strategy-v20/v21/v22');
const report={generatedAt:new Date().toISOString(),strategy,stateFingerprint:fingerprint,source,seed,exploration:exploration==='true',sources,results:[] as unknown[]};
for(const budget of seconds){const start=Date.now();try{
 const r=await chooseSearchDecision(state,{policyVersion:'mcts-retrieval-v1',seed,timeoutMs:budget*1000,maxCandidates:80,search:{...defaultSearch(),strategyVersion:strategy,iterations:1024,depth:12,branching:12,rollout:0,...(exploration==='true'?{exploration:defaultExploration()}:{})}});
 if(r.command.kind!=='placement')throw new Error('배치 요청이 아닙니다.');applyInitialPlacement(state,r.command.action);if(contentFingerprint(state)!==fingerprint)throw new Error('입력 상태가 변경되었습니다.');
 const search=r.analysis.search!,row={seconds:budget,wallMs:Date.now()-start,treeDepth:search.depth,iterations:search.iterations,coverage:search.roots[0].setupCoverage,selected:r.command.action,roots:search.roots};report.results.push(row);console.log(JSON.stringify({...row,roots:undefined}));
 }catch(e){const row={seconds:budget,wallMs:Date.now()-start,error:e instanceof Error?e.message:String(e)};report.results.push(row);console.log(JSON.stringify(row));process.exitCode=1;}
 writeFileSync(out,JSON.stringify(report,null,2)+'\n');
}
console.log(JSON.stringify({reportPath:out}));
