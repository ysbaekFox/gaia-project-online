import type {FactionAuction} from './faction-auction.ts';
import { recordHistory } from './history.ts';
import type { HistoryEntry } from './history.ts';
import { validateScoringSetup } from './scoring-setup.ts';
import { createMainState } from './main-state.ts';
import type { MainState } from './main-state.ts';
import { createRound } from './round.ts';
import type { RoundState } from './round.ts';
import { createTerraformingSetup } from './terraforming.ts';
import type { TerraformingSetup } from './terraforming.ts';
import type { PowerOffer } from './power.ts';
import { generateMap, getCells, validateMap } from '../map/state.ts';
import type { MapState, RulesMode, PlayerCount, GlobalCell } from '../map/state.ts';
import type { Axial } from '../map/hex.ts';
import { key } from '../map/hex.ts';
import type { Planet } from '../map/catalog.ts';
import { assignFactions, createPlayers, faction, validateAssignments } from './factions.ts';
import type { Player, StructureType } from './factions.ts';
export const SETUP_VERSION='1.5.0';
export interface PlacementStep {
  ownerId:string; structureType:StructureType; targetPlanet:Planet;
  stage:'first-mine'|'second-mine'|'xenos-extra'|'expansion'|'ivits';
}
export interface Structure { id:string; ownerId:string; type:StructureType; position:Axial; shared?:boolean; academy?:'knowledge'|'qic'; lost?:boolean }
/** Serializable game slices. MapState stays unchanged; board overlays retain original planet data. */
export interface GameState {
  history?:HistoryEntry[];
  factionAuction?:FactionAuction;
  schemaVersion:1; map:MapState; players:Player[]; playerOrder:string[]; firstPlayerId:string;
  structures:Structure[]; round:RoundState; main:MainState;
  terraforming:TerraformingSetup;
  planetOverrides:{position:Axial;planet:'gaia'|'lost'}[];
  gaiaformersOnBoard:{ownerId:string;position:Axial}[];
  spaceStations:{ownerId:string;position:Axial}[];
  powerRings:{ownerId:string;position:Axial}[];
  action:{currentPlayerId:string;turn:number;pendingPower:PowerOffer[]};
  placement:{steps:PlacementStep[];index:number;status:'placing'|'complete'};
}
export function placementSteps(mode:RulesMode,players:readonly Player[],firstPlayerId:string,playerOrder:readonly string[]=players.map(p=>p.id)):PlacementStep[] {
  validateAssignments(mode,players);
  if(playerOrder.length!==players.length||new Set(playerOrder).size!==players.length||players.some(p=>!playerOrder.includes(p.id))||!playerOrder.includes(firstPlayerId))throw new Error('선 플레이어 또는 플레이어 순서가 올바르지 않습니다.');
  const first=playerOrder.indexOf(firstPlayerId),order=[...playerOrder.slice(first),...playerOrder.slice(0,first)].map(id=>players.find(p=>p.id===id)!);
  const base=order.filter(p=>!faction(p.factionId).expansion&&p.factionId!=='ivits');
  const step=(p:Player,stage:PlacementStep['stage'],structureType:StructureType='mine'):PlacementStep=>({ownerId:p.id,stage,structureType,targetPlanet:faction(p.factionId).planet});
  return [
    ...base.map(p=>step(p,'first-mine')),
    ...[...base].reverse().map(p=>step(p,'second-mine')),
    ...base.filter(p=>p.factionId==='xenos').map(p=>step(p,'xenos-extra')),
    ...order.filter(p=>faction(p.factionId).expansion).map(p=>step(p,'expansion',p.factionId==='tinkeroids'?'planetaryInstitute':'mine')),
    ...order.filter(p=>p.factionId==='ivits').map(p=>step(p,'ivits','planetaryInstitute')),
  ];
}
export function currentStep(state:GameState):PlacementStep|null {
  if(state.factionAuction&&state.factionAuction.status!=='complete')return null;
  return state.placement.status==='placing'?state.placement.steps[state.placement.index]??null:null;
}
/** Initial targets have no range/neighbor restriction, so per-type capacity is sufficient.
 * Every legal choice consumes one cell from exactly one target type: it cannot strand a later step. */
