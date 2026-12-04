import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGameSetup,createInitialGame,currentStep,applyInitialPlacement,legalInitialCells} from '../src/game/setup.ts';
import type {GameState} from '../src/game/setup.ts';
import {createPlayers,FACTIONS} from '../src/game/factions.ts';
import type {FactionId} from '../src/game/factions.ts';
import {startingEconomy} from '../src/game/resources.ts';
import {generateMap,serializeMap} from '../src/map/state.ts';
import {BOOSTERS,drawBoosters} from '../src/game/boosters.ts';
import {getLegalGameActions,executeGameAction} from '../src/game/actions.ts';
import {previewRoundAction,firstRoundIncome,incomeOptions,roundPlayer} from '../src/game/round.ts';
import type {RoundAction} from '../src/game/round.ts';
import {getLegalActions,previewBuildMine} from '../src/game/build-mine.ts';
import {finishRoundOne} from './round-helpers.ts';
function place(state:GameState):GameState {
  while(currentStep(state)) {
    const step=currentStep(state)!;
    state=applyInitialPlacement(state,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:state.placement.index,structureType:step.structureType,position:legalInitialCells(state)[0]});
  }
  return state;
}
function freeze<T>(v:T):T {if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}
function reject(state:GameState,action:RoundAction) {
  const before=JSON.stringify(state);freeze(state);
  assert.equal(previewRoundAction(state,action).legal,false);
  assert.throws(()=>executeGameAction(state,action));assert.equal(JSON.stringify(state),before);
}
test('14 real booster images, stable unique IDs, deterministic mode-specific count+3 draw',()=>{
  assert.equal(BOOSTERS.length,14);assert.equal(new Set(BOOSTERS.map(b=>b.id)).size,14);
  assert.equal(new Set(BOOSTERS.map(b=>b.image)).size,14);
  for(const tile of BOOSTERS) {
    assert.ok(tile.name&&tile.effect.startsWith('수입:'));
    assert.equal(readFileSync(new URL(`../assets/round_boosters/${tile.image}`,import.meta.url)).subarray(1,4).toString(),'PNG');
  }
  for(const mode of ['base','lost-fleet'] as const)for(const count of [2,3,4]) {
    const seen=new Set<string>();
    for(let seed=0;seed<50;seed++) {
      const ids=drawBoosters(mode,count,seed);assert.deepEqual(ids,drawBoosters(mode,count,seed));
      assert.equal(ids.length,count+3);assert.equal(new Set(ids).size,ids.length);
      ids.forEach(id=>seen.add(id));if(mode==='base')assert.ok(ids.every(id=>id.startsWith('base-')));
    }
    assert.equal(seen.size,mode==='base'?10:14);
  }
});
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`round one ${rulesMode}/${playerCount}: actual first player, reverse choices, income, Gaia, build, JSON replay`,()=>{
  let built=0;
  for(let seed=0;seed<8;seed++) {
    const initial=createGameSetup({rulesMode,playerCount,seed,firstPlayerId:'p2'});
    const original=structuredClone(initial.players.map(p=>p.resources)),map=serializeMap(initial.map);
    assert.deepEqual(getLegalGameActions(initial),[]);
    let state=place(initial);
    assert.deepEqual(state.players.map(p=>p.resources),original);
    assert.equal(state.round.phase,'booster-selection');
    const normal=[...state.playerOrder.slice(1),state.playerOrder[0]],reverse=[...normal].reverse();
    assert.deepEqual(state.round.boosterOrder,reverse);
    for(const id of reverse) {
      assert.equal(roundPlayer(state),id);assert.deepEqual(getLegalActions(state),[]);
      const legal=getLegalGameActions(state),action=legal[0];assert.equal(action.type,'SELECT_BOOSTER');
      if(action.type!=='SELECT_BOOSTER')throw new Error('wrong action');
      assert.equal(action.playerId,id);
      assert.equal(previewBuildMine(state,{type:'BUILD_MINE',playerId:'p2',turn:0,position:{q:0,r:0}}).legal,false);
      reject(state,{...action,playerId:state.players.find(p=>p.id!==id)!.id});
      reject(state,{...action,boosterId:'unknown'});
      const next=executeGameAction(state,action);reject(next,action);
      if(next.round.phase==='booster-selection')reject(next,{...action,playerId:roundPlayer(next),revision:next.round.revision});
      assert.equal(next.round.selectedBoosters[id],action.boosterId);
      assert.ok(!next.round.availableBoosters.includes(action.boosterId));
      assert.deepEqual(executeGameAction(JSON.parse(JSON.stringify(state)),action),next);
      state=next;
    }
    assert.equal(state.round.phase,'income');assert.equal(state.round.availableBoosters.length,3);
    assert.equal(state.round.incomeRecords.length,playerCount);
    const after=finishRoundOne(state);
    assert.deepEqual(finishRoundOne(JSON.parse(JSON.stringify(state))),after,'income resumes from serialized state without reroll or double income');
    assert.equal(after.round.phase,'action');assert.ok(after.round.gaiaComplete);
    assert.equal(after.action.currentPlayerId,'p2');assert.equal(after.action.turn,0);
    assert.equal(serializeMap(after.map),map);assert.deepEqual(finishRoundOne(after),after);
    reject(after,{type:'FINISH_INCOME',playerId:'p2',revision:after.round.revision});
    const actions=getLegalActions(after);if(actions.length){const result=executeGameAction(after,actions[0]);assert.equal(result.structures.length,after.structures.length+1);built++;}
  }
  assert.ok(built>0);
});
// User-confirmed per-faction totals before boosters: ore, knowledge, credits, QIC.
const totals:Record<FactionId,number[]>={
  terrans:[7,4,15,1],lantids:[7,4,13,1],xenos:[7,4,15,2],gleens:[8,4,15,0],taklons:[7,4,15,1],ambas:[8,4,15,2],
  'hadsch-hallas':[7,4,20,1],ivits:[5,4,15,2],geodens:[9,4,15,1],'bal-taks':[7,4,15,0],firaks:[6,3,15,1],bescods:[7,2,15,1],
  nevlas:[7,4,15,1],itars:[8,4,15,1],moweyds:[8,6,15,2],'space-giants':[8,4,15,2],darkanians:[9,4,17,2],tinkeroids:[5,4,15,1],
};
for(const f of FACTIONS)test(`${f.id}: confirmed first income from board + starting structures + research`,()=>{
  for(const mode of (f.expansion?['lost-fleet']:['base','lost-fleet']) as ('base'|'lost-fleet')[]) {
    const opponent=f.boardId==='oxide'?'xenos':'ivits';
    const state=place(createInitialGame(generateMap({rulesMode:mode,playerCount:2,seed:'income-factions'}),createPlayers([f.id,opponent]),'p1'));
    const p=state.players[0],income=firstRoundIncome(state,p),expected=[...totals[f.id]];
    if(mode==='lost-fleet'&&f.id==='bescods')expected[1]=4;
    const result={...p.resources};
    for(const {income:v} of income){result.ore+=v.ore??0;result.knowledge+=v.knowledge??0;result.credits+=v.credits??0;result.qic+=v.qic??0;}
    assert.deepEqual([result.ore,result.knowledge,result.credits,result.qic],expected);
    assert.equal(p.gaiaPower,0);assert.equal(p.power.brainstone,f.id==='taklons'?0:null);
    if(f.id==='lantids'){assert.deepEqual(p.power.bowls,[4,0,0]);assert.equal(income[0].income.tokens,mode==='lost-fleet'?1:undefined);}
    if(f.id==='itars')assert.equal(income[0].income.tokens,1);
    if(f.id==='ivits')assert.deepEqual(p.power.bowls,mode==='base'?[2,4,0]:[2,2,0]);
    if(['ivits','tinkeroids'].includes(f.id))assert.ok(income.some(s=>s.id==='institute')&&!income.some(s=>s.id==='mines'));
    if(f.id==='xenos')assert.equal(income.find(s=>s.id==='mines')!.income.ore,2);
    const expectedPower:Record<FactionId,number[]>={terrans:[4,4,0],lantids:mode==='base'?[4,0,0]:[5,0,0],xenos:[2,4,0],gleens:[2,4,0],taklons:[2,4,0],ambas:[2,4,0],'hadsch-hallas':[1,5,0],ivits:mode==='base'?[1,4,2]:[1,2,2],geodens:[2,4,0],'bal-taks':[2,2,0],firaks:[2,4,0],bescods:[2,4,0],nevlas:[2,4,0],itars:[5,4,0],moweyds:[4,4,0],'space-giants':[4,4,0],darkanians:[3,3,0],tinkeroids:[1,6,0]};
    state.round.availableBoosters=['base-06','base-01','base-07','base-08','base-10'];
    const after=finishRoundOne(state),r=after.players[0].resources;
    assert.equal(after.round.selectedBoosters.p1,'base-01');
    assert.deepEqual([r.ore,r.knowledge,r.credits,r.qic],[expected[0]+1,expected[1]+1,expected[2],expected[3]]);
    assert.deepEqual(after.players[0].power.bowls,expectedPower[f.id]);
    assert.equal(after.players[0].power.brainstone,f.id==='taklons'?0:null);
  }
});
function incomeFixture(id:FactionId='ivits',ownBooster='base-01'):GameState {
  const opponent=['ivits','hadsch-hallas'].includes(id)?'xenos':'hadsch-hallas';
  let s=place(createInitialGame(generateMap({rulesMode:'base',playerCount:2,seed:'income-powers'}),createPlayers([id,opponent]),'p1'));
  s.round.availableBoosters=['base-06',ownBooster,'base-07','base-08','base-10'];
  for(const boosterId of ['base-06',ownBooster])s=executeGameAction(s,{type:'SELECT_BOOSTER',playerId:roundPlayer(s),revision:s.round.revision,boosterId});
  return s;
}
test('Ivits income order changes distribution; one full icon per action; stale/foreign requests are atomic',()=>{
  const s=incomeFixture(),choices=getLegalGameActions(s);
  const token=choices.find(a=>a.type==='RESOLVE_INCOME'&&a.iconId==='p1:institute:tokens')!;
  const charge=choices.find(a=>a.type==='RESOLVE_INCOME'&&a.iconId==='p1:institute:charge')!;
  assert.ok(token&&charge);
  const tokensFirst=finishRoundOne(executeGameAction(s,token));
  const chargeFirst=finishRoundOne(executeGameAction(s,charge));
  assert.deepEqual(tokensFirst.players[0].power.bowls,[0,6,1]);
  assert.deepEqual(chargeFirst.players[0].power.bowls,[1,4,2]);
  const next=executeGameAction(s,charge);reject(next,charge as RoundAction);
  assert.equal(next.round.pendingIncome.some(i=>i.id==='p1:institute:charge'),false);
  if(charge.type==='RESOLVE_INCOME') {
    reject(s,{...charge,option:99});reject(s,{...charge,option:-1});reject(s,{...charge,option:0.5});reject(s,{...charge,iconId:'p2:economy:charge'});
  }
  reject(s,{type:'FINISH_INCOME',playerId:'p1',revision:s.round.revision});
});
test('Taklons income exposes Brainstone choices without VP cost or passive-charge extra tokens',()=>{
  const s=incomeFixture('taklons','base-09'),icon=s.round.pendingIncome.find(i=>i.playerId==='p1')!;
  const options=incomeOptions(s,icon);assert.ok(new Set(options.map(p=>p.brainstone)).size>1);
  for(const p of options)assert.equal(p.bowls.reduce((a,b)=>a+b,0),6);
  const after=finishRoundOne(s);assert.equal(after.players[0].resources.vp,10);
});
test('Gleens QIC income converts to ore; caps apply; booster pass/actions do not trigger at income',()=>{
  let s=place(createInitialGame(generateMap({rulesMode:'base',playerCount:2,seed:7}),createPlayers(['gleens','ivits']),'p1'));
  s.players[0].resources={ore:14,knowledge:15,credits:29,qic:0,vp:10};
  s.round.availableBoosters=['base-02','base-04','base-06','base-07','base-08'];
  s=executeGameAction(s,{type:'SELECT_BOOSTER',playerId:'p2',revision:s.round.revision,boosterId:'base-04'});
  s=executeGameAction(s,{type:'SELECT_BOOSTER',playerId:'p1',revision:s.round.revision,boosterId:'base-02'});
  assert.deepEqual(s.players[0].resources,{ore:15,knowledge:15,credits:30,qic:0,vp:10});
  assert.equal(s.players[1].resources.vp,10);assert.equal(s.structures.length,3);
  const before=JSON.stringify(s.round.incomeRecords.map(r=>r.after.resources));
  s=finishRoundOne(s);assert.equal(JSON.stringify(s.round.incomeRecords.map(r=>r.after.resources)),before);
});
test('all starting research rewards apply once and Gaia areas start empty',()=>{
  for(const f of FACTIONS){const e=startingEconomy(f.id);assert.equal(e.gaiaPower,0);assert.equal(e.gaiaformers.available,e.research.gaiaProject?1:0);}
  assert.equal(startingEconomy('geodens').resources.ore,6);
  assert.equal(startingEconomy('xenos').resources.qic,2);
  assert.equal(startingEconomy('gleens').resources.ore,5);
});

