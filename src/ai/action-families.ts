import type {GameAction} from '../game/actions.ts';
/** V26 semantic alternatives. Coordinates/token allocations remain bounded
 * representatives, but distinct effects must not collapse to enumeration order. */
export function strategicActionFamily(a:GameAction){
 return JSON.stringify([a.type,...['id','track','ship','action','to','academy','cover','boosterId','exchange','index','iconId','option','accept','powerExchange','useBrainstone'].map(k=>k in a?(a as unknown as Record<string,unknown>)[k]:null)]);
}
