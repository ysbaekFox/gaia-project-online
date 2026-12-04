import {PLANET_NAMES} from '../map/catalog.ts';
import type {Planet} from '../map/catalog.ts';
import type {GlobalCell} from '../map/state.ts';
const SHIP_NAMES:Record<string,string>={rebellion:'리벨리온',eclipse:'이클립스',tfmars:'T F 마스',twilight:'트와일라잇'};
export function cellLabel(cell:Pick<GlobalCell,'sectorId'|'kind'|'planet'>,planet:Planet|'lost'|null|undefined=cell.planet):string{
 if(planet==='lost')return '잃어버린 행성';
 if(planet)return PLANET_NAMES[planet];
 if(cell.kind==='Interspace'&&SHIP_NAMES[cell.sectorId])return `함선 · ${SHIP_NAMES[cell.sectorId]}`;
 return '빈 우주';
}
