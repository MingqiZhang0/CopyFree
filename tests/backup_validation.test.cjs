const assert = require('node:assert/strict');
const {importJSON, validateSession} = require('../session-backup.js');
const leaf = {type:'text',text:'visible'};
const nest = (depth, node=leaf) => {
  for (let i=0;i<depth;i++) node={type:'element',tag:'span',children:[node]};
  return node;
};
const session = contentTree => ({pages:[{text:'visible',blocks:[{text:'visible',contentTree}]}]});
const backup = (tree, format='copyfree-session/v4') => JSON.stringify({format,session:session(tree)});
assert.equal(importJSON(backup(nest(90))).session.pages[0].text,'visible');
for (const depth of [91, 128, 2000]) {
  assert.throws(() => importJSON(backup(nest(depth))), /DOM.*深度.*90/u);
}
const cycle={type:'element',tag:'span',children:[]};
cycle.children.push(cycle);
assert.throws(() => validateSession(session(cycle)), /DOM.*深度.*90/u);
for (const version of [2,3,4]) {
  assert.equal(importJSON(backup(nest(1), 'copyfree-session/v'+version)).session.pages[0].text,'visible');
}
const clean = importJSON(backup({type:'element',tag:'a',attrs:{
  href:'#note',onclick:'handler',srcdoc:'markup',nonce:'secret'
},children:[leaf]})).session.pages[0].blocks[0].contentTree;
assert.deepEqual(clean.attrs,{href:'#note'});
const longAttribute='x'.repeat(4096);
const preserved=importJSON(backup({type:'element',tag:'span',attrs:{title:longAttribute},
  children:[leaf]})).session.pages[0].blocks[0].contentTree;
assert.equal(preserved.attrs.title,longAttribute);
for (const tree of [
  {type:'unknown'}, {type:'element',tag:'script'}, nest(1,null),
  {type:'text',text:'x'.repeat(160001)},
  {type:'element',tag:'span',attrs:{title:'x'.repeat(4097)}},
  {type:'element',tag:'span',children:Array(3501).fill(leaf)}
]) assert.throws(() => importJSON(backup(tree)), /DOM/u);
for (const cssCompressed of [
  {encoding:'other',data:'AAAA',rawBytes:4},
  {encoding:'gzip+base64',data:'!',rawBytes:4},
  {encoding:'gzip+base64',data:'AAAA',rawBytes:10000001}
]) {
  const data=session(nest(1));
  data.pages[0].cssCompressed=cssCompressed;
  assert.throws(() => importJSON(JSON.stringify({format:'copyfree-session/v4',session:data})), /CSS/u);
}
console.log('PASS: depth boundary, legacy import and bounded malformed evidence cases');
