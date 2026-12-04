import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASIC_MAP, TWO_PLAYER_CENTERS, deserializeMap, generateMap, getCells, serializeMap, validateMap } from '../src/map/state.ts';
import { EXPANSION_ASSETS, SECTORS, getSector, requiredFace } from '../src/map/catalog.ts';
import { HEX_RADIUS, IMAGE_HEIGHT, LOCAL_CELLS, key, rotate, toPixel } from '../src/map/hex.ts';
function seeded(seed: number) {return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};}
const copy=()=>structuredClone(BASIC_MAP);
test('rulebook p.4 reference has the exact seven sectors and 133 unique cells',()=>{
  assert.deepEqual(validateMap(BASIC_MAP),[]);
  assert.deepEqual(BASIC_MAP.sectors.map(s=>s.id),['03','01','05','06','07','04','02']);
  const cells=getCells(BASIC_MAP);assert.equal(cells.length,133);assert.equal(new Set(cells.map(key)).size,133);
  assert.equal(cells.filter(c=>c.planet).length,40);
  assert.equal(LOCAL_CELLS.length,19);
  assert.deepEqual(TWO_PLAYER_CENTERS,[{q:0,r:0},{q:-2,r:-3},{q:3,r:-5},{q:5,r:-2},{q:2,r:3},{q:-3,r:5},{q:-5,r:2}]);
});
test('all catalogued PNGs exist, main PNGs are 650×705 and expansion categories stay separate',()=>{
  assert.equal(SECTORS.length,13);assert.equal(EXPANSION_ASSETS.length,26);
  for(const asset of [...SECTORS,...EXPANSION_ASSETS]) {
    const png=readFileSync(new URL(`../assets/sector_tiles/${asset.file}`,import.meta.url));
    assert.equal(png.subarray(1,4).toString(),'PNG');
    if(asset.kind==='Main') {assert.equal(png.readUInt32BE(16),650);assert.equal(png.readUInt32BE(20),705);}
    if(asset.kind==='Interspace')assert.ok(asset.file.startsWith('interface_tiles/'));
  }
  for(const sector of SECTORS)assert.equal(new Set(sector.cells.map(key)).size,19);
});
test('outlined faces match actual image changes and correct planet colors',()=>{
  assert.equal(getSector('05','outlined').cells.find(c=>c.q===0&&c.r===2)?.planet,null);
  assert.equal(getSector('05','solid').cells.find(c=>c.q===0&&c.r===2)?.planet,'desert');
  assert.equal(getSector('06','outlined').cells.find(c=>c.q===-1&&c.r===0)?.planet,null);
  assert.equal(getSector('07','outlined').cells.find(c=>c.q===0&&c.r===-1)?.planet,'gaia');
  assert.equal(getSector('01','standard').cells.find(c=>c.q===-1&&c.r===0)?.planet,'swamp');
});
test('1000 deterministic random boards obey all rules, exercise permutations and all rotations',()=>{
  const rotations=new Set<number>(), centers=new Set<string>();
  for(let seed=0;seed<1000;seed++) {
    const state=generateMap(5000,seeded(seed));
    assert.deepEqual(validateMap(state),[]);assert.equal(new Set(getCells(state).map(key)).size,133);
    for(const sector of state.sectors){assert.equal(sector.face,requiredFace(sector.id));rotations.add(sector.rotation);}
    centers.add(state.sectors[0].id);
  }
  assert.equal(rotations.size,6);assert.equal(centers.size,7);
});
test('all six rotations align every PNG cell with its global click center',()=>{
  for(const degrees of [0,60,120,180,240,300])for(const local of LOCAL_CELLS)for(const center of TWO_PLAYER_CENTERS) {
    const source=toPixel(local), theta=degrees*Math.PI/180, origin=toPixel(center), rotated=rotate(local,degrees);
    const global=toPixel({q:center.q+rotated.q,r:center.r+rotated.r});
    assert.ok(Math.abs(global.x-(origin.x+source.x*Math.cos(theta)-source.y*Math.sin(theta)))<1e-9);
    assert.ok(Math.abs(global.y-(origin.y+source.x*Math.sin(theta)+source.y*Math.cos(theta)))<1e-9);
    assert.deepEqual(rotate(rotated,360-degrees),local);
  }
  // Independent measured source-image centers: center, top edge, left edge, bottom-right edge.
  for(const [q,r,x,y] of [[0,0,325,352.5],[0,-2,325,70.5],[-2,0,81.25,211.5],[1,1,446.875,564]]) {
    const p=toPixel({q,r});assert.ok(Math.abs(p.x+325-x)<0.01);assert.ok(Math.abs((p.y+IMAGE_HEIGHT/2)*705/IMAGE_HEIGHT-y)<0.01);
  }
  assert.equal(HEX_RADIUS,81.25);
});
test('save to disk then load reproduces exact placements and global cells without random calls',()=>{
  const dir=mkdtempSync(join(tmpdir(),'gaia-map-test-'));
  try {
    for(let seed=1;seed<=50;seed++) {
      const original=generateMap(5000,seeded(seed));const path=join(dir,'map.json');
      const json=serializeMap(Object.assign({},original,{selected:'ui-only',image:'not-a-save-field'}));
      writeFileSync(path,json);
      const random=Math.random;Math.random=()=>{throw new Error('Loading must not generate a map');};
      try {
        const loaded=deserializeMap(readFileSync(path,'utf8'));
        assert.deepEqual(loaded,original);assert.deepEqual(getCells(loaded),getCells(original));assert.equal(serializeMap(loaded),json);
        assert.deepEqual(Object.keys(JSON.parse(json)),['schemaVersion','rulesMode','playerCount','sectors']);
        assert.ok(!json.includes('png')&&!json.includes('selected')&&!json.includes('image'));
      } finally {Math.random=random;}
    }
  } finally {rmSync(dir,{recursive:true});}
});
test('reject wrong faces, duplicate/missing sectors, wrong shape, invalid rotations and unsupported modes',()=>{
  const variants=[copy(),copy(),copy(),copy(),copy(),copy()];
  variants[0].sectors[2].face='solid';variants[1].sectors[1].id='03';variants[2].sectors[0].center={q:99,r:99};
  variants[3].sectors[0].rotation=30;variants[4].sectors.pop();variants[5].sectors[0].center={...variants[5].sectors[1].center};
  for(const state of variants){assert.ok(validateMap(state).length>0);assert.throws(()=>deserializeMap(JSON.stringify(state)));}
  for(const json of ['null','{}','[]','{',JSON.stringify({...BASIC_MAP,schemaVersion:2}),JSON.stringify({...BASIC_MAP,rulesMode:'lost-fleet'}),JSON.stringify({...BASIC_MAP,playerCount:3}),JSON.stringify({...BASIC_MAP,sectors:[null]}),JSON.stringify({...BASIC_MAP,sectors:[{id:1}]})])assert.throws(()=>deserializeMap(json));
});
test('same-type adjacency is rejected, including Transdim planets',()=>{
  const types=new Set<string>();
  // Explore valid slots/rotations but deliberately omit rejection sampling.
  for(let seed=0;seed<3000;seed++) {
    const state=copy(),random=seeded(seed);
    state.sectors.forEach(s=>s.rotation=Math.floor(random()*6)*60);
    const cells=getCells(state), byPosition=new Map(cells.map(c=>[key(c),c]));
    for(const c of cells)if(c.planet)for(const [q,r] of [[1,0],[0,1],[-1,1]]) {
      if(byPosition.get(key({q:c.q+q,r:c.r+r}))?.planet===c.planet)types.add(c.planet);
    }
    if(types.size) {
      const independentConflict=cells.some(c=>c.planet&&[[1,0],[0,1],[-1,1]].some(([q,r])=>byPosition.get(key({q:c.q+q,r:c.r+r}))?.planet===c.planet));
      assert.equal(validateMap(state).some(e=>e.includes('행성 인접')),independentConflict);
    }
  }
  // Gaia and brown planets are interior cells in this two-player set.
  assert.ok(types.has('transdim'));assert.equal(types.size,6);
});
test('exhausted search is bounded and leaves caller’s current map intact',()=>{
  const current=copy(),before=serializeMap(current);let calls=0;
  assert.throws(()=>generateMap(0),/0회/);
  // Find a fixed RNG stream giving an invalid first attempt.
  let seed=0;while(true){try{generateMap(1,seeded(seed));seed++;}catch{break;}}
  const random=seeded(seed);
  assert.throws(()=>generateMap(1,()=>{calls++;return random();}),/현재 맵을 유지/);
  assert.equal(calls,13);assert.equal(serializeMap(current),before);
});
