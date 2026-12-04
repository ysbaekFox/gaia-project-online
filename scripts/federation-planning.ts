import type {GameState} from '../src/game/setup.ts';
import {structurePower} from '../src/game/effects.ts';
import {distance} from '../src/map/layouts.ts';

/** Strategic preference only: every actual federation still goes through the rules engine. */
export function federationPlanningValue(s:GameState,id:string):number {
 const p=s.players.find(p=>p.id===id)!;
 // Ivits extend one federation, so reserving separate groups is not their strategy.
 if(p.factionId==='ivits')return 0;
 const own=s.structures.filter(x=>x.ownerId===id),old=s.main.federations.filter(f=>f.ownerId===id);
 const threshold=p.factionId==='xenos'&&own.some(x=>x.type==='planetaryInstitute')?6:7;
 const used=new Set(old.flatMap(f=>f.structures));
 const oldPositions=old.flatMap(f=>[...f.satellites,...f.stations,...own.filter(x=>f.structures.includes(x.id)).map(x=>x.position)]);
 const candidates=own.filter(x=>!used.has(x.id)&&oldPositions.every(c=>distance(c,x.position)>1));
 const remaining=[...candidates],groups:typeof candidates[]=[];
 while(remaining.length){const group=[remaining.pop()!];for(const x of group)for(let i=remaining.length-1;i>=0;i--)if(distance(x.position,remaining[i].position)<=1)group.push(remaining.splice(i,1)[0]);groups.push(group);}
 const future=Math.max(0,6-s.round.number)/5;
 const excess=old.reduce((sum,f)=>sum+Math.max(0,own.filter(x=>f.structures.includes(x.id)).reduce((n,x)=>n+structurePower(s,x),0)-threshold),0);
 let value=-excess*40*Math.max(.3,future);
 for(const group of groups){const power=group.reduce((n,x)=>n+structurePower(s,x),0);value+=(Math.min(power,threshold)*2-Math.max(0,power-threshold)*60)*future;}
 // Reward a nearby second component that can complete a small federation; never count this as legality.
 const pairs=groups.flatMap((a,i)=>groups.slice(i+1).map(b=>({a,b,power:[...a,...b].reduce((n,x)=>n+structurePower(s,x),0),gap:Math.min(...a.flatMap(x=>b.map(y=>distance(x.position,y.position))))}))).filter(x=>x.power<=threshold&&x.gap<=3).sort((a,b)=>(threshold-a.power)*4+a.gap-((threshold-b.power)*4+b.gap));
 const paired=new Set<typeof candidates>();for(const pair of pairs)if(!paired.has(pair.a)&&!paired.has(pair.b)){value+=pair.power*(4-pair.gap)*future;paired.add(pair.a);paired.add(pair.b);}
 return value;
}
