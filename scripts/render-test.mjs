import { finishRoundOne } from '../tests/round-helpers.ts';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { writeFileSync } from 'node:fs';
import { MapBoard } from '../test-results/ssr/MapBoard.js';
import { generateMap, getCells } from '../src/map/state.ts';
for(const rulesMode of ['base','lost-fleet'])for(const playerCount of [2,3,4]) {
  const map=generateMap({rulesMode,playerCount,seed:'render-check'});
  const html=renderToStaticMarkup(createElement(MapBoard,{map,coordinates:false,selected:null,onSelect:()=>{}}));
  assert.equal((html.match(/<image /g)||[]).length,map.sectors.length);
  assert.ok(!html.includes('class="hex'));
  assert.equal(html.includes('map_interspace_eclipse-'),rulesMode==='lost-fleet');
  const cells=getCells(map),selected=cells[0];
  const inspected=renderToStaticMarkup(createElement(MapBoard,{map,coordinates:true,selected,onSelect:()=>{}}));
  assert.equal((inspected.match(/role="button"/g)||[]).length,cells.length);
  assert.equal((inspected.match(/aria-pressed="true"/g)||[]).length,1);
  assert.ok(!inspected.includes('NaN'));assert.ok(!inspected.includes('undefined'));
  const dimensions=[...html.matchAll(/<image[^>]*x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)];
  assert.equal(dimensions.length,map.sectors.length);
  const renderedTiles=map.sectors;
  for(const [i,[,x,y,w,h]]of dimensions.entries()){
    assert.ok(+w>0&&+h>0);assert.ok(+x<0&&+y<0);assert.ok(Math.abs(-2*(+y)-(+h))<1e-8);
    const kind=renderedTiles[i].kind??'Main';
    assert.ok(Math.abs(+w-(kind==='Main'?650:kind==='DeepSpace'?284.375:162.5))<1e-8);
    assert.ok(Math.abs(+h-Math.sqrt(3)*81.25*(kind==='Main'?5:kind==='DeepSpace'?2:1))<1e-8);
  }
  writeFileSync(`test-results/${rulesMode}-${playerCount}p.svg`,html);
  writeFileSync(`test-results/${rulesMode}-${playerCount}p-render.json`,JSON.stringify(map,null,2));
  console.log(`PASS SSR ${rulesMode}/${playerCount}: ${map.sectors.length} tiles, ${cells.length} cells, coordinate toggle and selection.`);
}

