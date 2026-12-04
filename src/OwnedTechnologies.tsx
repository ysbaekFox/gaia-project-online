import {useEffect,useState} from 'react';
import type {GameState} from './game/setup.ts';
import type {Player} from './game/factions.ts';
import {faction} from './game/factions.ts';
import type {GameAction} from './game/actions.ts';
import type {MainAction} from './game/main-actions.ts';
import {previewMainAction} from './game/main-actions.ts';
import {TECH_NAMES} from './game/main-state.ts';
import {TECH_TIMING,TECH_TIMING_LABELS} from './game/technology-timing.ts';
import {technologyFile} from './game/technology-assets.ts';
import {technologyImage} from './assets.ts';
import {ActionCover} from './ActionCover.tsx';
import {CellPopover} from './CellPopover.tsx';
import {ActionButton} from './MainControls.tsx';
import {SPECIAL_TECH,technologyGroups,technologyPairs} from './ui/player-card-content.ts';
export function OwnedTechnologies({game,owner,actions,onAction}:{game:GameState;owner:Player;actions:MainAction[];onAction:(action:GameAction)=>void}){
 const [selection,setSelection]=useState<{id:string;anchor:HTMLButtonElement}|null>(null);
 useEffect(()=>setSelection(null),[game.action.currentPlayerId,game.action.turn]);
 const tiles=game.main.technologies[owner.id]??[];
 const pairs=technologyPairs(tiles,game.map.rulesMode,(game.history??[]).filter(e=>e.playerId===owner.id));
 const paired=new Set([...pairs.values()].map(t=>t.id));
 const groups=technologyGroups(tiles.filter(t=>!paired.has(t.id)),game.map.rulesMode);
 const selected=tiles.find(t=>t.id===selection?.id);
 const choices=selected&&!selected.covered?actions.filter(a=>a.type==='SPECIAL_ACTION'&&a.id===selected.id&&a.playerId===owner.id):[];
 const preview=selected&&SPECIAL_TECH.has(selected.id)?previewMainAction(game,{type:'SPECIAL_ACTION',id:selected.id,playerId:owner.id,turn:game.action.turn,revision:game.main.revision}):null;
 const close=(focus=false)=>{if(focus)selection?.anchor.focus({preventScroll:true});setSelection(null);};
 if(!tiles.length)return null;
 return <section className="owned-technologies" aria-label={`${faction(owner.factionId).name} 보유 기술`}>
  <h3>보유 기술</h3>
  {(['special','income','passive','stack','covered'] as const).filter(group=>groups[group].length).map(group=><div key={group} className={`technology-group technology-group-${group}`} data-technology-group={group}>
   <span className="technology-group-label">{{special:'특수 행동',income:'수입',passive:'지속 · 패스',stack:'즉시 기술',covered:'덮인 기술'}[group]}</span>
   <div className="owned-technology-grid">{groups[group].map(tile=>{
   const button=(tile:typeof tiles[number])=>{const src=technologyImage(technologyFile(tile.id,game.map.rulesMode));const used=game.main.used.includes(`${owner.id}:${tile.id}`),advanced=technologyFile(tile.id,game.map.rulesMode)?.startsWith('advanced_');return <button key={tile.id} className="owned-technology" data-advanced={advanced} data-owned-technology={tile.id} data-tech-owner={owner.id} data-covered={tile.covered} data-used={used} data-technology-action={`${owner.id}:${tile.id}`} aria-haspopup="dialog" aria-label={`${faction(owner.factionId).name} · ${advanced?'고급':'기본'} 기술 · ${TECH_NAMES[tile.id]??tile.id}${tile.covered?' · 덮임':used?' · 사용 완료':''}`} onClick={e=>setSelection({id:tile.id,anchor:e.currentTarget})}>
    {src?<img className="owned-technology-image" src={src} alt=""/>:<span>{TECH_NAMES[tile.id]??tile.id}</span>}
    {tile.covered?<span className="covered-technology-label">덮임</span>:used&&SPECIAL_TECH.has(tile.id)&&<ActionCover id={`${owner.id}:${tile.id}`} className="technology-action-cover"/>}
   </button>;};
   const base=pairs.get(tile.id);
   return <div key={tile.id} className={`technology-pile${base?' has-covered-tile':''}`} data-cover-pair={base?`${tile.id}:${base.id}`:undefined}>{base&&button(base)}{button(tile)}</div>;
  })}</div></div>)}
  {selection&&selected&&<CellPopover anchor={selection.anchor} title={`${faction(owner.factionId).name}의 기술`} dialogLabel="보유 기술" closeLabel="보유 기술 정보 닫기" onClose={close}>
   <img className="technology-detail-image" src={technologyImage(technologyFile(selected.id,game.map.rulesMode))} alt={TECH_NAMES[selected.id]??selected.id}/>
   <p>{TECH_NAMES[selected.id]??selected.id}</p>
   {TECH_TIMING[selected.id]&&<p className="hint">효과 시점 · {TECH_TIMING_LABELS[TECH_TIMING[selected.id]]}</p>}
   {selected.covered?<p className="hint">고급 기술로 덮인 기본 기술입니다. 이후 수입·지속 효과·특별 행동은 적용되지 않습니다.</p>:<>
    {choices.map((action,i)=><ActionButton key={`${game.main.revision}:${i}`} game={game} action={action} onAction={a=>{onAction(a);close();}}/>)}
    {preview&&!choices.length&&!preview.legal&&<p className="hint">{preview.reason}</p>}
   </>}
  </CellPopover>}
 </section>;
}
