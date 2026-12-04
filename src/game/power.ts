import {cloneGameState} from './clone-state.ts';
import type { GameState } from './setup.ts';
import type { Player } from './factions.ts';
import type { Power } from './resources.ts';

export interface PowerOffer { playerId:string; power:number }
export interface ChargeOption { amount:number; vp:number; power:Power; tokenTiming:'before'|'after'|null }
export const hasInstitute=(state:GameState,id:string)=>state.structures.some(s=>s.ownerId===id&&s.type==='planetaryInstitute');
const capacity=(p:Power)=>p.bowls[0]*2+p.bowls[1]+(p.brainstone===0?2:p.brainstone===1?1:0);
/** All legal token/Brainstone paths, preserving the rule that bowl I must empty first. */
function chargePaths(power:Power,amount:number):Power[] {
  let paths=[structuredClone(power)];
  for(let n=0;n<amount;n++) {
    const next:Power[]=[];
    for(const p of paths) {
      const bowl=p.bowls[0]>0||p.brainstone===0?0:1;
      if(p.bowls[bowl]>0){const q=structuredClone(p);q.bowls[bowl]--;q.bowls[bowl+1]++;next.push(q);}
      if(p.brainstone===bowl){const q=structuredClone(p);q.brainstone=(bowl+1) as 1|2;next.push(q);}
    }
    paths=[...new Map(next.map(p=>[JSON.stringify(p),p])).values()];
  }
  return paths;
}
/** Non-passive income charge, retaining every legal Brainstone outcome. */
export function freeChargeOptions(power:Power,amount:number):Power[] {
  return chargePaths(power,Math.min(amount,capacity(power)));
}
/** Automatic non-passive charge, currently only Lantids' +1 power (no Brainstone). */
export function chargeFree(player:Player,amount:number):void {
  const paths=chargePaths(player.power,Math.min(amount,capacity(player.power)));
  if(paths[0])player.power=paths[0];
}
export function powerOptions(state:GameState,offer:PowerOffer=state.action.pendingPower[0]):ChargeOption[] {
  if(!offer)return [];
  const p=state.players.find(p=>p.id===offer.playerId);if(!p)return [];
  const taklons=p.factionId==='taklons'&&hasInstitute(state,p.id);
  const timings:ChargeOption['tokenTiming'][]=taklons?['before','after']:[null];
  const result:ChargeOption[]=[];
  for(const tokenTiming of timings) {
    const power=structuredClone(p.power);if(tokenTiming==='before')power.bowls[0]++;
    const amount=Math.min(offer.power,capacity(power),p.resources.vp+1);
    if(amount<=0)continue;
    for(const charged of chargePaths(power,amount)) {
      if(tokenTiming==='after')charged.bowls[0]++;
      result.push({amount,vp:Math.max(0,amount-1),power:charged,tokenTiming});
    }
  }
  return result;
}
export function advanceBuildTurn(state:GameState):void {
  if(state.main?.pending.length)return;
  if(state.main?.holdTurn){state.main.postAction=true;return;}
  const i=state.playerOrder.indexOf(state.action.currentPlayerId);
  const order=[...state.playerOrder.slice(i+1),...state.playerOrder.slice(0,i+1)];
  state.action.currentPlayerId=order.find(id=>!state.main?.passed.includes(id))??state.action.currentPlayerId;state.action.turn++;
}
export interface ResolvePowerAction { type:'RESOLVE_POWER';playerId:string;turn:number;revision?:number;accept:boolean;option?:number }
export function resolvePower(state:GameState,action:ResolvePowerAction):GameState {
  const offer=state.action.pendingPower[0];
  if(state.main?.pending.length||(action.revision!==undefined&&action.revision!==state.main.revision)||state.placement.status!=='complete'||!['action','gaia'].includes(state.round.phase)||action.type!=='RESOLVE_POWER'||!offer||offer.playerId!==action.playerId||action.turn!==state.action.turn||typeof action.accept!=='boolean')throw new Error('현재 파워 충전 응답 차례가 아닙니다.');
  const option=powerOptions(state)[action.option??0];
  if(action.accept&&(!Number.isInteger(action.option??0)||!option))throw new Error('유효하지 않은 충전 선택입니다.');
  const next=cloneGameState(state);
  if(action.accept) {
    const p=next.players.find(p=>p.id===action.playerId)!;
    p.power=structuredClone(option.power);p.resources.vp-=option.vp;
  }
  next.main.revision++;next.action.pendingPower.shift();
  if(!next.action.pendingPower.length){if(next.round.phase==='gaia'&&!next.main.pending.length){next.round.phase='action';next.round.gaiaComplete=true;next.action.currentPlayerId=next.firstPlayerId;}else advanceBuildTurn(next);}
  return next;
}
