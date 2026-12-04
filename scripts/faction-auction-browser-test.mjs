import {chromium,expect} from '@playwright/test';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRoomServer} from '../server/app.ts';
import {prepareAccounts,loginBrowser,roomToken} from './account-browser-helpers.mjs';
const mode=process.env.GAIA_AUCTION_MODE??'lost-fleet';
const dir=mkdtempSync(join(tmpdir(),'gaia-auction-browser-'));await prepareAccounts(dir,2);const server=createRoomServer({file:join(dir,'rooms.json'),accountFile:join(dir,'accounts.json')});let browser;
try{
 browser=await chromium.launch(process.env.GAIA_BROWSER_CHANNEL?{channel:process.env.GAIA_BROWSER_CHANNEL}:{});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const origin=`http://127.0.0.1:${server.address().port}`;
 const host=await browser.newPage({viewport:{width:1440,height:1000}}),guest=await browser.newPage({viewport:{width:390,height:844}});const errors=[];for(const p of [host,guest])p.on('pageerror',e=>errors.push(e.message));
 await loginBrowser(host,origin);await loginBrowser(guest,origin,'player1');await host.goto(origin);await host.getByLabel('게임 모드',{exact:true}).selectOption(mode);await host.getByLabel('인원',{exact:true}).selectOption('2');await host.getByRole('button',{name:'방 만들기',exact:true}).click();await expect(host.getByRole('button',{name:'게임 시작',exact:true})).toBeVisible();const id=new URL(host.url()).searchParams.get('room');
 await guest.goto(`${origin}?room=${id}`);await guest.getByRole('button',{name:'참가 / 재접속',exact:true}).click();await expect(host.getByRole('button',{name:'게임 시작',exact:true})).toBeEnabled();await host.getByRole('button',{name:'게임 시작',exact:true}).click();
 await expect(host.getByRole('main',{name:'종족 비딩',exact:true})).toBeVisible();await expect(guest.getByRole('button',{name:'입찰',exact:true})).toBeDisabled();await expect(host.getByRole('button',{name:'배치',exact:true})).toHaveCount(0);
 await expect(host.locator('[data-available-booster]')).toHaveCount(5);
 await expect(host.locator('[data-quick-federation]').first()).toBeVisible();
 await host.getByLabel('비딩 점수').fill('12');
 await host.getByRole('tab',{name:'연구 트랙',exact:true}).click();await expect(host.locator('[data-technology-id]').first()).toBeVisible();
 await host.locator('[data-technology-id]').first().click();await expect(host.getByRole('dialog',{name:'기술 타일',exact:true})).toBeVisible();await host.keyboard.press('Escape');
 if(mode==='lost-fleet'){
  await host.getByRole('tab',{name:'잃어버린 함대',exact:true}).click();await expect(host.locator('[data-ship-board]')).toHaveCount(3);await expect(host.locator('[data-ship-artifact]')).toHaveCount(2);
  await host.locator('[data-ship-artifact] [role="button"]').first().click();await expect(host.getByRole('dialog',{name:'보드 행동',exact:true})).toBeVisible();await expect(host.getByRole('dialog',{name:'보드 행동',exact:true}).getByRole('button')).toHaveCount(1);await host.keyboard.press('Escape');
 }else await expect(host.getByRole('tab',{name:'잃어버린 함대',exact:true})).toHaveCount(0);
 await host.getByRole('tab',{name:'메인 보드',exact:true}).click();await expect(host.getByLabel('비딩 점수')).toHaveValue('12');
 await host.getByLabel('비딩 점수').fill('12');await host.getByRole('button',{name:'입찰',exact:true}).click();await expect(guest.getByRole('button',{name:'패스',exact:true})).toBeEnabled();await guest.getByRole('button',{name:'패스',exact:true}).click();await expect(host.locator('[data-faction-choice]:enabled')).toHaveCount(2);
 await host.reload();await expect(host.locator('[data-faction-choice]:enabled')).toHaveCount(2);await expect(host.getByText('낙찰 12점 · 아래 남은 종족 중 하나를 선택하세요.')).toBeVisible();
 mkdirSync('test-results/faction-auction',{recursive:true});await host.screenshot({path:'test-results/faction-auction/desktop.png'});await guest.screenshot({path:'test-results/faction-auction/narrow.png'});expect(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const chosen=await host.locator('[data-faction-choice]:enabled').first().getAttribute('data-faction-choice');await host.locator('[data-faction-choice]:enabled').first().click();await expect(guest.locator('[data-faction-choice]:enabled')).toHaveCount(1);await expect(guest.locator(`[data-faction-choice="${chosen}"]`)).toBeDisabled();await guest.locator('[data-faction-choice]:enabled').click();
 await expect(host.getByRole('main',{name:'종족 비딩',exact:true})).toHaveCount(0);await expect(host.locator('[data-player="p1"] [data-bidding-score="12"]')).toBeVisible();await expect(host.locator('[data-player="p1"] .player-vp b')).toHaveText('10');
 const token=await roomToken(host,id),r=(await (await host.request.get(`${origin}/api/rooms/${id}`,{headers:{Authorization:`Bearer ${token}`}})).json()).room;expect(r.game.round.phase).toBe('initial-placement');expect(r.game.structures).toHaveLength(0);expect(errors).toEqual([]);console.log('Faction auction browser checks passed: 1440x1000 / 390x844, bid/pass/choose, reload, VP unchanged, placement gate.');
}finally{await browser?.close();server.close();rmSync(dir,{recursive:true,force:true});}
