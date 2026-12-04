import {publicActionBox,publicActionCover,TERRAFORMING_REWARD_BOX} from './ui/public-action-layout.ts';
import {federationFile} from './game/federation-assets.ts';
import {fleetTokenImage} from './assets.ts';
import {FEDERATION_NAMES} from './game/main-state.ts';
import {ActionCover} from './ActionCover.tsx';
import { BoardAction } from './BoardAction.tsx';
import { canAdvance } from './game/main-actions.ts';
import { PUBLIC_SPACES } from './game/main-actions.ts';
import { useEffect,useState } from 'react';
import { CellPopover } from './CellPopover.tsx';
import { ActionButton } from './MainControls.tsx';
import { previewMainAction } from './game/main-actions.ts';
import type { MainAction } from './game/main-actions.ts';
import type { GameAction } from './game/actions.ts';
import { technologyFile } from './game/technology-assets.ts';
import { technologyImage } from './assets.ts';
import type { GameState } from './game/setup.ts';
import { TRACKS,TRACK_NAMES,TECH_NAMES } from './game/main-state.ts';
import {TECH_TIMING,TECH_TIMING_LABELS} from './game/technology-timing.ts';
import { faction } from './game/factions.ts';
import boardImage from '../assets/boards/base/research_board.jpg';
import economyBImage from '../assets/boards/lost_fleet/economy_overlay_b.png';
import economyAImage from '../assets/boards/lost_fleet/economy_overlay_a.png';
import fleetImage from '../assets/boards/lost_fleet/colonization_overlay.png';
// Coordinates measured against the actual board image, normalized to 1520 × 1632.
const TRACK_X=[135,382,628,875,1122,1370];
const LEVEL_Y=[916,780,668,484,370,108];
export function ResearchBoard({game,actions,onAction,active=true,researchActions=[],selectedResearch,onSelectResearch,showPlayers=true}:{game:GameState;actions:MainAction[];onAction:(action:GameAction)=>void;active?:boolean;showPlayers?:boolean;researchActions?:MainAction[];selectedResearch?:MainAction;onSelectResearch?:(action:MainAction)=>void}) {
 const [selection,setSelection]=useState<{id:string;anchor:SVGGElement}|null>(null);
 useEffect(()=>{if(!active)setSelection(null);},[active]);
 useEffect(()=>setSelection(null),[game.action.currentPlayerId,game.action.turn]);
 const selected=game.main.technologySlots.find(slot=>slot.id===selection?.id);
 const choices=actions.filter((a):a is Extract<MainAction,{type:'CHOOSE_TECH'}>=>a.type==='CHOOSE_TECH'&&a.id===selection?.id);
 const selectable=new Set(actions.flatMap(a=>a.type==='CHOOSE_TECH'?[a.id]:[]));
 const techOwner=game.players.find(p=>p.id===game.main.pending[0]?.playerId);
 const fixedTrack=selected&&!selected.advanced?selected.track:undefined;
 const advancement=fixedTrack?techOwner&&!canAdvance(game,techOwner,fixedTrack)?`${TRACK_NAMES[fixedTrack]} 트랙은 더 올릴 수 없어 기술만 획득합니다.`:`${TRACK_NAMES[fixedTrack]} 트랙이 자동으로 1레벨 상승합니다.`:'자유 연구: 기술 선택 후 상승시킬 트랙을 선택하세요.';
 const selectedImage=selected?technologyImage(technologyFile(selected.id,game.map.rulesMode)):undefined;
 const preview=selected&&!choices.length&&game.main.pending[0]?.kind==='technology'?previewMainAction(game,{type:'CHOOSE_TECH',id:selected.id,playerId:game.main.pending[0].playerId,turn:game.action.turn,revision:game.main.revision}):undefined;
 function close(restoreFocus=false){if(restoreFocus)selection?.anchor.focus({preventScroll:true});setSelection(null);}
 const expanded=game.map.rulesMode==='lost-fleet';
 const freeTiles=game.main.technologySlots.filter(slot=>!slot.advanced&&!slot.track&&!slot.ship);
 return <><div className="research-board-scroll" aria-label="연구 보드">
  <svg className="research-board" viewBox="0 0 1520 1632" role="group" aria-label="연구 트랙과 플레이어 연구 위치">
   <image href={boardImage} width={1520} height={1632}/>
   {!Object.values(game.main.federationTokens).some(tokens=>tokens.some(t=>t.source==='research'))&&<g data-reserved-federation={game.main.reservedFederation} role="img" aria-label={`테라포밍 5레벨 보상 · ${FEDERATION_NAMES[game.main.reservedFederation]}`}>
    <title>{`테라포밍 5레벨 보상 · ${FEDERATION_NAMES[game.main.reservedFederation]}`}</title>
    <image href={fleetTokenImage(federationFile(game.main.reservedFederation))} {...TERRAFORMING_REWARD_BOX}/>
   </g>}
   {expanded&&<>
    <image data-overlay="lost-fleet" href={fleetImage} x={960} y={1415} width={540} height={217}/>
    <g data-overlay="economy" data-side={game.main.economySide}>
     <image href={game.main.economySide==='B'?economyBImage:economyAImage} x={1104} y={282} width={136} height={224}/>
    </g>
   </>}
   {game.main.technologySlots.filter(slot=>!slot.ship&&(!slot.advanced||slot.track)).map(slot=>{
    const trackIndex=slot.track?TRACKS.indexOf(slot.track):-1;
    const box=slot.advanced?{x:TRACK_X[trackIndex]-75,y:135,width:186,height:147}:
     slot.track?{x:TRACK_X[trackIndex]-117,y:988,width:234,height:185}:
     {x:80+freeTiles.findIndex(t=>t.id===slot.id)*495,y:1200,width:260,height:202};
    const src=technologyImage(technologyFile(slot.id,game.map.rulesMode));
    const label=`${slot.advanced?'고급':'기본'} 기술 · ${TECH_NAMES[slot.id]} · 남은 ${slot.remaining}장`;
    return <g key={slot.id} data-technology-id={slot.id} data-technology-slot={slot.track??`free-${freeTiles.findIndex(t=>t.id===slot.id)}`} data-advanced={!!slot.advanced} data-remaining={slot.remaining} className={`research-technology${selectable.has(slot.id)?' available':''}${selection?.id===slot.id?' selected':''}`} role="button" tabIndex={slot.remaining>0?0:-1} aria-disabled={slot.remaining<=0} aria-label={label} aria-haspopup="dialog"
     onClick={e=>{if(slot.remaining>0)setSelection({id:slot.id,anchor:e.currentTarget});}}
     onKeyDown={e=>{if(slot.remaining>0&&(e.key==='Enter'||e.key===' ')){e.preventDefault();setSelection({id:slot.id,anchor:e.currentTarget});}}}>
     <title>{label}</title>
     {slot.remaining>0&&<rect className="technology-hit-area" {...box} rx={6}/>}
     {slot.remaining>0&&(src?<image href={src} {...box}/>:
      <g className="technology-placeholder"><rect {...box} rx={8}/><text x={box.x+box.width/2} y={box.y+box.height/2-15}>패스: 행성 종류당</text><text x={box.x+box.width/2} y={box.y+box.height/2+20}>1승점</text></g>)}
    </g>;
   })}
   {PUBLIC_SPACES.filter(space=>!space.ship&&(!space.baseOnly||!expanded)).map((space,index)=>{
    const box=publicActionBox(index);
    return <BoardAction key={space.id} game={game} actions={actions} onAction={onAction} active={active} request={{type:'PUBLIC_ACTION',id:space.id}} title={space.name} used={game.main.used.includes(space.id)}>
     <rect className="board-action-hit" {...box} rx={14}/>
     {game.main.used.includes(space.id)&&<ActionCover id={space.id} {...publicActionCover(index)}/>}
    </BoardAction>;
   })}
   {TRACKS.map((track,t)=>{
    const action=researchActions.find(a=>(a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')&&a.track===track);
    if(!action)return null;
    const chosen=selectedResearch===action;
    return <g key={track} className="research-track-choice" data-research-choice={track} role="button" tabIndex={active?0:-1} aria-label={`${TRACK_NAMES[track]} 연구 선택`} aria-pressed={chosen}
      onClick={()=>onSelectResearch?.(action)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelectResearch?.(action);}}}>
      <rect x={TRACK_X[t]-112} y={290} width={224} height={675} rx={18}/>
    </g>;
   })}
   {showPlayers&&TRACKS.map((track,t)=>game.playerOrder.map((id,seat)=>{
    const player=game.players.find(p=>p.id===id)!,level=player.research[track];
    const x=TRACK_X[t]+(seat-(game.players.length-1)/2)*43,y=LEVEL_Y[level];
    return <g key={`${track}-${id}`} pointerEvents="none" data-research-player={id} data-track={track} data-level={level} transform={`translate(${x} ${y})`} role="img" aria-label={`${faction(player.factionId).name} · ${TRACK_NAMES[track]} ${level}레벨`}>
     <circle r={19} fill={player.color} stroke="#08111e" strokeWidth={6}/><circle r={19} fill="none" stroke="#fff" strokeWidth={2}/>
    </g>;
   }))}
  </svg>
 </div>
 {active&&selection&&selected&&<CellPopover anchor={selection.anchor} title={selected.advanced?'고급 기술':'기본 기술'} dialogLabel="기술 타일" closeLabel="기술 정보 닫기" onClose={close}>
  {selectedImage&&<img className="technology-detail-image" src={selectedImage} alt={TECH_NAMES[selected.id]??selected.id}/>}
  <p className="technology-effect">{TECH_NAMES[selected.id]??selected.id}</p>
  {TECH_TIMING[selected.id]&&<p className="hint">효과 시점 · {TECH_TIMING_LABELS[TECH_TIMING[selected.id]]}</p>}
  <p className="technology-availability">{fixedTrack?TRACK_NAMES[fixedTrack]:'자유 연구'} · 남은 {selected.remaining}장</p>
  {choices.length>0&&<p className="technology-research-result">{advancement}</p>}
  {choices.length>0?<div className="technology-choices">{selected.advanced&&<p>덮을 기본 기술을 선택하세요.</p>}{choices.map((action,i)=><ActionButton key={`${game.main.revision}:${i}`} game={game} action={action} label={action.cover?`${TECH_NAMES[action.cover]??action.cover} 덮고 선택`:'이 기술 선택'} onAction={a=>{onAction(a);close();}}/>)}</div>:
   <p className="hint">{selected.remaining<=0?'소진된 기술입니다.':preview&&!preview.legal?preview.reason:'기술 획득 단계에서 선택할 수 있습니다.'}</p>}
 </CellPopover>}
 </>;
}
