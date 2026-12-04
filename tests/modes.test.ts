import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { generateMap, validateMap, serializeMap, deserializeMap, getCells, GENERATOR_VERSION } from '../src/map/state.ts';
import type { RulesMode, PlayerCount } from '../src/map/state.ts';
import { layout, distance } from '../src/map/layouts.ts';
import { getTile } from '../src/map/catalog.ts';
import { DIRECTIONS, key, rotate } from '../src/map/hex.ts';
const modes:RulesMode[]=['base','lost-fleet'],players:PlayerCount[]=[2,3,4];
for(const rulesMode of modes)for(const playerCount of players)test(`${rulesMode}/${playerCount}: 100 seeds, deterministic output and replay, independent rule checks`,()=>{
  const variants=new Set<string>();
  for(let seed=0;seed<100;seed++) {
    const input={rulesMode,playerCount,seed},map=generateMap(input),json=serializeMap(map);
    assert.deepEqual(validateMap(map),[]);assert.equal(serializeMap(generateMap(input)),json);variants.add(json);
    const random=Math.random;Math.random=()=>{throw new Error('Replay must not call random');};
    try{const restored=deserializeMap(json);assert.deepEqual(restored,map);assert.deepEqual(getCells(restored),getCells(map));}finally{Math.random=random;}
    const cells=getCells(map),main=map.sectors.filter(s=>s.kind==='Main'),deep=map.sectors.filter(s=>s.kind==='DeepSpace'),inter=map.sectors.filter(s=>s.kind==='Interspace');
    assert.equal(cells.length,rulesMode==='base'?(playerCount===2?133:190):({2:157,3:203,4:224})[playerCount]);
    assert.equal(new Set(cells.map(key)).size,cells.length);
    assert.equal(main.length,playerCount===2?7:rulesMode==='lost-fleet'&&playerCount===3?9:10);
    assert.ok(!main.some(s=>s.id==='08')||!(rulesMode==='lost-fleet'&&playerCount===3));
    for(const s of main.filter(s=>['05','06','07'].includes(s.id)))assert.equal(s.face,playerCount===2||(rulesMode==='lost-fleet'&&playerCount===3)?'outlined':'solid');
    const occupied=new Map(cells.map(c=>[key(c),c]));
    for(const c of cells)if(c.planet)for(const d of DIRECTIONS) {
      const n=occupied.get(key({q:c.q+d.q,r:c.r+d.r}));
      if(n&&n.sectorId!==c.sectorId)assert.notEqual(n.planet,c.planet);
    }
    if(rulesMode==='base'){assert.equal(deep.length+inter.length,0);continue;}
    assert.equal(deep.length,playerCount===2?6:8);assert.equal(inter.length,({2:6,3:8,4:10})[playerCount]);
    const ships=inter.filter(s=>getTile(s.id,s.face,s.kind).ship);
    assert.equal(ships.length,playerCount===2?3:4);
    assert.equal(inter.filter(s=>s.id.startsWith('asteroid_')).length,playerCount===4?4:2);
    assert.equal(inter.filter(s=>s.id==='empty').length,playerCount===2?0:1);
    assert.equal(inter.filter(s=>s.id==='proto').length,1);
    for(let i=0;i<ships.length;i++)for(let j=i+1;j<ships.length;j++) {
      const d=distance(ships[i].center,ships[j].center);assert.ok(playerCount===2?d===5:d>3);
    }
    for(const center of playerCount===4?[{q:0,r:0},{q:5,r:-1}]:[{q:0,r:0}])assert.ok(['01','02','03','04'].includes(main.find(s=>key(s.center)===key(center))!.id));
    for(const cell of inter)for(const d of DIRECTIONS)assert.equal(occupied.get(key({q:cell.center.q+d.q,r:cell.center.r+d.r}))?.kind,'Main');
    for(const tile of deep) {
      const c=tile.center,neighbors=DIRECTIONS.map(d=>occupied.get(key({q:c.q+d.q,r:c.r+d.r})));
      assert.equal(neighbors.filter(n=>n?.kind==='Main').length,4);
      assert.equal(neighbors.filter(n=>n?.sectorId===tile.id).length,2);
    }
  }
  assert.equal(variants.size,100);
});
test('explicit rulebook shape fixtures: base large and expansion holes/deep pockets',()=>{
  assert.deepEqual(layout('base',4).main.slice(7),[{q:-7,r:-1},{q:-10,r:4},{q:-8,r:7}]);
  assert.deepEqual(layout('lost-fleet',2).interspace,[{q:-3,r:2},{q:-2,r:-1},{q:-1,r:3},{q:1,r:-3},{q:2,r:1},{q:3,r:-2}]);
  assert.deepEqual(layout('lost-fleet',3).deep.slice(-2),[{center:{q:7,r:0},rotation:0},{center:{q:8,r:-3},rotation:60}]);
  const triangles=layout('lost-fleet',3).deep.slice(-2).map(s=>[{q:0,r:0},{q:1,r:-1},{q:1,r:0}].map(c=>{const p=rotate(c,s.rotation);return {q:p.q+s.center.q,r:p.r+s.center.r};}));
  assert.ok(triangles[0].some(a=>triangles[1].some(b=>distance(a,b)===1)),'3p adjacent Deep Space pair');
});
test('version 1 file loads unchanged; version 2 includes real placement and tile kinds',()=>{
  const old=readFileSync(new URL('./fixtures/base-2p-v1.json',import.meta.url),'utf8');
  const state=deserializeMap(old);assert.equal(state.schemaVersion,1);assert.deepEqual(JSON.parse(serializeMap(state)),JSON.parse(old));assert.equal(getCells(state).length,133);
  const next=generateMap({rulesMode:'lost-fleet',playerCount:4,seed:'compatibility'});
  const saved=JSON.parse(serializeMap(next));assert.equal(saved.schemaVersion,2);assert.ok(saved.sectors.every((s:{kind?:string})=>s.kind));
  assert.ok(!JSON.stringify(saved).includes('.png'));assert.ok(!('seed'in saved));
  assert.throws(()=>deserializeMap(JSON.stringify({...saved,schemaVersion:3})));
  assert.throws(()=>deserializeMap(JSON.stringify({...saved,schemaVersion:1})));
});
test('reject swapped center eligibility, wrong faces, Deep Space rotations, missing ships, and bad distance',()=>{
  const base=generateMap({rulesMode:'lost-fleet',playerCount:3,seed:7});
  const mutate=(fn:(s:typeof base)=>void)=>{const s=structuredClone(base);fn(s);assert.ok(validateMap(s).length);assert.throws(()=>deserializeMap(JSON.stringify(s)));};
  mutate(s=>{const center=s.sectors.find(x=>x.kind==='Main'&&x.center.q===0&&x.center.r===0)!;const outer=s.sectors.find(x=>x.id==='05')!;[center.center,outer.center]=[outer.center,center.center];});
  mutate(s=>{s.sectors.find(x=>x.id==='05')!.face='solid';});
  mutate(s=>{const deep=s.sectors.find(x=>x.kind==='DeepSpace')!;deep.rotation=(deep.rotation+60)%360;});
  mutate(s=>{s.sectors=s.sectors.filter(x=>x.id!=='eclipse');});
  mutate(s=>{s.sectors.find(x=>x.id==='proto')!.center={q:90,r:90};});
  let found=false;
  const inter=base.sectors.filter(s=>s.kind==='Interspace');
  for(const a of inter)for(const b of inter){const s=structuredClone(base),sa=s.sectors.find(x=>x.id===a.id)!,sb=s.sectors.find(x=>x.id===b.id)!;[sa.center,sb.center]=[sb.center,sa.center];if(validateMap(s).some(e=>e.includes('함선 간'))){found=true;assert.throws(()=>deserializeMap(JSON.stringify(s)));}}
  assert.ok(found);
});
test('optional Most asteroids scoring applies the 2p flip-16 exception',()=>{
  let observedFlip=false;
  for(let seed=0;seed<100;seed++) {
    const input={rulesMode:'lost-fleet' as const,playerCount:2 as const,seed};
    const plain=generateMap(input),scored=generateMap({...input,mostAsteroids:true});
    assert.ok(getCells(scored).filter(c=>c.planet==='asteroid').length>=6);
    assert.deepEqual(deserializeMap(serializeMap(scored)),scored);
    if(getCells(plain).filter(c=>c.planet==='asteroid').length<6)observedFlip=true;
  }
  assert.ok(observedFlip);
});
test('same seed with distinct types is distinct, invalid input and bounded failure do not mutate current state',()=>{
  const input={rulesMode:'base' as const,playerCount:4 as const,seed:25};
  const current=generateMap(input),before=serializeMap(current);
  assert.notDeepEqual(generateMap(input),generateMap({...input,seed:'25'}));
  assert.throws(()=>generateMap({...input,maxAttempts:0}),/현재 맵을 유지/);
  assert.throws(()=>generateMap({...input,maxAttempts:Infinity}));
  assert.throws(()=>generateMap({...input,maxAttempts:-1}));
  assert.equal(serializeMap(current),before);
});
test('generator version has a stable golden layout hash',()=>{
  assert.equal(GENERATOR_VERSION,'2.2.0');
  const combined=modes.flatMap(rulesMode=>players.map(playerCount=>serializeMap(generateMap({rulesMode,playerCount,seed:'golden-v2'})))).join('\n');
  const hash=createHash('sha256').update(combined).digest('hex');
  assert.equal(hash,'a8fd20fb2b01e2cad600078c7b21feb857b5e23ae7ce1b867bf1e478a80e23e1');
});

