import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import type {GameState} from '../src/game/setup.ts';
import {executeGameAction,previewGameAction,type GameAction} from '../src/game/actions.ts';
import {powerActionUseReasons,publicUseOptions,chargeUse} from '../src/ai/power-action-use.ts';
import {cachedTacticalEffect} from '../src/ai/technology-choices.ts';
import {opportunityView} from '../src/ai/expansion-opportunities.ts';
import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
const read=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-technology-use/ambas-before-pass.json',import.meta.url),'utf8')) as {state:GameState;selected:Extract<GameAction,{type:'PASS'}>};
const bind=(s:GameState,id:string):GameAction=>({type:'PUBLIC_ACTION',id,playerId:'p4',turn:s.action.turn,revision:s.main.revision,holdTurn:true});
test('a beneficial, legal fleet action does not add a non-use penalty to PASS',()=>{
 const {state:s,selected:pass}=read();s.players[3].power.bowls=[0,0,6];s.main.used=s.main.used.filter(x=>x!=='rebellion-upgrade');
 assert.ok(previewGameAction(s,bind(s,'rebellion-upgrade')).legal);
 assert.ok(publicUseOptions(s,'p4').some(x=>x.id==='rebellion-upgrade'&&x.value>0));
 const before=structuredClone(s);assert.deepEqual(powerActionUseReasons(s,'p4',pass),{});
 const advice=scoringConversionAdvice(s,'p4',pass,executeGameAction(s,pass));assert.ok(!('forgonePowerUse' in advice.reasons));assert.deepEqual(s,before);
 const unavailable=structuredClone(s);unavailable.main.used.push('rebellion-upgrade');assert.deepEqual(powerActionUseReasons(unavailable,'p4',pass),{});
});
test('passing keeps III power while using the available ship action spends it',()=>{
 const {state:s,selected:pass}=read();s.players[3].power.bowls=[0,0,6];s.main.used=s.main.used.filter(x=>x!=='rebellion-upgrade');
 const used=cachedTacticalEffect(s,'p4',bind(s,'rebellion-upgrade'))!;assert.ok(used);
 const saved=executeGameAction(s,pass);
 assert.deepEqual(saved.players[3].power.bowls,[0,0,6]);assert.deepEqual(used.state.players[3].power.bowls,[3,0,3]);
 assert.equal(saved.players[3].resources.ore,used.state.players[3].resources.ore+1);
 assert.deepEqual(powerActionUseReasons(s,'p4',pass),{});
});
test('preserving knowledge for another research is not penalized for leaving a legal ship exchange unused',()=>{
 const {state:s,selected:pass}=read();s.players[3].resources.knowledge=4;s.main.used=s.main.used.filter(x=>x!=='rebellion-resources');
 const exchange=bind(s,'rebellion-resources');assert.ok(previewGameAction(s,exchange).legal);
 const saved=executeGameAction(s,pass),spent=executeGameAction(s,exchange);
 assert.equal(saved.players[3].resources.knowledge,4);assert.equal(spent.players[3].resources.knowledge,2);
 // Compare resource feasibility only; these views are not an extra real turn.
 const research=(n:GameState):GameAction=>({type:'RESEARCH',track:'science',playerId:'p4',turn:n.action.turn,revision:n.main.revision});
 const keepView=opportunityView(saved,'p4'),spentView=opportunityView(spent,'p4');
 assert.ok(previewGameAction(keepView,research(keepView)).legal);assert.ok(!previewGameAction(spentView,research(spentView)).legal);
 assert.deepEqual(powerActionUseReasons(s,'p4',pass),{});
});
test('free charging remains a positive alternative without taxing PASS a second time',()=>{
 const {state:s,selected:pass}=read();assert.ok(chargeUse(s,'p4').value>0);
 const a:GameAction={type:'SPECIAL_ACTION',id:'charge4',playerId:'p4',turn:s.action.turn,revision:s.main.revision};
 assert.ok(powerActionUseReasons(s,'p4',a).chargePreparation>0);assert.deepEqual(powerActionUseReasons(s,'p4',pass),{});
});
