import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
for(const template of ['starter','starter-client','custom-wit','game']){
 const dir='packages/create-druid-ui/templates/'+template;
 for(const file of ['components.md','browser-apis.md'])
  assert.equal(await readFile(dir+'/reference/'+file,'utf8'),await readFile('packages/create-druid-ui/reference/'+file,'utf8'));
 const socket='deps/druid-browser/websocket.wit';
 assert.equal(await readFile(dir+'/'+socket,'utf8'),await readFile('packages/client/wit/'+socket,'utf8'));
}
