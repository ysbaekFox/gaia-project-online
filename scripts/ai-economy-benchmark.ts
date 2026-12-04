/** Fixed-state search-budget comparison, without mutating a recorded room. */
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadValueModel,createValueClient} from '../server/value-client.ts';
import {learningProfile,defaultLearning} from '../server/learning-loop.ts';
import {assertTrainingRecord} from '../server/policy-dataset.ts';
import {applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {chooseSearchDecision} from '../src/ai/search.ts';
import type {ValueEvaluator} from '../src/ai/search.ts';
import {encodeModelState,encodeModelAction} from '../src/ai/model-encoding.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
const [source,version,out]=process.argv.slice(2);if(!source||!version||!out)throw new Error('<완료 기록 경로> <모델 버전> <새 결과.json>');
const meta=loadValueModel(version),file=readdirSync(source).filter(f=>f.endsWith('.record.json')).sort()[0];if(!file)throw new Error('완료 기록 없음');
const record=JSON.parse(readFileSync(join(source,file),'utf8'));assertTrainingRecord(record);
let state:GameState=record.replay.initialState;const samples:GameState[]=[];
for(const decision of record.record.decisions)for(const request of decision.requests){
 if([1,3,6].includes(state.round.number)&&!samples.some(s=>s.round.number===state.round.number)&&state.round.phase==='action'&&!state.main.postAction&&!state.main.pending.length&&!state.action.pendingPower.length)samples.push(state);
 state=request.type==='place-initial-structure'?applyInitialPlacement(state,request):executeGameAction(state,request);
}
const client=createValueClient('cpu'),rows:any[]=[];
try{
 await client.ready;
 const cache=new WeakMap<GameState,ReturnType<typeof encodeModelState>>();
 const evaluate:ValueEvaluator=async(s,actions,afterStates)=>{
  let e=cache.get(s);if(!e){e=encodeModelState(s,meta.encoderVersion);cache.set(s,e);}
  const p=await client.predict(version,e.vector,actions?.map((a,i)=>encodeModelAction(s,a,meta.encoderVersion,e!.perspective,afterStates?.[i])));
  const reorder=(v:number[])=>s.players.map(player=>v[e!.relativePlayers.indexOf(player.id)]);
  return {...p,values:reorder(p.values),...(p.wins?{wins:reorder(p.wins)}:{}),...(p.returns?{returns:reorder(p.returns)}:{})};
 };
 for(const s of samples)for(const iterations of [16,64,128]){
  const before=contentFingerprint(s),start=performance.now();
  const d=await chooseSearchDecision(s,{...learningProfile({...defaultLearning,encoderVersion:meta.encoderVersion,strategyVersion:meta.strategyVersion,iterations,economyWeight:meta.economyWeight},version),seed:'fixed-economy-budget'},undefined,evaluate);
  if(contentFingerprint(s)!==before)throw new Error('원본 변경');
  rows.push({round:s.round.number,stateFingerprint:before,iterations,wallMs:performance.now()-start,requestDepth:d.analysis.search!.depth,completedActionDepth:d.analysis.search!.completedActionDepth,budgetLimited:d.analysis.search!.budgetLimited,omittedActionTypes:d.analysis.search!.omittedActionTypes,selected:d.analysis.search!.roots[0].selected});
 }
 writeFileSync(out,JSON.stringify({model:version,source:join(source,file),samples:samples.length,rows,claim:'fixed-state measurement, not strength evaluation'},null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(rows));
}finally{client.close();}
