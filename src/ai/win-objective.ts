/** Joint winners all win. VP never compensates for a smaller win estimate. */
export const WIN_VALUE_VERSION='win-first-v1';
export const WIN_TARGET='win-and-final-vp-v1';
export function terminalWins(scores:number[]){
 if(scores.length<2||scores.length>4||!scores.every(Number.isFinite))throw new Error('잘못된 최종 승점');
 const top=Math.max(...scores);return scores.map(v=>Number(v===top));
}
export function compareWinFirst(a:{win:number;vp:number},b:{win:number;vp:number}){
 return a.win-b.win||a.vp-b.vp;
}
export function selectWinFirst<T extends {visits:number;sum:number[];vpSum:number[];prior:number}>(children:T[],actor:number,parentVisits:number):T {
 const score=(c:T)=>({win:c.sum[actor]/Math.max(1,c.visits)+1.1*c.prior*Math.sqrt(Math.max(1,parentVisits))/(1+c.visits),vp:c.vpSum[actor]/Math.max(1,c.visits)});
 return children.reduce((best,c)=>compareWinFirst(score(c),score(best))>0?c:best);
}
