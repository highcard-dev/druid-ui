import { chromium } from 'playwright';
import { serve } from './verify-canvas-browser.mjs';
import { browserLaunchArgs } from './browser-game-test-utils.mjs';
import assert from 'node:assert/strict';
const sizes=[[360,640],[390,844],[844,390],[768,1024],[1024,768],[1366,768],[1920,1080],[3440,1440],[3840,2160],[713,487]];
const site=await serve(process.argv[2]||'examples/starter-game/dist');
const browser=await chromium.launch({args:browserLaunchArgs()});
try{
 for(const deviceScaleFactor of [1,1.5,2,3]){
  const page=await browser.newPage({deviceScaleFactor,viewport:{width:360,height:640}});
  page.on('pageerror',error=>console.error(error.message));
  await page.goto(site.url);
  const surface=page.locator(process.argv[3]||'canvas').first();
  await surface.waitFor();
  const element=await surface.elementHandle();
  for(const [width,height] of sizes){
   await page.setViewportSize({width,height});
   await page.waitForFunction(el=>{
    const r=el.getBoundingClientRect();
    return el.isConnected && r.width===innerWidth && r.height===innerHeight &&
      r.x===0 && r.y===0 && document.documentElement.scrollHeight===innerHeight &&
      (!(el instanceof HTMLCanvasElement)||(el.width===Math.round(innerWidth*devicePixelRatio)&&el.height===Math.round(innerHeight*devicePixelRatio)));
   },element,{timeout:8000});
   assert.equal(await page.evaluate(()=>devicePixelRatio),deviceScaleFactor);
   console.log(width,height,deviceScaleFactor);
   if(width===390&&deviceScaleFactor===2&&process.env.CAPTURE)await page.screenshot({path:process.env.CAPTURE});
  }
  await page.close();
 }
} finally { await browser.close(); await site.close(); }
