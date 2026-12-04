import type {ValueEvaluator} from './search.ts';
import type {GameState} from '../game/setup.ts';
/** Scope this to ONE decision with fixed weights and immutable search states.
 * A policy response contains all value heads, so a later leaf evaluation can reuse it.
 * Requests with different candidate order never reuse each other's policy logits.
 * Rejections are evicted, and a new decision receives a fresh cache.
 */
export function cacheEvaluator(evaluate:ValueEvaluator):ValueEvaluator {
 type Prediction=Awaited<ReturnType<ValueEvaluator>>;
 type Entry={value?:Promise<Prediction>;policies:Map<string,Promise<Prediction>>};
 const cache=new WeakMap<GameState,Entry>();
 return (state,actions,afterStates)=>{
  let entry=cache.get(state);if(!entry){entry={policies:new Map()};cache.set(state,entry);}
  const actionKey=actions?JSON.stringify(actions):undefined;
  const previous=actionKey===undefined?entry.value:entry.policies.get(actionKey);
  if(previous)return previous;
  const result=Promise.resolve().then(()=>evaluate(state,actions,afterStates));
  if(actionKey!==undefined)entry.policies.set(actionKey,result);
  entry.value??=result;
  const current=entry;
  void result.catch(()=>{if(current.value===result)delete current.value;if(actionKey!==undefined&&current.policies.get(actionKey)===result)current.policies.delete(actionKey);});
  return result;
 };
}
