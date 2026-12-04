import type {GameState} from './game/setup.ts';
import {faction} from './game/factions.ts';
import {visibleHistoryLabel} from './ui/player-card-content.ts';
const RESOURCE_NAMES:Record<string,string>={ore:'광석',credits:'크레딧',knowledge:'지식',qic:'QIC',vp:'승점'};
export function GameHistory({game,playerNames={}}:{game:GameState;playerNames?:Record<string,string>}){
 const entries=game.history??[];
 return <section className="game-history" aria-label="게임 히스토리">
  <h2>게임 히스토리</h2>
  {entries.length?<ol>{[...entries].reverse().map(entry=>{
   const player=game.players.find(p=>p.id===entry.playerId);
   return <li key={entry.id} data-history-id={entry.id}>
    <span className="history-round">{entry.round}R</span>
    <div><p><strong style={{color:player?.color}}>{['FACTION_BID','FACTION_PASS','CHOOSE_FACTION'].includes(entry.type)?playerNames[entry.playerId]??entry.playerId.toUpperCase():player?faction(player.factionId).name:entry.playerId}</strong> · {visibleHistoryLabel(entry.label)}</p>
     {entry.changes.length>0&&<div className="history-changes" aria-label="자원 변화">{entry.changes.map(change=>{
      const owner=game.players.find(p=>p.id===change.playerId);
      const values=Object.entries(change.resources).filter(([,value])=>value!==0);
      return <p key={change.playerId}><span>{owner?faction(owner.factionId).name:change.playerId}</span>{values.map(([key,value])=><span key={key} className={value!>0?'resource-gain':'resource-loss'}> · {RESOURCE_NAMES[key]??key} {value!>0?'+':''}{value}</span>)}{change.powerBefore.some((n,i)=>n!==change.powerAfter[i])&&<span> · 파워 I·II·III {change.powerBefore.join('·')} → {change.powerAfter.join('·')}</span>}</p>;
     })}</div>}
    </div>
   </li>;
  })}</ol>:<p className="history-empty">아직 기록된 행동이 없습니다.</p>}
 </section>;
}
