import { LOCAL_CELLS, key } from './hex.ts';
import type { Axial } from './hex.ts';
export type Planet = 'terra' | 'desert' | 'swamp' | 'oxide' | 'volcanic' | 'titanium' | 'ice' | 'gaia' | 'transdim' | 'asteroid' | 'proto';
export type Face = 'standard' | 'solid' | 'outlined' | 'a' | 'b';
export type TileKind = 'Main' | 'DeepSpace' | 'Interspace';
export interface Cell extends Axial { planet: Planet | null }
export interface SectorDefinition { id: string; face: Face; kind: 'Main'; file: string; cells: readonly Cell[] }
type Mark = [number, number, Planet];
const blue: Planet = 'terra', yellow: Planet = 'desert', brown: Planet = 'swamp', red: Planet = 'oxide';
const orange: Planet = 'volcanic', gray: Planet = 'titanium', white: Planet = 'ice', green: Planet = 'gaia', purple: Planet = 'transdim';
const five: Mark[] = [[0,-2,white],[-1,0,green],[2,-2,purple],[2,-1,red],[-1,2,orange]];
const six: Mark[] = [[1,-2,purple],[1,-1,blue],[0,1,green],[1,1,purple],[2,0,yellow]];
function sector(id: string, face: Face, suffix: string, marks: Mark[]): SectorDefinition {
  const planets = new Map(marks.map(([q,r,p]) => [key({q,r}),p]));
  return { id, face, kind: 'Main', file: `main_tiles/map_tile_${id}${suffix}.png`,
    cells: LOCAL_CELLS.map(c => ({ ...c, planet: planets.get(key(c)) ?? null })) };
}
// Transcribed from the actual 650 × 705 PNGs; coordinates before rotation.
export const SECTORS: readonly SectorDefinition[] = [
  sector('01','standard','',[[-2,1,yellow],[-1,0,brown],[1,-1,blue],[2,-1,purple],[1,1,orange],[0,2,red]]),
  sector('02','standard','',[[-1,-1,orange],[0,-2,gray],[1,-1,white],[2,-1,yellow],[-1,1,brown],[-1,2,red],[1,1,purple]]),
  sector('03','standard','',[[0,-2,purple],[-1,0,green],[1,0,white],[2,-1,gray],[-1,2,blue],[0,2,yellow]]),
  sector('04','standard','',[[0,-2,gray],[0,-1,red],[-2,1,white],[-1,1,orange],[1,0,brown],[2,0,blue]]),
  sector('05','solid','a',[...five,[0,2,yellow]]), sector('05','outlined','b',five),
  sector('06','solid','a',[...six,[-1,0,brown]]), sector('06','outlined','b',six),
  sector('07','solid','a',[[-2,0,purple],[0,-1,red],[1,-2,brown],[-1,1,green],[1,0,green],[0,2,gray]]),
  sector('07','outlined','b',[[-2,0,purple],[0,-1,green],[-1,1,green],[1,0,brown],[0,2,gray]]),
  sector('08','standard','',[[0,-2,blue],[0,-1,white],[2,-2,purple],[-1,1,orange],[1,0,gray],[-1,2,purple]]),
  sector('09','standard','',[[-1,-1,orange],[1,-2,purple],[2,-2,white],[-1,1,gray],[-2,2,brown],[1,0,green]]),
  sector('10','standard','',[[1,-2,purple],[2,-2,purple],[-1,0,yellow],[1,0,green],[-2,2,blue],[-1,2,red]]),
];
export const REQUIRED_IDS = ['01','02','03','04','05','06','07'] as const;
export const requiredFace = (id: string): Face => ['05','06','07'].includes(id) ? 'outlined' : 'standard';
export function getSector(id: string, face: Face): SectorDefinition {
  const found = SECTORS.find(s => s.id === id && s.face === face);
  if (!found) throw new Error(`알 수 없는 섹터 또는 면: ${id}/${face}`);
  return found;
}
export const EXPANSION_ASSETS = [
  ...Array.from({length:8}, (_,i) => i+11).flatMap(id => ['a','b'].map(face => ({
    kind: 'DeepSpace' as const, id: String(id), face, file: `deep_sector_tiles/map_deep_${id}${face}.png`,
  }))),
  ...['asteroid_1','asteroid_2','asteroid_3','asteroid_4','empty','eclipse','proto','rebellion','tfmars','twilight'].map(id => ({
    kind: 'Interspace' as const, id, file: `interface_tiles/map_interspace_${id}.png`,
  })),
];
export const PLANET_NAMES: Record<Planet,string> = { terra:'테라', desert:'사막', swamp:'늪', oxide:'산화물', volcanic:'화산', titanium:'티타늄', ice:'얼음', gaia:'가이아', transdim:'차원 변형', asteroid:'소행성', proto:'원시 행성' };

export interface TileDefinition {
  id: string; face: Face; kind: TileKind; file: string; cells: readonly Cell[];
  ship?: boolean;
}
// Deep Space PNG: left cell (0,0), upper-right (1,-1), lower-right (1,0).
const deepPlanets: Record<string, [Planet|null,Planet|null,Planet|null]> = {
  '11a':['proto','asteroid',null], '11b':[null,'asteroid',null],
  '12a':['transdim','proto',null], '12b':['asteroid',null,null],
  '13a':['transdim',null,'asteroid'], '13b':[null,null,'asteroid'],
  '14a':['proto',null,'asteroid'], '14b':[null,null,'asteroid'],
  '15a':['proto',null,null], '15b':['proto',null,'asteroid'],
  '16a':[null,null,'proto'], '16b':['asteroid',null,'asteroid'],
  '17a':['transdim',null,null], '17b':[null,'asteroid',null],
  '18a':['proto',null,null], '18b':[null,'asteroid',null],
};
export function getTile(id: string, face: Face, kind: TileKind = 'Main'): TileDefinition {
  if(kind==='Main')return getSector(id,face);
  if(kind==='DeepSpace') {
    const p=deepPlanets[id+face];
    if(!p)throw new Error(`알 수 없는 Deep Space 타일: ${id}/${face}`);
    return {id,face,kind,file:`deep_sector_tiles/map_deep_${id}${face}.png`,
      cells:[{q:0,r:0,planet:p[0]},{q:1,r:-1,planet:p[1]},{q:1,r:0,planet:p[2]}]};
  }
  if(face!=='standard'||!['twilight','tfmars','eclipse','rebellion','proto','empty','asteroid_1','asteroid_2','asteroid_3','asteroid_4'].includes(id))throw new Error(`알 수 없는 Interspace 타일: ${id}/${face}`);
  return {id,face,kind,file:`interface_tiles/map_interspace_${id}.png`,
    ship:['twilight','tfmars','eclipse','rebellion'].includes(id),
    cells:[{q:0,r:0,planet:id==='proto'?'proto':id.startsWith('asteroid_')?'asteroid':null}]};
}