// Render complete starting positions with colored structure PNGs and no number badges.
const { createInitialGame, currentStep, legalInitialCells, applyInitialPlacement }=await import('../src/game/setup.ts');
const { createPlayers, faction }=await import('../src/game/factions.ts');
for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]) {
  const ids=(mode==='base'?['xenos','ivits','terrans','geodens']:['tinkeroids','moweyds','ivits','xenos']).slice(0,count);
  let game=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'structure-render'}),createPlayers(ids),'p1');
  const before=renderToStaticMarkup(createElement(MapBoard,{map:game.map,coordinates:false,interactive:true,selected:null,onSelect:()=>{},structures:game.structures,players:game.players,legalCells:legalInitialCells(game)}));
  assert.equal((before.match(/data-legal="true"/g)||[]).length,legalInitialCells(game).length);
  assert.equal((before.match(/role="button"/g)||[]).length,getCells(game.map).length,'placement works with coordinates off');
  while(currentStep(game)) {
    const step=currentStep(game),cell=legalInitialCells(game)[0];
    game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:cell});
  }
  const html=renderToStaticMarkup(createElement(MapBoard,{map:game.map,coordinates:false,interactive:true,selected:null,onSelect:()=>{},structures:game.structures,players:game.players}));
  assert.equal((html.match(/data-structure="/g)||[]).length,game.structures.length);
  assert.equal((html.match(/<circle /g)||[]).length,0);
  assert.equal((html.match(/<text /g)||[]).length,0);
  assert.ok(html.includes('mine-'));assert.ok(html.includes('planetary_institute-'));
  assert.equal((html.match(/data-layer="structure-edges"/g)||[]).length,game.structures.length);
  assert.ok(!html.includes('feConvolveMatrix'));
  assert.equal((html.match(/filter="url\(#.*?-structure-p[1-4]\)"/g)||[]).length,game.structures.length);
  assert.equal((html.match(/<feColorMatrix data-layer="structure-tint"/g)||[]).length,game.players.length);
  for(const player of game.players){assert.ok(html.includes(`P${player.number} ${faction(player.factionId).name}`));}
  writeFileSync(`test-results/setup-${mode}-${count}p.svg`,html);
  console.log(`PASS setup SSR ${mode}/${count}: legal targets, real structure images, ownership and completion.`);
}

// M4: actual-resource costs and post-build marker, plus the blocking response panel.
const { BuildTurn,MinePreview }=await import('../test-results/controls/BuildControls.js');
const { createGameSetup }=await import('../src/game/setup.ts');
const { getLegalActions,previewBuildMine,executeBuildMine }=await import('../src/game/build-mine.ts');
for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]) {
  let game,actions;
  for(let seed=0;seed<30;seed++) {
    game=createGameSetup({rulesMode:mode,playerCount:count,seed});
    while(currentStep(game)){const s=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:s.ownerId,stepIndex:game.placement.index,structureType:s.structureType,position:legalInitialCells(game)[0]});}
    game=finishRoundOne(game);
    actions=getLegalActions(game);if(actions.length)break;
  }
  assert.ok(actions.length);
  const action=actions[0],quote=previewBuildMine(game,action);
  const html=renderToStaticMarkup(createElement(MinePreview,{preview:quote,onBuild:()=>{}}));
  assert.ok(html.includes(`data-ore="${action.cost.total.ore}"`));assert.ok(html.includes(`data-qic="${action.cost.total.qic}"`));
  assert.ok(html.includes('광산 건설'));assert.ok(!html.includes('disabled'));
  const next=executeBuildMine(game,action);
  const board=renderToStaticMarkup(createElement(MapBoard,{map:next.map,coordinates:false,interactive:true,selected:null,onSelect:()=>{},structures:next.structures,players:next.players,legalCells:getLegalActions(next).map(a=>a.position)}));
  assert.equal((board.match(/data-structure="/g)||[]).length,game.structures.length+1);
  const turn=renderToStaticMarkup(createElement(BuildTurn,{game:next,legalCount:getLegalActions(next).length,onResolve:()=>{}}));
  if(next.action.pendingPower.length)assert.ok(turn.includes('충전 수락')&&turn.includes('충전 거절'));
  assert.ok(!board.includes('NaN'));assert.ok(!turn.includes('undefined'));
  writeFileSync(`test-results/build-${mode}-${count}p.svg`,board);
  writeFileSync(`test-results/build-${mode}-${count}p.html`,html+turn);
  console.log(`PASS BUILD_MINE SSR ${mode}/${count}: actual resources, preview, new mine and turn/response UI.`);
}

// M5: settings are removed from play, not merely disabled/hidden. No fixed cell action box.
const { App }=await import('../test-results/app/App.js');
const setupHtml=renderToStaticMarkup(createElement(App));
assert.ok(setupHtml.includes('aria-label="게임 모드"'));
assert.ok(setupHtml.includes('aria-label="플레이어 수"'));
assert.ok(!setupHtml.includes('새 맵 생성'));assert.ok(setupHtml.includes('게임 셋업'));
assert.ok(!setupHtml.includes('aria-label="게임 맵"'));
assert.ok(!setupHtml.includes('class="board'));
assert.ok(!setupHtml.includes('data-sector='));
assert.ok(!setupHtml.includes('함께 탐험할'));
assert.ok(!setupHtml.includes('Game State 저장'));
// Opening setup must not draw a board or consume a random seed.
const originalUUID=crypto.randomUUID;
try{crypto.randomUUID=()=>{throw new Error('Unexpected random generation before setup');};renderToStaticMarkup(createElement(App));}finally{crypto.randomUUID=originalUUID;}
for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]) {
  let game=createGameSetup({rulesMode:mode,playerCount:count,seed:0});
  for(const phase of ['placing','complete']) {
    if(phase==='complete')while(currentStep(game)){const s=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:s.ownerId,stepIndex:game.placement.index,structureType:s.structureType,position:legalInitialCells(game)[0]});}
    const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
    assert.ok(!html.includes('aria-label="게임 모드"'));assert.ok(!html.includes('aria-label="플레이어 수"'));
    assert.ok(!html.includes('새 맵 생성'));assert.ok(!html.includes('게임 셋업'));assert.ok(!html.includes('셋업 안내'));
    assert.ok(!html.includes('함께 탐험할'));assert.ok(!html.includes('mine-preview'));assert.ok(!html.includes('aria-label="선택한 칸"'));
    assert.equal((html.match(/data-player="/g)||[]).length,count);
    assert.equal((html.match(/data-testid="current-turn"/g)||[]).length,1);
    assert.ok(!html.includes('⬡')&&!html.includes('map-toolbar')&&!html.includes('건설 차례'));
    assert.equal((html.match(/data-sector="/g)||[]).length,game.map.sectors.length);
  }
  console.log(`PASS gameplay UI SSR ${mode}/${count}: setup-only controls removed, turn/resources retained, actions require selection.`);
}

// M7: render every intermediate state from initial placement through first action.
const {getLegalGameActions,executeGameAction}=await import('../src/game/actions.ts');
const {roundPlayer}=await import('../src/game/round.ts');
for(const rulesMode of ['base','lost-fleet'])for(const playerCount of [2,3,4]) {
  let game=createGameSetup({rulesMode,playerCount,seed:'round-ui',firstPlayerId:'p2'});
  while(currentStep(game)) {
    const step=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]});
  }
  let iterations=0;
  while(game.round.phase!=='action') {
    assert.ok(iterations++<100);
    const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
    const player=game.players.find(p=>p.id===roundPlayer(game));
    if(game.round.phase==='booster-selection') {
      assert.ok(html.includes(`${faction(player.factionId).name} 차례`));
      assert.equal((html.match(/class="booster-choice"/g)||[]).length,game.round.availableBoosters.length);
      for(const id of game.round.availableBoosters)assert.ok(html.includes(`data-booster-id="${id}"`));
      for(const id of Object.values(game.round.selectedBoosters)) {
        assert.ok(html.includes(`data-booster="${id}"`));assert.ok(!html.includes(`data-booster-id="${id}"`));
      }
      assert.ok(html.includes('.png'));
    } else {
      assert.ok(!html.includes('수입 내역 · 전후 비교'));
      assert.ok(html.includes('class="history-changes"'));
      assert.ok(!html.includes('<summary>자원 변화</summary>'));
      if(game.round.phase==='income'&&!game.round.pendingIncome.length)assert.ok(html.includes('수입 완료 · 1라운드 시작'));
      if(game.round.phase==='gaia')assert.ok(html.includes('후속 선택'));
    }
    assert.ok(!html.includes('undefined'));assert.ok(!html.includes('NaN'));
    writeFileSync(`test-results/round-${rulesMode}-${playerCount}p-${iterations}.html`,html);
    game=executeGameAction(game,getLegalGameActions(game)[0]);
  }
  assert.equal(game.action.currentPlayerId,'p2');assert.ok(game.round.gaiaComplete);
  const finalHtml=renderToStaticMarkup(createElement(App,{initialGame:game}));
  assert.ok(finalHtml.includes(`${faction(game.players.find(p=>p.id===game.firstPlayerId).factionId).name} 차례`));
  assert.equal((finalHtml.match(/class="owned-booster"/g)||[]).length,playerCount);
  console.log(`PASS round UI SSR ${rulesMode}/${playerCount}: image choices, ownership, removal, income, original first player.`);
}

// M8: visible copy, resource deltas, bowl counts and image-only booster controls.
const {playerIncome}=await import('../src/ui/player-display.ts');
const {BOOSTERS}=await import('../src/game/boosters.ts');
for(const rulesMode of ['base','lost-fleet'])for(const playerCount of [2,3,4]) {
  let game=createGameSetup({rulesMode,playerCount,seed:'cleanup-ui'});
  while(currentStep(game)){const s=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:s.ownerId,stepIndex:game.placement.index,structureType:s.structureType,position:legalInitialCells(game)[0]});}
  let n=0;
  do {
    const html=renderToStaticMarkup(createElement(App,{initialGame:game})),visible=html.replace(/<[^>]*>/g,'');
    assert.equal((html.match(/data-testid="current-turn"/g)||[]).length,1);
    assert.ok(!html.includes('map-toolbar')&&!html.includes('map-footer')&&!html.includes('⬡'));
    assert.ok(!visible.includes('건설 차례')&&!visible.includes('건설 가능한 칸'));
    for(const match of html.matchAll(/<(button|span) class="(?:booster-choice|owned-booster)"[^>]*>([\s\S]*?)<\/\1>/g)) {
      assert.equal(match[2].replace(/<[^>]*>/g,'').trim(),'');assert.ok(match[2].includes('<img'));
    }
    for(const tile of BOOSTERS)if(tile.effect.includes('/'))assert.ok(!visible.includes(tile.effect));
    for(const p of game.players) {
      const income=playerIncome(game,p);
      for(const key of ['ore','credits','knowledge','qic'])assert.ok(html.includes(`data-resource="${key}" data-held="${p.resources[key]}" data-income="${income.resource[key]}"`));
      for(const [i,label] of ['I','II','III'].entries())assert.ok(html.includes(`data-power-zone="${label}" data-token-count="${p.power.bowls[i]}"`));
      assert.ok(html.includes(`data-power-zone="가이아" data-token-count="${p.gaiaPower}"`));
    }
    assert.ok(!html.includes('income-legend')); 
    if(game.round.phase==='action')break;
    assert.ok(n++<100);game=executeGameAction(game,getLegalGameActions(game)[0]);
  }while(true);
  // Brainstone is a separate symbol; moving it never increments regular bowl counts.
  for(const zone of [0,1,2,'gaia']) {
    game.players[0].power.brainstone=zone;
    const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
    const label=zone==='gaia'?'가이아':['I','II','III'][zone];
    assert.ok(html.includes(`aria-label="브레인스톤 · ${label} 구역"`));
    assert.match(html,/class="brainstone"[^>]*><image[^>]*brainstone[^" ]*\.png/);
  }
  console.log(`PASS cleanup UI SSR ${rulesMode}/${playerCount}: one turn, held/income values, power bowls, Brainstone and image-only boosters.`);
}

// M9: render all public/choice phases and verify the phase controls survive round transitions.
const {getLegalMainActions}=await import('../src/game/main-actions.ts');
function assertRemainingBoosters(game){
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 const ids=[...html.matchAll(/data-available-booster="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(ids,game.round.availableBoosters);
 assert.ok(ids.every(id=>!Object.values(game.round.selectedBoosters).includes(id)));
 assert.ok(!html.includes('부스터를 선택하세요')&&!html.includes('aria-label="라운드 부스터 선택"'));
 if(game.round.phase==='booster-selection'){
  const panel=html.match(/<section class="remaining-boosters"[\s\S]*?<\/section>/)[0];
  assert.equal((panel.match(/data-booster-id=/g)||[]).length,ids.length);
  assert.equal((html.match(/data-booster-id=/g)||[]).length,ids.length,'only the remaining booster panel offers selection');
 }
 return html;
}

for(const rulesMode of ['base','lost-fleet'])for(const playerCount of [2,3,4]){
 let game=createGameSetup({rulesMode,playerCount,seed:'main-ui'});
 assertRemainingBoosters(game);
 while(currentStep(game)){const step=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]});}
 const chooser=roundPlayer(game),other=game.players.find(p=>p.id!==chooser).id;
 for(const [playerId,busy,enabled] of [[chooser,false,true],[other,false,false],[chooser,true,false]]){
  const html=renderToStaticMarkup(createElement(App,{initialGame:game,online:{revision:0,game,playerId,names:{},busy,send:async()=>{}}}));
  const buttons=[...html.matchAll(/<button class="booster-choice" data-booster-id="[^"]+"[^>]*>/g)];
  assert.equal(buttons.length,game.round.availableBoosters.length);
  assert.ok(buttons.every(([tag])=>tag.includes('disabled=""')===!enabled),'only the connected choosing player can select a remaining booster');
 }
 while(game.round.phase==='booster-selection'){
  assertRemainingBoosters(game);
  game=executeGameAction(game,getLegalGameActions(game).find(a=>a.type==='SELECT_BOOSTER'));
 }
 game=finishRoundOne(game);assertRemainingBoosters(game);
 let html=renderToStaticMarkup(createElement(App,{initialGame:game}));assert.ok(html.includes('aria-label="메인 액션"'));assert.ok(html.includes('>연방</button>'));assert.ok(html.includes('data-action-category="PASS"'));
 const research=getLegalMainActions(game).find(a=>a.type==='RESEARCH');if(research){game=executeGameAction(game,{...research,holdTurn:true});while(game.main.pending.length)game=executeGameAction(game,getLegalGameActions(game)[0]);html=renderToStaticMarkup(createElement(App,{initialGame:game}));assert.ok(html.includes('턴 종료'));game=executeGameAction(game,getLegalMainActions(game).find(a=>a.type==='END_TURN'));}
 while(game.round.phase==='action'){game=executeGameAction(game,getLegalMainActions(game).find(a=>a.type==='PASS'));assertRemainingBoosters(game);}
 assert.equal(game.round.number,2);html=renderToStaticMarkup(createElement(App,{initialGame:game}));assert.ok(html.includes('2라운드 수입'));
 game=finishRoundOne(game);html=renderToStaticMarkup(createElement(App,{initialGame:game}));assert.ok(html.includes('aria-label="메인 액션"'));assert.equal((html.match(/data-testid="current-turn"/g)||[]).length,1);assert.ok(!html.includes('undefined'));assert.ok(!html.includes('NaN'));
 writeFileSync(`test-results/main-actions-${rulesMode}-${playerCount}p.html`,html);
 console.log(`PASS main actions SSR ${rulesMode}/${playerCount}: action controls, post-action exchange, pass, next income and action.`);
}

// M10: saved tile order, mode-specific neutral values and current-round highlighting.
for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 const game=createGameSetup({rulesMode:mode,playerCount:count,seed:'scoring-render'});
 const saved=JSON.parse(JSON.stringify(game));
 for(const number of [1,2,6]){
  saved.round.number=number;
  const html=renderToStaticMarkup(createElement(App,{initialGame:saved}));
  assert.equal((html.match(/data-tile-id=/g)||[]).length,6);
  const angles=[...html.matchAll(/data-round="\d+"[^>]*transform="rotate\(([-\d]+)\)"/g)].map(m=>+m[1]);
  assert.deepEqual(angles,[-75,-45,-15,15,45,75]);
  const xPositions=angles.map(angle=>350*Math.sin(angle*Math.PI/180));
  assert.ok(xPositions.every((x,i)=>i===0||x>xPositions[i-1]),'round 1 is leftmost; rounds increase to the right');
  assert.ok(html.includes('translate(0 -350) rotate(75)'),'round 1 label stays upright');
  assert.equal((html.match(/data-final-id=/g)||[]).length,2);
  assert.equal((html.match(/aria-current="step"/g)||[]).length,1);
  assert.ok(new RegExp(`data-round="${number}"[^>]*aria-current="step"`).test(html));
  assert.deepEqual([...html.matchAll(/data-tile-id="([^"]+)"/g)].map(m=>m[1]),game.main.roundScoring);
  assert.deepEqual([...html.matchAll(/data-final-id="([^"]+)"/g)].map(m=>m[1]),game.main.finalScoring);
  assert.ok(!html.includes('class="neutral-score"'));
  assert.ok(!html.includes('undefined'));assert.ok(!html.includes('NaN'));
 }
 saved.round.phase='ended';assert.ok(!renderToStaticMarkup(createElement(App,{initialGame:saved})).includes('aria-current="step"'));
 console.log(`PASS scoring UI SSR ${mode}/${count}: saved IDs, round 1/2/6 highlight, neutral thresholds and game end.`);
}

// Research view uses saved progress and the selected expansion economy side.
for(const mode of ['base','lost-fleet'])for(const count of [2,3,4])for(const side of ['A','B']){
 const game=createGameSetup({rulesMode:mode,playerCount:count,seed:'research-view'});game.main.economySide=side;
 game.players.forEach((p,i)=>Object.keys(p.research).forEach((track,t)=>p.research[track]=(i+t)%6));
 const before=JSON.stringify(game),html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.equal(JSON.stringify(game),before);
 assert.ok(html.includes('id="board-tab-map" role="tab" aria-selected="true"'));
 assert.ok(html.includes('id="board-tab-research" role="tab" aria-selected="false"'));
 assert.equal(html.includes('id="board-tab-ships"'),mode==='lost-fleet');
 assert.equal(html.includes('id="board-panel-ships"'),mode==='lost-fleet');
 const shipIds=game.map.sectors.filter(s=>s.kind==='Interspace'&&['rebellion','eclipse','tfmars','twilight'].includes(s.id)).map(s=>s.id).sort();
 assert.deepEqual([...html.matchAll(/data-ship-board="([^"]+)"/g)].map(m=>m[1]).sort(),shipIds);
 if(mode==='lost-fleet')assert.ok(html.includes('잃어버린 함대</button>'));
 const shipTech=game.main.technologySlots.filter(s=>s.ship&&s.remaining>0);
 assert.deepEqual([...html.matchAll(/data-ship-technology="([^"]+)" data-ship="([^"]+)" data-remaining="([^"]+)"/g)].map(m=>[m[1],m[2],Number(m[3])]).sort(),shipTech.map(s=>[s.id,s.ship,s.remaining]).sort());
 const fleetSupply=Object.entries(game.main.federationSupply).filter(([id,n])=>id.includes(':')&&n>0).map(([id])=>id).sort();
 assert.deepEqual([...html.matchAll(/data-ship-federation="([^"]+)"/g)].map(m=>m[1]).sort(),fleetSupply);
 assert.deepEqual([...html.matchAll(/data-ship-artifact="([^"]+)"/g)].map(m=>m[1]),game.main.artifacts);
 const depletedFleet=structuredClone(game);
 for(const id of fleetSupply)depletedFleet.main.federationSupply[id]=0;
 depletedFleet.main.artifacts=[];
 const depletedFleetHtml=renderToStaticMarkup(createElement(App,{initialGame:depletedFleet}));
 assert.ok(!depletedFleetHtml.includes('data-ship-federation='));
 assert.ok(!depletedFleetHtml.includes('data-ship-artifact='));
 const restoredHtml=renderToStaticMarkup(createElement(App,{initialGame:JSON.parse(JSON.stringify(game))}));
 assert.equal(restoredHtml,html);
 const exhausted=structuredClone(game);
 exhausted.main.technologySlots.filter(s=>s.ship).forEach(s=>s.remaining=0);
 assert.ok(!renderToStaticMarkup(createElement(App,{initialGame:exhausted})).includes('data-ship-technology='));


 assert.ok(/id="board-panel-research"[^>]*hidden=""/.test(html));
 assert.equal((html.match(/data-research-player=/g)||[]).length,count*6);
 assert.equal((html.match(/data-technology-id=/g)||[]).length,15);
 const tileButtons=[...html.matchAll(/<g[^>]*data-technology-id="[^"]+"[^>]*>/g)].map(m=>m[0]);
 assert.ok(tileButtons.every(tag=>tag.includes('role="button"')&&tag.includes('tabindex="0"')&&tag.includes('aria-haspopup="dialog"')));
 const choosing=structuredClone(game);choosing.round.phase='action';choosing.main.pending=[{kind:'technology',playerId:choosing.players[0].id}];
 const legalTechIds=new Set(getLegalMainActions(choosing).filter(a=>a.type==='CHOOSE_TECH').map(a=>a.id));
 const choosingHtml=renderToStaticMarkup(createElement(App,{initialGame:choosing}));
 for(const match of choosingHtml.matchAll(/<g[^>]*data-technology-id="([^"]+)"[^>]*class="([^"]+)"[^>]*>/g))assert.equal(match[2].split(' ').includes('available'),legalTechIds.has(match[1]));

 const extra=game.main.technologySlots.find(t=>t.advanced&&!t.track&&!t.ship);
 assert.equal((html.match(/data-extra-technology=/g)||[]).length,mode==='lost-fleet'?1:0);
 if(extra)assert.ok(html.includes(`data-extra-technology="${extra.id}"`));
 assert.equal(html.includes('data-extra-tech-condition='),mode==='lost-fleet');
 if(mode==='lost-fleet')assert.ok(html.includes(`data-extra-tech-condition="${count===2?'vp25':'three-ships'}"`));
 assert.ok(!html.includes('class="toast'));


 for(const slot of game.main.technologySlots.filter(t=>!t.ship&&(!t.advanced||t.track))){
  assert.ok(html.includes(`data-technology-id="${slot.id}"`));
  assert.ok(new RegExp(`data-technology-id="${slot.id}"[^>]*data-remaining="${slot.remaining}"`).test(html));
 }
 const depleted=structuredClone(game);depleted.main.technologySlots.forEach(t=>t.remaining=0);
 const depletedHtml=renderToStaticMarkup(createElement(App,{initialGame:depleted}));
 assert.ok(!depletedHtml.includes('data-extra-technology='));
 const emptySlots=[...depletedHtml.matchAll(/<g[^>]*data-technology-id="[^"]+"[^>]*>([\s\S]*?)<\/g>/g)];
 assert.equal(emptySlots.length,15);assert.ok(emptySlots.every(m=>!m[1].includes('<image')));

 for(const p of game.players)for(const [track,level] of Object.entries(p.research))assert.ok(html.includes(`data-research-player="${p.id}" data-track="${track}" data-level="${level}"`));
 assert.equal(html.includes('data-overlay="lost-fleet"'),mode==='lost-fleet');
 assert.equal(html.includes(`data-overlay="economy" data-side="${side}"`),mode==='lost-fleet');
 if(mode==='lost-fleet'){
  assert.equal(html.includes('economy_overlay_a-'),side==='A');
  assert.equal(html.includes('economy_overlay_b-'),side==='B');
 }
 console.log(`PASS research tabs SSR ${mode}/${count}/${side}: tab semantics, all levels, correct overlays, immutable state.`);
}

// Every printed action maps to the engine's legal request, including used spaces and pending choices.
const {PUBLIC_SPACES}=await import('../src/game/main-actions.ts');
for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 let game=createGameSetup({rulesMode:mode,playerCount:count,seed:'board-actions'});
 const present=new Set(game.map.sectors.map(s=>s.id));
 const expected=PUBLIC_SPACES.filter(s=>s.ship?mode==='lost-fleet'&&present.has(s.ship):!s.baseOnly||mode==='base').map(s=>s.id).sort();
 function checkQuickRewards(html,state){
  const supply=Object.entries(state.main.federationSupply).filter(([source,n])=>n>0&&(!source.includes(':')||present.has(source.split(':')[0]))).sort(([a],[b])=>a.localeCompare(b));
  const shown=[...html.matchAll(/data-quick-federation="([^"]+)" data-remaining="(\d+)"/g)].map(m=>[m[1],Number(m[2])]).sort(([a],[b])=>a.localeCompare(b));
  assert.deepEqual(shown,supply,'show only remaining federation supplies, including exact fleet source IDs');
  assert.deepEqual([...html.matchAll(/data-quick-artifact="([^"]+)"/g)].map(m=>m[1]).sort(),mode==='lost-fleet'&&present.has('twilight')?[...state.main.artifacts].sort():[]);
  assert.equal(html.includes('data-quick-reserved-federation='),!Object.values(state.main.federationTokens).some(tokens=>tokens.some(t=>t.source==='research')));
 }
 function checkVisibleReference(state,online){
  const html=renderToStaticMarkup(createElement(App,{initialGame:state,online}));
  checkQuickRewards(html,state);
  assert.ok(html.includes('top-reference-row has-quick-actions'));
  assert.deepEqual([...html.matchAll(/data-quick-action="([^"]+)"/g)].map(m=>m[1]).sort(),expected);
  assert.ok(!/<g[^>]*data-board-action="(?:PUBLIC_ACTION|ARTIFACT|CHOOSE_FEDERATION)"[^>]*data-available="true"/.test(html),'reference artwork must not grant actions during setup or another player\'s turn');
 }
 checkVisibleReference(game);
 while(currentStep(game)){const step=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]});}
 checkVisibleReference(game);
 game=finishRoundOne(game);
 for(const p of game.players){p.resources={ore:15,credits:30,knowledge:15,qic:30,vp:40};p.power.bowls=[12,12,12];game.main.explored[p.id]=['rebellion','eclipse','tfmars','twilight'];}
 checkVisibleReference(game,{revision:0,game,playerId:game.players.find(p=>p.id!==game.action.currentPlayerId).id,names:{},busy:false,send:async()=>{}});
 for(const phase of ['action','used','federation','technology']){
  game.main.pending=phase==='federation'?[{kind:'federation-token',playerId:game.action.currentPlayerId}]:phase==='technology'?[{kind:'technology',playerId:game.action.currentPlayerId}]:[];
  game.main.used=phase==='used'?expected:[];
  const actions=getLegalMainActions(game),html=renderToStaticMarkup(createElement(App,{initialGame:game}));
  checkQuickRewards(html,game);
  const buttons=[...html.matchAll(/<g[^>]*data-board-action="([^"]+)" data-action-id="([^"]+)" data-used="([^"]+)" data-available="([^"]+)"[^>]*>/g)];
  assert.deepEqual(buttons.filter(m=>m[1]==='PUBLIC_ACTION').map(m=>m[2]).sort(),[...expected,...expected].sort());
  assert.deepEqual([...html.matchAll(/data-quick-action="([^"]+)"/g)].map(m=>m[1]).sort(),expected);
  for(const m of buttons){
   assert.ok(m[0].includes('role="button"')&&m[0].includes('tabindex="0"'));
   assert.equal(m[4]==='true',actions.some(a=>a.type===m[1]&&a.id===m[2]));
   if(m[1]==='PUBLIC_ACTION')assert.equal(m[3]==='true',game.main.used.includes(m[2]));
  }
 }
 // Commit the same requests supplied to the shortcut, then check the supply re-render.
 for(const source of ['ore',...Object.keys(game.main.federationSupply).filter(id=>id.includes(':'))]){
  const before=structuredClone(game);before.main.pending=[{kind:'federation-token',playerId:before.action.currentPlayerId}];
  const action=getLegalMainActions(before).find(a=>a.type==='CHOOSE_FEDERATION'&&a.id===source);assert.ok(action);
  const next=executeGameAction(before,action);assert.equal(next.main.federationSupply[source],before.main.federationSupply[source]-1);
  checkQuickRewards(renderToStaticMarkup(createElement(App,{initialGame:next})),next);
 }
 if(mode==='lost-fleet'){
  const before=structuredClone(game);before.main.pending=[];before.main.used=[];
  const action=getLegalMainActions(before).find(a=>a.type==='ARTIFACT');assert.ok(action);
  const next=executeGameAction(before,action);assert.ok(!next.main.artifacts.includes(action.id));
  checkQuickRewards(renderToStaticMarkup(createElement(App,{initialGame:next})),next);
 }
 const empty=structuredClone(game);for(const id of Object.keys(empty.main.federationSupply))empty.main.federationSupply[id]=0;
 empty.main.artifacts=[];empty.main.federationTokens[empty.players[0].id].push({id:empty.main.reservedFederation,green:true,source:'research'});
 checkQuickRewards(renderToStaticMarkup(createElement(App,{initialGame:empty})),empty);
 console.log(`PASS clickable boards ${mode}/${count}: printed spaces, legal choices, used states, pending federation/technology.`);
}

// Owned booster actions belong to that card's player, not whichever player is active.
for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 let game=createGameSetup({rulesMode:mode,playerCount:count,seed:'owned-actions'});
 while(currentStep(game)){const step=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]});}
 game=finishRoundOne(game);
 const owner=game.action.currentPlayerId,other=game.players.find(p=>p.id!==owner).id;
 for(const [tile,special] of [['base-04','booster-terraform'],['base-05','booster-range'],...(mode==='lost-fleet'?[['lost-fleet-04','booster-gaia']]:[])]){
  game.round.selectedBoosters[owner]=tile;game.round.selectedBoosters[other]=tile;
  const actions=getLegalMainActions(game);
  let html=renderToStaticMarkup(createElement(App,{initialGame:game}));
  for(const id of [owner,other]){
   const match=html.match(new RegExp(`data-booster="${tile}" data-booster-owner="${id}"><button[^>]*data-available="([^"]+)"`));
   assert.ok(match);assert.equal(match[1]==='true',actions.some(a=>a.type==='SPECIAL_ACTION'&&a.id===special&&a.playerId===id));
  }
  game.main.used.push(`${owner}:${special}`);
  html=renderToStaticMarkup(createElement(App,{initialGame:game}));
  assert.ok(html.includes(`data-booster-owner="${owner}"><button class="owned-booster-button" data-used="true" data-available="false"`));
  assert.ok(html.includes(`data-action-cover="${owner}:${special}"`));
  assert.match(html,/action_marker[^" ]*\.png/);
  game.main.used=[];
 }
 console.log(`PASS owned booster ${mode}/${count}: ownership, engine availability, used state.`);
}

// Render persisted shuttle arrival order and action covers; round reset removes only covers.
for(const count of [2,3,4]){
 const game=createGameSetup({rulesMode:'lost-fleet',playerCount:count,seed:'shuttle-display'});
 const ships=game.map.sectors.filter(s=>['eclipse','tfmars','rebellion','twilight'].includes(s.id));
 for(const ship of ships)game.main.shipSlots[ship.id]=game.players.map(p=>p.id).reverse();
 game.main.used=['power-ore','eclipse-types'];
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.equal((html.match(/data-shuttle-owner=/g)||[]).length,ships.length*count);
 for(const ship of ships)for(const [i,id] of game.main.shipSlots[ship.id].entries())assert.ok(html.includes(`data-shuttle-owner="${id}" data-shuttle-ship="${ship.id}" data-shuttle-slot="${i+1}"`));
 assert.ok(html.includes('data-action-cover="power-ore"'));assert.ok(html.includes('data-action-cover="eclipse-types"'));
 assert.equal(renderToStaticMarkup(createElement(App,{initialGame:JSON.parse(JSON.stringify(game))})),html);
 game.main.used=[];
 const reset=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.ok(!reset.includes('data-action-cover='));assert.equal((reset.match(/data-shuttle-owner=/g)||[]).length,ships.length*count);
 console.log(`PASS shuttle/cover rendering lost-fleet/${count}: arrival order, replay, reset.`);
}

{
 let game=createGameSetup({rulesMode:'lost-fleet',playerCount:4,seed:'history-panel'});
 const step=currentStep(game),position=legalInitialCells(game)[0];
 game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,structureType:step.structureType,stepIndex:game.placement.index,position});
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.ok(html.includes('aria-label="게임 히스토리"'));assert.ok(html.includes('data-history-id="1"'));
 assert.ok(html.indexOf('class="game-history"')>html.indexOf('id="board-panel-ships"'));
 assert.equal(renderToStaticMarkup(createElement(App,{initialGame:JSON.parse(JSON.stringify(game))})),html);
 console.log('PASS game history: board footer, initial placement, saved replay.');
}

for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 const game=createGameSetup({rulesMode:mode,playerCount:count,seed:'owned-tech'});
 const first=game.players[0].id,second=game.players[1].id;
 game.main.technologies[first]=[{id:'charge4',covered:true},{id:'action-ore',covered:false}];
 game.main.technologies[second]=[{id:'charge4',covered:false},...(mode==='lost-fleet'?[{id:'lf-range',covered:false}]:[])];
 game.main.used=[`${first}:action-ore`];
 const before=JSON.stringify(game),html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.equal(JSON.stringify(game),before);
 assert.ok(html.includes(`data-owned-technology="charge4" data-tech-owner="${first}" data-covered="true"`));
 assert.ok(html.includes(`data-owned-technology="charge4" data-tech-owner="${second}" data-covered="false"`));
 assert.ok(html.includes(`data-owned-technology="action-ore" data-tech-owner="${first}" data-covered="false" data-used="true"`));
 assert.equal((html.match(/class="technology-action-cover"/g)||[]).length,1);
 assert.equal((html.match(/data-owned-technology=/g)||[]).length,mode==='lost-fleet'?4:3);
 assert.equal(renderToStaticMarkup(createElement(App,{initialGame:JSON.parse(before)})),html);
 console.log(`PASS owned technology ${mode}/${count}: owners, covered/used tiles, immutable replay.`);
}

for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 let game=createGameSetup({rulesMode:mode,playerCount:count,seed:'research-choice-render'});
 while(currentStep(game)){const step=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]});}
 game=finishRoundOne(game);
 game.round.phase='action';game.main.pending=[{kind:'research',playerId:game.action.currentPlayerId,optional:true}];
 const before=JSON.stringify(game),legal=getLegalMainActions(game).filter(a=>a.type==='CHOOSE_RESEARCH');
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.ok(legal.length>1);
 assert.equal((html.match(/data-research-option=/g)||[]).length,legal.length);
 assert.equal((html.match(/data-research-choice=/g)||[]).length,legal.filter(a=>a.track).length);
 assert.match(html,/disabled="">연구 확인/);
 assert.equal(JSON.stringify(game),before);
 console.log(`PASS research picker ${mode}/${count}: matching legal text/board choices, confirmation required, immutable rendering.`);
}

