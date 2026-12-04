import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {aiRoot} from '../server/ai-store.ts';
import {generateCandidates} from '../src/ai/candidates.ts';
import {applyInitialPlacement,currentStep} from '../src/game/setup.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {seededRandom} from '../src/map/state.ts';
const [version,out]=process.argv.slice(2);
if(!/^[a-f0-9]{64}$/.test(version??'')||!out)throw new Error('사용법: ai-candidate-audit.ts <정책 데이터셋 version> <보고서 경로>');
const root=join(aiRoot(),'policy-datasets',version),manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
const rows=readFileSync(join(root,'rows.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l)),checks:any[]=[];
for(const record of manifest.records){
 const e=JSON.parse(readFileSync(join(root,record.file),'utf8')),selected=new Map(rows.filter(r=>r.recordId===record.id).map(r=>[r.decision,r]));let state=e.record.initialState;
 for(const [index,decision] of e.record.decisions.entries()){
  if(selected.has(index)&&!currentStep(state)){
   const seed=`candidate-audit:${record.id}:${index}`,small=generateCandidates(state,actingPlayer(state),{maxCandidates:40,random:seededRandom(seed)}),large=generateCandidates(state,actingPlayer(state),{maxCandidates:80,random:seededRandom(seed)});
   const types=(cs:any[])=>[...new Set(cs.map(c=>c.action.type))];
   checks.push({recordId:record.id,decision:index,round:state.round.number,small:small.report,large:large.report,smallTypes:types(small.candidates),largeTypes:types(large.candidates),searchedTypes:[...new Set(selected.get(index)!.requests.map((a:any)=>a.type))]});
  }
  for(const request of decision.requests)state=request.type==='place-initial-structure'?applyInitialPlacement(state,request):executeGameAction(state,request);
 }
}
const familyCounts:Record<string,number>={};for(const c of checks)for(const family of c.small.omittedFamilies)familyCounts[family]=(familyCounts[family]??0)+1;
const result={dataset:version,positions:checks.length,positionsWithCandidateLimit:checks.filter(c=>c.small.omittedLegal>0).length,positionsWithMissingFamilies:checks.filter(c=>c.small.omittedFamilies.length).length,omittedFamilies:familyCounts,positionsWhereTeacherSearchMissedAvailableTypes:checks.filter(c=>c.largeTypes.some((t:string)=>!c.searchedTypes.includes(t))).length,checks};
writeFileSync(out,JSON.stringify(result,null,2)+'\n');const {checks:_,...summary}=result;console.log(JSON.stringify(summary));
