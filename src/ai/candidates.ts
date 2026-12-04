import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import {getLegalGameActions,previewGameAction} from '../game/actions.ts';
import {previewMainAction} from '../game/main-actions.ts';
import type {MainAction} from '../game/main-actions.ts';
import {tokenCombinations} from '../game/effects.ts';
import {federationProposals,DEFAULT_ROUTE_BUDGET} from './federation-candidates.ts';
import type {RouteBudget} from './federation-candidates.ts';
import {AiDecisionError} from './types.ts';
import {shuffle} from './exploration.ts';

export const CANDIDATE_VERSION='expanded-candidates-v1';
export type CandidateSource='engine-default'|'free-count'|'token-allocation'|'federation-route';
export interface Candidate {action:GameAction;source:CandidateSource}
export interface CandidateOptions {family?:(action:GameAction)=>string;deferPolicyCheck?:boolean;federationSubsetCost?:(ids:string[])=>number;maxCandidates?:number;maxExpandedChecks?:number;maxFreeCount?:number;routes?:Partial<RouteBudget>;checkBudget?:()=>void;random?:()=>number;rank?:(action:GameAction)=>number;accept?:(action:GameAction)=>boolean}
export interface CandidateReport {
 version:string;exhaustive:false;defaultLegal:number;expandedChecked:number;expandedLegal:number;rejected:number;duplicates:number;
 legalBeforePruning:number;returned:number;omittedLegal:number;omittedFamilies:string[];limits:{maxCandidates:number;maxExpandedChecks:number;maxFreeCount:number;routes:RouteBudget};omissions:string[];
}
// Engine-only preview metadata (cost/rewards/cell labels) is not part of an AI request.
export function cleanAction(a:GameAction):GameAction {
 const {cost,rewards,...raw}=a as GameAction&{cost?:unknown;rewards?:unknown};
 if('position' in raw&&raw.position)raw.position={q:raw.position.q,r:raw.position.r};
 return structuredClone(raw);
}
export function candidateFamily(a:GameAction){return [a.type,'id' in a?a.id:'','track' in a?a.track:'','ship' in a?a.ship:'','action' in a?a.action:''].join(':');}
export function generateCandidates(state:GameState,playerId:string,options:CandidateOptions={}) {
 const maxCandidates=options.maxCandidates??160,maxExpandedChecks=options.maxExpandedChecks??512,maxFreeCount=options.maxFreeCount??100,routes={...DEFAULT_ROUTE_BUDGET,...options.routes};
 for(const [name,value,max] of [['maxCandidates',maxCandidates,1000],['maxExpandedChecks',maxExpandedChecks,10000],['maxFreeCount',maxFreeCount,100],['maxGroups',routes.maxGroups,5],['maxSubsets',routes.maxSubsets,256],['maxRoots',routes.maxRoots,512],['maxRoutes',routes.maxRoutes,32]] as const)if(!Number.isInteger(value)||value<1||value>max)throw new AiDecisionError('incompatible-policy',`잘못된 후보 예산: ${name}`);
 const check=options.checkBudget??(()=>{});check();
 const s={...state,history:[]},defaults=getLegalGameActions(s,playerId).map(cleanAction),p=s.players.find(p=>p.id===playerId);
 const omissions=new Set<string>(),all:Candidate[]=[],seen=new Set<string>();
 const report:CandidateReport={version:CANDIDATE_VERSION,exhaustive:false,defaultLegal:defaults.length,expandedChecked:0,expandedLegal:0,rejected:0,duplicates:0,legalBeforePruning:0,returned:0,omittedLegal:0,omittedFamilies:[],limits:{maxCandidates,maxExpandedChecks,maxFreeCount,routes},omissions:[]};
 const identity=(a:GameAction)=>JSON.stringify(a);
 const add=(action:GameAction,source:CandidateSource)=>{const a=cleanAction(action),k=identity(a);if(seen.has(k)){report.duplicates++;return;}seen.add(k);all.push({action:a,source});};
 defaults.forEach(a=>add(a,'engine-default'));
 const propose=(action:GameAction,source:CandidateSource):boolean=>{
  check();if(report.expandedChecked>=maxExpandedChecks){omissions.add('expanded-validation-limit');return false;}
  if(seen.has(identity(cleanAction(action)))){report.duplicates++;return true;}
  report.expandedChecked++;
  if(previewGameAction(s,action).legal){report.expandedLegal++;add(action,source);}else report.rejected++;
  return true;
 };
 if(p&&defaults.length){
  const federation=federationProposals(s,playerId,routes,check,options.federationSubsetCost);federation.omissions.forEach(x=>omissions.add(x));
  // Interleave expansion families so a large conversion/allocation family cannot consume
  // the entire validation budget before satellite routes are considered.
  const free:GameAction[]=[],allocations:GameAction[]=[];
  for(const a of defaults){
   if(a.type==='FREE_ACTION')for(let count=2;count<=maxFreeCount;count++)free.push({...a,count});
   if(['GAIA_PROJECT','CHOOSE_GAIA','CHOOSE_RANGE','EXPLORE','ARTIFACT','FORM_FEDERATION'].includes(a.type)){
    const cost=previewMainAction(s,a as MainAction).cost?.tokens;
    if(cost)for(const tokens of tokenCombinations(p,cost))allocations.push({...a,tokens} as GameAction);
   }
  }
  if(maxFreeCount<100&&defaults.some(a=>a.type==='FREE_ACTION'))omissions.add('free-count-limit');
  // A route's cost is simply its new satellites (Ivits use QIC instead of tokens).
  const routeActions:GameAction[]=[];
  // Examine different geometries before spending the expansion budget on many
  // payment allocations for the first route.
  for(const a of federation.actions){routeActions.push(a);if(a.type==='FORM_FEDERATION'&&p.factionId!=='ivits')for(const tokens of tokenCombinations(p,a.satellites.length))allocations.push({...a,tokens});}
  const queues=[free,allocations,routeActions];
  // Free counts are round-robin by count, not 99 checks of one exchange first.
  free.sort((a,b)=>(a.type==='FREE_ACTION'?a.count??1:0)-(b.type==='FREE_ACTION'?b.count??1:0));
  const exhaustedFree=new Set<string>();
  expansions:for(let i=0;queues.some(q=>i<q.length);i++)for(const queue of queues){
   const a=queue[i];if(!a)continue;
   const fk=a.type==='FREE_ACTION'?`${a.id}:${a.useBrainstone}:${a.powerExchange}`:null;
   if(fk&&exhaustedFree.has(fk))continue;
   const before=report.rejected;if(!propose(a,queue===free?'free-count':queue===allocations?'token-allocation':'federation-route'))break expansions;
   // Counts above the first unaffordable count cannot become legal in this one request.
   if(fk&&report.rejected>before)exhaustedFree.add(fk);
  }
 }
 const groups=new Map<string,Candidate[]>();for(const c of all){if(!options.deferPolicyCheck&&options.accept&&!options.accept(c.action)){omissions.add('policy-filter');continue;}const family=(options.family??candidateFamily)(c.action),group=groups.get(family)??[];group.push(c);groups.set(family,group);}
 const candidates:Candidate[]=[],ordered=options.random?shuffle([...groups.values()],options.random).map(g=>shuffle(g,options.random!)):[...groups.values()];
 if(options.rank){const rank=(a:GameAction)=>{check();return options.rank!(a);};for(const group of ordered)group.sort((a,b)=>rank(b.action)-rank(a.action));ordered.sort((a,b)=>rank(b[0].action)-rank(a[0].action));}
 let policyChecks=0;
 selection:while(candidates.length<maxCandidates&&ordered.some(g=>g.length))for(const group of ordered)if(group.length&&candidates.length<maxCandidates){
  check();const c=group.shift()!;
  if(options.deferPolicyCheck&&options.accept){
   if(policyChecks++>=Math.max(32,maxCandidates*2)){omissions.add('policy-check-limit');break selection;}
   if(!options.accept(c.action)){omissions.add('policy-filter');continue;}
  }
  candidates.push(c);
 }
 const kept=new Set(candidates.map(c=>(options.family??candidateFamily)(c.action)));
 report.legalBeforePruning=all.length;report.returned=candidates.length;report.omittedLegal=all.length-candidates.length;
 report.omittedFamilies=[...groups.keys()].filter(k=>!kept.has(k));
 if(report.omittedLegal)omissions.add('candidate-limit');report.omissions=[...omissions];
 return {candidates,report};
}
