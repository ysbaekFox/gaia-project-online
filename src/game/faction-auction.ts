import type {GameState} from './setup.ts';
import {createInitialGame} from './setup.ts';
import type {FactionId} from './factions.ts';
import {faction} from './factions.ts';
import {terraformingFromColorOrder} from './terraforming.ts';
export interface FactionAuction {
 version:1;revision:number;round:number;status:'bidding'|'choosing'|'complete';
 order:string[];candidates:FactionId[];passed:string[];currentPlayerId:string;
 leaderId:string|null;bid:number;
 choices:{playerId:string;factionId:FactionId;bid:number}[];
}
export type AuctionAction=
 |{type:'FACTION_BID';playerId:string;revision:number;amount:number}
 |{type:'FACTION_PASS';playerId:string;revision:number}
 |{type:'CHOOSE_FACTION';playerId:string;revision:number;factionId:FactionId};
export const auctionActive=(s:GameState)=>!!s.factionAuction&&s.factionAuction.status!=='complete';
export function biddingScore(s:GameState,id:string){return s.factionAuction?.choices.find(c=>c.playerId===id)?.bid??0;}
export function beginFactionAuction(state:GameState):GameState {
 if(state.factionAuction||state.structures.length||state.placement.index||state.round.phase!=='initial-placement'||state.history?.length)throw new Error('새 게임의 시작 배치 전에만 종족 비딩을 시작할 수 있습니다.');
 const first=state.playerOrder.indexOf(state.firstPlayerId),order=[...state.playerOrder.slice(first),...state.playerOrder.slice(0,first)];
 return {...state,round:{...state.round,phase:'faction-auction'},factionAuction:{version:1,revision:0,round:1,status:'bidding',order,candidates:state.players.map(p=>p.factionId),passed:[],currentPlayerId:order[0],leaderId:null,bid:0,choices:[]}};
}
export function legalAuctionActions(state:GameState,playerId?:string):AuctionAction[]{
 const a=state.factionAuction;if(!a||a.status==='complete'||playerId&&playerId!==a.currentPlayerId)return [];
 const timing={playerId:a.currentPlayerId,revision:a.revision};
 if(a.status==='choosing')return a.candidates.filter(f=>!a.choices.some(c=>c.factionId===f)).map(factionId=>({type:'CHOOSE_FACTION',...timing,factionId}));
 const amount=a.leaderId===null?0:a.bid+1;
 return [...(Number.isSafeInteger(amount)?[{type:'FACTION_BID' as const,...timing,amount}]:[]),{type:'FACTION_PASS',...timing}];
}
export function executeAuctionAction(state:GameState,action:AuctionAction):GameState {
 const current=state.factionAuction;
 if(!current||current.status==='complete'||state.round.phase!=='faction-auction')throw new Error('종족 비딩 단계가 아닙니다.');
 if(action.playerId!==current.currentPlayerId||action.revision!==current.revision)throw new Error('현재 비딩 차례가 아니거나 오래된 요청입니다.');
 const a=structuredClone(current),remaining=()=>a.order.filter(id=>!a.choices.some(c=>c.playerId===id));
 if(action.type==='CHOOSE_FACTION'){
  if(a.status!=='choosing'||!a.candidates.includes(action.factionId)||a.choices.some(c=>c.factionId===action.factionId))throw new Error('지금 선택할 수 있는 종족이 아닙니다.');
  a.choices.push({playerId:action.playerId,factionId:action.factionId,bid:a.bid});
  const rest=remaining();a.passed=[];a.leaderId=null;a.bid=0;
  if(!rest.length)a.status='complete';
  else{a.round++;a.currentPlayerId=rest[0];a.status=rest.length===1?'choosing':'bidding';}
 }else{
  if(a.status!=='bidding')throw new Error('낙찰된 종족을 먼저 선택하세요.');
  if(action.type==='FACTION_BID'){
   if(!Number.isSafeInteger(action.amount)||action.amount<0||(a.leaderId!==null&&action.amount<=a.bid))throw new Error('현재 최고 입찰액보다 큰 0 이상의 정수를 입력하세요.');
   a.leaderId=action.playerId;a.bid=action.amount;
  }else if(action.type==='FACTION_PASS')a.passed.push(action.playerId);
  else throw new Error('잘못된 비딩 요청입니다.');
  const active=remaining().filter(id=>!a.passed.includes(id));
  if(active.length===1){a.status='choosing';a.currentPlayerId=active[0];if(a.leaderId===null)a.bid=0;}
  else{
   const index=a.order.indexOf(action.playerId);
   const next=[...a.order.slice(index+1),...a.order.slice(0,index+1)].find(id=>active.includes(id)&&id!==a.leaderId);
   if(!next)throw new Error('다음 입찰자를 찾을 수 없습니다.');a.currentPlayerId=next;
  }
 }
 a.revision++;
 if(a.status!=='complete')return {...state,factionAuction:a};
 // Finalize faction-dependent starting pieces/research in the original seats.
 // Public map/tiles/boosters and the pre-drawn color order never reroll.
 const players=state.players.map(seat=>{
  const choice=a.choices.find(c=>c.playerId===seat.id)!;
  const original=state.players.find(p=>p.factionId===choice.factionId)!;
  return {...structuredClone(original),id:seat.id,number:seat.number,color:faction(choice.factionId).color};
 });
 const next=createInitialGame(state.map,players,state.firstPlayerId,state.playerOrder,'auction-finalize');
 for(const key of ['technologySlots','federationSupply','reservedFederation','artifacts','economySide','roundScoring','finalScoring'] as const)Object.assign(next.main,{[key]:structuredClone(state.main[key])});
 next.round={...structuredClone(state.round),phase:'initial-placement'};
 next.terraforming=terraformingFromColorOrder(players,state.playerOrder,state.firstPlayerId,state.terraforming.colorOrder);
 return {...next,history:state.history,factionAuction:a};
}
