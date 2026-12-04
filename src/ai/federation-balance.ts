/** V23: preserve independent federation anchors. Strategy, not legality. */
import type {GameState} from '../game/setup.ts';
import type {RecordedAction} from '../game/replay.ts';
import {executeGameAction} from '../game/actions.ts';
import {structurePower} from '../game/effects.ts';
import {distance} from '../map/layouts.ts';
import {expansionAdvice,expansionHint,expansionEstimate,freeTerraformPriority} from './expansion-strategy.ts';
import {openingActionPlan} from './opening-policy.ts';
import {completeOpeningEffect} from './opening-evaluation.ts';
const weight=(s:GameState,id:string)=>s.round.phase==='ended'||s.players.find(p=>p.id===id)?.factionId==='ivits'?0:Math.max(0,6-s.round.number)/5;
/** Mild proximity pressure before construction; stronger once adjacency or an
 * actual federation commits PI and academy to the same group. Not a blanket
 * penalty for simply owning both buildings or for two separate federations. */
export function federationConcentration(s:GameState,id:string){
 const w=weight(s,id);if(!w)return 0;
 const own=s.structures.filter(x=>x.ownerId===id),groups=new Map(own.map(x=>[x.id,x.id]));
 const root=(id:string):string=>{let at=id;while(groups.get(at)!==at)at=groups.get(at)!;return at;};
 const join=(a:string,b:string)=>{if(groups.has(a)&&groups.has(b))groups.set(root(a),root(b));};
 for(const x of own)for(const y of own)if(distance(x.position,y.position)<=1)join(x.id,y.id);
 for(const f of s.main.federations.filter(f=>f.ownerId===id))for(const x of f.structures)join(f.structures[0],x);
 let cost=0;
 for(const pi of own.filter(x=>x.type==='planetaryInstitute'))for(const ac of own.filter(x=>x.type==='academy')){
  const piFed=s.main.federations.find(f=>f.ownerId===id&&f.structures.includes(pi.id)),acFed=s.main.federations.find(f=>f.ownerId===id&&f.structures.includes(ac.id));
  if(piFed&&acFed&&piFed!==acFed)continue;
  if(root(pi.id)===root(ac.id))cost+=4;
  else if(distance(pi.position,ac.position)<=3&&!s.main.federations.some(f=>f.ownerId===id&&(f.structures.includes(pi.id)||f.structures.includes(ac.id))))cost+=1;
 }
 return Math.min(8,cost)*w;
}
/** Power from changing an already committed building's type cannot prepare a
 * new federation. Technology, faction effects, income and VP remain valued. */
export function committedUpgradeCost(s:GameState,id:string,n:GameState){
 const old=s.main.federations.filter(f=>f.ownerId===id),points=old.flatMap(f=>[...f.satellites,...f.stations,...s.structures.filter(x=>f.structures.includes(x.id)).map(x=>x.position)]);
 let wasted=0;
 for(const x of s.structures.filter(x=>x.ownerId===id)){
  const next=n.structures.find(y=>y.id===x.id&&y.ownerId===id);
  if(!next||next.type===x.type||!old.some(f=>f.structures.includes(x.id))&&!points.some(c=>distance(x.position,c)<=1))continue;
  wasted+=Math.max(0,structurePower(n,next)-structurePower(s,x));
 }
 return 2.5*wasted*weight(s,id);
}
export function federationSubsetCost(s:GameState,id:string,ids:string[]){
 const selected=s.structures.filter(x=>x.ownerId===id&&ids.includes(x.id));
 return 4*weight(s,id)*selected.filter(x=>x.type==='planetaryInstitute').length*selected.filter(x=>x.type==='academy').length;
}
export const balancedEstimate=(s:GameState,id:string)=>expansionEstimate(s,id)-federationConcentration(s,id);
export function balancedAdvice(s:GameState,id:string,a:RecordedAction,n:GameState,_before?:number,_after?:number,deferCompletion=false){
 const base=expansionAdvice(s,id,a,n,undefined,undefined,deferCompletion),reasons:Record<string,number>={...base.reasons};
 const plan=a.type==='FREE_ACTION'?openingActionPlan(s,id,a):undefined,effect=plan?.reason==='fund-main-action'?plan.state:n;
 reasons.federationConcentration=federationConcentration(s,id)-federationConcentration(effect,id);
 reasons.committedUpgrade=-committedUpgradeCost(s,id,effect);
 const done=!deferCompletion&&effect.main.pending.length?completeOpeningEffect(effect,id,balancedEstimate):undefined;
 if(done){
  delete reasons.federationReward;reasons.completedEffect=balancedEstimate(done.state,id)-balancedEstimate(effect,id);reasons.committedUpgrade=-committedUpgradeCost(s,id,done.state);
  if('freeTerraformExpansion' in reasons){const choice=done.actions.find(x=>x.type==='CHOOSE_MINE'&&x.position);if(effect.main.pending[0]?.bonus?.steps)reasons.freeTerraformExpansion=choice?freeTerraformPriority(effect,id,choice,done.state):0;}
 }
 return {...base,reasons,score:Object.values(reasons).reduce((v,x)=>v+x,0)};
}
export function balancedHint(s:GameState,id:string,a:RecordedAction){
 if(a.type==='FREE_ACTION'){const plan=openingActionPlan(s,id,a);return plan?balancedAdvice(s,id,a,plan.state).score:expansionHint(s,id,a);}
 if(a.type!=='place-initial-structure'&&['UPGRADE','FORM_FEDERATION','BUILD_MINE','CHOOSE_MINE','PUBLIC_ACTION','SPECIAL_ACTION'].includes(a.type))return balancedAdvice(s,id,a,executeGameAction(s,{...a,holdTurn:true})).score;
 return expansionHint(s,id,a);
}
