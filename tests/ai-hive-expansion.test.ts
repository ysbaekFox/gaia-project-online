import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {executeGameAction,previewGameAction,type GameAction} from '../src/game/actions.ts';
import type {GameState} from '../src/game/setup.ts';
import {screenedAdvice,requiresCompleteComparison} from '../src/ai/screened-evaluation.ts';
import {scoringConversionAdvice} from '../src/ai/scoring-conversion.ts';
import {supportedSelection} from '../src/ai/selection-support.ts';
import {structurePower} from '../src/game/effects.ts';
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ai-hive-expansion/opening.json',import.meta.url),'utf8')) as {state:GameState;actions:GameAction[]};
const station=(s:GameState,q=7,r=-3):GameAction=>({type:'SPECIAL_ACTION',id:'ivits',position:{q,r},playerId:'p3',turn:s.action.turn,revision:s.main.revision,holdTurn:true});
test('real Hive opening reaches a round-one 7-power federation with no satellites or granted resources',()=>{
 const {state,actions}=fixture(),original=structuredClone(state);let s=state;
 for(const a of actions){assert.equal(previewGameAction(s,a).legal,true,JSON.stringify(a));s=executeGameAction(s,a);s.history=[];}
 assert.deepEqual(state,original);assert.equal(s.round.number,1);
 const owned=s.structures.filter(x=>x.ownerId==='p3'),stations=s.spaceStations.filter(x=>x.ownerId==='p3');
 assert.equal(owned.reduce((n,x)=>n+structurePower(s,x),0)+stations.length,7);
 assert.ok(owned.some(x=>x.type==='researchLab'&&x.position.q===8&&x.position.r===-3));
 assert.ok(owned.some(x=>x.type==='mine'&&x.position.q===9&&x.position.r===-4));
 assert.equal(s.players[2].gaiaformers.discarded,1);
 assert.equal(s.main.federations.filter(x=>x.ownerId==='p3').length,1);assert.equal(s.main.federations.find(x=>x.ownerId==='p3')!.satellites.length,0);
 assert.equal(s.players[2].resources.ore,0);assert.equal(s.players[2].resources.credits,9);
});
test('all Hive station locations request complete comparison; screening also retains station access',()=>{
 const {state:s}=fixture();
 for(const [q,r] of [[7,-3],[5,0]]){
  const a=station(s,q,r),n=executeGameAction(s,a),full=scoringConversionAdvice(s,'p3',a,n),screen=screenedAdvice(s,'p3',a,n);
  assert.equal(requiresCompleteComparison(a),true);assert.ok(full.reasons.stationAccess>0);
  assert.equal(screen.reasons.stationAccess,full.reasons.stationAccess);
 }
});
test('missing station utility no longer causes this useful preparation to be excluded as a poor random action',()=>{
 const {state:s}=fixture(),a=station(s),n=executeGameAction(s,a);
 const twilight:GameAction={type:'EXPLORE',ship:'twilight',playerId:'p3',turn:s.action.turn,revision:s.main.revision,holdTurn:true};
 const best=scoringConversionAdvice(s,'p3',twilight,executeGameAction(s,twilight));
 for(const guide of [screenedAdvice(s,'p3',a,n),scoringConversionAdvice(s,'p3',a,n)]){
  const out=supportedSelection([{action:twilight,visits:1,mean:.5,score:best.score},{action:a,visits:1,mean:.5,score:guide.score}],[.9,.1],1);
  assert.ok(out.probabilities[1]>0);assert.equal(out.audit.excluded.length,0);
 }
});
