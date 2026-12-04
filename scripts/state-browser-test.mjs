import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {createInterface} from 'node:readline';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {loadGameSnapshot} from '../src/game/load-snapshot.ts';
import {createGameSnapshot} from '../src/game/snapshot.ts';
import {executeGameAction,getLegalGameActions} from '../src/game/actions.ts';
import {getCells} from '../src/map/state.ts';

const {values:flags}=parseArgs({options:{headed:{type:'boolean',default:false},'keep-open':{type:'boolean',default:false},'slow-mo':{type:'string'},'step-delay':{type:'string'}}});
const duration=(value,fallback)=>{const n=value===undefined?fallback:Number(value);assert.ok(Number.isFinite(n)&&n>=0&&n<=10000,'지연 시간은 0~10000ms입니다.');return n;};
assert.ok(!flags['keep-open']||flags.headed,'--keep-open은 --headed와 함께 사용하세요.');
const slowMo=duration(flags['slow-mo'],flags.headed?350:0),stepDelay=duration(flags['step-delay'],flags.headed?1800:0);
const root=fileURLToPath(new URL('../',import.meta.url));
// Each run owns its artifacts. A failed run cannot leave an old PASS report looking current.
const runId=new Date().toISOString().replace(/[:.]/g,'-');
const directory=join(root,'test-results','state-browser',runId);
await mkdir(directory,{recursive:true});
let server,browser,context,page,tracing=false,interrupted=false,stage='준비';
const errors=[],checks=[];
const report={status:'running',headed:flags.headed,slowMo,stepDelay,viewport:[1440,1000],checks,errors};
const interrupt=()=>{interrupted=true;void browser?.close().catch(()=>{});};
process.once('SIGINT',interrupt);
async function show(label){
 stage=label;console.log(`▶ ${label}`);
 await page.evaluate(text=>{
  let banner=document.getElementById('gaia-test-progress');
  if(!banner){banner=document.createElement('div');banner.id='gaia-test-progress';banner.style.cssText='position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:12px 18px;background:#102034ee;color:white;border:1px solid #76c8ff;border-radius:10px;font:16px sans-serif;pointer-events:none;max-width:calc(100vw - 32px);';document.body.append(banner);}
  banner.textContent=`브라우저 검증 · ${text}`;
 },label);
 if(stepDelay)await sleep(stepDelay);
}
async function checkpoint(name){await page.screenshot({path:join(directory,`${name}.png`),fullPage:true});checks.push(name);}
async function download(name){
 const event=page.waitForEvent('download');await page.getByRole('button',{name:'Game State 저장',exact:true}).click();
 const file=await event;assert.match(file.suggestedFilename(),/^gaia-lost-fleet-4p-round-6-turn-\d+-game-state\.json$/);
 const path=join(directory,`${name}.json`);await file.saveAs(path);
 const text=await readFile(path,'utf8');return {path,text,state:loadGameSnapshot(text)};
}
async function visibleState(state){
 await expect(page.locator('.board')).toBeVisible();
 await expect(page.locator('[data-structure]')).toHaveCount(state.structures.length);
 for(const p of state.players){
  const card=page.locator(`[data-player="${p.id}"]`);await expect(card).toHaveAttribute('data-faction',p.factionId);
  for(const k of ['ore','credits','knowledge','qic'])await expect(card.locator(`[data-resource="${k}"]`)).toHaveAttribute('data-held',String(p.resources[k]));
  await expect(card.locator('.player-vp b')).toHaveText(String(p.resources.vp));
  for(const [i,label] of ['I','II','III'].entries())await expect(card.locator(`[data-power-zone="${label}"]`)).toHaveAttribute('data-token-count',String(p.power.bowls[i]));
 }
 const active=createGameSnapshot(state).derived.activePlayerId;
 if(active)await expect(page.locator('[data-active-player]')).toHaveAttribute('data-active-player',active);
 else await expect(page.locator('[data-active-player]')).toHaveCount(0);
}
async function waitForViewer(){
 console.log('창을 살펴보세요. 브라우저 창을 닫거나 이 터미널에서 Enter를 누르면 종료합니다.');
 if(page.isClosed())return;
 await new Promise(resolve=>{
  const input=process.stdin.isTTY?createInterface({input:process.stdin,output:process.stdout}):null;
  const done=()=>{page.off('close',done);browser.off('disconnected',done);input?.close();resolve();};
  input?.once('line',done);page.once('close',done);browser.once('disconnected',done);
 });
}
try {
 const source=await readFile(join(root,'public/test-states/final-round.json'),'utf8'),initial=loadGameSnapshot(source);
 assert.equal(initial.round.number,6);assert.equal(initial.round.phase,'action');
 const pass=getLegalGameActions(initial).find(a=>a.type==='PASS');assert.ok(pass,'마지막 패스 후보가 필요합니다.');
 // UI stages actions with holdTurn:true; compare the complete result including history.
 const expectedEnd=executeGameAction(initial,{...pass,holdTurn:true});assert.equal(expectedEnd.round.phase,'ended');
 stage='로컬 테스트 서버 실행';
 server=await createServer({root,server:{host:'127.0.0.1',port:Number(process.env.GAIA_TEST_PORT??4175),strictPort:true},clearScreen:false});await server.listen();
 const origin=server.resolvedUrls.local[0];report.origin=origin;
 stage='브라우저 실행';
 const channel=process.env.GAIA_BROWSER_CHANNEL||(!existsSync(chromium.executablePath())&&process.platform==='darwin'&&existsSync('/Applications/Google Chrome.app')?'chrome':undefined);
 browser=await chromium.launch({headless:!flags.headed,slowMo,...(channel?{channel}:{})});report.browser=channel??'chromium';
 context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
 await context.tracing.start({screenshots:true,snapshots:true,sources:true});tracing=true;
 page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 // This Vite-only snapshot test uses an isolated session fixture; authorization is tested against the real server separately.
 await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{id:'snapshot-test',username:'snapshot-admin',role:'admin',disabled:false,mustChangePassword:false},csrfToken:'snapshot-test'}}));
 await page.goto(`${origin}?testState=final-round`);await visibleState(initial);
 await show('1/7 · 6라운드 맵과 플레이어 상태 확인');
 const cell=getCells(initial.map).find(c=>c.q===initial.structures[0].position.q&&c.r===initial.structures[0].position.r);assert.ok(cell);
 const hex=page.locator(`.hex[data-q="${cell.q}"][data-r="${cell.r}"]`);await hex.click();
 await expect(hex).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('dialog',{name:'선택한 칸',exact:true})).toBeVisible();
 await checkpoint('01-cell-selection');await page.getByRole('button',{name:'칸 정보 닫기',exact:true}).click();

 await show('2/7 · 연구 트랙과 여섯 트랙의 레벨 확인');
 await page.getByRole('tab',{name:'연구 트랙',exact:true}).click();
 for(const p of initial.players)for(const [track,level] of Object.entries(p.research))await expect(page.locator(`[data-research-player="${p.id}"][data-track="${track}"]`)).toHaveAttribute('data-level',String(level));
 await checkpoint('02-research');await page.getByRole('tab',{name:'메인 보드',exact:true}).click();

 await show('3/7 · Game State 다운로드');
 const saved=await download('saved');assert.deepEqual(saved.state,initial);await checkpoint('03-saved');
 await show('4/7 · 저장한 JSON을 다시 불러와 전체 상태 비교');
 const upload=page.getByLabel('JSON 불러오기',{exact:true});await upload.setInputFiles(saved.path);
 await expect(page.locator('.test-state-lab strong')).toHaveText('saved.json');await visibleState(initial);
 const restored=await download('restored');assert.deepEqual(restored.state,initial);await checkpoint('04-restored');

 await show('5/7 · 잘못된 자원 값 거절 및 현재 게임 유지');
 const broken=JSON.parse(saved.text);broken.gameState.players[0].resources.ore=-1;
 await upload.setInputFiles({name:'invalid-state.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(broken))});
 await expect(page.locator('.test-state-lab [role="alert"]')).toContainText('resources.ore');await visibleState(initial);
 assert.deepEqual((await download('after-rejection')).state,initial);await checkpoint('05-rejected');
 await upload.setInputFiles(saved.path);await expect(page.locator('.test-state-lab [role="alert"]')).toHaveCount(0);

 await show('6/7 · 좁은 화면에서 맵과 칸 선택 확인');
 await page.setViewportSize({width:390,height:844});await visibleState(initial);await hex.click();
 const dialog=page.getByRole('dialog',{name:'선택한 칸',exact:true});await expect(dialog).toBeVisible();
 await expect.poll(async()=>{const b=await dialog.boundingBox();return !!b&&b.x>=-1&&b.y>=-1&&b.x+b.width<=391&&b.y+b.height<=845;}).toBe(true);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'가로 스크롤이 없어야 합니다.');
 await checkpoint('06-mobile');await page.getByRole('button',{name:'칸 정보 닫기',exact:true}).click();await page.setViewportSize({width:1440,height:1000});

 await show('7/7 · 마지막 패스 선택 → 확인 → 게임 종료');
 await page.locator('[data-action-category="PASS"]').click();await page.locator('[data-main-action="PASS"]').click();
 const confirm=page.getByRole('region',{name:'행동 확인'});await expect(confirm).toBeVisible();
 assert.deepEqual((await download('before-confirmation')).state,initial,'확인 전 저장에는 미리보기 변화가 포함되면 안 됩니다.');
 await confirm.getByRole('button',{name:'확인',exact:true}).click();await expect(confirm).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'게임 종료',exact:true})).toBeVisible();await visibleState(expectedEnd);
 const ended=await download('ended');assert.deepEqual(ended.state,expectedEnd);await checkpoint('07-ended');
 assert.deepEqual(errors,[],'브라우저 JavaScript 오류');report.status='passed';report.finalScores=ended.state.players.map(p=>({playerId:p.id,vp:p.resources.vp}));report.viewports=[[1440,1000],[390,844]];
 await show('완료 · 저장·복원·오류 거절·마지막 패스 검증 통과');console.log(`PASS · 결과: ${directory}`);
} catch(error){
 report.status=interrupted?'interrupted':'failed';report.failedStage=stage;report.error=error instanceof Error?error.stack:String(error);process.exitCode=interrupted?130:1;
 console.error(`FAIL · ${stage}\n${report.error}`);
 if(page&&!page.isClosed())await page.screenshot({path:join(directory,'failure.png'),fullPage:true}).catch(()=>{});
} finally {
 if(tracing)await context.tracing.stop({path:join(directory,'trace.zip')}).catch(e=>{report.traceError=String(e);});
 await writeFile(join(directory,'report.json'),JSON.stringify(report,null,2)+'\n');
 if(flags['keep-open']&&page&&!page.isClosed()&&!interrupted)await waitForViewer();
 await context?.close().catch(()=>{});await browser?.close().catch(()=>{});await server?.close();process.off('SIGINT',interrupt);
}
