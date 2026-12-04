import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createGameSetup } from '../src/game/setup.ts';
import { getCells,generateMap } from '../src/map/state.ts';
import { ROUND_SCORING_TILES,roundScoringTile,finalScoringTile,roundScoringPool,finalScoringPool } from '../src/game/scoring-tiles.ts';
import { validateScoringSetup } from '../src/game/scoring-setup.ts';
import { scoreEvent } from '../src/game/effects.ts';
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`scoring setup ${rulesMode}/${playerCount}: seeded pools, unique physical tiles, JSON and map consistency`,()=>{
 const seenRound=new Set<string>(),seenFinal=new Set<string>();
 for(let seed=0;seed<25;seed++){
  const options={rulesMode,playerCount,seed:`scoring-${seed}`},s=createGameSetup(options);
  assert.deepEqual(validateScoringSetup(s),[]);
  assert.deepEqual(createGameSetup(options),s);
  const restored=JSON.parse(JSON.stringify(s));assert.deepEqual(restored,s);
  assert.deepEqual(getCells(restored.map),getCells(s.map));
  s.main.roundScoring.forEach(id=>seenRound.add(id));s.main.finalScoring.forEach(id=>seenFinal.add(id));
  restored.round.number=2;assert.deepEqual(restored.main.roundScoring,s.main.roundScoring);assert.deepEqual(restored.main.finalScoring,s.main.finalScoring);
 }
 assert.deepEqual([...seenRound].sort(),roundScoringPool(rulesMode).sort());
 assert.deepEqual([...seenFinal].sort(),finalScoringPool(rulesMode).sort());
});
test('every scoring tile has a real asset, with separate base and expansion planet types',()=>{
 const missing:string[]=[];
 for(const t of ROUND_SCORING_TILES){if(t.file)assert.ok(existsSync(`assets/${t.file}`),t.id);else missing.push(t.id);}
 for(const mode of ['base','lost-fleet'] as const)for(const id of finalScoringPool(mode)){
  const t=finalScoringTile(id,mode);if(t.file)assert.ok(existsSync(`assets/${t.file}`),id);else missing.push(`${mode}:${id}`);
 }
 assert.deepEqual(missing,[]);
 assert.equal(finalScoringTile('types','base').file,'final_scoring_tiles/base/final_planet.png');
 assert.equal(finalScoringTile('types','lost-fleet').file,'final_scoring_tiles/lost_fleet/final_planet_lostfleet.png');
 assert.equal(roundScoringPool('base').length,10);assert.equal(roundScoringPool('lost-fleet').length,13);
});
test('all neutral values match printed tiles, including replacement planet types',()=>{
 const expected={structures:11,federated:10,gaia:4,satellites:8,sectors:6,types:5,deep:3,asteroid:3,distance:8};
 for(const [id,n] of Object.entries(expected))assert.equal(finalScoringTile(id,'base').neutral,n);
 for(const [id,n] of Object.entries(expected))assert.equal(finalScoringTile(id,'lost-fleet').neutral,id==='types'?6:n);
});
test('both physical large-building tiles score identically and preserve legacy large ID',()=>{
 const s=createGameSetup({rulesMode:'base',playerCount:2,seed:'large-score'}),p=s.players[0];
 for(const id of ['large','large-2']){s.main.roundScoring[0]=id;const vp=p.resources.vp;scoreEvent(s,p,'large');assert.equal(p.resources.vp,vp+5);assert.equal(roundScoringTile(id).vp,5);}
});
test('2p asteroid objective flips sector 16 only when needed; invalid joint setups are rejected',()=>{
 let flipped=0,unchanged=0;
 for(let seed=0;seed<40;seed++){
  const options={rulesMode:'lost-fleet' as const,playerCount:2 as const,seed:`flip-${seed}`};
  const original=generateMap(options),fixed=generateMap({...options,mostAsteroids:true});
  const count=getCells(original).filter(c=>c.planet==='asteroid').length;
  assert.ok(getCells(fixed).filter(c=>c.planet==='asteroid').length>=6);
  if(count<6){flipped++;assert.equal(original.sectors.find(s=>s.id==='16')!.face,'a');assert.equal(fixed.sectors.find(s=>s.id==='16')!.face,'b');}
  else {unchanged++;assert.deepEqual(fixed.sectors,original.sectors);}
 }
 assert.ok(flipped>0&&unchanged>0);
 const s=createGameSetup({rulesMode:'lost-fleet',playerCount:2,seed:'bad-score'});
 s.main.finalScoring=['asteroid','types'];s.map.mostAsteroids=false;assert.ok(validateScoringSetup(s).length);
 s.main.roundScoring[1]=s.main.roundScoring[0];assert.ok(validateScoringSetup(s).some(e=>e.includes('라운드')));
});

test('final scoring uses the same mode-specific neutral threshold as the board',async()=>{
 const {executeGameAction,getLegalGameActions}=await import('../src/game/actions.ts');
 for(const rulesMode of ['base','lost-fleet'] as const){
  let s=createGameSetup({rulesMode,playerCount:2,seed:'neutral-ranking'});
  const cells=getCells(s.map),unique=[...new Map(cells.filter(c=>c.planet&&c.planet!=='transdim').map(c=>[c.planet,c])).values()].slice(0,5);
  assert.equal(unique.length,5);
  s.structures=unique.map((c,i)=>({id:`test-${i}`,ownerId:'p1',type:'mine',position:{q:c.q,r:c.r}}));
  s.main.virtualMines={p1:[],p2:[]};s.main.finalScoring=['types'];s.main.pending=[];
  s.placement.status='complete';s.placement.index=s.placement.steps.length;s.round.number=6;s.round.phase='action';s.action.currentPlayerId='p1';
  for(const p of s.players){for(const t of Object.keys(p.research) as (keyof typeof p.research)[])p.research[t]=0;p.resources={ore:0,credits:0,knowledge:0,qic:0,vp:0};}
  for(let i=0;i<2;i++){const pass=getLegalGameActions(s).find(a=>a.type==='PASS');assert.ok(pass);s=executeGameAction(s,pass);}
  assert.equal(s.round.phase,'ended');assert.equal(s.main.finalScores.p1,rulesMode==='base'?15:12);
 }
});
