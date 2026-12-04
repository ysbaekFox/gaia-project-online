import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {replayGame} from '../src/game/replay.ts';
import {applyInitialPlacement} from '../src/game/setup.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {snapshotVersions,validateSnapshotVersions} from '../src/game/compatibility.ts';
import {encodeGame,ENCODER_VERSION,VECTOR_SIZE} from '../src/ai/encoding.ts';
import {VALUE_VERSION} from '../src/ai/experience.ts';
import type {ExperiencePoint} from '../src/ai/experience.ts';
import type {aiMatchExport} from '../src/multiplayer/ai-room.ts';
export type MatchExport=ReturnType<typeof aiMatchExport>;
export const aiRoot=()=>resolve(process.env.GAIA_AI_STORE??'.local/ai');
export function stable(value:unknown):string {
 const sort=(v:unknown):unknown=>Array.isArray(v)?v.map(sort):v!==null&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,sort(x)])):v;
 return JSON.stringify(sort(value));
}
export const sha=(v:unknown)=>createHash('sha256').update(stable(v)).digest('hex');
export const setupGroup=(seed:string,mode:string,count:number)=>sha({seed,mode,count});
export interface DatasetManifest {version:string;encoderVersion:string;valueVersion:string;vectorSize:number;versions:ReturnType<typeof snapshotVersions>;records:string[];points:number;pointsSha:string;train:number;evaluation:number;split:'setup-sha-mod-5-v1'}
export function saveDataset(exports:MatchExport[],root=aiRoot()):DatasetManifest {
 if(!exports.length)throw new Error('완료된 대국 기록이 없습니다.');
 const archives=new Map<string,{replay:MatchExport['replay'];source:MatchExport['record']['source'];setupSeed:string;policies:unknown}>();
 for(const e of exports){
  if(e.record?.purpose==='evaluation')throw new Error('평가 전용 대국은 경험 데이터셋에 적재하지 않습니다.');
  if(e.record?.status!=='completed'||e.finalState?.round.phase!=='ended')throw new Error('미완료 대국은 경험으로 적재하지 않습니다.');
  validateSnapshotVersions(e.record.versions);const final=replayGame(e.replay);
  if(stable(final)!==stable(e.finalState)||stable(e.record.initialState)!==stable(e.replay.initialState)||stable(e.record.decisions.flatMap(d=>d.requests))!==stable(e.replay.decisions.map(d=>d.request)))throw new Error('원본 대국과 재현 기록이 다릅니다.');
  const archive={replay:e.replay,source:e.record.source,setupSeed:e.record.setupSeed,policies:e.record.seats.map(({playerId,controller,ai})=>({playerId,controller,ai}))};
  archives.set(sha(archive),archive);
 }
 const records=[...archives.keys()].sort(),version=sha({records,encoderVersion:ENCODER_VERSION,valueVersion:VALUE_VERSION,split:'setup-sha-mod-5-v1'});
 const directory=join(root,'datasets',version);mkdirSync(directory,{recursive:true});mkdirSync(join(root,'records'),{recursive:true});
 const points:ExperiencePoint[]=[];
 for(const recordId of records){
  const archive=archives.get(recordId)!,final=replayGame(archive.replay),group=setupGroup(archive.setupSeed,final.map.rulesMode,final.players.length);
  const split=parseInt(group.slice(0,8),16)%5===0?'evaluation':'train';
  const file=join(root,'records',`${recordId}.json`),raw=stable(archive)+'\n';
  if(existsSync(file)&&readFileSync(file,'utf8')!==raw)throw new Error('원본 보관 파일이 손상되었습니다.');
  writeFileSync(file,raw,{mode:0o600});
  let state=archive.replay.initialState;
  for(const [index,{request}] of archive.replay.decisions.entries()){
   const owner=request.type==='place-initial-structure'?request.ownerId:request.playerId;
   const encoded=encodeGame(state,owner),versions=snapshotVersions();
   const idHash=sha({version,recordId,index});const uuid=`${idHash.slice(0,8)}-${idHash.slice(8,12)}-${idHash.slice(12,16)}-${idHash.slice(16,20)}-${idHash.slice(20,32)}`;
   points.push({id:uuid,vector:encoded.vector,payload:{datasetVersion:version,encoderVersion:ENCODER_VERSION,valueVersion:VALUE_VERSION,engine:versions.engine,rules:versions.rules,catalog:versions.catalog,
    mode:state.map.rulesMode,players:state.players.length,phase:state.round.phase,faction:state.players.find(p=>p.id===owner)!.factionId,split,setupGroup:group,recordId,decision:index,source:archive.source,action:request,
    remainingScores:encoded.relativePlayers.map(id=>final.players.find(p=>p.id===id)!.resources.vp-state.players.find(p=>p.id===id)!.resources.vp)}});
   state=request.type==='place-initial-structure'?applyInitialPlacement(state,request):executeGameAction(state,request);
  }
 }
 const data=points.map(p=>JSON.stringify(p)).join('\n')+'\n';
 const manifest:DatasetManifest={version,encoderVersion:ENCODER_VERSION,valueVersion:VALUE_VERSION,vectorSize:VECTOR_SIZE,versions:snapshotVersions(),records,points:points.length,pointsSha:sha(data),train:points.filter(p=>p.payload.split==='train').length,evaluation:points.filter(p=>p.payload.split==='evaluation').length,split:'setup-sha-mod-5-v1'};
 if(existsSync(join(directory,'points.jsonl'))&&readFileSync(join(directory,'points.jsonl'),'utf8')!==data)throw new Error('동일 버전 데이터셋의 내용이 변경되었습니다.');
 writeFileSync(join(directory,'points.jsonl'),data,{mode:0o600});writeFileSync(join(directory,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{mode:0o600});return manifest;
}
export function loadDataset(root:string,version:string){
 if(!/^[a-f0-9]{64}$/.test(version))throw new Error('잘못된 데이터셋 버전입니다.');
 const m=JSON.parse(readFileSync(join(root,'datasets',version,'manifest.json'),'utf8')) as DatasetManifest;
 validateSnapshotVersions(m.versions);
 if(m.version!==version||m.encoderVersion!==ENCODER_VERSION||m.valueVersion!==VALUE_VERSION||m.vectorSize!==VECTOR_SIZE)throw new Error('호환되지 않는 데이터셋입니다.');
 if(sha({records:m.records,encoderVersion:m.encoderVersion,valueVersion:m.valueVersion,split:m.split})!==version)throw new Error('데이터셋 식별값이 다릅니다.');
 return m;
}
export function verifyDataset(root:string,version:string){const m=loadDataset(root,version);
 if(sha(readFileSync(join(root,'datasets',version,'points.jsonl'),'utf8'))!==m.pointsSha)throw new Error('경험 벡터 파일이 손상되었습니다.');
 for(const id of m.records)if(!/^[a-f0-9]{64}$/.test(id)||sha(JSON.parse(readFileSync(join(root,'records',`${id}.json`),'utf8')))!==id)throw new Error('원본 대국 파일이 손상되었습니다.');
 return m;
}
/** Activation follows successful index upload; existing rooms retain their pinned version. */
export function activateDataset(root:string,version:string){loadDataset(root,version);writeFileSync(join(root,'active.json.tmp'),JSON.stringify({version}),{mode:0o600});renameSync(join(root,'active.json.tmp'),join(root,'active.json'));}
