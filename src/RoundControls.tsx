import { useEffect,useRef } from 'react';
import type { GameState } from './game/setup.ts';
import { booster } from './game/boosters.ts';
import { boosterImage } from './assets.ts';
import { getLegalGameActions } from './game/actions.ts';
import type { GameAction } from './game/actions.ts';
import type { RoundAction } from './game/round.ts';
import { roundPlayer } from './game/round.ts';
import { IncomePlanner } from './IncomePlanner.tsx';
export function RemainingBoosters({game,canSelect,onAction,error}:{game:GameState;canSelect:boolean;onAction:(action:GameAction)=>void;error?:string}) {
  const choices=useRef<HTMLUListElement>(null);
  const selecting=game.round.phase==='booster-selection';
  const actions=selecting&&canSelect?getLegalGameActions(game).filter(a=>a.type==='SELECT_BOOSTER'):[];
  useEffect(()=>{if(selecting&&canSelect)choices.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true});},[selecting,canSelect,game.round.revision]);
  return <section className="remaining-boosters" aria-label="남은 라운드 부스터">
    <h2>남은 부스터</h2>
    <ul ref={choices}>{game.round.availableBoosters.map(id=>{
      const tile=booster(id);
      const action=actions.find(a=>a.boosterId===id);
      return <li key={id} data-available-booster={id}>{selecting?<button className="booster-choice" data-booster-id={id} disabled={!action} onClick={()=>{if(action)onAction(action);}} aria-label={`${tile.name} 부스터 선택`}><img src={boosterImage(tile.image)} alt=""/></button>:<img src={boosterImage(tile.image)} alt={`${tile.name} 부스터`}/>}</li>;
    })}</ul>
    {error&&<p role="alert" className="error">{error}</p>}
  </section>;
}
export function RoundControls({game,onAction,onIncomeConfirm,error}:{game:GameState;onAction:(action:GameAction)=>void;onIncomeConfirm:(actions:Extract<RoundAction,{type:'RESOLVE_INCOME'}>[])=>void;error?:string}) {
  const choices=useRef<HTMLDivElement>(null);
  useEffect(()=>{choices.current?.querySelector('button')?.focus({preventScroll:true});},[game.round.revision]);
  if(game.round.phase!=='income')return null;
  const actions=getLegalGameActions(game);
  return <section className="round-panel income-panel" aria-label={`${game.round.number}라운드 수입`}>
    <h2>{game.round.pendingIncome.length?'파워 수입 순서를 선택하세요':'수입을 확인하세요'}</h2>
    {game.round.pendingIncome.length?<IncomePlanner key={`${game.round.number}:${game.round.revision}:${roundPlayer(game)}`} game={game} onConfirm={onIncomeConfirm}/>:<div className="income-choices" ref={choices}>{actions.map(a=>a.type==='FINISH_INCOME'?<button className="primary" key="finish" onClick={()=>onAction(a)}>{`수입 완료 · ${game.round.number}라운드 시작`}</button>:null)}</div>}
    {error&&<p role="alert" className="error">{error}</p>}
  </section>;
}
