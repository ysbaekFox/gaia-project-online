import type { GameState } from '../game/setup.ts';
import type { Player } from '../game/factions.ts';
import { faction } from '../game/factions.ts';
import { firstRoundIncome } from '../game/round.ts';
export const RESOURCE_KEYS=['ore','credits','knowledge','qic'] as const;
export function turnLabel(game:GameState,player:Player):string {
  const name=faction(player.factionId).name;
  return `${game.players.filter(p=>faction(p.factionId).name===name).length>1?`P${player.number} ${name}`:name} 차례`;
}
/** UI projection only. Actual resource income is a recorded delta, never a forecast. */
export function playerIncome(game:GameState,player:Player) {
  const record=game.round.incomeRecords.find(r=>r.playerId===player.id);
  const sources=record?.sources??firstRoundIncome(game,player);
  const resource={ore:0,credits:0,knowledge:0,qic:0};
  for(const s of sources)for(const k of RESOURCE_KEYS)resource[k]+=s.income[k]??0;
  if(player.factionId==='gleens'&&!game.main.academy[player.id].includes('qic')){resource.ore+=resource.qic;resource.qic=0;}
  if(record)for(const k of RESOURCE_KEYS)resource[k]=record.after.resources[k]-record.before.resources[k];
  const tokens=sources.reduce((n,s)=>n+(s.income.tokens??0),0),charge=sources.reduce((n,s)=>n+(s.income.charge??0),0);
  const pending=game.round.pendingIncome.filter(i=>i.playerId===player.id);
  return {resource,received:!!record,tokens,charge,pendingTokens:pending.filter(i=>i.kind==='tokens').reduce((n,i)=>n+i.amount,0),pendingCharge:pending.filter(i=>i.kind==='charge').reduce((n,i)=>n+i.amount,0)};
}
