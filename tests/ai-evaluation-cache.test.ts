import test from 'node:test';
import assert from 'node:assert/strict';
import {cacheEvaluator} from '../src/ai/evaluation-cache.ts';
import {createGameSetup} from '../src/game/setup.ts';
const state=()=>createGameSetup({rulesMode:'base',playerCount:2,seed:'evaluation-cache'});
const actions=[{type:'END_TURN' as const,playerId:'p1',turn:1,revision:1},{type:'PASS' as const,playerId:'p1',turn:1,revision:1}];
test('decision-local evaluations reuse all value heads and preserve candidate ordering',async()=>{
 let calls=0;const evaluate=cacheEvaluator(async(s,a)=>{calls++;return {values:[1,2],wins:[.3,.7],returns:[.1,.2],device:'cpu',...(a?{policy:a.map(x=>x.type==='PASS'?10:20)}:{})};});
 const s=state(),[a,b]=await Promise.all([evaluate(s,actions),evaluate(s,structuredClone(actions))]);assert.equal(calls,1);assert.deepEqual(a,b);assert.deepEqual((await evaluate(s)).values,a.values);assert.equal(calls,1);
 assert.deepEqual((await evaluate(s,[...actions].reverse())).policy,[10,20]);assert.equal(calls,2);
 await evaluate(structuredClone(s),actions);assert.equal(calls,3);
});
test('value-only cache cannot answer a policy request; failures can be retried',async()=>{
 const s=state();let calls=0;const evaluate=cacheEvaluator(async(_,a)=>{if(++calls===1)throw new Error('temporary failure');return {values:[0,0],device:'cpu',...(a?{policy:[1,2]}:{})};});
 await assert.rejects(evaluate(s),/temporary failure/);await evaluate(s);assert.equal(calls,2);assert.deepEqual((await evaluate(s,actions)).policy,[1,2]);assert.equal(calls,3);
});
test('separate decisions and changed state identities never share predictions',async()=>{
 const s=state();let calls=0;const base=async()=>{calls++;return {values:[calls,0],device:'cpu'};};const first=cacheEvaluator(base),second=cacheEvaluator(base);
 assert.equal((await first(s)).values[0],1);assert.equal((await second(s)).values[0],2);assert.equal((await first({...s})).values[0],3);
});
