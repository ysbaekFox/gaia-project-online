import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {federationFile,hasFederationBack} from '../src/game/federation-assets.ts';
for(const id of ['knowledge','ore','credits','qic','tokens','vp','gleens','gold-vp','gold-tech','gold-mine','gold-terraform','gold-credits','gold-ore','gold-tokens','gold-knowledge'])test(`${id}: actual front and back are mapped and preserved`,()=>{
 const front=federationFile(id,true)!,back=federationFile(id,false)!;
 assert.notEqual(front,back);assert.equal(federationFile(id),front);assert.ok(hasFederationBack(id));
 assert.ok(existsSync(new URL(`../assets/${front}`,import.meta.url)));assert.ok(existsSync(new URL(`../assets/${back}`,import.meta.url)));
 const catalog=JSON.parse(readFileSync(new URL('../assets/catalog.json',import.meta.url),'utf8'));
 for(const file of [front,back])assert.ok(catalog.assets.some((x:{path:string})=>x.path===file));
});
test('ship-qualified gold tokens select their actual face; unknown tokens stay absent',()=>{
 assert.equal(federationFile('twilight:gold-vp',true),'federation_tokens/lost_fleet/victory_points.png');
 assert.equal(federationFile('twilight:gold-vp',false),'federation_tokens/lost_fleet/victory_points_back.png');
 assert.equal(hasFederationBack('twilight:gold-vp'),true);assert.equal(hasFederationBack('missing'),false);assert.equal(federationFile('missing'),undefined);
});
