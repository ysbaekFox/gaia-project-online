import {MAX_AI_CONCURRENCY,MAX_SELF_PLAY_GAMES} from '../server/ai-limits.ts';
import {resolve} from 'node:path';
import {loadAiProfile} from '../server/ai-profile.ts';
import {runSelfPlayBatch,validateBatchOptions} from '../server/self-play.ts';
import type {BatchOptions} from '../server/self-play.ts';
import {formatBatchProgress} from '../server/self-play-progress.ts';
const args=process.argv.slice(2),options=new Map<string,string>();
const allowed=['games','concurrency','mode','players','seed','out','iterations','depth','branching','rollout','candidates','evaluation','progress-seconds','timeout-ms'];
for(let i=0;i<args.length;i++){
 const name=args[i].replace(/^--/,'');if(!args[i].startsWith('--')||!allowed.includes(name)||options.has(name))throw new Error(`잘못된 옵션: ${args[i]}`);
 if(name==='evaluation')options.set(name,'1');else{const value=args[++i];if(!value||value.startsWith('--'))throw new Error(`${name} 값이 필요합니다.`);options.set(name,value);}
}
const integer=(key:string,fallback:number,min:number,max:number)=>{const n=Number(options.get(key)??fallback);if(!Number.isInteger(n)||n<min||n>max)throw new Error(`${key}: ${min}~${max} 정수가 필요합니다.`);return n;};
const profile=loadAiProfile();
if(options.has('evaluation')&&profile.search)delete profile.search.exploration;
for(const [key,min,max] of [['iterations',1,4096],['depth',1,32],['branching',1,64],['rollout',0,8]] as const)if(options.has(key)){if(!profile.search)throw new Error('탐색 예산은 MCTS 정책에서만 설정합니다.');profile.search[key]=integer(key,profile.search[key],min,max);}
profile.timeoutMs=integer('timeout-ms',profile.timeoutMs,1000,120000);
profile.maxCandidates=integer('candidates',profile.maxCandidates,1,1000);
const mode=options.get('mode')??'lost-fleet';if(!['base','lost-fleet'].includes(mode))throw new Error('mode는 base 또는 lost-fleet입니다.');
const seed=options.get('seed')??`self-play-${Date.now()}`,out=resolve(options.get('out')??`.local/self-play/${Date.now()}`);
const config:BatchOptions={games:integer('games',4,1,MAX_SELF_PLAY_GAMES),concurrency:integer('concurrency',4,1,MAX_AI_CONCURRENCY),players:integer('players',4,2,4) as 2|3|4,mode:mode as 'base'|'lost-fleet',seed,out,profile,progressSeconds:integer('progress-seconds',30,0,3600),...(options.has('evaluation')?{evaluation:true}:{})};
validateBatchOptions(config);
console.log(JSON.stringify({status:'starting',...config}));
const report=await runSelfPlayBatch(config,p=>console.log(formatBatchProgress(p)));
const {results,...summary}=report;console.log(JSON.stringify({...summary,reportPath:resolve(out,'report.json')},null,2));if(report.failed)process.exitCode=1;
