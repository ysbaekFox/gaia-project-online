import {openSync,readSync,closeSync} from 'node:fs';
import {StringDecoder} from 'node:string_decoder';
/** Bounded second pass over large encoded datasets. */
export function* readJsonLines(path:string):Generator<any>{
 const fd=openSync(path,'r'),buffer=Buffer.alloc(65536),decoder=new StringDecoder('utf8');let pending='';
 try{let n:number;while((n=readSync(fd,buffer,0,buffer.length,null))>0){pending+=decoder.write(buffer.subarray(0,n));let end:number;while((end=pending.indexOf('\n'))>=0){const line=pending.slice(0,end);pending=pending.slice(end+1);if(line.trim())yield JSON.parse(line);}}
  pending+=decoder.end();if(pending.trim())yield JSON.parse(pending);
 }finally{closeSync(fd);}
}
