'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {merge}=require('../stitch.js');
const {build}=require('../epub.js');
const b=(kind,text,start=false,end=false)=>({kind,text,startsMidParagraph:start,endsMidParagraph:end});
const pages=[
  {blocks:[b('heading','\u7b2c\u4e00\u7ae0'),b('paragraph','\u8fd9\u662f\u6b63\u6587\u7684\u524d\u534a',false,true)]},
  {blocks:[b('paragraph','\u540e\u534a\u3002'),b('paragraph','\u53ea\u662f\u4e00\u5207\u90fd\u5c06\u901d\u53bb\u3002')]},
  {blocks:[b('heading','\u7b2c\u4e8c\u7ae0 <\uff06>'),b('paragraph','\u53ea\u662f\u4e00\u5207\u90fd\u5c06\u901d\u53bb\u3002'),b('paragraph','\u8bd7\u7684\u7b2c\u4e00\u884c\n\u8bd7\u7684\u7b2c\u4e8c\u884c')]}
];
const merged=merge(pages);
assert.equal(merged.text,'\u7b2c\u4e00\u7ae0\n\u8fd9\u662f\u6b63\u6587\u7684\u524d\u534a\u540e\u534a\u3002\n\u53ea\u662f\u4e00\u5207\u90fd\u5c06\u901d\u53bb\u3002\n\u7b2c\u4e8c\u7ae0 <\uff06>\n\u53ea\u662f\u4e00\u5207\u90fd\u5c06\u901d\u53bb\u3002\n\u8bd7\u7684\u7b2c\u4e00\u884c\n\u8bd7\u7684\u7b2c\u4e8c\u884c');
const original=JSON.stringify(merged.blocks);
const epub=build(merged.blocks,{title:'\u8bd5\u9a8c & <Book> "\u4eba\u95f4\u5931\u683c"',author:'\u4f5c\u8005 <A&B>',identifier:'urn:uuid:123e4567-e89b-42d3-a456-426614174000',date:new Date('2026-11-21T08:00:00.000Z')});
assert.equal(epub.chapters,2);
assert.equal(JSON.stringify(merged.blocks),original,'EPUB export must never mutate original blocks');
assert.equal(epub.bytes.constructor,Uint8Array);
assert.ok(epub.bytes.length>1400);
assert.equal(Buffer.from(epub.bytes.subarray(0,4)).toString('hex'),'504b0304');
if (process.env.COPYFREE_TEST_ARTIFACTS) {
  fs.writeFileSync(path.join(process.env.COPYFREE_TEST_ARTIFACTS,'copyfree-test-output.epub'),epub.bytes);
}
console.log('PASS: EPUB export chapter split, strict no dedup, merged paragraphs, preserved original data.');

const element=(tag,children,attrs={},visual={})=>({type:'element',tag,attrs,visual,children});
const literal=text=>({type:'text',text});
const passage='这是普通正文，逐字包装只是阅读器布局的一部分。'.repeat(10);
const wrapped=element('dfn',passage.match(/.{1,2}/gu).map(part=>
  element('span',[literal(part)],{class:'source-fragment','data-fragment':'text'})),{class:'source-layout'});
const definition=element('dfn',[element('span',[literal('术语')],{class:'source-fragment'})],{title:'术语'});
const markup=build([{...b('paragraph',passage),contentTree:element('p',[wrapped])},
  {...b('paragraph','术语甲'),contentTree:element('p',[definition,element('span',[literal('甲')],{lang:'zh',dir:'rtl'})])}],
  {title:'Semantic wrappers'});
const zipText=Buffer.from(markup.bytes).toString('utf8');
assert.ok(zipText.includes('<p>'+passage+'</p>'));
assert.ok(zipText.includes('<dfn title="术语">术语</dfn>'));
assert.ok(zipText.includes('<span dir="rtl" lang="zh" xml:lang="zh">甲</span>'));
const extra=build([{...b('paragraph','ABC'),contentTree:element('p',[
  element('span',[literal('A')],{class:'source-fragment'}),
  element('span',[literal('B')],{class:'source-fragment',id:'target'}),
  element('span',[literal('C')],{'aria-label':'Spoken C','data-visual':'0'})])}],{title:'Span semantics'});
assert.match(Buffer.from(extra.bytes).toString('utf8'),
  /<p>A<span id="cf-id-\d+">B<\/span><span aria-label="Spoken C">C<\/span><\/p>/);
const word=(offset,text)=>element('span',text?[literal(text)]:[],
  {class:'word','data-offset':String(offset),'data-length':String(text.length||1)});
const split=element('dfn',[word(0,''),word(1,'年份'),word(3,'2026')],{splited:''},{fontStyle:'italic'});
const readerWrapped=build([{...b('paragraph','年份2026'),sourceUrl:'https://read.douban.com/reader/ebook/1/',
  contentTree:element('p',[split])}],{title:'Reader fragments'});
assert.ok(Buffer.from(readerWrapped.bytes).toString('utf8').includes('<p>年份2026</p>'));
const termWrapped=build([{...b('paragraph','年份2026'),sourceUrl:'https://reader.example/',
  contentTree:element('p',[split])}],{title:'Attributed definition'});
assert.ok(Buffer.from(termWrapped.bytes).toString('utf8').includes('<dfn style="font-style:italic">年份2026</dfn>'));
if(process.env.COPYFREE_TEST_ARTIFACTS)
  fs.writeFileSync(path.join(process.env.COPYFREE_TEST_ARTIFACTS,'copyfree-semantic-wrappers.epub'),markup.bytes);
