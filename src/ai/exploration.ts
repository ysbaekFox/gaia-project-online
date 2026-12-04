import type {ExplorationSettings} from './types.ts';
import {AiDecisionError} from './types.ts';

export const defaultExploration=():ExplorationSettings=>({version:'self-play-exploration-v1',candidateFraction:.25,earlyTemperature:1,lateTemperature:.25,coolingRound:4});
export function validateExploration(e:ExplorationSettings){
 if(e.version!=='self-play-exploration-v1'||!Number.isFinite(e.candidateFraction)||e.candidateFraction<0||e.candidateFraction>1||
  ![e.earlyTemperature,e.lateTemperature].every(t=>Number.isFinite(t)&&t>=0&&t<=2)||e.lateTemperature>e.earlyTemperature||
  !Number.isInteger(e.coolingRound)||e.coolingRound<1||e.coolingRound>6)throw new AiDecisionError('incompatible-policy','자가 대국 탐색 설정이 올바르지 않습니다.');
}
export function shuffle<T>(items:readonly T[],random:()=>number):T[]{
 const result=[...items];for(let i=result.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}return result;
}
/** Reserve slots beyond the greedy cutoff, without duplicates or removing the best candidate. */
export function diverseCandidates<T>(ranked:readonly T[],limit:number,fraction:number,random:()=>number){
 const size=Math.min(limit,ranked.length),slots=Math.min(Math.max(0,size-1),Math.ceil(size*fraction));
 if(!slots||ranked.length<=size)return {candidates:ranked.slice(0,size),randomCandidates:[] as T[]};
 const randomCandidates=shuffle(ranked.slice(size),random).slice(0,slots);
 return {candidates:[...ranked.slice(0,size-randomCandidates.length),...randomCandidates],randomCandidates};
}
/** Temperature zero is argmax; use max-scaled weights to avoid overflow. */
export function visitProbabilities(visits:readonly number[],temperature:number):number[]{
 const max=Math.max(0,...visits);if(!max)return visits.map(()=>0);
 if(temperature===0){const best=visits.indexOf(max);return visits.map((_,i)=>i===best?1:0);}
 const weights=visits.map(n=>n>0?Math.exp(Math.log(n/max)/temperature):0),total=weights.reduce((a,b)=>a+b,0);
 return weights.map(w=>w/total);
}
export function sampleIndex(probabilities:readonly number[],random:()=>number){
 let remaining=random();for(let i=0;i<probabilities.length;i++){remaining-=probabilities[i];if(remaining<0)return i;}
 for(let i=probabilities.length-1;i>=0;i--)if(probabilities[i]>0)return i;
 return -1;
}

/** Every newly expanded child receives one forced visit. That visit alone is not
 * evidence that an extremely low-prior move is as good as a high-prior move.
 * Retain raw visits separately; use revisits plus one total unit of visited prior. */
export const EVIDENCE_POLICY_TARGET='search-evidence-prior-v1';
export function evidencePolicyWeights(rows:readonly {visits:number;prior:number}[]):number[]{
 if(rows.some(r=>!Number.isInteger(r.visits)||r.visits<0||!Number.isFinite(r.prior)||r.prior<0))throw new Error('잘못된 탐색 근거');
 const visited=rows.filter(r=>r.visits>0),total=visited.reduce((n,r)=>n+r.prior,0);
 return rows.map(r=>r.visits?Math.max(0,r.visits-1)+(total?r.prior/total:1/visited.length):0);
}
export function validatedEvidencePolicy(rows:readonly {visits:number;prior:number;policyWeight?:number}[]):number[]{
 const expected=evidencePolicyWeights(rows);
 if(!expected.some(w=>w>0)||rows.some((r,i)=>!Number.isFinite(r.policyWeight)||Math.abs(r.policyWeight!-expected[i])>1e-9))throw new Error('탐색 근거 표적 누락 또는 불일치');
 return expected;
}
