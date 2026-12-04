import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AccountStore} from '../server/accounts.ts';
import {createRoomServer} from '../server/app.ts';
import {http,client} from './account-helpers.ts';
const password='Admin-test-only-12345',newPassword='User-test-only-123456';
test('issued accounts, compulsory change, AI authorization, room ownership, reset/disable and logout',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-accounts-')),accountFile=join(dir,'accounts.json'),store=new AccountStore(accountFile);
 await store.bootstrap('admin',password);const server=createRoomServer({file:join(dir,'rooms.json'),accountFile,aiDelayMs:60000});
 try{
  const admin=client(server),user=client(server);
  assert.equal((await http(server,'POST','/api/rooms',{nickname:'x',mode:'base',count:2})).status,401);
  assert.equal((await http(server,'GET','/api/ai')).status,401);
  assert.equal((await http(server,'POST','/api/auth/register',{username:'hack',password})).status,401);
  const login=await admin('POST','/api/auth/login',{username:'admin',password});assert.equal(login.status,200);assert.match(login.headers['set-cookie'],/HttpOnly; SameSite=Strict/);assert.equal(login.body.token,undefined);
  assert.equal((await http(server,'POST','/api/admin/accounts',{username:'alice'},{cookie:login.headers['set-cookie'].split(';')[0]})).status,403);
  const issued=await admin('POST','/api/admin/accounts',{username:'alice',role:'admin'});assert.equal(issued.status,201);assert.equal(issued.body.user.role,'user');const id=issued.body.user.id;
  assert.equal((await user('POST','/api/auth/login',{username:'alice',password:issued.body.temporaryPassword})).status,200);
  assert.equal((await user('POST','/api/rooms',{nickname:'Alice',mode:'base',count:2})).status,403);
  assert.equal((await user('POST','/api/auth/password',{currentPassword:issued.body.temporaryPassword,password:newPassword})).status,200);
  assert.equal((await user('GET','/api/admin/accounts')).status,403);assert.equal((await user('GET','/api/ai')).status,403);
  for(const aiMode of ['opponents','self-play'])assert.equal((await user('POST','/api/rooms',{nickname:'Alice',mode:'base',count:2,aiMode,role:'admin'})).status,403);
  const normal=await user('POST','/api/rooms',{nickname:'Alice',mode:'base',count:2,solo:true});assert.equal(normal.status,201);assert.ok(!JSON.stringify(normal.body.room).includes('accountId'));
  const path=`/api/rooms/${normal.body.room.id}`;assert.equal((await admin('GET',path,undefined,normal.body.token)).status,403);
  assert.equal((await user('POST',path+'/ai-control',{revision:0,operation:'resume'},normal.body.token)).status,403);
  assert.equal((await user('POST',path+'/start',{revision:0},normal.body.token)).status,200);
  assert.equal((await user('GET',path+'/record',undefined,normal.body.token)).status,403);
  const reconnect=await user('POST',path+'/join',{});assert.equal(reconnect.status,200);assert.equal(reconnect.body.room.you,normal.body.room.you);assert.equal((await user('GET',path,undefined,normal.body.token)).status,403);
  const ai=await admin('POST','/api/rooms',{nickname:'Admin',mode:'base',count:2,aiMode:'self-play'});assert.equal(ai.status,201);
  const aiPath=`/api/rooms/${ai.body.room.id}`;for(const action of ['start','ai-control','command'])assert.equal((await user('POST',aiPath+'/'+action,{revision:0,operation:'resume'},ai.body.token)).status,403);
  const started=await admin('POST',aiPath+'/start',{revision:0},ai.body.token);assert.equal(started.status,200);
  assert.equal((await admin('POST',aiPath+'/ai-control',{revision:started.body.room.revision,operation:'pause'},ai.body.token)).status,200);
  const reset=await admin('POST',`/api/admin/accounts/${id}/reset`,{});assert.equal(reset.status,200);assert.equal((await user('GET','/api/auth/session')).status,401);
  assert.equal((await user('POST','/api/auth/login',{username:'alice',password:newPassword})).status,401);
  assert.equal((await user('POST','/api/auth/login',{username:'alice',password:reset.body.temporaryPassword})).status,200);
  await admin('POST',`/api/admin/accounts/${id}/disabled`,{disabled:true});assert.equal((await user('GET','/api/auth/session')).status,401);
  assert.equal((await user('POST','/api/auth/login',{username:'alice',password:reset.body.temporaryPassword})).status,401);
  assert.equal((await admin('POST','/api/auth/logout',{})).status,200);assert.equal((await admin('GET','/api/auth/session')).status,401);
  const saved=readFileSync(accountFile,'utf8');for(const secret of [password,newPassword,issued.body.temporaryPassword,reset.body.temporaryPassword])assert.ok(!saved.includes(secret));assert.equal(statSync(accountFile).mode&0o777,0o600);
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});
test('session expiry, persisted credentials, throttling and secure cookies/origin checks',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-session-'));let now=1000;const file=join(dir,'accounts.json'),store=new AccountStore(file,{now:()=>now,sessionMs:100});
 await store.bootstrap('admin',password);const first=await store.login('admin',password,'test');assert.equal(store.authenticate(first.token).user.role,'admin');now+=101;assert.throws(()=>store.authenticate(first.token));assert.throws(()=>new AccountStore(file).authenticate(first.token));
 const server=createRoomServer({file:join(dir,'rooms.json'),accountFile:file,publicOrigin:'https://gaia.example'});
 try{
  assert.equal((await http(server,'POST','/api/auth/login',{username:'admin',password},{origin:'https://evil.example'})).status,403);
  assert.equal((await http(server,'POST','/api/auth/login',{username:'admin',password},{'content-type':'text/plain'})).status,415);
  const login=await http(server,'POST','/api/auth/login',{username:'admin',password},{origin:'https://gaia.example'});assert.equal(login.status,200);assert.match(login.headers['set-cookie'],/^__Host-gaia-session=.*; Secure$/);
  for(let i=0;i<10;i++)await assert.rejects(store.login('nobody','wrong','test'),{status:401});await assert.rejects(store.login('nobody','wrong','test'),{status:429});
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});
test('legacy AI rooms stay paused until a logged-in admin claims and resumes them',async()=>{
 const {createHash}=await import('node:crypto'),{createRoom,startRoom}=await import('../src/multiplayer/room.ts');
 const dir=mkdtempSync(join(tmpdir(),'gaia-legacy-account-')),file=join(dir,'rooms.json'),accountFile=join(dir,'accounts.json'),store=new AccountStore(accountFile);
 const adminAccount=await store.bootstrap('admin',password),issued=await store.create(adminAccount.id,'alice'),initial=await store.login('alice',issued.temporaryPassword,'test');await store.changePassword(initial.token,issued.temporaryPassword,newPassword);
 const token='a'.repeat(64),credential=createHash('sha256').update(token).digest('hex');
 const legacy=startRoom(createRoom('aabbccdd','host',credential,'base',2,false,'self-play'),credential,0,'legacy-auth');writeFileSync(file,JSON.stringify([['aabbccdd',legacy]]));
 let calls=0;const server=createRoomServer({file,accountFile,aiDelayMs:0,aiRunner:()=>{calls++;return {promise:new Promise(()=>{}),cancel(){}};}});
 try{
  const user=client(server),admin=client(server);await user('POST','/api/auth/login',{username:'alice',password:newPassword});await admin('POST','/api/auth/login',{username:'admin',password});assert.equal(calls,0);
  assert.equal((await user('GET','/api/rooms/aabbccdd',undefined,token)).status,403);
  const restored=await admin('GET','/api/rooms/aabbccdd',undefined,token);assert.equal(restored.status,200);assert.equal(restored.body.room.ai.paused,true);assert.equal(calls,0);
  assert.equal((await admin('POST','/api/rooms/aabbccdd/ai-control',{revision:legacy.revision,operation:'resume'},token)).status,200);
  await new Promise(r=>setTimeout(r,20));assert.equal(calls,1);
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});
test('unconfigured account store is distinct from bad credentials and recovers after bootstrap',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-unconfigured-')),file=join(dir,'accounts.json'),store=new AccountStore(file);
 const server=createRoomServer({file:join(dir,'rooms.json'),accountFile:file});
 try{
  const before=await http(server,'POST','/api/auth/login',{username:'admin',password});
  assert.equal(before.status,503);assert.match(before.body.error,/계정이 준비되지 않았습니다/);assert.ok(!before.body.error.includes(dir));
  await store.bootstrap('admin',password);
  assert.equal((await http(server,'POST','/api/auth/login',{username:'admin',password})).status,200,'existing server reads newly created accounts');
  assert.equal((await http(server,'POST','/api/auth/login',{username:'admin',password:'wrong'})).status,401);
  assert.equal((await http(server,'POST','/api/auth/login',{username:'unknown',password})).status,401);
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});
test('two-character Korean usernames: creation, normalized login, duplicates and invalid names',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-korean-account-')),accountFile=join(dir,'accounts.json'),store=new AccountStore(accountFile);
 await store.bootstrap('admin',password);const server=createRoomServer({file:join(dir,'rooms.json'),accountFile});
 try{
  const admin=client(server),user=client(server);await admin('POST','/api/auth/login',{username:'ADMIN',password});
  const issued=await admin('POST','/api/admin/accounts',{username:'가람'.normalize('NFD')});assert.equal(issued.status,201);assert.equal(issued.body.user.username,'가람');
  for(const username of ['가람','가람'.normalize('NFD'),' 가람 ']){
   const result=await user('POST','/api/auth/login',{username,password:issued.body.temporaryPassword});assert.equal(result.status,200);assert.equal(result.body.user.username,'가람');
   assert.equal((await admin('POST','/api/admin/accounts',{username})).status,409);
  }
  for(const username of ['가','a','가 람','_가람','😀가','가'.repeat(33)])assert.equal((await admin('POST','/api/admin/accounts',{username})).status,400);
  assert.equal((await user('POST','/api/auth/password',{currentPassword:issued.body.temporaryPassword,password:newPassword})).status,200);
  const room=await user('POST','/api/rooms',{nickname:'다른이름',mode:'base',count:2});assert.equal(room.status,201);assert.equal(room.body.room.members[0].nickname,'가람');
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});

test('room names use authenticated usernames, including 32 characters and reconnect',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gaia-account-room-names-')),accountFile=join(dir,'accounts.json'),store=new AccountStore(accountFile),username='가'.repeat(32);
 await store.bootstrap('admin',password);await store.bootstrap(username,password);
 const server=createRoomServer({file:join(dir,'rooms.json'),accountFile});
 try{
  const host=client(server),guest=client(server);await host('POST','/api/auth/login',{username:'admin',password});await guest('POST','/api/auth/login',{username,password});
  const created=await host('POST','/api/rooms',{mode:'base',count:2});assert.equal(created.status,201);assert.equal(created.body.room.members[0].nickname,'admin');assert.equal(created.body.room.seats[0].nickname,'admin');
  const path=`/api/rooms/${created.body.room.id}`;
  const joined=await guest('POST',path+'/join',{nickname:'admin'});assert.equal(joined.status,200);assert.equal(joined.body.room.members[1].nickname,username);assert.equal(joined.body.room.seats[1].nickname,username);
  const reconnect=await guest('POST',path+'/join',{});assert.equal(reconnect.status,200);assert.equal(reconnect.body.room.seats[1].nickname,username);
  const own=await guest('POST','/api/rooms',{mode:'base',count:2});assert.equal(own.status,201);assert.equal(own.body.room.seats[0].nickname,username);
 }finally{server.close();rmSync(dir,{recursive:true,force:true});}
});
