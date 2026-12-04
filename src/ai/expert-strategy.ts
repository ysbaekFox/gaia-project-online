/** User policies 1–13. These are versioned search heuristics, never game rules or rewards.
 * Numeric coefficients and faction affinities are engineering priors, not confirmed rankings.
 * Costs/income/ownership come from the engine. No illegal action is created here. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import type {FactionId} from '../game/factions.ts';
import type {Research} from '../game/resources.ts';
import {TRACKS} from '../game/main-state.ts';
import {PUBLIC_SPACES} from '../game/main-actions.ts';
import {booster} from '../game/boosters.ts';
import {colonyCounts,finalObjectiveValue,ownsTech,planetAt} from '../game/effects.ts';
import {finalScoringTile,roundScoringTile} from '../game/scoring-tiles.ts';
import {economyBreakdown,remainingIncome,scoreUtility,terminalUtilities} from './economy-objective.ts';
import {navigationRange} from '../game/terraforming.ts';
import {getCells} from '../map/state.ts';
import {distance} from '../map/layouts.ts';
import {initialPlacementEvaluation} from './placement.ts';

export const EXPERT_STRATEGY='expert-strategy-v1';
export const EXPERT_MODEL_WEIGHT=.3;
export type Opening='institute'|'academy'|'labs-mines';
type Track=keyof Research;
// See docs/rules/factions/*.md. Small priors; actual income, mission and tile effects dominate.
export const FACTION_RESEARCH:Record<FactionId,Partial<Record<Track,number>>>={
 terrans:{gaiaProject:3},lantids:{navigation:2,science:1},xenos:{artificialIntelligence:2,terraforming:1},
 gleens:{gaiaProject:2,navigation:1},taklons:{economy:2},ambas:{navigation:2,terraforming:1},
 'hadsch-hallas':{economy:3},ivits:{artificialIntelligence:3,navigation:1},geodens:{terraforming:2,navigation:2},
 'bal-taks':{gaiaProject:3},firaks:{economy:2,science:1},bescods:{economy:1,science:1},
 nevlas:{science:2,gaiaProject:1},itars:{gaiaProject:2,economy:1},moweyds:{navigation:2,terraforming:1},
 'space-giants':{terraforming:3},darkanians:{navigation:2,gaiaProject:2},tinkeroids:{economy:2,science:1},
};
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const early=(s:GameState)=>Math.max(0,6-s.round.number)/5;
const institute=(s:GameState,id:string)=>s.structures.some(x=>x.ownerId===id&&x.type==='planetaryInstitute');
const resourceValue=(r:{ore?:number;credits?:number;knowledge?:number;qic?:number})=>(r.ore??0)*2.6+(r.credits??0)*.65+(r.knowledge??0)*2.3+(r.qic??0)*3;
export function spendablePower(s:GameState,id:string){const p=player(s,id);return p.power.bowls[2]*(p.factionId==='nevlas'&&institute(s,id)?2:1)+(p.power.brainstone===2?3:0);}
function reachable(s:GameState,id:string,position:{q:number;r:number},extra=0){const p=player(s,id),origins=[...s.structures.filter(x=>x.ownerId===id).map(x=>x.position),...s.spaceStations.filter(x=>x.ownerId===id).map(x=>x.position)];return origins.some(x=>distance(x,position)<=navigationRange(p.research.navigation)+(ownsTech(s,id,'lf-range')?1:0)+extra+2*p.resources.qic);}
function targets(s:GameState,id:string,kind:string,extra=0){return getCells(s.map).filter(c=>planetAt(s,c)===kind&&!s.structures.some(x=>distance(x.position,c)===0)&&!s.gaiaformersOnBoard.some(x=>distance(x.position,c)===0)&&reachable(s,id,c,extra)).length;}
function canPrepareFormer(s:GameState,id:string){const p=player(s,id);return p.gaiaformers.available>0||p.research.gaiaProject===0&&(p.resources.knowledge>=4||s.main.pending.some(x=>x.playerId===id&&['research','technology'].includes(x.kind)));}

/** Current ranking estimate only, not a promise about the final ranking. Includes neutral seat. */
export function objectiveRankValue(s:GameState,id:string,objective:string){
 const own=finalObjectiveValue(s,id,objective),values=s.players.map(p=>finalObjectiveValue(s,p.id,objective));
 if(s.players.length===2)values.push(finalScoringTile(objective,s.map.rulesMode).neutral);
 const above=values.filter(v=>v>own).length,ties=values.filter(v=>v===own).length,points=[18,12,6,0];
 return Array.from({length:ties},(_,i)=>points[above+i]??0).reduce((a,b)=>a+b,0)/ties;
}
/** Estimated usable effect, not a flat "one tile" bonus. Immediate effects are scored only at acquisition. */
export function technologyValue(s:GameState,id:string,tech:string,acquiring=true){
 const p=player(s,id),c=colonyCounts(s,id),f=remainingIncome(s),passes=Math.max(0,7-s.round.number-(s.main.passed.includes(id)?1:0));
 const federationCount=s.main.federationTokens[id].length;
 const uses=Math.max(0,passes-(!s.main.passed.includes(id)&&s.main.used.includes(`${id}:${tech}`)?1:0));
 if(tech==='gaia-vp')return 3*Math.min(f,targets(s,id,'gaia')+targets(s,id,'transdim'));
 const passive:Record<string,number>={
  'pass-labs':3*c.labs*passes,'pass-federations':3*federationCount*passes,'pass-types':c.types*passes,
  'pass-asteroid':2*c.asteroid*passes,'pass-deep':3*c.deep*passes,
  'event-research':2*Math.min(f*1.5,p.resources.knowledge/4+f),
  'event-mine':3*Math.min(p.supply.mine,f*1.3),'event-trading':3*Math.min(p.supply.tradingStation,f),
  'event-terraform':2*f*(p.research.terraforming>=2?2:.5),
  'event-ship':4*f*Math.min(1.5,s.main.explored[id].length/2),
  'action-ore':resourceValue({ore:3})*uses*.75,'action-knowledge':resourceValue({knowledge:3})*uses*.75,
  'action-qic-credits':resourceValue({qic:1,credits:5})*uses*.75,
  charge4:4*uses*(.5+early(s)),
  'lf-range':(2+3*early(s))*(p.research.navigation<2?2:1),
  'structure-power':s.structures.filter(x=>x.ownerId===id&&['academy','planetaryInstitute'].includes(x.type)).length*(2+f),
 };
 // Already-owned income is counted by economyBreakdown/firstRoundIncome, not again here.
 if(tech in passive)return passive[tech];
 if(!acquiring)return 0;
 const instant:Record<string,number>={
  'income-ore-power':f*(2.6+1.1),'income-credits':f*4*.65,'income-credits-knowledge':f*(.65+2.3),
  'ore-qic':5.6,'types-knowledge':c.types*2.3,vp7:7,'lf-resources':9.5,'lf-mine':7+3*f,
  'mines-vp':c.mines*2,'trading-vp':c.trading*4,'gaia-vp-instant':c.gaia*2,'sectors-vp':c.sectors*2,
  'sectors-ore':c.sectors*2.6,'federations-vp':federationCount*5,'large-vp':c.large*6,'deep-vp':c.deep*4,
 };
 return instant[tech]??0;
}
function techThreat(s:GameState,id:string,track:Track){return s.players.filter(p=>p.id!==id&&p.research[track]>=3&&s.main.federationTokens[p.id].some(t=>t.green)&&s.main.technologies[p.id].some(t=>!t.covered)).length;}
export function researchPreference(s:GameState,id:string,track:Track){
 const p=player(s,id),level=p.research[track],f=early(s);let v=(FACTION_RESEARCH[p.factionId][track]??0)*f;
 if(track==='navigation')v+=(level===1?5:1)*f*(ownsTech(s,id,'lf-range')?.35:1);
 if(track==='terraforming')v+=(level===1||level===2?4:0)*f;
 if(track==='gaiaProject'&&p.gaiaformers.available===0&&(targets(s,id,'transdim')||targets(s,id,'asteroid')))v+=4*f;
 if(track==='gaiaProject'&&s.main.finalScoring.includes('asteroid'))v+=3;
 const tile=s.main.technologySlots.find(t=>t.advanced&&t.track===track&&t.remaining>0);
 if(tile){const ready=s.main.federationTokens[id].some(t=>t.green)?1:.4;
  v+=technologyValue(s,id,tile.id)*ready/(6-level)*.3;
  // A contest is urgent only when we can actually approach qualification; distant losing races are discounted.
  v+=techThreat(s,id,track)*(level>=3?2:-2);
 }
 return v;
}
export function openingPlan(s:GameState,id:string):{opening:Opening;scores:Record<Opening,number>}{
 const p=player(s,id),b=s.round.selectedBoosters[id],pi=institute(s,id),c=colonyCounts(s,id);
 const abilities=['terrans','lantids','taklons','hadsch-hallas','geodens','firaks','itars','nevlas'];
 const scores:Record<Opening,number>={institute:pi?-20:4+(abilities.includes(p.factionId)?5:0),academy:3+p.resources.knowledge*.2+(b==='base-09'?4:0), 'labs-mines':5+(b==='base-04'||b==='lost-fleet-04'?4:0)+(c.labs?4:0)};
 const upcoming=s.main.roundScoring.slice(s.round.number-1,s.round.number+1).map(x=>roundScoringTile(x).event);
 if(upcoming.includes('large')){scores.institute+=3;scores.academy+=3;}if(upcoming.includes('mine'))scores['labs-mines']+=3;
 if(s.main.technologySlots.some(t=>t.advanced&&t.remaining&&t.track&&p.research[t.track]>=2))scores.academy+=4;
 if(c.large>=1&&pi)scores['labs-mines']+=2;
 return {opening:(Object.keys(scores) as Opening[]).sort((a,b)=>scores[b]-scores[a])[0],scores};
}
export function boosterPreference(s:GameState,id:string,tile:string,round=s.round.number){
 const b=booster(tile),p=player(s,id),c=colonyCounts(s,id),f=Math.max(0,6-round)/5;
 const r=b.income;let v=resourceValue(r)*(1+f)+(r.charge??0)*(.6+1.8*f)+(r.tokens??0)*(.4+f);
 const pass:Record<string,number>={'base-06':c.mines,'base-07':c.labs*3,'base-08':c.trading*2,'base-09':c.large*4,'base-10':c.gaia,'lost-fleet-01':3*(p.gaiaformers.available+s.gaiaformersOnBoard.filter(x=>x.ownerId===id).length),'lost-fleet-02':c.types,'lost-fleet-03':c.deep*2};
 v+=(pass[tile]??0)*(1.3-.6*f);
 if(tile==='base-04')v+=3+6*f;
 if(tile==='base-05')v+=(2+5*f)*(p.research.navigation<2?1:.6);
 if(tile==='lost-fleet-04'&&canPrepareFormer(s,id)&&targets(s,id,'transdim'))v+=7+12*f+(targets(s,id,'asteroid')?7*f:0);
 if(tile==='base-09'&&round<=2&&openingPlan(s,id).opening!=='labs-mines')v+=4;
 if(tile==='base-02'&&s.map.rulesMode==='lost-fleet'&&p.resources.qic<3)v+=4*f;
 return v;
}
/** Public resource race from observable access/resources; no presumed opponent intention. */
function racePressure(s:GameState,id:string,a:RecordedAction){
 if(a.type==='PUBLIC_ACTION'){
  const space=PUBLIC_SPACES.find(x=>x.id===a.id);if(!space||s.main.used.includes(a.id))return 0;
  return s.players.filter(p=>p.id!==id&&!s.main.passed.includes(p.id)&&(!space.ship||s.main.explored[p.id].includes(space.ship))&&
   Object.entries(space.cost).every(([key,cost])=>key==='power'?spendablePower(s,p.id)>=cost:(p.resources[key as keyof typeof p.resources]??0)>=cost)).length*1.5;
 }
 if(a.type==='CHOOSE_TECH'){const tile=s.main.technologySlots.find(t=>t.id===a.id);return tile?.advanced&&tile.track?techThreat(s,id,tile.track)*3:0;}
 if('position' in a&&a.position&&['BUILD_MINE','CHOOSE_MINE','GAIA_PROJECT'].includes(a.type))return s.players.filter(p=>p.id!==id&&p.resources.ore>=1&&p.resources.credits>=2&&reachable(s,p.id,a.position!)).length;
 return 0;
}
export interface StrategyAdvice {score:number;reasons:Record<string,number>;opening:Opening}
/** Cheap ranking BEFORE candidate truncation. Avoids losing Rebellion/technology destinations. */
export function candidateHint(s:GameState,id:string,a:RecordedAction):number{
 if(a.type==='PUBLIC_ACTION'&&a.id==='rebellion-tech')return s.round.number===1?100:20;
 if(a.type==='CHOOSE_TECH')return technologyValue(s,id,a.id);
 if(a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')return a.track?researchPreference(s,id,a.track):0;
 if(a.type==='SELECT_BOOSTER')return boosterPreference(s,id,a.boosterId);
 if(a.type==='FREE_ACTION')return -10-(a.count??1);
 if(a.type==='BUILD_MINE')return 6;
 if(a.type==='UPGRADE')return 5;
 return 0;
}

/** Cache this per state/seat in the caller. No accumulated per-action reward. */
export function expertEstimate(s:GameState,id:string):number{
 const p=player(s,id);if(s.round.phase==='ended')return p.resources.vp;
 const e=economyBreakdown(s,id),f=early(s),c=colonyCounts(s,id);
 const owned=s.main.technologies[id].filter(t=>!t.covered).reduce((n,t)=>n+technologyValue(s,id,t.id,false),0);
 const opportunities=TRACKS.reduce((n,t)=>n+researchPreference(s,id,t)*p.research[t]*.4,0);
 const goals=s.main.finalScoring.reduce((n,t)=>n+objectiveRankValue(s,id,t),0)*(.4+.6*(1-f));
 const power=(p.power.bowls[0]*.3+p.power.bowls[1]*.8+spendablePower(s,id)*1.7)*(0.4+f)+e.power*.35;
 const explored=s.main.explored[id];const access=explored.reduce((n,ship,i)=>n+(i<2?5:2)*f+(ship==='rebellion'?4*f:0),0);
 const infrastructure=c.mines*(1+f)+c.labs*(2+f*2)+c.large*(3+f*3)+c.trading;
 const preparation=s.gaiaformersOnBoard.filter(x=>x.ownerId===id).length*(1+3*f)+p.gaiaformers.available*(1+2*f)+s.main.federationTokens[id].filter(t=>t.green).length*(1+2*f);
 const pending=s.main.pending.filter(q=>q.playerId===id).reduce((n,q)=>n+(({technology:7+4*f,research:4,mine:5+5*f,gaia:3*f,range:3,'federation-token':8,rescore:8,'lost-planet':7} as Record<string,number>)[q.kind]??0),0);
 return Math.max(0,e.estimate-e.development-e.objectives-e.power+power+owned+opportunities+goals+access+infrastructure+preparation+pending);
}
export function expertUtilities(s:GameState,estimates:number[]){
 if(s.round.phase==='ended')return terminalUtilities(s.players.map(p=>p.resources.vp));
 const max=Math.max(...estimates),weights=estimates.map(v=>Math.exp(clamp((v-max)/25,-20,0))),sum=weights.reduce((a,b)=>a+b,0);
 return estimates.map((v,i)=>weights[i]/sum+scoreUtility(v));
}
export function actionAdvice(s:GameState,id:string,a:RecordedAction,next:GameState,beforeValue=expertEstimate(s,id),afterValue=expertEstimate(next,id)):StrategyAdvice{
 const p=player(s,id),np=player(next,id),f=early(s),plan=openingPlan(s,id).opening,reasons:Record<string,number>={state:afterValue-beforeValue};
 if(a.type==='place-initial-structure'){reasons.placement=initialPlacementEvaluation(s,id,a.position).score*.3;}
 if(a.type==='SELECT_BOOSTER'){reasons.state=0;reasons.booster=boosterPreference(s,id,a.boosterId);}
 if(a.type==='PASS'){reasons.pass=-.1; if(a.boosterId)reasons.nextBooster=boosterPreference(s,id,a.boosterId,Math.min(6,s.round.number+1))*.25;}
 if(a.type==='END_TURN')reasons.state=0; // No penalty just because perspective/turn changed.
 if(a.type==='FREE_ACTION'){
  reasons.free=-.8;
  if(['ore-credit','knowledge-credit','qic-ore'].includes(a.id))reasons.conserve=-5*(a.count??1)*(0.3+f);
  if(a.id.startsWith('burn'))reasons.tokens=-2*(a.count??1)*(0.5+f);
  if(a.id==='power-credit'&&p.resources.credits>=12)reasons.unneededCredits=-3*(a.count??1);
 }
 if(['BUILD_MINE','CHOOSE_MINE'].includes(a.type)||a.type==='CHOOSE_RANGE'&&a.action==='mine'){
  reasons.expansion=2+3*f;
  const oreCost=Math.max(0,p.resources.ore-np.resources.ore);
  if(oreCost>2&&p.research.terraforming<2)reasons.expensiveTerraform=-(oreCost-2)*(1+f);
  if('position' in a&&a.position){const own=s.structures.filter(x=>x.ownerId===id);const nearest=Math.min(8,...own.map(x=>distance(x.position,a.position!)));
   reasons.federationShape=(s.main.finalScoring.includes('satellites')?.2:-.35)*Math.max(0,nearest-2);
  }
 }
 if(a.type==='UPGRADE'&&s.round.number<=2){
  reasons.opening=a.to==='planetaryInstitute'?(plan==='institute'?10:4):a.to==='academy'?(plan==='academy'?12:5):a.to==='researchLab'?(plan==='labs-mines'?9:6):3;
 }
 if(a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH')if(a.track)reasons.research=researchPreference(s,id,a.track);
 if(a.type==='CHOOSE_TECH'){
  // Actual immediate resources/income are already in the resulting state; use a small destination preference only.
  reasons.technology=technologyValue(s,id,a.id)*.2;
  if(a.cover)reasons.cover=-technologyValue(s,id,a.cover,false)*.2;
 }
 if(a.type==='EXPLORE'){
  reasons.access=(s.main.explored[id].length<2?6:2)*f;
  if(a.ship==='rebellion')reasons.rebellion=10*f;
  if(a.ship==='eclipse'&&s.main.finalScoring.includes('asteroid'))reasons.asteroidGoal=5*f;
 }
 if(a.type==='PUBLIC_ACTION'){
  if(a.id==='rebellion-tech')reasons.rebellion=s.round.number===1?100:8*f;
  if(a.id==='twilight-upgrade'||a.id==='rebellion-upgrade')reasons.efficientUpgrade=4*f;
 }
 if(a.type==='SPECIAL_ACTION'&&a.id==='booster-gaia')reasons.gaiaChain=canPrepareFormer(s,id)&&targets(s,id,'transdim')?5+8*f+(targets(s,id,'asteroid')?5*f:0):0;
 if(a.type==='GAIA_PROJECT')reasons.gaia=2*f;
 if(a.type==='FORM_FEDERATION')reasons.satellites=-a.satellites.length*(s.main.finalScoring.includes('satellites')?.2:1)*(0.5+f);
 if(a.type==='RESOLVE_POWER'&&a.accept){const vp=p.resources.vp-np.resources.vp;
  reasons.charge= f*2;
  if(s.round.number>=5&&spendablePower(next,id)<3)reasons.unusableCharge=-Math.max(0,vp)*1.5;
 }
 reasons.race=racePressure(s,id,a);
 const score=Object.values(reasons).reduce((x,y)=>x+y,0);
 return {score:Number.isFinite(score)?score:0,reasons,opening:plan};
}
