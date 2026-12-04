import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createGameSetup} from '../src/game/setup.ts';
import {ARTIFACTS,FEDERATIONS} from '../src/game/main-state.ts';
import {artifactFile,fleetFederationFile} from '../src/game/fleet-assets.ts';
for(const rulesMode of ['base','lost-fleet'] as const)for(const playerCount of [2,3,4] as const)test(`fleet token setup ${rulesMode}/${playerCount}`,()=>{
 const layouts=new Set<string>(),artifactLayouts=new Set<string>();
 for(let seed=0;seed<5;seed++){
  const options={rulesMode,playerCount,seed:`fleet-tokens-${seed}`},s=createGameSetup(options);
  const tokens=Object.entries(s.main.federationSupply).filter(([id])=>id.includes(':'));
  const expected=rulesMode==='base'?[]:playerCount===2?['eclipse','tfmars','twilight']:['eclipse','rebellion','tfmars','twilight'];
  assert.deepEqual(tokens.map(([id])=>id.split(':')[0]).sort(),expected);
  assert.equal(new Set(tokens.map(([id])=>id.split(':')[1])).size,tokens.length);
  assert.ok(tokens.every(([id,n])=>n===1&&fleetFederationFile(id.split(':')[1])));
  assert.equal(s.main.artifacts.length,rulesMode==='base'?0:playerCount);
  assert.equal(new Set(s.main.artifacts).size,s.main.artifacts.length);
  assert.ok(s.main.artifacts.every(id=>ARTIFACTS.includes(id)));
  const restored=JSON.parse(JSON.stringify(s));
  assert.deepEqual(restored.main.federationSupply,s.main.federationSupply);
  assert.deepEqual(restored.main.artifacts,s.main.artifacts);
  const repeat=createGameSetup(options);
  assert.deepEqual(repeat.main.federationSupply,s.main.federationSupply);
  assert.deepEqual(repeat.main.artifacts,s.main.artifacts);
  layouts.add(JSON.stringify(tokens));artifactLayouts.add(JSON.stringify(s.main.artifacts));
 }
 if(rulesMode==='lost-fleet'){assert.ok(layouts.size>1);assert.ok(artifactLayouts.size>1);}
});
test('every fleet federation and artifact ID maps to an existing asset',()=>{
 for(const id of ARTIFACTS){const file=artifactFile(id);assert.ok(file,id);assert.ok(existsSync(`assets/${file}`),file);}
 for(const id of Object.keys(FEDERATIONS).filter(id=>id.startsWith('gold-'))){const file=fleetFederationFile(id);assert.ok(file,id);assert.ok(existsSync(`assets/${file}`),file);}
 assert.equal(artifactFile('ore-credits-a'),'artifacts/lost_fleet/credits_5_ore_2.png');
});
