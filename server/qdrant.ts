import {spawn} from 'node:child_process';
import {resolve,join,delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';
import {aiRoot,loadDataset,verifyDataset} from './ai-store.ts';
import type {Neighbor,RetrievalQuery,Retriever} from '../src/ai/experience.ts';
export function qdrantCall(request:Record<string,unknown>,timeoutMs=8000):Promise<unknown>{
 return new Promise((done,fail)=>{
  const python=process.env.GAIA_AI_PYTHON??'python3';
  const child=spawn(python,[fileURLToPath(new URL('./qdrant-bridge.py',import.meta.url))],{env:{...process.env,PYTHONPATH:[resolve('.local/ai-python'),process.env.PYTHONPATH].filter(Boolean).join(delimiter)},stdio:['pipe','pipe','pipe']});
  let out='',error='';const timer=setTimeout(()=>{child.kill();fail(new Error('Qdrant 조회 시간 제한'));},timeoutMs);
  child.stdout.on('data',c=>{out+=c;if(out.length>32*1024*1024){child.kill();fail(new Error('Qdrant 응답이 너무 큽니다.'));}});child.stderr.on('data',c=>error+=c.toString().slice(0,1000));
  child.once('error',e=>{clearTimeout(timer);fail(e);});
  child.once('close',()=>{clearTimeout(timer);try{const value=JSON.parse(out);if(!value.ok)throw new Error(value.error);done(value.result);}catch(e){fail(new Error(`Qdrant 연결 실패: ${e instanceof Error?e.message:error}`));}});
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({...request,timeoutSeconds:Math.ceil(timeoutMs/1000)}));
 });
}
export function qdrantRetriever(root=aiRoot()):Retriever{return async(query:RetrievalQuery)=>{
 loadDataset(root,String(query.must.datasetVersion));
 return await qdrantCall({op:'query',path:join(root,'qdrant'),...query}) as Neighbor[];
};}
export async function indexDataset(root:string,version:string){const manifest=verifyDataset(root,version);
 const result=await qdrantCall({op:'index',path:join(root,'qdrant'),collection:`gaia_${version}`,size:manifest.vectorSize,pointsFile:join(root,'datasets',version,'points.jsonl')},300000) as {count:number};
 if(result.count!==manifest.train)throw new Error('Qdrant 적재 개수가 데이터셋과 다릅니다.');return result;
}
