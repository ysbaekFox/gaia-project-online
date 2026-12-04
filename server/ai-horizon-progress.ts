import type {HorizonCoverage} from '../src/ai/round-horizon.ts';
export interface HorizonProgress {decisions:number;nextCandidates:number;nextReached:number;deepCandidates:number;deepReached:number;samples:number;timeouts:number;nextRate:number|null;deepRate:number|null}
/** Aggregate each committed root once. Round 6 has no R+1 denominator; round 5 has no R+2. */
export function horizonCounter(){
 const total={decisions:0,nextCandidates:0,nextReached:0,deepCandidates:0,deepReached:0,samples:0,timeouts:0};
 return {add(c:HorizonCoverage){total.decisions++;total.samples+=c.sampleCount;total.timeouts+=c.timeouts;if(c.startRound<6){total.nextCandidates+=c.candidateCount;total.nextReached+=c.nextRoundCandidates;}if(c.startRound<5){total.deepCandidates+=c.candidateCount;total.deepReached+=c.twoRoundCandidates;}},snapshot():HorizonProgress{return {...total,nextRate:total.nextCandidates?total.nextReached/total.nextCandidates:null,deepRate:total.deepCandidates?total.deepReached/total.deepCandidates:null};}};
}
