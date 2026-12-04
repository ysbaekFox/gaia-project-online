/** Conditional setup choices, not owned boosters or invented starting buildings. */
import type {GameState} from '../game/setup.ts';
import {developmentBoosterPreference} from './early-development-strategy.ts';
const cache=new WeakMap<GameState,Map<string,SetupBoosterChoice>>();
export interface SetupBoosterChoice {value:number;guaranteedValue:number;firstPick:boolean;earlierPicks:number;options:{id:string;value:number}[]}
export function setupBoosterChoice(s:GameState,id:string):SetupBoosterChoice {
 let m=cache.get(s);if(!m){m=new Map();cache.set(s,m);}const hit=m.get(id);if(hit)return hit;
 const empty:SetupBoosterChoice={value:0,guaranteedValue:0,firstPick:false,earlierPicks:0,options:[]};
 if(s.round.number!==1||!['initial-placement','booster-selection'].includes(s.round.phase)||s.round.selectedBoosters[id]||!s.structures.some(x=>x.ownerId===id)){m.set(id,empty);return empty;}
 const index=s.round.boosterOrder.indexOf(id);if(index<0)return empty;
 const earlierPicks=s.round.boosterOrder.slice(0,index).filter(p=>!s.round.selectedBoosters[p]).length;
 // Quote scheduled income from ONLY already placed structures. No extra mine,
 // research, power charge, or opponent action is granted by this forecast view.
 const view:GameState={...s,history:[],placement:{...s.placement,status:'complete'},round:{...s.round,phase:'booster-selection'}};
 const options=s.round.availableBoosters.map(tile=>({id:tile,value:developmentBoosterPreference(view,id,tile)})).sort((a,b)=>b.value-a.value||a.id.localeCompare(b.id));
 // At most k preceding players remove k tiles: the (k+1)th best is a floor,
 // not a claim that any particular booster survives. First pick owns the choice.
 const guaranteedValue=options[Math.min(earlierPicks,options.length-1)]?.value??0;
 const result={value:guaranteedValue,guaranteedValue,firstPick:earlierPicks===0,earlierPicks,options};m.set(id,result);return result;
}
export const setupBoosterDelta=(before:GameState,id:string,after:GameState)=>setupBoosterChoice(after,id).value-setupBoosterChoice(before,id).value;
