import {useEffect,useState} from 'react';
import type {ReactNode} from 'react';
import type {GameState} from './game/setup.ts';
import type {GameAction} from './game/actions.ts';
import type {MainAction} from './game/main-actions.ts';
import {previewMainAction,PUBLIC_SPACES} from './game/main-actions.ts';
import {ActionButton,costText} from './MainControls.tsx';
import {CellPopover} from './CellPopover.tsx';
export type BoardRequest={type:'PUBLIC_ACTION'|'ARTIFACT'|'CHOOSE_FEDERATION'|'CHOOSE_TECH';id:string};
export interface BoardActionProps {game:GameState;actions:MainAction[];onAction:(action:GameAction)=>void;active?:boolean}
/** Uses the same legal requests and preview as the main action menu, including token choices. */
export function BoardAction({game,actions,onAction,active=true,request,title,image,children,used=false}:{request:BoardRequest;title:string;image?:string;children:ReactNode;used?:boolean}&BoardActionProps){
 const [anchor,setAnchor]=useState<SVGGElement|null>(null);
 useEffect(()=>{if(!active)setAnchor(null);},[active]);
 useEffect(()=>setAnchor(null),[game.action.currentPlayerId,game.action.turn]);
 const choices=actions.filter(a=>a.type===request.type&&'id' in a&&a.id===request.id);
 const candidate:MainAction={...request,playerId:game.main.pending[0]?.playerId??game.action.currentPlayerId,turn:game.action.turn,revision:game.main.revision};
 const preview=anchor?previewMainAction(game,candidate):null;
 const printedCost=request.type==='PUBLIC_ACTION'?PUBLIC_SPACES.find(s=>s.id===request.id)?.cost:undefined;
 const close=(focus=false)=>{if(focus)anchor?.focus({preventScroll:true});setAnchor(null);};
 return <><g className="board-action" data-board-action={request.type} data-action-id={request.id} data-used={used} data-available={choices.length>0} role="button" tabIndex={0} aria-haspopup="dialog" aria-label={`${title}${used?' · 사용 완료':''}`} onClick={e=>setAnchor(e.currentTarget)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setAnchor(e.currentTarget);}}}>
  <title>{`${title}${used?' · 사용 완료':''}`}</title>{children}
 </g>{active&&anchor&&<CellPopover anchor={anchor} title={title} dialogLabel="보드 행동" closeLabel="행동 정보 닫기" onClose={close}>
  {image&&<img className="technology-detail-image" src={image} alt={title}/>}
  {!choices.length&&printedCost&&<p className="hint">비용: {costText(printedCost)}</p>}
  {choices.length?choices.map((action,i)=><ActionButton key={`${game.main.revision}:${i}`} game={game} action={action} onAction={a=>{onAction(a);close();}}/>):<p className="hint">{preview&&!preview.legal?preview.reason:'현재 선택할 수 없는 행동입니다.'}</p>}
 </CellPopover>}</>;
}
