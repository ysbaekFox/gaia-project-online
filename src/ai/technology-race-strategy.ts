/** V5 adds bounded competitive acquisition timing to V4 navigation planning. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import type {GameAction} from '../game/actions.ts';
import type {Research} from '../game/resources.ts';
import {navigationAdvice,navigationHint} from './navigation-strategy.ts';
import {planningEstimate} from './planning-strategy.ts';
import {technologyValue} from './expert-strategy.ts';
import {technologyRace,routeWins,sameRaceAction,raceTime} from './technology-race.ts';

export function technologyRaceAdjustment(s:GameState,id:string,a:RecordedAction){
 if(s.round.phase!=='action'||!('playerId' in a))return 0;
 const relevant=['RESEARCH','CHOOSE_RESEARCH','CHOOSE_TECH','UPGRADE','FORM_FEDERATION','CHOOSE_FEDERATION','CHOOSE_MINE','PUBLIC_ACTION'];
 if(!relevant.includes(a.type))return 0;
 if(a.type==='CHOOSE_MINE'&&!s.main.pending[0]?.track)return 0;
 if(a.type==='PUBLIC_ACTION'&&!['rebellion-tech','qic-tech','twilight-upgrade','rebellion-upgrade','eclipse-research'].includes(a.id))return 0;
 let tracks: (keyof Research)[]=[];
 if(a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH'){if(a.track)tracks=[a.track];}
 else if(a.type==='CHOOSE_TECH'){
  const tile=s.main.technologySlots.find(t=>t.id===a.id);
  if(tile?.track)tracks=[tile.track];
 }
 const p=s.players.find(p=>p.id===id)!;
 if(!tracks.length)tracks=s.main.technologySlots.flatMap(t=>t.advanced&&t.track&&t.remaining>0&&p.research[t.track]>=3?[t.track]:[]);
 let best=0,worst=0;
 for(const track of tracks){
  const tile=s.main.technologySlots.find(t=>t.advanced&&t.track===track&&t.remaining>0);
  if(!tile||s.main.technologies[id].some(t=>t.id===tile.id))continue;
  const race=technologyRace(s,id,track),matching=race.routes.filter(r=>sameRaceAction(r.first,a as GameAction));
  // A lab built along the route can make a pass-labs tile useful even with zero labs now.
  const value=Math.max(technologyValue(s,id,tile.id),...matching.map(r=>r.value));if(value<=0)continue;
  const viable=matching.filter(r=>routeWins(s,r,race.rivals));
  if(viable.length){
   const turns=Math.min(...viable.map(r=>r.turns));
   const urgency=race.rivals.length?1.5:1;
   best=Math.max(best,Math.min(10,value*.35)*urgency/(1+turns*.5));
  }else if(matching.length){worst=Math.min(worst,-Math.min(10,value*.35));}
  else if((a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH'||a.type==='CHOOSE_TECH')&&race.rivals.length){
   // The bounded planner may miss a route: discount the investment, never reject the action.
   const soonest=Math.min(...race.rivals.map(r=>raceTime(s,r.playerId,r.turns)));
   const lowerBound=Math.max(1,5-p.research[track]-(s.main.pending[0]?.playerId===id?1:0));
   worst=Math.min(worst,-Math.min(8,value*.3)*(soonest<raceTime(s,id,lowerBound)?1:.5));
  }
 }
 // One action obtains one target; do not sum six hypothetical advanced tiles.
 return best>0?best:worst;
}
export function technologyRaceHint(s:GameState,id:string,a:RecordedAction){return navigationHint(s,id,a)+technologyRaceAdjustment(s,id,a);}
export function technologyRaceAdvice(s:GameState,id:string,a:RecordedAction,next:GameState,before=planningEstimate(s,id),after=planningEstimate(next,id)){
 const advice=navigationAdvice(s,id,a,next,before,after),race=technologyRaceAdjustment(s,id,a);
 if(!race)return advice;
 return {...advice,score:advice.score+race,reasons:{...advice.reasons,technologyRace:race}};
}