test('each booster grants only its printed income, never pass VP or a special action',()=>{
  const incomes=[[1,1,0,0,0,0],[0,0,2,1,0,0],[1,0,0,0,0,2],[0,0,2,0,0,0],[0,0,0,0,2,0],[1,0,0,0,0,0],[0,1,0,0,0,0],[1,0,0,0,0,0],[0,0,0,0,4,0],[0,0,4,0,0,0],[1,0,0,0,0,0],[1,0,0,0,0,0],[0,0,3,0,0,0],[0,0,0,0,2,0]];
  for(const [index,tile] of BOOSTERS.entries()) {
    let state=place(createInitialGame(generateMap({rulesMode:tile.expansion?'lost-fleet':'base',playerCount:2,seed:'booster-effects'}),createPlayers(['terrans','xenos']),'p1'));
    const other=tile.id==='base-06'?'base-01':'base-06';
    state.round.availableBoosters=[other,tile.id];
    state=finishRoundOne(state);
    const [ore,knowledge,credits,qic,charge,tokens]=incomes[index],p=state.players[0];
    assert.deepEqual([p.resources.ore,p.resources.knowledge,p.resources.credits,p.resources.qic,p.resources.vp],[7+ore,4+knowledge,15+credits,1+qic,10],tile.id);
    assert.deepEqual(p.power.bowls,[4-charge+tokens,4+charge,0],tile.id);
    assert.equal(state.structures.length,5);assert.equal(p.gaiaformers.available,1);
  }
});
