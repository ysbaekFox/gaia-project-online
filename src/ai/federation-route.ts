/** Minimum vertex-cost connector for a bounded set of colony groups. Returns a
 * witness, not permission to federate: adjacency, power and payment stay in the
 * game engine. Zero-cost nodes include colonies and Hive stations/satellites. */
export function minimumFederationRoute(adj:number[][],zero:Set<number>,targets:number[],check:()=>void):number[]|undefined {
 if(targets.some(i=>i===undefined))return;
 const remaining=new Set(zero),components:number[][]=[];
 while(remaining.size){
  const group=[remaining.values().next().value!];remaining.delete(group[0]);
  for(const i of group)for(const j of adj[i])if(remaining.delete(j))group.push(j);
  if(group.some(i=>targets.includes(i)))components.push(group);
 }
 // Keep exponential work bounded even for a fragmented Hive extension.
 if(!components.length||components.length>6)return;
 const n=adj.length,count=1<<components.length,cost=adj.map((_,i)=>zero.has(i)?0:1);
 const rows:Float64Array[]=[],previous:Int32Array[]=[],splits:Int32Array[]=[];
 for(let mask=1;mask<count;mask++){
  check();const row=new Float64Array(n).fill(Infinity),prev=new Int32Array(n).fill(-1),split=new Int32Array(n);
  if((mask&(mask-1))===0)for(const i of components[Math.log2(mask)])row[i]=0;
  for(let sub=(mask-1)&mask;sub;sub=(sub-1)&mask){
   const other=mask^sub;if(sub>other)continue;
   for(let i=0;i<n;i++){const d=rows[sub][i]+rows[other][i]-cost[i];if(d<row[i]){row[i]=d;split[i]=sub;}}
  }
  // Integer buckets implement multi-source Dijkstra, including zero-cost nodes.
  const buckets:number[][]=Array.from({length:n+1},()=>[]);
  for(let i=0;i<n;i++)if(row[i]<=n)buckets[row[i]].push(i);
  for(let d=0;d<=n;d++){
   if(d%16===0)check();
   for(let k=0;k<buckets[d].length;k++){
    const i=buckets[d][k];if(row[i]!==d)continue;
    for(const j of adj[i])if(d+cost[j]<row[j]){row[j]=d+cost[j];prev[j]=i;split[j]=0;if(row[j]<=n)buckets[row[j]].push(j);}
   }
  }
  rows[mask]=row;previous[mask]=prev;splits[mask]=split;
 }
 const full=count-1;let root=0;for(let i=1;i<n;i++)if(rows[full][i]<rows[full][root])root=i;
 if(!Number.isFinite(rows[full][root]))return;
 const route=new Set<number>(),seen=new Set<string>(),stack=[[full,root]];
 while(stack.length){
  const [mask,i]=stack.pop()!,key=`${mask}:${i}`;if(seen.has(key))continue;seen.add(key);
  if(!zero.has(i))route.add(i);
  const prev=previous[mask][i],sub=splits[mask][i];
  if(prev>=0)stack.push([mask,prev]);else if(sub)stack.push([sub,i],[mask^sub,i]);
 }
 return [...route];
}
