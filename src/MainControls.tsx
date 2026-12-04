import {federationFile} from './game/federation-assets.ts';
import {fleetTokenImage} from './assets.ts';
import { useState } from 'react';
import type { GameState } from './game/setup.ts';
import type { GameAction } from './game/actions.ts';
import type { MainAction } from './game/main-actions.ts';
import { actionLabel,previewMainAction } from './game/main-actions.ts';
import { tokenCombinations } from './game/effects.ts';
import { booster } from './game/boosters.ts';
import { boosterImage } from './assets.ts';
import type { Cost } from './game/main-state.ts';
import { FEDERATION_NAMES } from './game/main-state.ts';
export const costText=(cost:Cost)=>Object.entries(cost).filter(([,v])=>v).map(([k,v])=>`${({ore:'광석',credits:'크레딧',knowledge:'지식',qic:'QIC',power:'파워',vp:'승점',tokens:'토큰',gaiaformers:'가이아포머'} as Record<string,string>)[k]} ${v}`).join(' · ');
export function ActionButton({game,action,onAction,label}:{label?:string;game:GameState;action:MainAction;onAction:(a:GameAction)=>void}) {
 const [quantity,setQuantity]=useState(1);
 const [tokens,setTokens]=useState('');const p=game.players.find(p=>p.id===action.playerId)!;
 const count=action.type==='GAIA_PROJECT'||(action.type==='CHOOSE_RANGE'&&action.action==='gaia')?[0,6,6,4,3,3][p.research.gaiaProject]:action.type==='ARTIFACT'?6:action.type==='FORM_FEDERATION'&&p.factionId!=='ivits'?action.satellites.length:(action.type==='EXPLORE'||(action.type==='CHOOSE_RANGE'&&action.action==='explore'))&&['nevlas','itars'].includes(p.factionId)?1:0;
 const combinations=count?tokenCombinations(p,count):[];
 const request=action.type==='FREE_ACTION'?{...action,count:quantity}:tokens?{...action,tokens:JSON.parse(tokens)}:action;
 const preview=previewMainAction(game,request);
 if(action.type==='CHOOSE_FEDERATION'||action.type==='CHOOSE_RESCORE'){
  const id=action.type==='CHOOSE_FEDERATION'?action.id:game.main.federationTokens[p.id][action.index].id;
  const green=action.type==='CHOOSE_RESCORE'?game.main.federationTokens[p.id][action.index].green:true;
  const image=fleetTokenImage(federationFile(id,green));
  if(image)return <button className="federation-choice" data-main-action={action.type} data-federation-token={id} disabled={!preview.legal} onClick={()=>onAction(request)} aria-label={actionLabel(action)}><img src={image} alt={FEDERATION_NAMES[id.split(':').at(-1)!]}/><span>{FEDERATION_NAMES[id.split(':').at(-1)!]}</span>{action.type==='CHOOSE_FEDERATION'&&<small>남은 {game.main.federationSupply[id]}개</small>}</button>;
 }
 if(action.type==='PASS'&&action.boosterId){const tile=booster(action.boosterId);return <button className="booster-choice" data-main-action="PASS" aria-label={`${tile.name} 부스터로 패스`} onClick={()=>onAction(action)}><img src={boosterImage(tile.image)} alt=""/></button>;}
 return <div className="main-action-option">
  {combinations.length>1&&<label>토큰 I / II / III / 브레인스톤<select aria-label="사용할 파워 토큰" value={tokens} onChange={e=>setTokens(e.target.value)}><option value="">{combinations[0].join(' / ')}</option>{combinations.map(c=><option key={c.join(',')} value={JSON.stringify(c)}>{c.join(' / ')}</option>)}</select></label>}
  <button className={action.type==='END_TURN'?'primary end-turn-button':undefined} data-main-action={action.type} title={action.type==='END_TURN'?'이번 차례만 마칩니다. 패스하지 않았다면 다시 차례가 돌아옵니다.':undefined} disabled={!preview.legal} onClick={()=>onAction(request)}>{label??(action.type==='CHOOSE_TECH'?`선택 · ${actionLabel(action)}`:actionLabel(request))}{(action.type==='RESEARCH'||action.type==='CHOOSE_RESEARCH')&&action.track&&` · ${p.research[action.track]} → ${p.research[action.track]+1}`}{action.type==='CHOOSE_RESCORE'&&<small>{FEDERATION_NAMES[game.main.federationTokens[p.id][action.index].id]}</small>}{action.useBrainstone===true?' · 브레인스톤 사용':''}{action.type==='CHOOSE_CHARGE'&&<small>{game.main.pending[0].powerOptions?.[action.option].bowls.join(' / ')} · 브레인스톤 {Number(game.main.pending[0].powerOptions?.[action.option].brainstone)+1}</small>}{action.type==='FREE_ACTION'&&action.id.startsWith('hadsch-')&&<small>하드쉬 할라 의회</small>}{preview.cost&&costText(preview.cost)&&<small>{costText(preview.cost)}</small>}</button>
  {action.type==='FREE_ACTION'&&<div className="free-action-quantity" role="group" aria-label={`${actionLabel(action)} 수량`}>
   <button type="button" aria-label="교환 수량 줄이기" disabled={quantity<=1} onClick={()=>setQuantity(n=>n-1)}>−</button>
   <output aria-live="polite">{quantity}</output>
   <button type="button" aria-label="교환 수량 늘리기" disabled={!previewMainAction(game,{...action,count:quantity+1}).legal} onClick={()=>setQuantity(n=>n+1)}>+</button>
  </div>}
 </div>;
}
export function MainControls({game,actions,onAction,onFederation,onResearch}:{game:GameState;actions:MainAction[];onAction:(a:GameAction)=>void;onFederation:()=>void;onResearch?:()=>void}) {
 const [category,setCategory]=useState<string|null>(null);
 if(game.round.phase==='ended')return <section className="round-panel"><h2>게임 종료</h2>{[...game.players].sort((a,b)=>b.resources.vp-a.resources.vp).map(p=><p key={p.id}>P{p.number} · {p.resources.vp}승점</p>)}</section>;
 if(!['action','gaia'].includes(game.round.phase)||(!game.main.pending.length&&game.action.pendingPower.length))return null;
 const noncell=actions.filter(a=>!('position' in a)),pending=game.main.pending[0];
 if(pending)return <section className="main-actions pending-choice" aria-label="후속 선택"><strong>{({technology:'기술을 선택하세요',research:'연구 트랙을 선택하세요',mine:'맵에서 대상을 선택하세요',gaia:'변환할 행성을 선택하세요',range:'거리 보너스 대상을 선택하세요','federation-token':'연방 토큰을 선택하세요',rescore:'반복할 연방 보상을 선택하세요','lost-planet':'잃어버린 행성을 놓으세요','gaia-return':'가이아 파워를 처리하세요',tinker:'이번 라운드 전용 타일을 선택하세요',charge:'파워 충전 결과를 선택하세요'})[pending.kind]}</strong><div className="action-options">{noncell.map((a,i)=><ActionButton key={`${game.main.revision}:${i}`} game={game} action={a} onAction={onAction}/>)}</div></section>;
 const names:Record<string,string>={RESEARCH:'연구',PUBLIC_ACTION:'공용 행동',SPECIAL_ACTION:'특별 행동',EXPLORE:'함선 탐사',ARTIFACT:'유물 조사',FREE_ACTION:'자유 행동',PASS:'패스'};
 const types=['RESEARCH','PUBLIC_ACTION','SPECIAL_ACTION','EXPLORE','ARTIFACT','FREE_ACTION','PASS'] as const;
 const list=noncell.filter(a=>a.type===category);
 return <nav className="main-actions action-tree" aria-label="메인 액션">
  {category?<>
   <div className="action-tree-heading"><button onClick={()=>setCategory(null)}>이전 단계</button><span>행동 선택 › {names[category]}</span></div>
   {category==='PASS'&&<p className="hint">패스하면 이번 라운드에는 더 행동하지 않습니다. 모두 패스해야 라운드가 끝납니다.</p>}
   <div className={`action-options ${category==='PASS'?'booster-candidates':''}`}>{list.map((a,i)=><ActionButton key={`${game.main.revision}:${i}`} game={game} action={a} onAction={action=>{onAction(action);if(action.type!=='FREE_ACTION')setCategory(null);}}/>)}</div>
   {!list.length&&<p className="hint">현재 선택할 수 있는 행동이 없습니다.</p>}
  </>:<>
   {types.filter(type=>noncell.some(a=>a.type===type)).map(type=><button key={type} data-action-category={type} onClick={()=>{if(type==='RESEARCH'&&onResearch)onResearch();else setCategory(type);}}>{names[type]}</button>)}
   {!game.main.postAction&&<button onClick={onFederation}>연방</button>}
  </>}
  {noncell.filter(a=>a.type==='END_TURN').map(a=><ActionButton key="end" game={game} action={a} onAction={onAction}/>)}
 </nav>;
}
