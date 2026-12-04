import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import {executeGameAction,previewGameAction,type GameAction} from '../src/game/actions.ts';
import {technologyChoice} from '../src/ai/technology-choices.ts';
import {technologyEconomy,technologyEconomyValue} from '../src/ai/technology-economy.ts';
import {scoringConversionAdvice,scoringConversionEconomy} from '../src/ai/scoring-conversion.ts';
import {screenedAdvice} from '../src/ai/screened-evaluation.ts';
import {frontierActionScore} from '../src/ai/frontier-rollout.ts';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-technology-use/p4-technology.json',import.meta.url),'utf8')).state as GameState;
const id='p4';
/** Controlled slot permutations isolate tile timing from the research benefit.
 * Every tile keeps the same fixed science advance. These are not self-play records. */
function comparison(tile:string,round:number){
 const s=fixture();s.round.number=round;s.players[3].power.bowls=[0,5,0];
 const slot=s.main.technologySlots.find(t=>t.id===tile&&!t.advanced)!;
 const anchor=s.main.technologySlots.find(t=>t.track==='science'&&!t.advanced)!;
 const previous=anchor.id;anchor.id=slot.id;slot.id=previous;
 const a:GameAction={type:'CHOOSE_TECH',id:tile,playerId:id,turn:s.action.turn,revision:s.main.revision};
 const original=structuredClone(s),c=technologyChoice(s,id,a)!;assert.ok(c);assert.deepEqual(c.tracks,['science']);
 let replay=s;for(const request of c.actions){assert.ok(previewGameAction(replay,request).legal);replay=executeGameAction(replay,request);replay.history=[];}
 assert.deepEqual(replay,c.state);assert.deepEqual(s,original);return {s,a,c};
}
test('equal research: round-one recurring tiles exceed seven VP; after last income immediate rewards win',()=>{
 const earlyVp=comparison('vp7',1).c,lateVp=comparison('vp7',6).c;
 for(const tile of ['income-ore-power','income-credits','income-credits-knowledge','charge4']){
  const early=comparison(tile,1).c;assert.ok(early.score>earlyVp.score,`${tile}: ${early.score} vs ${earlyVp.score}`);
 }
 for(const tile of ['income-ore-power','income-credits','income-credits-knowledge']){
  const late=comparison(tile,6).c;assert.ok(lateVp.score>late.score);
  assert.ok(comparison('ore-qic',6).c.score>late.score);assert.equal(late.reasons.technologyEconomy,0);
 }
});
test('seven VP and immediate resources are awarded once with no second tile preference bonus',()=>{
 for(const round of [1,6]){
  const {s,c}=comparison('vp7',round);assert.equal(c.state.players[3].resources.vp-s.players[3].resources.vp,7);
  assert.equal(c.reasons.technology,0);assert.equal(c.reasons.technologyEconomy,0);
  const instant=comparison('ore-qic',round);assert.equal(instant.c.reasons.technology,0);assert.equal(instant.c.reasons.technologyEconomy,0);
 }
});
test('income horizon counts five future payments after round-one income, and none after round six',()=>{
 const s=fixture();s.main.technologies[id].push({id:'income-credits',covered:false});
 for(let round=1;round<=6;round++){const state=structuredClone(s);state.round.number=round;
  const e=technologyEconomy(state,id);assert.equal(e.payments,6-round);assert.equal(e.incomeReinvestment,6-round);
 }
 const before=structuredClone(s);before.round.incomeApplied=false;assert.equal(technologyEconomy(before,id).payments,6);
 const ended=structuredClone(s);ended.round.phase='ended';assert.equal(technologyEconomyValue(ended,id),0);
 const covered=structuredClone(s);covered.main.technologies[id][0].covered=true;assert.equal(technologyEconomyValue(covered,id),0);
});
test('charge potential persists after acquisition, respects use/cover/pass and never charges an empty pool',()=>{
 const {c}=comparison('charge4',1),s=c.state;
 assert.ok(technologyEconomy(s,id).chargeCycles>0);
 const used=structuredClone(s);used.main.used.push(`${id}:charge4`);
 assert.ok(technologyEconomy(used,id).chargeCycles<technologyEconomy(s,id).chargeCycles);
 assert.ok(technologyEconomy(used,id).chargeCycles>0,'future rounds remain');
 const covered=structuredClone(s);covered.main.technologies[id].find(t=>t.id==='charge4')!.covered=true;assert.equal(technologyEconomy(covered,id).chargeCycles,0);
 const empty=structuredClone(s);empty.players[3].power.bowls=[0,0,0];empty.players[3].power.brainstone=null;assert.equal(technologyEconomy(empty,id).chargeCycles,0);
 const passed=structuredClone(s);passed.round.number=6;passed.main.passed.push(id);assert.equal(technologyEconomy(passed,id).chargeCycles,0);
});
test('root, screened completion and future play share recurring value without changing the learned return contract',()=>{
 const {s,a,c}=comparison('income-credits',1),copy=structuredClone(s),training=scoringConversionEconomy(s,id);
 const n=executeGameAction(s,{...a,holdTurn:true});
 assert.equal(scoringConversionAdvice(s,id,a,n).score,c.score);
 assert.equal(screenedAdvice(s,id,a,n).score,c.score);assert.equal(frontierActionScore(s,id,a,n),c.score);
 assert.ok(c.reasons.technologyEconomy>0);assert.equal(c.reasons.technology,0);
 assert.deepEqual(scoringConversionEconomy(s,id),training);assert.deepEqual(s,copy);
});