for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 const game=createGameSetup({rulesMode:mode,playerCount:count,seed:'png-token-display'});
 const cells=getCells(game.map);
 game.gaiaformersOnBoard=game.players.map((p,i)=>({ownerId:p.id,position:{q:cells[i].q,r:cells[i].r}}));
 const before=JSON.stringify(game);
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 const totalFormers=count+game.players.reduce((sum,p)=>sum+p.gaiaformers.available,0);
 assert.equal((html.match(/data-token-sprite="gaiaformer"/g)||[]).length,totalFormers);
 assert.equal((html.match(/data-gaiaformer-owner=/g)||[]).length,count);
 assert.match(html,/gaiaformer[^" ]*\.png/);
 for(const player of game.players)assert.ok(html.includes(`data-token-sprite="gaiaformer" data-token-color="${player.color}"`));
 assert.equal((html.match(/<image[^>]*href="[^"]*gaiaformer[^" ]*\.png"[^>]*filter="url\(#[^)]+\)"/g)||[]).length,totalFormers);
 if(mode==='lost-fleet'){
   for(const ship of Object.keys(game.main.shipSlots))game.main.shipSlots[ship]=game.playerOrder.slice();
   const fleetHtml=renderToStaticMarkup(createElement(App,{initialGame:game}));
   assert.match(fleetHtml,/data-token-sprite="shuttle"/);
   assert.match(fleetHtml,/exploration_shuttle[^" ]*\.png/);
   assert.ok(!fleetHtml.includes('data:image/svg+xml'));
 }
 const replay=renderToStaticMarkup(createElement(App,{initialGame:JSON.parse(before)}));
 assert.equal(replay,html);
 console.log(`PASS token PNGs ${mode}/${count}: owned Gaiaformers, fleet shuttles, JSON rendering.`);
}

for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 let game=createGameSetup({rulesMode:mode,playerCount:count,seed:'federation-images'});
 const initial=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.ok(initial.includes(`data-reserved-federation="${game.main.reservedFederation}"`));
 while(currentStep(game)){const step=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]});}
 game=finishRoundOne(game);
 game.main.pending=[{kind:'federation-token',playerId:game.action.currentPlayerId}];
 const choices=renderToStaticMarkup(createElement(App,{initialGame:game}));
 for(const id of ['knowledge','ore','credits','qic','tokens','vp'])assert.ok(choices.includes(`data-federation-token="${id}"`));
 game.main.pending=[];game.main.federationTokens[game.action.currentPlayerId].push({id:game.main.reservedFederation,source:'research',green:true});
 const claimed=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.ok(!claimed.includes('data-reserved-federation='));
 assert.equal(claimed,renderToStaticMarkup(createElement(App,{initialGame:JSON.parse(JSON.stringify(game))})));
 console.log(`PASS federation artwork ${mode}/${count}: reserved reward, six image choices, claimed/replayed state.`);
}

