import {FLEET_LAYOUT,fleetActionPolygon} from './ui/fleet-layout.ts';
import { TokenSprite } from './TokenSprite.tsx';
import {ActionCover} from './ActionCover.tsx';
import { faction } from './game/factions.ts';
import { BoardAction } from './BoardAction.tsx';
import type { BoardActionProps } from './BoardAction.tsx';
import { PUBLIC_SPACES } from './game/main-actions.ts';
import { technologyImage, fleetTokenImage } from './assets.ts';
import { fleetFederationFile, artifactFile } from './game/fleet-assets.ts';
import { technologyFile } from './game/technology-assets.ts';
import { TECH_NAMES, FEDERATION_NAMES, ARTIFACT_NAMES } from './game/main-state.ts';
import rebellion from '../assets/spaceships/lost_fleet/rebellion.jpg';
import eclipse from '../assets/spaceships/lost_fleet/eclipse.jpg';
import tfmars from '../assets/spaceships/lost_fleet/tf_mars.jpg';
import twilight from '../assets/spaceships/lost_fleet/twilight.jpg';

const BOARDS = [
  {id:'rebellion',name:'Rebellion',image:rebellion,tech:{x:598,y:64},federation:FLEET_LAYOUT.rebellion.federation},
  {id:'eclipse',name:'Eclipse',image:eclipse,tech:{x:561,y:31},federation:FLEET_LAYOUT.eclipse.federation},
  {id:'tfmars',name:'T F Mars',image:tfmars,tech:{x:601,y:65},federation:FLEET_LAYOUT.tfmars.federation},
  {id:'twilight',name:'Twilight',image:twilight,tech:null,federation:FLEET_LAYOUT.twilight.federation},
] as const;
const SHUTTLE_SLOTS:Record<string,{x:number;ys:number[]}>={
 rebellion:{x:162,ys:[60,108,156,204]},eclipse:{x:242,ys:[49,96,144,192]},
 tfmars:{x:187,ys:[47,96,145,194]},twilight:{x:177,ys:[60,106,153,200]},
};
const ARTIFACT_POSITIONS=[{x:556,y:28},{x:687,y:26},{x:556,y:132},{x:687,y:130}];

export function FleetBoard(props:BoardActionProps&{showPlayers?:boolean}) {
  const {game}=props;
  if(game.map.rulesMode!=='lost-fleet')return null;
  const present=new Set(game.map.sectors.filter(s=>s.kind==='Interspace').map(s=>s.id));
  return <div className="fleet-boards">{BOARDS.filter(board=>present.has(board.id)).map(board=>{
    const slot=game.main.technologySlots.find(slot=>slot.ship===board.id);
    const image=slot&&slot.remaining>0?technologyImage(technologyFile(slot.id,game.map.rulesMode)):undefined;
    return <svg key={board.id} data-ship-board={board.id} viewBox="0 0 802 237" role="group" aria-label={`${board.name} 함선 보드`}>
      <image href={board.image} width={802} height={237}/>
      {props.showPlayers!==false&&(game.main.shipSlots[board.id]??[]).map((playerId,index)=>{
        const player=game.players.find(p=>p.id===playerId),slots=SHUTTLE_SLOTS[board.id];
        if(!player||slots.ys[index]===undefined)return null;
        return <g key={playerId} data-shuttle-owner={playerId} data-shuttle-ship={board.id} data-shuttle-slot={index+1} role="img" aria-label={`${faction(player.factionId).name} 탐사 셔틀 · ${board.name} ${index+1}번 칸`}>
          <title>{`${faction(player.factionId).name} · ${index+1}번 탐사 칸`}</title>
          <TokenSprite kind="shuttle" color={player.color} x={slots.x-22} y={slots.ys[index]-23} width={44} height={46}/>
        </g>;
      })}
      {board.tech&&slot&&image&&<g data-ship-technology={slot.id} data-ship={board.id} data-remaining={slot.remaining}>
        <BoardAction {...props} request={{type:'CHOOSE_TECH',id:slot.id}} title={`${TECH_NAMES[slot.id]} · 남은 ${slot.remaining}장`} image={image}>
        <image href={image} {...board.tech} width={156} height={118}/></BoardAction>
      </g>}
      {Object.entries(game.main.federationSupply).filter(([id,remaining])=>id.startsWith(`${board.id}:`)&&remaining>0).map(([source,remaining])=>{
        const id=source.split(':')[1],src=fleetTokenImage(fleetFederationFile(id));
        return src&&<g key={source} data-ship-federation={source} data-remaining={remaining}>
          <BoardAction {...props} request={{type:'CHOOSE_FEDERATION',id:source}} title={FEDERATION_NAMES[id]} image={src}>
          <image href={src} {...board.federation}/></BoardAction>
        </g>;
      })}
      {board.id==='twilight'&&game.main.artifacts.map((id,index)=>{
        const src=fleetTokenImage(artifactFile(id)),position=ARTIFACT_POSITIONS[index];
        return src&&position&&<g key={id} data-ship-artifact={id}>
          <BoardAction {...props} request={{type:'ARTIFACT',id}} title={ARTIFACT_NAMES[id]} image={src}>
          <image href={src} {...position} width={104} height={78}/></BoardAction>
        </g>;
      })}
      {FLEET_LAYOUT[board.id].actions.map(({id,cx,cy})=>{
        const space=PUBLIC_SPACES.find(s=>s.id===id)!;
        return <BoardAction key={id} {...props} request={{type:'PUBLIC_ACTION',id}} title={space.name} used={game.main.used.includes(id)}>
          <polygon className="board-action-hit" points={fleetActionPolygon(cx,cy)}/>
          {game.main.used.includes(id)&&<ActionCover id={id} x={cx-39} y={cy-36} width={78} height={72}/>}
        </BoardAction>;
      })}
    </svg>;
  })}</div>;
}
