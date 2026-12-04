import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {saveCompletedStates} from '../server/completed-states.ts';
const args=process.argv.slice(2),outIndex=args.indexOf('--out');
if(outIndex<0||!args[outIndex+1])throw new Error('사용법: npm run ai:states -- <완료기록.json...> --out <저장경로>');
const out=resolve(args[outIndex+1]),files=args.filter((_,i)=>i!==outIndex&&i!==outIndex+1);
if(!files.length||files.some(f=>f.startsWith('--')))throw new Error('완료 기록 파일을 지정하세요.');
for(const file of files)console.log(JSON.stringify(saveCompletedStates(JSON.parse(readFileSync(resolve(file),'utf8')),out)));
