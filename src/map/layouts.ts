import { DIRECTIONS, LOCAL_CELLS, key, rotate } from './hex.ts';
import type { Axial } from './hex.ts';
export type RulesMode = 'base' | 'lost-fleet';
export type PlayerCount = 2 | 3 | 4;
const points = (pairs: number[][]): Axial[] => pairs.map(([q,r])=>({q,r}));
export const TWO_PLAYER_CENTERS = points([[0,0],[-2,-3],[3,-5],[5,-2],[2,3],[-3,5],[-5,2]]);
// Base p.4: three left-hand sectors extend the two-player footprint.
export const BASE_LARGE_CENTERS = [...TWO_PLAYER_CENTERS,...points([[-7,-1],[-10,4],[-8,7]])];
// Lost Fleet pp.4–5: choose the right-shifted layout; its mirror is not another mode.
const FLEET_RING = points([[0,0],[5,-1],[1,4],[-4,5],[-5,1],[-1,-4],[4,-5]]);
export interface DeepSlot { center: Axial; rotation: number }
export interface Layout { main: Axial[]; interspace: Axial[]; deep: DeepSlot[]; ids: string[]; centralCount: number }
export function layout(mode: RulesMode, players: PlayerCount): Layout {
  const ids=Array.from({length:players===2?7:10},(_,i)=>String(i+1).padStart(2,'0'))
    .filter(id=>!(mode==='lost-fleet'&&players===3&&id==='08'));
  if(mode==='base')return {main:players===2?TWO_PLAYER_CENTERS:BASE_LARGE_CENTERS,interspace:[],deep:[],ids,centralCount:0};
  const main=[...FLEET_RING,...(players>=3?points([[9,-6],[6,3]]):[]),...(players===4?points([[10,-2]]):[])];
  const occupied=new Set(main.flatMap(c=>LOCAL_CELLS.map(p=>key({q:c.q+p.q,r:c.r+p.r}))));
  const interspace: Axial[]=[], deep: DeepSlot[]=[];
  // A hole has six occupied neighbors; the inward cell of an edge pocket has four.
  for(let q=-12;q<=14;q++)for(let r=-12;r<=12;r++) {
    if(occupied.has(key({q,r})))continue;
    const empty=DIRECTIONS.filter(d=>!occupied.has(key({q:q+d.q,r:r+d.r})));
    if(!empty.length)interspace.push({q,r});
    if(empty.length===2) {
      const match=[0,60,120,180,240,300].find(angle=>[rotate({q:1,r:-1},angle),rotate({q:1,r:0},angle)].every(p=>empty.some(d=>key(d)===key(p))));
      if(match!==undefined)deep.push({center:{q,r},rotation:match});
    }
  }
  return {main,interspace,deep,ids,centralCount:players===4?2:1};
}
export function interspaceIds(players: PlayerCount): string[] {
  return ['twilight','tfmars','eclipse',...(players>=3?['rebellion']:[]),'proto','asteroid_1','asteroid_2',
    ...(players>=3?['empty']:[]),...(players===4?['asteroid_3','asteroid_4']:[])];
}
export function faceFor(id: string, mode: RulesMode, players: PlayerCount) {
  return ['05','06','07'].includes(id)?(players===2||(mode==='lost-fleet'&&players===3)?'outlined':'solid'):'standard';
}
export const distance=(a: Axial,b: Axial)=>Math.max(Math.abs(a.q-b.q),Math.abs(a.r-b.r),Math.abs(a.q+a.r-b.q-b.r));