for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 let game=createGameSetup({rulesMode:mode,playerCount:count,seed:'online-ui'});
 while(currentStep(game)){const step=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]});}
 game=finishRoundOne(game);
 const actor=game.action.currentPlayerId,other=game.players.find(p=>p.id!==actor).id;
 const options={revision:1,game,playerId:actor,names:Object.fromEntries(game.players.map(p=>[p.id,`사용자-${p.id}`])),busy:false,send:async()=>{}};
 const own=renderToStaticMarkup(createElement(App,{initialGame:game,online:options}));
 const spectator=renderToStaticMarkup(createElement(App,{initialGame:game,online:{...options,playerId:other}}));
 assert.ok(own.includes('data-action-category="PASS"'));assert.ok(!spectator.includes('data-action-category='));
 assert.ok(!spectator.includes('data-legal="true"'));assert.ok(!own.includes('새 게임 설정'));
 assert.ok(spectator.includes('사용자-p1'));
 const busy=renderToStaticMarkup(createElement(App,{initialGame:game,online:{...options,busy:true}}));assert.ok(!busy.includes('data-action-category='));
 game.action.pendingPower=[{playerId:other,power:2}];
 const responder=renderToStaticMarkup(createElement(App,{initialGame:game,online:{...options,playerId:other}}));
 const builder=renderToStaticMarkup(createElement(App,{initialGame:game,online:options}));
 assert.ok(responder.includes('충전 거절'));assert.ok(!builder.includes('충전 거절'));
 console.log(`PASS online controls ${mode}/${count}: seat permissions, responder controls, names, busy state.`);
}

