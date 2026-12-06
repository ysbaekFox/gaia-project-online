import {chromium,expect} from '@playwright/test';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {currentStep,legalInitialCells} from '../src/game/setup.ts';
import {roundPlayer} from '../src/game/round.ts';
import {createRoomServer} from '../server/app.ts';
import {prepareAccounts,loginBrowser,roomToken} from './account-browser-helpers.mjs';
const mode=process.env.GAIA_AUCTION_MODE??'lost-fleet';
async function checkBoardViews(page,prefix){
 const research=page.getByRole('checkbox',{name:'연구 트랙 함께 보기',exact:true}),ships=page.getByRole('checkbox',{name:'잃어버린 함대 함께 보기',exact:true});
 await page.getByRole('tab',{name:'메인 보드',exact:true}).click();
 await research.check();await expect(page.locator(`#${prefix}-panel-map`)).toBeVisible();await expect(page.locator(`#${prefix}-panel-research`)).toBeVisible();
 if(mode==='lost-fleet'){await ships.check();await expect(page.locator(`#${prefix}-panel-ships`)).toBeVisible();}else await expect(ships).toHaveCount(0);
 await page.locator('[data-technology-id]').first().click();await expect(page.getByRole('dialog',{name:'기술 타일',exact:true})).toBeVisible();await page.keyboard.press('Escape');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await research.uncheck();await expect(page.locator(`#${prefix}-panel-research`)).toBeHidden();
 if(mode==='lost-fleet'){await expect(page.locator(`#${prefix}-panel-ships`)).toBeVisible();await ships.uncheck();await expect(page.locator(`#${prefix}-panel-ships`)).toBeHidden();}
}

