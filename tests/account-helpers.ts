import {Readable} from 'node:stream';
import type {Server} from 'node:http';
export async function http(server:Server,method:string,url:string,body?:unknown,headers:Record<string,string>={}){
 const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]) as any;req.method=method;req.url=url;req.headers={host:'localhost','content-type':'application/json',...headers};
 return new Promise<{status:number;body:any;headers:Record<string,string>}>((resolve,reject)=>{
  let status=200;const output:Record<string,string>={};const res={setHeader(k:string,v:string){output[k.toLowerCase()]=v;},writeHead(c:number,h:Record<string,string>){status=c;Object.assign(output,h);},end(raw:Buffer|string){try{resolve({status,body:JSON.parse(String(raw)),headers:output});}catch(e){reject(e);}}};
  server.emit('request',req,res as any);
 });
}
export function client(server:Server){
 let cookie='',csrf='';
 return async(method:string,url:string,body?:unknown,token?:string)=>{
  const result=await http(server,method,url,body,{cookie,'x-csrf-token':csrf,...(token?{authorization:`Bearer ${token}`}:{})});
  if(result.headers['set-cookie'])cookie=result.headers['set-cookie'].split(';')[0];if(result.body.csrfToken)csrf=result.body.csrfToken;return result;
 };
}
