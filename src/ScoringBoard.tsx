import exploreCondition from '../assets/advanced_technology_conditions/lost_fleet/explore_three_ships.png';
import vpCondition from '../assets/advanced_technology_conditions/lost_fleet/reach_25_vp.png';
import { technologyFile } from './game/technology-assets.ts';
import { useId, useState } from 'react';
import type { GameState } from './game/setup.ts';
import { roundScoringTile,finalScoringTile } from './game/scoring-tiles.ts';
import { scoringImage,technologyImage } from './assets.ts';
import { TECH_NAMES } from './game/main-state.ts';
export function ScoringBoard({game,part='final'}:{game:GameState;part?:'round'|'final'}) {
 const wedgeClip=useId().replace(/[^a-zA-Z0-9_-]/g,'')+'-scoring-wedge';
 const [detail,setDetail]=useState<string|null>(null);
 const extra=game.main.technologySlots.find(t=>t.advanced&&!t.track&&!t.ship);
 const extraImage=extra?technologyImage(technologyFile(extra.id,game.map.rulesMode)):undefined;
 const extraText=extra?`추가 고급 기술 · ${TECH_NAMES[extra.id]??extra.id} · ${game.players.length===2?'25승점 조건':'함선 3곳 탐사 조건'}`:'';
 const selectExtra=()=>setDetail(detail===extraText?null:extraText);
 return <aside className={`scoring-board ${part}-scoring-board`} aria-label={part==='round'?'라운드 점수판':'점수판'}>
  {part==='round'&&<>
  <h2>라운드 점수</h2>
  <svg className="round-scoring-list" viewBox={game.map.rulesMode==='lost-fleet'?'-365 -380 730 450':'-365 -380 730 400'} aria-label="1~6라운드 점수 타일">
   <defs><clipPath id={wedgeClip}><path d="M -86 -321 A 332 332 0 0 1 86 -321 L 34 -127 A 131 131 0 0 0 -34 -127 Z"/></clipPath></defs>
   {game.main.roundScoring.map((id,i)=>{
    const tile=roundScoringTile(id),src=scoringImage(tile.file),current=game.round.phase!=='ended'&&game.round.number===i+1;
    const text=`${i+1}라운드 · ${tile.name} · ${tile.vp}승점`;
    const select=()=>setDetail(detail===text?null:text);
    const angle=-75+i*30; // Leftmost round 1, clockwise across the upper semicircle to round 6.
    return <g key={i} data-round={i+1} data-tile-id={id} aria-current={current?'step':undefined} transform={`rotate(${angle})`}>
     <g role="button" tabIndex={0} aria-label={text} onClick={select} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select();}}}>
      <path className="scoring-wedge" d="M -86 -321 A 332 332 0 0 1 86 -321 L 34 -127 A 131 131 0 0 0 -34 -127 Z"/>
      {src?<image href={src} x={-88.5} y={-330} width={177} height={202} preserveAspectRatio="none" clipPath={`url(#${wedgeClip})`} pointerEvents="none"/>:
       <g className="scoring-missing" pointerEvents="none"><text y={-270}>교역소</text><text y={-230}>{tile.vp}승점</text><text y={-195} className="scoring-missing-note">이미지 미등록</text></g>}
      <path className="scoring-wedge-outline" d="M -86 -321 A 332 332 0 0 1 86 -321 L 34 -127 A 131 131 0 0 0 -34 -127 Z" pointerEvents="none"/>
     </g>
     <g className="scoring-round-label" transform={`translate(0 -350) rotate(${-angle})`} aria-hidden="true"><circle r={22}/><text className="scoring-round-number" y={10}>{i+1}</text></g>
    </g>;
   })}
   {game.map.rulesMode==='lost-fleet'&&extra&&extra.remaining>0&&<g className="central-technology" data-extra-technology={extra.id} role="button" tabIndex={0} aria-label={extraText} onClick={selectExtra} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectExtra();}}}>
    <title>{extraText}</title>
    <rect x={-75} y={-100} width={150} height={118} rx={6}/>
    {extraImage?<image href={extraImage} x={-75} y={-100} width={150} height={118} pointerEvents="none"/>:<text textAnchor="middle" y={-35}>추가 고급 기술</text>}
    <image data-extra-tech-condition={game.map.playerCount===2?'vp25':'three-ships'} href={game.map.playerCount===2?vpCondition:exploreCondition} x={-75} y={24} width={150} height={40} pointerEvents="none"/>
   </g>}
  </svg>
  </>}
  {part==='final'&&<>
  <h2>최종 목표</h2>
  <div className="final-scoring-list">{game.main.finalScoring.map(id=>{
   const tile=finalScoringTile(id,game.map.rulesMode),src=scoringImage(tile.file);
   const text=`${tile.name} · 순위별 18 / 12 / 6 / 0승점${id==='distance'?' · 의회와 아카데미가 모두 있어야 점수를 받습니다.':''}`;
   return <div key={id} data-final-id={id}><button type="button" aria-label={`최종 목표: ${tile.name}`} onClick={()=>setDetail(detail===text?null:text)}>
    {src?<img src={src} alt=""/>:<span className="scoring-placeholder">{tile.name}<small>이미지 미등록</small></span>}
   </button></div>;
  })}</div>
  </>}
  {detail&&<div className="scoring-detail" role="status">{detail}<button aria-label="점수 타일 설명 닫기" onClick={()=>setDetail(null)}>닫기</button></div>}
 </aside>;
}
