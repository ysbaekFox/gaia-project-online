/** State-only conversion opportunities shared by tactical and root evaluation.
 * Kept separate from action completion to avoid recursive policy evaluation. */
import type {GameState} from '../game/setup.ts';
import {previewGameAction,type GameAction} from '../game/actions.ts';
import {colonyCounts} from '../game/effects.ts';
import {FEDERATIONS} from '../game/main-state.ts';
import {technologyValue} from './expert-strategy.ts';
import {federationPortfolio} from './multi-federation.ts';
import {technologyPreparation} from './technology-return.ts';
const active=(s:GameState,id:string)=>s.placement.status==='complete'&&s.round.phase!=='ended'&&!(s.round.number===6&&s.main.passed.includes(id));
const player=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
export interface QicOption {id:string;cost:number;benefit:number;availability:number;value:number}
const qicCache=new WeakMap<GameState,Map<string,QicOption[]>>();
/** Quotes only already accessible spaces. Used spaces have a discounted next-round
 * opportunity, never a second use this round. One budget cannot fund every option. */
export function qicOptions(s:GameState,id:string):QicOption[]{
 let m=qicCache.get(s);if(!m){m=new Map();qicCache.set(s,m);}const hit=m.get(id);if(hit)return hit;
 const out:QicOption[]=[];m.set(id,out);if(!active(s,id))return out;
 const p=player(s,id),c=colonyCounts(s,id),ships=s.main.explored[id],base=s.map.rulesMode==='base';
 const funding=new Map<number,boolean>();
 const canFund=(needed:number)=>{
  if(needed<=0||s.round.number<6)return true;
  if(funding.has(needed))return funding.get(needed)!;
  // Last-round partial QIC is not useful without an affordable way to finish the
  // budget. Check a bounded one-action/free-exchange route on the next own turn.
  const view:GameState={...s,history:[],action:{...s.action,currentPlayerId:id,pendingPower:[]},main:{...s.main,pending:[],postAction:false,holdTurn:true}};
  const requests:GameAction[]=[{type:'FREE_ACTION',id:'power-qic',count:needed,playerId:id,turn:s.action.turn,revision:s.main.revision}];
  if(needed===1)requests.push({type:'PUBLIC_ACTION',id:'rebellion-resources',playerId:id,turn:s.action.turn,revision:s.main.revision},{type:'SPECIAL_ACTION',id:'academy-qic',playerId:id,turn:s.action.turn,revision:s.main.revision});
  const gain=[0,1,1,2,2,4][p.research.artificialIntelligence+1]??0;
  if(gain>=needed)requests.push({type:'RESEARCH',track:'artificialIntelligence',playerId:id,turn:s.action.turn,revision:s.main.revision});
  const valid=requests.some(a=>previewGameAction(view,a).legal);funding.set(needed,valid);return valid;
 };
 const add=(action:string,cost:number,benefit:number,ship?:string)=>{
  if(ship&&!ships.includes(ship)||benefit<=0)return;
  const used=s.main.used.includes(action)||s.main.passed.includes(id),availability=used?(s.round.number<6?.3:0):.7;
  if(!availability||!canFund(cost-p.resources.qic))return;
  const rivals=s.players.filter(q=>q.id!==id&&!s.main.passed.includes(q.id)&&q.resources.qic>=cost&&(!ship||s.main.explored[q.id].includes(ship))).length;
  const fraction=Math.min(1,p.resources.qic/cost);
  out.push({id:action,cost,benefit,availability,value:benefit*fraction*availability/(1+.2*rivals)});
 };
 // Technology acquisition does not need a green token unless choosing advanced.
 const cover=s.main.technologies[id].some(t=>!t.covered&&!s.main.technologySlots.some(x=>x.id===t.id&&x.advanced));
 const green=s.main.federationTokens[id].some(t=>t.green);
 const options=s.main.technologySlots.filter(t=>t.remaining>0&&!s.main.technologies[id].some(x=>x.id===t.id)&&(!t.ship||ships.includes(t.ship))&&(!t.advanced||cover&&green&&(t.track?p.research[t.track]>=4:s.map.playerCount===2?p.resources.vp>=25:ships.length>=3)));
 const tech=Math.max(0,...options.map(t=>{
  const v=technologyValue(s,id,t.id);
  // Economic effects are discounted utility, not reported as direct victory points.
  return t.id.startsWith('income-')||t.id.startsWith('action-')||['ore-qic','types-knowledge','lf-resources','sectors-ore'].includes(t.id)?v*.3:v;
 }));
 // Most tiles also advance a track. Only a small access estimate; no fabricated level/VP.
 const canResearch=Object.values(p.research).some(l=>l<4);
 if(options.length)add(base?'qic-tech':'rebellion-tech',base?4:3,Math.min(20,tech+(canResearch?2:0)),base?undefined:'rebellion');
 const tokenVP=Math.max(0,...s.main.federationTokens[id].map(t=>FEDERATIONS[t.id]?.vp??0));
 add(base?'qic-rescore':'twilight-rescore',3,tokenVP,base?undefined:'twilight');
 add(base?'qic-types':'eclipse-types',2,(base?3:2)+c.types,base?undefined:'eclipse');
 if(!base)add('tfmars-tech-vp',2,2+s.main.technologies[id].filter(t=>!s.main.technologySlots.some(x=>x.id===t.id&&x.advanced)).length,'tfmars');
 return out.sort((a,b)=>b.value-a.value);
}
/** Base stock utility and v25 advanced-tech preparation already value some QIC.
 * Add only the excess, not another copy of the same purchasing opportunity. */
