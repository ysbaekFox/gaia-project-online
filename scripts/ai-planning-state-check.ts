/** Same-weight fixed-state comparison. Never updates/activates either model. */
import {readFileSync,writeFileSync} from 'node:fs';
import {chooseSearchDecision} from '../src/ai/search.ts';
import {loadValueModel,createValueClient} from '../server/value-client.ts';
import {defaultLearning,learningProfile} from '../server/learning-loop.ts';
import {encodeModelState,encodeModelActions} from '../src/ai/model-encoding.ts';
import {cacheEvaluator} from '../src/ai/evaluation-cache.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
import {executeGameAction} from '../src/game/actions.ts';
const [oldVersion,newVersion,out]=process.argv.slice(2);if(!out)throw new Error('<v1 모델> <v2 모델> <새 결과.json>');
const old=loadValueModel(oldVersion),fresh=loadValueModel(newVersion);
if(old.weightsSha!==fresh.weightsSha)throw new Error('고정된 동일 가중치로 비교하세요.');
const client=createValueClient('cpu'),rows:any[]=[];
try{await client.ready;
 for(const name of ['itars-early-pass-before','itars-token-before'])for(const version of [oldVersion,newVersion]){
  const s=JSON.parse(readFileSync(`tests/fixtures/ai-planning/${name}.json`,'utf8')),before=contentFingerprint(s),meta=loadValueModel(version);
  const evaluate=cacheEvaluator(async(state,actions,after)=>{
   const e=encodeModelState(state,meta.encoderVersion),p=await client.predict(version,e.vector,actions?encodeModelActions(state,actions,meta.encoderVersion,e.perspective,after):undefined);
   const order=(v:number[])=>state.players.map(player=>v[e.relativePlayers.indexOf(player.id)]);
   return {...p,values:order(p.values),...(p.wins?{wins:order(p.wins)}:{}),...(p.returns?{returns:order(p.returns)}:{})};
  });
  const start=performance.now();const decision=await chooseSearchDecision(s,{...learningProfile({...defaultLearning,strategyVersion:meta.strategyVersion},version),seed:'planning-state-check'},undefined,evaluate);
  if(contentFingerprint(s)!==before)throw new Error('원본 변경');
  const requests=decision.command.kind==='placement'?[]:decision.command.kind==='action'?[decision.command.action]:decision.command.actions;
  let next=s;for(const a of requests)next=executeGameAction(next,a);
  const row={name,version,strategyVersion:meta.strategyVersion,stateFingerprint:before,wallMs:performance.now()-start,requests,analysis:decision.analysis,legal:true};rows.push(row);
  console.log(JSON.stringify({name,strategy:meta.strategyVersion,ms:row.wallMs,requests,iterations:decision.analysis.search?.iterations,continuations:decision.analysis.search?.ownActionContinuations}));
 }
 writeFileSync(out,JSON.stringify({sameWeights:true,weightsSha:old.weightsSha,device:'cpu',rows},null,2)+'\n',{flag:'wx'});
}finally{client.close();}
