import {BoardViewOptions} from './BoardViewOptions.tsx';
import {FactionAuctionPanel} from './FactionAuctionPanel.tsx';
import {auctionActive,beginFactionAuction} from './game/faction-auction.ts';
import {QuickBoardActions} from './QuickBoardActions.tsx';
import {cellLabel} from './ui/cell-label.ts';
import {selectionBoard} from './ui/selection-board.ts';
import {useActionCoverFeedback} from './ui/use-action-cover-feedback.ts';
import {StableControls} from './StableControls.tsx';
import {useGameFeedback} from './ui/use-game-feedback.ts';
import {actingPlayer} from './multiplayer/room.ts';
import type {RoomCommand} from './multiplayer/room.ts';
import { confirmIncomePlan } from './ui/income-plan.ts';
import type { RoundAction } from './game/round.ts';
import { stageAction, rewindDraft, confirmDraft, draftState, draftCanContinue } from './ui/action-draft.ts';
import type { ActionDraft } from './ui/action-draft.ts';
import { GameHistory } from './GameHistory.tsx';
import { FleetBoard } from './FleetBoard.tsx';
import { ResearchBoard } from './ResearchBoard.tsx';
import { ScoringBoard } from './ScoringBoard.tsx';
import { mapTargets } from './ui/map-targets.ts';
import { TRACK_NAMES } from './game/main-state.ts';
import { costText } from './MainControls.tsx';
import { MainControls,ActionButton } from './MainControls.tsx';
import { getLegalMainActions,previewMainAction } from './game/main-actions.ts';
import type { MainAction } from './game/main-actions.ts';
import type { Axial } from './map/hex.ts';
import { PlayerPanel } from './PlayerPanel.tsx';
import { RoundControls,RemainingBoosters } from './RoundControls.tsx';
import { roundPlayer } from './game/round.ts';
import { executeGameAction } from './game/actions.ts';
import type { GameAction } from './game/actions.ts';
import { CellPopover } from './CellPopover.tsx';
import { BuildTurn, MinePreview } from './BuildControls.tsx';
import { getLegalActions, previewBuildMine, effectivePlanet } from './game/build-mine.ts';

