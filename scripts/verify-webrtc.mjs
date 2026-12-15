import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const bundle=await build({stdin:{contents:`
import {webrtc} from './packages/host/src/bridge/browser/webrtc';
import {capture} from './packages/host/src/bridge/browser/capture';
import {Resources} from './packages/host/src/bridge/browser/resources';
const ctl=new AbortController();
const resources=new Resources(ctl.signal);
window.fixture={rtc:webrtc(resources,ctl.signal),...capture(resources,ctl.signal),resources,ctl};
`,resolveDir:process.cwd()},bundle:true,write:false});
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
try {
 const page=await browser.newPage();
 await page.route('https://localhost/',route=>route.fulfill({contentType:'text/html',body:'<button>Start</button>'}));
 await page.goto('https://localhost/');
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 page.on('dialog', d=>d.accept());
 const result=await page.evaluate(async()=>{
  const {rtc,streams,resources,ctl}=window.fixture;
  const a=await rtc.connect(), b=await rtc.connect();
  const camera=await rtc.camera();
  await rtc.attach(a,camera);
  const channel=await rtc.openChannel(a,'test');
  await rtc.accept(b,true,await rtc.describe(a,true));
  await rtc.accept(a,false,await rtc.describe(b,false));
  let received,track;
  for(let i=0;i<500&&!(received&&track);i++){
   for(const [id,other] of [[a,b],[b,a]]){
    const event=await rtc.poll(id);
    if(!event) continue;
    if(event.tag==='ice')await rtc.addIce(other,event.val);
    if(event.tag==='opened'&&id===a)await rtc.send(channel,new Uint8Array([0,2,255]));
    if(event.tag==='message')received=Array.from(event.val.bytes);
    if(event.tag==='track')track=event.val;
    if(event.tag==='failure')throw Error(event.val);
   }
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  const pc=resources.get(a,'peer').pc;
  await streams.stop(camera);
  if(track)await streams.stop(track.handle);
  await rtc.close(a);
  ctl.abort();
  return [received,track?.kind,pc.connectionState];
 });
 assert.deepEqual(result,[[0,2,255],'video','closed']);
 console.log('Peer loopback passed');
}finally{await browser.close()}
