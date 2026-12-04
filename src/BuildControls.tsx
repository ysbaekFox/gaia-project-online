import { useState } from 'react';
import type { GameState } from './game/setup.ts';
import type { MinePreview } from './game/build-mine.ts';
import { powerOptions } from './game/power.ts';
import type { ResolvePowerAction } from './game/power.ts';
export function BuildTurn({game,legalCount,onResolve}:{game:GameState;legalCount:number;onResolve:(action:ResolvePowerAction)=>void}) {
  const [choice,setChoice]=useState(0);
  const offer=game.action.pendingPower[0],p=game.players.find(p=>p.id===(offer?.playerId??game.action.currentPlayerId))!,options=powerOptions(game);
  return <section className="info-card build-turn" aria-label="건설 진행" data-testid="build-status">
    {offer?<>
      <p>상대 건설·업그레이드로 최대 {offer.power} 파워를 충전할 수 있습니다.</p>
      <label className="charge-choice">충전 결과<select aria-label="충전 결과" value={choice} onChange={e=>setChoice(Number(e.target.value))}>{options.map((o,i)=><option key={i} value={i}>{o.amount} 파워 · {o.vp} VP / I·II·III: {o.power.bowls.join('·')}{o.power.brainstone!==null?` / 브레인스톤 ${o.power.brainstone==='gaia'?'가이아':o.power.brainstone+1}`:''}{o.tokenTiming?` / 토큰 ${o.tokenTiming==='before'?'먼저':'나중'}`:''}</option>)}</select></label>
      <div className="charge-actions"><button className="primary" onClick={()=>onResolve({type:'RESOLVE_POWER',playerId:p.id,turn:game.action.turn,revision:game.main.revision,accept:true,option:choice})}>충전 수락</button><button onClick={()=>onResolve({type:'RESOLVE_POWER',playerId:p.id,turn:game.action.turn,revision:game.main.revision,accept:false})}>충전 거절</button></div>
      <p className="hint">응답이 끝나면 건설자가 자유 행동을 하거나 턴을 종료할 수 있습니다.</p>
    </>:<>{legalCount===0&&<p className="hint">현재 자원으로 건설할 수 있는 칸이 없습니다.</p>}</>}
  </section>;
}
export function MinePreview({preview,onBuild}:{preview:MinePreview|null;onBuild:()=>void}) {
  const cost=preview?.cost,rewards=preview?.legal?preview.rewards:null;
  return <div className="build-preview" data-testid="mine-preview">
    <h3>광산 건설 비용</h3>
    {cost&&<dl>
      <div><dt>기본 건설비</dt><dd>광석 {cost.base.ore} · 크레딧 {cost.base.credits}</dd></div>
      <div><dt>테라포밍 {cost.terraforming.steps}단계</dt><dd>광석 {cost.terraforming.ore} ({cost.terraforming.orePerStep}/단계)</dd></div>
      <div><dt>거리 {cost.range.distance} / 항법 {cost.range.basicRange}</dt><dd>Q.I.C. {cost.range.qic}</dd></div>
      <div><dt>행성 추가 비용</dt><dd>광석 {cost.planet.ore} · Q.I.C. {cost.planet.qic}</dd></div>
      {!!cost.planet.gaiaformers&&<div><dt>가이아포머</dt><dd>{cost.planet.gaiaformers}개 영구 소모</dd></div>}
      <div className="cost-total" data-testid="mine-total" data-ore={cost.total.ore} data-credits={cost.total.credits} data-qic={cost.total.qic}><dt>합계</dt><dd>광석 {cost.total.ore} · 크레딧 {cost.total.credits} · Q.I.C. {cost.total.qic}</dd></div>
    </dl>}
    {rewards&&Object.values(rewards).some(Boolean)&&<p className="build-rewards">보상: {[rewards.vp?`${rewards.vp} VP`:'',rewards.knowledge?`지식 ${rewards.knowledge}`:'',rewards.credits?`크레딧 ${rewards.credits}`:'',rewards.power?`파워 ${rewards.power}`:'',rewards.returnedGaiaformers?'가이아포머 반환':''].filter(Boolean).join(' · ')}</p>}
    {preview?.legal&&preview.shared&&<p className="hint">란티다 공동 점유 · 기본 건설비만 지불합니다. 거리 연장 비용은 별도입니다.</p>}
    {(!preview||!preview.legal)&&<p className="hint">{preview&&!preview.legal?preview.reason:'초록 테두리의 행성을 선택하세요.'}</p>}
    <button className="primary place-button" disabled={!preview?.legal} onClick={onBuild}>광산 건설</button>
  </div>;
}
