import { roundScoringTile } from './scoring-tiles.ts';
import type { GameState,Structure } from './setup.ts';
import type { Player } from './factions.ts';
import type { Cost } from './main-state.ts';
import type { Axial } from '../map/hex.ts';
import { key } from '../map/hex.ts';
import { getCells } from '../map/state.ts';
import { distance } from '../map/layouts.ts';
import { hasInstitute,powerOptions,freeChargeOptions } from './power.ts';
export function ensure(condition:unknown,message:string):asserts condition {if(!condition)throw new Error(message);}
export const planetAt=(s:GameState,c:Axial)=>s.planetOverrides.find(x=>key(x.position)===key(c))?.planet??getCells(s.map).find(x=>key(x)===key(c))?.planet??null;
export const ownsTech=(s:GameState,id:string,tech:string)=>s.main.technologies[id].some(t=>t.id===tech&&!t.covered);
export function grant(s:GameState,p:Player,v:Cost):void {
  for(const k of ['credits','ore','knowledge','qic','vp'] as const){let amount=v[k]??0;
    if(k==='qic'&&p.factionId==='gleens'&&!s.main.academy[p.id].includes('qic')){p.resources.ore=Math.min(15,p.resources.ore+amount);continue;}
    p.resources[k]=Math.min(k==='credits'?30:k==='ore'||k==='knowledge'?15:Infinity,p.resources[k]+amount);
  }
  if(v.power)queueCharge(s,p,v.power);
}
export function pay(s:GameState,p:Player,cost:Cost,useBrainstone?:boolean):void {
  for(const k of ['ore','credits','knowledge','qic','vp'] as const){ensure(p.resources[k]>=(cost[k]??0),`${k} 자원이 부족합니다.`);p.resources[k]-=cost[k]??0;}
  if(cost.power){const multiplier=p.factionId==='nevlas'&&hasInstitute(s,p.id)?2:1;
    let n=Math.ceil(cost.power/multiplier);
    if(useBrainstone===true||(useBrainstone!==false&&p.power.bowls[2]<n&&p.power.brainstone===2)){ensure(p.power.brainstone===2,'III 구역 브레인스톤이 없습니다.');n=Math.max(0,n-3);p.power.brainstone=0;}
    ensure(p.power.bowls[2]>=n,'III 구역 파워가 부족합니다.');p.power.bowls[2]-=n;p.power.bowls[0]+=n;
  }
}
export function tokenCombinations(p:Player,n:number):[number,number,number,number][] {
  const out:[number,number,number,number][]=[];
  for(let brain=0;brain<=(typeof p.power.brainstone==='number'?1:0);brain++)for(let i=0;i<=Math.min(p.power.bowls[0],n-brain);i++)for(let j=0;j<=Math.min(p.power.bowls[1],n-brain-i);j++){
    const k=n-brain-i-j;if(k>=0&&k<=p.power.bowls[2])out.push([i,j,k,brain]);
  }return out.sort((a,b)=>b[0]-a[0]||b[1]-a[1]||a[3]-b[3]);
}
export function removeTokens(p:Player,n:number,tokens?:number[],gaia=false):void {
  const counts=tokens??tokenCombinations(p,n)[0];
  ensure(counts&&counts.length===4&&counts.every(v=>Number.isInteger(v)&&v>=0)&&counts.reduce((a,b)=>a+b,0)===n,'파워 토큰 선택이 올바르지 않습니다.');
  ensure(counts.slice(0,3).every((v,i)=>v<=p.power.bowls[i])&&counts[3]<=1&&(!counts[3]||typeof p.power.brainstone==='number'),'파워 토큰이 부족합니다.');
  for(let i=0;i<3;i++)p.power.bowls[i]-=counts[i];
  if(gaia)p.gaiaPower+=counts[0]+counts[1]+counts[2];
  if(counts[3])p.power.brainstone=gaia?'gaia':null;
}
export function colonyCounts(s:GameState,id:string) {
  const structures=s.structures.filter(x=>x.ownerId===id),colonies=structures.filter(x=>!x.shared),cells=getCells(s.map);
  const sectors=structures.map(x=>cells.find(c=>key(c)===key(x.position))).filter(c=>c&&c.kind!=='Interspace');
  const types=new Set([...colonies.map(x=>planetAt(s,x.position)),...s.main.virtualMines[id]]);
  return {mines:structures.filter(x=>x.type==='mine').length+s.main.virtualMines[id].length,trading:structures.filter(x=>x.type==='tradingStation').length,labs:structures.filter(x=>x.type==='researchLab').length,large:structures.filter(x=>['planetaryInstitute','academy'].includes(x.type)).length,gaia:colonies.filter(x=>planetAt(s,x.position)==='gaia').length,asteroid:structures.filter(x=>planetAt(s,x.position)==='asteroid').length+s.main.virtualMines[id].filter(x=>x==='asteroid').length,types:types.size,sectors:new Set(sectors.map(c=>c!.sectorId)).size,deep:new Set(sectors.filter(c=>c?.kind==='DeepSpace').map(c=>c!.sectorId)).size,federations:s.main.federationTokens[id].length};
}
/** Shared by final scoring and exported evaluation features. */
export function finalObjectiveValue(s:GameState,id:string,objective:string):number {
 const own=s.structures.filter(x=>x.ownerId===id);
 if(objective==='distance')return Math.max(0,...own.filter(x=>x.type==='planetaryInstitute').flatMap(pi=>own.filter(x=>x.type==='academy').map(ac=>distance(pi.position,ac.position))));
 if(objective==='structures')return own.length+s.main.virtualMines[id].length;
 if(objective==='federated')return new Set(s.main.federations.filter(f=>f.ownerId===id).flatMap(f=>f.structures)).size;
 if(objective==='satellites')return s.main.federations.filter(f=>f.ownerId===id).flatMap(f=>f.satellites).length+s.spaceStations.filter(x=>x.ownerId===id).length;
 return colonyCounts(s,id)[objective as 'gaia'|'types'|'sectors'|'deep'|'asteroid'];
}
export function structurePower(s:GameState,x:Structure):number {
  const p=s.players.find(p=>p.id===x.ownerId)!;
  return (x.type==='mine'?1:['tradingStation','researchLab'].includes(x.type)?2:ownsTech(s,p.id,'structure-power')?4:3)+(p.factionId==='bescods'&&hasInstitute(s,p.id)&&planetAt(s,x.position)==='titanium'?1:0)+(s.powerRings.some(r=>r.ownerId===p.id&&key(r.position)===key(x.position))?2:0);
}
export function offerPower(s:GameState,id:string,position:Axial):void {
  const start=s.playerOrder.indexOf(id),order=[...s.playerOrder.slice(start+1),...s.playerOrder.slice(0,start)];
  for(const playerId of order){const power=Math.max(0,...s.structures.filter(x=>x.ownerId===playerId&&distance(x.position,position)<=2).map(x=>structurePower(s,x)));const offer={playerId,power};if(power&&powerOptions(s,offer).length)s.action.pendingPower.push(offer);}
}
export function scoreEvent(s:GameState,p:Player,event:string,count=1):void {
  const scoring=s.main.roundScoring[s.round.number-1];
  const tile=scoring?roundScoringTile(scoring):undefined;
  if(tile?.event===event)p.resources.vp+=count*tile.vp;
  const tech:Record<string,[string,number]>={mine:['event-mine',3],research:['event-research',2],trading:['event-trading',3],terraform:['event-terraform',2],ship:['event-ship',4]};
  if(tech[event]&&ownsTech(s,p.id,tech[event][0]))p.resources.vp+=count*tech[event][1];
  if(event==='gaia'&&ownsTech(s,p.id,'gaia-vp'))p.resources.vp+=3;
}

export function queueCharge(s:GameState,p:Player,amount:number):void {
 const options=freeChargeOptions(p.power,amount);
 if(options.length>1)s.main.pending.push({kind:'charge',playerId:p.id,powerOptions:options});else if(options[0])p.power=options[0];
}
export function expandFederations(s:GameState,id:string):void {
 for(const f of s.main.federations.filter(f=>f.ownerId===id)){
  let added=true;while(added){added=false;const points=[...f.satellites,...(f.stations??[]),...f.structures.map(id=>s.structures.find(x=>x.id===id)!.position)];
   for(const x of s.structures.filter(x=>x.ownerId===id&&!f.structures.includes(x.id)))if(points.some(c=>distance(c,x.position)<=1)){f.structures.push(x.id);added=true;}
  }
 }
}
