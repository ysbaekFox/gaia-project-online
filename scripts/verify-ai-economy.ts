/** Collect completed 11G verification artifacts; never modifies original games/models. */
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {replayGame} from '../src/game/replay.ts';
import {aiRoot,stable} from '../server/ai-store.ts';
import {loadValueModel} from '../server/value-client.ts';
import {terminalUtilities,ECONOMY_TARGET} from '../src/ai/economy-objective.ts';
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
const roots=['economy-v1-smoke','economy-v1-pilot','economy-v1-ablation','economy-v1-final-smoke'].map(p=>join('.local/ai-learning',p));
const modes=read('.local/ai-learning/economy-v1-modes/verification.json');
let games=0,rows=0;const runs:any[]=[];
function auditGames(dir:string){
 for(const name of readdirSync(dir).filter(f=>f.endsWith('.record.json'))){
  const record=read(join(dir,name));assert.equal(record.record.status,'completed');assert.equal(record.finalState.round.phase,'ended');
  assert.equal(stable(replayGame(record.replay)),stable(record.finalState));games++;
 }
}
for(const root of roots){
 const status=read(join(root,'status.json'));assert.equal(status.stage,'finished',root);
 const cp=read(join(root,'checkpoint.json')),config=read(join(root,'config.json')).options;const cycles:any[]=[];
 for(let i=1;i<=cp.completedCycles;i++){
  const dir=join(root,`cycle-${i}`),model=read(join(dir,'model.json')),meta=loadValueModel(model.version),parent=loadValueModel(meta.parentVersion);
  assert.equal(meta.target,ECONOMY_TARGET);assert.equal(meta.economyWeight,config.economyWeight);
  assert.ok(meta.selection.bestEpoch>=0);if(!meta.selection.parentRetained)assert.notEqual(meta.weightsSha,parent.weightsSha);
  const dataset=read(join(dir,'dataset.json')),data=read(join(aiRoot(),'policy-datasets',dataset.version,'manifest.json'));assert.equal(data.target,ECONOMY_TARGET);
  for(const line of readFileSync(join(aiRoot(),'policy-datasets',dataset.version,'rows.jsonl'),'utf8').trim().split('\n')){
   const r=JSON.parse(line),u=terminalUtilities(r.finalScores);assert.deepEqual(r.terminalUtilities,u);
   for(let p=0;p<u.length;p++){assert.ok(Math.abs(r.shapedReturns[p]-(u[p]-config.economyWeight*r.potential[p]))<1e-9);assert.ok(Math.abs(r.transition[p].delta-config.economyWeight*(r.transition[p].nextPotential-r.potential[p]))<1e-9);}rows++;
  }
  const collection=read(join(dir,'self-play/report.json')),arena=read(join(dir,'arena/arena.json'));
  assert.equal(collection.failed,0);assert.equal(arena.failed,0);
  auditGames(join(dir,'self-play'));auditGames(join(dir,'arena'));
  cycles.push({cycle:i,model:model.version,parent:meta.parentVersion,weightsChanged:meta.weightsSha!==parent.weightsSha,selection:meta.selection,dataset:dataset.version,rows:dataset.rows,collection:{completed:collection.completed,wallMs:collection.wallMs,scores:collection.results.map((r:any)=>r.scores)},arena:{completed:arena.completed,wallMs:arena.wallMs,jointWinRate:arena.jointWinRate,meanVP:arena.meanVP,maxVP:arena.maxVP,reached150Rate:arena.reached150Rate,winnerMeanVP:arena.winnerMeanVP,winnerReached150Rate:arena.winnerReached150Rate,gate:arena.gate}});
 }
 runs.push({root,config,cycles});
}
for(const mode of modes.reports){assert.equal(mode.failed,0);auditGames(join('.local/ai-learning/economy-v1-modes',`${mode.mode}-${mode.players}`));}
const report={date:'2026-11-25',objective:'win-score-economy-v1',tests:{fullNodeBeforeFinalSearchAdjustment:{passed:689,failed:0},finalFocusedNode:{passed:21,failed:0},python:{legacyWin:3,economy:4,value:5,policy:3},build:true,typecheck:true},gamesReplayed:games,shapedRowsVerified:rows,runs,modes,searchBudgets:'test-results/ai-economy/search-budgets.json',notes:['Pilot and ablation used the initial candidate-selection implementation; final-smoke also verifies the subsequent reserved-random-slot fix and score-gate reporting.','One evaluation setup per experiment; these are integration/initial measurements, not evidence of playing strength.','Two-generation resume and interrupted-room prefix preservation verified.','Timing measured while other verification jobs were running.'],unverified:['Long-run improvement and 150-point performance','Actual GPU performance','Migration/reanalysis of legacy records into the new economic objective','Every faction-specific late-game strategic interaction'],globalActivation:false};
mkdirSync('test-results/ai-economy',{recursive:true});writeFileSync('test-results/ai-economy/report.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({games,rows,runs:runs.map(r=>({root:r.root,cycles:r.cycles.map((c:any)=>({cycle:c.cycle,meanVP:c.arena.meanVP,maxVP:c.arena.maxVP,winRate:c.arena.jointWinRate}))}))}));
