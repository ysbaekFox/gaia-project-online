import {expect} from '@playwright/test';
import {AccountStore} from '../server/accounts.ts';
import {join} from 'node:path';
export const testPassword='Browser-test-only-12345';
export async function prepareAccounts(directory,count=4){
 const store=new AccountStore(join(directory,'accounts.json'));const admin=await store.bootstrap('admin',testPassword),users=[admin];
 for(let i=1;i<count;i++){
  const issued=await store.create(admin.id,`player${i}`),session=await store.login(issued.user.username,issued.temporaryPassword,'test');
  users.push((await store.changePassword(session.token,issued.temporaryPassword,testPassword)).user);
 }
 return users;
}
export async function loginBrowser(page,origin,username='admin'){
 const response=await page.request.post(`${origin}/api/auth/login`,{data:{username,password:testPassword}});expect(response.status()).toBe(200);return response.json();
}
export async function roomToken(page,id){
 const {user}=await (await page.request.get(new URL('/api/auth/session',page.url()).href)).json();
 return page.evaluate(({id,userId})=>localStorage.getItem(`gaia-room:${userId}:${id}`),{id,userId:user.id});
}
