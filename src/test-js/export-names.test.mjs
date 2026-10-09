import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const context=vm.createContext({console});context.window=context;
vm.runInContext(readFileSync(new URL('../web/studio.js',import.meta.url),'utf8'),context);
test('image names distinguish B30 and profile with local date and no plugin version',()=>{
  const date=new Date(2026,9,7,9,5,30);
  assert.equal(context.phigrosStudio.imageFileName('b30',date),'Phigros-B30-20261007-090530.png');
  assert.equal(context.phigrosStudio.imageFileName('profile',date),'Phigros-Profile-20261007-090530.png');
});
