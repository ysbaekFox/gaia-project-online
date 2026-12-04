import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createGameSetup} from '../src/game/setup.ts';
import {BASIC_TECH,ADVANCED_TECH,EXP_ADVANCED,TRACKS} from '../src/game/main-state.ts';
import {technologyFile} from '../src/game/technology-assets.ts';
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`technology setup ${rulesMode}/${playerCount}: saved seeded slots and physical pools`,()=>{
 const layouts=new Set<string>(),shipLayouts=new Set<string>();
 for(let seed=0;seed<5;seed++){
  const options={rulesMode,playerCount,seed:`technology-${seed}`},s=createGameSetup(options),slots=s.main.technologySlots;
  assert.deepEqual(createGameSetup(options).main.technologySlots,slots);
  assert.deepEqual(JSON.parse(JSON.stringify(s)).main.technologySlots,slots);
  const basic=slots.filter(t=>!t.advanced&&!t.ship),advanced=slots.filter(t=>t.advanced);
  assert.deepEqual(basic.map(t=>t.id).sort(),[...BASIC_TECH].sort());
  assert.deepEqual(basic.filter(t=>t.track).map(t=>t.track),TRACKS);assert.equal(basic.filter(t=>!t.track).length,3);
  assert.equal(advanced.length,rulesMode==='base'?6:7);assert.equal(new Set(advanced.map(t=>t.id)).size,advanced.length);
  assert.deepEqual(advanced.filter(t=>t.track).map(t=>t.track),TRACKS);
  assert.ok(advanced.every(t=>[...ADVANCED_TECH,...(rulesMode==='lost-fleet'?EXP_ADVANCED:[])].includes(t.id)));
  assert.equal(slots.filter(t=>t.ship).length,rulesMode==='base'?0:playerCount===2?2:3);
  const ships=slots.filter(t=>t.ship);
  assert.equal(new Set(ships.map(t=>t.id)).size,ships.length);
  assert.deepEqual(ships.map(t=>t.ship).sort(),rulesMode==='base'?[]:playerCount===2?['eclipse','tfmars']:['eclipse','rebellion','tfmars']);
  assert.ok(ships.every(t=>['lf-resources','lf-mine','lf-range'].includes(t.id)&&t.remaining===playerCount));
  shipLayouts.add(JSON.stringify(ships));

  layouts.add(JSON.stringify(slots.map(t=>t.id)));
 }
 assert.ok(layouts.size>1,'different seeds change the tile layout');
 if(rulesMode==='lost-fleet')assert.ok(shipLayouts.size>1,'different seeds change ship technology assignments');
});
test('technology IDs map to actual images with mode-specific pass-types artwork',()=>{
 for(const mode of ['base','lost-fleet'] as const){
  const ids=[...BASIC_TECH,...ADVANCED_TECH,...(mode==='lost-fleet'?[...EXP_ADVANCED,'lf-resources','lf-mine','lf-range']:[])];
  for(const id of ids){const file=technologyFile(id,mode);assert.ok(file,id);assert.ok(existsSync(`assets/${file}`),file);}
 }
 assert.equal(technologyFile('pass-types','base'),'advanced_technology_tiles/base/pass_planet_types.png');
 assert.equal(technologyFile('pass-types','lost-fleet'),'advanced_technology_tiles/lost_fleet/pass_planet_types.png');
});