{
 let game=createGameSetup({rulesMode:'base',playerCount:2,seed:'feedback-static'});
 const step=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:0,structureType:step.structureType,position:legalInitialCells(game)[0]});
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.ok(html.includes('효과음 꺼짐'));assert.ok(!html.includes('class="player-last-action"'));assert.ok(html.includes('시작 광산 배치'));
 assert.ok(!html.includes('data-feedback-active='));assert.ok(!html.includes('role="alertdialog"'));
 console.log('PASS feedback static: sound control, persistent last action, no replay pulse on load.');
}

{
 let game=createGameSetup({rulesMode:'base',playerCount:2,seed:'solo-ui'});
 while(currentStep(game)){const s=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:s.ownerId,stepIndex:game.placement.index,structureType:s.structureType,position:legalInitialCells(game)[0]});}
 game=finishRoundOne(game);game.action.currentPlayerId='p2';
 const online={solo:true,revision:1,game,playerId:'p1',names:{p1:'방장'},busy:false,send:async()=>{}};
 const solo=renderToStaticMarkup(createElement(App,{initialGame:game,online}));
 assert.ok(solo.includes('data-action-category="PASS"'));
 const multi=renderToStaticMarkup(createElement(App,{initialGame:game,online:{...online,solo:false}}));assert.ok(!multi.includes('data-action-category='));
 console.log('PASS solo room UI: host controls P2, multiplayer permissions remain restricted.');
}

