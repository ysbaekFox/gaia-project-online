import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';

const root=fileURLToPath(new URL('../assets/',import.meta.url));
const catalog=JSON.parse(readFileSync(join(root,'catalog.json'),'utf8')) as {
  schemaVersion:number;
  assets:{previousPath:string;path:string;category:string;edition:string;width:number;height:number;sha256:string}[];
};
function pngs(dir:string):string[] {
  return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()
    ?pngs(join(dir,entry.name))
    :/\.(png|jpg|svg)$/.test(entry.name)?[relative(root,join(dir,entry.name)).split(sep).join('/')]:[]);
}
test('asset relocation preserves every catalogued image and has no missing or untracked files',()=>{
  assert.equal(catalog.schemaVersion,1);
  assert.equal(catalog.assets.length,181);
  assert.equal(new Set(catalog.assets.map(a=>a.path)).size,catalog.assets.length);
  assert.equal(new Set(catalog.assets.map(a=>a.previousPath)).size,catalog.assets.length);
  assert.deepEqual(catalog.assets.map(a=>a.path).sort(),pngs(root).sort());
  for(const asset of catalog.assets) {
    assert.ok(!asset.path.startsWith('/')&&!asset.path.split('/').includes('..'));
    const png=readFileSync(join(root,asset.path));
    if(asset.path.endsWith('.svg')) {
      const svg=png.toString('utf8');
      assert.ok(svg.includes(`width="${asset.width}" height="${asset.height}"`));
      assert.ok(svg.includes('viewBox="0 0 100 100"'));
    }else if(asset.path.endsWith('.jpg')) {
      // JPEG originals retain their bytes under the matching extension.
      assert.equal(png.readUInt16BE(0),0xffd8,asset.path);
      let dimensions: number[]|undefined;
      for(let offset=2;offset<png.length;){
        assert.equal(png[offset++],0xff);
        while(png[offset]===0xff)offset++;
        const marker=png[offset++],length=png.readUInt16BE(offset);
        if([0xc0,0xc1,0xc2].includes(marker)){dimensions=[png.readUInt16BE(offset+5),png.readUInt16BE(offset+3)];break;}
        if(marker===0xda||marker===0xd9)break;
        assert.ok(length>=2);offset+=length;
      }
      assert.deepEqual(dimensions,[asset.width,asset.height],asset.path);
    }else{
      assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a',asset.path);
      assert.equal(png.readUInt32BE(16),asset.width,asset.path);
      assert.equal(png.readUInt32BE(20),asset.height,asset.path);
    }
    assert.equal(createHash('sha256').update(png).digest('hex'),asset.sha256,asset.path);
  }
});
