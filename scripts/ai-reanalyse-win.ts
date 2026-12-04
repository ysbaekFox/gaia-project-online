/** Optional migration: old VP traces are never copied as winning policy targets. */
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildPolicyDataset} from '../server/policy-dataset.ts';
import {defaultLearning,learningProfile,pythonModel} from '../server/learning-loop.ts';
import {aiRoot} from '../server/ai-store.ts';
const args=process.argv.slice(2),flags=new Map<string,string>(),allowed=['source','model','out','games','samples-per-game','iterations','concurrency','device','epochs','seed'];
for(let i=0;i<args.length;i+=2){const key=args[i].replace(/^--/,'');if(!args[i].startsWith('--')||!allowed.includes(key)||flags.has(key)||!args[i+1]||args[i+1].startsWith('--'))throw new Error(`잘못된 옵션: ${args[i]}`);flags.set(key,args[i+1]);}
for(const name of ['source','model','out'])if(!flags.has(name))throw new Error(`--${name} 필수`);
const integer=(key:string,fallback:number,min:number,max:number)=>{const n=Number(flags.get(key)??fallback);if(!Number.isInteger(n)||n<min||n>max)throw new Error(`${key}: ${min}~${max}`);return n;};
const device=flags.get('device')??'cpu';if(!['cpu','mps','cuda'].includes(device))throw new Error('잘못된 장치');process.env.GAIA_AI_DEVICE=device;
const options={games:integer('games',24,2,128),samplesPerGame:integer('samples-per-game',8,1,32),iterations:integer('iterations',32,1,512),concurrency:integer('concurrency',4,1,32),epochs:integer('epochs',5,1,1000),seed:flags.get('seed')??'win-reanalysis-01'};
const profile=learningProfile({...defaultLearning,encoderVersion:'strategic-vector-v1',strategyVersion:undefined,objective:'win-first-v1',economyWeight:undefined,iterations:options.iterations},flags.get('model')!);
await pythonModel(['check','--device',device]);const out=resolve(flags.get('out')!);mkdirSync(out,{recursive:true});writeFileSync(join(out,'config.json'),JSON.stringify({...options,source:resolve(flags.get('source')!),model:flags.get('model'),device},null,2),{flag:'wx'});
const dataset=await buildPolicyDataset({source:resolve(flags.get('source')!),games:options.games,samplesPerGame:options.samplesPerGame,concurrency:options.concurrency,teacher:profile,selectionSeed:options.seed},x=>console.log(JSON.stringify(x)));
writeFileSync(join(out,'dataset.json'),JSON.stringify(dataset,null,2));
const model=await pythonModel(['train-win','--device',device,'--dataset',join(aiRoot(),'policy-datasets',dataset.version),'--models',join(aiRoot(),'models'),'--parent',flags.get('model')!,'--epochs',String(options.epochs),'--batch-size','32','--seed','1']);
writeFileSync(join(out,'model.json'),JSON.stringify(model,null,2));console.log(JSON.stringify({...model,globalActivation:false}));
