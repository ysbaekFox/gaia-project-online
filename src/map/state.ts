import type { Axial } from './hex.ts';
import { DIRECTIONS, key, rotate } from './hex.ts';
import { getTile, requiredFace } from './catalog.ts';
import type { Face, Planet, TileKind } from './catalog.ts';
import { layout, interspaceIds, faceFor, distance, TWO_PLAYER_CENTERS } from './layouts.ts';
import type { RulesMode, PlayerCount } from './layouts.ts';
export { TWO_PLAYER_CENTERS } from './layouts.ts';
export type { RulesMode, PlayerCount } from './layouts.ts';
export interface SectorPlacement { id: string; face: Face; center: Axial; rotation: number; kind?: TileKind }
export interface MapState {
  schemaVersion: 1 | 2;
  rulesMode: RulesMode;
  playerCount: PlayerCount;
  sectors: SectorPlacement[];
  mostAsteroids?: boolean;
}
export interface GlobalCell extends Axial { local: Axial; sectorId: string; planet: Planet | null; kind?: TileKind }
export const GENERATOR_VERSION = '2.2.0';
export function getCells(state: MapState): GlobalCell[] {
  return state.sectors.flatMap(s=>getTile(s.id,s.face,s.kind).cells.map(c=>{
    const p=rotate(c,s.rotation);
    return {q:s.center.q+p.q,r:s.center.r+p.r,local:{q:c.q,r:c.r},sectorId:s.id,planet:c.planet,
      ...(s.kind?{kind:s.kind}:{})};
  }));
}
const kindOf=(s: SectorPlacement)=>s.kind??'Main';
export function validateMap(state: MapState): string[] {
  const errors: string[]=[];
  if(![1,2].includes(state.schemaVersion)||!['base','lost-fleet'].includes(state.rulesMode)||![2,3,4].includes(state.playerCount))return ['지원하지 않는 맵 형식 또는 규칙입니다.'];
  if(state.schemaVersion===1&&(state.rulesMode!=='base'||state.playerCount!==2))return ['버전 1은 본판 2인용만 지원합니다.'];
  if(state.mostAsteroids!==undefined&&(typeof state.mostAsteroids!=='boolean'||state.rulesMode!=='lost-fleet'))errors.push('소행성 최종 점수 설정이 올바르지 않습니다.');
  const spec=layout(state.rulesMode,state.playerCount);
  const main=state.sectors.filter(s=>kindOf(s)==='Main'), deep=state.sectors.filter(s=>kindOf(s)==='DeepSpace'), inter=state.sectors.filter(s=>kindOf(s)==='Interspace');
  function checkSet(actual: string[],expected: string[],label: string) {
    if(actual.length!==expected.length||new Set(actual).size!==actual.length||expected.some(x=>!actual.includes(x)))errors.push(`${label} 구성 또는 배치가 올바르지 않습니다.`);
  }
  checkSet(main.map(s=>s.id),spec.ids,'일반 섹터');checkSet(main.map(s=>key(s.center)),spec.main.map(key),'맵 형태');
  checkSet(deep.map(s=>s.id),spec.deep.map((_,i)=>String(11+i)),'Deep Space');
  checkSet(deep.map(s=>`${key(s.center)}:${s.rotation}`),spec.deep.map(s=>`${key(s.center)}:${s.rotation}`),'Deep Space 방향');
  checkSet(inter.map(s=>s.id),state.rulesMode==='lost-fleet'?interspaceIds(state.playerCount):[],'Interspace');
  checkSet(inter.map(s=>key(s.center)),spec.interspace.map(key),'Interspace 위치');
  if(state.rulesMode==='lost-fleet')for(const c of spec.main.slice(0,spec.centralCount)) {
    if(!main.some(s=>key(s.center)===key(c)&&['01','02','03','04'].includes(s.id)))errors.push('중심에는 01~04 섹터를 사용해야 합니다.');
  }
  for(const s of state.sectors) {
    if(!['Main','DeepSpace','Interspace'].includes(kindOf(s)))errors.push('알 수 없는 타일 종류입니다.');
    if(state.schemaVersion===2&&!s.kind)errors.push('버전 2 타일 종류가 없습니다.');
    if(kindOf(s)==='Main'&&s.face!==faceFor(s.id,state.rulesMode,state.playerCount))errors.push(`섹터 ${s.id}의 면이 올바르지 않습니다.`);
    if(!Number.isInteger(s.rotation)||s.rotation<0||s.rotation>=360||s.rotation%60)errors.push('회전은 0~300도의 60도 단위여야 합니다.');
    if(kindOf(s)==='Interspace'&&s.rotation!==0)errors.push('Interspace 방향이 올바르지 않습니다.');
    if(!Number.isInteger(s.center.q)||!Number.isInteger(s.center.r))errors.push('중심 좌표는 정수여야 합니다.');
    try{getTile(s.id,s.face,s.kind);}catch{errors.push(`타일 데이터가 없습니다: ${s.id}/${s.face}`);}
  }
  if(errors.length)return errors;
  const cells=getCells(state), occupied=new Map<string,GlobalCell>();
  for(const c of cells){if(occupied.has(key(c)))errors.push(`중복 좌표: ${key(c)}`);occupied.set(key(c),c);}
  // Printed internal pairs (e.g. sector 10 Transdim, 16b asteroids) are immutable.
  // Enforce the placement restriction on adjacency created BETWEEN tiles.
  for(const c of cells)if(c.planet)for(const d of DIRECTIONS.slice(0,3)) {
    const n=occupied.get(key({q:c.q+d.q,r:c.r+d.r}));
    if(n?.planet===c.planet&&n.sectorId!==c.sectorId)errors.push(`같은 종류 행성 인접: ${key(c)} / ${key(n)}`);
  }
  const ships=inter.filter(s=>getTile(s.id,s.face,'Interspace').ship);
  for(let i=0;i<ships.length;i++)for(let j=i+1;j<ships.length;j++) {
    const d=distance(ships[i].center,ships[j].center);
    if(state.playerCount===2?d!==5:d<=3)errors.push('함선 간 거리가 올바르지 않습니다.');
  }
  if(state.mostAsteroids&&state.playerCount===2&&cells.filter(c=>c.planet==='asteroid').length<6)errors.push('소행성 최종 점수에는 소행성 6개 이상이 필요합니다.');
  return errors;
}
export interface GenerateOptions { rulesMode: RulesMode; playerCount: PlayerCount; seed: string | number; maxAttempts?: number; mostAsteroids?: boolean }
export function seededRandom(seed: string|number): ()=>number {
  let value=2166136261;
  for(const char of `${typeof seed}:${seed}`){value^=char.charCodeAt(0);value=Math.imul(value,16777619);}
  return ()=>{value=(Math.imul(1664525,value)+1013904223)>>>0;return value/4294967296;};
}
function shuffle<T>(items: readonly T[],random:()=>number): T[] {
  const result=[...items];for(let i=result.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}return result;
}
/** Numeric overload retains the milestone-1 API; new callers supply a deterministic seed. */
export function generateMap(options: GenerateOptions | number=5000, legacyRandom:()=>number=Math.random): MapState {
  const legacy=typeof options==='number';
  const o: GenerateOptions=legacy?{rulesMode:'base',playerCount:2,seed:0,maxAttempts:options}:options;
  if(!['base','lost-fleet'].includes(o.rulesMode)||![2,3,4].includes(o.playerCount))throw new Error('지원하지 않는 모드 또는 인원입니다.');
  const max=o.maxAttempts??5000;
  if(!Number.isInteger(max)||max<0||max>100000)throw new Error('시도 횟수는 0~100000 사이 정수여야 합니다.');
  const random=legacy?legacyRandom:seededRandom(o.seed), spec=layout(o.rulesMode,o.playerCount);
  for(let attempt=0;attempt<max;attempt++) {
    let ids=shuffle(spec.ids,random);
    if(spec.centralCount){const central=ids.filter(id=>['01','02','03','04'].includes(id)).slice(0,spec.centralCount);ids=[...central,...ids.filter(id=>!central.includes(id))];}
    const sectors: SectorPlacement[]=ids.map((id,i)=>({id,face:faceFor(id,o.rulesMode,o.playerCount),center:{...spec.main[i]},rotation:Math.floor(random()*6)*60,...(!legacy?{kind:'Main' as const}:{})}));
    const deepIds=shuffle(spec.deep.map((_,i)=>String(11+i)),random);
    const deep=spec.deep.map((slot,i):SectorPlacement=>({id:deepIds[i],kind:'DeepSpace',face:random()<0.5?'a':'b',center:{...slot.center},rotation:slot.rotation}));
    if(o.mostAsteroids&&o.playerCount===2&&deep.length&&deep.reduce((n,s)=>n+getTile(s.id,s.face,s.kind).cells.filter(c=>c.planet==='asteroid').length,2)<6)deep.find(s=>s.id==='16')!.face='b';
    const interIds=o.rulesMode==='lost-fleet'?shuffle(interspaceIds(o.playerCount),random):[];
    const inter=interIds.map((id,i):SectorPlacement=>({id,kind:'Interspace',face:'standard',center:{...spec.interspace[i]},rotation:0}));
    const state:MapState={schemaVersion:legacy?1:2,rulesMode:o.rulesMode,playerCount:o.playerCount,sectors:[...sectors,...deep,...inter],...(o.mostAsteroids!==undefined?{mostAsteroids:o.mostAsteroids}:{})};
    if(!validateMap(state).length)return state;
  }
  throw new Error(`${max.toLocaleString()}회 안에 유효한 배치를 찾지 못했습니다. 현재 맵을 유지합니다.`);
}
export function serializeMap(state: MapState): string {
  const errors=validateMap(state);if(errors.length)throw new Error(errors.join('\n'));
  return JSON.stringify({schemaVersion:state.schemaVersion,rulesMode:state.rulesMode,playerCount:state.playerCount,
    sectors:state.sectors.map(s=>({id:s.id,face:s.face,center:{q:s.center.q,r:s.center.r},rotation:s.rotation,...(s.kind?{kind:s.kind}:{})})),
    ...(state.mostAsteroids!==undefined?{mostAsteroids:state.mostAsteroids}:{})},null,2);
}
export function deserializeMap(json: string): MapState {
  const value:unknown=JSON.parse(json);
  if(!value||typeof value!=='object')throw new Error('잘못된 맵 JSON입니다.');
  const v=value as Record<string,unknown>;
  if(![1,2].includes(Number(v.schemaVersion))||typeof v.schemaVersion!=='number'||!['base','lost-fleet'].includes(String(v.rulesMode))||![2,3,4].includes(Number(v.playerCount))||typeof v.playerCount!=='number'||!Array.isArray(v.sectors))throw new Error('지원하지 않는 맵 JSON입니다.');
  const sectors:SectorPlacement[]=v.sectors.map((s:unknown)=>{
    if(!s||typeof s!=='object')throw new Error('잘못된 타일입니다.');
    const p=s as Record<string,unknown>,c=p.center as Record<string,unknown>|null;
    if(typeof p.id!=='string'||!['standard','solid','outlined','a','b'].includes(String(p.face))||typeof p.rotation!=='number'||!c||typeof c.q!=='number'||typeof c.r!=='number'||(p.kind!==undefined&&!['Main','DeepSpace','Interspace'].includes(String(p.kind))))throw new Error('잘못된 타일 필드입니다.');
    return {id:p.id,face:p.face as Face,rotation:p.rotation,center:{q:c.q,r:c.r},...(p.kind?{kind:p.kind as TileKind}:{})};
  });
  if(v.mostAsteroids!==undefined&&typeof v.mostAsteroids!=='boolean')throw new Error('잘못된 점수 설정입니다.');
  const state:MapState={schemaVersion:v.schemaVersion as 1|2,rulesMode:v.rulesMode as RulesMode,playerCount:v.playerCount as PlayerCount,sectors,...(v.mostAsteroids!==undefined?{mostAsteroids:v.mostAsteroids as boolean}:{})};
  const errors=validateMap(state);if(errors.length)throw new Error(errors.join('\n'));return state;
}
export const BASIC_MAP:MapState={schemaVersion:1,rulesMode:'base',playerCount:2,
  sectors:['03','01','05','06','07','04','02'].map((id,i)=>({id,face:requiredFace(id),center:{...TWO_PLAYER_CENTERS[i]},rotation:0}))};
