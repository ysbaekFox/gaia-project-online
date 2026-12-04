import { seededRandom } from '../map/state.ts';
import type { Planet } from '../map/catalog.ts';
import { faction } from './factions.ts';
import type { Player } from './factions.ts';
// Base p.12 diagram: Terra -> Ice/Oxide 1, Titanium/Volcanic 2, Swamp/Desert 3.
// Clockwise habitat order; this is separate from the setup cube shuffle order.
export const PLANET_WHEEL=['terra','ice','titanium','swamp','desert','volcanic','oxide'] as const;
export type StandardPlanet=typeof PLANET_WHEEL[number];
export interface TerraformingSetup { colorOrder:StandardPlanet[]; expensivePlanets:Record<string,StandardPlanet[]> }
export function createTerraformingSetup(players:readonly Player[],order:readonly string[],first:string,seed:string|number):TerraformingSetup {
  // Preserve existing seeded expansion assignments: cube drawing has no habitat adjacency.
  const colorOrder:StandardPlanet[]=['terra','swamp','titanium','ice','oxide','volcanic','desert'];
  const random=seededRandom(seed);
  for(let i=colorOrder.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[colorOrder[i],colorOrder[j]]=[colorOrder[j],colorOrder[i]];}
  return terraformingFromColorOrder(players,order,first,colorOrder);
}
export function terraformingFromColorOrder(players:readonly Player[],order:readonly string[],first:string,colors:readonly StandardPlanet[]):TerraformingSetup {
  const colorOrder=[...colors];
  const base=players.filter(p=>!faction(p.factionId).expansion).map(p=>faction(p.factionId).planet as StandardPlanet);
  const remaining=colorOrder.filter(c=>!base.includes(c));
  const start=order.indexOf(first),expensivePlanets:Record<string,StandardPlanet[]>={};
  for(const id of [...order.slice(start),...order.slice(0,start)]) {
    const p=players.find(p=>p.id===id)!;
    if(p.factionId==='moweyds'||p.factionId==='tinkeroids')expensivePlanets[id]=[...base,...remaining.splice(0,3-base.length)];
  }
  return {colorOrder,expensivePlanets};
}
export function terraformingSteps(player:Player,planet:Planet,setup:TerraformingSetup):number {
  if(planet==='proto')return 3;
  const to=PLANET_WHEEL.indexOf(planet as StandardPlanet);
  if(to<0)throw new Error('일반 테라포밍 대상이 아닙니다.');
  if(player.factionId==='darkanians')return 1;
  if(player.factionId==='space-giants')return 2;
  if(player.factionId==='moweyds'||player.factionId==='tinkeroids') {
    const expensive=setup.expensivePlanets[player.id];
    if(!expensive||new Set(expensive).size!==3)throw new Error('종족 테라포밍 표가 초기화되지 않았습니다.');
    return expensive.includes(planet as StandardPlanet)?3:1;
  }
  const from=PLANET_WHEEL.indexOf(faction(player.factionId).planet as StandardPlanet),delta=Math.abs(from-to);
  return Math.min(delta,7-delta);
}
export function orePerStep(level:number):number {
  if(!Number.isInteger(level)||level<0||level>5)throw new Error('테라포밍 연구 레벨이 잘못되었습니다.');
  return level<2?3:level===2?2:1;
}
export function navigationRange(level:number):number {
  if(!Number.isInteger(level)||level<0||level>5)throw new Error('항법 연구 레벨이 잘못되었습니다.');
  return [1,1,2,2,3,4][level];
}
