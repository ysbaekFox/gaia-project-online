import {appendFileSync,existsSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {applyInitialPlacement} from '../src/game/setup.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {contentFingerprint,validateSnapshotVersions} from '../src/game/compatibility.ts';
import {validateGameState} from '../src/game/state-validation.ts';
import {sha,stable} from './ai-store.ts';
import type {MatchExport} from './ai-store.ts';

export interface CompletedStatesManifest {
 format:'gaia-completed-states';schemaVersion:1;id:string;file:string;sha256:string;stateCount:number;requestCount:number;
 setupSeed:string;source:MatchExport['record']['source'];purpose?:'evaluation';outcome:{playerId:string;vp:number;rank:number}[];
}
/** Materialize EVERY accepted request boundary after completion. Concatenated gzip
 * members let us write one full state at a time without keeping the game in memory N times. */
export function saveCompletedStates(game:MatchExport,root:string):CompletedStatesManifest {
 const {record,replay,finalState}=game;
 if(record.status!=='completed'||finalState.round.phase!=='ended')throw new Error('전체 상태 일괄 저장은 완료된 대국에 사용합니다.');
 validateSnapshotVersions(record.versions);validateSnapshotVersions(replay.versions);
 if(stable(record.initialState)!==stable(replay.initialState)||stable(record.decisions.flatMap(d=>d.requests))!==stable(replay.decisions.map(d=>d.request)))throw new Error('전체 상태 저장: 대국과 원본 요청열이 일치하지 않습니다.');
 const outcome=finalState.players.map(p=>({playerId:p.id,vp:p.resources.vp,rank:1+finalState.players.filter(other=>other.resources.vp>p.resources.vp).length}));
 const header={kind:'header',format:'gaia-completed-states',schemaVersion:1,versions:record.versions,setupSeed:record.setupSeed,source:record.source,...(record.purpose?{purpose:record.purpose}:{}),
  policies:record.seats.map(({playerId,controller,ai})=>({playerId,controller,ai})),outcome,
  decisions:record.decisions.map(({requests,...decision})=>({...decision,requestCount:requests.length}))};
 const id=sha({header,replay,finalStateFingerprint:contentFingerprint(finalState)}),file=`${id}.states.jsonl.gz`,manifestPath=join(root,`${id}.json`);
 if(existsSync(manifestPath)){
  const manifest=JSON.parse(readFileSync(manifestPath,'utf8')) as CompletedStatesManifest;
  if(manifest.id!==id)throw new Error('전체 상태 저장: 기존 파일의 식별자가 다릅니다.');
  readCompletedStates(root,manifest);return manifest;
 }
 mkdirSync(root,{recursive:true});const temporary=join(root,`${randomUUID()}.tmp`),digest=createHash('sha256');
 const line=(value:unknown)=>{const raw=JSON.stringify(value)+'\n';digest.update(raw);appendFileSync(temporary,gzipSync(raw),{mode:0o600});};
 try{
  let state=structuredClone(replay.initialState),index=0;validateGameState(state);line(header);line({kind:'state',index,state});
  for(const [decisionIndex,decision] of record.decisions.entries())for(const [requestIndex,request] of decision.requests.entries()){
   const entry=replay.decisions[index];
   if(contentFingerprint(state)!==entry.before)throw new Error(`전체 상태 저장: ${index}번 이전 상태가 다릅니다.`);
   state=request.type==='place-initial-structure'?applyInitialPlacement(state,request):executeGameAction(state,request);validateGameState(state);
   if(contentFingerprint(state)!==entry.after)throw new Error(`전체 상태 저장: ${index}번 결과 상태가 다릅니다.`);
   line({kind:'state',index:++index,transition:{decisionIndex,requestIndex,playerId:decision.playerId,controller:decision.controller,request},state});
  }
  if(stable(state)!==stable(finalState)||contentFingerprint(state)!==replay.finalStateFingerprint)throw new Error('전체 상태 저장: 종료 상태가 일치하지 않습니다.');
  const manifest:CompletedStatesManifest={format:'gaia-completed-states',schemaVersion:1,id,file,sha256:digest.digest('hex'),stateCount:index+1,requestCount:index,setupSeed:record.setupSeed,source:record.source,...(record.purpose?{purpose:record.purpose}:{}),outcome};
  renameSync(temporary,join(root,file));writeFileSync(`${manifestPath}.tmp`,JSON.stringify(manifest,null,2)+'\n',{mode:0o600});renameSync(`${manifestPath}.tmp`,manifestPath);return manifest;
 }finally{rmSync(temporary,{force:true});}
}
export function readCompletedStates(root:string,manifest:CompletedStatesManifest){
 if(manifest.format!=='gaia-completed-states'||manifest.schemaVersion!==1||!/^[a-f0-9]{64}$/.test(manifest.id)||manifest.file!==`${manifest.id}.states.jsonl.gz`)throw new Error('잘못된 전체 상태 파일입니다.');
 const raw=gunzipSync(readFileSync(join(root,manifest.file)));
 if(createHash('sha256').update(raw).digest('hex')!==manifest.sha256)throw new Error('전체 상태 파일의 SHA-256이 일치하지 않습니다.');
 const [header,...states]=raw.toString('utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
 if(header.format!==manifest.format||header.schemaVersion!==1||states.length!==manifest.stateCount||manifest.stateCount!==manifest.requestCount+1||states.some((s,i)=>s.kind!=='state'||s.index!==i))throw new Error('전체 상태 파일의 순서 또는 개수가 다릅니다.');
 return {header,states};
}
