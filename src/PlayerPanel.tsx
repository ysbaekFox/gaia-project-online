import {biddingScore} from './game/faction-auction.ts';
import {federationFile,hasFederationBack} from './game/federation-assets.ts';
import {fleetTokenImage} from './assets.ts';
import {TRACKS,TRACK_NAMES,FEDERATION_NAMES} from './game/main-state.ts';
import {lastResourceExchange,visibleHistoryLabel} from './ui/player-card-content.ts';
import {BRAINSTONE_IMAGE} from './token-assets.ts';
import {TokenSprite} from './TokenSprite.tsx';
import type {HistoryEntry} from './game/history.ts';
import { OwnedTechnologies } from './OwnedTechnologies.tsx';
import type { CSSProperties, ReactNode } from 'react';
import type { GameState } from './game/setup.ts';
import type { Player,FactionId } from './game/factions.ts';
import { faction } from './game/factions.ts';
import { OwnedBooster } from './OwnedBooster.tsx';
import type { MainAction } from './game/main-actions.ts';
import type { GameAction } from './game/actions.ts';
import { RESOURCE_KEYS,playerIncome,turnLabel } from './ui/player-display.ts';
const names={ore:'광석',credits:'크레딧',knowledge:'지식',qic:'QIC'};
const shapes={ore:'M4 7 10 3 20 5 21 16 15 21 4 18Z',credits:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',knowledge:'M12 2 22 8 22 16 12 22 2 16 2 8Z',qic:'M12 2 22 7 22 17 12 22 2 17 2 7Z'};
export function PlayerPanel({game,activePlayer,children,actions,onAction,playerNames,committedHistory,candidatePreview=false,candidateSelection}:{candidateSelection?:{selectedId?:FactionId;canSelect:boolean;onSelect:(id:FactionId)=>void};candidatePreview?:boolean;committedHistory?:HistoryEntry[];playerNames?:Record<string,string>;game:GameState;activePlayer?:Player;children?:ReactNode;actions:MainAction[];onAction:(action:GameAction)=>void}) {
  const first=game.playerOrder.indexOf(game.firstPlayerId);
  const order=[...game.playerOrder.slice(first),...game.playerOrder.slice(0,first)];
  return <section className="players" aria-label={candidatePreview?'후보 종족 시작 상태':'플레이어 자원'}>
    {children}
    <div className="player-strip" style={{'--player-count':order.length} as CSSProperties}>{order.map((playerId,turnIndex)=>{
      const p=game.players.find(player=>player.id===playerId)!;
      const income=playerIncome(game,p),id=game.round.selectedBoosters[p.id];
      const lastAction=lastResourceExchange(committedHistory??game.history??[],p.id);
      const remainingShuttles=Math.max(0,(game.map.playerCount===2?2:3)-game.main.explored[p.id].length);
      const active=!candidatePreview&&game.round.phase!=='ended'&&p.id===activePlayer?.id;
      const chosen=candidatePreview?game.factionAuction?.choices.find(c=>c.factionId===p.factionId):undefined;
      const canChoose=candidatePreview&&candidateSelection?.canSelect&&!chosen;
      const passPosition=game.main.passed.indexOf(p.id)+1;
      return <article key={p.id} className={`player-summary ${active?'active-player':''}`} style={{'--player-color':p.color,'--player-border':`${p.color}66`,'--player-tint':`${p.color}14`,'--player-active-tint':`${p.color}48`} as CSSProperties} aria-current={active?true:undefined} data-player={candidatePreview?undefined:p.id} data-candidate-start={candidatePreview?p.factionId:undefined} data-candidate-chosen={candidatePreview?!!chosen:undefined} data-faction={p.factionId} data-ore={p.resources.ore} data-credits={p.resources.credits} data-qic={p.resources.qic} data-knowledge={p.resources.knowledge}>
        {candidatePreview&&candidateSelection&&<button type="button" className="candidate-card-select" data-faction-choice={p.factionId} disabled={!canChoose} aria-pressed={candidateSelection.selectedId===p.factionId} aria-label={`${faction(p.factionId).name} 종족 선택${chosen?' · 선택 완료':''}`} onClick={()=>{if(canChoose)candidateSelection.onSelect(p.factionId);}}/>}
        {candidatePreview&&<p className="candidate-selection-status">{chosen?`${playerNames?.[chosen.playerId]??chosen.playerId.toUpperCase()} · 비딩 ${chosen.bid}점`:candidateSelection?.selectedId===p.factionId?'선택 중 · 확인 필요':canChoose?'카드를 눌러 종족 선택':'종족 후보'}</p>}
        {active&&<span className="player-turn-marker" data-testid="current-turn" data-active-player={p.id} aria-live="polite" aria-label={turnLabel(game,p)}>현재 차례</span>}
        <div className="player-name"><span className="player-badge" style={{backgroundColor:p.color}} aria-hidden={candidatePreview||undefined}>{candidatePreview?'':p.number}</span><strong>{!candidatePreview&&playerNames?.[p.id]&&<span className="player-nickname">{playerNames[p.id]} · </span>}{faction(p.factionId).name}</strong><span className="player-vp" aria-label={`현재 승점 ${p.resources.vp}점`}><b>{p.resources.vp}</b><small>VP</small></span></div>
        {!candidatePreview&&<div className="player-round-order" data-turn-order={turnIndex+1}>
          <span>행동 순서 {turnIndex+1}</span>
          {passPosition>0&&<span className="player-pass-order" data-pass-order={passPosition} title={game.round.number<6?`다음 라운드 행동 순서 ${passPosition}`:'마지막 라운드 패스 순서'}>패스 {passPosition}번째</span>}
        </div>}
        {candidatePreview&&<p className="candidate-card-note">시작 구조물·부스터 배치 전</p>}
        {!candidatePreview&&game.factionAuction&&<div className="player-bidding-score" data-bidding-score={biddingScore(game,p.id)}>비딩 {biddingScore(game,p.id)}점 · {game.round.phase==='ended'?'최종 점수 차감 완료':'종료 시 차감'}</div>}
        <div className="player-assets"><div className="resource-grid">{RESOURCE_KEYS.map(k=><div className={`resource resource-${k}`} key={k} data-resource={k} data-held={p.resources[k]} data-income={income.resource[k]}>
          <span className="resource-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={shapes[k]}/></svg>{names[k]}</span>
          <span className="resource-values"><b>{p.resources[k]}</b><small aria-label={`${income.received?'이번':'예정'} 수입 ${income.resource[k]}`}>+{income.resource[k]}</small></span>
        </div>)}</div>{id&&<OwnedBooster key={`${p.id}:${id}`} id={id} owner={p} game={game} actions={actions} onAction={onAction}/>}</div>
        {!income.received&&<p className="income-note">{game.placement.status==='placing'?'현재 배치 기준 · ':''}{id?'선택 부스터 포함':'부스터 미선택'}</p>}
        <div className="power-zones" aria-label="파워 토큰">{[0,1,2,'gaia'].map(zone=>{
          const count=zone==='gaia'?p.gaiaPower:p.power.bowls[zone as 0|1|2],label=zone==='gaia'?'가이아':['I','II','III'][zone as number];
          return <div key={zone} className={`power-zone ${zone===2?'spendable':zone==='gaia'?'gaia-zone':''}`} data-power-zone={label} data-token-count={count}>
            <span>{label}</span><b>{count}</b>
            {p.power.brainstone===zone&&<svg className="brainstone" viewBox="12 10 85 88" width={20} height={20} role="img" aria-label={`브레인스톤 · ${label} 구역`}><image href={BRAINSTONE_IMAGE} width={114} height={108}/></svg>}
          </div>;
        })}</div>
        {((!income.received&&(income.tokens>0||income.charge>0))||income.pendingTokens>0||income.pendingCharge>0)&&<p className="power-income">{!income.received?`예정 · 토큰 +${income.tokens} / 충전 +${income.charge}`:`남은 수입 · 토큰 +${income.pendingTokens} / 충전 +${income.pendingCharge}`}</p>}

        <div className="player-piece-supplies">
        <div className="available-gaiaformers" data-gaiaformer-supply={p.gaiaformers.available} role="group" aria-label={`사용 가능한 가이아포머 ${p.gaiaformers.available}개`}>
          <span>가이아포머</span>
          <div className="gaiaformer-supply-icons">{Array.from({length:p.gaiaformers.available},(_,i)=><span key={i} data-available-gaiaformer={p.id} aria-hidden="true"><TokenSprite kind="gaiaformer" color={p.color} x={0} y={0} width={32} height={30}/></span>)}{p.gaiaformers.available===0&&<small>0</small>}</div>
        </div>
        {game.map.rulesMode==='lost-fleet'&&<div className="available-shuttles" data-shuttle-supply={remainingShuttles} role="group" aria-label={`사용 가능한 탐사 셔틀 ${remainingShuttles}개`}>
          <span>탐사 셔틀</span>
          <div className="gaiaformer-supply-icons">{Array.from({length:remainingShuttles},(_,i)=><span key={i} data-available-shuttle={p.id} aria-hidden="true"><TokenSprite kind="shuttle" color={p.color} x={0} y={0} width={24} height={30}/></span>)}{remainingShuttles===0&&<small>0</small>}</div>
        </div>}
        </div>
        {!!game.main.federationTokens[p.id].length&&<div className="owned-federations" aria-label="보유 연방 토큰">
          <span>연방</span><div className="owned-federation-list">{game.main.federationTokens[p.id].map((token,index)=>{
            const image=fleetTokenImage(federationFile(token.id,token.green)),name=FEDERATION_NAMES[token.id.split(':').at(-1)!]??token.id;
            const label=`${name} · 기술/연구 비용으로 ${token.green?'사용 가능':'사용 불가'}`;
            return <span key={index} className="owned-federation-token" data-owned-federation={token.id} data-federation-owner={p.id} data-green={token.green} data-face-art={hasFederationBack(token.id)} title={name} role="img" aria-label={label}>{image?<img src={image} alt=""/>:<small>{name}</small>}</span>;
          })}</div>
        </div>}
        {candidatePreview&&<div className="candidate-research" aria-label="시작 연구">{TRACKS.map(t=><span key={t}>{TRACK_NAMES[t]} <b>{p.research[t]}</b></span>)}</div>}
        {!candidatePreview&&lastAction&&<p className="player-last-action" title={visibleHistoryLabel(lastAction.label)}>{visibleHistoryLabel(lastAction.label)}</p>}
        <OwnedTechnologies game={game} owner={p} actions={actions} onAction={onAction}/>
      </article>;
    })}</div>
  </section>;
}
