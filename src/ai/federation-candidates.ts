import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import {getCells} from '../map/state.ts';
import {key,DIRECTIONS} from '../map/hex.ts';
import type {Axial} from '../map/hex.ts';
import {distance} from '../map/layouts.ts';
import {planetAt,structurePower} from '../game/effects.ts';
import {SHIPS} from '../game/main-state.ts';
import {minimumFederationRoute} from './federation-route.ts';

export interface RouteBudget {maxGroups:number;maxSubsets:number;maxRoots:number;maxRoutes:number}
export const DEFAULT_ROUTE_BUDGET:RouteBudget={maxGroups:5,maxSubsets:24,maxRoots:16,maxRoutes:3};
/** Bounded route proposals, NOT a new federation validator. Engine enforces minimum
 * satellites, adjacency closure, Ivits extensions and costs on every returned proposal. */
export function federationProposals(s:GameState,id:string,budget:RouteBudget,check:()=>void,subsetCost?:(ids:string[])=>number) {
 const actions:GameAction[]=[],omissions=new Set<string>();
 const p=s.players.find(p=>p.id===id)!;
 if(s.round.phase!=='action'||s.main.pending.length||s.action.pendingPower.length||s.main.postAction||s.main.passed.includes(id)||s.action.currentPlayerId!==id)return {actions,omissions:[]};
 const ivits=p.factionId==='ivits',old=s.main.federations.filter(f=>f.ownerId===id);
 const all=s.structures.filter(x=>x.ownerId===id),oldIds=new Set(old.flatMap(f=>f.structures));
 const oldPoints=old.flatMap(f=>[...f.satellites,...f.stations,...all.filter(x=>f.structures.includes(x.id)).map(x=>x.position)]);
 const own=all.filter(x=>ivits||(!oldIds.has(x.id)&&oldPoints.every(c=>distance(c,x.position)>1)));
 const remaining=[...own],groups:typeof own[]=[];
 while(remaining.length){const group=[remaining.pop()!];for(const x of group)for(let i=remaining.length-1;i>=0;i--)if(distance(x.position,remaining[i].position)<=1)group.push(remaining.splice(i,1)[0]);groups.push(group);}
 const stations=ivits?s.spaceStations.filter(x=>x.ownerId===id).map(x=>x.position):[];
 const existing=ivits?old.flatMap(f=>f.satellites):[];
 const threshold=ivits?7*(s.main.federationTokens[id].filter(t=>t.source!=='research').length+1):p.factionId==='xenos'&&all.some(x=>x.type==='planetaryInstitute')?6:7;
 if(own.reduce((n,x)=>n+structurePower(s,x),0)+stations.length<threshold)return {actions,omissions:[]};
 const required=groups.flatMap((g,i)=>ivits&&g.some(x=>oldIds.has(x.id))?[i]:[]);
 const optional=groups.map((_,i)=>i).filter(i=>!required.includes(i));
 // Distance between whole adjacent groups, not just the farthest pair. This
 // is a cheap ordering estimate; the actual connector below includes blockers.
 const groupDistance=groups.map(a=>groups.map(b=>Math.max(0,Math.min(...a.flatMap(x=>b.map(y=>distance(x.position,y.position))))-1)));
 const connectionEstimate=(ids:number[])=>{
  const reached=[ids[0]],left=ids.slice(1);let total=0;
  while(left.length){let at=0,best=Infinity;left.forEach((g,i)=>{const d=Math.min(...reached.map(h=>groupDistance[g][h]));if(d<best){best=d;at=i;}});total+=best;reached.push(left.splice(at,1)[0]);}
  return total;
 };
 const subsets:{ids:number[];excess:number;span:number;cost:number;connection:number}[]=[];
 function enumerate(at:number,chosen:number[]){
  check();const ids=[...required,...chosen],xs=ids.flatMap(i=>groups[i]);
  const power=xs.reduce((n,x)=>n+structurePower(s,x),0)+stations.length;
  if(xs.length&&power>=threshold)subsets.push({ids,connection:connectionEstimate(ids),cost:subsetCost?.(xs.map(x=>x.id))??0,excess:power-threshold,span:Math.max(0,...xs.flatMap(a=>xs.map(b=>distance(a.position,b.position))))});
  if(chosen.length>=budget.maxGroups){if(at<optional.length)omissions.add('federation-group-limit');return;}
  for(let i=at;i<optional.length;i++)enumerate(i+1,[...chosen,optional[i]]);
 }
 enumerate(0,[]);subsets.sort((a,b)=>2*(a.connection-b.connection)+(a.excess-b.excess)+a.cost-b.cost||a.span-b.span||a.ids.length-b.ids.length);
 if(subsets.length>budget.maxSubsets)omissions.add('federation-subset-limit');
 const cells=getCells(s.map);
 for(const subset of subsets.slice(0,budget.maxSubsets)){
  check();const selected=subset.ids.flatMap(i=>groups[i]),terminals=selected.map(x=>x.position),excluded=all.filter(x=>!selected.includes(x));
  const zero=new Set([...terminals,...stations,...existing].map(key));
  const nodes=cells.filter(c=>zero.has(key(c))||(!planetAt(s,c)&&!(c.kind==='Interspace'&&SHIPS.includes(c.sectorId))&&(ivits||oldPoints.every(x=>distance(x,c)>1))&&excluded.every(x=>distance(x.position,c)>1)));
  const byKey=new Map(nodes.map((c,i)=>[key(c),i]));
  const adj=nodes.map(c=>DIRECTIONS.flatMap(d=>{const i=byKey.get(key({q:c.q+d.q,r:c.r+d.r}));return i===undefined?[]:[i];}));
  const targetIndices=[...terminals,...existing].map(c=>byKey.get(key(c))!);
  const roots=nodes.map((c,i)=>({i,score:terminals.reduce((n,t)=>n+distance(c,t),0)})).sort((a,b)=>a.score-b.score||a.i-b.i);
  if(roots.length>budget.maxRoots)omissions.add('federation-root-limit');
  const routes=new Map<string,Axial[]>();
  const minimum=minimumFederationRoute(adj,new Set([...zero].flatMap(k=>byKey.has(k)?[byKey.get(k)!]:[])),targetIndices,check);
  if(minimum){const route=minimum.map(i=>({q:nodes[i].q,r:nodes[i].r})).sort((a,b)=>a.q-b.q||a.r-b.r);routes.set(route.map(key).join(';'),route);}
  for(const {i:root} of roots.slice(0,budget.maxRoots)){
   check();const costs=nodes.map(c=>zero.has(key(c))?0:1),dist=nodes.map(()=>Infinity),prev=nodes.map(()=>-1),done=new Set<number>();dist[root]=costs[root];
   const queue=[root];while(queue.length){
    const at=queue.shift()!;if(done.has(at))continue;done.add(at);
    for(const j of adj[at])if(!done.has(j)&&dist[at]+costs[j]<dist[j]){dist[j]=dist[at]+costs[j];prev[j]=at;if(costs[j]===0)queue.unshift(j);else queue.push(j);}
   }
   if(targetIndices.some(i=>i===undefined||!Number.isFinite(dist[i])))continue;
   const union=new Set<number>();for(let at of targetIndices)while(at!==-1){union.add(at);at=prev[at];}
   const route=[...union].filter(i=>!zero.has(key(nodes[i]))).map(i=>({q:nodes[i].q,r:nodes[i].r})).sort((a,b)=>a.q-b.q||a.r-b.r);
   routes.set(route.map(key).join(';'),route);
  }
  if(routes.size>budget.maxRoutes)omissions.add('federation-route-limit');
  for(const satellites of [...routes.values()].sort((a,b)=>a.length-b.length).slice(0,budget.maxRoutes))actions.push({type:'FORM_FEDERATION',playerId:id,turn:s.action.turn,revision:s.main.revision,structureIds:selected.map(x=>x.id).sort(),satellites});
 }
 // A minimum witness is retained for each examined subset (up to six terminal
 // groups). Rooted alternatives preserve different equally short footprints.
 actions.sort((a,b)=>(a as Extract<GameAction,{type:'FORM_FEDERATION'}>).satellites.length-(b as Extract<GameAction,{type:'FORM_FEDERATION'}>).satellites.length);
 omissions.add('federation-rooted-path-heuristic');
 return {actions,omissions:[...omissions]};
}
