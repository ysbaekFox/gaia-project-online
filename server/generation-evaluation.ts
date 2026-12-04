/** Current-generation opponents only. These are development diagnostics, not an Elo/promotion gate. */
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {runSelfPlayBatch} from './self-play.ts';
import type {BatchOptions} from './self-play.ts';
import type {FixedSetup} from './fixed-setup.ts';
import type {AiSettings} from '../src/ai/types.ts';
import type {Room} from '../src/multiplayer/room.ts';
import {ADVANCED_TECH,EXP_ADVANCED} from '../src/game/main-state.ts';
import type {BatchProgress} from './self-play-progress.ts';
import {loadValueModel} from './value-client.ts';
import {assertSameModelSeats} from './ai-profile.ts';
import {setupGroup} from './ai-store.ts';

export const SAME_GENERATION='same-generation-v1';
export interface GenerationEvaluationOptions {
 profile:Omit<AiSettings,'seed'>;fixedSetup?:FixedSetup;seed:string;mode:'base'|'lost-fleet';players:2|3|4;
 setups:number;concurrency:number;out:string;
}
export function generationBatchOptions(o:GenerationEvaluationOptions):BatchOptions {
 if(!o.profile.search?.valueModelVersion||o.profile.search.exploration)throw new Error('같은 세대 평가는 탐색 무작위 선택을 끈 모델이 필요합니다.');
 if(!Number.isInteger(o.setups)||o.setups<1||o.setups>128||o.fixedSetup&&o.setups!==1)throw new Error('잘못된 평가 셋업 수');
 const games=o.setups*o.players;
 // All seats use one profile. Stable seeds allow generation-to-generation diagnostics
 // without bringing old models into the game. Fixed setups use independent decision seeds.
 return {sameGeneration:true,games,concurrency:o.concurrency,mode:o.mode,players:o.players,seed:`${o.seed}:same-generation-evaluation`,out:o.out,profile:o.profile,evaluation:true,
  ...(o.fixedSetup?{fixedSetup:o.fixedSetup}:{setupSeeds:Array.from({length:games},(_,i)=>`${o.seed}:same-generation-evaluation:setup:${i}`)})};
}
export function generationGameResult(room:Room,modelVersion:string){
 assertSameModelSeats(room,modelVersion);
 if(room.record?.purpose!=='evaluation')throw new Error('평가 전용 기록이 필요합니다.');
 if(room.record.status!=='completed'||room.game?.round.phase!=='ended')return {id:room.id,status:room.record.status,failure:room.ai?.failure,players:[]};
 const s=room.game,best=Math.max(...s.players.map(p=>p.resources.vp));
 const players=s.players.map(p=>{
  const responses=(s.history??[]).filter(h=>h.playerId===p.id&&h.request?.type==='RESOLVE_POWER');
  const accepted=responses.filter(h=>h.request?.type==='RESOLVE_POWER'&&h.request.accept);
  return {id:p.id,faction:p.factionId,vp:p.resources.vp,rank:1+s.players.filter(x=>x.resources.vp>p.resources.vp).length,winner:p.resources.vp===best,
   research:{...p.research},technologies:s.main.technologies[p.id].length,advancedTechnologies:s.main.technologies[p.id].filter(t=>ADVANCED_TECH.includes(t.id)||EXP_ADVANCED.includes(t.id)).length,
   federations:s.main.federations.filter(f=>f.ownerId===p.id).length,
   passivePower:{responses:responses.length,accepted:accepted.length,declined:responses.length-accepted.length,vpPaid:accepted.reduce((n,h)=>n-h.changes.filter(c=>c.playerId===p.id).reduce((v,c)=>v+Math.min(0,c.resources.vp??0),0),0)}};
 });
 return {id:room.id,status:'completed',players};
}
export function summarizeGeneration(games:ReturnType<typeof generationGameResult>[]){
 const players=games.filter(g=>g.status==='completed').flatMap(g=>g.players),winners=players.filter(p=>p.winner);
 const mean=(xs:number[])=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
 return {playerResults:players.length,meanVP:mean(players.map(p=>p.vp)),maxVP:players.length?Math.max(...players.map(p=>p.vp)):null,
  reached150Rate:mean(players.map(p=>Number(p.vp>=150))),winnerMeanVP:mean(winners.map(p=>p.vp)),winnerReached150Rate:mean(winners.map(p=>Number(p.vp>=150))),
  meanTechnologies:mean(players.map(p=>p.technologies)),meanAdvancedTechnologies:mean(players.map(p=>p.advancedTechnologies)),meanFederations:mean(players.map(p=>p.federations)),
  meanResearchLevels:mean(players.map(p=>Object.values(p.research).reduce((a,b)=>a+b,0))),
  passivePower:{responses:players.reduce((n,p)=>n+p.passivePower.responses,0),accepted:players.reduce((n,p)=>n+p.passivePower.accepted,0),declined:players.reduce((n,p)=>n+p.passivePower.declined,0),vpPaid:players.reduce((n,p)=>n+p.passivePower.vpPaid,0)},
  // Every seat has the same model; aggregate win rate cannot establish strength.
  jointWinRate:null,meanScoreMargin:null,gate:{accepted:false,reason:'same-generation-diagnostic-only'}};
}
export async function runGenerationEvaluation(o:GenerationEvaluationOptions,log?:(p:BatchProgress)=>void,control:{resume?:boolean;signal?:AbortSignal}={}){
 const options=generationBatchOptions(o),version=o.profile.search!.valueModelVersion!,model=loadValueModel(version);
 if(model.fixedSetupFingerprint!==o.fixedSetup?.fingerprint)throw new Error('모델의 고정 셋업과 평가가 다릅니다.');
 if(!o.fixedSetup&&options.setupSeeds!.some(seed=>model.seenSetupGroups?.includes(setupGroup(seed,o.mode,o.players))))throw new Error('학습/검증 셋업을 평가에 재사용할 수 없습니다.');
 const batch=await runSelfPlayBatch(options,log,control);
 const games=batch.results.map((r:{id:string})=>generationGameResult(JSON.parse(readFileSync(join(o.out,`${r.id}.room.json`),'utf8')),version));
 const report={format:'gaia-generation-evaluation',protocol:SAME_GENERATION,modelVersion:version,scope:o.fixedSetup?'training-setup-same-generation':'held-out-same-generation',
  ...(o.fixedSetup?{fixedSetupFingerprint:o.fixedSetup.fingerprint}:{}),completed:batch.completed,failed:batch.failed,wallMs:batch.wallMs,...summarizeGeneration(games),games};
 writeFileSync(join(o.out,'evaluation.json'),JSON.stringify(report,null,2)+'\n');return report;
}
