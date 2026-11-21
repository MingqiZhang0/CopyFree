'use strict';
const assert=require('node:assert/strict');
const {merge,decideSeam}=require('../stitch.js');
const {build,chaptersOf}=require('../epub.js');
const {importJSON,exportJSON}=require('../session-backup.js');
const block=(kind,text,level,paragraphId,inline)=>({kind,text,level,
  source:{path:'div:nth-of-type(1) > p:nth-of-type(2)',paragraphId,tag:'p'},
  ...(inline?{inline}:{}),startsMidParagraph:false,endsMidParagraph:false});
const r=(text,marks=[])=>({text,marks});
const pages=[
 {title:'A book',text:'A',pageEvidence:{fingerprint:'1234',pageNumber:12},blocks:[
   block('heading','Chapter One',2,null),
   block('paragraph','Hello ',null,'data-paragraph-id:p42',[r('Hello ')]),
 ]},
 {title:'A book',text:'B',pageEvidence:{fingerprint:'5678',pageNumber:13},blocks:[
   block('paragraph','world!',null,'data-paragraph-id:p42',[r('world!', ['strong'])]),
   block('heading','Subheading',3,null),
   block('paragraph','Marked term',null,null,[r('Marked ',['em']),r('term',[])])
 ]},
 {title:'A book',text:'C',blocks:[
   block('heading','Chapter Two',2,null),
   block('quote','A quotation'),
   {...block('list-item','First'),listType:'ol'},
   {...block('list-item','Second'),listType:'ol'},
   block('pre','A  B\nC')
 ]}
];
const old=JSON.stringify(pages);
const merged=merge(pages);
assert.equal(merged.seams[0].source,'matching-paragraph-id');
assert.equal(merged.seams[0].uncertain,true,'matching DOM ID alone does not prove original paragraph continuity');
assert.equal(merged.blocks[1].text,'Hello world!');
assert.deepEqual(merged.blocks[1].inline,[r('Hello '),r('world!',['strong'])]);
assert.equal(merged.blocks[1].provenance.length,2);
assert.equal(merged.uncertainSeams.length,1);
assert.equal(chaptersOf(merged.blocks).length,2,'h3 should stay inside its h2 chapter');
const built=build(merged.blocks,{title:'Structure demo',date:new Date('2026-11-21T12:00:00Z')});
assert.equal(built.chapters,2);
assert.equal(JSON.stringify(pages),old,'no mutation of original snapshots');
const fs=require('node:fs');
if (process.env.COPYFREE_TEST_ARTIFACTS) fs.writeFileSync(require('node:path').join(process.env.COPYFREE_TEST_ARTIFACTS,'copyfree_v19_structure_test.epub'),built.bytes);
// Overlapping text under same explicit ID is not proof of continuation.
assert.equal(decideSeam(block('paragraph','Same',null,'data-paragraph-id:x'),
  block('paragraph','Same',null,'data-paragraph-id:x'),{}).uncertain,true);
const mismatched=decideSeam(block('paragraph','one',null,'data-paragraph-id:1'),
  block('paragraph','two',null,'data-paragraph-id:2'),{});
assert.equal(mismatched.mode,'paragraph');
assert.equal(mismatched.source,'different-paragraph-ids');
const unverified=decideSeam({kind:'paragraph',text:'first',endsMidParagraph:true},
  {kind:'paragraph',text:'second',startsMidParagraph:false},{});
assert.equal(unverified.mode,'join');
assert.equal(unverified.uncertain,true,'clipping alone is heuristic');
const session={version:2,title:'Structure demo',pages,createdAt:123,
  epubMeta:{title:'Structure demo',author:'Author'}};
const json=exportJSON(session,'copyfree:v13:manual:https://example.org/reader');
const imported=importJSON(json);
assert.equal(imported.session.pages[1].blocks[0].source.paragraphId,'data-paragraph-id:p42');
assert.deepEqual(imported.session.pages[0].blocks[1].inline,[r('Hello ')]);
assert.equal(imported.sourceKey,'copyfree:v13:manual:https://example.org/reader');
assert.equal(JSON.parse(json).format,'copyfree-session/v4');
assert.throws(()=>importJSON('{"format":"copyfree-session/v2","session":{"pages":[{}]}}'),/正文/);
assert.throws(()=>importJSON('{"format":"wrong"}'),/格式/);
assert.throws(()=>importJSON('not-json'),/JSON/);
console.log('PASS: heading-level grouping, inline formatting, structural evidence, provenance, backup round-trip');
