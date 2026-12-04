import type {GameState} from '../src/game/setup.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {colonyCounts} from '../src/game/effects.ts';
import {PUBLIC_SPACES} from '../src/game/main-actions.ts';
/** Compare a playable checkpoint with its actual engine-scored ending, without mutating it. */
export function economicReport(state:GameState){
 const pass=getLegalGameActions(state).find(a=>a.type==='PASS');
 if(!pass)throw new Error('Expected a last-pass checkpoint');
 const ended=executeGameAction(state,pass);
 if(ended.round.phase!=='ended')throw new Error('Other players have not finished round six');
 const publicActions=PUBLIC_SPACES.map(space=>({id:space.id,rounds:state.history.filter(h=>h.type==='PUBLIC_ACTION'&&(h.label===space.name||h.label.startsWith(space.name+' · 후속 선택'))).map(h=>h.round)})).filter(x=>x.rounds.length);
 const players=state.players.map(p=>{
  const researchPoints=Object.values(p.research).reduce((sum,level)=>sum+Math.max(0,level-2)*4,0);
  const resourcePoints=Math.floor((p.resources.ore+p.resources.credits+p.resources.knowledge)/3);
  return {id:p.id,faction:p.factionId,checkpointVP:p.resources.vp,finalVP:ended.players.find(x=>x.id===p.id)!.resources.vp,research:{...p.research},researchPoints,resourcePoints,objectivePoints:ended.main.finalScores[p.id]-researchPoints-resourcePoints,ships:[...state.main.explored[p.id]],gaiaColonies:colonyCounts(state,p.id).gaia,technologies:state.main.technologies[p.id].length};
 });
 const ranked=players.map(p=>p.finalVP).sort((a,b)=>b-a),benchmark=[200,180,150,150];
 return {players,publicActions,ranked,benchmark,meetsScoreBenchmark:ranked.every((score,i)=>score>=benchmark[i]),roundOneRebellionTech:publicActions.some(a=>a.id==='rebellion-tech'&&a.rounds.includes(1)),allThreeShips:players.every(p=>p.ships.length===3),gaiaProjects:state.history.filter(h=>h.type==='GAIA_PROJECT').length,gaiaConversions:state.planetOverrides.filter(p=>p.planet==='gaia').length};
}
