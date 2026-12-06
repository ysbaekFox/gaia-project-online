import {cellLabel} from './ui/cell-label.ts';
import { GAIA_MARKER_IMAGE,SPACE_STATION_IMAGE,FEDERATION_MARKER_IMAGE } from './token-assets.ts';
import { TokenSprite } from './TokenSprite.tsx';
import { tileImageBox } from './map/image-geometry.ts';
import { useId } from 'react';
import type { GlobalCell, MapState } from './map/state.ts';
import { getCells } from './map/state.ts';
import { getTile } from './map/catalog.ts';
import { HEX_POINTS, HEX_RADIUS, key, toPixel } from './map/hex.ts';
import { sectorImage, STRUCTURE_IMAGES, STRUCTURE_VIEWBOX, STRUCTURE_MAP_SIZE, STRUCTURE_EDGES } from './assets.ts';
import type { Structure, GameState } from './game/setup.ts';
import type { Player } from './game/factions.ts';
import { faction, STRUCTURE_NAMES } from './game/factions.ts';
import type { Axial } from './map/hex.ts';
export function MapBoard({map,coordinates,selected,onSelect,structures=[],players=[],legalCells=[],extendedCells=[],interactive=false,planetOverrides=[],game,route=[],previewStructureId}:{map:MapState;coordinates:boolean;selected:GlobalCell|null;onSelect:(cell:GlobalCell,anchor:SVGPolygonElement)=>void;structures?:readonly Structure[];players?:readonly Player[];legalCells?:readonly Axial[];extendedCells?:readonly Axial[];interactive?:boolean;planetOverrides?:GameState['planetOverrides'];game?:GameState;route?:Axial[];previewStructureId?:string}) {
  const tintPrefix=useId().replace(/[^a-zA-Z0-9_-]/g,'');
  const tintId=(ownerId:string)=>`${tintPrefix}-structure-${ownerId}`;
  const outlineId=`${tintPrefix}-building-outline`;
  const legal=new Set(legalCells.map(key)),extended=new Set(extendedCells.map(key));
  const cells=getCells(map),pixels=cells.map(toPixel),margin=HEX_RADIUS+35;
  const minX=Math.min(...pixels.map(p=>p.x))-margin,maxX=Math.max(...pixels.map(p=>p.x))+margin;
  const minY=Math.min(...pixels.map(p=>p.y))-margin,maxY=Math.max(...pixels.map(p=>p.y))+margin;
  return <svg className={coordinates?'board grid':'board'} viewBox={`${minX} ${minY} ${maxX-minX} ${maxY-minY}`} aria-label="은하 지도">
    <defs>
      {/* Apply after sizing the sprite so both building types have the same outline width.
          SourceAlpha follows the building silhouette, not its rectangular image bounds. */}
      <filter id={outlineId} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
        <feMorphology in="SourceAlpha" operator="dilate" radius="5" result="outerEdge"/>
        <feFlood floodColor="#08111e" floodOpacity="0.85" result="darkColor"/>
        <feComposite in="darkColor" in2="outerEdge" operator="in" result="darkOutline"/>
        <feMorphology in="SourceAlpha" operator="dilate" radius="2.5" result="innerEdge"/>
        <feFlood floodColor="#eef4ff" floodOpacity="0.95" result="lightColor"/>
        <feComposite in="lightColor" in2="innerEdge" operator="in" result="lightOutline"/>
        <feMerge><feMergeNode in="darkOutline"/><feMergeNode in="lightOutline"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
      {players.map(player=>{
        // The yellow PNG's red channel carries its light/shadow detail.
        // Map that intensity to the owner's RGB color and preserve source alpha.
        const [r,g,b]=[1,3,5].map(start=>parseInt(player.color.slice(start,start+2),16)/255);
        return <filter key={player.id} id={tintId(player.id)} colorInterpolationFilters="sRGB">
          <feColorMatrix data-layer="structure-tint" in="SourceGraphic" type="matrix" values={`${r} 0 0 0 0 ${g} 0 0 0 0 ${b} 0 0 0 0 0 0 0 1 0`} result="tinted"/>

        </filter>;
      })}
    </defs>
    {map.sectors.map(s=>{
      const p=toPixel(s.center),tile=getTile(s.id,s.face,s.kind),kind=s.kind??'Main';
      const box=tileImageBox(kind);
      return <g key={s.id} data-sector={s.id} data-kind={kind} data-rotation={s.rotation} transform={`translate(${p.x} ${p.y}) rotate(${s.rotation})`}>
        <image href={sectorImage(tile.file)} {...box} preserveAspectRatio="none"/>
      </g>;
    })}
    {planetOverrides.map(o=>{const p=toPixel(o.position);return <g key={key(o.position)} className="planet-overlay" pointerEvents="none">{o.planet==='gaia'?<image data-gaia-marker="true" data-q={o.position.q} data-r={o.position.r} href={GAIA_MARKER_IMAGE} x={p.x-65} y={p.y-63} width={130} height={126} preserveAspectRatio="xMidYMid meet"/>:<circle cx={p.x} cy={p.y} r={35} fill="#ffd996" stroke="#e6f4ff" strokeWidth={3}/>}<title>{o.planet==='gaia'?'가이아 행성':'잃어버린 행성'}</title></g>;})}
    {game&&game.gaiaformersOnBoard.map(x=>{const p=toPixel(x.position),owner=players.find(player=>player.id===x.ownerId)!;return <g key={`gaiaformer-${x.ownerId}-${key(x.position)}`} data-gaiaformer-owner={x.ownerId} data-q={x.position.q} data-r={x.position.r} role="img" aria-label={`${faction(owner.factionId).name} 가이아포머`} pointerEvents="none"><TokenSprite kind="gaiaformer" color={owner.color} x={p.x-34} y={p.y-30} width={68} height={60}/></g>;})}
    {game&&game.spaceStations.map(x=>{const p=toPixel(x.position);return <image key={`station-${x.ownerId}-${key(x.position)}`} data-space-station-owner={x.ownerId} data-q={x.position.q} data-r={x.position.r} href={SPACE_STATION_IMAGE} x={p.x-40} y={p.y-40} width={80} height={80} role="img" aria-label="하이브 우주 정거장" pointerEvents="none"/>;})}
    {game&&[...game.main.federations.flatMap(f=>f.satellites.map(position=>({ownerId:f.ownerId,position,label:'•'})))].map((x,i)=>{const p=toPixel(x.position),owner=players.find(p=>p.id===x.ownerId)!;return <g key={`marker-${i}`} pointerEvents="none"><circle cx={p.x} cy={p.y} r={17} fill={owner.color} stroke="#fff" strokeWidth={3}/><text x={p.x} y={p.y+7} textAnchor="middle" fontSize={22} fill="#152035">{x.label}</text></g>;})}
    {route.map(c=>{const p=toPixel(c);return <polygon key={`route-${key(c)}`} points={HEX_POINTS} transform={`translate(${p.x} ${p.y})`} fill="#77e6c055" stroke="#77e6c0" strokeWidth={5} pointerEvents="none"/>;})}
    {structures.map(structure=>{
      const p=toPixel(structure.position),owner=players.find(player=>player.id===structure.ownerId)!,edges=STRUCTURE_EDGES[structure.type];
      const peers=structures.filter(s=>key(s.position)===key(structure.position));
      if(peers.length>1)p.x+=(peers.findIndex(s=>s.id===structure.id)-(peers.length-1)/2)*55;
      const size=STRUCTURE_MAP_SIZE[structure.type]*(peers.length>1?60/76:1);
      return <g key={structure.id} className="structure-marker" data-placement-preview={structure.id===previewStructureId||undefined} data-structure={structure.id} data-owner={structure.ownerId} data-structure-type={structure.type} transform={`translate(${p.x} ${p.y})`} aria-label={`P${owner.number} ${faction(owner.factionId).name} ${STRUCTURE_NAMES[structure.type]}`}>
        <g filter={`url(#${outlineId})`}>
          <svg x={-size/2} y={-size/2-7} width={size} height={size} viewBox={STRUCTURE_VIEWBOX[structure.type]}>
            <image href={STRUCTURE_IMAGES[structure.type]} width="256" height="256" filter={`url(#${tintId(owner.id)})`}/>
            <g data-layer="structure-edges" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d={edges.path} stroke="#f1f5ff" strokeOpacity="0.45" strokeWidth={edges.strokeWidth*1.7}/>
              <path d={edges.path} stroke="#162235" strokeOpacity="0.85" strokeWidth={edges.strokeWidth}/>
            </g>
          </svg>
        </g>
      </g>;
    })}
    {game&&game.main.federations.map((f,i)=>{
      const anchor=structures.find(s=>s.ownerId===f.ownerId&&f.structures.includes(s.id))?.position??f.stations[0];
      if(!anchor)return null;
      const p=toPixel(anchor);
      return <image key={`federation-record-${i}`} data-federation-marker={i} data-owner={f.ownerId} href={FEDERATION_MARKER_IMAGE} x={p.x+3} y={p.y+4} width={68} height={54} role="img" aria-label="연방 표시" pointerEvents="none"/>;
    })}
    {(coordinates||interactive)&&cells.map(c=>{const p=toPixel(c),active=selected&&key(selected)===key(c),planet=planetOverrides.find(o=>key(o.position)===key(c))?.planet??c.planet;return <polygon key={key(c)} data-q={c.q} data-r={c.r} data-sector-id={c.sectorId} data-local-q={c.local.q} data-local-r={c.local.r} points={HEX_POINTS} transform={`translate(${p.x} ${p.y})`} className={`hex${legal.has(key(c))?' legal':''}${extended.has(key(c))?' extended':''}${active?' selected':''}`} data-legal={legal.has(key(c))||extended.has(key(c))} data-range-extension={extended.has(key(c))} role="button" tabIndex={0} aria-label={`타일 ${c.sectorId}, 좌표 (${c.q}, ${c.r}), ${cellLabel(c,planet)}`} aria-pressed={!!active} onClick={e=>onSelect(c,e.currentTarget)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(c,e.currentTarget);}}}><title>{`(${c.q}, ${c.r}) · ${c.sectorId}`}</title></polygon>;})}
  </svg>;
}
