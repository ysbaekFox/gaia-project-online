/** V17: use productive power actions before a deferrable research action. */
import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction,getLegalGameActions,previewGameAction} from '../game/actions.ts';
import {PUBLIC_SPACES} from '../game/main-actions.ts';
import {powerOptions} from '../game/power.ts';
import {tokenOutlook} from './token-preparation.ts';
import {opportunityAdvice,opportunityHint,efficientActionPlan} from './opportunity-strategy.ts';

const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const view=(s:GameState,id:string):GameState=>({...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}});
const bind=(s:GameState,a:GameAction):GameAction=>({...a,turn:s.action.turn,revision:s.main.revision,holdTurn:true} as GameAction);
const ready=(s:GameState,id:string)=>s.round.phase==='action'&&!s.main.postAction&&!s.main.pending.length&&!s.action.pendingPower.length&&s.action.currentPlayerId===id&&!s.main.passed.includes(id);
/** Existing bounded build forecasts, with actual VP/capacity/Brainstone rules.
 * These branches never modify the real state or assume an opponent must build. */
function chargeValue(s:GameState,id:string,offers:ReturnType<typeof tokenOutlook>['offers']){
 const h=Math.max(0,6-s.round.number)/5,p=player(s,id);
 let branches=[{power:p.power,vp:p.resources.vp,weight:1,value:0}];
 for(const offer of offers){
  const next:typeof branches=[];
  for(const b of branches){
   next.push({...b,weight:b.weight*(1-offer.probability)});
   const projected={...s,players:s.players.map(p=>p.id===id?{...p,power:b.power,resources:{...p.resources,vp:b.vp}}:p)};
   const options=powerOptions(projected,{playerId:id,power:offer.power}).map(o=>({o,value:o.amount*(.5+2*h)-o.vp*(1-.5*h)})).sort((a,b)=>b.value-a.value);
   const best=options[0];
   next.push(best&&best.value>0?{power:best.o.power,vp:b.vp-best.o.vp,weight:b.weight*offer.probability,value:b.value+best.value}:{...b,weight:b.weight*offer.probability});
  }
  branches=next;
 }
 return branches.reduce((sum,b)=>sum+b.weight*b.value,0);
}
const cache=new WeakMap<GameState,Map<string,number>>();
export function publicCycleValue(s:GameState,id:string,a:RecordedAction,n:GameState){
 if(!ready(s,id)||a.type!=='PUBLIC_ACTION'||!PUBLIC_SPACES.find(x=>x.id===a.id)?.cost.power)return 0;
 const p=player(s,id),np=player(n,id);
 // Resource actions only: no credit for capped rewards, tokens alone, or unfinished choices.
 if(n.main.pending.length||!(['ore','credits','knowledge','qic'] as const).some(r=>np.resources[r]>p.resources[r]))return 0;
 let m=cache.get(s);if(!m){m=new Map();cache.set(s,m);}const k=JSON.stringify(a);if(m.has(k))return m.get(k)!;
 const offers=tokenOutlook(s,id).offers;
 const score=Math.min(6,Math.max(0,chargeValue(n,id,offers)-chargeValue(s,id,offers)));
 m.set(k,score);return score;
}
const menus=new WeakMap<GameState,Map<string,{action:GameAction;state:GameState;score:number}[]>>();
function publicMenu(s:GameState,id:string){
 let m=menus.get(s);if(!m){m=new Map();menus.set(s,m);}if(m.has(id))return m.get(id)!;
 const result=getLegalGameActions(s,id).filter(a=>a.type==='PUBLIC_ACTION'&&PUBLIC_SPACES.find(x=>x.id===a.id)?.cost.power).map(action=>{const state=executeGameAction(s,{...action,holdTurn:true});return {action,state,score:publicCycleValue(s,id,action,state)};}).filter(x=>x.score>0);
 m.set(id,result);return result;
}
const holdings=(s:GameState,id:string)=>{const p=player(s,id);return JSON.stringify([p.resources,p.power,p.research,p.gaiaformers,p.gaiaPower]);};
export function timingAdjustments(s:GameState,id:string,a:RecordedAction,n:GameState):Record<string,number>{
 if(!ready(s,id))return {};
 if(a.type==='PUBLIC_ACTION')return {publicPowerTiming:publicCycleValue(s,id,a,n)};
 // Levels 4/5 are contested technology/top-track preparation. Do not demote that race.
 if(a.type!=='RESEARCH'||player(s,id).research[a.track]>=3||n.main.pending.length)return {};
 let best=0;
 const offers=tokenOutlook(s,id).offers,researchCharge=Math.max(0,chargeValue(n,id,offers)-chargeValue(s,id,offers));
 for(const option of publicMenu(s,id)){
  const afterPublic=view(option.state,id),afterResearch=view(n,id);
  const research=bind(afterPublic,a),publicAction=bind(afterResearch,option.action);
  if(!previewGameAction(afterPublic,research).legal||!previewGameAction(afterResearch,publicAction).legal)continue;
  const publicThenResearch=executeGameAction(afterPublic,research),researchThenPublic=executeGameAction(afterResearch,publicAction);
  // No forced opponent pass: this only verifies that swapping our own actions
  // preserves costs, rewards and research. Actual opponents remain in MCTS.
  if(publicThenResearch.main.pending.length||researchThenPublic.main.pending.length||holdings(publicThenResearch,id)!==holdings(researchThenPublic,id))continue;
  best=Math.max(best,option.score-researchCharge);
 }
 return {deferrableResearchTiming:-Math.max(0,best)*.5||0};
}
export function timingAdvice(s:GameState,id:string,a:RecordedAction,n:GameState){
 const base=opportunityAdvice(s,id,a,n),reasons={...base.reasons,...timingAdjustments(s,id,a,n)};
 const plan=a.type==='FREE_ACTION'?efficientActionPlan(s,id,a):undefined;
 if(plan?.reason==='fund-main-action'&&plan.beforeGoal)Object.assign(reasons,timingAdjustments(plan.beforeGoal,id,plan.actions.at(-1)!,plan.state));
 return {...base,reasons,score:Object.values(reasons).reduce((sum,x)=>sum+x,0)};
}
export function timingHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='PUBLIC_ACTION'||a.type==='RESEARCH')return opportunityHint(s,id,a)+Object.values(timingAdjustments(s,id,a,executeGameAction(s,{...a,holdTurn:true}))).reduce((sum,x)=>sum+x,0);
 return opportunityHint(s,id,a);
}
