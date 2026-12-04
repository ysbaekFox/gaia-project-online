import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {defaultLearning,validateLearning,runLearning} from '../server/learning-loop.ts';
const args=process.argv.slice(2),values=new Map<string,string>();let resume=false;
const names:Record<string,string>={'human-source':'humanSource','human-fraction':'humanFraction','encoder-version':'encoderVersion','fixed-setup-seed':'fixedSetupSeed','strategy-version':'strategyVersion','objective':'objective','economy-weight':'economyWeight','initial-model':'initialModel','seed':'seed','mode':'mode','players':'players','cycles':'cycles','games':'games','concurrency':'concurrency','iterations':'iterations','depth':'depth','branching':'branching','candidates':'maxCandidates','timeout-ms':'timeoutMs','samples-per-game':'samplesPerGame','epochs':'epochs','replay-cycles':'replayCycles','eval-setups':'evalSetups','device':'device'};
for(let i=0;i<args.length;i++){if(args[i]==='--resume'){if(resume)throw new Error('중복 resume');resume=true;continue;}const key=args[i].replace(/^--/,'');if(!args[i].startsWith('--')||!['out','max-minutes','max-cycles-per-run',...Object.keys(names)].includes(key)||values.has(key)||!args[i+1]||args[i+1].startsWith('--'))throw new Error(`잘못된 옵션: ${args[i]}`);values.set(key,args[++i]);}
if(!values.has('out'))throw new Error('--out 경로를 지정하세요.');const out=resolve(values.get('out')!);
const config=resume?JSON.parse(readFileSync(join(out,'config.json'),'utf8')).options:{...defaultLearning};
for(const [key,property] of Object.entries(names))if(values.has(key)){let v:string|number|undefined=['human-source','encoder-version','seed','mode','device','initial-model','objective','strategy-version','fixed-setup-seed'].includes(key)?values.get(key)!:Number(values.get(key));if(key==='strategy-version'&&v==='none')v=undefined;if(resume&&config[property]!==v)throw new Error(`재개 설정 변경 불가: ${key}`);config[property]=v;}
if(!resume&&config.fixedSetupSeed&&!values.has('eval-setups'))config.evalSetups=1;
validateLearning(config);
const minutes=Number(values.get('max-minutes')??60),maxCycles=Number(values.get('max-cycles-per-run')??config.cycles);
if(!Number.isFinite(minutes)||minutes<=0||minutes>10080||!Number.isInteger(maxCycles)||maxCycles<1)throw new Error('시간/실행 세대 한도가 올바르지 않습니다.');
const controller=new AbortController();const stop=(reason:string)=>controller.abort(new Error(reason));
const interrupt=()=>stop('SIGINT: 체크포인트에서 재개 가능'),terminate=()=>stop('SIGTERM: 체크포인트에서 재개 가능');process.on('SIGINT',interrupt);process.on('SIGTERM',terminate);
const timer=setTimeout(()=>stop('실행 시간 한도 도달'),minutes*60000);
try{await runLearning(config,out,{resume,signal:controller.signal,maxCyclesPerRun:maxCycles});}catch(e){if(controller.signal.aborted){console.log(JSON.stringify({status:'interrupted',resume:`npm run ai:learn -- --out ${out} --resume --max-minutes ${minutes}`}));}else{console.error(String(e));process.exitCode=1;}}finally{clearTimeout(timer);process.off('SIGINT',interrupt);process.off('SIGTERM',terminate);}
