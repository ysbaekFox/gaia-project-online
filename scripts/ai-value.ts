import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {aiRoot,verifyDataset} from '../server/ai-store.ts';
import {valuePython,valueScript,valueEnvironment} from '../server/value-client.ts';
const [operation,...args]=process.argv.slice(2);
if(!['check','train'].includes(operation))throw new Error('사용법: ai:gpu:check -- [--device mps|cpu|cuda] / ai:value:train -- <데이터셋 버전> [--device mps --epochs 20 --batch-size 128 --seed 1]');
let forwarded=args;
if(operation==='train'){const [version,...rest]=args;verifyDataset(aiRoot(),version);forwarded=['--dataset',join(aiRoot(),'datasets',version),'--models',join(aiRoot(),'models'),...rest];}
const child=spawn(valuePython(),[valueScript,operation,...forwarded],{env:valueEnvironment(),stdio:'inherit'});
child.on('error',e=>{console.error(e.message);process.exitCode=1;});child.on('exit',code=>{process.exitCode=code??1;});
