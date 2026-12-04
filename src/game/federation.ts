import type { GameState } from './setup.ts';
import type { Player } from './factions.ts';
import type { Axial } from '../map/hex.ts';
import { key } from '../map/hex.ts';
import { distance } from '../map/layouts.ts';
import { getCells } from '../map/state.ts';
import { ensure,planetAt,structurePower,removeTokens,pay } from './effects.ts';
import { hasInstitute } from './power.ts';
export function connected(points:Axial[]):boolean {
 if(!points.length)return false;const seen=new Set([0]),queue=[0];for(const i of queue)points.forEach((p,j)=>{if(!seen.has(j)&&distance(points[i],p)<=1){seen.add(j);queue.push(j);}});return seen.size===points.length;
}
/** Exact vertex-weighted Steiner tree over the board. Terminal groups are adjacent colonies.
 * Satellite cost is 1, colony cost 0. DP combines terminal subsets, then shortest-path closure. */
// Geometry only: token allocations, resources and faction power are validated
// separately on every request. Include the bound: truncated searches may return Infinity.
const satelliteCache=new Map<string,number>();
let satelliteHits=0,satelliteMisses=0;
export const federationGeometryCacheStats=()=>({hits:satelliteHits,misses:satelliteMisses,size:satelliteCache.size});
function minimumSatellites(nodes:Axial[],terminals:Axial[],limit:number):number {
 const signature=JSON.stringify([nodes.map(key).sort(),terminals.map(key).sort(),limit]);
 if(satelliteCache.has(signature)){satelliteHits++;return satelliteCache.get(signature)!;}
 satelliteMisses++;const value=computeMinimumSatellites(nodes,terminals,limit);
 if(satelliteCache.size>=128)satelliteCache.delete(satelliteCache.keys().next().value!);
 satelliteCache.set(signature,value);return value;
}
function computeMinimumSatellites(nodes:Axial[],terminals:Axial[],limit:number):number {
 const groups:Axial[][]=[];const remaining=[...terminals];while(remaining.length){const g=[remaining.pop()!];for(const p of g)for(let i=remaining.length-1;i>=0;i--)if(distance(p,remaining[i])<=1)g.push(remaining.splice(i,1)[0]);groups.push(g);}
 if(groups.length===1)return 0;
 const costs=nodes.map(n=>terminals.some(t=>key(t)===key(n))?0:1),adj=nodes.map(n=>nodes.flatMap((m,i)=>distance(n,m)===1?[i]:[]));
 const count=2**groups.length;ensure(groups.length<20,'연결 그룹이 너무 많습니다. 연방 후보를 줄여 주세요.');
 const dp=new Map<number,Float64Array>();
 for(let mask=1;mask<count;mask++){
   const row=new Float64Array(nodes.length).fill(Infinity);
   if((mask&(mask-1))===0){const g=groups[Math.log2(mask)];nodes.forEach((n,i)=>{if(g.some(t=>key(t)===key(n)))row[i]=0;});}
   for(let sub=(mask-1)&mask;sub;sub=(sub-1)&mask){const other=mask^sub;if(sub>other)continue;const a=dp.get(sub)!,b=dp.get(other)!;for(let i=0;i<nodes.length;i++)row[i]=Math.min(row[i],a[i]+b[i]-costs[i]);}
   const visited=new Set<number>();for(let k=0;k<nodes.length;k++){let at=-1,best=limit+1;for(let i=0;i<nodes.length;i++)if(!visited.has(i)&&row[i]<best){at=i;best=row[i];}if(at<0)break;visited.add(at);for(const j of adj[at])row[j]=Math.min(row[j],best+costs[j]);}
   dp.set(mask,row);
 }return Math.min(...dp.get(count-1)!);
}
export function formFederation(s:GameState,p:Player,ids:string[],satellites:Axial[],tokens?:number[]):void {
 ensure(Array.isArray(ids)&&Array.isArray(satellites)&&new Set(ids).size===ids.length&&new Set(satellites.map(key)).size===satellites.length,'연방 선택이 중복되거나 올바르지 않습니다.');
 const selected=ids.map(id=>s.structures.find(x=>x.id===id&&x.ownerId===p.id));ensure(selected.every(Boolean)&&selected.length,'내 구조물을 선택하세요.');
 const structures=selected.filter(x=>!!x),ivits=p.factionId==='ivits',old=s.main.federations.filter(f=>f.ownerId===p.id);
 const oldPositions=old.flatMap(f=>[...f.satellites,...(f.stations??[]),...f.structures.map(id=>s.structures.find(x=>x.id===id)!.position)]);
 if(!ivits)ensure(structures.every(x=>!old.some(f=>f.structures.includes(x.id)))&&[...structures.map(x=>x.position),...satellites].every(c=>oldPositions.every(o=>distance(c,o)>1)),'기존 연방을 재사용하거나 인접할 수 없습니다.');
 if(ivits)ensure(old.every(f=>f.structures.every(id=>ids.includes(id))),'기존 연방을 함께 확장해야 합니다.');
 const existingSat=ivits?old.flatMap(f=>f.satellites):[];
 const cells=getCells(s.map),empty=cells.filter(c=>!planetAt(s,c)&&!(c.kind==='Interspace'&&['twilight','eclipse','rebellion','tfmars'].includes(c.sectorId)));
 ensure(satellites.every(c=>Number.isInteger(c.q)&&Number.isInteger(c.r)&&empty.some(e=>key(e)===key(c))&&!existingSat.some(e=>key(e)===key(c))),'위성은 비어 있는 우주 칸에 놓아야 합니다.');
 const stations:Axial[]=[];if(ivits){const candidates=s.spaceStations.filter(x=>x.ownerId===p.id).map(x=>x.position);let changed=true;while(changed){changed=false;const reached=[...structures.map(x=>x.position),...satellites,...existingSat,...stations];for(const c of candidates)if(!stations.some(x=>key(x)===key(c))&&reached.some(x=>distance(x,c)<=1)){stations.push(c);changed=true;}}}
 ensure(satellites.every(c=>!stations.some(x=>key(x)===key(c))),'자기 정거장에는 위성을 겹쳐 놓지 않습니다.');
 const points=[...structures.map(x=>x.position),...satellites,...existingSat,...stations];ensure(connected(points),'연방 전체가 연결되어야 합니다.');
 ensure(s.structures.filter(x=>x.ownerId===p.id&&!ids.includes(x.id)).every(x=>points.every(c=>distance(c,x.position)>1)),'직접 연결된 자기 행성도 연방에 포함하세요.');
 const threshold=ivits?7*(s.main.federationTokens[p.id].filter(t=>t.source!=='research').length+1):p.factionId==='xenos'&&hasInstitute(s,p.id)?6:7;
 const power=structures.reduce((n,x)=>n+structurePower(s,x),stations.length);ensure(power>=threshold,`연방 파워 ${threshold}가 필요합니다.`);
 // Removing any satellite must not leave a qualifying connected component with fewer colonies.
 for(let i=0;i<satellites.length;i++){const left=points.filter(c=>key(c)!==key(satellites[i])),remaining=[...left];while(remaining.length){const group=[remaining.pop()!];for(const c of group)for(let j=remaining.length-1;j>=0;j--)if(distance(c,remaining[j])<=1)group.push(remaining.splice(j,1)[0]);const value=structures.filter(x=>group.some(c=>key(c)===key(x.position))).reduce((n,x)=>n+structurePower(s,x),stations.filter(x=>group.some(c=>key(c)===key(x))).length);ensure(value<threshold,'불필요한 행성·위성을 제외하세요.');}}
 const terminals=[...structures.map(x=>x.position),...stations,...existingSat];
 const allowed=empty.filter(c=>ivits||oldPositions.every(o=>distance(c,o)>1));const nodes=[...new Map([...allowed,...terminals].map(c=>[key(c),c])).values()];
 ensure(minimumSatellites(nodes,terminals,satellites.length)>=satellites.length,'더 적은 위성으로 연결할 수 있습니다.');
 if(ivits)pay(s,p,{qic:satellites.length});else removeTokens(p,satellites.length,tokens);
 if(ivits)s.main.federations=s.main.federations.filter(f=>f.ownerId!==p.id);
 s.main.federations.push({ownerId:p.id,structures:[...ids],satellites:[...existingSat,...satellites.map(c=>({...c}))],stations:stations.map(c=>({...c}))});
}