for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 const game=createGameSetup({rulesMode:mode,playerCount:count,seed:'gaia-marker'});
 const cell=getCells(game.map)[0],position={q:cell.q,r:cell.r};
 game.gaiaformersOnBoard=[{ownerId:game.players[0].id,position}];
 const render=g=>renderToStaticMarkup(createElement(App,{initialGame:g}));
 assert.ok(!render(game).includes('data-gaia-marker'));
 game.planetOverrides=[{position,planet:'gaia'}];
 const html=render(game);
 assert.equal((html.match(/data-gaia-marker="true"/g)||[]).length,1);
 assert.match(html,/gaia_marker[^" ]*\.png/);
 assert.match(html,/data-gaia-marker="true"[^>]*width="130" height="126"/);
 assert.ok(html.includes(`좌표 (${position.q}, ${position.r}), 가이아`));
 assert.ok(html.indexOf('data-gaia-marker')<html.indexOf('data-gaiaformer-owner'));
 assert.equal(render(JSON.parse(JSON.stringify(game))),html);
 game.planetOverrides[0].planet='lost';
 assert.ok(!render(game).includes('data-gaia-marker'));
 console.log(`PASS Gaia marker ${mode}/${count}: completed only, below pieces, JSON replay.`);
}

for(const available of [0,1,2,3,2,3]){
 const game=createGameSetup({rulesMode:'lost-fleet',playerCount:2,seed:'former-supply'});
 const owner=game.players[0];owner.gaiaformers.available=available;
 game.gaiaformersOnBoard=[{ownerId:owner.id,position:{q:0,r:0}}];
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.equal((html.match(new RegExp(`data-available-gaiaformer="${owner.id}"`,'g'))||[]).length,available);
 assert.ok(html.includes(`사용 가능한 가이아포머 ${available}개`));
}
console.log('PASS Gaiaformer supply: 0–3 owned markers, deployed pieces not counted twice, return reflected.');

for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 const game=createGameSetup({rulesMode:mode,playerCount:count,seed:'shuttle-supply'});
 const owner=game.players[0],total=count===2?2:3;
 for(let deployed=0;deployed<=total;deployed++){
  game.main.explored[owner.id]=['tfmars','eclipse','twilight'].slice(0,deployed);
  const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
  const markers=(html.match(new RegExp(`data-available-shuttle="${owner.id}"`,'g'))||[]).length;
  assert.equal(markers,mode==='lost-fleet'?total-deployed:0);
  if(mode==='lost-fleet')assert.ok(html.includes(`사용 가능한 탐사 셔틀 ${total-deployed}개`));
  else assert.ok(!html.includes('data-shuttle-supply='));
 }
}
console.log('PASS shuttle supply: base hidden; expansion 2/3/4 seats, deployed shuttles deducted, zero supply shown.');


