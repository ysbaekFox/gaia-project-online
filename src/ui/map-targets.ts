import type { GameState } from '../game/setup.ts';
import type { LegalBuildMine } from '../game/build-mine.ts';
import type { MainAction } from '../game/main-actions.ts';
import type { Axial } from '../map/hex.ts';
import { key } from '../map/hex.ts';
import { currentStep,legalInitialCells } from '../game/setup.ts';
/** Highlight one action context; never merge unrelated main actions into a range overlay. */
export function mapTargets(game:GameState,builds:readonly LegalBuildMine[],actions:readonly MainAction[],editingFederation=false):{normal:Axial[];extended:Axial[]} {
 if(editingFederation)return {normal:[],extended:[]};
 if(currentStep(game))return {normal:legalInitialCells(game),extended:[]};
 if(game.main.pending.length){
  const positions=actions.flatMap(a=>'position' in a&&a.position?[a.position]:'ship' in a&&a.ship?game.map.sectors.filter(s=>s.id===a.ship).map(s=>s.center):[]);
  return {normal:[...new Map(positions.map(c=>[key(c),{q:c.q,r:c.r}])).values()],extended:[]};
 }
 if(game.round.phase!=='action'||game.main.postAction||game.action.pendingPower.length)return {normal:[],extended:[]};
 return {normal:builds.filter(a=>a.cost.range.qic===0).map(a=>a.position),extended:builds.filter(a=>a.cost.range.qic>0).map(a=>a.position)};
}
