import {SCORING_CONVERSION_STRATEGY} from '../src/ai/planning-strategy.ts';
import {SCORING_CONVERSION_POTENTIAL,scoringConversionEconomy,scoringConversionTransition} from '../src/ai/scoring-conversion.ts';
import {TECHNOLOGY_RETURN_STRATEGY} from '../src/ai/planning-strategy.ts';
import {TECHNOLOGY_RETURN_POTENTIAL,technologyReturnEconomy,technologyReturnTransition} from '../src/ai/technology-return.ts';
import {EVIDENCE_POLICY_TARGET,validatedEvidencePolicy} from '../src/ai/exploration.ts';
import type {DecisionSummary} from '../src/ai/types.ts';
import {readJsonLines} from './json-lines.ts';
import {humanPosition} from './human-training.ts';
import {usesEvidencePolicy,isPlanningStrategy,PLANNING_POTENTIAL,planningEconomy,planningTransition,supportedStrategy} from '../src/ai/planning-strategy.ts';
import {encodingContract,encodeModelState,encodeModelActions,semanticActionKey} from '../src/ai/model-encoding.ts';
import {ECONOMY_VERSION,ECONOMY_TARGET,ECONOMY_POTENTIAL,economyBreakdown,economyTransition,terminalUtilities} from '../src/ai/economy-objective.ts';
import {readFileSync,readdirSync,mkdirSync,writeFileSync,appendFileSync,copyFileSync,renameSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {aiRoot,sha,stable,setupGroup} from './ai-store.ts';
import {assertTrainingRecord} from './policy-dataset.ts';
import {applyInitialPlacement} from '../src/game/setup.ts';
import {executeGameAction,previewGameAction} from '../src/game/actions.ts';
import {contentFingerprint,snapshotVersions} from '../src/game/compatibility.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {WIN_TARGET,WIN_VALUE_VERSION,terminalWins} from '../src/ai/win-objective.ts';
import type {MatchExport} from './ai-store.ts';
export const winSplit=(group:string)=>parseInt(group.slice(0,8),16)%5===0?'evaluation':'train';
/** Raw visits remain audit data; V11 policy labels exclude forced expansion visits. */
export function evidencePolicyFields(strategy:string|undefined,targetVersion:string|undefined,rows:NonNullable<DecisionSummary['search']>['roots'][number]['visits']){
 if(!usesEvidencePolicy(strategy))return {};
 if(targetVersion!==EVIDENCE_POLICY_TARGET)throw new Error('탐색 정책 표적 버전 불일치');
 return {policySource:EVIDENCE_POLICY_TARGET,policyTargets:validatedEvidencePolicy(rows),policyPriors:rows.map(v=>v.prior)};
}
/** Uses every recorded search root, including atomic draft/income follow-ups.
 * Originals retain all states; bounded samples only limit training memory. */
export function buildWinDataset(o:{encoderVersion?:string;reencode?:boolean;sources:string[];humanSources?:string[];humanFraction?:number;humanCandidates?:number;samplesPerGame:number;seed:string;root?:string;signal?:AbortSignal;objective?:string;economyWeight?:number;strategyVersion?:string;fixedSetupFingerprint?:string}){
 if(!Number.isInteger(o.samplesPerGame)||o.samplesPerGame<1||o.samplesPerGame>1024)throw new Error('samples-per-game: 1~1024');
 if(o.fixedSetupFingerprint!==undefined&&!/^[a-f0-9]{64}$/.test(o.fixedSetupFingerprint))throw new Error('잘못된 고정 셋업 지문');
 const humanFraction=o.humanFraction??.2,humanCandidates=o.humanCandidates??40;
 if(!Number.isFinite(humanFraction)||humanFraction<=0||humanFraction>=1||!Number.isInteger(humanCandidates)||humanCandidates<2||humanCandidates>1000)throw new Error('사람 학습 비율은 0~1 사이, 후보 수는 2~1000이어야 합니다.');
 const rowSources={train:{human:0,self:0},evaluation:{human:0,self:0}};
 const encoding=encodingContract(o.encoderVersion),planning=isPlanningStrategy(o.strategyVersion),technologyReturn=o.strategyVersion===TECHNOLOGY_RETURN_STRATEGY,scoringConversion=o.strategyVersion===SCORING_CONVERSION_STRATEGY;
 const objective=o.objective??WIN_VALUE_VERSION,economy=objective===ECONOMY_VERSION,weight=o.economyWeight??1;
 if(![WIN_VALUE_VERSION,ECONOMY_VERSION].includes(objective)||![0,1].includes(weight))throw new Error('데이터셋 목표/보조 평가 불일치');
 if(o.strategyVersion!==undefined&&!supportedStrategy(o.strategyVersion))throw new Error('알 수 없는 데이터셋 전략 버전');
 const base=join(o.root??aiRoot(),'policy-datasets');mkdirSync(base,{recursive:true});
 const temp=join(base,`win-pending-${process.pid}-${Date.now()}`);mkdirSync(join(temp,'records'),{recursive:true});writeFileSync(join(temp,'rows.jsonl'),'');
 const records:any[]=[],counts={train:0,evaluation:0},types:Record<string,number>={},seen=new Set<string>(),digest=createHash('sha256');let rows=0,available=0;const coverage={availableTypes:{} as Record<string,number>,availableRounds:{} as Record<string,number>,sampledRounds:{} as Record<string,number>};
 try{
  for(const {source,human} of [...o.sources.map(source=>({source,human:false})),...(o.humanSources??[]).map(source=>({source,human:true}))])for(const name of readdirSync(source).filter(f=>f.endsWith('.record.json')).sort()){
   o.signal?.throwIfAborted();const bytes=readFileSync(join(source,name)),e=JSON.parse(bytes.toString()) as MatchExport;assertTrainingRecord(e);
   if(human&&(e.record.source!=='human-ai'||e.record.seats.filter(s=>s.controller==='human').length!==1))throw new Error('사람 학습 입력에는 사람 1명과 AI의 대국이 필요합니다.');
   if(!human&&e.record.source==='human-ai')throw new Error('사람 대국은 humanSources로 명시하세요.');
   const id=createHash('sha256').update(bytes).digest('hex');if(seen.has(id))continue;seen.add(id);
   const group=setupGroup(e.record.setupSeed,e.finalState.map.rulesMode,e.finalState.players.length),split=o.fixedSetupFingerprint?(human?winSplit(id):e.record.fixedSetup?.split):winSplit(group);
   if(o.fixedSetupFingerprint){if(e.record.fixedSetup?.fingerprint!==o.fixedSetupFingerprint||sha(e.record.initialState)!==o.fixedSetupFingerprint||!['train','evaluation'].includes(split??''))throw new Error('고정 셋업 기록/분할 불일치');}
   else if(e.record.fixedSetup)throw new Error('고정 셋업 기록은 해당 실험 데이터셋에서만 사용하세요.');
   if(split!=='train'&&split!=='evaluation')throw new Error('대국 학습/검증 분할이 없습니다.');
   records.push({...(human?{source:'human-ai'}:{}),id,file:`records/${id}.json`,setupGroup:group,setupSeed:e.record.setupSeed,split});copyFileSync(join(source,name),join(temp,'records',`${id}.json`));
   let state=e.replay.initialState;const positions:any[]=[];
   for(const [decisionIndex,decision] of e.record.decisions.entries()){
    if(e.record.seats.find(s=>s.playerId===decision.playerId)?.controller!==decision.controller)throw new Error('기록의 사람/AI 좌석과 결정 출처가 다릅니다.');
    const search=decision.analysis?.search;let rootIndex=0;
    for(const [requestIndex,request] of decision.requests.entries()){
     const root=search?.roots[rootIndex];
     if(human&&decision.controller==='human'){
      const demonstrated=humanPosition(state,request,decision.playerId,e.finalState,{strategyVersion:o.strategyVersion,economy,weight,maxCandidates:humanCandidates});
      positions.push({...demonstrated,...(o.fixedSetupFingerprint?{splitGroup:id}:{}),recordId:id,decision:decisionIndex,request:requestIndex,setupGroup:group,split,opponentPolicies:e.record.seats.filter(s=>s.controller==='ai').map(s=>({playerId:s.playerId,policyVersion:s.ai?.policyVersion,modelVersion:s.ai?.search?.valueModelVersion??null}))});
     }
     if(!human&&root&&search!.valueVersion===objective&&root.stateFingerprint===contentFingerprint({...state,history:[]})){
      if(!o.reencode&&search!.encoderVersion!==encoding.encoderVersion)throw new Error('탐색/학습 입력 버전 불일치. 구형 기록은 명시적 재인코딩이 필요합니다.');
      if(planning&&search!.potentialVersion!==(scoringConversion?SCORING_CONVERSION_POTENTIAL:technologyReturn?TECHNOLOGY_RETURN_POTENTIAL:PLANNING_POTENTIAL))throw new Error('탐색 잠재 가치 버전 불일치');
      if(search!.strategyVersion!==o.strategyVersion)throw new Error('탐색 기록과 데이터셋의 전략 버전 불일치');
      if(economy&&(search!.economyWeight??1)!==weight)throw new Error('탐색 기록과 데이터셋의 경제 평가 가중치 불일치');
      if(semanticActionKey(root.selected)!==semanticActionKey(request))throw new Error('탐색 선택과 확정 요청 불일치');
      for(const v of root.visits){if(v.action.type==='place-initial-structure')applyInitialPlacement(state,v.action);else if(!previewGameAction(state,v.action).legal)throw new Error('기록된 탐색 후보가 불법입니다.');}
      const perspective=actingPlayer(state),offset=state.playerOrder.indexOf(perspective),encoded={perspective,relativePlayers:[...state.playerOrder.slice(offset),...state.playerOrder.slice(0,offset)]},finalScores=encoded.relativePlayers.map(pid=>e.finalState.players.find(p=>p.id===pid)!.resources.vp);
      if(!root.visits.length||root.visits.reduce((n,v)=>n+v.visits,0)<=0)throw new Error('방문 분포 누락');
      const after=economy?(request.type==='place-initial-structure'?applyInitialPlacement(state,request):executeGameAction(state,request)):null;
      const economic=economy?encoded.relativePlayers.map(pid=>(scoringConversion?scoringConversionEconomy:technologyReturn?technologyReturnEconomy:planning?planningEconomy:economyBreakdown)(state,pid)):[];
      const terminal=terminalUtilities(finalScores);
      const transition=after?(scoringConversion?scoringConversionTransition:technologyReturn?technologyReturnTransition:planning?planningTransition:economyTransition)(state,after,weight):null;
      positions.push({...evidencePolicyFields(o.strategyVersion,search!.policyTargetVersion,root.visits),sourceEncoderVersion:search!.encoderVersion,...(o.fixedSetupFingerprint?{splitGroup:id}:{}),...(o.strategyVersion?{strategyVersion:o.strategyVersion,guidance:root.visits.map(v=>v.guidance)}:{}),...(economy?{potential:economic.map(e=>e.potential),economy:economic,terminalUtilities:terminal,shapedReturns:terminal.map((v,i)=>v-weight*economic[i].potential),transition:encoded.relativePlayers.map(pid=>{const i=state.players.findIndex(p=>p.id===pid);return {nextPotential:transition!.after[i],delta:transition!.delta[i],reward:transition!.reward[i]};})}:{}),recordId:id,decision:decisionIndex,request:requestIndex,setupGroup:group,split,stateFingerprint:root.stateFingerprint,_state:state,_perspective:encoded.perspective,visits:root.visits.map(v=>v.visits),requests:root.visits.map(v=>v.action),selected:root.selected,finalScores,wins:terminalWins(finalScores),round:state.round.number,phase:state.round.phase,modelVersion:search!.valueModel?.version});rootIndex++;
     }
     state=request.type==='place-initial-structure'?applyInitialPlacement(state,request):executeGameAction(state,request);
    }
    if(!human&&search?.valueVersion===objective&&rootIndex!==search.roots.length)throw new Error('후속 탐색 상태를 원본 요청열에서 찾지 못했습니다.');
   }
   if(!positions.length)throw new Error('승리 우선 탐색 기록이 없습니다. 과거 VP 기록은 재분석해야 합니다.');
   available+=positions.length;for(const r of positions){coverage.availableTypes[r.selected.type]=(coverage.availableTypes[r.selected.type]??0)+1;coverage.availableRounds[r.round]=(coverage.availableRounds[r.round]??0)+1;}
   // Round/phase/action strata include rare technology, power and income decisions.
   const groups=new Map<string,any[]>();
   for(const r of positions){const k=`${r.round}:${r.phase}:${r.selected.type}`,g=groups.get(k)??[];g.push(r);groups.set(k,g);}
   const queues=[...groups.entries()].sort(([a],[b])=>sha({seed:o.seed,id,key:a}).localeCompare(sha({seed:o.seed,id,key:b}))).map(([,g])=>g.sort((a,b)=>sha({seed:o.seed,id,d:a.decision,r:a.request}).localeCompare(sha({seed:o.seed,id,d:b.decision,r:b.request}))));
   let n=0;while(n<o.samplesPerGame&&queues.some(q=>q.length))for(const q of queues)if(q.length&&n<o.samplesPerGame){const {_state,_perspective,...r}=q.shift();r.vector=encodeModelState(_state,encoding.encoderVersion,_perspective).vector;r.actions=encodeModelActions(_state,r.requests,encoding.encoderVersion,_perspective);const line=JSON.stringify(r)+'\n';appendFileSync(join(temp,'rows.jsonl'),line);digest.update(line);n++;rows++;counts[split]++;rowSources[split][human?'human':'self']++;coverage.sampledRounds[r.round]=(coverage.sampledRounds[r.round]??0)+1;types[r.selected.type]=(types[r.selected.type]??0)+1;}
  }
  if(!counts.train||!counts.evaluation)throw new Error('완료된 학습·검증 셋업이 각각 필요합니다.');
  const hasHuman=Object.values(rowSources).some(c=>c.human>0);
  if(o.humanSources?.length&&!hasHuman)throw new Error('학습할 사람 선택이 없습니다.');
  let rowsSha=digest.digest('hex');
  if(hasHuman){
   const weighted=join(temp,'weighted.jsonl'),weightedDigest=createHash('sha256');writeFileSync(weighted,'');
   for(const r of readJsonLines(join(temp,'rows.jsonl'))){const c=rowSources[r.split as 'train'|'evaluation'],isHuman=r.policySource==='human-choice-v1';
    r.policySource??='search-visits-v1';r.sampleWeight=c.human&&c.self?(c.human+c.self)*(isHuman?humanFraction/c.human:(1-humanFraction)/c.self):1;
    const line=JSON.stringify(r)+'\n';appendFileSync(weighted,line);weightedDigest.update(line);
   }
   renameSync(weighted,join(temp,'rows.jsonl'));rowsSha=weightedDigest.digest('hex');
  }
  const contract={...(usesEvidencePolicy(o.strategyVersion)?{searchPolicyTarget:EVIDENCE_POLICY_TARGET,...(!hasHuman?{policyTarget:EVIDENCE_POLICY_TARGET}:{})}:{}),...(hasHuman?{humanLearning:{version:'human-demonstrations-v1',fraction:humanFraction,candidates:humanCandidates,counts:rowSources},policyTarget:'mixed-search-human-v1'}:{}),...(o.fixedSetupFingerprint?{fixedSetupFingerprint:o.fixedSetupFingerprint,validationScope:'same-setup-held-out-trajectories'}:{}),...(o.strategyVersion?{strategyVersion:o.strategyVersion}:{}),format:'gaia-policy-dataset',schemaVersion:2,target:economy?ECONOMY_TARGET:WIN_TARGET,rewardVersion:objective,...(economy?{economyWeight:weight,potentialVersion:scoringConversion?SCORING_CONVERSION_POTENTIAL:technologyReturn?TECHNOLOGY_RETURN_POTENTIAL:planning?PLANNING_POTENTIAL:ECONOMY_POTENTIAL,gamma:1}:{} ),...encoding,...(o.reencode?{reencoded:true,policyLabels:'original-search-visits-not-reanalysed'}:{}),versions:snapshotVersions(),records,rows,rowsSha,counts,availableRoots:available,types,coverage,selectionSeed:o.seed,samplesPerGame:o.samplesPerGame,split:o.fixedSetupFingerprint?'fixed-setup-trajectories-v1':'setup-sha-mod-5-v1'};
  const version=sha(contract),dest=join(base,version);writeFileSync(join(temp,'manifest.json'),JSON.stringify({...contract,version},null,2)+'\n');
  if(existsSync(dest)){if(stable(JSON.parse(readFileSync(join(dest,'manifest.json'),'utf8')))!==stable({...contract,version})||createHash('sha256').update(readFileSync(join(dest,'rows.jsonl'))).digest('hex')!==contract.rowsSha)throw new Error('기존 데이터셋 무결성 실패');rmSync(temp,{recursive:true});}else renameSync(temp,dest);
  return {...contract,version};
 }catch(e){rmSync(temp,{recursive:true,force:true});throw e;}
}
