import {mkdirSync,writeFileSync,appendFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawn} from 'node:child_process';
import {buildPolicyDataset} from '../server/policy-dataset.ts';
import {runArena} from '../server/ai-arena.ts';
import {runSelfPlayBatch} from '../server/self-play.ts';
import {formatBatchProgress} from '../server/self-play-progress.ts';
import {valuePython,valueScript,valueEnvironment,loadValueModel} from '../server/value-client.ts';
import {aiRoot} from '../server/ai-store.ts';
import {defaultSearch} from '../src/ai/search.ts';
import {defaultExploration} from '../src/ai/exploration.ts';
import {SEARCH_POLICY} from '../src/ai/experience.ts';
import type {AiSettings} from '../src/ai/types.ts';

const args=process.argv.slice(2),flags=new Map<string,string>();
const allowed=['source','out','seed','device','games','samples-per-game','concurrency','epochs','eval-setups','iterations','teacher-iterations','cycles','collect-games','incumbent','timeout-ms'];
for(let i=0;i<args.length;i+=2){const name=args[i].replace(/^--/,'');if(!args[i].startsWith('--')||!allowed.includes(name)||flags.has(name)||!args[i+1]||args[i+1].startsWith('--'))throw new Error(`잘못된 옵션: ${args[i]}`);flags.set(name,args[i+1]);}
const integer=(key:string,fallback:number,min:number,max:number)=>{const n=Number(flags.get(key)??fallback);if(!Number.isInteger(n)||n<min||n>max)throw new Error(`${key}: ${min}~${max} 정수`);return n;};
if(!flags.get('source'))throw new Error('--source에 완료 기록 디렉토리를 지정하세요.');
const options={source:resolve(flags.get('source')!),out:resolve(flags.get('out')??`.local/ai-improvement/${Date.now()}`),seed:flags.get('seed')??'improvement-01',device:flags.get('device')??'mps',games:integer('games',24,2,128),samplesPerGame:integer('samples-per-game',8,1,32),concurrency:integer('concurrency',4,1,32),epochs:integer('epochs',20,1,1000),evalSetups:integer('eval-setups',2,1,128),iterations:integer('iterations',24,1,512),timeoutMs:integer('timeout-ms',15000,1000,60000),teacherIterations:integer('teacher-iterations',96,1,512),cycles:integer('cycles',1,1,20),collectGames:integer('collect-games',24,2,128),incumbent:flags.get('incumbent')??null};
if(!['cpu','mps','cuda'].includes(options.device))throw new Error('device: cpu/mps/cuda');
if(options.teacherIterations<options.iterations)throw new Error('재분석 예산은 평가 예산 이상이어야 합니다.');
if(options.cycles>1&&options.evalSetups<8)throw new Error('반복 개선에는 --eval-setups 8 이상이 필요합니다. 2셋업은 첫 연결 실험용입니다.');
process.env.GAIA_AI_DEVICE=options.device;
async function python(args:string[]){return await new Promise<any>((resolve,reject)=>{
 const child=spawn(valuePython(),[valueScript,...args],{env:valueEnvironment(),stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
 child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);child.on('error',reject);child.on('exit',code=>{if(code!==0){reject(new Error(stderr||stdout||`Python exit ${code}`));return;}try{resolve(JSON.parse(stdout.trim().split('\n').at(-1)!));}catch(e){reject(e);}});
});}
// Device check precedes potentially expensive reanalysis. Never silently fall back.
const device=await python(['check','--device',options.device]);
mkdirSync(options.out,{recursive:true});writeFileSync(join(options.out,'config.json'),JSON.stringify(options,null,2),{flag:'wx'});
const event=(value:unknown)=>{const line=JSON.stringify({at:new Date().toISOString(),...value as object});appendFileSync(join(options.out,'progress.jsonl'),line+'\n');console.log(line);};
const profile=(version:string|null):Omit<AiSettings,'seed'>=>{
 const model=version?loadValueModel(version):undefined;
 if(model&&(model.format!=='gaia-policy-value-model'||model.target!=='remaining-vp-v1'))throw new Error('이 명령은 과거 VP 모델용입니다. 승리 모델은 ai:learn을 사용하세요.');
 return {policyVersion:SEARCH_POLICY,maxCandidates:40,timeoutMs:options.timeoutMs,search:{...defaultSearch(),iterations:options.iterations,...(version?{valueModelVersion:version,policyEncoderVersion:model.actionEncoderVersion,...(model.policyMode?{policyMode:model.policyMode}:{})}:{})}};
};
let champion=options.incumbent,source=options.source;const cycles:any[]=[];
event({stage:'started',device,options});
try{
 for(let cycle=0;cycle<options.cycles;cycle++){
  const directory=join(options.out,`cycle-${cycle+1}`);mkdirSync(directory);
  if(cycle){
   source=join(directory,'self-play');const p=profile(champion);p.search!.exploration=defaultExploration();
   const batch=await runSelfPlayBatch({games:options.collectGames,concurrency:options.concurrency,mode:'lost-fleet',players:4,seed:`${options.seed}:cycle:${cycle}:collect`,out:source,profile:p},p=>console.log(formatBatchProgress(p)));
   event({stage:'collection-finished',cycle:cycle+1,completed:batch.completed,failed:batch.failed});
  }
  const teacher=profile(champion);teacher.search!.iterations=options.teacherIterations;teacher.search!.branching=12;teacher.maxCandidates=80;
  const dataset=await buildPolicyDataset({source,games:Math.min(options.games,cycle?options.collectGames:options.games),samplesPerGame:options.samplesPerGame,concurrency:options.concurrency,teacher,selectionSeed:`${options.seed}:cycle:${cycle}`},x=>event({cycle:cycle+1,...x as object}));
  writeFileSync(join(directory,'dataset.json'),JSON.stringify(dataset,null,2));event({stage:'training',cycle:cycle+1,dataset:dataset.version});
  const trained=await python(['train-policy','--dataset',join(aiRoot(),'policy-datasets',dataset.version),'--models',join(aiRoot(),'models'),'--device',options.device,'--epochs',String(options.epochs),'--batch-size','32','--seed',String(cycle+1)]);
  event({stage:'trained',cycle:cycle+1,...trained});writeFileSync(join(directory,'model.json'),JSON.stringify(trained,null,2));
  const arena=await runArena({candidate:profile(trained.version),incumbent:profile(champion),seeds:Array.from({length:options.evalSetups},(_,i)=>`${options.seed}:cycle:${cycle}:arena:${i}`),mode:'lost-fleet',players:4,concurrency:options.concurrency,out:join(directory,'arena'),seed:`${options.seed}:cycle:${cycle}:arena`},p=>console.log(formatBatchProgress(p)));
  const prior=champion;if(arena.gate.accepted)champion=trained.version;
  const summary={cycle:cycle+1,dataset:dataset.version,candidate:trained.version,incumbent:prior,champion,gate:arena.gate,meanVP:arena.meanVP,opponentMeanVP:arena.opponentMeanVP,winShare:arena.winShare,completed:arena.completed,failed:arena.failed};cycles.push(summary);
  writeFileSync(join(options.out,'champion.json'),JSON.stringify({modelVersion:champion,sourceCycle:cycle+1,gate:arena.gate,globalActivation:false},null,2));
  writeFileSync(join(options.out,'report.json'),JSON.stringify({options,device,cycles,champion,globalActivation:false},null,2));event({stage:'cycle-finished',...summary});
  if(!arena.gate.accepted){event({stage:'stopped-no-promotion',cycle:cycle+1,reason:arena.gate.reason});break;}
 }
 event({stage:'finished',champion,report:join(options.out,'report.json'),globalActivation:false});
 if(cycles.some(c=>c.failed))process.exitCode=1;
}catch(e){event({stage:'error',message:String(e)});throw e;}