export function qicConversionPotential(s:GameState,id:string){
 const best=qicOptions(s,id)[0]?.value??0;
 const stock=active(s,id)?1.2*Math.max(0,6-s.round.number)/5*player(s,id).resources.qic:0;
 return Math.max(0,best-stock-technologyPreparation(s,id));
}
export interface FederationFunding {structures:string[];power:number;missing:number;ore:number;credits:number;satellites:number;funding:number;value:number}
const fedCache=new WeakMap<GameState,Map<string,FederationFunding[]>>();
export function federationFunding(s:GameState,id:string):FederationFunding[]{
 let m=fedCache.get(s);if(!m){m=new Map();fedCache.set(s,m);}const hit=m.get(id);if(hit)return hit;
 const result:FederationFunding[]=[];m.set(id,result);if(!active(s,id))return result;
 const portfolio=federationPortfolio(s,id);if(portfolio.kind==='hive-expansion')return result;
 const p=player(s,id),ships=s.main.explored[id];
 const rewards=Object.entries(s.main.federationSupply).filter(([token,count])=>count>0&&(!token.includes(':')||ships.includes(token.split(':')[0] as typeof ships[number]))).map(([token,count])=>({token:FEDERATIONS[token.split(':').at(-1)!],count})).filter(x=>x.token);
 if(!rewards.length)return result;
 let needsGreen=!s.main.federationTokens[id].some(x=>x.green);
 const rewardValue=(t:typeof rewards[number]['token'])=>(t.vp??0)+.15*((t.ore??0)*2+(t.credits??0)*.7+(t.knowledge??0)*2+(t.qic??0)*3)+(t.green!==false&&needsGreen?2:0);
 let ore=0,credits=0,satellites=0;
 const tokens=p.power.bowls.reduce((a,b)=>a+b,0)+(typeof p.power.brainstone==='number'?1:0);
 // The existing portfolio shares buildings/routes/supply. This layer also carries
 // the cumulative funding deficit rather than granting each district a new wallet.
 for(const plan of portfolio.plans){
  if(!plan.canReachPower)continue;
  // A single fleet token cannot be assigned to every planned federation.
  const available=rewards.filter(x=>x.count>0).sort((a,b)=>rewardValue(b.token)-rewardValue(a.token))[0];
  if(!available)break;
  const reward=rewardValue(available.token);available.count--;if(available.token.green!==false)needsGreen=false;
  ore+=plan.ore;credits+=plan.credits;satellites+=plan.satellites;
  const shortage=Math.max(0,ore-p.resources.ore)*.45+Math.max(0,credits-p.resources.credits)*.12+Math.max(0,satellites-tokens)*.6;
  const funding=1/(1+shortage),readiness=plan.power/(plan.power+plan.missingPower);
  const value=reward*.65*readiness*readiness*funding/(1+plan.actions*.45+plan.satellites*.12);
  result.push({structures:plan.structures,power:plan.power,missing:plan.missingPower,ore:plan.ore,credits:plan.credits,satellites:plan.satellites,funding,value});
 }
 return result;
}
export const federationFundingPotential=(s:GameState,id:string)=>federationFunding(s,id).reduce((n,x)=>n+x.value,0);
