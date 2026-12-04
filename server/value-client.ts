import {SCORING_CONVERSION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {SCORING_CONVERSION_POTENTIAL} from '../src/ai/scoring-conversion.ts';
import {TECHNOLOGY_RETURN_STRATEGY} from '../src/ai/planning-strategy.ts';
import {TECHNOLOGY_RETURN_POTENTIAL} from '../src/ai/technology-return.ts';
import {isPlanningStrategy,PLANNING_POTENTIAL,supportedStrategy} from '../src/ai/planning-strategy.ts';
import {encodingContract} from '../src/ai/model-encoding.ts';
import {ECONOMY_VERSION,ECONOMY_TARGET} from '../src/ai/economy-objective.ts';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join,resolve,delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {aiRoot} from './ai-store.ts';
import {validateSnapshotVersions} from '../src/game/compatibility.ts';
import {ACTION_ENCODER_VERSION,ACTION_VECTOR_SIZE} from '../src/ai/action-encoding.ts';
import {ENCODER_VERSION,VECTOR_SIZE} from '../src/ai/encoding.ts';

export const valuePython=()=>process.env.GAIA_AI_PYTHON??'python3';
export const valueScript=fileURLToPath(new URL('./value-model.py',import.meta.url));
export const valueEnvironment=()=>({...process.env,PYTHONPATH:[resolve('.local/ai-python'),process.env.PYTHONPATH].filter(Boolean).join(delimiter)});
export function loadValueModel(version:string){
 if(!/^[a-f0-9]{64}$/.test(version))throw new Error('잘못된 가치 모델 버전입니다.');
 const root=join(aiRoot(),'models',version),meta=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
 validateSnapshotVersions(meta.versions);const encoding=encodingContract(meta.encoderVersion);
 if(meta.version!==version||!['gaia-value-model','gaia-policy-value-model'].includes(meta.format)||meta.vectorSize!==encoding.vectorSize||!['remaining-vp-v1','win-and-final-vp-v1',ECONOMY_TARGET].includes(meta.target)||meta.scale!==250||createHash('sha256').update(readFileSync(join(root,'model.pt'))).digest('hex')!==meta.weightsSha)throw new Error('가치 모델 무결성 또는 버전이 다릅니다.');
 if(meta.format==='gaia-policy-value-model'&&(meta.actionEncoderVersion!==encoding.actionEncoderVersion||meta.actionVectorSize!==encoding.actionVectorSize))throw new Error('행동 모델 인코더가 다릅니다.');
 if(meta.policyMode&&!['log-prior-residual-v1','win-policy-v1'].includes(meta.policyMode))throw new Error('행동 모델 방식이 다릅니다.');
 if(meta.target==='win-and-final-vp-v1'&&(meta.format!=='gaia-policy-value-model'||meta.rewardVersion!=='win-first-v1'||meta.policyMode!=='win-policy-v1'))throw new Error('승리 목표 모델 계약이 다릅니다.');
 if(meta.target===ECONOMY_TARGET&&(meta.format!=='gaia-policy-value-model'||meta.rewardVersion!==ECONOMY_VERSION||meta.policyMode!=='win-policy-v1'||![0,1].includes(meta.economyWeight)))throw new Error('경제 목표 모델 계약이 다릅니다.');
 if(meta.strategyVersion!==undefined&&!supportedStrategy(meta.strategyVersion))throw new Error('알 수 없는 모델 전략 버전');
 if(isPlanningStrategy(meta.strategyVersion)&&meta.target===ECONOMY_TARGET&&meta.potentialVersion!==(meta.strategyVersion===SCORING_CONVERSION_STRATEGY?SCORING_CONVERSION_POTENTIAL:meta.strategyVersion===TECHNOLOGY_RETURN_STRATEGY?TECHNOLOGY_RETURN_POTENTIAL:PLANNING_POTENTIAL))throw new Error('모델 잠재 가치 버전 불일치');
 return meta;
}
type Prediction={values:number[];device:string;policy?:number[];wins?:number[];returns?:number[]};
type Request={version:string;vector:number[];actions?:number[][];resolve:(v:Prediction)=>void;reject:(e:Error)=>void};
/** One long-lived Python process per pool; simultaneous room requests are batched. */
export function createValueClient(device=process.env.GAIA_AI_DEVICE??'mps'){
 const child=spawn(valuePython(),[valueScript,'serve','--models',join(aiRoot(),'models'),'--device',device],{env:valueEnvironment(),stdio:['pipe','pipe','pipe']});
 let readyResolve:()=>void,readyReject:(e:Error)=>void,stopped=false,sequence=0,timer:ReturnType<typeof setTimeout>|undefined,stderr='';
 const queue:Request[]=[],inflight=new Map<number,{requests:Request[];timer:ReturnType<typeof setTimeout>}>();
 const ready=new Promise<void>((resolve,reject)=>{readyResolve=resolve;readyReject=reject;});void ready.catch(()=>{});
 const stats={batches:0,positions:0,device};
 function fail(error:Error){if(stopped)return;stopped=true;clearTimeout(timer);clearTimeout(startup);readyReject(error);for(const r of queue.splice(0))r.reject(error);for(const b of inflight.values()){clearTimeout(b.timer);b.requests.forEach(r=>r.reject(error));}inflight.clear();child.kill();}
 const startup=setTimeout(()=>fail(new Error('GPU 평가 서비스 시작 시간 초과')),30000);
 child.on('error',fail);child.on('exit',()=>fail(new Error(`GPU 평가 서비스 종료: ${stderr.slice(-1500)}`)));child.stdin.on('error',fail);
 child.stderr.on('data',x=>{stderr=(stderr+x.toString()).slice(-2000);});
 const lines=createInterface({input:child.stdout});lines.on('line',line=>{
  try{const m=JSON.parse(line);if(m.ready){if(m.device!==device)throw new Error('요청한 GPU 장치와 실제 장치가 다릅니다.');clearTimeout(startup);readyResolve();return;}
   const batch=inflight.get(m.id);if(!batch)return;inflight.delete(m.id);clearTimeout(batch.timer);
   if(m.error){batch.requests.forEach(r=>r.reject(new Error(m.error)));return;}
   if(m.device!==device||!Array.isArray(m.values)||m.values.length!==batch.requests.length||m.values.some((v:unknown)=>!Array.isArray(v)||v.length!==4||!v.every(Number.isFinite))){batch.requests.forEach(r=>r.reject(new Error('잘못된 GPU 평가 응답')));return;}
   if(batch.requests.some((r,i)=>r.actions&&(!Array.isArray(m.policies?.[i])||m.policies[i].length!==r.actions.length||!m.policies[i].every(Number.isFinite)))){batch.requests.forEach(r=>r.reject(new Error('잘못된 행동 모델 응답')));return;}
   if(m.wins&&(!Array.isArray(m.wins)||m.wins.length!==batch.requests.length||m.wins.some((v:unknown)=>!Array.isArray(v)||v.length!==4||v.some(x=>!Number.isFinite(x)||x<0||x>1))))throw new Error('잘못된 승리 예측 응답');
   if(m.returns&&(!Array.isArray(m.returns)||m.returns.length!==batch.requests.length||m.returns.some((v:unknown)=>!Array.isArray(v)||v.length!==4||!v.every(Number.isFinite))))throw new Error('잘못된 경제 가치 예측 응답');
   stats.batches++;stats.positions+=batch.requests.length;batch.requests.forEach((r,i)=>r.resolve({values:m.values[i],device:m.device,...(m.wins?{wins:m.wins[i]}:{}),...(m.returns?{returns:m.returns[i]}:{}),...(r.actions?{policy:m.policies[i]}:{})}));
  }catch(e){fail(e instanceof Error?e:new Error(String(e)));}
 });
 function flush(){timer=undefined;while(queue.length){const version=queue[0].version,batch:Request[]=[];for(let i=0;i<queue.length&&batch.length<128;)if(queue[i].version===version)batch.push(queue.splice(i,1)[0]);else i++;
  const id=++sequence;inflight.set(id,{requests:batch,timer:setTimeout(()=>fail(new Error('GPU 평가 응답 시간 초과')),8000)});child.stdin.write(JSON.stringify({id,version,vectors:batch.map(r=>r.vector),actions:batch.map(r=>r.actions??null)})+'\n');}}
 return {ready,stats,predict:async(version:string,vector:number[],actions?:number[][])=>{await ready;if(stopped)throw new Error('GPU 평가 서비스가 종료됐습니다.');return new Promise<Prediction>((resolve,reject)=>{queue.push({version,vector,actions,resolve,reject});timer??=setTimeout(flush,2);});},close:()=>fail(new Error('GPU 평가 서비스 종료'))};
}
