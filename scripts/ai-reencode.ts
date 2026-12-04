/** Rebuild model inputs from immutable completed trajectories; do not invent new search labels. */
import {readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {buildWinDataset} from '../server/win-dataset.ts';
import {STRUCTURED_ENCODER} from '../src/ai/structured-encoding.ts';
const args=process.argv.slice(2),options=new Map<string,string>();
for(let i=0;i<args.length;i+=2){if(!['--source','--root','--samples-per-game','--seed'].includes(args[i])||!args[i+1]||options.has(args[i]))throw new Error('옵션: --source 완료대국경로 [--root 출력루트] [--samples-per-game 64] [--seed reencode-01]');options.set(args[i],args[i+1]);}
if(!options.has('--source'))throw new Error('--source 완료대국경로가 필요합니다.');
const source=resolve(options.get('--source')!),file=readdirSync(source).filter(f=>f.endsWith('.record.json')).sort()[0];if(!file)throw new Error('완료 기록이 없습니다.');
const e=JSON.parse(readFileSync(join(source,file),'utf8')),search=e.record.decisions.find((d:any)=>d.analysis?.search?.roots?.length)?.analysis.search;if(!search)throw new Error('학습할 탐색 기록이 없습니다.');
const result=buildWinDataset({sources:[source],root:options.get('--root')?resolve(options.get('--root')!):undefined,encoderVersion:STRUCTURED_ENCODER,reencode:true,seed:options.get('--seed')??'reencode-01',samplesPerGame:Number(options.get('--samples-per-game')??64),objective:search.valueVersion,strategyVersion:search.strategyVersion,economyWeight:search.economyWeight,fixedSetupFingerprint:e.record.fixedSetup?.fingerprint});
console.log(JSON.stringify({version:result.version,encoderVersion:result.encoderVersion,rows:result.rows,availableRoots:result.availableRoots,counts:result.counts,policyLabels:result.policyLabels,originalsModified:false}));
