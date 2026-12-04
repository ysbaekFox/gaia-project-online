import {expect} from '@playwright/test';
/** Check the mounted app, including its real wheel listener and viewport bounds. */
export async function assertPageScrollBoundary(page,selector){
 const anchor=page.locator(selector).first();await expect(anchor).toBeVisible();
 const read=()=>anchor.evaluate(element=>({x:element.getBoundingClientRect().x,width:element.getBoundingClientRect().width,scrollX:window.scrollX,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth}));
 const before=await read();const box=await anchor.boundingBox();await page.mouse.move(box.x+Math.min(box.width/2,100),Math.max(1,Math.min(box.y+30,400)));
 for(const delta of [400,-400]){
  await page.mouse.wheel(delta,1);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const after=await read();expect(Math.abs(after.x-before.x)).toBeLessThanOrEqual(1);expect(Math.abs(after.width-before.width)).toBeLessThanOrEqual(1);expect(after.scrollX).toBe(0);expect(after.overflow).toBeLessThanOrEqual(1);
 }
 const checks=await page.evaluate(()=>{
  const scroller=document.createElement('div');scroller.style.cssText='position:fixed;bottom:0;left:0;width:150px;height:40px;overflow-x:auto;overscroll-behavior-x:contain';
  const child=document.createElement('div');child.style.cssText='width:450px;height:20px';scroller.append(child);document.body.append(scroller);
  const send=(target,options)=>{const event=new WheelEvent('wheel',{bubbles:true,cancelable:true,...options});target.dispatchEvent(event);return event.defaultPrevented;};
  try{
   scroller.scrollLeft=100;const middle=send(child,{deltaX:100});scroller.scrollLeft=300;const edge=send(child,{deltaX:100});
   return {middle,edge,vertical:send(document.body,{deltaY:100}),pinch:send(document.body,{deltaX:100,ctrlKey:true}),page:send(document.body,{deltaX:100})};
  }finally{scroller.remove();}
 });
 expect(checks).toEqual({middle:false,edge:true,vertical:false,pinch:false,page:true});
}
