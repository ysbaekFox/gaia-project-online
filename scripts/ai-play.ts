/** Pin the latest learner when starting the server; running games never change models. */
import {accountStorePath} from '../server/accounts.ts';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createRoomServer} from '../server/app.ts';
import {learningProfile} from '../server/learning-loop.ts';
import {loadValueModel} from '../server/value-client.ts';
import {validateFixedSetup} from '../server/fixed-setup.ts';
const flags=new Map<string,string>(),args=process.argv.slice(2);
for(let i=0;i<args.length;i++){const k=args[i].replace(/^--/,'');if(!['learning','device','port'].includes(k)||flags.has(k)||!args[i+1])throw new Error('--learning <학습 경로> [--device mps|cpu|cuda] [--port 3001]');flags.set(k,args[++i]);}
if(!flags.has('learning'))throw new Error('--learning <학습 경로>를 지정하세요. 모델이 없으면 npm run server로 기본 AI와 사례를 먼저 수집할 수 있습니다.');
const root=resolve(flags.get('learning')!);if(!existsSync(join(root,'checkpoint.json')))throw new Error('학습 체크포인트가 없습니다. 학습을 먼저 시작하거나 npm run server로 기본 AI와 기록을 수집하세요.');
const c=JSON.parse(readFileSync(join(root,'config.json'),'utf8')).options,cp=JSON.parse(readFileSync(join(root,'checkpoint.json'),'utf8')),version=cp.learner;
const model=loadValueModel(version),fixed=c.fixedSetupSeed?JSON.parse(readFileSync(join(root,'fixed-setup.json'),'utf8')):undefined;
if(fixed)validateFixedSetup(fixed,c.mode,c.players);
if(model.fixedSetupFingerprint!==fixed?.fingerprint)throw new Error('모델과 셋업이 다릅니다.');
const device=flags.get('device')??c.device,port=Number(flags.get('port')??3001);if(!['cpu','mps','cuda'].includes(device)||!Number.isInteger(port)||port<1||port>65535)throw new Error('장치/포트가 올바르지 않습니다.');
process.env.GAIA_AI_DEVICE=device;
const server=createRoomServer({aiProfile:learningProfile(c,version),fixedHumanSetup:fixed});
server.listen(port,'127.0.0.1',()=>console.log(JSON.stringify({url:`http://localhost:${port}`,accountStore:accountStorePath(),modelVersion:version,completedCycles:cp.completedCycles,device,setup:fixed?.seed??'random',humanGames:resolve('.local/human-games',fixed?.fingerprint??'general')})));
server.on('error',e=>{console.error(e.message);process.exitCode=1;});
