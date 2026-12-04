import {readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {contentFingerprint} from '../src/game/compatibility.ts';
const [directory,output]=process.argv.slice(2);if(!directory||!output)throw new Error('사용법: ai-improvement-report.ts <cycle 디렉토리> <보고서.json>');
const root=resolve(directory),arenas=[];
for(const name of readdirSync(root).filter(n=>n.startsWith('arena'))){
 const path=join(root,name);if(!existsSync(join(path,'arena.json'))||existsSync(join(path,'invalidated.json')))continue;
 const summary=JSON.parse(readFileSync(join(path,'arena.json'),'utf8')),version=summary.candidate.search.valueModelVersion;
 const roles={candidate:{decisions:0,budgetLimited:0,iterations:0,policyCalls:0,valueCalls:0},incumbent:{decisions:0,budgetLimited:0,iterations:0,policyCalls:0,valueCalls:0}};
 const groups=new Map<string,{fingerprint:string;players:Set<string>}>();let verified=0;
 for(const game of summary.games){
  const room=JSON.parse(readFileSync(join(path,`${game.id}.room.json`),'utf8'));
  const candidates=room.record.seats.filter((s:any)=>s.ai?.search?.valueModelVersion===version);if(candidates.length!==1)throw new Error('후보 좌석 수 불일치');
  const candidate=candidates[0].playerId,group=groups.get(game.setupSeed),fingerprint=contentFingerprint(room.record.initialState);
  if(group){if(group.fingerprint!==fingerprint||group.players.has(candidate))throw new Error('셋업/좌석 교대 검증 실패');group.players.add(candidate);}else groups.set(game.setupSeed,{fingerprint,players:new Set([candidate])});
  if(room.record.purpose!=='evaluation')throw new Error('평가 기록 표시 누락');
  if(game.status==='completed'){if(room.record.completionVerification!=='replayed-identical-state')throw new Error('완료 요청 재현 검증 누락');verified++;}
  for(const d of room.record.decisions){const r=roles[d.playerId===candidate?'candidate':'incumbent'],s=d.analysis?.search;r.decisions++;r.budgetLimited+=Number(!!s?.budgetLimited);r.iterations+=s?.iterations??0;r.policyCalls+=s?.valueModel?.policyCalls??0;r.valueCalls+=s?.valueModel?.calls??0;}
 }
 if([...groups.values()].some(g=>g.players.size!==4))throw new Error('네 좌석 비교 누락');
 arenas.push({directory:name,modelVersion:version,policyMode:summary.candidate.search.policyMode??'absolute',completed:summary.completed,failed:summary.failed,meanVP:summary.meanVP,opponentMeanVP:summary.opponentMeanVP,meanRank:summary.meanRank,winShare:summary.winShare,gate:summary.gate,roles,verification:{sameInitialStatePerSetup:true,eachCandidateSeatOnce:true,allMarkedEvaluation:true,replayedCompletedGames:verified},games:summary.games});
}
if(!arenas.length)throw new Error('완료한 평가 보고서가 없습니다.');
const report={format:'gaia-improvement-comparison',arenas,allPromotionsRejected:arenas.every(a=>!a.gate.accepted),note:'Two setup blocks per candidate are diagnostic, not evidence of general strength. Global policy not activated.'};
writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(arenas.map(({roles,games,verification,...a})=>a),null,2));
