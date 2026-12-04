import {BoardAction} from './BoardAction.tsx';
import type {BoardActionProps} from './BoardAction.tsx';
import {PUBLIC_SPACES} from './game/main-actions.ts';
import {FLEET_LAYOUT} from './ui/fleet-layout.ts';
import {publicActionBox,publicActionCover} from './ui/public-action-layout.ts';
import {ActionCover} from './ActionCover.tsx';
import {fleetTokenImage} from './assets.ts';
import {federationFile} from './game/federation-assets.ts';
import {artifactFile} from './game/fleet-assets.ts';
import {FEDERATION_NAMES,ARTIFACT_NAMES} from './game/main-state.ts';
import research from '../assets/boards/base/research_board.jpg';
import rebellion from '../assets/spaceships/lost_fleet/rebellion.jpg';
import eclipse from '../assets/spaceships/lost_fleet/eclipse.jpg';
import tfmars from '../assets/spaceships/lost_fleet/tf_mars.jpg';
import twilight from '../assets/spaceships/lost_fleet/twilight.jpg';
const SHIPS={rebellion:{image:rebellion,name:'리벨리온'},eclipse:{image:eclipse,name:'이클립스'},tfmars:{image:tfmars,name:'T F 마스'},twilight:{image:twilight,name:'트와일라잇'}};
export function QuickBoardActions(props:BoardActionProps){
 const {game}=props;
 const publicSpaces=PUBLIC_SPACES.filter(s=>!s.ship&&(!s.baseOnly||game.map.rulesMode==='base'));
 const ships=game.map.rulesMode==='lost-fleet'?(Object.keys(SHIPS) as (keyof typeof SHIPS)[]).filter(id=>game.map.sectors.some(s=>s.kind==='Interspace'&&s.id===id)):[];
 const remainingFederations=Object.entries(game.main.federationSupply).filter(([,remaining])=>remaining>0);
 const reserved=game.main.reservedFederation;
 const reservedAvailable=!Object.values(game.main.federationTokens).some(tokens=>tokens.some(t=>t.source==='research'));
 function federation(source:string,remaining:number){
  const image=fleetTokenImage(federationFile(source)),name=FEDERATION_NAMES[source.split(':').at(-1)!];
  if(!image)return null;
  return <div className="quick-federation-token" key={source} data-quick-federation={source} data-remaining={remaining}>
   <svg viewBox="0 0 64 76" role="group" aria-label={`${name} · 남은 ${remaining}개`}>
    <BoardAction {...props} request={{type:'CHOOSE_FEDERATION',id:source}} title={`${name} · 남은 ${remaining}개`} image={image}>
     <image href={image} width={64} height={76}/>
    </BoardAction>
   </svg>
   <span className="quick-token-count" aria-hidden="true">×{remaining}</span>
  </div>;
 }
 function crop(id:string,image:string,box:{x:number;y:number;width:number;height:number},imageWidth:number,imageHeight:number,cover:{x:number;y:number;width:number;height:number}){
  const space=PUBLIC_SPACES.find(s=>s.id===id)!;
  return <svg key={id} className="quick-action-crop" data-quick-action={id} viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} role="group" aria-label={space.name}>
   <image href={image} width={imageWidth} height={imageHeight} pointerEvents="none"/>
   <BoardAction {...props} request={{type:'PUBLIC_ACTION',id}} title={space.name} used={game.main.used.includes(id)}>
    <rect className="board-action-hit" {...box} rx={8}/>
    {game.main.used.includes(id)&&<ActionCover id={id} {...cover}/>}
   </BoardAction>
  </svg>;
 }
 return <section className="quick-board-actions" aria-label="공용 보드 행동 바로 선택">
  <div className="quick-action-group quick-public-actions"><h3>파워{game.map.rulesMode==='base'?' · QIC':''}</h3><div>{publicSpaces.map((space,index)=>{const box=publicActionBox(index);return crop(space.id,research,box,1520,1632,publicActionCover(index));})}</div></div>
  {ships.length>0&&<div className="quick-fleet-grid">{ships.map(id=><div className="quick-action-group" key={id} data-quick-ship={id}><h3>{SHIPS[id].name}</h3><div>
   {remainingFederations.filter(([source])=>source.startsWith(`${id}:`)).map(([source,remaining])=>federation(source,remaining))}
   {FLEET_LAYOUT[id].actions.map(a=>crop(a.id,SHIPS[id].image,{x:a.cx-44,y:a.cy-80,width:88,height:120},802,237,{x:a.cx-39,y:a.cy-36,width:78,height:72}))}
  </div>
  {id==='twilight'&&game.main.artifacts.length>0&&<div className="quick-artifact-list" aria-label="트와일라잇 남은 인공물">{game.main.artifacts.map(artifact=>{
   const image=fleetTokenImage(artifactFile(artifact));
   return image&&<svg key={artifact} data-quick-artifact={artifact} viewBox="0 0 104 78" role="group" aria-label={ARTIFACT_NAMES[artifact]}>
    <BoardAction {...props} request={{type:'ARTIFACT',id:artifact}} title={ARTIFACT_NAMES[artifact]} image={image}><image href={image} width={104} height={78}/></BoardAction>
   </svg>;
  })}</div>}
  </div>)}</div>}
  <div className="quick-action-group quick-federation-supply"><h3>남은 연방 토큰</h3><div>
   {remainingFederations.filter(([source])=>!source.includes(':')).map(([source,remaining])=>federation(source,remaining))}
   {reservedAvailable&&<div className="quick-reserved-federation" data-quick-reserved-federation={reserved}>
    <img src={fleetTokenImage(federationFile(reserved))} alt={`테라포밍 5레벨 보상 · ${FEDERATION_NAMES[reserved]}`} title={`테라포밍 5레벨 보상 · ${FEDERATION_NAMES[reserved]}`}/><span>테라포밍 5</span>
   </div>}
  </div></div>
 </section>;
}