const dir=mkdtempSync(join(tmpdir(),'gaia-auction-browser-'));await prepareAccounts(dir,2);const server=createRoomServer({file:join(dir,'rooms.json'),accountFile:join(dir,'accounts.json')});let browser;
try{
 browser=await chromium.launch(process.env.GAIA_BROWSER_CHANNEL?{channel:process.env.GAIA_BROWSER_CHANNEL}:{});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const origin=`http://127.0.0.1:${server.address().port}`;
 const host=await browser.newPage({viewport:{width:1440,height:1000}}),guest=await browser.newPage({viewport:{width:390,height:844}});const errors=[];for(const p of [host,guest])p.on('pageerror',e=>errors.push(e.message));
 await loginBrowser(host,origin);await loginBrowser(guest,origin,'player1');await host.goto(origin);await expect(host.getByRole('combobox',{name:/^게임 모드/})).toBeVisible().catch(async error=>{throw new Error(`${error.message}\nPage: ${await host.locator('body').innerText()}\nErrors: ${errors.join('; ')}`);});await host.getByRole('combobox',{name:/^게임 모드/}).selectOption(mode);await host.getByRole('combobox',{name:/^인원/}).selectOption('2');await host.getByRole('button',{name:'방 만들기',exact:true}).click();await expect(host.getByRole('button',{name:'게임 시작',exact:true})).toBeVisible();const id=new URL(host.url()).searchParams.get('room');
 await guest.goto(`${origin}?room=${id}`);await guest.getByRole('button',{name:'참가 / 재접속',exact:true}).click();await expect(host.getByRole('button',{name:'게임 시작',exact:true})).toBeEnabled();await host.getByRole('button',{name:'게임 시작',exact:true}).click();
 await expect(host.getByRole('main',{name:'종족 비딩',exact:true})).toBeVisible();await expect(guest.getByRole('button',{name:'입찰',exact:true})).toBeDisabled();await expect(host.getByRole('button',{name:'배치',exact:true})).toHaveCount(0);
 await checkBoardViews(host,'auction');await checkBoardViews(guest,'auction');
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
 await host.getByLabel('비딩 점수').fill('12');await host.getByRole('button',{name:'입찰',exact:true}).click();await expect(guest.getByRole('button',{name:'패스',exact:true})).toBeDisabled();await host.getByRole('button',{name:'입찰 확인',exact:true}).click();await expect(guest.getByRole('button',{name:'패스',exact:true})).toBeEnabled();await guest.getByRole('button',{name:'패스',exact:true}).click();await guest.getByRole('button',{name:'패스 확인',exact:true}).click();await expect(host.locator('[data-faction-choice]:enabled')).toHaveCount(2);
 await host.reload();await expect(host.locator('[data-faction-choice]:enabled')).toHaveCount(2);await expect(host.getByText('낙찰 12점 · 아래 남은 종족 중 하나를 선택하세요.')).toBeVisible();
 mkdirSync('test-results/faction-auction',{recursive:true});await host.screenshot({path:'test-results/faction-auction/desktop.png'});await guest.screenshot({path:'test-results/faction-auction/narrow.png'});expect(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const chosen=await host.locator('[data-faction-choice]:enabled').first().getAttribute('data-faction-choice');await host.locator('[data-faction-choice]:enabled').first().click();
 await expect(host.locator('[data-faction-choice]:enabled')).toHaveCount(2);await expect(guest.locator('[data-faction-choice]:enabled')).toHaveCount(0);
 await host.getByRole('button',{name:'취소',exact:true}).click();await expect(host.getByRole('button',{name:'종족 선택 확인',exact:true})).toHaveCount(0);
 await host.locator('[data-faction-choice]:enabled').last().click();await expect(host.locator('[data-faction-choice]:enabled').last()).toHaveAttribute('aria-pressed','true');
 await host.locator('[data-faction-choice]:enabled').first().click();await host.getByRole('button',{name:'종족 선택 확인',exact:true}).click();await expect(guest.locator('[data-faction-choice]:enabled')).toHaveCount(1);await expect(guest.locator(`[data-faction-choice="${chosen}"]`)).toBeDisabled();await guest.locator('[data-faction-choice]:enabled').click();await guest.getByRole('button',{name:'종족 선택 확인',exact:true}).click();
 await expect(host.getByRole('main',{name:'종족 비딩',exact:true})).toHaveCount(0);await expect(host.locator('[data-player="p1"] [data-bidding-score="12"]')).toBeVisible();await expect(host.locator('[data-player="p1"] .player-vp b')).toHaveText('10');
 const token=await roomToken(host,id),r=(await (await host.request.get(`${origin}/api/rooms/${id}`,{headers:{Authorization:`Bearer ${token}`}})).json()).room;expect(r.game.round.phase).toBe('initial-placement');expect(r.game.structures).toHaveLength(0);expect(errors).toEqual([]);
 const snapshot=async()=>(await (await host.request.get(`${origin}/api/rooms/${id}`,{headers:{Authorization:`Bearer ${token}`}})).json()).room;
 await checkBoardViews(host,'board');await checkBoardViews(guest,'board');
 let room=await snapshot();
 while(currentStep(room.game)){
  const step=currentStep(room.game),page=step.ownerId==='p1'?host:guest,pos=legalInitialCells(room.game)[0];
  await expect(page.locator('[data-structure]')).toHaveCount(room.game.structures.length);
  await expect(page.getByTestId('current-turn')).toHaveAttribute('data-active-player',step.ownerId);
  const target=page.locator(`.hex[data-q="${pos.q}"][data-r="${pos.r}"]`);
  await target.click();await page.getByRole('button',{name:'배치 확인',exact:true}).click();
  await expect(page.getByRole('region',{name:'시작 배치 턴 종료',exact:true})).toBeVisible();
  await expect(page.getByRole('dialog',{name:'선택한 칸',exact:true})).toHaveCount(0);
  expect((await snapshot()).revision).toBe(room.revision);
  await expect(page.locator('[data-structure]')).toHaveCount(room.game.structures.length+1);
  await expect(page.locator('[data-placement-preview="true"]')).toHaveCount(1);
  await expect.poll(()=>page.locator('[data-placement-preview="true"]').evaluate(node=>node.getAnimations().every(a=>a.playState==='finished'))).toBe(true);
  await expect(page.getByTestId('current-turn')).toHaveAttribute('data-active-player',step.ownerId);
  const other=page===host?guest:host;await expect(other.locator('[data-structure]')).toHaveCount(room.game.structures.length);
  await page.getByRole('tab',{name:'연구 트랙',exact:true}).click();await page.getByRole('tab',{name:'메인 보드',exact:true}).click();
  await expect(page.locator('[data-placement-preview="true"]')).toHaveCount(1);
  await page.getByRole('button',{name:'처음으로 되돌리기',exact:true}).click();
  await expect(page.locator('[data-structure]')).toHaveCount(room.game.structures.length);
  await expect(page.getByRole('button',{name:'턴 종료',exact:true})).toHaveCount(0);expect((await snapshot()).revision).toBe(room.revision);
  await target.click();await page.getByRole('button',{name:'배치 확인',exact:true}).click();await page.getByRole('button',{name:'턴 종료',exact:true}).click();
  await expect.poll(async()=>(await snapshot()).revision).toBeGreaterThan(room.revision);room=await snapshot();
 }
 while(room.game.round.phase==='booster-selection'){
  const page=roundPlayer(room.game)==='p1'?host:guest,tiles=page.locator('[data-booster-id]:enabled');
  await tiles.first().click();expect((await snapshot()).revision).toBe(room.revision);
  await page.getByRole('button',{name:'취소',exact:true}).click();await expect(page.getByRole('dialog',{name:'부스터 선택 확인',exact:true})).toHaveCount(0);
  await tiles.last().click();await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'부스터 선택 확인',exact:true})).toHaveCount(0);
  await tiles.first().click();await tiles.last().click();const chosen=await tiles.last().getAttribute('data-booster-id');
  expect((await snapshot()).revision).toBe(room.revision);
  const owner=roundPlayer(room.game);await page.getByRole('button',{name:'부스터 선택 확인',exact:true}).click();
  await expect.poll(async()=>(await snapshot()).revision).toBeGreaterThan(room.revision);room=await snapshot();expect(room.game.round.selectedBoosters[owner]).toBe(chosen);
 }
 expect(errors).toEqual([]);console.log('Faction auction browser checks passed: 1440x1000 / 390x844, combined board views/tile dialogs, bid/pass/faction confirmation, cancel/reselect, reload, VP unchanged, placement animation/retained turn/rewind/end-turn and booster cancel/Escape/confirm with server-state checks.');
}finally{await browser?.close();server.close();rmSync(dir,{recursive:true,force:true});}
