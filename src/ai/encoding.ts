import {observeGame,OBSERVATION_VERSION} from './observation.ts';
import type {GameState} from '../game/setup.ts';
import {FACTIONS} from '../game/factions.ts';
import {TRACKS} from '../game/main-state.ts';
export const ENCODER_VERSION='strategic-vector-v1';
export const VECTOR_SIZE=4352;
/** Explicit player/research block + signed feature hashing of strategic state and
 * exact axial cells. This is a deterministic feature encoder, not a learned embedding. */
export function encodeGame(s:GameState,perspective?:string) {
 const o=observeGame(s,perspective),vector=Array<number>(VECTOR_SIZE).fill(0);
 const normalize=(start:number,end:number,weight:number)=>{const norm=Math.hypot(...vector.slice(start,end));if(norm)for(let i=start;i<end;i++)vector[i]=vector[i]/norm*weight;};
 o.state.players.forEach((p,i)=>{
  let offset=i*64;vector[offset++]=1;
  for(const k of ['ore','credits','knowledge','qic','vp'] as const)vector[offset++]=p.resources[k]/({ore:15,credits:30,knowledge:15,qic:10,vp:200}[k]);
  for(const track of TRACKS)vector[offset++]=p.research[track]/5;
  for(const n of p.power.bowls)vector[offset++]=n/20;
  vector[offset++]=p.gaiaPower/20;vector[offset++]=p.gaiaformers.available/3;
  for(const b of [null,0,1,2,'gaia'])vector[offset++]=p.power.brainstone===b?1:0;
  for(const f of FACTIONS)vector[offset++]=p.factionId===f.id?1:0;
  for(const count of Object.values(p.supply))vector[offset++]=count/8;
  for(const track of TRACKS)vector[offset++]=o.players[i].research.find(t=>t.track===track)!.canAdvance?1:0;
 });
 const relative=(v:string)=>o.relativePlayers.reduce((out,id,i)=>out.replaceAll(id,`seat${i}`),v);
 function hash(text:string){let n=2166136261;for(const c of text){n^=c.charCodeAt(0);n=Math.imul(n,16777619);}return n>>>0;}
 function add(start:number,path:string,value:number){const h=hash(relative(path));vector[start+h%2048]+=value*((h&0x80000000)?-1:1);}
 function walk(value:unknown,path:string){
  if(value===null||typeof value==='string'||typeof value==='boolean')add(256,`${path}=${String(value)}`,1);
  else if(typeof value==='number'){if(!Number.isFinite(value))throw new Error('유한하지 않은 관측 수치입니다.');add(256,path,Math.sign(value)*Math.log1p(Math.abs(value))/Math.log(101));}
  else if(Array.isArray(value))value.forEach((v,i)=>walk(v,`${path}/${i}`));
  else if(value&&typeof value==='object')for(const [k,v] of Object.entries(value).sort(([a],[b])=>a.localeCompare(b)))walk(v,`${path}/${k}`);
 }
 walk(o.state,'state');walk(o.players,'derived');
 for(const c of o.board){
  const pos=`${c.q},${c.r}`;add(2304,`${pos}/planet/${c.planet}`,1);add(2304,`${pos}/sector/${c.sectorId}/${c.kind}`,1);
  if(c.spaceshipId)add(2304,`${pos}/ship/${c.spaceshipId}`,1);
  for(const x of s.structures.filter(x=>x.position.q===c.q&&x.position.r===c.r))add(2304,`${pos}/structure/${x.ownerId}/${x.type}/${!!x.shared}`,2);
  for(const f of s.main.federations)if(f.satellites.some(x=>x.q===c.q&&x.r===c.r))add(2304,`${pos}/satellite/${f.ownerId}`,1);
 }
 normalize(0,256,2);normalize(256,2304,1);normalize(2304,4352,1);
 normalize(0,VECTOR_SIZE,1);
 return {version:ENCODER_VERSION,observationVersion:OBSERVATION_VERSION,vector,perspective:o.perspective,relativePlayers:o.relativePlayers};
}
