import {createHash} from 'node:crypto';
/** Read-only search benchmark. Does not create rooms, train, or change saved games. */
import {writeFileSync,mkdirSync,readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {createInitialGame,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers} from '../src/game/factions.ts';
import {generateMap} from '../src/map/state.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {ROUND_HORIZON_STRATEGY} from '../src/ai/planning-strategy.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
const flags=new Map<string,string>();for(let i=2;i<process.argv.length;i+=2){const k=process.argv[i],v=process.argv[i+1];if(!['--state','--seconds','--out'].includes(k)||!v||flags.has(k))throw new Error('옵션: --state GameState.json --seconds 30,60,120 --out report.json');flags.set(k,v);}
let state:GameState;
if(flags.has('--state'))state=JSON.parse(readFileSync(resolve(flags.get('--state')!),'utf8'));
else{
 state=createInitialGame(generateMap({rulesMode:'lost-fleet',playerCount:4,seed:'horizon-benchmark-01'}),createPlayers(['terrans','geodens','taklons','xenos']),'p1');
 while(currentStep(state)){const step=currentStep(state)!;state=applyInitialPlacement(state,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:state.placement.index,structureType:step.structureType,position:legalInitialCells(state)[0]});}
 while(state.round.phase!=='action')state=executeGameAction(state,getLegalGameActions(state)[0]);
}
const seconds=(flags.get('--seconds')??'30,60,120').split(',').map(Number);if(seconds.some(n=>!Number.isFinite(n)||n<1||n>120))throw new Error('seconds: 1~120');
const out=resolve(flags.get('--out')??'test-results/ai-round-horizon/benchmark.json');mkdirSync(dirname(out),{recursive:true});
const searchSources=Object.fromEntries(['search.ts','round-horizon.ts'].map(name=>[name,createHash('sha256').update(readFileSync(new URL(`../src/ai/${name}`,import.meta.url))).digest('hex')]));
const report={generatedAt:new Date().toISOString(),searchSources,strategy:ROUND_HORIZON_STRATEGY,fixture:flags.has('--state')?'supplied-game-state':'synthetic-legal-start-lost-fleet-4',stateFingerprint:contentFingerprint(state),results:[] as unknown[]};
for(const budget of seconds){
 const start=performance.now();try{
  const r=await chooseSearchDecision(state,{policyVersion:'mcts-retrieval-v1',seed:'horizon-comparison',timeoutMs:budget*1000,maxCandidates:80,search:{...defaultSearch(),strategyVersion:ROUND_HORIZON_STRATEGY,iterations:1024,depth:12,branching:12,rollout:0}});
  const search=r.analysis.search!,row={seconds:budget,wallMs:Math.round(performance.now()-start),iterations:search.iterations,treeCompletedTurns:search.completedActionDepth,budgetLimited:search.budgetLimited,coverage:search.roots[0].horizonCoverage,selected:search.roots[0].selected,roots:search.roots};report.results.push(row);console.log(JSON.stringify({...row,roots:undefined}));
 }catch(e){const row={seconds:budget,wallMs:Math.round(performance.now()-start),error:e instanceof Error?e.message:String(e)};report.results.push(row);console.log(JSON.stringify(row));process.exitCode=1;}
 writeFileSync(out,JSON.stringify(report,null,2)+'\n');
}
console.log(JSON.stringify({reportPath:out}));
