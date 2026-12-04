import {createInterface} from 'node:readline';
import {Writable} from 'node:stream';
import {AccountStore,accountStorePath} from '../server/accounts.ts';
// Readline handles paste delimiters, cursor keys and editing without including
// terminal control sequences in the password. Its output is always muted.
let input:ReturnType<typeof createInterface>|undefined;
async function hidden(prompt:string):Promise<string>{
 if(!process.stdin.isTTY)throw new Error('관리자 비밀번호는 터미널에서 직접 입력하세요.');
 if(!input){
  const muted=new Writable({write(_chunk,_encoding,callback){callback();}});
  input=createInterface({input:process.stdin,output:muted,terminal:true,crlfDelay:Infinity,historySize:0});
  input.on('SIGINT',()=>input?.close());
 }
 const reader=input;
 return new Promise((resolve,reject)=>{
  const closed=()=>reject(new Error('입력이 취소되었습니다.'));
  reader.once('close',closed);
  reader.question('',value=>{reader.off('close',closed);process.stdout.write('\n');resolve(value);});
  process.stdout.write(prompt);
 });
}
try{
 const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--username')throw new Error('사용법: npm run accounts:admin -- --username admin');
 const password=await hidden('관리자 비밀번호 (12~128자, 화면에 표시하지 않음): ');
 if(password!==await hidden('비밀번호 확인: '))throw new Error('비밀번호가 일치하지 않습니다.');
 const file=accountStorePath();
 const user=await new AccountStore(file).bootstrap(args[1],password);
 console.log(`관리자 ${user.username} 생성 완료. 계정 저장 경로: ${file}`);
}catch(error){console.error(error instanceof Error?error.message:String(error));process.exitCode=1;}finally{input?.close();}
