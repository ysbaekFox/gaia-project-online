import type {GameState} from '../src/game/setup.ts';
import {applyInitialPlacement} from '../src/game/setup.ts';
import type {GameAction} from '../src/game/actions.ts';
import {executeGameAction} from '../src/game/actions.ts';
import {structurePower} from '../src/game/effects.ts';
export function federationAudit(initial:GameState,steps:readonly unknown[]){
 let s=initial;const declarations:{playerId:string;round:number;threshold:number;power:number;finalPower:number;stationPower:number;structures:string[];satellites:number}[]=[];
 for(const raw of steps){const a=raw as GameAction|Parameters<typeof applyInitialPlacement>[1];
  if(a.type==='FORM_FEDERATION'){
   const p=s.players.find(p=>p.id===a.playerId)!;
   const threshold=p.factionId==='ivits'?7*(s.main.federationTokens[p.id].filter(t=>t.source!=='research').length+1):p.factionId==='xenos'&&s.structures.some(x=>x.ownerId===p.id&&x.type==='planetaryInstitute')?6:7;
   const next=executeGameAction(s,a),f=next.main.federations.find(f=>f.ownerId===p.id&&a.structureIds.every(id=>f.structures.includes(id)))!;
   declarations.push({playerId:p.id,round:s.round.number,threshold,power:s.structures.filter(x=>a.structureIds.includes(x.id)).reduce((n,x)=>n+structurePower(s,x),f.stations.length),finalPower:0,stationPower:f.stations.length,structures:[...a.structureIds],satellites:a.satellites.length});s=next;
  }else s=a.type==='place-initial-structure'?applyInitialPlacement(s,a):executeGameAction(s,a);
 }
 for(const d of declarations)d.finalPower=s.structures.filter(x=>d.structures.includes(x.id)).reduce((n,x)=>n+structurePower(s,x),d.stationPower);
 return declarations;
}
