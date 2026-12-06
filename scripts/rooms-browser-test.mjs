import {prepareAccounts,loginBrowser,roomToken} from './account-browser-helpers.mjs';
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {currentStep,legalInitialCells} from '../src/game/setup.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {getLegalGameActions} from '../src/game/actions.ts';
const directory=await mkdtemp(join(tmpdir(),'gaia-browser-rooms-')),origin='http://127.0.0.1:4174';
await prepareAccounts(directory);
const server=spawn(process.execPath,['--experimental-strip-types','server/index.ts'],{env:{...process.env,PORT:'4174',HOST:'127.0.0.1',ROOM_STORE:join(directory,'rooms.json'),ACCOUNT_STORE:join(directory,'accounts.json'),PUBLIC_ORIGIN:origin},stdio:'pipe'});
let output='',browser;server.stdout.on('data',c=>output+=c);server.stderr.on('data',c=>output+=c);
try{
 let ready=false;for(let i=0;i<80;i++){if(server.exitCode!==null)throw new Error(output);try{ready=(await fetch(origin)).ok;}catch{}if(ready)break;await sleep(100);}assert.ok(ready,output);
 browser=await chromium.launch(process.env.GAIA_BROWSER_CHANNEL?{channel:process.env.GAIA_BROWSER_CHANNEL}:{});
 // AI seats use the same lobby/board. The host observes and can pause a live worker.
 {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await loginBrowser(page,origin);await page.goto(origin);
  await page.getByLabel('참가 구성',{exact:true}).selectOption('self-play');
  await page.getByRole('button',{name:'방 만들기',exact:true}).click();
  await expect(page.getByRole('heading',{name:'AI 대국 준비',exact:true})).toBeVisible();
  await expect(page.locator('.room-lobby li')).toHaveCount(4);
  await page.getByRole('button',{name:'게임 시작',exact:true}).click();
  await expect(page.locator('.board')).toBeVisible();
  await expect(page.locator('[data-structure]').first()).toBeVisible({timeout:30000});
  await expect(page.locator('[data-action-category]')).toHaveCount(0);
  await page.getByRole('button',{name:'AI 진행 일시정지',exact:true}).click();
  await expect(page.getByRole('button',{name:'AI 진행 재개',exact:true})).toBeVisible();
  const count=await page.locator('[data-structure]').count();
  await page.reload();await expect(page.getByRole('button',{name:'AI 진행 재개',exact:true})).toBeVisible();
  await expect(page.locator('[data-structure]')).toHaveCount(count);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'AI controls fit narrow viewport');
  await page.close();
 }
 for(const [mode,count] of [['base',2],['lost-fleet',4]]){
  const contexts=[],pages=[],errors=[];
  for(let i=0;i<count;i++){const context=await browser.newContext({viewport:i===count-1?{width:390,height:844}:{width:1440,height:1000}});contexts.push(context);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));pages.push(page);await loginBrowser(page,origin,i===0?'admin':`player${i}`);}
  await pages[0].goto(origin);await expect(pages[0].getByRole('tab',{name:'방 만들기',exact:true})).toHaveAttribute('aria-selected','true');await pages[0].getByRole('tab',{name:'방 참가',exact:true}).click();await expect(pages[0].getByLabel('방 코드',{exact:true})).toBeVisible();await pages[0].getByRole('tab',{name:'방 만들기',exact:true}).click();await pages[0].getByLabel('게임 모드',{exact:true}).selectOption(mode);await pages[0].getByLabel('인원',{exact:true}).selectOption(String(count));await pages[0].getByRole('button',{name:'방 만들기',exact:true}).click();
  await expect(pages[0].getByRole('button',{name:'게임 시작',exact:true})).toBeVisible();
  const id=new URL(pages[0].url()).searchParams.get('room');assert.ok(id);
  for(let i=1;i<count;i++){await pages[i].goto(`${origin}?room=${id}`);await expect(pages[i].getByRole('tab',{name:'방 참가',exact:true})).toHaveAttribute('aria-selected','true');await pages[i].getByRole('button',{name:'참가 / 재접속',exact:true}).click();await expect(pages[i].getByRole('heading',{name:'플레이어를 기다리는 중'})).toBeVisible();}
  await expect(pages[0].getByRole('button',{name:'게임 시작',exact:true})).toBeEnabled();await pages[0].getByRole('button',{name:'게임 시작',exact:true}).click();
  const tokens=await Promise.all(pages.map(page=>roomToken(page,id)));
  async function snapshot(i=0){const response=await pages[i].request.get(`${origin}/api/rooms/${id}`,{headers:{Authorization:`Bearer ${tokens[i]}`}});assert.ok(response.ok());return (await response.json()).room;}
  for(const page of pages)await expect(page.locator('.board')).toBeVisible();
  let room=await snapshot();
  while(room.game.round.phase==='faction-auction'){
   const a=room.game.factionAuction,owner=Number(a.currentPlayerId.slice(1))-1,page=pages[owner];
   if(a.status==='bidding')await page.getByRole('button',{name:'패스',exact:true}).click();else await page.locator('[data-faction-choice]:enabled').first().click();
   await page.getByRole('button',{name:a.status==='bidding'?'패스 확인':'종족 선택 확인',exact:true}).click();
   await expect.poll(async()=>(await snapshot()).revision).toBeGreaterThan(room.revision);room=await snapshot();
  }
  while(currentStep(room.game)){
   const step=currentStep(room.game),owner=Number(step.ownerId.slice(1))-1,page=pages[owner],pos=legalInitialCells(room.game)[0];
   await expect(page.locator('[data-structure]')).toHaveCount(room.game.structures.length);
   await page.locator(`.hex[data-q="${pos.q}"][data-r="${pos.r}"]`).click();await page.getByRole('button',{name:'배치 확인',exact:true}).click();await page.getByRole('button',{name:'턴 종료',exact:true}).click();
   await expect.poll(async()=>(await snapshot()).revision).toBeGreaterThan(room.revision);room=await snapshot();
   for(const other of pages)await expect(other.locator('[data-structure]')).toHaveCount(room.game.structures.length);
  }
  for(let n=0;room.game.round.phase!=='action';n++){
   assert.ok(n<100);const owner=Number(actingPlayer(room.game).slice(1))-1,page=pages[owner],action=getLegalGameActions(room.game)[0];
   if(action.type==='SELECT_BOOSTER'){
    await page.locator(`[data-booster-id="${action.boosterId}"]`).click();
    await expect(page.locator(`[data-booster-id="${action.boosterId}"]`)).toHaveCount(1);
    await page.getByRole('button',{name:'부스터 선택 확인',exact:true}).click();
   }
   else if(action.type==='RESOLVE_INCOME'){
    await expect(page.locator('.income-planner')).toBeVisible();
    const confirm=page.getByRole('button',{name:'수입 순서 확인',exact:true});
    for(let i=0;!(await confirm.isEnabled());i++){assert.ok(i<30);await page.locator('.income-choice[aria-pressed="false"]:enabled').first().click();}
    await confirm.click();
   }else if(action.type==='FINISH_INCOME'){
    const before=await page.locator('.board').evaluate(node=>node.getBoundingClientRect().top);
    await page.getByRole('button',{name:/수입 완료/}).click();
    await expect(page.getByRole('button',{name:/수입 완료/})).toHaveCount(0);
    const after=await page.locator('.board').evaluate(node=>node.getBoundingClientRect().top);
    assert.ok(Math.abs(after-before)<=1,'round start must preserve the visible board edge');
   }else throw new Error(`Unexpected setup action ${action.type}`);
   await expect.poll(async()=>(await snapshot()).revision).toBeGreaterThan(room.revision);room=await snapshot();
  }
  // Each player has an isolated seat; another player's forged request is refused.
  const owner=Number(actingPlayer(room.game).slice(1))-1,other=(owner+1)%count;
  const pass=getLegalGameActions(room.game).find(a=>a.type==='PASS');assert.ok(pass);
  const auth=await (await pages[other].request.get(`${origin}/api/auth/session`)).json();
  const denied=await pages[other].request.post(`${origin}/api/rooms/${id}/command`,{headers:{'X-CSRF-Token':auth.csrfToken,Authorization:`Bearer ${tokens[other]}`,'Content-Type':'application/json'},data:JSON.stringify({revision:room.revision,command:{kind:'draft',actions:[pass]}})});assert.equal(denied.status(),400);
  await expect(pages[other].locator('[data-action-category]')).toHaveCount(0);
  await pages[owner].locator('[data-action-category="PASS"]').click();
  await pages[owner].locator('[data-main-action="PASS"]').first().click();
  assert.equal((await snapshot()).revision,room.revision,'draft stays local');
  await pages[owner].getByRole('region',{name:'행동 확인'}).getByRole('button',{name:'확인',exact:true}).click();
  await expect.poll(async()=>(await snapshot()).revision).toBeGreaterThan(room.revision);room=await snapshot();
  await pages[other].reload();await expect(pages[other].locator('.board')).toBeVisible();
  assert.equal((await snapshot(other)).you,`p${other+1}`);
  assert.deepEqual((await snapshot(other)).game,room.game);
  for(const page of pages)assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);for(const context of contexts)await context.close();
  console.log(`PASS browser rooms ${mode}/${count}: separate seats, setup, income, draft/confirm, rejection, reconnect.`);
 }
}finally{await browser?.close();server.kill();await rm(directory,{recursive:true,force:true});}