export function canCompletePlacement(state:GameState):boolean {
  const occupied=new Set(state.structures.map(s=>key(s.position)));
  const available=new Map<Planet,number>(),required=new Map<Planet,number>(),supplies=new Map<string,number>();
  for(const c of getCells(state.map))if(c.planet&&!occupied.has(key(c)))available.set(c.planet,(available.get(c.planet)??0)+1);
  for(const step of state.placement.steps.slice(state.placement.index)) {
    required.set(step.targetPlanet,(required.get(step.targetPlanet)??0)+1);
    const id=`${step.ownerId}/${step.structureType}`;supplies.set(id,(supplies.get(id)??0)+1);
  }
  return [...required].every(([p,n])=>(available.get(p)??0)>=n)&&[...supplies].every(([id,n])=>{
    const [owner,type]=id.split('/');return (state.players.find(p=>p.id===owner)?.supply[type as StructureType]??0)>=n;
  });
}
export function createInitialGame(map:MapState,players:readonly Player[],firstPlayerId:string,playerOrder:readonly string[]=players.map(p=>p.id),terraformingSeed:string|number=JSON.stringify(map.sectors)):GameState {
  const errors=validateMap(map);if(errors.length)throw new Error(errors.join('\n'));
  if(players.length!==map.playerCount)throw new Error('맵과 플레이어 수가 다릅니다.');
  const steps=placementSteps(map.rulesMode,players,firstPlayerId,playerOrder);
  const state:GameState={schemaVersion:1,history:[],main:createMainState(map.rulesMode,players,terraformingSeed),round:createRound(map.rulesMode,playerOrder,firstPlayerId,terraformingSeed),map:structuredClone(map),players:structuredClone([...players]),firstPlayerId,playerOrder:[...playerOrder],structures:[],terraforming:createTerraformingSetup(players,playerOrder,firstPlayerId,terraformingSeed),planetOverrides:[],gaiaformersOnBoard:[],spaceStations:[],powerRings:[],action:{currentPlayerId:firstPlayerId,turn:0,pendingPower:[]},placement:{steps,index:0,status:'placing'}};
  if(map.rulesMode==='lost-fleet')for(const p of state.players){if(p.factionId==='ivits')p.power.bowls[1]=2;if(p.factionId==='bescods')p.resources.knowledge=3;}
  if(!canCompletePlacement(state))throw new Error('모든 플레이어의 시작 구조물을 놓을 공간 또는 공급이 부족합니다.');
  return state;
}
export interface SetupOptions {rulesMode:RulesMode;playerCount:PlayerCount;seed:string|number;maxAttempts?:number;firstPlayerId?:string}
export function createGameSetup(options:SetupOptions):GameState {
  const {rulesMode,playerCount,seed}=options,max=options.maxAttempts??20;
  if(!Number.isInteger(max)||max<0||max>100)throw new Error('셋업 시도 횟수는 0~100 사이 정수여야 합니다.');
  if(!['base','lost-fleet'].includes(rulesMode)||![2,3,4].includes(playerCount))throw new Error('지원하지 않는 게임 설정입니다.');
  const seedKey=`${typeof seed}:${seed}`;
  // Factions are selected before the variable board (base p.19); separate deterministic streams.
  let players=assignFactions(rulesMode,playerCount,`${seedKey}:factions`);
  if(options.firstPlayerId===undefined) {
    // Assign seat numbers before committing setup. Rotate the drawn lineup so
    // the earliest eligible placement faction becomes P1 without changing rules.
    const firstOwner=placementSteps(rulesMode,players,'p1')[0].ownerId;
    const start=players.findIndex(p=>p.id===firstOwner);
    players=createPlayers([...players.slice(start),...players.slice(0,start)].map(p=>p.factionId));
  }
  const first=options.firstPlayerId??'p1';
  if(!players.some(p=>p.id===first))throw new Error('선 플레이어가 없습니다.');
  for(let attempt=0;attempt<max;attempt++) {
    try {
      const main=createMainState(rulesMode,players,`${seedKey}:terraforming`);
      const map=generateMap({rulesMode,playerCount,seed:`${seedKey}:map:${attempt}`,...(rulesMode==='lost-fleet'&&playerCount===2&&main.finalScoring.includes('asteroid')?{mostAsteroids:true}:{})});
      const game=createInitialGame(map,players,first,players.map(p=>p.id),`${seedKey}:terraforming`);
      const errors=validateScoringSetup(game);if(errors.length)throw new Error(errors.join(' '));
      return game;
    }catch { /* Reject the whole candidate; never expose a partial setup. */ }
  }
  throw new Error(`${max}회 안에 모든 시작 배치가 가능한 셋업을 찾지 못했습니다. 현재 상태를 유지합니다.`);
}
export function legalInitialCells(state:GameState,ownerId:string=currentStep(state)?.ownerId??''):GlobalCell[] {
  const step=currentStep(state);
  if(!step||step.ownerId!==ownerId)return [];
  if((state.players.find(p=>p.id===ownerId)?.supply[step.structureType]??0)<1)return [];
  const occupied=new Set(state.structures.map(s=>key(s.position)));
  return getCells(state.map).filter(c=>c.planet===step.targetPlanet&&!occupied.has(key(c)));
}
export interface InitialPlacementAction {
  type:'place-initial-structure';ownerId:string;stepIndex:number;structureType:StructureType;position:Axial;
}
export function applyInitialPlacement(state:GameState,action:InitialPlacementAction):GameState {
  const step=currentStep(state);
  if(!step)throw new Error('시작 구조물 배치가 이미 완료되었습니다.');
  if(action.type!=='place-initial-structure'||action.ownerId!==step.ownerId||action.stepIndex!==state.placement.index)throw new Error('현재 배치 차례가 아닙니다.');
  if(action.structureType!==step.structureType)throw new Error('이번 차례에 놓을 구조물이 아닙니다.');
  if(!action.position||!Number.isInteger(action.position.q)||!Number.isInteger(action.position.r)||!legalInitialCells(state,action.ownerId).some(c=>key(c)===key(action.position)))throw new Error('이 칸에는 시작 구조물을 배치할 수 없습니다.');
  const index=state.placement.index+1;
  return recordHistory(state,{...state,
    players:state.players.map(p=>p.id===action.ownerId?{...p,supply:{...p.supply,[step.structureType]:p.supply[step.structureType]-1}}:p),
    structures:[...state.structures,{id:`initial-${index}`,ownerId:action.ownerId,type:step.structureType,position:{q:action.position.q,r:action.position.r}}],
    placement:{...state.placement,index,status:index===state.placement.steps.length?'complete':'placing'},
    round:{...state.round,phase:index===state.placement.steps.length?'booster-selection':'initial-placement'},
  },action);
}
