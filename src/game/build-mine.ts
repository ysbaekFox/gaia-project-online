import {cloneGameState} from './clone-state.ts';
import { ownsTech, offerPower, scoreEvent, colonyCounts, expandFederations } from './effects.ts';
import type { MineBonus } from './main-state.ts';
import type { GameState } from './setup.ts';
import type { Axial } from '../map/hex.ts';
import { key } from '../map/hex.ts';
import { getCells } from '../map/state.ts';
import { distance } from '../map/layouts.ts';
import type { Planet } from '../map/catalog.ts';
import { navigationRange, orePerStep, terraformingSteps } from './terraforming.ts';
import { advanceBuildTurn, chargeFree, hasInstitute } from './power.ts';

export interface BuildMineAction { type:'BUILD_MINE';playerId:string;turn:number;revision?:number;position:Axial }
export interface MineCost {
  base:{ore:number;credits:number}; terraforming:{steps:number;orePerStep:number;ore:number};
  range:{distance:number;basicRange:number;qic:number};
  planet:{ore:number;qic:number;gaiaformers:number};
  total:{ore:number;credits:number;qic:number;gaiaformers:number};
}
export interface MineRewards { vp:number;knowledge:number;credits:number;power:number;returnedGaiaformers:number }
export type MinePreview={legal:true;cost:MineCost;rewards:MineRewards;shared:boolean}|{legal:false;reason:string;cost?:MineCost};
export type LegalBuildMine=BuildMineAction&{cost:MineCost;rewards:MineRewards};
export function effectivePlanet(state:GameState,position:Axial):Planet|'lost'|null {
  return state.planetOverrides.find(x=>key(x.position)===key(position))?.planet??getCells(state.map).find(c=>key(c)===key(position))?.planet??null;
}
/** Single authoritative validation path for list, preview, and execution. Client-supplied costs are ignored. */
function mineMapLookup(state:GameState){
 let cached:{cells:ReturnType<typeof getCells>;byPosition:Map<string,ReturnType<typeof getCells>[number]>}|undefined;
 return ()=>{if(!cached){const cells=getCells(state.map);const byPosition=new Map<string,typeof cells[number]>();for(const c of cells)if(!byPosition.has(key(c)))byPosition.set(key(c),c);cached={cells,byPosition};}return cached;};
}
export function previewBuildMine(state:GameState,action:BuildMineAction,bonus:MineBonus={}):MinePreview {
 return previewMine(state,action,bonus,mineMapLookup(state));
}
/** A synchronous query shares map geometry; no state or preview survives the batch. */
export function previewBuildMines(state:GameState,actions:BuildMineAction[],bonus:MineBonus={}):MinePreview[]{
 const lookup=mineMapLookup(state);return actions.map(a=>previewMine(state,a,bonus,lookup));
}
/** Cost quotes retain map, ownership, supply and former checks, but not resource
 * affordability. They are never legal actions and cannot authorize execution. */
