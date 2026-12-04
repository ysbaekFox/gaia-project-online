import type {GameState} from '../game/setup.ts';
import type {GameAction} from '../game/actions.ts';
import {powerOptions} from '../game/power.ts';
import {allowPurposefulTokenPurchase} from './token-purchase-policy.ts';

/** V12 user policy: first-round passive power is an opening investment, not
 * a random decline experiment. The engine still determines capacity and VP cost.
 * Keep every acceptance path (including Taklons timing/Brainstone choices). */
export function allowEarlyChargeAction(s:GameState,id:string,a:GameAction):boolean{
 if(a.type==='RESOLVE_POWER'&&!a.accept&&s.round.number===1&&s.action.pendingPower[0]?.playerId===id){
  return !powerOptions(s).some(option=>option.amount>0);
 }
 return allowPurposefulTokenPurchase(s,id,a);
}
