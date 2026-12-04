import { startingEconomy } from './resources.ts';
import type { Economy } from './resources.ts';
import type { Planet } from '../map/catalog.ts';
import type { RulesMode, PlayerCount } from '../map/state.ts';
import { seededRandom } from '../map/state.ts';
export type StructureType = 'mine' | 'planetaryInstitute' | 'tradingStation' | 'researchLab' | 'academy';
export const STRUCTURE_NAMES: Record<StructureType,string>={mine:'광산',planetaryInstitute:'행성 의회',tradingStation:'교역소',researchLab:'연구소',academy:'학원'};
// Base pp.19–21; Lost Fleet pp.7–8,13,16. Each boardId is ONE physical double-sided board.
export const FACTIONS = [
  {id:'terrans',name:'테란',boardId:'terra',planet:'terra',color:'#56a8ff',expansion:false},
  {id:'lantids',name:'란티다',boardId:'terra',planet:'terra',color:'#56a8ff',expansion:false},
  {id:'xenos',name:'제노스',boardId:'desert',planet:'desert',color:'#f6d34f',expansion:false},
  {id:'gleens',name:'글린',boardId:'desert',planet:'desert',color:'#f6d34f',expansion:false},
  {id:'taklons',name:'타클론',boardId:'swamp',planet:'swamp',color:'#c99b77',expansion:false},
  {id:'ambas',name:'앰바스',boardId:'swamp',planet:'swamp',color:'#c99b77',expansion:false},
  {id:'hadsch-hallas',name:'하드쉬 할라',boardId:'oxide',planet:'oxide',color:'#fa7d80',expansion:false},
  {id:'ivits',name:'하이브',boardId:'oxide',planet:'oxide',color:'#fa7d80',expansion:false},
  {id:'geodens',name:'기오덴',boardId:'volcanic',planet:'volcanic',color:'#ffaa60',expansion:false},
  {id:'bal-taks',name:'발타크',boardId:'volcanic',planet:'volcanic',color:'#ffaa60',expansion:false},
  {id:'firaks',name:'파이락',boardId:'titanium',planet:'titanium',color:'#abb9cc',expansion:false},
  {id:'bescods',name:'매드안드로이드',boardId:'titanium',planet:'titanium',color:'#abb9cc',expansion:false},
  {id:'nevlas',name:'네블라',boardId:'ice',planet:'ice',color:'#edf2ff',expansion:false},
  {id:'itars',name:'아이타',boardId:'ice',planet:'ice',color:'#edf2ff',expansion:false},
  {id:'moweyds',name:'모웨이드',boardId:'proto',planet:'proto',color:'#5bded4',expansion:true},
  {id:'space-giants',name:'스페이스 자이언트',boardId:'proto',planet:'proto',color:'#5bded4',expansion:true},
  {id:'darkanians',name:'다카니안',boardId:'asteroid',planet:'asteroid',color:'#f4a1d6',expansion:true},
  {id:'tinkeroids',name:'팅커로이드',boardId:'asteroid',planet:'asteroid',color:'#f4a1d6',expansion:true},
] as const satisfies readonly {id:string;name:string;boardId:string;planet:Planet;color:string;expansion:boolean}[];
export type FactionId = typeof FACTIONS[number]['id'];
export function faction(id: FactionId) {
  const value=FACTIONS.find(f=>f.id===id);
  if(!value)throw new Error(`알 수 없는 종족: ${id}`);
  return value;
}
export interface Player extends Economy { id:string; number:number; factionId:FactionId; color:string; supply:Record<StructureType,number> }
export function createPlayers(ids: readonly FactionId[]): Player[] {
  return ids.map((id,i)=>({id:`p${i+1}`,number:i+1,factionId:id,color:faction(id).color,...startingEconomy(id),supply:{mine:8,planetaryInstitute:1,tradingStation:4,researchLab:3,academy:2}}));
}
export function validateAssignments(mode: RulesMode, players: readonly Player[]): void {
  if(!['base','lost-fleet'].includes(mode)||![2,3,4].includes(players.length))throw new Error('지원하지 않는 게임 설정입니다.');
  const boards=new Set<string>(),ids=new Set<string>();
  for(const p of players) {
    const f=faction(p.factionId);
    if(ids.has(p.id)||boards.has(f.boardId))throw new Error('플레이어 또는 양면 종족판이 중복되었습니다.');
    if(mode==='base'&&f.expansion)throw new Error('본판에서는 확장 종족을 사용할 수 없습니다.');
    ids.add(p.id);boards.add(f.boardId);
  }
}
export function assignFactions(mode: RulesMode, count: PlayerCount, seed: string|number): Player[] {
  if(!['base','lost-fleet'].includes(mode)||![2,3,4].includes(count))throw new Error('지원하지 않는 게임 설정입니다.');
  const candidates=FACTIONS.filter(f=>mode==='lost-fleet'||!f.expansion);
  const boards=[...new Set(candidates.map(f=>f.boardId))],random=seededRandom(seed);
  for(let i=boards.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[boards[i],boards[j]]=[boards[j],boards[i]];}
  const chosen=boards.slice(0,count).map(board=>{const sides=candidates.filter(f=>f.boardId===board);return sides[Math.floor(random()*sides.length)].id;});
  return createPlayers(chosen);
}
