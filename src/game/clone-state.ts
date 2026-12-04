import type {GameState} from './setup.ts';

/** GameState is JSON data. Copy its arrays/objects directly instead of serializing
 * through the worker-transfer machinery. Preserve aliases, cycles and undefined;
 * unfamiliar object types retain structuredClone semantics via the fallback. */
export function cloneGameState(state:GameState):GameState {
 const seen=new Map<object,unknown>();
 function copy(value:any):any {
  if(value===null||typeof value!=='object')return value;
  if(seen.has(value))return seen.get(value);
  const proto=Object.getPrototypeOf(value);
  if(!Array.isArray(value)&&proto!==Object.prototype&&proto!==null){const result=structuredClone(value);seen.set(value,result);return result;}
  const result:any=Array.isArray(value)?new Array(value.length):{};seen.set(value,result);
  for(const key of Object.keys(value)){
   const next=copy(value[key]);if(key==='__proto__')Object.defineProperty(result,key,{value:next,enumerable:true,writable:true,configurable:true});else result[key]=next;
  }
  return result;
 }
 return copy(state);
}
