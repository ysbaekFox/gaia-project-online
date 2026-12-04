import {ECONOMY_VERSION,ECONOMY_TARGET} from '../src/ai/economy-objective.ts';
import {runArena} from '../server/ai-arena.ts';
import {defaultSearch} from '../src/ai/search.ts';
import {SEARCH_POLICY} from '../src/ai/experience.ts';
import {loadValueModel} from '../server/value-client.ts';
import {formatBatchProgress} from '../server/self-play-progress.ts';
import {resolve} from 'node:path';
const args=process.argv.slice(2),flags=new Map<string,string>(),allowed=['candidate','incumbent','out','seed','setups','iterations','concurrency','device','timeout-ms'];
for(let i=0;i<args.length;i+=2){const key=args[i].replace(/^--/,'');if(!args[i].startsWith('--')||!allowed.includes(key)||flags.has(key)||!args[i+1]||args[i+1].startsWith('--'))throw new Error(`잘못된 옵션: ${args[i]}`);flags.set(key,args[i+1]);}
const integer=(key:string,fallback:number,min:number,max:number)=>{const n=Number(flags.get(key)??fallback);if(!Number.isInteger(n)||n<min||n>max)throw new Error(`${key}: ${min}~${max}`);return n;};
const candidate=flags.get('candidate');if(!candidate)throw new Error('--candidate 모델 version이 필요합니다.');
process.env.GAIA_AI_DEVICE=flags.get('device')??'mps';
const iterations=integer('iterations',24,1,512),timeoutMs=integer('timeout-ms',15000,1000,60000),setups=integer('setups',2,1,128),concurrency=integer('concurrency',4,1,32),seed=flags.get('seed')??'arena-01';
const profile=(version?:string)=>({policyVersion:SEARCH_POLICY,maxCandidates:40,timeoutMs,search:{...defaultSearch(),iterations,...(version?{valueModelVersion:version,encoderVersion:loadValueModel(version).encoderVersion,...(loadValueModel(version).strategyVersion?{strategyVersion:loadValueModel(version).strategyVersion}:{}),...(loadValueModel(version).target===ECONOMY_TARGET?{valueVersion:ECONOMY_VERSION,economyWeight:loadValueModel(version).economyWeight}:{}),...(loadValueModel(version).target==='win-and-final-vp-v1'?{valueVersion:'win-first-v1'}:{}),policyEncoderVersion:loadValueModel(version).actionEncoderVersion,...(loadValueModel(version).policyMode?{policyMode:loadValueModel(version).policyMode}:{})}:{})}});
const r=await runArena({candidate:profile(candidate),incumbent:profile(flags.get('incumbent')),seeds:Array.from({length:setups},(_,i)=>`${seed}:arena:${i}`),mode:'lost-fleet',players:4,concurrency,seed,out:resolve(flags.get('out')??`.local/ai-arena/${Date.now()}`)},p=>console.log(formatBatchProgress(p)));
const {games,...summary}=r;console.log(JSON.stringify(summary,null,2));
if(r.failed)process.exitCode=1;