export function quoteBuildMines(state:GameState,actions:BuildMineAction[],bonus:MineBonus={}):({cost:MineCost;shared:boolean}|undefined)[]{
  const lookup=mineMapLookup(state);return actions.map(a=>{const p=previewMine(state,a,bonus,lookup,true);return p.legal?{cost:p.cost,shared:p.shared}:undefined;});
}
function previewMine(state:GameState,action:BuildMineAction,bonus:MineBonus,lookup:ReturnType<typeof mineMapLookup>,quote=false):MinePreview {
  const no=(reason:string,cost?:MineCost):MinePreview=>({legal:false,reason,...(cost?{cost}:{})});
  if(!action||action.type!=='BUILD_MINE')return no('광산 건설 행동이 아닙니다.');
  if(state.placement.status!=='complete')return no('시작 구조물 배치를 먼저 완료하세요.');
  if(state.round.phase!=='action'&&!(bonus.gaiaPhase&&state.round.phase==='gaia'))return no('현재 행동 단계가 아닙니다.');
  if(state.main?.pending.length&&!Object.keys(bonus).length)return no('후속 선택을 먼저 완료하세요.');
  if(state.main?.postAction)return no('주 행동은 이미 완료했습니다. 턴을 종료하세요.');
  if(state.main?.passed.includes(action.playerId))return no('이미 패스했습니다.');
  if(state.action.pendingPower.length)return no('상대 파워 충전 응답을 기다리고 있습니다.');
  if(action.revision!==undefined&&action.revision!==state.main.revision)return no('오래된 행동 요청입니다.');
  if(action.playerId!==state.action.currentPlayerId||action.turn!==state.action.turn)return no('현재 건설 차례가 아니거나 오래된 요청입니다.');
  const p=state.players.find(p=>p.id===action.playerId);
  if(!p)return no('플레이어가 없습니다.');
  if(!action.position||!Number.isInteger(action.position.q)||!Number.isInteger(action.position.r))return no('좌표가 올바르지 않습니다.');
  const {byPosition}=lookup(),cell=byPosition.get(key(action.position));
  if(!cell)return no('맵에 없는 칸입니다.');
  const planetFor=(pos:Axial)=>state.planetOverrides.find(x=>key(x.position)===key(pos))?.planet??byPosition.get(key(pos))?.planet??null;
  const planet=planetFor(cell);
  if(!planet)return no('행성이 없는 칸입니다.');
  if(planet==='transdim')return no('초차원 행성에는 직접 건설할 수 없습니다.');
  if(state.map.rulesMode==='base'&&(planet==='proto'||planet==='asteroid'))return no('본판에는 없는 행성 유형입니다.');
  const occupants=state.structures.filter(s=>key(s.position)===key(cell));
  if(occupants.some(s=>s.ownerId===p.id))return no('이미 나의 구조물이 있는 칸입니다.');
  const shared=occupants.length>0;
  if(shared&&p.factionId!=='lantids')return no('상대가 점유한 행성입니다.');
  if(planet==='lost'&&!shared)return no('잃어버린 행성은 발견 액션으로 식민화합니다.');
  if(!Number.isInteger(p.supply.mine)||p.supply.mine<1)return no('광산 공급이 부족합니다.');
  const former=state.gaiaformersOnBoard.find(f=>key(f.position)===key(cell));
  if(former&&(former.ownerId!==p.id||planet!=='gaia'))return no('상대 가이아포머가 있거나 아직 가이아 행성이 아닙니다.');
  const origins=[...state.structures.filter(s=>s.ownerId===p.id).map(s=>s.position),
    ...state.spaceStations.filter(s=>s.ownerId===p.id&&p.factionId==='ivits').map(s=>s.position)];
  const basicRange=navigationRange(p.research.navigation)+(ownsTech(state,p.id,'lf-range')?1:0)+(bonus.range??0);
  if(!former&&!origins.length)return no('항법의 출발점이 없습니다.');
  const nearest=former||bonus.unlimited?0:Math.min(...origins.map(c=>distance(c,cell)));
  const rangeQic=Math.max(0,Math.ceil((nearest-basicRange)/2));
  const perStep=orePerStep(p.research.terraforming);
  const asteroid=planet==='asteroid'&&!shared;
  const steps=shared||planet==='gaia'||asteroid||planet==='lost'?0:terraformingSteps(p,planet,state.terraforming);
  const gaia=planet==='gaia'&&!shared&&!former;
  // Moweyds use the normal Gaia cost. The other three new factions pay two QIC (expansion p.13).
  const gaiaQic=gaia&&p.factionId!=='gleens'?(['tinkeroids','space-giants','darkanians'].includes(p.factionId)?2:1):0;
  const cost:MineCost={
    base:{ore:asteroid||bonus.free?0:1,credits:asteroid||bonus.free?0:2},
    terraforming:{steps,orePerStep:perStep,ore:Math.max(0,steps-(bonus.steps??0))*perStep},
    range:{distance:nearest,basicRange,qic:rangeQic},
    planet:{ore:gaia&&p.factionId==='gleens'?1:0,qic:gaiaQic,gaiaformers:asteroid&&!bonus.asteroid?1:0},
    total:{ore:0,credits:0,qic:0,gaiaformers:asteroid&&!bonus.asteroid?1:0},
  };
  cost.total.ore=cost.base.ore+cost.terraforming.ore+cost.planet.ore;
  cost.total.credits=cost.base.credits;cost.total.qic=rangeQic+gaiaQic;
  if(!quote&&p.resources.qic<rangeQic)return no('항법 거리 연장에 필요한 Q.I.C.가 부족합니다.',cost);
  if(p.gaiaformers.available<cost.total.gaiaformers)return no('소행성에 사용할 가이아포머가 없습니다.',cost);
  if(!quote&&(p.resources.ore<cost.total.ore||p.resources.credits<cost.total.credits||p.resources.qic<cost.total.qic))return no('건설에 필요한 자원이 부족합니다.',cost);
  const rewards:MineRewards={vp:!shared&&planet==='proto'?6:!shared&&planet==='gaia'&&p.factionId==='gleens'?2:0,knowledge:0,credits:0,power:0,returnedGaiaformers:former?1:0};
  if(hasInstitute(state,p.id)) {
    if(p.factionId==='lantids') {
      if(shared||(state.map.rulesMode==='lost-fleet'&&state.map.playerCount===2&&planet==='terra'))rewards.knowledge=2;
      if(shared&&state.map.rulesMode==='lost-fleet'&&state.map.playerCount===3)rewards.power=1;
    }
    const colonies=state.structures.filter(s=>s.ownerId===p.id&&!s.shared);
    if(p.factionId==='geodens'&&!colonies.some(s=>planetFor(s.position)===planet))rewards.knowledge=3;
    if(p.factionId==='darkanians'&&cell.kind!=='Interspace'&&!colonies.some(s=>byPosition.get(key(s.position))?.sectorId===cell.sectorId)) {
      rewards.knowledge=1;rewards.credits=2;
    }
  }
  return {legal:true,cost,rewards,shared};
}
export function getLegalActions(state:GameState,playerId=state.action.currentPlayerId):LegalBuildMine[] {
  if(state.placement.status!=='complete'||state.round.phase!=='action'||state.action.pendingPower.length||playerId!==state.action.currentPlayerId)return [];
  const actions:BuildMineAction[]=getCells(state.map).map(c=>({type:'BUILD_MINE',playerId,turn:state.action.turn,revision:state.main.revision,position:{q:c.q,r:c.r}}));
  return previewBuildMines(state,actions).flatMap((result,i)=>result.legal?[{...actions[i],cost:result.cost,rewards:result.rewards}]:[]);
}
export function executeBuildMine(state:GameState,action:BuildMineAction,bonus:MineBonus={}):GameState {
  const result=previewBuildMine(state,action,bonus);
  if(!result.legal)throw new Error(result.reason);
  const next=cloneGameState(state),p=next.players.find(p=>p.id===action.playerId)!,{cost,rewards,shared}=result;
  p.resources.ore-=cost.total.ore;p.resources.credits-=cost.total.credits;p.resources.qic-=cost.total.qic;
  p.resources.credits=Math.min(30,p.resources.credits+rewards.credits);
  p.resources.knowledge=Math.min(15,p.resources.knowledge+rewards.knowledge);p.resources.vp+=rewards.vp;
  p.supply.mine--;p.gaiaformers.available+=rewards.returnedGaiaformers-cost.total.gaiaformers;p.gaiaformers.discarded+=cost.total.gaiaformers;
  if(rewards.returnedGaiaformers)next.gaiaformersOnBoard=next.gaiaformersOnBoard.filter(f=>key(f.position)!==key(action.position));
  if(rewards.power)chargeFree(p,rewards.power);
  next.structures.push({id:`mine-${state.action.turn}-${state.structures.length}`,ownerId:p.id,type:'mine',position:{q:action.position.q,r:action.position.r},...(shared?{shared:true}:{})});
  const before=colonyCounts(state,p.id),after=colonyCounts(next,p.id);
  scoreEvent(next,p,'mine');scoreEvent(next,p,'terraform',cost.terraforming.steps);
  if(effectivePlanet(state,action.position)==='gaia')scoreEvent(next,p,'gaia');
  if(after.types>before.types)scoreEvent(next,p,'new-type');
  if(after.sectors>before.sectors)scoreEvent(next,p,'new-sector');
  expandFederations(next,p.id);offerPower(next,p.id,action.position);
  if(!next.action.pendingPower.length)advanceBuildTurn(next);
  return next;
}
