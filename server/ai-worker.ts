import {cacheEvaluator} from '../src/ai/evaluation-cache.ts';
import {parentPort,workerData} from 'node:worker_threads';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {chooseSearchDecision} from '../src/ai/search.ts';
import {SEARCH_POLICY} from '../src/ai/experience.ts';
import {qdrantRetriever} from './qdrant.ts';
import {encodeModelState,encodeModelActions} from '../src/ai/model-encoding.ts';
import type {ValueEvaluator} from '../src/ai/search.ts';
const pending=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void}>();let requestSequence=0;
parentPort!.on('message',m=>{if(m.kind!=='value-result')return;const p=pending.get(m.requestId);if(!p)return;pending.delete(m.requestId);m.error?p.reject(new Error(m.error)):p.resolve(m);});
async function decide({id,game,settings}:any){
 const encodedStates=new WeakMap<object,ReturnType<typeof encodeModelState>>();
 const evaluate:ValueEvaluator=cacheEvaluator(async (state,actions,afterStates)=>{
  if(!workerData.persistent)throw new Error('GPU 가치 평가는 작업자 풀에서 실행하세요.');
  let encoded=encodedStates.get(state);if(!encoded){encoded=encodeModelState(state,settings.search.encoderVersion);encodedStates.set(state,encoded);}
  const requestId=++requestSequence;
  const response=await new Promise<any>((resolve,reject)=>{pending.set(requestId,{resolve,reject});parentPort!.postMessage({kind:'value',id,requestId,version:settings.search.valueModelVersion,vector:encoded.vector,...(actions?{actions:encodeModelActions(state,actions,settings.search.encoderVersion,encoded!.perspective,afterStates)}:{})});});
  return {device:response.device,values:state.players.map(p=>response.values[encoded.relativePlayers.indexOf(p.id)]),...(response.returns?{returns:state.players.map(p=>response.returns[encoded!.relativePlayers.indexOf(p.id)])}:{}),...(response.wins?{wins:state.players.map(p=>response.wins[encoded.relativePlayers.indexOf(p.id)])}:{}),...(response.policy?{policy:response.policy}:{})};
 });
 try{parentPort!.postMessage({id,ok:true,decision:settings.policyVersion===SEARCH_POLICY?await chooseSearchDecision(game,settings,qdrantRetriever(),settings.search?.valueModelVersion?evaluate:undefined,workerData.checkpoints?decision=>parentPort!.postMessage({kind:'checkpoint',id,decision}):undefined):chooseAiDecision(game,settings)});}
 catch(e){parentPort!.postMessage({id,ok:false,code:e instanceof Error&&'code' in e?e.code:'engine-error',message:e instanceof Error?e.message:String(e)});}
}
if(workerData.persistent)parentPort!.on('message',m=>{if(m.kind!=='value-result')void decide(m);});else await decide(workerData);
