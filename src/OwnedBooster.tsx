import {ActionCover} from './ActionCover.tsx';
import {useEffect,useState} from 'react';
import {booster,BOOSTER_SPECIAL_ACTIONS} from './game/boosters.ts';
import {boosterImage} from './assets.ts';
import {faction} from './game/factions.ts';
import type {Player} from './game/factions.ts';
import type {GameState} from './game/setup.ts';
import type {GameAction} from './game/actions.ts';
import {previewMainAction} from './game/main-actions.ts';
import type {MainAction} from './game/main-actions.ts';
import {CellPopover} from './CellPopover.tsx';
import {ActionButton} from './MainControls.tsx';
export function OwnedBooster({id,owner,game,actions,onAction}:{id:string;owner:Player;game:GameState;actions:MainAction[];onAction:(action:GameAction)=>void}){
 const [anchor,setAnchor]=useState<HTMLButtonElement|null>(null);
 useEffect(()=>setAnchor(null),[game.action.currentPlayerId,game.action.turn]);
 const tile=booster(id),special=BOOSTER_SPECIAL_ACTIONS[id],used=!!special&&game.main.used.includes(`${owner.id}:${special}`);
 const choices=actions.filter(a=>a.type==='SPECIAL_ACTION'&&a.id===special&&a.playerId===owner.id);
 const preview=anchor&&special?previewMainAction(game,{type:'SPECIAL_ACTION',id:special,playerId:owner.id,turn:game.action.turn,revision:game.main.revision}):null;
 const close=(focus=false)=>{if(focus)anchor?.focus({preventScroll:true});setAnchor(null);};
 return <span className="owned-booster" data-booster={id} data-booster-owner={owner.id}>
  <button className="owned-booster-button" data-used={used} data-available={choices.length>0} aria-haspopup="dialog" aria-label={`${faction(owner.factionId).name} · ${tile.name} 부스터${used?' · 사용 완료':''}`} onClick={e=>setAnchor(e.currentTarget)}>
   <span className="booster-artwork"><img src={boosterImage(tile.image)} alt=""/>
   {used&&<ActionCover id={`${owner.id}:${special}`} className="booster-action-cover"/>}
   </span>
  </button>
  {anchor&&<CellPopover anchor={anchor} title={`${faction(owner.factionId).name}의 부스터`} dialogLabel="보유 부스터" closeLabel="부스터 정보 닫기" onClose={close}>
   <img className="owned-booster-detail" src={boosterImage(tile.image)} alt={tile.name}/>
   <p>{tile.effect}</p>
   {choices.map(action=><ActionButton key={`${game.main.revision}:${special}`} game={game} action={action} onAction={a=>{onAction(a);close();}}/>)}
   {special&&!choices.length&&<p className="hint">{used?'이번 라운드에 이미 사용했습니다.':preview&&!preview.legal?preview.reason:'현재 사용할 수 없습니다.'}</p>}
  </CellPopover>}
 </span>;
}