{
 const {readFileSync}=await import('node:fs');
 const game=JSON.parse(readFileSync('public/test-states/final-round.json','utf8')).gameState;
 const owner=game.players.find(p=>game.main.technologies[p.id].some(t=>t.covers)).id;
 const advanced=game.main.technologies[owner].find(t=>t.covers);
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.ok(html.includes(`data-cover-pair="${advanced.id}:${advanced.covers}"`));
 assert.ok(html.includes(`data-owned-technology="${advanced.covers}" data-tech-owner="${owner}" data-covered="true"`));
 assert.ok(html.includes(`data-owned-technology="${advanced.id}" data-tech-owner="${owner}" data-covered="false"`));
 console.log('PASS actual technology JSON: covered base and advanced tile both rendered in the same pile.');
}

{
 const {readFileSync}=await import('node:fs');
 const game=JSON.parse(readFileSync('public/test-states/final-round.json','utf8')).gameState;
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 const tokens=Object.values(game.main.federationTokens).flat();
 assert.equal((html.match(/data-owned-federation=/g)||[]).length,tokens.length);
 for(const player of game.players)for(const token of game.main.federationTokens[player.id])assert.ok(html.includes(`data-owned-federation="${token.id}" data-federation-owner="${player.id}" data-green="${token.green}"`));
 assert.ok(tokens.some(t=>!t.green)); // The late-game checkpoint has spent its green tokens on advanced technologies.
 assert.equal(renderToStaticMarkup(createElement(App,{initialGame:JSON.parse(JSON.stringify(game))})),html);
 assert.equal((html.match(/data-federation-marker=/g)||[]).length,game.main.federations.length);
 console.log('PASS owned federation tokens and map markers: every federation, green/gray faces, saved state replay.');
}

