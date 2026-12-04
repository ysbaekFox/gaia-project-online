/** V26 research landmarks. Printed rewards are observed from engine states,
 * not paid again here. Navigation staging needs an observable destination. */
import type {GameState} from '../game/setup.ts';
import {firstRoundIncome} from '../game/round.ts';
import {navigationRange} from '../game/terraforming.ts';
import {ownsTech,planetAt} from '../game/effects.ts';
import {getCells} from '../map/state.ts';
import {distance} from '../map/layouts.ts';
import {canAdvance,PUBLIC_SPACES,previewMainAction} from '../game/main-actions.ts';
import {TRACKS,SHIPS} from '../game/main-state.ts';
import {constructionBudgets} from './resource-planning.ts';
import {advancedResearchTarget} from './navigation-strategy.ts';
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const h=(s:GameState)=>s.round.phase==='ended'?0:Math.max(0,6-s.round.number)/5;
const income=(s:GameState,id:string)=>firstRoundIncome(s,player(s,id)).filter(x=>x.id!=='booster').reduce((v,x)=>{
 for(const k of Object.keys(v) as (keyof typeof v)[])v[k]+=x.income[k]??0;return v;
},{ore:0,credits:0,knowledge:0,qic:0,charge:0,tokens:0,tokensIII:0,vp:0});
const cache=new WeakMap<GameState,Map<string,ReturnType<typeof runway>>>();
function runway(s:GameState,id:string){
 const p=player(s,id),level=p.research.navigation;
 const empty={score:0,nextRangeTargets:0,rangeReadiness:0,lostPlanetReadiness:0};
 if(!h(s)||s.placement.status!=='complete'||![1,3].includes(level)||!canAdvance(s,p,'navigation'))return empty;
 const origins=[...s.structures.filter(x=>x.ownerId===id).map(x=>x.position),...s.spaceStations.filter(x=>x.ownerId===id&&p.factionId==='ivits').map(x=>x.position)];
 const range=navigationRange(level)+(ownsTech(s,id,'lf-range')?1:0),nextRange=navigationRange(level+1)+(ownsTech(s,id,'lf-range')?1:0);
 const nextRangeTargets=getCells(s.map).filter(c=>{
  const target=(planetAt(s,c)&&!s.structures.some(x=>distance(x.position,c)===0)&&!s.gaiaformersOnBoard.some(x=>distance(x.position,c)===0))||
   c.kind==='Interspace'&&SHIPS.includes(c.sectorId as typeof SHIPS[number])&&!s.main.explored[id].includes(c.sectorId as typeof SHIPS[number])&&s.main.explored[id].length<(s.map.playerCount===2?2:3);
  const d=Math.min(Infinity,...origins.map(o=>distance(o,c)));return target&&d>range&&d<=nextRange;
 }).length;
 // Known income is a discounted funding route, not permission for another turn.
 const funding=Math.min(1,p.resources.knowledge/4),future=Math.min(1,(p.resources.knowledge+income(s,id).knowledge)/4)*.25;
 const rangeReadiness=nextRangeTargets?Math.max(funding,future):0;
 let lostPlanetReadiness=0;
 if(level===3&&s.main.federationTokens[id].some(t=>t.green)&&!s.players.some(q=>q.research.navigation===5)){
  // A geometry/legality quote for the future reward only. No level, federation
  // token, knowledge, lost planet, or its points are granted to the input state.
  const view:GameState={...s,history:[],players:s.players.map(q=>q.id===id?{...q,research:{...q.research,navigation:5}}:q),action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,passed:[],postAction:false,pending:[{kind:'lost-planet',playerId:id}]}};
  const reachable=getCells(s.map).filter(c=>!planetAt(s,c)&&!s.structures.some(x=>distance(x.position,c)===0)).some(position=>previewMainAction(view,{type:'CHOOSE_LOST_PLANET',playerId:id,turn:s.action.turn,revision:s.main.revision,position}).legal);
  if(reachable){const rivals=s.players.filter(q=>q.id!==id&&q.research.navigation>=3&&s.main.federationTokens[q.id].some(t=>t.green)).length;
   lostPlanetReadiness=Math.min(1,p.resources.knowledge/8)/(1+rivals);
  }
 }
 return {score:h(s)*(Math.min(2,nextRangeTargets*.3)*rangeReadiness+lostPlanetReadiness),nextRangeTargets,rangeReadiness,lostPlanetReadiness};
}
export function navigationRunway(s:GameState,id:string){let m=cache.get(s);if(!m){m=new Map();cache.set(s,m);}let value=m.get(id);if(!value){value=runway(s,id);m.set(id,value);}return value;}
const powerProgress=(s:GameState,id:string)=>{const p=player(s,id),multiplier=p.factionId==='nevlas'&&s.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute')?2:1;return p.power.bowls[1]*.35+p.power.bowls[2]*1.3*multiplier+(p.power.brainstone===1?1.05:p.power.brainstone===2?3.9:0);};
export function researchStepAssessment(before:GameState,id:string,after:GameState){
 const p=player(before,id),n=player(after,id),changed=TRACKS.filter(t=>n.research[t]>p.research[t]);
 const a=income(before,id),b=income(after,id),incomeDelta=Object.fromEntries(Object.keys(a).map(k=>[k,b[k as keyof typeof b]-a[k as keyof typeof a]]));
 const powerGain=Math.max(0,powerProgress(after,id)-powerProgress(before,id));
 const qicGain=Math.max(0,n.resources.qic-p.resources.qic),rangeGain=navigationRange(n.research.navigation)-navigationRange(p.research.navigation);
 let qicPurpose=0,plateau=0;
 const future=navigationRunway(after,id),bridge=future.score-navigationRunway(before,id).score;
 if(changed.includes('navigation')&&rangeGain===0&&h(before)){
  qicPurpose=Math.max(0,...constructionBudgets(before,id).map(x=>Math.min(qicGain,x.missing.qic)));
  // Scarce public QIC opportunities are also legitimate reasons to take one QIC.
  const view:GameState={...after,action:{...after.action,currentPlayerId:id,pendingPower:[]},main:{...after.main,pending:[],postAction:false}};
  for(const space of PUBLIC_SPACES)if((space.cost.qic??0)>p.resources.qic&&(space.cost.qic??0)<=n.resources.qic&&!before.main.used.includes(space.id)&&(!space.ship||before.main.explored[id].includes(space.ship))&&previewMainAction(view,{type:'PUBLIC_ACTION',playerId:id,turn:view.action.turn,revision:view.main.revision,id:space.id}).legal)qicPurpose=Math.max(qicPurpose,1);
  const goal=Math.min(1,advancedResearchTarget(before,id,'navigation')/3);
  const purpose=Math.min(1,Math.max(qicPurpose,powerGain/2,goal,future.rangeReadiness,future.lostPlanetReadiness));
  plateau=purpose===1?0:-1.5*h(before)*(1-purpose);
 }
 // Income, QIC, charge and final track VP already belong to the actual successor
 // value. Only conditional staging and the undirected plateau prior are extra.
 return {changed,incomeDelta,powerGain,qicGain,rangeGain,qicPurpose,bridge,plateau,score:bridge+plateau};
}
