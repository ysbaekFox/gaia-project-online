import {createRoom,startRoom,actingPlayer,applyRoomCommand} from '../src/multiplayer/room.ts';
import {pinAiProfile} from '../server/ai-profile.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {chooseSearchDecision,defaultSearch} from '../src/ai/search.ts';
import {applyAiDecision,aiSeatToAct,aiMatchExport} from '../src/multiplayer/ai-room.ts';
import {BASELINE_VERSION} from '../src/ai/types.ts';
import {startFixedRoom} from '../server/fixed-setup.ts';
import type {FixedSetup} from '../server/fixed-setup.ts';
import {startHumanPractice} from '../server/human-games.ts';
/** Synthetic test driver. These records are never added to the user's examples. */
export async function exampleGame(seed:string,human=true,fixed?:FixedSetup){
 const baseline={policyVersion:BASELINE_VERSION,maxCandidates:30,timeoutMs:15000};
 const search={policyVersion:'mcts-retrieval-v1',maxCandidates:8,timeoutMs:15000,search:{...defaultSearch(),iterations:1,depth:1,rollout:0,branching:3,encoderVersion:'structured-state-v2',valueVersion:'win-score-economy-v1',economyWeight:1,strategyVersion:'expert-strategy-v2',valueModelVersion:'a'.repeat(64),policyEncoderVersion:'structured-action-v2',policyMode:'win-policy-v1'}};
 let room=pinAiProfile(createRoom(seed,'private-test-name','credential',fixed?.initialState.map.rulesMode??'base',fixed?.initialState.players.length as 2|3|4??2,false,human?'opponents':'self-play','p1'),human?baseline:search);
 room=pinAiProfile(fixed?(human?startHumanPractice(room,'credential',0,seed,fixed):startFixedRoom(room,fixed)):startRoom(room,'credential',0,seed));
 for(let n=0;room.game!.round.phase!=='ended';n++){
  if(n>=1000)throw new Error('test game exceeded limit');
  const id=actingPlayer(room.game!);
  if(human&&id==='p1'){const d=chooseAiDecision(room.game!,{...baseline,seed:`${seed}:human`});room=applyRoomCommand(room,'credential',room.revision,d.command);}
  else {const seat=aiSeatToAct(room)!;const d=human?chooseAiDecision(room.game!,seat.ai!):await chooseSearchDecision(room.game!,seat.ai!,undefined,async(s,actions)=>({values:s.players.map(p=>p.resources.vp+20),wins:s.players.map(()=>.5),returns:s.players.map(()=>0),device:'test',...(actions?{policy:actions.map(()=>0)}:{})}));room=applyAiDecision(room,room.revision,d);}
 }
 return {room,exported:aiMatchExport(room)};
}
