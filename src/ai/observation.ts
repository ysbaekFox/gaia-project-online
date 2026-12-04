import type {GameState} from '../game/setup.ts';
import {currentStep} from '../game/setup.ts';
import {roundPlayer,firstRoundIncome} from '../game/round.ts';
import {snapshotVersions} from '../game/compatibility.ts';
import {getCells} from '../map/state.ts';
import {key,DIRECTIONS} from '../map/hex.ts';
import {distance} from '../map/layouts.ts';
import {planetAt,structurePower,colonyCounts,finalObjectiveValue,ownsTech} from '../game/effects.ts';
import {navigationRange,orePerStep} from '../game/terraforming.ts';
import {TRACKS,SHIPS} from '../game/main-state.ts';
import {canAdvance,PUBLIC_SPACES} from '../game/main-actions.ts';
import {previewBuildMines} from '../game/build-mine.ts';

export const OBSERVATION_VERSION='strategic-observation-v1';
/** No room identity, history prose, assets, UI drafts or search vector in this contract.
 * IDs/coordinates remain exact; relativeIndex 0 is the current input owner (not necessarily
 * the active main-action player). Raw snapshots remain the replay source of truth. */
export function observeGame(state:GameState,perspective?:string) {
 const activePlayerId=state.round.phase==='ended'?null:currentStep(state)?.ownerId??state.main.pending[0]?.playerId??state.action.pendingPower[0]?.playerId??roundPlayer(state);
 const viewer=perspective??activePlayerId??state.firstPlayerId;
 if(!state.playerOrder.includes(viewer))throw new Error('관측할 플레이어가 없습니다.');
 const offset=state.playerOrder.indexOf(viewer),order=[...state.playerOrder.slice(offset),...state.playerOrder.slice(0,offset)];
 const {revision:mainRevision,...main}=state.main;
 const {revision:roundRevision,incomeRecords,pendingIncome,...round}=state.round;
 const {turn,...action}=state.action;
 const cells=getCells(state.map),cellKeys=new Set(cells.map(key));
 const withoutName=({id,income}:ReturnType<typeof firstRoundIncome>[number])=>({id,income});
 const ships=new Set(state.map.sectors.filter(s=>SHIPS.includes(s.id)).map(s=>s.id));
 // Explicit state slices preserve every rule-relevant field while excluding display metadata.
 const strategicState={schemaVersion:state.schemaVersion,map:state.map,
  players:order.map(id=>{const {number,color,...player}=state.players.find(p=>p.id===id)!;return player;}),
  playerOrder:state.playerOrder,firstPlayerId:state.firstPlayerId,structures:state.structures,
  round:{...round,pendingIncome:pendingIncome.map(({source,...icon})=>icon),incomeRecords:incomeRecords.map(r=>({...r,sources:r.sources.map(withoutName)}))},
  main,action,placement:state.placement,terraforming:state.terraforming,planetOverrides:state.planetOverrides,
  gaiaformersOnBoard:state.gaiaformersOnBoard,spaceStations:state.spaceStations,powerRings:state.powerRings};
 const players=order.map((id,relativeIndex)=>{
  const p=state.players.find(p=>p.id===id)!,sources=firstRoundIncome(state,p).map(withoutName);
  const totals={ore:0,credits:0,knowledge:0,qic:0,vp:0,charge:0,tokens:0,tokensIII:0};
  for(const source of sources)for(const k of Object.keys(totals) as (keyof typeof totals)[])totals[k]+=source.income[k]??0;
  const converted={...totals};if(p.factionId==='gleens'&&!state.main.academy[id].includes('qic')){converted.ore+=converted.qic;converted.qic=0;}
  return {id,relativeIndex,colonyCounts:colonyCounts(state,id),
   income:{sources,gross:totals,afterFactionConversion:converted,resourceCaps:{ore:15,credits:30,knowledge:15},forecastBeforeCapsAndPowerChoices:true},
   research:TRACKS.map(track=>({track,level:p.research[track],canAdvance:canAdvance(state,p,track),topOccupiedBy:state.players.find(other=>other.research[track]===5)?.id??null})),
   availableGaiaformers:p.gaiaformers.available,availableShuttles:state.map.rulesMode==='base'?0:(state.players.length===2?2:3)-state.main.explored[id].length,
   finalObjectives:state.main.finalScoring.map(objective=>({id:objective,value:finalObjectiveValue(state,id,objective)}))};
 });
 const p=state.players.find(p=>p.id===viewer)!,origins=[...state.structures.filter(x=>x.ownerId===viewer).map(x=>x.position),...state.spaceStations.filter(x=>x.ownerId===viewer).map(x=>x.position)];
 const previews=previewBuildMines(state,cells.map(c=>({type:'BUILD_MINE',playerId:viewer,turn,revision:mainRevision,position:c})));
 const overrides=new Map<string,GameState['planetOverrides'][number]['planet']>();for(const x of state.planetOverrides)if(!overrides.has(key(x.position)))overrides.set(key(x.position),x.planet);
 const opponents=state.structures.filter(x=>x.ownerId!==viewer).map(x=>({structure:x,power:structurePower(state,x)}));
 const board=cells.map((c,i)=>{
  const nearestOrigin=origins.length?Math.min(...origins.map(x=>distance(x,c))):null;
  const neighbors=DIRECTIONS.map(d=>({q:c.q+d.q,r:c.r+d.r})).filter(x=>cellKeys.has(key(x)));
  const nearbyOpponents=opponents.filter(x=>distance(x.structure.position,c)<=2).map(({structure:x,power})=>({ownerId:x.ownerId,structureId:x.id,power}));
  const preview=previews[i];
  return {q:c.q,r:c.r,sectorId:c.sectorId,kind:c.kind??'Main',planet:overrides.get(key(c))??c.planet??null,printedPlanet:c.planet,neighbors,
   spaceshipId:ships.has(c.sectorId)?c.sectorId:null,nearestOrigin,nearbyOpponents,
   cheapTradingNeighbor:nearbyOpponents.length>0,
   // These costs are only advertised when the current engine preview supplies them.
   mine:{legal:preview.legal,...(preview.cost?{cost:preview.cost}:{}),...(preview.legal?{shared:preview.shared,rewards:preview.rewards}:{})}};
 });
 return structuredClone({format:'gaia-ai-observation' as const,version:OBSERVATION_VERSION,versions:snapshotVersions(),
  perspective:viewer,activePlayerId,relativePlayers:order,state:strategicState,players,board,
  movement:{researchRange:navigationRange(p.research.navigation),technologyRangeBonus:ownsTech(state,viewer,'lf-range')?1:0,orePerTerraformStep:orePerStep(p.research.terraforming)},
  publicActions:PUBLIC_SPACES.filter(a=>(!a.baseOnly||state.map.rulesMode==='base')&&(!a.ship||ships.has(a.ship))).map(({name,...a})=>({...a,used:state.main.used.includes(a.id)}))});
}
export type AiObservation=ReturnType<typeof observeGame>;
