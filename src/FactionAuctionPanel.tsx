import {BoardViewOptions} from './BoardViewOptions.tsx';
import type {BoardViewControl} from './BoardViewOptions.tsx';
import {useEffect,useState} from 'react';
import type {CSSProperties,FormEvent} from 'react';
import type {GameState} from './game/setup.ts';
import type {AuctionAction} from './game/faction-auction.ts';
import {faction} from './game/factions.ts';
import {MapBoard} from './MapBoard.tsx';
import {ScoringBoard} from './ScoringBoard.tsx';
import {ResearchBoard} from './ResearchBoard.tsx';
import {GameHistory} from './GameHistory.tsx';
import {FleetBoard} from './FleetBoard.tsx';
import {QuickBoardActions} from './QuickBoardActions.tsx';
import {RemainingBoosters} from './RoundControls.tsx';
import {PlayerPanel} from './PlayerPanel.tsx';
export function FactionAuctionPanel({game,names={},canInteract,onAction,onSave,canSave=true,error,boardView}:{boardView?:BoardViewControl;canSave?:boolean;game:GameState;names?:Record<string,string>;canInteract:boolean;onAction:(action:AuctionAction)=>void;onSave:()=>void;error:string}){
 const [localView,setLocalView]=useState({research:false,ships:false});
 const view=boardView??{selection:localView,onChange:setLocalView};
 const a=game.factionAuction!,minimum=a.leaderId===null?0:a.bid+1;
 const [amount,setAmount]=useState(String(minimum)),[tab,setTab]=useState<'map'|'research'|'ships'>('map');
 const [pending,setPending]=useState<AuctionAction|null>(null);
 const selection=pending?.revision===a.revision&&pending.playerId===a.currentPlayerId?pending:null;
 useEffect(()=>setPending(null),[a.revision,a.currentPlayerId]);
 const tabs=game.map.rulesMode==='lost-fleet'?['map','research','ships'] as const:['map','research'] as const;
 const inspectProps={game,actions:[],onAction:()=>{}};
 useEffect(()=>setAmount(String(minimum)),[a.revision,minimum]);
 const name=(id:string)=>names[id]??id.toUpperCase(),value=Number(amount),valid=amount.trim()!==''&&Number.isSafeInteger(value)&&value>=minimum;
 function submit(e:FormEvent){e.preventDefault();if(canInteract&&valid)setPending({type:'FACTION_BID',playerId:a.currentPlayerId,revision:a.revision,amount:value});}
 return <main className="faction-auction-screen" aria-label="종족 비딩" style={{'--player-count':a.order.length} as CSSProperties}>
  <header className="status-bar"><h1>종족 선택 · {a.round}번째 비딩</h1>{canSave&&<button onClick={onSave}>Game State 저장 ↓</button>}</header>
  <ol className="auction-seats">{a.order.map(id=>{
   const chosen=a.choices.find(c=>c.playerId===id),active=a.currentPlayerId===id;
   return <li key={id} aria-current={active?'step':undefined} data-auction-player={id}><strong>{name(id)}</strong><span>{chosen?`${faction(chosen.factionId).name} · 비딩 ${chosen.bid}점`:a.passed.includes(id)?'패스':active?(a.status==='choosing'?'종족 선택 차례':'입찰 차례'):a.leaderId===id?`최고 입찰 · ${a.bid}점`:'대기'}</span></li>;
  })}</ol>
  <section className="auction-controls" aria-live="polite">
   <h2>{name(a.currentPlayerId)} · {a.status==='choosing'?'종족을 선택하세요':'입찰 또는 패스'}</h2>
   {a.status==='bidding'?<><p>{a.leaderId?`최고 입찰 ${a.bid}점 · ${name(a.leaderId)}`:'아직 입찰이 없습니다. 0점부터 입찰할 수 있습니다.'}</p>
    <form onSubmit={submit}><label>비딩 점수<input type="number" inputMode="numeric" min={minimum} max={Number.MAX_SAFE_INTEGER} step={1} value={amount} onChange={e=>{setAmount(e.target.value);setPending(null);}} disabled={!canInteract}/></label><button className="primary" disabled={!canInteract||!valid}>입찰</button><button type="button" disabled={!canInteract} onClick={()=>setPending({type:'FACTION_PASS',playerId:a.currentPlayerId,revision:a.revision})}>패스</button></form></>:<p>낙찰 {a.bid}점 · 아래 남은 종족 중 하나를 선택하세요.</p>}
   {selection&&<div className="selection-confirmation" role="group" aria-label="비딩 최종 확인">
    <p>{selection.type==='CHOOSE_FACTION'?`${faction(selection.factionId).name} 종족을 선택하시겠습니까?`:selection.type==='FACTION_BID'?`${selection.amount}점으로 입찰하시겠습니까?`:'이번 종족 비딩을 패스하시겠습니까?'}</p>
    <button onClick={()=>setPending(null)}>취소</button><button className="primary" disabled={!canInteract} onClick={()=>{if(canInteract){onAction(selection);setPending(null);}}}>{selection.type==='CHOOSE_FACTION'?'종족 선택 확인':selection.type==='FACTION_BID'?'입찰 확인':'패스 확인'}</button>
   </div>}
   <p className="auction-note">비딩 점수는 시작 승점에서 빼지 않고, 게임 최종 점수에서 차감합니다. 패스는 이번 비딩에만 적용됩니다.</p>
   {error&&<p role="alert" className="error">{error}</p>}
  </section>
  <div className="game-layout auction-candidate-cards"><PlayerPanel {...inspectProps} candidatePreview playerNames={names} candidateSelection={{canSelect:canInteract&&a.status==='choosing',selectedId:selection?.type==='CHOOSE_FACTION'?selection.factionId:undefined,onSelect:factionId=>setPending({type:'CHOOSE_FACTION',playerId:a.currentPlayerId,revision:a.revision,factionId})}}/></div>
  <div className="game-layout auction-reference-layout"><div className="top-reference-row has-quick-actions has-remaining-boosters">
   <section className="scoring-header" aria-label="점수 타일"><ScoringBoard game={game} part="round"/><ScoringBoard game={game}/></section>
   <RemainingBoosters game={game} canSelect={false} onAction={()=>{}}/>
   <QuickBoardActions {...inspectProps}/>
  </div></div>
  <BoardViewOptions mode={game.map.rulesMode} {...view}/>
  <div className="board-tabs" role="tablist" aria-multiselectable={view.selection.research||view.selection.ships} aria-label="셋업 보드 보기">{tabs.map(value=><button key={value} id={`auction-tab-${value}`} role="tab" aria-controls={`auction-panel-${value}`} aria-selected={tab===value||(value!=='map'&&view.selection[value])} tabIndex={tab===value?0:-1} onClick={()=>setTab(value)} onKeyDown={e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const index=tabs.findIndex(t=>t===value),next=e.key==='Home'?tabs[0]:e.key==='End'?tabs[tabs.length-1]:tabs[(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];setTab(next);document.getElementById(`auction-tab-${next}`)?.focus();
  }}>{{map:'메인 보드',research:'연구 트랙',ships:'잃어버린 함대'}[value]}</button>)}</div>
  <div className="board-surface">
   <div id="auction-panel-map" role="tabpanel" aria-labelledby="auction-tab-map" hidden={tab!=='map'}><MapBoard map={game.map} coordinates selected={null} onSelect={()=>{}}/></div>
   <div id="auction-panel-research" className="research-panel" role="tabpanel" aria-labelledby="auction-tab-research" hidden={tab!=='research'&&!view.selection.research}><ResearchBoard {...inspectProps} active={tab==='research'||view.selection.research} showPlayers={false}/></div>
   {game.map.rulesMode==='lost-fleet'&&<div id="auction-panel-ships" className="ships-panel" role="tabpanel" aria-labelledby="auction-tab-ships" hidden={tab!=='ships'&&!view.selection.ships}><FleetBoard {...inspectProps} active={tab==='ships'||view.selection.ships} showPlayers={false}/></div>}
  </div>
  <GameHistory game={game} playerNames={names}/>
 </main>;
}
