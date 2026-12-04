import test from 'node:test';
import assert from 'node:assert/strict';
import {preventPagePan} from '../src/ui/page-scroll.ts';
const gesture={deltaX:100,deltaY:0,ctrlKey:false,shiftKey:false};
const board={overflowX:'auto',scrollLeft:100,scrollWidth:900,clientWidth:500};
test('horizontal and shift-wheel input cannot pan the page',()=>{
 assert.equal(preventPagePan(gesture,[]),true);
 assert.equal(preventPagePan({...gesture,deltaX:-100},[]),true);
 assert.equal(preventPagePan({...gesture,deltaX:0,deltaY:100,shiftKey:true},[]),true);
});
test('vertical scrolling, minor diagonal movement and pinch zoom remain native',()=>{
 for(const event of [{deltaX:0,deltaY:100},{deltaX:10,deltaY:100},{deltaX:100,deltaY:100},{ctrlKey:true},{deltaX:0,deltaY:0}])assert.equal(preventPagePan({...gesture,...event},[]),false);
});
test('research and other inner horizontal scrollers retain both directions',()=>{
 assert.equal(preventPagePan(gesture,[board]),false);
 assert.equal(preventPagePan({...gesture,deltaX:-100},[board]),false);
 assert.equal(preventPagePan({...gesture,deltaX:0,deltaY:100,shiftKey:true},[board]),false);
});
test('horizontal input stops at inner boundaries instead of chaining to the page',()=>{
 assert.equal(preventPagePan(gesture,[{...board,scrollLeft:400}]),true);
 assert.equal(preventPagePan({...gesture,deltaX:-100},[{...board,scrollLeft:0}]),true);
 assert.equal(preventPagePan(gesture,[{...board,scrollLeft:0}]),false);
 assert.equal(preventPagePan({...gesture,deltaX:-100},[{...board,scrollLeft:400}]),false);
});
test('clipped/visible overflow and non-overflowing content do not claim a pan',()=>{
 for(const overflowX of ['clip','hidden','visible'])assert.equal(preventPagePan(gesture,[{...board,overflowX}]),true);
 assert.equal(preventPagePan(gesture,[{...board,scrollWidth:500}]),true);
});
test('an outer inner-scroller can consume input when the closest one is at its boundary',()=>{
 assert.equal(preventPagePan(gesture,[{...board,scrollLeft:400},board]),false);
});
