/** Read-only frozen-state audit. No model training or live-run mutations. */
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {executeGameAction} from '../src/game/actions.ts';
import {applyInitialPlacement} from '../src/game/setup.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {encodeModelState} from '../src/ai/model-encoding.ts';
import {loadValueModel,createValueClient} from '../server/value-client.ts';
const [root,out]=process.argv.slice(2);const cycle=16;
const meta=JSON.parse(readFileSync(join(root,`cycle-${cycle}/model.json`),'utf8'));
const directory=join(root,`cycle-${cycle}/arena`),files=readdirSync(directory).filter(f=>f.endsWith('.room.json')).sort();
const samples:any[]=[],hist:any={};
for(const name of files){
 const room=JSON.parse(readFileSync(join(directory,name),'utf8')),candidate=room.seats.find((s:any)=>s.ai.search.valueVersion==='win-first-v1').playerId;
 for(const h of room.game.history){
  const role=h.playerId===candidate?'learner':'baseline',period=h.round<=3?'early':'late',key=`${role}:${period}`;
  const c=hist[key]??={actions:{},freeCounts:{},freeResourceChanges:{},chargeAccepted:0,chargeDeclined:0};
  const a=h.request;if(!a)continue;const id=`${a.type}:${a.id??a.ship??a.track??''}`;c.actions[id]=(c.actions[id]??0)+1;
  if(a.type==='FREE_ACTION'){c.freeCounts[a.id]=(c.freeCounts[a.id]??0)+(a.count??1);for(const delta of h.changes??[])if(delta.playerId===h.playerId)for(const [k,v] of Object.entries(delta.resources??{}))c.freeResourceChanges[k]=(c.freeResourceChanges[k]??0)+(v as number);}
  if(a.type==='RESOLVE_POWER')c[a.accept?'chargeAccepted':'chargeDeclined']++;
 }
 // First eight files, first main action in each round: outcome-independent sampling.
 if(files.indexOf(name)>=8)continue;
 let state=room.record.initialState;const seen=new Set<number>();
 for(const d of room.record.decisions){
  const trace=d.analysis?.search,rootTrace=trace?.roots?.[0];
  if(d.playerId===candidate&&state.round.phase==='action'&&!state.main.pending.length&&!state.action.pendingPower.length&&!state.main.postAction&&!seen.has(state.round.number)){
   seen.add(state.round.number);const available=generateCandidates(state,candidate,{maxCandidates:40}),rootTypes=[...new Set(rootTrace.visits.map((v:any)=>v.action.type))],allTypes=[...new Set(available.candidates.map(c=>c.action.type))];
   const encoded=encodeModelState(state,loadValueModel(meta.version).encoderVersion,candidate);
   samples.push({file:name,round:state.round.number,selected:rootTrace.selected,depth:trace.depth,actualIterations:trace.iterations,rootChoices:rootTrace.visits.length,returned:available.report.returned,omittedLegal:available.report.omittedLegal,rootTypes,availableTypes:allTypes,availableButNotInRoot:allTypes.filter(t=>!rootTypes.includes(t)),vector:encoded.vector,relativePlayers:encoded.relativePlayers,finalWins:encoded.relativePlayers.map(pid=>Number(room.game.players.find((p:any)=>p.id===pid).resources.vp===Math.max(...room.game.players.map((p:any)=>p.resources.vp)))),rootPredictedWin:rootTrace.visits.find((v:any)=>JSON.stringify(v.action)===JSON.stringify(rootTrace.selected))?.mean[room.game.players.findIndex((p:any)=>p.id===candidate)]});
  }
  for(const a of d.requests)state=a.type==='place-initial-structure'?applyInitialPlacement(state,a):executeGameAction(state,a);
 }
}
const client=createValueClient('cpu');await client.ready;
try{for(const s of samples){const prediction=await client.predict(meta.version,s.vector);s.predictedWins=prediction.wins;delete s.vector;}}
finally{client.close();}
const result={cycle,modelVersion:meta.version,sampling:'first 8 sorted arena room files, first eligible main action per round, independent of outcome',samples,hist};writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({positions:samples.length,missingTypes:samples.filter(s=>s.availableButNotInRoot.length).length,meanRootChoices:samples.reduce((n,s)=>n+s.rootChoices,0)/samples.length,meanDepth:samples.reduce((n,s)=>n+s.depth,0)/samples.length,hist},null,2));
