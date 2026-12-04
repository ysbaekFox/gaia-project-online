import type {GameState,InitialPlacementAction} from './setup.ts';
import type {GameAction} from './actions.ts';
import {actionLabel} from './main-actions.ts';
import {booster} from './boosters.ts';
import {faction,STRUCTURE_NAMES} from './factions.ts';
import type {Resources} from './resources.ts';
export interface HistoryEntry {
 id:number;round:number;turn:number;playerId:string;type:string;label:string;
 /** Exact accepted request. Absent only in legacy display-only history. */
 request?:GameAction|InitialPlacementAction;
 position?:{q:number;r:number};
 changes:{playerId:string;resources:Partial<Resources>;powerBefore:number[];powerAfter:number[]}[];
}
/** Only call after a successful transition. No timestamps: replay remains deterministic. */
export function recordHistory(before:GameState,after:GameState,action:GameAction|InitialPlacementAction):GameState {
 let label:string;
 switch(action.type){
  case 'FACTION_BID':label=`종족 비딩 · ${action.amount}점`;break;
  case 'FACTION_PASS':label='종족 비딩 패스';break;
  case 'CHOOSE_FACTION':label=`종족 선택 · ${faction(action.factionId).name} · 비딩 ${after.factionAuction?.choices.find(c=>c.playerId===action.playerId)?.bid??0}점 (최종 차감)`;break;
  case 'place-initial-structure':label=`시작 ${STRUCTURE_NAMES[action.structureType]} 배치`;break;
  case 'BUILD_MINE':label='광산 건설';break;
  case 'SELECT_BOOSTER':label=`부스터 선택 · ${booster(action.boosterId).name}`;break;
  case 'RESOLVE_INCOME':label='파워 수입 순서 선택';break;
  case 'FINISH_INCOME':label='수입 완료';break;
  case 'RESOLVE_POWER':label=action.accept?'파워 충전 수락':'파워 충전 거절';break;
  case 'PASS':label=`패스${action.boosterId?` · ${booster(action.boosterId).name} 부스터`:''}`;break;
  default:label=actionLabel(action);
 }
 if(action.type==='CHOOSE_MINE'){
  const structure=after.structures.find(s=>s.ownerId===action.playerId&&s.position.q===action.position.q&&s.position.r===action.position.r);
  if(structure)label=`${STRUCTURE_NAMES[structure.type]} ${structure.type==='mine'?'건설':'업그레이드'}`;
 }
 const position='position' in action&&action.position?{q:action.position.q,r:action.position.r}:undefined;
 if(position)label+=` (${position.q}, ${position.r})`;
 if(after.round.number!==before.round.number)label+=` · ${after.round.number}라운드 수입 시작`;
 else if(!before.round.incomeApplied&&after.round.incomeApplied)label+=` · ${after.round.number}라운드 자원 수입 지급`;
 else if(after.main.pending.length)label+=' · 후속 선택 대기';
 const changes:HistoryEntry['changes']=[];
 for(const player of after.players){
  const old=before.players.find(p=>p.id===player.id)!;
  const resources:Partial<Resources>={};
  for(const key of Object.keys(player.resources) as (keyof Resources)[]){const delta=player.resources[key]-old.resources[key];if(delta)resources[key]=delta;}
  if(Object.keys(resources).length||old.power.bowls.some((n,i)=>n!==player.power.bowls[i]))changes.push({playerId:player.id,resources,powerBefore:[...old.power.bowls],powerAfter:[...player.power.bowls]});
 }
 const entry:HistoryEntry={id:(before.history?.at(-1)?.id??0)+1,round:before.round.number,turn:before.action.turn,playerId:'ownerId' in action?action.ownerId:action.playerId,type:action.type,request:structuredClone(action),label,...(position?{position}:{}),changes};
 return {...after,history:[...(before.history??[]),entry]};
}
