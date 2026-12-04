import type { GameState } from './setup.ts';
import { getCells,validateMap } from '../map/state.ts';
import { roundScoringPool,finalScoringPool } from './scoring-tiles.ts';
/** Validate the selected objectives and board together before committing a new setup. */
export function validateScoringSetup(state:GameState):string[] {
 const errors=validateMap(state.map),mode=state.map.rulesMode;
 for(const [label,ids,pool,count] of [
  ['라운드',state.main.roundScoring,roundScoringPool(mode),6],
  ['최종',state.main.finalScoring,finalScoringPool(mode),2],
 ] as const){
  if(ids.length!==count||new Set(ids).size!==count||ids.some(id=>!pool.includes(id)))errors.push(`${label} 점수 타일 구성이 올바르지 않습니다.`);
 }
 if(mode==='lost-fleet'&&state.players.length===2&&state.main.finalScoring.includes('asteroid')) {
  if(!state.map.mostAsteroids||getCells(state.map).filter(c=>c.planet==='asteroid').length<6)errors.push('소행성 목표는 소행성 6개 이상인 2인 확장 맵이 필요합니다.');
 }
 return errors;
}
