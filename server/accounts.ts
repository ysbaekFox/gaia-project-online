import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
export function accountStorePath(roomFile=process.env.ROOM_STORE??resolve('.local/rooms.json')){return resolve(process.env.ACCOUNT_STORE??resolve(dirname(roomFile),'accounts.json'));}
import type {AccountView} from '../src/account.ts';
export class AccessError extends Error {status:number;constructor(status:number,message:string){super(message);this.status=status;}}
interface Account extends AccountView {salt:string;passwordHash:string;version:number}
interface Session {accountId:string;version:number;csrf:string;expires:number}
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const publicAccount=({id,username,role,disabled,mustChangePassword}:Account):AccountView=>({id,username,role,disabled,mustChangePassword});
const normalize=(s:unknown)=>typeof s==='string'?s.trim().normalize('NFC').toLowerCase():'';
function username(s:unknown){const n=normalize(s);if(!/^[a-z0-9가-힣][a-z0-9가-힣_.-]{1,31}$/u.test(n))throw new AccessError(400,'아이디는 한글·영문·숫자·._-로 2~32자이며, 첫 글자는 한글·영문·숫자여야 합니다.');return n;}
function password(s:unknown):asserts s is string {if(typeof s!=='string'||s.length<12||s.length>128)throw new AccessError(400,'비밀번호는 12~128자로 입력하세요.');}
let hashing=0;
async function derive(value:string,salt:string):Promise<Buffer>{
 if(hashing>=2)throw new AccessError(429,'로그인 요청이 많습니다. 잠시 후 다시 시도하세요.');hashing++;
 try{return await new Promise((resolve,reject)=>scrypt(value,Buffer.from(salt,'hex'),64,{N:131072,r:8,p:1,maxmem:256*1024*1024},(e,key)=>e?reject(e):resolve(key)));}finally{hashing--;}
}
export class AccountStore {
 readonly file:string;readonly sessionMs:number;readonly now:()=>number;
 private sessions=new Map<string,Session>();
 private attempts=new Map<string,{count:number;until:number}>();
 constructor(file:string,{now=Date.now,sessionMs=12*60*60*1000}: {now?:()=>number;sessionMs?:number}={}){this.file=file;this.now=now;this.sessionMs=sessionMs;this.load();}
 private load():Account[]{if(!existsSync(this.file))return [];const data=JSON.parse(readFileSync(this.file,'utf8'));if(data.schemaVersion!==1||!Array.isArray(data.accounts))throw new Error('계정 저장 파일 형식이 올바르지 않습니다.');return data.accounts;}
 private save(accounts:Account[]){mkdirSync(dirname(this.file),{recursive:true});const temp=`${this.file}.${process.pid}.tmp`;writeFileSync(temp,JSON.stringify({schemaVersion:1,accounts}),{mode:0o600});renameSync(temp,this.file);}
 private admin(actor:string,accounts=this.load()){const a=accounts.find(a=>a.id===actor);if(!a||a.disabled||a.mustChangePassword||a.role!=='admin')throw new AccessError(403,'관리자만 사용할 수 있습니다.');return a;}
 get(id:string){const a=this.load().find(a=>a.id===id);return a?publicAccount(a):undefined;}
 isAdmin(id:string|undefined){const a=id?this.get(id):undefined;return !!a&&a.role==='admin'&&!a.disabled&&!a.mustChangePassword;}
 list(actor:string){const accounts=this.load();this.admin(actor,accounts);return accounts.map(publicAccount);}
 async bootstrap(name:string,secret:string){return this.add(name,secret,'admin',false);}
 private async add(name:string,secret:string,role:'admin'|'user',mustChangePassword:boolean,actor?:string){
 const normalized=username(name);password(secret);if(actor)this.admin(actor);
 if(this.load().some(a=>a.username===normalized))throw new AccessError(409,'이미 사용 중인 아이디입니다.');
 const salt=randomBytes(16).toString('hex'),passwordHash=(await derive(secret,salt)).toString('hex');
 const accounts=this.load();if(actor)this.admin(actor,accounts);if(accounts.some(a=>a.username===normalized))throw new AccessError(409,'이미 사용 중인 아이디입니다.');
 const a:Account={id:randomBytes(16).toString('hex'),username:normalized,role,disabled:false,mustChangePassword,salt,passwordHash,version:1};accounts.push(a);this.save(accounts);return publicAccount(a);
 }
 async create(actor:string,name:string){const temporaryPassword=randomBytes(18).toString('base64url');return {user:await this.add(name,temporaryPassword,'user',true,actor),temporaryPassword};}
 private throttle(key:string,limit:number){
 const now=this.now();for(const [k,v]of this.attempts)if(v.until<=now)this.attempts.delete(k);
 let v=this.attempts.get(key);if(!v){if(this.attempts.size>=2000)throw new AccessError(429,'잠시 후 다시 로그인하세요.');v={count:0,until:now+15*60*1000};this.attempts.set(key,v);}
 if(++v.count>limit)throw new AccessError(429,'로그인 시도가 너무 많습니다. 15분 후 다시 시도하세요.');
 }
 private issue(a:Account){
 for(const [key,s]of this.sessions)if(s.expires<=this.now())this.sessions.delete(key);
 const own=[...this.sessions].filter(([,s])=>s.accountId===a.id);if(own.length>=10)this.sessions.delete(own[0][0]);
 const token=randomBytes(32).toString('hex'),session={accountId:a.id,version:a.version,csrf:randomBytes(32).toString('hex'),expires:this.now()+this.sessionMs};
 this.sessions.set(digest(token),session);return {token,csrfToken:session.csrf,user:publicAccount(a)};
 }
 async login(name:unknown,secret:unknown,ip:string){
 const accounts=this.load();
 if(accounts.length===0)throw new AccessError(503,'서버에 로그인 계정이 준비되지 않았습니다. 관리자 계정 생성 여부와 계정 저장 경로를 확인하세요.');
 const normalized=normalize(name);this.throttle(`ip:${ip}`,50);this.throttle(`account:${normalized.slice(0,128)}`,10);
 if(typeof secret!=='string'||secret.length>128)throw new AccessError(401,'아이디 또는 비밀번호가 올바르지 않습니다.');
 const a=accounts.find(a=>a.username===normalized),key=await derive(secret,a?.salt??'00'.repeat(16));
 const correct=timingSafeEqual(key,Buffer.from(a?.passwordHash??'00'.repeat(64),'hex'));
 const current=a&&this.load().find(x=>x.id===a.id);
 if(!a||!current||!correct||current.disabled||a.version!==current.version)throw new AccessError(401,'아이디 또는 비밀번호가 올바르지 않습니다.');
 this.attempts.delete(`account:${normalized}`);return this.issue(current);
 }
 authenticate(token:string|undefined){
 if(!token||!/^[a-f0-9]{64}$/.test(token))throw new AccessError(401,'로그인이 필요합니다.');
 const s=this.sessions.get(digest(token)),a=s&&this.load().find(a=>a.id===s.accountId);
 if(!s||!a||s.expires<=this.now()||a.disabled||a.version!==s.version){this.sessions.delete(digest(token));throw new AccessError(401,'로그인이 만료되었습니다. 다시 로그인하세요.');}
 return {user:publicAccount(a),csrfToken:s.csrf};
 }
 logout(token:string|undefined){if(token)this.sessions.delete(digest(token));}
 async changePassword(token:string,current:unknown,next:unknown){
 const {user}=this.authenticate(token);password(next);if(typeof current!=='string'||current.length>128)throw new AccessError(400,'현재 비밀번호를 확인하세요.');
 const before=this.load().find(a=>a.id===user.id)!;
 if(!timingSafeEqual(await derive(current,before.salt),Buffer.from(before.passwordHash,'hex')))throw new AccessError(400,'현재 비밀번호를 확인하세요.');
 if(current===next)throw new AccessError(400,'기존 비밀번호와 다른 비밀번호를 입력하세요.');
 const salt=randomBytes(16).toString('hex'),passwordHash=(await derive(next,salt)).toString('hex');
 this.authenticate(token);const accounts=this.load(),a=accounts.find(a=>a.id===user.id)!;
 Object.assign(a,{salt,passwordHash,mustChangePassword:false,version:a.version+1});this.save(accounts);return this.issue(a);
 }
 async reset(actor:string,id:string){
 const before=this.load();this.admin(actor,before);const target=before.find(a=>a.id===id);if(!target||target.role==='admin')throw new AccessError(400,'일반 사용자 계정을 선택하세요.');
 const temporaryPassword=randomBytes(18).toString('base64url'),salt=randomBytes(16).toString('hex'),passwordHash=(await derive(temporaryPassword,salt)).toString('hex');
 const accounts=this.load();this.admin(actor,accounts);const a=accounts.find(a=>a.id===id)!;
 Object.assign(a,{salt,passwordHash,mustChangePassword:true,version:a.version+1});this.save(accounts);return {user:publicAccount(a),temporaryPassword};
 }
 setDisabled(actor:string,id:string,disabled:unknown){
 const accounts=this.load();this.admin(actor,accounts);const a=accounts.find(a=>a.id===id);
 if(!a||a.role==='admin'||typeof disabled!=='boolean')throw new AccessError(400,'일반 사용자 계정을 선택하세요.');
 a.disabled=disabled;a.version++;this.save(accounts);return publicAccount(a);
 }
}
