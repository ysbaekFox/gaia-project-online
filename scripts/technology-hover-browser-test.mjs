import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from '@playwright/test';
// Uses the real stylesheet, so removing the overlap positioning fails this regression check.
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHANNEL?{channel:process.env.PLAYWRIGHT_CHANNEL}:{})});
try{
 const page=await browser.newPage();
 await page.setContent(`<style>${readFileSync('src/style.css','utf8')}</style>
 <div style="padding:80px" class="technology-group-stack"><div class="owned-technology-grid">
 <div class="technology-pile has-covered-tile">
 <button class="owned-technology" data-covered="true"><img class="owned-technology-image" alt="base"></button>
 <button class="owned-technology" data-covered="false"><img class="owned-technology-image" alt="advanced"></button>
 </div></div></div>`);
 const base=page.locator('[data-covered="true"]'),advanced=page.locator('[data-covered="false"]');
 const b=await base.boundingBox(),a=await advanced.boundingBox();
 assert.ok(b&&a);assert.equal(a.x,b.x+5);assert.equal(a.y,b.y+5);
 assert.equal(a.width,b.width-10);assert.equal(a.height,b.height-10);
 for(let repeat=0;repeat<3;repeat++)for(const [x,y,expected] of [[b.x+27,b.y+22,'false'],[b.x+2,b.y+22,'true']]){
  await page.mouse.move(x,y);await page.waitForTimeout(250);
  assert.equal(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('[data-covered]')?.getAttribute('data-covered'),{x,y}),expected);
  assert.deepEqual(await base.boundingBox(),b);assert.deepEqual(await advanced.boundingBox(),a);
  const bi=await base.locator('img').boundingBox(),ai=await advanced.locator('img').boundingBox();
  assert.equal(ai.x,bi.x+5);assert.equal(ai.y,bi.y+5);
  assert.equal(await base.evaluate(el=>getComputedStyle(el).zIndex),'0');
  assert.equal(await advanced.evaluate(el=>getComputedStyle(el).zIndex),'1');
 }
 console.log('PASS covered technologies: overlay geometry, fixed center/rim targets, stable paint order.');
}finally{await browser.close();}
