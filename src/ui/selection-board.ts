/** Stay on research only while a technology/research follow-up remains. */
export function selectionBoard(previous:string|undefined,next:string|undefined):'map'|'research'|undefined{
 if(next==='technology'||next==='research')return 'research';
 if(previous==='technology'||previous==='research')return 'map';
 return undefined;
}
