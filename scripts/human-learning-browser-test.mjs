import {prepareAccounts,loginBrowser,roomToken} from './account-browser-helpers.mjs';
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createRoomServer} from '../server/app.ts';
import {loadOrCreateFixedSetup} from '../server/fixed-setup.ts';
import {chooseAiDecision} from '../src/ai/baseline.ts';
import {aiSeatToAct} from '../src/multiplayer/ai-room.ts';
import {actingPlayer} from '../src/multiplayer/room.ts';
import {legalInitialCells} from '../src/game/setup.ts';
import {replayGame} from '../src/game/replay.ts';
import {contentFingerprint} from '../src/game/compatibility.ts';
const root=mkdtempSync(join(tmpdir(),'gaia-human-browser-')),fixed=loadOrCreateFixedSetup(join(root,'setup.json'),'fixed-board-01','lost-fleet',4),profile={policyVersion:'baseline-v2',maxCandidates:30,timeoutMs:15000};
const runner=r=>({promise:Promise.resolve(chooseAiDecision(r.game,aiSeatToAct(r).ai)),cancel(){}});
await prepareAccounts(root,1);
const server=createRoomServer({file:join(root,'rooms.json'),accountFile:join(root,'accounts.json'),publicOrigin:undefined,factionBidding:false,fixedHumanSetup:fixed,aiProfile:profile,aiRunner:runner,aiDelayMs:10});let browser;
try{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const origin=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch(process.env.GAIA_BROWSER_CHANNEL?{channel:process.env.GAIA_BROWSER_CHANNEL}:{});const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const auth=await loginBrowser(page,origin);await page.goto(origin);await page.getByLabel('참가 구성',{exact:true}).selectOption('opponents');
 await expect(page.getByText('학습 중인 셋업으로 플레이합니다.')).toBeVisible();await expect(page.getByLabel('인원',{exact:true})).toHaveValue('4');await expect(page.getByLabel('인원',{exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'방 만들기',exact:true}).click();await expect(page.locator('.room-lobby li')).toHaveCount(4);await page.getByRole('button',{name:'게임 시작',exact:true}).click();await expect(page.locator('.board')).toBeVisible();
 const id=new URL(page.url()).searchParams.get('room'),token=await roomToken(page,id);
 const snapshot=async()=>{const r=await page.request.get(`${origin}/api/rooms/${id}`,{headers:{Authorization:`Bearer ${token}`}});return (await r.json()).room;};
 let room=await snapshot();const human=room.you;
 const record=await page.request.get(`${origin}/api/rooms/${id}/record`,{headers:{Authorization:`Bearer ${token}`}});assert.equal(contentFingerprint((await record.json()).replay.initialState),contentFingerprint(fixed.initialState));
 for(let n=0;actingPlayer(room.game)!==human;n++){assert.ok(n<3000);if(room.ai?.failure)throw new Error(room.ai.failure.message);await sleep(10);room=await snapshot();}
 const pos=legalInitialCells(room.game,human)[0];await page.locator(`.hex[data-q="${pos.q}"][data-r="${pos.r}"]`).click();await page.getByRole('button',{name:'배치 확인',exact:true}).click();await page.getByRole('button',{name:'턴 종료',exact:true}).click();
 await expect.poll(async()=>(await snapshot()).game.structures.some(s=>s.ownerId===human&&s.position.q===pos.q&&s.position.r===pos.r)).toBe(true);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'대국 기록 저장',exact:true}).click();const d=await download;const partial=JSON.parse(readFileSync(await d.path(),'utf8'));assert.equal(partial.record.source,'human-ai');assert.notEqual(partial.record.status,'completed');assert.ok(partial.record.decisions.some(d=>d.controller==='human'));
 mkdirSync('test-results/ai-human-learning',{recursive:true});await page.screenshot({path:'test-results/ai-human-learning/browser-desktop.png'});await page.setViewportSize({width:390,height:844});await page.reload();await expect(page.locator('.board')).toBeVisible();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:'test-results/ai-human-learning/browser-narrow.png'});
 // Remaining human-seat inputs are automated test decisions, not expert examples.
 for(let n=0;;n++){assert.ok(n<4000);room=await snapshot();if(room.ai?.failure)throw new Error(room.ai.failure.message);if(room.game.round.phase==='ended')break;
  if(actingPlayer(room.game)===human){const decision=chooseAiDecision(room.game,{...profile,seed:'browser-human-driver'});const r=await page.request.post(`${origin}/api/rooms/${id}/command`,{headers:{'X-CSRF-Token':auth.csrfToken,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},data:JSON.stringify({revision:room.revision,command:decision.command})});assert.ok(r.ok(),await r.text());}else await sleep(10);
 }
 await expect(page.getByText('학습용 대국 기록 자동 저장 완료')).toBeVisible({timeout:10000});const dir=join(root,'human-games',fixed.fingerprint),files=readdirSync(dir).filter(f=>f.endsWith('.record.json'));assert.equal(files.length,1);const e=JSON.parse(readFileSync(join(dir,files[0]),'utf8'));assert.equal(contentFingerprint(replayGame(e.replay)),contentFingerprint(room.game));assert.deepEqual(errors,[]);
 writeFileSync('test-results/ai-human-learning/browser.json',JSON.stringify({mode:'lost-fleet',players:4,viewports:[[1440,1000],[390,844]],realHttp:true,initialPlacementClicked:true,partialDownload:true,reconnect:true,automaticArchive:true,requests:e.replay.decisions.length,syntheticRemainingInputs:true,trainedModel:false,errors},null,2)+'\n');console.log('Human learning browser checks passed');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));rmSync(root,{recursive:true,force:true});}
