import {biddingScore} from './faction-auction.ts';
import type { GameState } from './setup.ts';
import { currentStep,legalInitialCells } from './setup.ts';
import { getCells } from '../map/state.ts';
import { key,DIRECTIONS } from '../map/hex.ts';
import type { Axial } from '../map/hex.ts';
import { faction } from './factions.ts';
import { firstRoundIncome,roundPlayer } from './round.ts';
import { colonyCounts,finalObjectiveValue,structurePower } from './effects.ts';
import { getLegalGameActions } from './actions.ts';
import { PUBLIC_SPACES } from './main-actions.ts';
import { SHIPS,TECH_NAMES,FEDERATIONS,ARTIFACT_NAMES } from './main-state.ts';
import { BOOSTERS } from './boosters.ts';
import { roundScoringTile,finalScoringTile } from './scoring-tiles.ts';
import { navigationRange,orePerStep } from './terraforming.ts';

import {GAME_SNAPSHOT_VERSION,snapshotVersions} from './compatibility.ts';
import {validateGameState} from './state-validation.ts';
export {GAME_SNAPSHOT_VERSION} from './compatibility.ts';
/** Authoritative state is preserved verbatim; derived information is a read-only AI view. */
export function createGameSnapshot(state:GameState) {
 const gameState=structuredClone(state),s=gameState,step=currentStep(s),cells=getCells(s.map);
 const keys=new Set(cells.map(key));
 const at=(a:Axial,b:Axial)=>key(a)===key(b);
 const activePlayerId=s.round.phase==='ended'?null:step?.ownerId??s.main.pending[0]?.playerId??s.action.pendingPower[0]?.playerId??roundPlayer(s);
 const ships=s.map.sectors.filter(t=>SHIPS.includes(t.id)).map(t=>({
  id:t.id,position:t.center,face:t.face,rotation:t.rotation,
  exploredBy:s.players.filter(p=>s.main.explored[p.id].includes(t.id)).map(p=>p.id),
  occupiedShuttleSlots:s.main.shipSlots[t.id],
  technologySlots:s.main.technologySlots.filter(slot=>slot.ship===t.id),
  federationSupply:Object.fromEntries(Object.entries(s.main.federationSupply).filter(([id])=>id.startsWith(`${t.id}:`))),
  artifacts:t.id==='twilight'?s.main.artifacts:[],
 }));
 const shipIds=new Set(ships.map(t=>t.id));
 const publicActions=PUBLIC_SPACES.filter(a=>(!a.baseOnly||s.map.rulesMode==='base')&&(!a.ship||shipIds.has(a.ship))).map(a=>({...a,used:s.main.used.includes(a.id)}));
 const derived={
  activePlayerId,
  cells:cells.map(c=>({
   position:{q:c.q,r:c.r},local:c.local,sectorId:c.sectorId,sectorKind:c.kind??'Main',
   printedPlanet:c.planet,planet:s.planetOverrides.find(o=>at(o.position,c))?.planet??c.planet,
   neighbors:DIRECTIONS.map(d=>({q:c.q+d.q,r:c.r+d.r})).filter(p=>keys.has(key(p))),
   structures:s.structures.filter(x=>at(x.position,c)).map(x=>({...x,powerValue:structurePower(s,x)})),
   gaiaformers:s.gaiaformersOnBoard.filter(x=>at(x.position,c)),
   spaceStations:s.spaceStations.filter(x=>at(x.position,c)),
   powerRings:s.powerRings.filter(x=>at(x.position,c)),
   federations:s.main.federations.flatMap((f,index)=>f.satellites.some(p=>at(p,c))||f.stations.some(p=>at(p,c))||s.structures.some(x=>f.structures.includes(x.id)&&at(x.position,c))?[{index,ownerId:f.ownerId,satellite:f.satellites.some(p=>at(p,c))}]:[]),
   spaceshipId:shipIds.has(c.sectorId)?c.sectorId:null,
  })),
  players:s.players.map(p=>{
   const sources=firstRoundIncome(s,p);
   const grossTotals={ore:0,credits:0,knowledge:0,qic:0,vp:0,charge:0,tokens:0,tokensIII:0};
   for(const source of sources)for(const k of Object.keys(grossTotals) as (keyof typeof grossTotals)[])grossTotals[k]+=source.income[k]??0;
   const afterFactionConversion={...grossTotals};
   if(p.factionId==='gleens'&&!s.main.academy[p.id].includes('qic')){afterFactionConversion.ore+=afterFactionConversion.qic;afterFactionConversion.qic=0;}
   return {id:p.id,faction:faction(p.factionId),colonyCounts:colonyCounts(s,p.id),researchNavigationRange:navigationRange(p.research.navigation),researchOrePerTerraformStep:orePerStep(p.research.terraforming),
    income:{sources,grossTotals,afterFactionConversion,semantics:'Current board forecast before resource caps and power choices; NOT income already received. No future booster changes assumed.',remainingThisPhase:s.round.pendingIncome.filter(i=>i.playerId===p.id),recordThisRound:s.round.incomeRecords.find(r=>r.playerId===p.id)??null},
    usedSpecialActions:s.main.used.filter(id=>id.startsWith(`${p.id}:`)).map(id=>id.slice(p.id.length+1)),
    biddingScore:biddingScore(s,p.id),biddingDeducted:s.round.phase==='ended',
    finalObjectives:s.main.finalScoring.map(id=>({id,value:finalObjectiveValue(s,p.id,id),eligible:id!=='distance'||finalObjectiveValue(s,p.id,id)>0})),
   };
  }),
  ships,publicActions,
  usedActionKeys:[...s.main.used],
  roundMissions:s.main.roundScoring.map((id,i)=>{const {file,...tile}=roundScoringTile(id);return {...tile,round:i+1,current:s.round.number===i+1&&s.round.phase!=='ended'};}),
  finalMissions:s.main.finalScoring.map(id=>{const {file,...tile}=finalScoringTile(id,s.map.rulesMode);return {...tile,neutralValue:s.players.length===2?tile.neutral:null};}),
  legalActions:step?[]:getLegalGameActions(s),
  initialPlacementActions:step?legalInitialCells(s).map(c=>({type:'place-initial-structure' as const,ownerId:step.ownerId,stepIndex:s.placement.index,structureType:step.structureType,position:{q:c.q,r:c.r}})):[],
  actionEnumeration:'Engine default candidates; arbitrary federation routes and token allocations may require candidate validation. Not an exhaustive action space.',
  actionSpace:{exhaustive:false,candidateValidation:'previewGameAction',initialPlacementExhaustive:true},
 };
 // Clone once more so the exported raw and derived sections do not alias each other.
 return structuredClone({format:'gaia-project-game-state' as const,schemaVersion:GAME_SNAPSHOT_VERSION,versions:snapshotVersions(),gameState,derived:structuredClone(derived),
  reference:{technologyNames:TECH_NAMES,federationTokens:FEDERATIONS,artifactNames:ARTIFACT_NAMES,boosters:BOOSTERS.filter(b=>s.map.rulesMode==='lost-fleet'||!b.expansion).map(({image,...b})=>b)},
 });
}
export type GameSnapshot=ReturnType<typeof createGameSnapshot>;
export function serializeGameSnapshot(state:GameState):string {
 validateGameState(state);
 return JSON.stringify(createGameSnapshot(state),(_key,value)=>{
  if(typeof value==='number'&&!Number.isFinite(value))throw new Error('유한하지 않은 숫자가 있어 게임 상태를 저장할 수 없습니다.');
  return value;
 },2);
}
