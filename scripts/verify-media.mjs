import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const bundle=await build({stdin:{contents:`
import {capture} from './packages/host/src/bridge/browser/capture';
import {Resources} from './packages/host/src/bridge/browser/resources';
const ctl=new AbortController();
const resources=new Resources(ctl.signal);
window.fixture={...capture(resources,ctl.signal),resources,ctl};
`,resolveDir:process.cwd()},bundle:true,write:false});
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
try {
 const page=await browser.newPage();
 await page.route('https://localhost/',route=>route.fulfill({contentType:'text/html',body:'<button>Start</button>'}));
 await page.goto('https://localhost/');
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 page.once('dialog',d=>d.dismiss());
 assert.equal(await page.evaluate(()=>window.fixture.devices.microphone().then(()=>false,()=>true)),true);
 page.on('dialog',d=>d.accept());
 const result=await page.evaluate(async()=>{
  const {devices,streams,resources,ctl}=window.fixture;
  const mic=await devices.microphone();
  const inputs=await devices.audioInputs();
  const track=resources.get(mic,'capture').stream.getAudioTracks()[0];
  let block;
  for(let i=0;i<100&&!block;i++){await new Promise(r=>setTimeout(r,25));block=await streams.read(mic)}
  await streams.mute(mic,true);
  const muted=!track.enabled && !(await streams.read(mic));
  await streams.stop(mic);
  const second=await devices.microphone(inputs[0].id);
  const next=resources.get(second,'capture').stream.getAudioTracks()[0];
  ctl.abort();
  return [block?.samples.length,muted,track.readyState,next.readyState];
 });
 assert.deepEqual(result,[1024,true,'ended','ended']);
 console.log('Media capture fixture passed');
}finally{await browser.close()}
