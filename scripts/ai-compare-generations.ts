/** Paired checkpoint evaluation. Uses frozen model files, production rooms and no training. */
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {runArena} from '../server/ai-arena.ts';
import {learningProfile,atomicJson} from '../server/learning-loop.ts';
import {loadValueModel} from '../server/value-client.ts';
import {setupGroup,stable} from '../server/ai-store.ts';
import {snapshotVersions} from '../src/game/compatibility.ts';
import {replayGame} from '../src/game/replay.ts';
import {formatBatchProgress} from '../server/self-play-progress.ts';
const args=process.argv.slice(2),flags=new Map<string,string>();let resume=false;
for(let i=0;i<args.length;i++){
 if(args[i]==='--resume'){resume=true;continue;}
 const key=args[i].replace(/^--/,'');if(!args[i].startsWith('--')||!['source','out','seed','setups','concurrency','generations'].includes(key)||flags.has(key)||!args[i+1]||args[i+1].startsWith('--'))throw new Error(`잘못된 옵션: ${args[i]}`);
 flags.set(key,args[++i]);
}
if(!flags.has('source')||!flags.has('out'))throw new Error('--source <학습 실행 경로> --out <새 비교 경로>');
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
const source=resolve(flags.get('source')!),out=resolve(flags.get('out')!),seed=flags.get('seed')??'economy-growth-20261126-01';
const setups=Number(flags.get('setups')??2),concurrency=Number(flags.get('concurrency')??2);
if(!Number.isInteger(setups)||setups<1||setups>128||!Number.isInteger(concurrency)||concurrency<1||concurrency>8)throw new Error('setups 1~128 / 모델별 concurrency 1~8');
const c=read(join(source,'config.json')).options,cp=read(join(source,'checkpoint.json'));
if(c.matchProtocol==='same-generation-v1')throw new Error('이 실행은 과거 상대와 대결하지 않습니다. report.json 또는 cycle-N/evaluation/evaluation.json의 같은 세대 결과를 비교하세요.');
const generations=(flags.get('generations')??'1,7,14').split(',').map(Number);
assert.ok(generations.length>=2&&generations.length<=8&&new Set(generations).size===generations.length&&generations.every(g=>Number.isInteger(g)&&g>=1&&g<=cp.completedCycles),'완료된 서로 다른 세대 번호를 2~8개 지정하세요.');
assert.ok(generations.length*concurrency<=32,'전체 동시 대국 수는 32 이하로 지정하세요.');
const seeds=Array.from({length:setups},(_,i)=>`${seed}:setup:${i}`);
const models=generations.map(generation=>{const version=read(join(source,`cycle-${generation}`,'model.json')).version;const m=loadValueModel(version);return {generation,version,weightsSha:m.weightsSha,trainedSetupGroups:m.trainedSetupGroups,validationSetupGroups:m.validationSetupGroups};});
for(const m of models)for(const s of seeds)assert.ok(![...m.trainedSetupGroups,...m.validationSetupGroups].includes(setupGroup(s,c.mode,c.players)),'학습/검증 셋업 재사용 불가');
for(let cycle=1;cycle<=cp.completedCycles;cycle++){
 const old=read(join(source,`cycle-${cycle}`,'arena','arena.json'));for(const s of seeds)assert.ok(!old.seeds.includes(s),'기존 평가 셋업 재사용 불가');
}
const incumbent=learningProfile(c,null);
const protocol={format:'gaia-paired-generation-evaluation',schemaVersion:1,source,versions:snapshotVersions(),models,seeds,seed,mode:c.mode,players:c.players,perModelConcurrency:concurrency,totalConcurrency:concurrency*models.length,budget:{iterations:c.iterations,depth:c.depth,branching:c.branching,maxCandidates:c.maxCandidates,timeoutMs:c.timeoutMs},incumbent,totalGames:models.length*setups*c.players,training:false,globalActivation:false};
mkdirSync(out,{recursive:true});
const config=join(out,'config.json');
if(existsSync(config)){if(!resume||stable(read(config))!==stable(protocol))throw new Error('기존 비교 설정 불일치/--resume 필요');}
else writeFileSync(config,JSON.stringify(protocol,null,2)+'\n',{flag:'wx'});
process.env.GAIA_AI_DEVICE='cpu';
const controller=new AbortController();const interrupt=()=>controller.abort(new Error('비교 중단: 같은 명령에 --resume으로 재개'));process.on('SIGINT',interrupt);process.on('SIGTERM',interrupt);
atomicJson(join(out,'status.json'),{stage:'evaluating',totalGames:protocol.totalGames});
try{
 const results=await Promise.allSettled(models.map(async m=>{
  const result=await runArena({candidate:learningProfile(c,m.version),incumbent,seeds,mode:c.mode,players:c.players,concurrency,out:join(out,`generation-${m.generation}`),seed},p=>console.log(`[세대 ${m.generation}] ${formatBatchProgress(p)}`),{resume,signal:controller.signal});
  return {generation:m.generation,...result};
 }));
 for(const r of results)if(r.status==='rejected')throw r.reason;
 const arenas=results.map(r=>(r as PromiseFulfilledResult<any>).value);
 assert.ok(arenas.every(a=>a.failed===0&&a.completed===setups*c.players),'미완료/실패 평가를 승패로 대체하지 않습니다.');
 const games:any[]=[];
 for(const arena of arenas)for(const g of arena.games){
  const exportFile=join(out,`generation-${arena.generation}`,`${g.id}.record.json`),record=read(exportFile);
  assert.equal(record.record.purpose,'evaluation');assert.equal(stable(replayGame(record.replay)),stable(record.finalState));
  const candidate=record.record.seats.find((s:any)=>s.ai.search?.valueModelVersion===arena.candidate.search.valueModelVersion);assert.equal(candidate.playerId,g.playerId);
  assert.ok(record.record.decisions.filter((d:any)=>d.playerId===candidate.playerId).every((d:any)=>d.analysis.search?.valueModel?.version===arena.candidate.search.valueModelVersion),'고정 모델 호출 검증');
  const first=read(join(out,`generation-${generations[0]}`,`${g.id}.record.json`));
  assert.equal(stable(record.replay.initialState),stable(first.replay.initialState),'모델별 초기 맵·종족·순서 일치');
  assert.deepEqual(record.record.seats.map((s:any)=>s.ai.seed),first.record.seats.map((s:any)=>s.ai.seed));
  const own=record.finalState.players.find((p:any)=>p.id===g.playerId);
  const actions:Record<string,number>={},freeActions:Record<string,number>={};for(const d of record.record.decisions)if(d.playerId===g.playerId)for(const a of d.requests){actions[a.type]=(actions[a.type]??0)+1;if(a.type==='FREE_ACTION')freeActions[a.id]=(freeActions[a.id]??0)+(a.count??1);}
  games.push({...g,generation:arena.generation,research:own.research,explored:record.finalState.main.explored[g.playerId].length,resources:own.resources,technologies:record.finalState.main.technologies[g.playerId],structures:record.finalState.structures.filter((s:any)=>s.ownerId===g.playerId).map((s:any)=>s.type),actions,freeActions,budgetLimitedDecisions:record.record.decisions.filter((d:any)=>d.analysis.search?.budgetLimited).length});
 }
 for(const m of models)assert.equal(loadValueModel(m.version).weightsSha,m.weightsSha,'원본 가중치 보존');
 const summary=arenas.map(a=>({generation:a.generation,completed:a.completed,wins:a.games.reduce((n:number,g:any)=>n+g.jointWin,0),meanVP:a.meanVP,maxVP:a.maxVP,meanRank:a.meanRank,opponentMeanVP:a.opponentMeanVP,reached150Rate:a.reached150Rate,wallMs:a.wallMs}));
 const paired=generations.slice(1).map(generation=>({generation,against:generations[0],bySetup:seeds.map(setupSeed=>{
  const rows=games.filter(g=>g.generation===generation&&g.setupSeed===setupSeed);
  const diffs=rows.map(g=>{const old=games.find(o=>o.generation===generations[0]&&o.setupSeed===setupSeed&&o.playerId===g.playerId);assert.ok(old);return {playerId:g.playerId,vp:g.vp-old.vp,win:g.jointWin-old.jointWin,rank:g.rank-old.rank};});
  return {setupSeed,meanVPDelta:diffs.reduce((n,g)=>n+g.vp,0)/diffs.length,meanWinDelta:diffs.reduce((n,g)=>n+g.win,0)/diffs.length,seats:diffs};
 })}));
 atomicJson(join(out,'comparison.json'),{...protocol,summary,paired,games,verified:{replayedGames:games.length,identicalInitialSetups:true,identicalSeatSeeds:true,actualPinnedModelCalls:true,weightsPreserved:true},limitation:'Small diagnostic sample; independent units are setups, not seats. No model promotion or training.'});
 atomicJson(join(out,'status.json'),{stage:'finished',completed:games.length});console.log(JSON.stringify({summary,paired}));
}catch(e){atomicJson(join(out,'status.json'),{stage:controller.signal.aborted?'interrupted':'error',message:String(e)});throw e;}finally{process.off('SIGINT',interrupt);process.off('SIGTERM',interrupt);}
