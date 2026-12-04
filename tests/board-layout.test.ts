import test from 'node:test';
import assert from 'node:assert/strict';
import {FLEET_LAYOUT,fleetActionPolygon} from '../src/ui/fleet-layout.ts';
import {selectionBoard} from '../src/ui/selection-board.ts';
test('all twelve ship action octagons follow their artwork center and keep action centers outside the federation slot',()=>{
 for(const board of Object.values(FLEET_LAYOUT))for(const a of board.actions){
  const points=fleetActionPolygon(a.cx,a.cy).split(' ').map(p=>p.split(',').map(Number));
  assert.equal(points.length,8);
  assert.equal(points.reduce((v,p)=>v+p[0],0)/8,a.cx);
  assert.equal(points.reduce((v,p)=>v+p[1],0)/8,a.cy);
  assert.ok(points.every(([x,y])=>x>=0&&x<=802&&y>=0&&y<=237));
  assert.ok(a.cx<board.federation.x||a.cy<board.federation.y);
 }
});
test('technology and research completion returns to map, while remaining selections stay on research',()=>{
 assert.equal(selectionBoard(undefined,'technology'),'research');
 assert.equal(selectionBoard('technology','research'),'research');
 assert.equal(selectionBoard('research',undefined),'map');
 assert.equal(selectionBoard('technology',undefined),'map');
 assert.equal(selectionBoard('research','lost-planet'),'map');
 assert.equal(selectionBoard(undefined,undefined),undefined);
});
