import type { FactionId } from './factions.ts';
import type { RulesMode } from '../map/state.ts';

export interface Resources { credits:number; ore:number; knowledge:number; qic:number; vp:number }
export interface Research { terraforming:number; navigation:number; artificialIntelligence:number; gaiaProject:number; economy:number; science:number }
export interface Power { bowls:[number,number,number]; brainstone:0|1|2|'gaia'|null }
export interface Economy {
  resources:Resources; research:Research; power:Power; gaiaPower:number;
  gaiaformers:{available:number; discarded:number};
}
// Printed starting tracks, BEFORE income. Base pp.6,20–22; Lost Fleet pp.7–8,13.
// User-confirmed board values and first income: docs/rules/factions/*.md.
// [ore, credits, knowledge, printed QIC, bowl I, bowl II, starting research]
const START:Record<FactionId,readonly [number,number,number,number,number,number,keyof Research|null]>={
  terrans:[4,15,3,1,4,4,'gaiaProject'], lantids:[4,13,3,1,4,0,null],
  xenos:[4,15,3,1,2,4,'artificialIntelligence'], gleens:[4,15,3,0,2,4,'navigation'],
  taklons:[4,15,3,1,2,4,null], ambas:[4,15,3,1,2,4,'navigation'],
  'hadsch-hallas':[4,15,3,1,2,4,'economy'], ivits:[4,15,3,1,2,4,null],
  geodens:[4,15,3,1,2,4,'terraforming'], 'bal-taks':[4,15,3,0,2,2,'gaiaProject'],
  firaks:[3,15,2,1,2,4,null], bescods:[4,15,1,1,2,4,null],
  nevlas:[4,15,2,1,2,4,'science'], itars:[5,15,3,1,4,4,null],
  moweyds:[6,15,5,2,4,4,'gaiaProject'], 'space-giants':[6,15,3,1,4,4,'navigation'],
  darkanians:[7,15,3,1,4,2,'navigation'], tinkeroids:[4,15,2,1,4,2,'science'],
};
export function startingEconomy(id:FactionId,mode:RulesMode='base'):Economy {
  const [ore,credits,knowledge,qic,i,ii,track]=START[id];
  const research:Research={terraforming:0,navigation:0,artificialIntelligence:0,gaiaProject:0,economy:0,science:0};
  if(track)research[track]=1;
  if(id==='darkanians')research.economy=1;
  const resources={ore,credits,knowledge,qic,vp:10};
  if(research.terraforming)resources.ore+=2;
  if(research.artificialIntelligence)resources.qic++;
  if(research.navigation){if(id==='gleens')resources.ore++;else resources.qic++;}
  if(mode==='lost-fleet'&&id==='bescods')resources.knowledge=3;
  return {resources,research,gaiaPower:0,power:{bowls:[i,mode==='lost-fleet'&&id==='ivits'?2:ii,0],brainstone:id==='taklons'?0:null},gaiaformers:{available:research.gaiaProject?1:0,discarded:0}};
}