{
 const game=createGameSetup({rulesMode:'base',playerCount:2,seed:'station-image'});
 const owner=game.players[0],cell=getCells(game.map).find(c=>!c.planet);
 assert.ok(cell);
 game.spaceStations=[{ownerId:owner.id,position:{q:cell.q,r:cell.r}}];
 const html=renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.ok(html.includes(`data-space-station-owner="${owner.id}"`));
 assert.match(html,/space_station[^" ]*\.png/);
 assert.ok(html.includes('하이브 우주 정거장'));
 console.log('PASS space station: supplied PNG rendered at saved station coordinates.');
}

{
 const game=createGameSetup({rulesMode:'base',playerCount:2,seed:'federation-marker'});
 const owner=game.players[0],cell=getCells(game.map)[0],position={q:cell.q,r:cell.r};
 game.main.federations=[{ownerId:owner.id,structures:[],stations:[position],satellites:[]}];
 const render=()=>renderToStaticMarkup(createElement(App,{initialGame:game}));
 assert.equal((render().match(/data-federation-marker=/g)||[]).length,1);
 assert.match(render(),/federation_marker[^" ]*\.png/);
 game.main.federations[0].satellites.push(position);
 assert.equal((render().match(/data-federation-marker=/g)||[]).length,1);
 console.log('PASS federation record marker: one marker per federation, with or without satellites.');
}

// Pass rank stays visible while the round is active; cards reorder only at its boundary.
for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 let game=createInitialGame(generateMap({rulesMode:mode,playerCount:count,seed:'pass-order-render'}),createPlayers(['terrans','xenos','ambas','nevlas'].slice(0,count)),'p1');
 while(currentStep(game)){const step=currentStep(game);game=applyInitialPlacement(game,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:game.placement.index,structureType:step.structureType,position:legalInitialCells(game)[0]});}
 game=finishRoundOne(game);
 for(const p of game.players){p.resources.knowledge=15;p.research.science=0;}
 const original=[...game.playerOrder],desired=[...original].reverse();
 function check(state,order,passed){
  const html=renderToStaticMarkup(createElement(App,{initialGame:state}));
  const cards=[...html.matchAll(/<article[^>]*data-player="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)];
  assert.deepEqual(cards.map(c=>c[1]),order);
  for(const [i,card] of cards.entries()){
   assert.ok(card[2].includes(`data-turn-order="${i+1}"`));
   const rank=passed.indexOf(card[1])+1;
   assert.equal(card[2].includes('data-pass-order='),rank>0);
   if(rank)assert.ok(card[2].includes(`data-pass-order="${rank}"`)&&card[2].includes(`패스 ${rank}번째`));
  }
 }
 check(game,original,[]);
 for(let steps=0;game.round.number===1;steps++){
  assert.ok(steps<20);
  const passing=game.action.currentPlayerId===desired[game.main.passed.length];
  const action=getLegalMainActions(game).find(a=>passing?a.type==='PASS':a.type==='RESEARCH'&&a.track==='science');assert.ok(action);
  game=executeGameAction(game,action);
  if(game.round.number===1){check(game,original,game.main.passed);check(JSON.parse(JSON.stringify(game)),original,game.main.passed);}
 }
 check(game,desired,[]);game=finishRoundOne(game);check(game,desired,[]);
 assert.equal(game.action.currentPlayerId,desired[0]);
 console.log(`PASS pass-order UI ${mode}/${count}: numbered pass badges, stable current order, new round card order.`);
}

// Income tiles keep their type; an unpaired covered legacy tile is not an instant effect.
for(const mode of ['base','lost-fleet'])for(const count of [2,3,4]){
 const game=createGameSetup({rulesMode:mode,playerCount:count,seed:'tech-timing-render'});
 function own(tiles){game.main.technologies.p1=tiles;const html=renderToStaticMarkup(createElement(App,{initialGame:game}));return html.match(/<article[^>]*data-player="p1"[^>]*>([\s\S]*?)<\/article>/)?.[1]??'';}
 let html=own([{id:'income-credits',covered:false}]);
 assert.ok(html.includes('data-technology-group="income"'));assert.ok(!html.includes('data-technology-group="stack"'));
 assert.ok(html.includes('수입: 크레딧 4'));
 html=own([{id:'income-credits',covered:true}]);
 assert.ok(html.includes('data-technology-group="covered"'));assert.ok(!html.includes('data-technology-group="stack"'));assert.ok(!html.includes('data-technology-group="income"'));
 for(const [id,group] of [['mines-vp','stack'],['action-ore','special'],['event-mine','passive']]){
  html=own([{id:'income-credits',covered:true},{id,covered:false,covers:'income-credits'}]);
  assert.ok(html.includes(`data-technology-group="${group}"`));assert.ok(html.includes(`data-cover-pair="${id}:income-credits"`));
  assert.ok(!html.includes('data-technology-group="covered"'));assert.ok(!html.includes('data-technology-group="income"'));
 }
 console.log(`PASS technology timing UI ${mode}/${count}: income, covered legacy fallback and correct advanced pairs.`);
}