for(const playerCount of players)test(`Deep Space ${playerCount}p: tile positions and faces vary while slot directions stay fixed`,()=>{
  const positions=new Map<string,Set<string>>(),faces=new Map<string,Set<string>>();
  const spec=layout('lost-fleet',playerCount);
  for(let seed=0;seed<50;seed++) {
    const options={rulesMode:'lost-fleet' as const,playerCount,seed:`deep-shuffle-${seed}`};
    const state=generateMap(options),deep=state.sectors.filter(s=>s.kind==='DeepSpace');
    assert.deepEqual(validateMap(state),[]);
    assert.equal(new Set(deep.map(s=>s.id)).size,spec.deep.length);
    assert.deepEqual(generateMap(options),state);
    assert.deepEqual(deserializeMap(serializeMap(state)),state);
    for(const tile of deep) {
      const slot=spec.deep.find(s=>key(s.center)===key(tile.center))!;
      assert.equal(tile.rotation,slot.rotation);
      if(!positions.has(tile.id)){positions.set(tile.id,new Set());faces.set(tile.id,new Set());}
      positions.get(tile.id)!.add(key(tile.center));faces.get(tile.id)!.add(tile.face);
    }
  }
  // Each numbered tile must move, not just change faces at its original slot.
  for(const [id,slots]of positions){assert.ok(slots.size>1,`${id} must change position`);assert.equal(faces.get(id)!.size,2);}
});
