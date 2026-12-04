import {test} from 'node:test';
import assert from 'node:assert/strict';
import {positionPopover} from '../src/ui/popover-position.ts';
test('popover prefers right, flips left and clamps vertical edges',()=>{
  const viewport={width:1440,height:900},panel={width:330,height:450};
  assert.equal(positionPopover({left:400,top:350,width:40,height:40},panel,viewport).side,'right');
  const edge=positionPopover({left:1370,top:850,width:40,height:40},panel,viewport);
  assert.equal(edge.side,'left');assert.equal(edge.top,438);assert.equal(edge.left,1028);
  assert.equal(positionPopover({left:2,top:-100,width:40,height:40},panel,viewport).top,12);
});
for(const [width,height] of [[1440,900],[1280,800],[1024,768],[768,500]] as const)test(`popover stays in ${width}×${height}, including offscreen anchors and oversized content`,()=>{
  for(const left of [-200,0,width/2,width-20,width+100])for(const top of [-200,0,height/2,height-20,height+100])for(const panelHeight of [80,480,1200]) {
    const pos=positionPopover({left,top,width:30,height:30},{width:330,height:panelHeight},{width,height});
    assert.ok(pos.left>=12&&pos.top>=12);
    assert.ok(pos.left+330<=width-12);
    assert.ok(pos.top+Math.min(panelHeight,height-24)<=height-12);
  }
});
