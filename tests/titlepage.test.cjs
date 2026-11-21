'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {merge}=require('../stitch.js');
const {build,chaptersOf,frontInfoOf}=require('../epub.js');
const fields=[
 ['book-title','\u4eba\u95f4\u5931\u683c'],
 ['book-subtitle','\u65e5\u672c\u6218\u540e\u6587\u5b66\u4f1f\u5927\u7684\u201c\u65e0\u5195\u4e4b\u738b\u201d'],
 ['book-author','\u4f5c\u8005\uff1a[\u65e5] \u592a\u5bb0\u6cbb'],
 ['book-translator','\u8bd1\u8005\uff1a\u6768\u4f1f'],
 ['book-publisher','\u51fa\u7248\u65b9\uff1a\u6d59\u6c5f\u6587\u827a\u51fa\u7248\u793e'],
 ['book-copyright','\u672c\u4f5c\u54c1\u7531\u51fa\u7248\u793e\u6388\u6743\u7535\u5b50\u7248\u53d1\u884c\u3002\n\u00a9 \u7248\u6743\u6240\u6709\uff0c\u4fb5\u6743\u5fc5\u7a76\u3002']
];
const metaBlocks=fields.map(([kind,text])=>({kind,text,startsMidParagraph:false,endsMidParagraph:false}));
const pages=[
 {blocks:metaBlocks,frontMatter:{title:'\u4eba\u95f4\u5931\u683c'}},
 {blocks:[{kind:'heading',text:'\u5e8f\u8a00'},{kind:'paragraph',text:'\u8fd9\u662f\u7b2c\u4e00\u9875\u7684\u4e00\u90e8\u5206',endsMidParagraph:true}]},
 {blocks:[{kind:'paragraph',text:'\uff0c\u7b2c\u4e8c\u9875\u63a5\u4e0a\u3002'}]}
];
const result=merge(pages);
const info=frontInfoOf(result.blocks);
assert.equal(info.title,'\u4eba\u95f4\u5931\u683c');
assert.equal(info.translator,'\u6768\u4f1f');
assert.equal(info.author,'[\u65e5] \u592a\u5bb0\u6cbb');
assert.ok(info.copyright.includes('\u00a9'));
assert.equal(chaptersOf(result.blocks).length,1);
assert.ok(result.text.includes('\u8fd9\u662f\u7b2c\u4e00\u9875\u7684\u4e00\u90e8\u5206\uff0c\u7b2c\u4e8c\u9875\u63a5\u4e0a\u3002'));
const old=JSON.stringify(result.blocks);
const pub=build(result.blocks,{date:new Date('2026-11-21T12:00:00Z'),identifier:'urn:uuid:123e4567-e89b-42d3-a456-426614174000'});
assert.equal(pub.chapters,1);
assert.equal(pub.title,'\u4eba\u95f4\u5931\u683c');
assert.equal(pub.translator,'\u6768\u4f1f');
assert.equal(JSON.stringify(result.blocks),old);
if (process.env.COPYFREE_TEST_ARTIFACTS) fs.writeFileSync(require('node:path').join(process.env.COPYFREE_TEST_ARTIFACTS,'copyfree_v19_titlepage_test.epub'),pub.bytes);
// A session containing only the title page should also be exportable.
const coverOnly=build(metaBlocks,{title:info.title,author:info.author});
assert.equal(coverOnly.chapters,0);
console.log('PASS: screenshot title-page semantics, metadata, unchanged paragraphs, title-only EPUB');
