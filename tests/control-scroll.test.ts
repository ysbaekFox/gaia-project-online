import test from 'node:test';
import assert from 'node:assert/strict';
import {controlScrollTarget} from '../src/ui/control-scroll.ts';
test('expansion and collapse preserve the visible board position without retaining panel height',()=>{
 const before={bottom:800,width:900},expanded={bottom:1100,width:900},collapsed={bottom:750,width:900};
 const down=controlScrollTarget(before,expanded,500,900);assert.equal(down,800);assert.equal(expanded.bottom-down,before.bottom-500);
 const up=controlScrollTarget(expanded,collapsed,down,900);assert.equal(up,450);assert.equal(collapsed.bottom-up,before.bottom-500);
});
test('viewport resize and offscreen controls do not force scroll; page top is clamped',()=>{
 assert.equal(controlScrollTarget({bottom:800,width:900},{bottom:900,width:360},500,900),500);
 assert.equal(controlScrollTarget({bottom:1800,width:900},{bottom:2000,width:900},500,900),500);
 assert.equal(controlScrollTarget({bottom:100,width:900},{bottom:10,width:900},0,900),0);
 assert.equal(controlScrollTarget({bottom:100,width:900},{bottom:100.2,width:900},50,900),50);
});
