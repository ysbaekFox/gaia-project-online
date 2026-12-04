import {finishSoloAuction} from './faction-auction-browser-helpers.mjs';
import {assertPageScrollBoundary} from './page-scroll-browser-helpers.mjs';
import {chromium,expect} from '@playwright/test';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRoomServer} from '../server/app.ts';
import {prepareAccounts,testPassword} from './account-browser-helpers.mjs';
const directory=mkdtempSync(join(tmpdir(),'gaia-account-browser-'));await prepareAccounts(directory,1);
const server=createRoomServer({file:join(directory,'rooms.json'),accountFile:join(directory,'accounts.json')});let browser;
try{
 browser=await chromium.launch(process.env.GAIA_BROWSER_CHANNEL?{channel:process.env.GAIA_BROWSER_CHANNEL}:{});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`,page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin);await expect(page.getByLabel('아이디',{exact:true})).toBeVisible();await assertPageScrollBoundary(page,'.account-panel');await expect(page.getByLabel('닉네임',{exact:true})).toHaveCount(0);
 await page.getByLabel('아이디',{exact:true}).fill('admin');await page.getByLabel('비밀번호',{exact:true}).fill(testPassword);await page.getByRole('button',{name:'로그인',exact:true}).click();
 await expect(page.locator('option[value="self-play"]')).toHaveCount(1);await assertPageScrollBoundary(page,'.room-lobby');
 await page.getByRole('button',{name:'계정 관리',exact:true}).click();await page.getByLabel('새 사용자 아이디').fill('alice');await page.getByRole('button',{name:'계정 발급',exact:true}).click();
 const temporary=page.getByLabel('임시 비밀번호',{exact:true});await expect(temporary).toBeVisible();const password=await temporary.inputValue();
 await page.getByRole('button',{name:'로그아웃',exact:true}).click();await page.getByLabel('아이디',{exact:true}).fill('alice');await page.getByLabel('비밀번호',{exact:true}).fill(password);await page.getByRole('button',{name:'로그인',exact:true}).click();
 await expect(page.getByRole('heading',{name:'비밀번호 변경',exact:true})).toBeVisible();await page.getByLabel('현재 비밀번호').fill(password);await page.getByLabel('새 비밀번호').fill(testPassword);await page.getByRole('button',{name:'비밀번호 변경',exact:true}).click();
 await expect(page.getByLabel('닉네임',{exact:true})).toHaveCount(0);await expect(page.locator('option[value="self-play"],option[value="opponents"]')).toHaveCount(0);await expect(page.getByRole('button',{name:'계정 관리',exact:true})).toHaveCount(0);
 const auth=await (await page.request.get(`${origin}/api/auth/session`)).json();
 const denied=await page.request.post(`${origin}/api/rooms`,{headers:{'X-CSRF-Token':auth.csrfToken},data:{nickname:'alice',mode:'base',count:2,aiMode:'opponents'}});expect(denied.status()).toBe(403);
 mkdirSync('test-results/accounts',{recursive:true});await page.screenshot({path:'test-results/accounts/desktop.png'});
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'test-results/accounts/narrow.png'});
 await page.getByLabel('혼자 플레이 · 방장이 모든 플레이어 조작').check();await page.getByRole('button',{name:'방 만들기',exact:true}).click();await page.getByRole('button',{name:'게임 시작',exact:true}).click();await expect(page.getByRole('main',{name:'종족 비딩',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:/Game State 저장|대국 기록 저장/})).toHaveCount(0);await finishSoloAuction(page);await expect(page.locator('.board')).toBeVisible();await expect(page.getByRole('button',{name:/Game State 저장|대국 기록 저장/})).toHaveCount(0);
 await page.reload();await expect(page.locator('.board')).toBeVisible();await expect(page.getByRole('button',{name:/Game State 저장|대국 기록 저장/})).toHaveCount(0);await page.setViewportSize({width:1440,height:1000});await assertPageScrollBoundary(page,'.board');expect(errors).toEqual([]);console.log('Account UI checks passed: admin issue, compulsory password change, user AI denial, human game, reload, 1440/390px.');
}finally{await browser?.close();server.close();rmSync(directory,{recursive:true,force:true});}
