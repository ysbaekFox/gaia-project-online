import {TECH_NAMES} from '../game/main-state.ts';
import {TECH_TIMING} from '../game/technology-timing.ts';
import {technologyFile} from '../game/technology-assets.ts';
import type {RulesMode} from '../map/state.ts';
import type {HistoryEntry} from '../game/history.ts';
/** Keep stored labels unchanged so existing replay fingerprints remain valid. */
export const visibleHistoryLabel=(label:string)=>label.replace(/ · 후속 선택 대기/g,'');
export function lastResourceExchange(history:readonly HistoryEntry[],playerId:string){
 return [...history].reverse().find(e=>e.playerId===playerId&&e.type==='FREE_ACTION'&&e.changes.some(c=>c.playerId===playerId&&(['ore','credits','knowledge','qic'] as const).some(k=>(c.resources[k]??0)!==0)));
}
export const MAIN_HISTORY_ACTIONS=new Set(['BUILD_MINE','UPGRADE','GAIA_PROJECT','RESEARCH','PUBLIC_ACTION','SPECIAL_ACTION','FORM_FEDERATION','PASS','EXPLORE','ARTIFACT']);
export const SPECIAL_TECH=new Set(Object.keys(TECH_TIMING).filter(id=>TECH_TIMING[id]==='special'));
export type OwnedTile={id:string;covered:boolean;covers?:string};
type Tile=OwnedTile;
export function technologyGroups(tiles:Tile[],mode:RulesMode){
 const groups:{stack:Tile[];income:Tile[];passive:Tile[];special:Tile[];covered:Tile[]}={stack:[],income:[],passive:[],special:[],covered:[]};
 for(const tile of tiles){
  const timing=TECH_TIMING[tile.id];
  // Paired covered tiles are rendered underneath their advanced tile by the caller.
  // An unpaired legacy tile must not be relabelled as an immediate effect.
  if(tile.covered)groups.covered.push(tile);
  else if(timing==='instant')groups.stack.push(tile);
  else if(SPECIAL_TECH.has(tile.id))groups.special.push(tile);
  else if(timing==='income')groups.income.push(tile);
  else groups.passive.push(tile);
 }
 const layer=(t:Tile)=>t.covered?0:technologyFile(t.id,mode)?.startsWith('advanced_')?2:1;
 groups.stack.sort((a,b)=>layer(a)-layer(b));
 return groups;
}

/** Older saves record cover choices in history labels; never guess ambiguous pairs. */
export function technologyPairs(tiles:Tile[],mode:RulesMode,history:{type:string;label:string}[]=[]){
 const pairs=new Map<string,Tile>(),taken=new Set<string>();
 for(const tile of tiles.filter(t=>!t.covered&&technologyFile(t.id,mode)?.startsWith('advanced_'))){
  const recorded=history.find(e=>e.type==='CHOOSE_TECH'&&e.label.startsWith(`${TECH_NAMES[tile.id]} (덮기: `));
  const base=tiles.find(t=>t.covered&&!taken.has(t.id)&&(tile.covers?t.id===tile.covers:recorded?.label.includes(`(덮기: ${TECH_NAMES[t.id]})`)));
  if(base){pairs.set(tile.id,base);taken.add(base.id);}
 }
 const remaining=tiles.filter(t=>t.covered&&!taken.has(t.id));
 const advanced=tiles.filter(t=>!t.covered&&!pairs.has(t.id)&&technologyFile(t.id,mode)?.startsWith('advanced_'));
 if(remaining.length===1&&advanced.length===1)pairs.set(advanced[0].id,remaining[0]);
 return pairs;
}
