import {WIN_VALUE_VERSION,WIN_TARGET,terminalWins} from '../src/ai/win-objective.ts';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,readdirSync,writeFileSync,appendFileSync,existsSync,renameSync,rmSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {createAiWorkerPool} from './ai-worker-pool.ts';
import {aiRoot,sha,stable,setupGroup} from './ai-store.ts';
import {createRoom,actingPlayer} from '../src/multiplayer/room.ts';
import {pinAiProfile} from './ai-profile.ts';
import {snapshotVersions,validateSnapshotVersions,contentFingerprint} from '../src/game/compatibility.ts';
import {replayGame} from '../src/game/replay.ts';
import {applyInitialPlacement} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {encodeGame,ENCODER_VERSION,VECTOR_SIZE} from '../src/ai/encoding.ts';
import {encodeAction,ACTION_ENCODER_VERSION,ACTION_VECTOR_SIZE} from '../src/ai/action-encoding.ts';
import type {AiSettings} from '../src/ai/types.ts';
import type {MatchExport} from './ai-store.ts';

export interface PolicyDatasetOptions {source:string;games:number;samplesPerGame:number;concurrency:number;teacher:Omit<AiSettings,'seed'>;root?:string;selectionSeed:string}
export function assertTrainingRecord(e:MatchExport){
 if(e.record?.purpose==='evaluation'||e.record?.status!=='completed'||e.finalState?.round.phase!=='ended')throw new Error('완료된 학습용 대국만 재분석할 수 있습니다.');
 validateSnapshotVersions(e.record.versions);
 if(stable(e.record.initialState)!==stable(e.replay.initialState)||stable(e.record.decisions.flatMap(d=>d.requests))!==stable(e.replay.decisions.map(d=>d.request))||stable(replayGame(e.replay))!==stable(e.finalState))throw new Error('원본 대국 재현 불일치');
}
/** Bounded, outcome-independent sample; rerun search rather than imitate sampled moves. */
export async function buildPolicyDataset(o:PolicyDatasetOptions,log:(x:unknown)=>void=()=>{}){
 if(!Number.isInteger(o.games)||o.games<2||o.games>128||!Number.isInteger(o.samplesPerGame)||o.samplesPerGame<1||o.samplesPerGame>32)throw new Error('재분석 범위: 2~128판, 판당 1~32개 상태');
 if(!o.teacher.search||o.teacher.search.datasetVersion)throw new Error('재분석은 고정 MCTS·검색 비활성 설정을 사용하세요.');
 if(o.teacher.search.encoderVersion!==ENCODER_VERSION)throw new Error('구형 재분석은 strategic-vector-v1만 지원합니다. 새 학습 또는 ai:reencode를 사용하세요.');
 if(o.teacher.search.valueVersion==='win-score-economy-v1')throw new Error('경제 목표의 과거 기록 재분석은 아직 지원하지 않습니다. 새 ai:learn 실행을 사용하세요.');
 const winFirst=o.teacher.search.valueVersion===WIN_VALUE_VERSION;
 const root=o.root??aiRoot(),base=join(root,'policy-datasets');mkdirSync(base,{recursive:true});
 const temp=join(base,`pending-${Date.now()}-${process.pid}`);mkdirSync(temp);mkdirSync(join(temp,'records'));writeFileSync(join(temp,'rows.jsonl'),'');
 const files=readdirSync(o.source).filter(f=>f.endsWith('.record.json')).sort((a,b)=>sha({seed:o.selectionSeed,file:a}).localeCompare(sha({seed:o.selectionSeed,file:b}))).slice(0,o.games);
 if(files.length!==o.games){rmSync(temp,{recursive:true,force:true});throw new Error('완료 기록이 부족합니다.');}
 const pool=createAiWorkerPool(o.concurrency),digest=createHash('sha256'),records:{id:string;file:string;setupSeed:string;setupGroup:string;split:string}[]=[],audit={attempted:0,rows:0,changedFromRecorded:0,budgetLimited:0,forcedOrUnvisited:0,actionTypes:{} as Record<string,number>,rounds:{} as Record<string,number>};
 const splitCounts={train:0,evaluation:0},seen=new Set<string>();
 try{
  if(o.teacher.search.valueModelVersion)await pool.prepareValue(o.teacher.search.valueModelVersion);
  for(const file of files){
   const bytes=readFileSync(join(o.source,file)),e=JSON.parse(bytes.toString()) as MatchExport;assertTrainingRecord(e);
   const recordId=createHash('sha256').update(bytes).digest('hex');if(seen.has(recordId))continue;seen.add(recordId);
   const group=setupGroup(e.record.setupSeed,e.finalState.map.rulesMode,e.finalState.players.length),split:'train'|'evaluation'=parseInt(group.slice(0,8),16)%5===0?'evaluation':'train';
   records.push({id:recordId,file:`records/${recordId}.json`,setupSeed:e.record.setupSeed,setupGroup:group,split});copyFileSync(join(o.source,file),join(temp,'records',`${recordId}.json`));
   const eligible:{state:GameState;index:number;requestIndex:number}[]=[];let state=e.replay.initialState;
   for(const [index,decision] of e.record.decisions.entries()){
    for(const [requestIndex,request] of decision.requests.entries()){
     if(winFirst||requestIndex===0&&(state.round.phase==='initial-placement'||state.round.phase==='action'&&!state.main.postAction&&!state.main.pending.length&&!state.action.pendingPower.length))eligible.push({state,index,requestIndex});
     state=request.type==='place-initial-structure'?applyInitialPlacement(state,request):executeGameAction(state,request);
    }
   }
   // Round-robin round groups avoids a sample containing only free actions from one round.
   const groups=new Map<string,typeof eligible>();for(const entry of eligible){const key=entry.state.round.phase==='initial-placement'?'setup':String(entry.state.round.number);const list=groups.get(key)??[];list.push(entry);groups.set(key,list);}
   for(const list of groups.values())list.sort((a,b)=>sha({recordId,index:a.index,seed:o.selectionSeed}).localeCompare(sha({recordId,index:b.index,seed:o.selectionSeed})));
   const selected:typeof eligible=[];while(selected.length<o.samplesPerGame&&[...groups.values()].some(g=>g.length))for(const list of groups.values())if(list.length&&selected.length<o.samplesPerGame)selected.push(list.shift()!);
   for(let start=0;start<selected.length;start+=o.concurrency){
    const rows=await Promise.all(selected.slice(start,start+o.concurrency).map(async({state,index,requestIndex})=>{
     audit.attempted++;const id=`reanalyse-${recordId.slice(0,12)}-${index}`;
     const room=pinAiProfile(createRoom(id,'teacher','teacher',state.map.rulesMode,state.players.length as 2|3|4,false,'self-play'),o.teacher);room.game=state;
     const decision=await pool.run(room).promise,trace=decision.analysis.search!,visits=trace.roots[0]?.visits;
     if(trace.budgetLimited)audit.budgetLimited++;
     if(!visits||visits.length<2||visits.reduce((n,v)=>n+v.visits,0)===0){audit.forcedOrUnvisited++;return null;}
     const owner=actingPlayer(state),encoded=encodeGame(state,owner),original=e.record.decisions[index].analysis?.search?.roots[0]?.selected;
     if(original&&stable(encodeAction(original))!==stable(encodeAction(trace.roots[0].selected)))audit.changedFromRecorded++;
     for(const v of visits)audit.actionTypes[v.action.type]=(audit.actionTypes[v.action.type]??0)+1;
     const round=state.round.phase==='initial-placement'?'setup':String(state.round.number);audit.rounds[round]=(audit.rounds[round]??0)+1;
     const finalScores=encoded.relativePlayers.map(id=>e.finalState.players.find(p=>p.id===id)!.resources.vp);
     return {...(winFirst?{request:requestIndex,finalScores,wins:terminalWins(finalScores)}:{}),recordId,decision:index,setupGroup:group,split,stateFingerprint:contentFingerprint(state),vector:encoded.vector,actions:visits.map(v=>encodeAction(v.action)),visits:visits.map(v=>v.visits),requests:visits.map(v=>v.action),teacher:trace,remainingScores:encoded.relativePlayers.map(id=>e.finalState.players.find(p=>p.id===id)!.resources.vp-state.players.find(p=>p.id===id)!.resources.vp)};
    }));
    for(const row of rows)if(row){const line=JSON.stringify(row)+'\n';digest.update(line);appendFileSync(join(temp,'rows.jsonl'),line);audit.rows++;splitCounts[row.split]++;}
   }
   log({stage:'reanalysis',records:records.length,total:files.length,rows:audit.rows,audit});
  }
  if(!splitCounts.train||!splitCounts.evaluation)throw new Error('학습·평가 셋업이 각각 필요합니다. 표본 판수를 늘리세요.');
  const contract={format:'gaia-policy-dataset',schemaVersion:winFirst?2:1,...(winFirst?{target:WIN_TARGET,rewardVersion:WIN_VALUE_VERSION}:{}),encoderVersion:ENCODER_VERSION,vectorSize:VECTOR_SIZE,actionEncoderVersion:ACTION_ENCODER_VERSION,actionVectorSize:ACTION_VECTOR_SIZE,versions:snapshotVersions(),records,rows:audit.rows,rowsSha:digest.digest('hex'),split:'setup-sha-mod-5-v1',selectionSeed:o.selectionSeed,samplesPerGame:o.samplesPerGame,teacher:o.teacher,counts:splitCounts,audit};
  const version=sha(contract),destination=join(base,version);writeFileSync(join(temp,'manifest.json'),JSON.stringify({...contract,version},null,2)+'\n');
  if(existsSync(destination)){
   const prior=JSON.parse(readFileSync(join(destination,'manifest.json'),'utf8'));
   if(stable(prior)!==stable({...contract,version})||createHash('sha256').update(readFileSync(join(destination,'rows.jsonl'))).digest('hex')!==contract.rowsSha)throw new Error('기존 정책 데이터셋이 손상되었습니다.');
   for(const r of records)if(createHash('sha256').update(readFileSync(join(destination,r.file))).digest('hex')!==r.id)throw new Error('기존 정책 원본이 손상되었습니다.');
   rmSync(temp,{recursive:true,force:true});
  }else renameSync(temp,destination);return {...contract,version};
 }catch(e){rmSync(temp,{recursive:true,force:true});throw e;}finally{pool.close();}
}
