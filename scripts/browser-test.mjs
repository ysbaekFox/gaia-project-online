import {finishSoloAuction} from './faction-auction-browser-helpers.mjs';
import {actionLabel,getLegalMainActions} from '../src/game/main-actions.ts';
import {booster} from '../src/game/boosters.ts';
import { finishRoundOne } from '../tests/round-helpers.ts';
import { getLegalGameActions,executeGameAction } from '../src/game/actions.ts';
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {createGameSetup,currentStep,legalInitialCells,applyInitialPlacement} from '../src/game/setup.ts';
import {getLegalActions} from '../src/game/build-mine.ts';
import {getCells} from '../src/map/state.ts';
import {createGameSnapshot} from '../src/game/snapshot.ts';

const origin='http://127.0.0.1:4173';
const server=spawn('npm',['run','dev','--','--port','4173','--strictPort'],{stdio:'pipe'});
let output='';server.stdout.on('data',c=>output+=c);server.stderr.on('data',c=>output+=c);
let browser;
const measurements=[];
function scenario(mode,count) {
  for(let i=0;i<30;i++) {
    const seed=`context-${mode}-${count}-${i}`;
    let state=createGameSetup({rulesMode:mode,playerCount:count,seed});
    const moves=[];
    while(currentStep(state)) {
      const step=currentStep(state),position=legalInitialCells(state)[0];
      const move={type:'place-initial-structure',ownerId:step.ownerId,structureType:step.structureType,stepIndex:state.placement.index,position};
      moves.push(move);state=applyInitialPlacement(state,move);
    }
    const selectionState=state;state=finishRoundOne(state);
    const actions=getLegalActions(state);if(actions.length)return {seed,moves,state,selectionState,build:actions[0]};
  }
  throw new Error('No real-resource test scenario found');
}
try {
  let ready=false;
  for(let i=0;i<100;i++) {
    if(server.exitCode!==null)throw new Error(`Vite exited: ${output}`);
    try{ready=(await fetch(origin)).ok;}catch{}
    if(ready)break;await sleep(100);
  }
  assert.ok(ready,`Vite did not become ready: ${output}`);
  browser=await chromium.launch(process.env.GAIA_BROWSER_CHANNEL?{channel:process.env.GAIA_BROWSER_CHANNEL}:{});
  const page=await browser.newPage({acceptDownloads:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await mkdir('test-results',{recursive:true});
  const popup=()=>page.getByRole('dialog',{name:'선택한 칸'});
  const hex=c=>page.locator(`.hex[data-q="${c.q}"][data-r="${c.r}"]`);
  async function noHorizontalScroll(){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');}
  async function insidePopup() {
    await expect(popup()).toBeVisible();
    await expect.poll(async()=>{
      const b=await popup().boundingBox(),v=page.viewportSize();
      return !!b&&b.x>=-1&&b.y>=-1&&b.x+b.width<=v.width+1&&b.y+b.height<=v.height+1;
    }).toBe(true);
    if(page.viewportSize().width<=760){assert.equal(await popup().getAttribute('data-side'),'bottom');const b=await popup().boundingBox();assert.ok(Math.abs(b.y+b.height-page.viewportSize().height)<=1);}
  }
  async function checkCleanUi(state) {
    await page.getByRole('tab',{name:'연구 트랙',exact:true}).click();
    await expect(page.getByRole('tabpanel',{name:'연구 트랙',exact:true})).toBeVisible();
    await expect(page.getByRole('tabpanel',{name:'메인 보드',exact:true})).toBeHidden();
    await expect(page.locator('[data-research-player]')).toHaveCount(state.players.length*6);
    await expect(page.locator('[data-technology-id]')).toHaveCount(15);
    for(const advanced of ['false','true']){
      const tile=page.locator(`[data-technology-id][data-advanced="${advanced}"][aria-disabled="false"]`).first();
      const remaining=await tile.getAttribute('data-remaining');
      await tile.click();
      const info=page.getByRole('dialog',{name:'기술 타일',exact:true});
      await expect(info).toBeVisible();await expect(info.locator('.technology-effect')).not.toBeEmpty();
      assert.equal(await tile.getAttribute('data-remaining'),remaining,'inspecting a tile does not acquire it');
      await info.getByRole('button',{name:'기술 정보 닫기'}).click();
      await expect(tile).toBeFocused();await tile.press('Enter');await expect(info).toBeVisible();await page.keyboard.press('Escape');await expect(info).toHaveCount(0);
    }

    await expect(page.locator('[data-overlay="lost-fleet"]')).toHaveCount(state.map.rulesMode==='lost-fleet'?1:0);
    assert.ok(await page.locator('.research-board image').evaluateAll(async nodes=>Promise.all(nodes.map(node=>new Promise(resolve=>{const im=new Image();im.onload=()=>resolve(im.naturalWidth>0);im.onerror=()=>resolve(false);im.src=node.getAttribute('href');}))).then(values=>values.every(Boolean))));
    const actionDialog=()=>page.getByRole('dialog',{name:'보드 행동',exact:true});
    const researchAction=page.locator('.research-board [data-board-action="PUBLIC_ACTION"]').first();
    await researchAction.click();await expect(actionDialog()).toBeVisible();
    await page.keyboard.press('Escape');await expect(researchAction).toBeFocused();
    if(state.map.rulesMode==='lost-fleet'){
      await page.getByRole('tab',{name:'잃어버린 함대',exact:true}).click();
      for(const type of ['CHOOSE_FEDERATION','ARTIFACT','PUBLIC_ACTION','CHOOSE_TECH']){
        const target=page.locator(`.fleet-boards [data-board-action="${type}"]`).first();
        if(await target.count()){
          await target.click();await expect(actionDialog()).toBeVisible();
          await actionDialog().getByRole('button',{name:'행동 정보 닫기'}).click();
          await expect(target).toBeFocused();await target.press('Enter');await expect(actionDialog()).toBeVisible();
          await page.keyboard.press('Escape');
        }
      }
      await noHorizontalScroll();
      await page.getByRole('tab',{name:'연구 트랙',exact:true}).click();
    }
    await noHorizontalScroll();
    await page.getByRole('tab',{name:'연구 트랙',exact:true}).press('ArrowLeft');
    await expect(page.getByRole('tab',{name:'메인 보드',exact:true})).toBeFocused();
    await expect(page.getByRole('tabpanel',{name:'메인 보드',exact:true})).toBeVisible();

    const scoring=page.getByRole('complementary',{name:'점수판',exact:true});
    const rounds=page.getByRole('complementary',{name:'라운드 점수판',exact:true});
    await expect(rounds.locator('[data-tile-id]')).toHaveCount(6);
    await expect(scoring.locator('[data-final-id]')).toHaveCount(2);
    assert.deepEqual(await rounds.locator('[data-tile-id]').evaluateAll(nodes=>nodes.map(n=>n.dataset.tileId)),state.main.roundScoring);
    await expect(rounds.locator('[aria-current="step"]')).toHaveAttribute('data-round',String(state.round.number));
    await expect(scoring.locator('[data-neutral]')).toHaveCount(0);
    assert.ok(await scoring.locator('img').evaluateAll(images=>images.every(im=>im.complete&&im.naturalWidth>0)));
    const scoreBox=await scoring.boundingBox(),mapBox=await page.locator('.map-panel').boundingBox();
    if(page.viewportSize().width>760){
      const playersBox=await page.locator('.game-layout>.players').boundingBox();
      assert.ok(playersBox.y+playersBox.height<=mapBox.y,'players are above the board');
    }
    const roundBox=await rounds.boundingBox();
    assert.ok(scoreBox.x>=roundBox.x+roundBox.width-1,'final goals to the right of round missions');
    assert.ok(scoreBox.y+scoreBox.height<=mapBox.y+1,'final goals above map');
    assert.ok(roundBox.y+roundBox.height<=mapBox.y+1,'round tiles above map');
    await rounds.locator('.round-scoring-list [role="button"]').first().click();
    await expect(rounds.locator('.scoring-detail')).toBeVisible();
    await rounds.getByRole('button',{name:'점수 타일 설명 닫기'}).click();
    await expect(page.getByTestId('current-turn')).toHaveCount(1);
    if(!['initial-placement','booster-selection'].includes(state.round.phase)){
      assert.deepEqual(await page.locator('[data-available-booster]').evaluateAll(nodes=>nodes.map(n=>n.dataset.availableBooster)),state.round.availableBoosters);
      assert.ok(await page.locator('.remaining-boosters img').evaluateAll(images=>images.every(im=>im.complete&&im.naturalWidth>0)));
    }

    await expect(page.locator('.map-toolbar,.map-footer,.turn-status')).toHaveCount(0);
    assert.ok(!(await page.locator('body').innerText()).includes('⬡'));
    assert.ok((await page.locator('.booster-choice,.owned-booster').allTextContents()).every(text=>text.trim()===''));
    const owned=page.locator('.owned-booster-button').first();
    if(await owned.count()){
      await owned.click();
      const info=page.getByRole('dialog',{name:'보유 부스터',exact:true});
      await expect(info).toBeVisible();
      await expect(info.locator('.owned-booster-detail')).toBeVisible();
      await info.getByRole('button',{name:'부스터 정보 닫기'}).click();
      await expect(owned).toBeFocused();
    }
    for(const player of state.players) {
      const card=page.locator(`[data-player="${player.id}"]`);
      for(const key of ['ore','credits','knowledge','qic'])assert.equal(Number(await card.locator(`[data-resource="${key}"]`).getAttribute('data-held')),player.resources[key]);
      for(const [index,label] of ['I','II','III'].entries())assert.equal(Number(await card.locator(`[data-power-zone="${label}"]`).getAttribute('data-token-count')),player.power.bowls[index]);
      assert.equal(Number(await card.locator('[data-power-zone="가이아"]').getAttribute('data-token-count')),player.gaiaPower);
    }
    const cards=await page.locator('.players').boundingBox(),board=await page.locator('.map-panel').boundingBox();
    assert.ok(page.viewportSize().width>760?cards.x>=board.x+board.width-1:cards.y>=board.y+board.height-1,'sidebar/stacked cards must not overlap the map');
    if(page.viewportSize().width>760){
      const strip=await page.locator('.player-strip').boundingBox(),visibleBoard=await page.locator('.board-surface > [role="tabpanel"]:visible').boundingBox();
      assert.ok(strip.y+strip.height<=visibleBoard.y,'player cards stay above tabs and action controls');
    }
  }
  async function download(mode,count) {
    const promise=page.waitForEvent('download');await page.getByRole('button',{name:'Game State 저장'}).click();
    const file=await promise;assert.ok(file.suggestedFilename().startsWith(`gaia-${mode}-${count}p-round-`));assert.ok(file.suggestedFilename().endsWith('-game-state.json')); 
    const path=`test-results/context-${mode}-${count}p-game-state.json`;await file.saveAs(path);
    const saved=JSON.parse(await readFile(path,'utf8'));assert.equal(saved.format,'gaia-project-game-state');assert.deepEqual(saved,JSON.parse(JSON.stringify(createGameSnapshot(saved.gameState))));return saved;
  }
  const cases=[...['base','lost-fleet'].flatMap(mode=>[2,3,4].map(count=>({mode,count,width:1440,height:900}))),
    ...[[1280,800],[390,844],[320,568]].flatMap(([width,height])=>[{mode:'base',count:2,width,height},{mode:'lost-fleet',count:4,width,height}])];
  for(const {mode,count,width,height} of cases) {
    const name=`${mode}-${count}p-${width}x${height}`,test=scenario(mode,count);
    await page.setViewportSize({width,height});await page.goto(`${origin}/tests/browser-local.html`);await page.getByRole('button',{name:'게임 셋업',exact:true}).waitFor();
    await expect(page.locator('.board')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Game State 저장'})).toHaveCount(0);
    assert.equal(await page.getByLabel('게임 모드',{exact:true}).inputValue(),'lost-fleet');
    assert.equal(await page.getByLabel('플레이어 수',{exact:true}).inputValue(),'4');
    assert.equal(await page.getByText('함께 탐험할 은하 만들기').count(),0);
    await page.evaluate(seed=>{crypto.randomUUID=()=>seed;},test.seed);
    await page.getByLabel('게임 모드',{exact:true}).selectOption(mode);
    await page.getByLabel('플레이어 수',{exact:true}).selectOption(String(count));
    await noHorizontalScroll();await page.screenshot({path:`test-results/context-setup-${name}.png`,fullPage:true});
    await page.getByRole('button',{name:'게임 셋업',exact:true}).click();await finishSoloAuction(page,Object.fromEntries(test.state.players.map(p=>[p.id,p.factionId])));
    const previewMap=(await download(mode,count)).gameState.map;
    assert.equal(await page.locator('.hex').count(),getCells(previewMap).length);
    // Decode every sector PNG to catch broken URLs after asset relocation.
    const sectorImages=await page.locator('.board image').evaluateAll(async nodes=>Promise.all(nodes.map(async node=>{
      const image=new Image();image.src=node.getAttribute('href');await image.decode();return image.naturalWidth;
    })));
    assert.equal(sectorImages.length,previewMap.sectors.length);
    assert.ok(sectorImages.every(width=>width>0));
    assert.equal(await page.getByLabel('게임 모드',{exact:true}).count(),0);
    assert.equal(await page.getByLabel('플레이어 수',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'새 맵 생성'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'게임 셋업',exact:true}).count(),0);
    assert.equal(await page.getByText('셋업 안내',{exact:true}).count(),0);
    assert.equal(await popup().count(),0);assert.equal(await page.getByTestId('mine-preview').count(),0);
    const saved=await download(mode,count);
    const board=await page.locator('.board').boundingBox();
    assert.ok(board.width<=width&&board.height<=height*(width<=600?.59:.79)+1);
    const cards=await page.locator('.players').boundingBox();assert.ok(cards.y+cards.height<=board.y,'players are above the board');
    const screenCells=await page.locator('.hex').evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect();return {q:n.dataset.q,r:n.dataset.r,x:b.x+b.width/2,y:b.y+b.height/2,width:b.width,height:b.height};}));
    const extremes=[...screenCells].sort((a,b)=>a.x-b.x),vertical=[...screenCells].sort((a,b)=>a.y-b.y);
    const center=[...screenCells].sort((a,b)=>Math.hypot(a.x-(board.x+board.width/2),a.y-(board.y+board.height/2))-Math.hypot(b.x-(board.x+board.width/2),b.y-(board.y+board.height/2)))[0];
    for(const cell of [extremes[0],extremes.at(-1),vertical[0],vertical.at(-1),center]) {
      await hex(cell).click();await insidePopup();assert.equal(await hex(cell).getAttribute('aria-pressed'),'true');
      await page.screenshot({path:`test-results/context-edge-${name}-${cell.q}-${cell.r}.png`});
      await page.keyboard.press('Escape');await expect(popup()).toHaveCount(0);
      assert.equal(await hex(cell).evaluate(n=>document.activeElement===n),true);
    }
    // Selection updates without closing first; actionless cells still show information.
    const invalid=page.locator('.hex[data-legal="false"]').first();await invalid.click();await insidePopup();
    assert.equal(await popup().getByRole('button',{name:'배치 확인',exact:true}).count(),0);
    const panelBox=await popup().boundingBox();
    const another=await page.locator('.hex:not(.selected)').evaluateAll((nodes,panel)=>nodes.map(n=>{const b=n.getBoundingClientRect();return {q:n.dataset.q,r:n.dataset.r,x:b.x+b.width/2,y:b.y+b.height/2};}).find(c=>c.x>0&&c.x<innerWidth&&c.y>0&&c.y<innerHeight&&(c.x<panel.x||c.x>panel.x+panel.width||c.y<panel.y||c.y>panel.y+panel.height)),panelBox);
    assert.ok(another,'another visible cell can be selected while the nonmodal popup is open');
    await hex(another).click();await insidePopup();assert.equal(await hex(another).getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('[data-structure]').count(),0,'selection is only a preview');
    await page.locator('.brand').click();await expect(popup()).toHaveCount(0);
    for(const [i,move] of test.moves.entries()) {
      const target=hex(move.position);await target.scrollIntoViewIfNeeded();
      const cell=getCells(saved.gameState.map).find(c=>c.q===move.position.q&&c.r===move.position.r);
      if(cell.kind==='DeepSpace')await target.click();else {await target.focus();await page.keyboard.press('Enter');}
      await insidePopup();
      assert.equal(await page.locator('[data-structure]').count(),i);
      const button=popup().getByRole('button',{name:'배치 확인',exact:true});await button.focus();await page.keyboard.press('Enter');
      await expect(popup()).toHaveCount(0);
      await expect(page.locator('[data-structure]')).toHaveCount(i+1);
      await page.getByRole('button',{name:'처음으로 되돌리기',exact:true}).click();
      await expect(page.locator('[data-structure]')).toHaveCount(i);
      await target.click();await button.click();await page.getByRole('button',{name:'턴 종료',exact:true}).click();
      await expect(popup()).toHaveCount(0);assert.equal(await page.locator('[data-structure]').count(),i+1);
    }
    let roundState=test.selectionState;
    await page.screenshot({path:`test-results/boosters-${name}.png`,fullPage:true});
    const selectionPanel=await page.locator('.round-panel').boundingBox();assert.ok(selectionPanel.width<=await page.locator('.board-workspace').evaluate(n=>n.clientWidth));
    while(roundState.round.phase!=='action') {
      const action=getLegalGameActions(roundState)[0];assert.ok(action);
      const player=roundState.players.find(p=>p.id===action.playerId);
      assert.match(await page.getByTestId('current-turn').getAttribute('data-active-player'),new RegExp(`^${player.id}$`));
      if(action.type==='SELECT_BOOSTER') {
        const buttons=page.locator('.booster-choice');await expect(buttons).toHaveCount(roundState.round.availableBoosters.length);
        const images=await buttons.locator('img').evaluateAll(async nodes=>Promise.all(nodes.map(async image=>{await image.decode();return image.naturalWidth;})));
        assert.ok(images.every(w=>w>0));
        await page.locator(`[data-booster-id="${action.boosterId}"] img`).click();
        await expect(page.locator(`[data-booster-id="${action.boosterId}"]`)).toHaveCount(1);
        await page.getByRole('button',{name:'취소',exact:true}).click();
        await expect(page.getByRole('dialog',{name:'부스터 선택 확인',exact:true})).toHaveCount(0);
        await page.locator(`[data-booster-id="${action.boosterId}"] img`).click();
        await page.getByRole('button',{name:'부스터 선택 확인',exact:true}).click();
        await expect(page.locator(`[data-booster-id="${action.boosterId}"]`)).toHaveCount(0);
        await expect(page.locator(`[data-player="${action.playerId}"] [data-booster="${action.boosterId}"]`)).toBeVisible();
      } else if(action.type==='RESOLVE_INCOME') {
        const choice=page.locator(`[data-income-icon="${action.iconId}"][data-income-option="${action.option}"]`);
        await choice.click();
        const selected=page.locator(`[data-income-icon="${action.iconId}"][aria-pressed="true"]`);
        const order=await selected.getAttribute('data-income-order');
        assert.ok(Number(order)>0);
        await selected.click();
        await expect(page.locator(`[data-income-icon="${action.iconId}"][aria-pressed="true"]`)).toHaveCount(0);
        await choice.click();
        assert.equal(await selected.getAttribute('data-income-order'),order);
        const preview=executeGameAction(roundState,action);
        if(!preview.round.pendingIncome.some(i=>i.playerId===action.playerId))await page.getByRole('button',{name:'수입 순서 확인',exact:true}).click();
      } else if(action.type==='FINISH_INCOME')await page.getByRole('button',{name:'수입 완료 · 1라운드 시작',exact:true}).click();
      else await page.locator(`[data-main-action="${action.type}"]`).filter({hasText:actionLabel(action)}).first().click();
      roundState=executeGameAction(roundState,action);
      for(const p of roundState.players) {
        for(const resource of ['ore','credits','knowledge','qic'])assert.equal(Number(await page.locator(`[data-player="${p.id}"]`).getAttribute(`data-${resource}`)),p.resources[resource]);
      }
      await noHorizontalScroll();
      await checkCleanUi(roundState);
    }
    assert.equal(await page.getByTestId('current-turn').getAttribute('data-active-player'),test.state.firstPlayerId);
    assert.equal(await page.getByTestId('mine-preview').count(),0);
    await hex(test.build.position).click();await insidePopup();
    const cost=await page.getByTestId('mine-total').evaluate(n=>({...n.dataset}));
    for(const resource of ['ore','credits','qic'])assert.equal(Number(cost[resource]),test.build.cost.total[resource]);
    await page.screenshot({path:`test-results/context-cost-${name}.png`});
    // Resizing an open desktop popup changes it into a bottom panel, then re-anchors it.
    if(width>760){await page.setViewportSize({width:390,height:844});await insidePopup();await page.setViewportSize({width,height});await insidePopup();}
    const before=await page.locator('[data-player="p1"]').evaluate(n=>({...n.dataset}));
    const build=popup().getByRole('button',{name:'광산 건설',exact:true});await build.focus();await page.keyboard.press('Enter');
    await expect(popup()).toHaveCount(0);assert.equal(await page.locator('[data-structure]').count(),test.moves.length+1);
    const after=await page.locator('[data-player="p1"]').evaluate(n=>({...n.dataset}));
    for(const resource of ['ore','credits','qic'])assert.equal(Number(after[resource]),Number(before[resource])-Number(cost[resource]));
    await hex(test.build.position).click();await insidePopup();assert.match(await popup().textContent(),/소유자 P1/);
    assert.equal(await popup().getByRole('button',{name:'광산 건설',exact:true}).count(),0);await page.getByLabel('칸 정보 닫기').click();
    // Draft changes are visible, but save/history remain committed until confirmation.
    assert.equal((await download(mode,count)).gameState.structures.length,test.state.structures.length);
    const draftPanel=page.getByRole('region',{name:'행동 확인'});
    await draftPanel.getByRole('button',{name:'이전 단계',exact:true}).click();
    assert.equal(await page.locator('[data-structure]').count(),test.moves.length);
    await hex(test.build.position).click();await insidePopup();
    await popup().getByRole('button',{name:'광산 건설',exact:true}).click();
    await draftPanel.getByRole('button',{name:'차례 처음으로',exact:true}).click();
    assert.equal(await page.locator('[data-structure]').count(),test.moves.length);
    await hex(test.build.position).click();await insidePopup();
    await popup().getByRole('button',{name:'광산 건설',exact:true}).click();
    await draftPanel.getByRole('button',{name:'확인',exact:true}).click();
    let responses=0;
    while(await page.getByRole('button',{name:'충전 거절',exact:true}).count()){assert.ok(responses++<count);await page.getByRole('button',{name:'충전 거절',exact:true}).click();}
    const freeMenu=page.locator('[data-action-category="FREE_ACTION"]');if(await freeMenu.count())await freeMenu.click();
    await expect(page.getByRole('button',{name:'턴 종료',exact:true})).toBeEnabled();
    assert.equal(await page.getByTestId('current-turn').getAttribute('data-active-player'),'p1');
    await page.getByRole('button',{name:'턴 종료',exact:true}).click();
    assert.equal(await page.getByTestId('current-turn').getAttribute('data-active-player'),'p2');
    const afterSave=await download(mode,count);assert.deepEqual(afterSave.gameState.map,saved.gameState.map);assert.equal(afterSave.gameState.structures.length,test.state.structures.length+1);assert.ok(afterSave.derived.cells.some(c=>c.position.q===test.build.position.q&&c.position.r===test.build.position.r&&c.structures.some(s=>s.ownerId==='p1')));
    const images=await page.locator('.structure-marker image').evaluateAll(async nodes=>Promise.all(nodes.map(async n=>{const im=new Image();im.src=n.getAttribute('href');await im.decode();return im.naturalWidth;})));assert.ok(images.every(w=>w===256));
    await noHorizontalScroll();await page.screenshot({path:`test-results/context-built-${name}.png`,fullPage:true});
    measurements.push({mode,count,viewport:{width,height},board,minimumHexWidth:Math.min(...screenCells.map(c=>c.width))});
    // M9: synchronize the real engine state with the browser, execute research, then pass everyone.
    let mainState=executeGameAction(test.state,{...test.build,holdTurn:true});
    while(mainState.action.pendingPower.length)mainState=executeGameAction(mainState,getLegalGameActions(mainState).find(a=>a.type==='RESOLVE_POWER'&&!a.accept));
    mainState=executeGameAction(mainState,getLegalMainActions(mainState).find(a=>a.type==='END_TURN'));
    async function clickAction(a){
      if(a.type==='RESOLVE_POWER'){await page.getByRole('button',{name:'충전 거절',exact:true}).click();return;}
      if(a.type==='RESOLVE_INCOME'){
        await page.locator(`[data-income-icon="${a.iconId}"][data-income-option="${a.option}"]`).click();
        const preview=executeGameAction(mainState,a);
        if(!preview.round.pendingIncome.some(i=>i.playerId===a.playerId))await page.getByRole('button',{name:'수입 순서 확인',exact:true}).click();
        return;
      }
      if(a.type==='RESEARCH'||a.type==='CHOOSE_RESEARCH'){
        const category=page.locator('[data-action-category="RESEARCH"]');if(await category.count())await category.click();
        await expect(page.locator('#board-tab-research')).toHaveAttribute('aria-selected','true');
        const before=await download(mode,count);
        const text=page.locator(`[data-research-option="${a.track??'skip'}"]`);
        await text.click();await expect(text).toHaveAttribute('aria-pressed','true');
        if(a.track){
          const board=page.locator(`[data-research-choice="${a.track}"]`);
          await expect(board).toHaveAttribute('aria-pressed','true');
          await board.click();await expect(text).toHaveAttribute('aria-pressed','false');
          await board.click();await expect(text).toHaveAttribute('aria-pressed','true');
        }
        assert.deepEqual((await download(mode,count)).gameState,before.gameState);
        await page.getByRole('button',{name:'연구 확인',exact:true}).click();return;
      }
      if(a.type==='FINISH_INCOME'){await page.getByRole('button',{name:`수입 완료 · ${mainState.round.number}라운드 시작`,exact:true}).click();return;}
      const button=a.type==='PASS'&&a.boosterId?page.getByRole('button',{name:`${booster(a.boosterId).name} 부스터로 패스`,exact:true}):page.locator(`[data-main-action="${a.type}"]`).filter({hasText:actionLabel(a)}).first();
      const category=page.locator(`[data-action-category="${a.type}"]`);if(await category.count())await category.click();
      await button.click();
    }
    const research=getLegalMainActions(mainState).find(a=>a.type==='RESEARCH');
    if(research){await clickAction(research);mainState=executeGameAction(mainState,{...research,holdTurn:true});
      for(let n=0;mainState.main.pending.length;n++){assert.ok(n<30);const a=getLegalGameActions(mainState).find(a=>a.type==='RESOLVE_POWER'&&!a.accept)??getLegalGameActions(mainState)[0];await clickAction(a);mainState=executeGameAction(mainState,a);}
      if(await page.getByRole('region',{name:'행동 확인'}).count())await page.getByRole('region',{name:'행동 확인'}).getByRole('button',{name:'확인',exact:true}).click();
      while(mainState.action.pendingPower.length){const a=getLegalGameActions(mainState).find(a=>a.type==='RESOLVE_POWER'&&!a.accept);await clickAction(a);mainState=executeGameAction(mainState,a);}
      const end=getLegalMainActions(mainState).find(a=>a.type==='END_TURN');if(end){await clickAction(end);mainState=executeGameAction(mainState,end);}
    }
    const firstPass=mainState.action.currentPlayerId;
    while(mainState.round.phase==='action'){const a=getLegalMainActions(mainState).find(a=>a.type==='PASS');assert.ok(a);await clickAction(a);await page.getByRole('region',{name:'행동 확인'}).getByRole('button',{name:'확인',exact:true}).click();mainState=executeGameAction(mainState,a);}
    assert.equal(mainState.round.number,2);
    while(mainState.round.phase!=='action'){const a=getLegalGameActions(mainState)[0];assert.ok(a);await clickAction(a);mainState=executeGameAction(mainState,a);}
    assert.equal(await page.getByTestId('current-turn').getAttribute('data-active-player'),firstPass);
    await checkCleanUi(mainState);await noHorizontalScroll();
    await page.screenshot({path:`test-results/main-actions-round-two-${name}.png`,fullPage:true});
    await page.getByRole('button',{name:'새 게임 설정',exact:true}).click();assert.equal(await page.getByLabel('게임 모드',{exact:true}).count(),1);
    console.log(`PASS ${name}: setup/play, board size, edge popovers, keyboard, initial placement, BUILD_MINE, power response, JSON.`);
  }
  assert.deepEqual(errors,[]);await writeFile('test-results/context-measurements.json',JSON.stringify(measurements,null,2));
} finally {await browser?.close();server.kill();}
