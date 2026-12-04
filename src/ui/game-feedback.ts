import type {GameState} from '../game/setup.ts';
import type {Resources,Research} from '../game/resources.ts';
import {actingPlayer} from '../multiplayer/room.ts';
import {actionSound} from './sound.ts';
import type {SoundKind} from './sound.ts';
export type FeedbackSound=SoundKind;
export function gameFeedback(before:GameState|null,after:GameState|null){
 if(!before||!after)return null;
 const old=before.history??[],history=after.history??[];
 // Initial load, repeated polls, old snapshots and unrelated games must remain silent.
 if(history.length<=old.length||JSON.stringify(before.map)!==JSON.stringify(after.map))return null;
 if(old.length&&JSON.stringify(old.at(-1))!==JSON.stringify(history[old.length-1]))return null;
 const entries=history.slice(old.length),meaningful=entries.filter(e=>e.type!=='END_TURN');
 const stamp=(g:GameState)=>`${actingPlayer(g)}:${g.action.turn}:${g.round.number}:${g.round.phase}:${g.placement.index}`;
 const turnPlayer=after.round.phase!=='ended'&&stamp(before)!==stamp(after)?actingPlayer(after):null;
 const resources:{playerId:string;resource:keyof Resources;delta:number}[]=[],research:{playerId:string;track:keyof Research}[]=[],power:{playerId:string;zone:string}[]=[];
 for(const p of after.players){const prior=before.players.find(x=>x.id===p.id);if(!prior)continue;
  for(const key of Object.keys(p.resources) as (keyof Resources)[]){const delta=p.resources[key]-prior.resources[key];if(delta)resources.push({playerId:p.id,resource:key,delta});}
  for(const track of Object.keys(p.research) as (keyof Research)[])if(prior.research[track]!==p.research[track])research.push({playerId:p.id,track});
  for(const zone of [0,1,2,'gaia'] as const){
   const oldCount=zone==='gaia'?prior.gaiaPower:prior.power.bowls[zone],count=zone==='gaia'?p.gaiaPower:p.power.bowls[zone];
   if(oldCount!==count||(prior.power.brainstone===zone)!==(p.power.brainstone===zone))power.push({playerId:p.id,zone:zone==='gaia'?'가이아':['I','II','III'][zone]});
  }
 }
 const positions=[...new Map(entries.flatMap(e=>e.position?[[`${e.position.q},${e.position.r}`,e.position] as const]:[])).values()];
 const covers=after.main.used.filter(id=>!before.main.used.includes(id));
 const sound:FeedbackSound=after.round.phase==='ended'?'end':after.round.number!==before.round.number?'round':!before.round.incomeApplied&&after.round.incomeApplied?'income':covers.length?'cover':actionSound(meaningful.at(-1)?.type??entries.at(-1)!.type);
 return {covers,turnPlayer,resources,research,power,positions,sound,actors:[...new Set(meaningful.map(e=>e.playerId))]};
}
