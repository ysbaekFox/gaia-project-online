import type {RecordedAction} from '../game/replay.ts';
export const ACTION_ENCODER_VERSION='action-features-v1';
export const ACTION_VECTOR_SIZE=256;
const transient=new Set(['playerId','ownerId','turn','revision','stepIndex','holdTurn','cost','rewards']);
/** Semantic action features, independent of request revisions or absolute player IDs.
 * State and action are both inputs; coordinates, technology IDs and token choices remain. */
export function encodeAction(action:RecordedAction):number[]{
 const out=Array<number>(ACTION_VECTOR_SIZE).fill(0);
 function add(path:string,value:number){let h=2166136261;for(const c of path){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}h>>>=0;out[h%out.length]+=value*((h&0x80000000)?-1:1);}
 function walk(v:unknown,path:string){
  if(typeof v==='number'){if(!Number.isFinite(v))throw new Error('잘못된 행동 수치');add(path,Math.sign(v)*Math.log1p(Math.abs(v))/5);}
  else if(v===null||typeof v==='string'||typeof v==='boolean')add(`${path}=${v}`,1);
  else if(Array.isArray(v))v.forEach((x,i)=>walk(x,`${path}/${i}`));
  else if(v&&typeof v==='object')for(const [k,x] of Object.entries(v).sort(([a],[b])=>a.localeCompare(b)))if(!transient.has(k))walk(x,`${path}/${k}`);
 }
 walk(action,'action');const norm=Math.hypot(...out);return norm?out.map(v=>v/norm):out;
}
