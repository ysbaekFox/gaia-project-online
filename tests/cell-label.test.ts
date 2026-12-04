import test from 'node:test';
import assert from 'node:assert/strict';
import {cellLabel} from '../src/ui/cell-label.ts';
test('ship, empty space and converted planets have distinct map labels',()=>{
 for(const id of ['rebellion','eclipse','tfmars','twilight'])assert.match(cellLabel({sectorId:id,kind:'Interspace',planet:null}),/^함선 · /);
 for(const kind of ['Main','DeepSpace','Interspace'] as const)assert.equal(cellLabel({sectorId:'empty',kind,planet:null}),'빈 우주');
 assert.equal(cellLabel({sectorId:'05',kind:'Main',planet:'transdim'},'gaia'),'가이아');
 assert.equal(cellLabel({sectorId:'05',kind:'Main',planet:null},'lost'),'잃어버린 행성');
});
