import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getTile} from '../src/map/catalog.ts';
import type {Face,Planet} from '../src/map/catalog.ts';
import {getCells,generateMap,serializeMap} from '../src/map/state.ts';
import {rotate,toPixel,key} from '../src/map/hex.ts';
import {tileImageBox} from '../src/map/image-geometry.ts';
import {createPlayers} from '../src/game/factions.ts';
import {createInitialGame,legalInitialCells,currentStep,applyInitialPlacement} from '../src/game/setup.ts';
// Independently read from all 16 actual PNGs: left, upper-right, lower-right.
const art:Record<string,(Planet|null)[]>={
  '11a':['proto','asteroid',null],'11b':[null,'asteroid',null],
  '12a':['transdim','proto',null],'12b':['asteroid',null,null],
  '13a':['transdim',null,'asteroid'],'13b':[null,null,'asteroid'],
  '14a':['proto',null,'asteroid'],'14b':[null,null,'asteroid'],
  '15a':['proto',null,null],'15b':['proto',null,'asteroid'],
  '16a':[null,null,'proto'],'16b':['asteroid',null,'asteroid'],
  '17a':['transdim',null,null],'17b':[null,'asteroid',null],
  '18a':['proto',null,null],'18b':[null,'asteroid',null],
};
test('every Deep Space face matches the actual PNG, including 12b/15b/17a/18b',()=>{
  for(const [id,planets] of Object.entries(art))assert.deepEqual(getTile(id.slice(0,2),id.slice(2) as Face,'DeepSpace').cells.map(c=>c.planet),planets,id);
});
test('Deep Space artwork centers and click coordinates agree at every 60-degree rotation',()=>{
  const centers=[{x:82,y:141.5},{x:204,y:70.75},{x:204,y:212.25}],box=tileImageBox('DeepSpace');
  for(const id of Object.keys(art))for(const angle of [0,60,120,180,240,300]) {
    const tile=getTile(id.slice(0,2),id.slice(2) as Face,'DeepSpace');
    for(const [index,cell] of tile.cells.entries()) {
      const x=box.x+centers[index].x/286*box.width,y=box.y+centers[index].y/283*box.height,a=angle*Math.PI/180;
      const image={x:x*Math.cos(a)-y*Math.sin(a),y:x*Math.sin(a)+y*Math.cos(a)},hit=toPixel(rotate(cell,angle));
      assert.ok(Math.hypot(image.x-hit.x,image.y-hit.y)<1,`${id}/${angle}/${index}`);
    }
  }
});
for(const count of [2,3,4] as const)for(const id of ['moweyds','space-giants','darkanians','tinkeroids'] as const)test(`initial placement on actual Deep Space planets: ${id}/${count}p`,()=>{
  let placed=0;const faces=new Set<string>();
  for(let seed=0;seed<12;seed++) {
    const map=generateMap({rulesMode:'lost-fleet',playerCount:count,seed:`deep-placement-${seed}`});
    const players=createPlayers([id,'ivits','terrans','xenos'].slice(0,count) as Parameters<typeof createPlayers>[0]);
    // Resolve ordinary factions first, always leaving Deep Space targets untouched.
    let state=createInitialGame(map,players,'p1');
    while(currentStep(state)!.ownerId!=='p1') {
      const step=currentStep(state)!;
      state=applyInitialPlacement(state,{type:'place-initial-structure',ownerId:step.ownerId,stepIndex:state.placement.index,structureType:step.structureType,position:legalInitialCells(state)[0]});
    }
    const step=currentStep(state)!,before=JSON.stringify(state.players.map(p=>p.resources));
    const expected=getCells(map).filter(c=>c.kind==='DeepSpace'&&c.planet===step.targetPlanet);
    for(const cell of expected) {
      assert.ok(legalInitialCells(state).some(c=>key(c)===key(cell)));
      const after=applyInitialPlacement(state,{type:'place-initial-structure',ownerId:'p1',stepIndex:state.placement.index,structureType:step.structureType,position:cell});
      assert.ok(after.structures.some(s=>s.ownerId==='p1'&&key(s.position)===key(cell)&&s.type===step.structureType));
      assert.equal(JSON.stringify(after.players.map(p=>p.resources)),before);
      assert.equal(serializeMap(after.map),serializeMap(map));
      placed++;const sector=map.sectors.find(s=>s.id===cell.sectorId)!;faces.add(sector.id+sector.face);
    }
  }
  assert.ok(placed>0);assert.ok(faces.size>=2);
});