import type { ResolvePowerAction } from './game/power.ts';
import { useEffect, useState, useMemo, useRef } from 'react';
import { serializeGameSnapshot } from './game/snapshot.ts';
import type { GlobalCell, RulesMode, PlayerCount } from './map/state.ts';
import { PLANET_NAMES } from './map/catalog.ts';
import { key } from './map/hex.ts';
import { MapBoard } from './MapBoard.tsx';
import { createGameSetup, currentStep, applyInitialPlacement } from './game/setup.ts';
import type { GameState,InitialPlacementAction } from './game/setup.ts';
import { faction, STRUCTURE_NAMES } from './game/factions.ts';
const DEFAULT_SETUP={rulesMode:'lost-fleet',playerCount:4} as const;
export function App({initialGame=null,online}:{initialGame?:GameState|null;online?:{canExport?:boolean;solo?:boolean;revision:number;game:GameState;playerId:string;names:Record<string,string>;busy:boolean;send:(command:RoomCommand)=>Promise<void>}}={}) {
  const [committedGame,setCommittedGame]=useState<GameState|null>(initialGame);
  const feedbackRoot=useRef<HTMLElement|null>(null);
  const {soundEnabled,toggleSound}=useGameFeedback(committedGame,feedbackRoot,online?.solo?undefined:online?.playerId);
  const [placementDraft,setPlacementDraft]=useState<{base:GameState;action:InitialPlacementAction;preview:GameState}|null>(null);
  const [draft,setDraft]=useState<ActionDraft|null>(null);
  const [researchPicking,setResearchPicking]=useState(false);
  const [researchChoice,setResearchChoice]=useState<MainAction|null>(null);
  const [navigationReset,setNavigationReset]=useState(0);
  const game=draft?draftState(draft):committedGame;
  useActionCoverFeedback(game,feedbackRoot);
  const canInteract=!online||(!online.busy&&!!committedGame&&(online.solo||actingPlayer(committedGame)===online.playerId));
  const draftLocked=!!draft&&!draftCanContinue(draft);
  useEffect(()=>{if(online){setGame(online.game);setRoute(null);setSelected(null);setAnchor(null);setNavigationReset(n=>n+1);}},[online?.revision]);
  function sendOnline(command:RoomCommand){void online!.send(command).catch(fail);}
  function setGame(next:GameState|null){setPlacementDraft(null);setResearchPicking(false);setResearchChoice(null);setCommittedGame(next);setDraft(null);}
  function rewind(keep:number){setResearchPicking(false);setResearchChoice(null);if(!draft)return;setDraft(rewindDraft(draft,keep));setRoute(null);setSelected(null);setAnchor(null);setError('');setNavigationReset(n=>n+1);}
  function confirm(){if(!draft||!committedGame)return;try{if(online){sendOnline({kind:'draft',actions:draft.actions});return;}setGame(confirmDraft(committedGame,draft));setRoute(null);closeSelection();setError('');setNavigationReset(n=>n+1);}catch(e){fail(e);}}
  const [boardView,setBoardView]=useState({research:false,ships:false});
  const [boardTab,setBoardTab]=useState<'map'|'research'|'ships'>('map');
  const locked=game!==null;
  const boardTabs:('map'|'research'|'ships')[]=game?.map.rulesMode==='lost-fleet'?['map','research','ships']:['map','research'];
  const [mode,setMode]=useState<RulesMode>(DEFAULT_SETUP.rulesMode),[players,setPlayers]=useState<PlayerCount>(DEFAULT_SETUP.playerCount);
  const [anchor,setAnchor]=useState<SVGPolygonElement|null>(null);
  const [selected,setSelected]=useState<GlobalCell|null>(null);
  const [route,setRoute]=useState<Axial[]|null>(null);
  const [error,setError]=useState('');
  const step=game?currentStep(game):null;
  const powerResponder=game&&!draft&&!step&&!game.main.pending.length?game.action.pendingPower[0]?.playerId:undefined;
  useEffect(()=>{if(powerResponder){setBoardTab('map');setSelected(null);setAnchor(null);}},[powerResponder]);
  const builds=useMemo(()=>game&&!draftLocked&&canInteract?getLegalActions(game):[],[game,draftLocked,canInteract]);
  const mainActions=useMemo(()=>game&&!draftLocked&&canInteract?getLegalMainActions(game):[],[game,draftLocked,canInteract]);
  const choosingResearch=canInteract&&!draftLocked&&(researchPicking||game?.main.pending[0]?.kind==='research');
  const researchActions=choosingResearch?mainActions.filter(a=>a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH'):[];
  const chosenResearch=researchActions.find(a=>JSON.stringify(a)===JSON.stringify(researchChoice));
  useEffect(()=>{setResearchChoice(null);setResearchPicking(false);},[game?.action.currentPlayerId,game?.action.turn,game?.main.revision,navigationReset]);
  const previousSelectionKind=useRef<string|undefined>(undefined);
  useEffect(()=>{
    const kind=game?.main.pending[0]?.kind;
    const nextBoard=selectionBoard(previousSelectionKind.current,kind);
    previousSelectionKind.current=kind;
    if(nextBoard==='research'){
      setBoardTab('research');setSelected(null);setAnchor(null);
    }else if(nextBoard==='map'){setBoardTab('map');}

  },[game?.main.pending[0]?.kind,game?.main.revision]);
  function confirmResearch(){
    if(!chosenResearch||!game||!canInteract)return;
    try{
      if(draft||game.round.phase==='action'){
        const planned=stageAction(committedGame!,draft,chosenResearch),next=draftState(planned);
        if(next.main.pending.length)setDraft(planned);
        else if(online)sendOnline({kind:'draft',actions:planned.actions});else setGame(confirmDraft(committedGame!,planned));
        if(!next.main.pending.length||['mine','gaia','range','lost-planet'].includes(next.main.pending[0]?.kind??''))setBoardTab('map');
      }else act(chosenResearch);
      setResearchChoice(null);setResearchPicking(false);setError('');
    }catch(e){fail(e);}
  }
  const cellActions=selected?mainActions.filter(a=>('position' in a&&a.position&&key(a.position)===key(selected))||('ship' in a&&a.ship===selected.sectorId)):[];
  const routeAction:MainAction|null=game&&route?{type:'FORM_FEDERATION',playerId:game.action.currentPlayerId,turn:game.action.turn,revision:game.main.revision,structureIds:game.structures.filter(x=>x.ownerId===game.action.currentPlayerId&&route.some(c=>key(c)===key(x.position))).map(x=>x.id),satellites:route.filter(c=>!game.structures.some(x=>key(x.position)===key(c))&&!game.spaceStations.some(x=>x.ownerId===game.action.currentPlayerId&&key(x.position)===key(c)))}:null;
  const routePreview=game&&routeAction?previewMainAction(game,routeAction):null;
  const targets=game&&canInteract?mapTargets(game,builds,mainActions,route!==null):{normal:[],extended:[]};
  const legal=targets.normal;
  const buildAction=game&&selected?{type:'BUILD_MINE' as const,playerId:game.action.currentPlayerId,turn:game.action.turn,revision:game.main.revision,position:{q:selected.q,r:selected.r}}:null;
  const buildPreview=game&&canInteract&&!draftLocked&&buildAction?previewBuildMine(game,buildAction):null;
  const activePlayer=game?.players.find(p=>p.id===(step?.ownerId??game?.main.pending[0]?.playerId??draft?.base.action.currentPlayerId??game?.action.pendingPower[0]?.playerId??(game?roundPlayer(game):undefined)));
  const structure=selected?game?.structures.find(s=>key(s.position)===key(selected)):undefined;
  const selectedStructures=selected?game?.structures.filter(s=>key(s.position)===key(selected))??[]:[];
  const actualPlanet=game&&selected?effectivePlanet(game,selected):selected?.planet;
  const canPlace=canInteract&&!placementDraft&&!!selected&&legal.some(c=>key(c)===key(selected));
  function fail(e:unknown){setError(e instanceof Error?e.message:String(e));}
  function setup() {
    if(locked)return;
    try{const next=beginFactionAuction(createGameSetup({rulesMode:mode,playerCount:players,seed:crypto.randomUUID()}));setGame(next);setBoardTab('map');setRoute(null);setSelected(null);setError('');}catch(e){fail(e);}
  }
  function previewPlacement() {
    if(!game||!step||!selected||!canPlace)return;
    try{
      const action:InitialPlacementAction={type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:{q:selected.q,r:selected.r}};
      const preview=applyInitialPlacement(game,action);
      setPlacementDraft({base:game,action,preview});closeSelection(true);setError('');
    }catch(e){fail(e);}
  }
  function finishPlacement() {
    if(!game||!canInteract||!placementDraft||placementDraft.base!==game)return;
    try{
      if(online){sendOnline({kind:'placement',action:placementDraft.action});return;}
      setGame(applyInitialPlacement(game,placementDraft.action));closeSelection();setError('');
    }catch(e){fail(e);}
  }
  function rewindPlacement(){if(!canInteract)return;setPlacementDraft(null);closeSelection();setError('');}
  function build() {
    if(!game||!buildAction)return;
    act(buildAction);
  }
  function act(action:GameAction) {
    if(!game||!canInteract)return;
    try{
      let next:GameState;
      if(draft||(game.round.phase==='action'&&action.type!=='RESOLVE_POWER'&&action.type!=='END_TURN')){
        const planned=stageAction(committedGame!,draft,action);setDraft(planned);next=draftState(planned);
      }else{if(online){sendOnline({kind:'action',action});return;}next=executeGameAction(game,{...action,holdTurn:true});setGame(next);}
      if(['mine','gaia','range','lost-planet'].includes(next.main.pending[0]?.kind??''))setBoardTab('map');setRoute(null);closeSelection();setError('');
    }catch(e){fail(e);}
  }
  function confirmIncome(actions:Extract<RoundAction,{type:'RESOLVE_INCOME'}>[]){
    if(!committedGame||!canInteract)return;
    if(online){sendOnline({kind:'income',actions});return;}
    try{setGame(confirmIncomePlan(committedGame,actions));setError('');}catch(e){fail(e);}
  }
  function respond(action:ResolvePowerAction) {
    if(!game||!canInteract)return;
    if(online){sendOnline({kind:'action',action});return;}
    try{setGame(executeGameAction(game,{...action,holdTurn:true}));setError('');}catch(e){fail(e);}
  }
  function closeSelection(restoreFocus=false) {
    setSelected(null);if(restoreFocus)anchor?.focus({preventScroll:true});
  }
  const canExport=!online||online.canExport===true;
  function save() {
    if(!committedGame||!canExport)return;
    const game=committedGame,map=game.map;
    try{
      const url=URL.createObjectURL(new Blob([serializeGameSnapshot(game)],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download=`gaia-${map.rulesMode}-${map.playerCount}p-round-${game.round.number}-turn-${game.action.turn}-game-state.json`;document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){fail(e);}
  }
  if(game&&auctionActive(game))return <FactionAuctionPanel boardView={{selection:boardView,onChange:setBoardView}} game={game} names={online?.names} canInteract={canInteract} onAction={act} onSave={save} canSave={canExport} error={error}/>;
  return <main ref={feedbackRoot} className={`${locked?'play-screen':'setup-screen'}${selected?' with-selection':''}`}>
    <header className="status-bar">
      <span className="brand">GAIA PROJECT</span>
      {game&&<div className="game-header-actions">
        <button data-sound="off" aria-pressed={soundEnabled} onClick={toggleSound} title="차례와 행동 효과음 켜기·끄기">효과음 {soundEnabled?'켜짐':'꺼짐'}</button>
        {canExport&&<button onClick={save}>Game State 저장 ↓</button>}
        {!online&&<button onClick={()=>{setGame(null);setBoardTab('map');setRoute(null);setSelected(null);setError('');}}>새 게임 설정</button>}
      </div>}
    </header>
    {!game&&<section className="settings" aria-label="게임 설정">
      <label>게임 모드<select aria-label="게임 모드" value={mode} onChange={e=>setMode(e.target.value as RulesMode)}><option value="base">본판</option><option value="lost-fleet">잃어버린 함대</option></select></label>
      <label>플레이어 수<select aria-label="플레이어 수" value={players} onChange={e=>setPlayers(Number(e.target.value) as PlayerCount)}>{[2,3,4].map(n=><option key={n} value={n}>{n}인</option>)}</select></label>
      <div className="setup-actions"><button className="primary" onClick={setup}>게임 셋업</button></div>
    </section>}
    {game&&<div className="game-layout has-phase-controls">
    {game&&<PlayerPanel committedHistory={committedGame?.history??[]} playerNames={online?.names} game={game} activePlayer={activePlayer} actions={mainActions} onAction={act}/>}
    {game&&<div className="top-reference-row has-quick-actions has-remaining-boosters"><section className="scoring-header" aria-label="점수 타일">
      <ScoringBoard game={game} part="round"/>
      <ScoringBoard game={game}/>
    </section>
    <RemainingBoosters game={game} canSelect={canInteract&&!draft} onAction={act} error={game.round.phase==='booster-selection'&&!selected?error:undefined}/>
    <QuickBoardActions game={game} actions={mainActions} onAction={act}/>
    </div>}
    <div className="board-workspace">
    {game&&<BoardViewOptions mode={game.map.rulesMode} selection={boardView} onChange={setBoardView}/>}
    {game&&<div className="board-tabs" role="tablist" aria-multiselectable={boardView.research||boardView.ships} aria-label="보드 보기">
      {boardTabs.map(tab=><button key={tab} id={`board-tab-${tab}`} role="tab" aria-selected={boardTab===tab||(tab!=='map'&&boardView[tab])} aria-controls={`board-panel-${tab}`} tabIndex={boardTab===tab?0:-1}
        onClick={()=>{setBoardTab(tab);closeSelection();}}
        onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const index=boardTabs.indexOf(tab);const next=e.key==='Home'?boardTabs[0]:e.key==='End'?boardTabs[boardTabs.length-1]:boardTabs[(index+(e.key==='ArrowRight'?1:-1)+boardTabs.length)%boardTabs.length];setBoardTab(next);closeSelection();document.getElementById(`board-tab-${next}`)?.focus();}}}>
        {{map:'메인 보드',research:'연구 트랙',ships:'잃어버린 함대'}[tab]}
      </button>)}
    </div>}
    <div className="board-surface">
    {game&&<StableControls>
      {(game.round.phase==='ended'||!activePlayer)&&<div className="player-heading"><strong data-testid="current-turn" aria-live="polite">{game.round.phase==='ended'?'게임 종료':'단계 진행 중'}</strong></div>}
    {game&&canInteract&&!draft&&game.round.phase!=='booster-selection'&&<RoundControls game={game} onAction={act} onIncomeConfirm={confirmIncome} error={!selected?error:undefined}/>}
    {placementDraft&&<section className="action-draft" aria-label="시작 배치 턴 종료">
      <p>{STRUCTURE_NAMES[placementDraft.action.structureType]} 배치를 확인하세요. 턴 종료 전에는 처음으로 되돌릴 수 있습니다.</p>
      <div className="draft-buttons"><button disabled={!canInteract} onClick={rewindPlacement}>처음으로 되돌리기</button><button className="primary" disabled={!canInteract} onClick={finishPlacement}>턴 종료</button></div>
      {error&&<p role="alert" className="error">{error}</p>}
    </section>}
    {draft&&<section className="action-draft" aria-label="행동 확인">
      <nav aria-label="행동 선택 경로"><button onClick={()=>rewind(0)}>차례 처음</button>{draft.states.map((state,i)=><button key={i} onClick={()=>rewind(i+1)} aria-current={i===draft.states.length-1?'step':undefined}>{state.history?.at(-1)?.label??`선택 ${i+1}`}</button>)}</nav>
      <p>확인 전 미리보기입니다. 저장과 히스토리에는 확정된 상태만 반영됩니다.</p>
      <div className="draft-buttons"><button onClick={()=>rewind(draft.actions.length-1)}>이전 단계</button><button onClick={()=>rewind(0)}>차례 처음으로</button><button className="primary" disabled={!canInteract||!!game.main.pending.length} onClick={confirm}>확인</button></div>
      {!!game.main.pending.length&&<p>남은 대상·옵션을 선택한 뒤 확인하세요.</p>}
    </section>}
    {game&&choosingResearch&&<section className="research-picker" aria-label="연구 선택">
      <div className="research-options">{researchActions.map((a,i)=>{
        if(a.type!=='RESEARCH'&&a.type!=='CHOOSE_RESEARCH')return null;
        const p=game.players.find(p=>p.id===a.playerId)!;
        return <button key={i} data-main-action={a.type} data-research-option={a.track??'skip'} aria-pressed={chosenResearch===a} onClick={()=>setResearchChoice(chosenResearch===a?null:a)}>{a.track?<><span className="research-option-name">{TRACK_NAMES[a.track]}</span><span className="research-option-level">{p.research[a.track]} → {p.research[a.track]+1}</span></>:'연구 종료'}</button>;
      })}</div>
      <div className="research-picker-controls">{chosenResearch&&<span>{costText(previewMainAction(game,chosenResearch).cost??{})}</span>}{!game.main.pending.length&&<button onClick={()=>{setResearchPicking(false);setResearchChoice(null);}}>이전 단계</button>}<button className="primary" disabled={!chosenResearch} onClick={confirmResearch}>연구 확인</button></div>
    </section>}
    {game&&canInteract&&!draftLocked&&!choosingResearch&&<MainControls key={`${game.action.currentPlayerId}:${game.action.turn}:${navigationReset}`} game={game} actions={mainActions} onAction={act} onResearch={()=>{setResearchPicking(true);setResearchChoice(null);setBoardTab('research');closeSelection();}} onFederation={()=>{setRoute([]);closeSelection();}}/>}
    {route&&routeAction&&<section className="round-panel" aria-label="연방 경로"><p>내 구조물과 위성 칸을 클릭하세요. 다시 클릭하면 제외됩니다.</p><p>{routePreview?.legal?'이 경로로 연방을 결성할 수 있습니다.':routePreview?.reason}</p><ActionButton game={game} action={routeAction} onAction={act}/><button onClick={()=>setRoute(null)}>취소</button></section>}
    {game&&canInteract&&!draft&&!step&&!game.main.pending.length&&game.action.pendingPower.length>0&&<div className="power-response"><BuildTurn key={`${game.action.turn}:${game.action.pendingPower[0].playerId}`} game={game} legalCount={0} onResolve={respond}/>{error&&!selected&&<p role="alert" className="error">{error}</p>}</div>}
    </StableControls>}
    <div id="board-panel-map" role={game?'tabpanel':undefined} aria-labelledby={game?'board-tab-map':undefined} hidden={!!game&&boardTab!=='map'}>
    <section className="map-panel" aria-label="게임 맵">
      <MapBoard map={game.map} coordinates={true} interactive selected={selected} structures={placementDraft?.base===game?placementDraft.preview.structures:game?.structures} previewStructureId={placementDraft?.preview.structures.at(-1)?.id} players={game?.players} planetOverrides={game?.planetOverrides} legalCells={placementDraft?[]:legal} extendedCells={targets.extended} game={game??undefined} route={route??[]} onSelect={(cell,element)=>{if(route){setRoute(route.some(c=>key(c)===key(cell))?route.filter(c=>key(c)!==key(cell)):[...route,{q:cell.q,r:cell.r}]);return;}setSelected(cell);setAnchor(element);setError('');}}/>
      {game&&!step&&route===null&&(targets.normal.length>0||targets.extended.length>0)&&<p className="map-target-legend">{game.main.pending.length?'초록: 선택 중인 행동의 가능 칸':<>초록: 광산 건설 가능{targets.extended.length>0&&<span> · 주황: 거리 연장 QIC 필요</span>}</>}</p>}
    </section>
    </div>
    {game&&<div id="board-panel-research" className="research-panel" role="tabpanel" aria-labelledby="board-tab-research" hidden={boardTab!=='research'&&!boardView.research}><ResearchBoard game={game} researchActions={researchActions} selectedResearch={chosenResearch} onSelectResearch={a=>setResearchChoice(chosenResearch===a?null:a)} actions={mainActions} onAction={act} active={boardTab==='research'||boardView.research}/></div>}
    {game?.map.rulesMode==='lost-fleet'&&<div id="board-panel-ships" className="ships-panel" role="tabpanel" aria-labelledby="board-tab-ships" hidden={boardTab!=='ships'&&!boardView.ships}><FleetBoard game={game} actions={mainActions} onAction={act} active={boardTab==='ships'||boardView.ships}/></div>}
    {game&&<GameHistory game={committedGame!}/>}
    </div>

    </div>
    </div>}
    {selected&&anchor&&<CellPopover key={key(selected)} anchor={anchor} title={cellLabel(selected,actualPlanet)} onClose={closeSelection}>
      <dl className="cell-details"><div><dt>구역</dt><dd>{selected.sectorId}</dd></div><div><dt>좌표</dt><dd>({selected.q}, {selected.r})</dd></div>
        {selectedStructures.map(s=>{const owner=game!.players.find(p=>p.id===s.ownerId)!;return <div key={s.id}><dt>{STRUCTURE_NAMES[s.type]}{s.shared?' (공동 점유)':''}</dt><dd>소유자 P{owner.number} · {faction(owner.factionId).name}</dd></div>;})}
        {game?.gaiaformersOnBoard.filter(s=>key(s.position)===key(selected)).map(s=><div key={s.ownerId}><dt>가이아포머</dt><dd>P{game.players.find(p=>p.id===s.ownerId)!.number}</dd></div>)}
        {game?.spaceStations.filter(s=>key(s.position)===key(selected)).map(s=><div key={s.ownerId}><dt>우주 정거장</dt><dd>P{game.players.find(p=>p.id===s.ownerId)!.number}</dd></div>)}
      </dl>
      {step?(canPlace?<><p className="hint">{STRUCTURE_NAMES[step.structureType]} 시작 배치 · 비용 없음</p><button className="primary place-button" onClick={previewPlacement}>배치 확인</button></>:<p className="hint">{placementDraft?'배치된 구조물을 확인한 뒤 턴을 종료하거나 처음으로 되돌리세요.':online&&!online.solo&&online.playerId!==step.ownerId?`지금은 P${activePlayer?.number} ${faction(activePlayer!.factionId).name}의 배치 차례입니다. 이 창은 ${online.playerId.toUpperCase()}로 접속 중입니다.`:online?.busy?'서버 연결 또는 요청 처리를 기다리는 중입니다.':structure?'이미 구조물이 있는 칸입니다.':`비어 있는 ${PLANET_NAMES[step.targetPlanet]} 칸을 선택하세요.`}</p>):game?(buildPreview?.legal?<MinePreview preview={buildPreview} onBuild={build}/>:<p className="hint">{buildPreview&&!buildPreview.legal?buildPreview.reason:'이 칸에서 가능한 행동이 없습니다.'}</p>):<p className="hint">맵 미리보기입니다.</p>}
      {!step&&game&&cellActions.map((a,i)=><ActionButton key={`${game.main.revision}:${i}`} game={game} action={a} onAction={act}/>)}
      {error&&<p role="alert" className="error">{error}</p>}
    </CellPopover>}
    {error&&!selected&&(!game||(!['booster-selection','income'].includes(game.round.phase)&&!game.action.pendingPower.length))&&<div role="alert" className="error">{error}</div>}
  </main>;
}
