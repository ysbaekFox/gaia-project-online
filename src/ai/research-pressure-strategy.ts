/** V6: losing a tile race does not erase the independent value of research/buildings.
 * No automatic bluff/pressure reward: opponents may ignore the threat. Their actual
 * payment, green-token use and covered income are evaluated by engine continuations. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {navigationAdvice,navigationHint} from './navigation-strategy.ts';
import {technologyRaceAdjustment} from './technology-race-strategy.ts';
import {planningEstimate} from './planning-strategy.ts';

/** Evaluation-only view. Never execute this or write it into a game/trajectory.
 * Strip the speculative destination premium, not the track's income/rewards/costs. */
function withoutDestination(s:GameState,a:RecordedAction):GameState{
 const track=a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH'?a.track:
  a.type==='CHOOSE_TECH'?s.main.technologySlots.find(t=>t.id===a.id&&!t.advanced)?.track:undefined;
 if(!track)return s;
 return {...s,main:{...s.main,technologySlots:s.main.technologySlots.map(t=>t.advanced&&t.track===track?{...t,remaining:0}:t)}};
}
export function researchPressureHint(s:GameState,id:string,a:RecordedAction){
 const race=technologyRaceAdjustment(s,id,a);
 return race>=0?navigationHint(s,id,a)+race:navigationHint(withoutDestination(s,a),id,a);
}
export function researchPressureAdvice(s:GameState,id:string,a:RecordedAction,next:GameState,before=planningEstimate(s,id),after=planningEstimate(next,id)){
 const base=navigationAdvice(s,id,a,next,before,after),race=technologyRaceAdjustment(s,id,a);
 if(race>=0)return race?{...base,score:base.score+race,reasons:{...base.reasons,technologyRace:race}}:base;
 // Keep real before/after values: the acquisition opportunity may be lost, but
 // ore/credits/knowledge/power income and research VP remain with this player.
 const intrinsic=navigationAdvice(withoutDestination(s,a),id,a,withoutDestination(next,a),before,after);
 return {...intrinsic,reasons:{...intrinsic.reasons,technologyRace:0}};
}
