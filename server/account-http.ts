import type {IncomingMessage,ServerResponse} from 'node:http';
import {AccountStore,AccessError} from './accounts.ts';
export function accountHttp(accounts:AccountStore,publicOrigin?:string){
 const origin=publicOrigin?new URL(publicOrigin).origin:undefined;
 const secure=origin?.startsWith('https:')??false;
 const cookieName=secure?'__Host-gaia-session':'gaia-session';
 return async(req:IncomingMessage,res:ServerResponse,path:string,body:any,reply:(status:number,value:unknown)=>void)=>{
  const token=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(`${cookieName}=`))?.slice(cookieName.length+1);
  const setCookie=(value:string)=>res.setHeader('Set-Cookie',`${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${value?Math.floor(accounts.sessionMs/1000):0}${secure?'; Secure':''}`);
  if(req.method==='POST'){
   if(req.headers['content-type']?.split(';')[0]!=='application/json')throw new AccessError(415,'JSON 요청이 필요합니다.');
   const expected=origin??`http://${req.headers.host}`;
   if(req.headers.origin&&req.headers.origin!==expected)throw new AccessError(403,'허용하지 않은 요청 출처입니다.');
   if(req.headers['sec-fetch-site']==='cross-site')throw new AccessError(403,'허용하지 않은 요청 출처입니다.');
  }
  if(path==='/api/auth/login'&&req.method==='POST'){
   const {token:next,...session}=await accounts.login(body.username,body.password,req.socket?.remoteAddress??'local');setCookie(next);reply(200,session);return null;
  }
  const session=accounts.authenticate(token);
  if(req.method==='POST'&&req.headers['x-csrf-token']!==session.csrfToken)throw new AccessError(403,'요청 인증 정보를 새로 불러오세요.');
  if(path==='/api/auth/session'&&req.method==='GET'){reply(200,session);return null;}
  if(path==='/api/auth/logout'&&req.method==='POST'){accounts.logout(token);setCookie('');reply(200,{ok:true});return null;}
  if(path==='/api/auth/password'&&req.method==='POST'){
   const {token:next,...updated}=await accounts.changePassword(token!,body.currentPassword,body.password);setCookie(next);reply(200,updated);return null;
  }
  if(session.user.mustChangePassword)throw new AccessError(403,'먼저 임시 비밀번호를 변경하세요.');
  if(path.startsWith('/api/admin/')){
   if(session.user.role!=='admin')throw new AccessError(403,'관리자만 사용할 수 있습니다.');
   if(path==='/api/admin/accounts'&&req.method==='GET'){reply(200,{users:accounts.list(session.user.id)});return null;}
   if(path==='/api/admin/accounts'&&req.method==='POST'){reply(201,await accounts.create(session.user.id,body.username));return null;}
   const match=path.match(/^\/api\/admin\/accounts\/([a-f0-9]{32})\/(reset|disabled)$/);
   if(match&&req.method==='POST'){reply(200,match[2]==='reset'?await accounts.reset(session.user.id,match[1]):{user:accounts.setDisabled(session.user.id,match[1],body.disabled)});return null;}
   throw new AccessError(404,'없는 주소입니다.');
  }
  return session.user;
 };
}
