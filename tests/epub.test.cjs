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
const readerUrl='https://read.douban.com/reader/ebook/1/';
const layoutSplit=(offset,parts,visual={},attrs={})=>element('dfn',parts.map((text,index)=>
  word(offset+parts.slice(0,index).join('').length,text)),{splited:'',...attrs},visual);
const renderParagraph=(children,text,sourceUrl=readerUrl)=>build([{
  ...b('paragraph',text),sourceUrl,source:{paragraphId:'fixture'},
  provenance:[{page:1},{page:2}],originalEvidence:{nodes:[]},
  contentTree:element('p',children,{}, {whiteSpace:'normal',fontStyle:'normal'}),
}],{title:'Joined reader fragments'});
const chapterText=book=>Buffer.from(book.bytes).toString('utf8').match(/<body[^>]*><main>[\s\S]*?<\/body>/g).join('');
const first=['甲🚀','e\u0301，'];
const second=[' Ｂ  字\u00a0','\n English。'];
const third=['再  一','\n段。'];
const left=layoutSplit(0,first,{fontStyle:'italic'});
const right=layoutSplit(first.join('').length,second,{fontStyle:'italic',whiteSpace:'pre-wrap'});
const last=layoutSplit([...first,...second].join('').length,third,{whiteSpace:'pre-line'});
const twoParts=[...first,...second].join('');
const two=renderParagraph([left,right],twoParts);
assert.ok(chapterText(two).includes('<p>'+first.join('')+
  '<span style="white-space:pre-wrap">'+second.join('').replace('\n','<br/>')+'</span></p>'));
const three=renderParagraph([left,right,last],twoParts+third.join(''));
assert.ok(chapterText(three).includes('<p>'+first.join('')+
  '<span style="white-space:pre-wrap">'+second.join('').replace('\n','<br/>')+'</span>'+
  '<span style="white-space:pre-line">'+third.join('').replace('\n','<br/>')+'</span></p>'));
assert.equal((chapterText(renderParagraph([left,right],twoParts,'https://other.example/'))
  .match(/<dfn\b/g)||[]).length,2);
const mixed=renderParagraph([left,literal('原文'),definition,
  element('a',[literal('脚注')],{href:'#term-1',role:'doc-noteref'}),
  layoutSplit(0,['定','义'],{},{id:'term-1',title:'定义',role:'term',lang:'zh',dir:'ltr'}),
  element('ruby',[literal('字'),element('rt',[literal('zì')])]),
  element('em',[literal('强调')]),element('strong',[literal('重点')])],
  first.join('')+'原文术语脚注定义字zì强调重点');
assert.match(chapterText(mixed),/<dfn[^>]*>甲🚀e\u0301，<\/dfn>原文<dfn title="术语">术语<\/dfn>/u);
assert.match(chapterText(mixed),/<a href="#(cf-id-\d+)" epub:type="noteref">脚注<\/a><dfn id="\1" dir="ltr" lang="zh" xml:lang="zh" title="定义">定义<\/dfn><ruby>字<rt>zì<\/rt><\/ruby><em>强调<\/em><strong>重点<\/strong>/u);
for(const attrs of [{id:'target'},{role:'term'},{title:'定义'},{class:'glossary'},{'aria-label':'定义'}]){
  const book=renderParagraph([left,layoutSplit(0,['定','义'],{},attrs)],first.join('')+'定义');
  assert.equal((chapterText(book).match(/<dfn\b/g)||[]).length,2);
}
const incomplete=layoutSplit(0,['两','字']);
delete incomplete.children[0].attrs['data-length'];
assert.equal((chapterText(renderParagraph([left,incomplete],first.join('')+'两字'))
  .match(/<dfn\b/g)||[]).length,2);
const input=[{...b('paragraph',twoParts),sourceUrl:readerUrl,source:{paragraphId:'fixture'},
  contentTree:element('p',[left,right]),provenance:[{page:1},{page:2}],originalEvidence:{nodes:[]}}];
const snapshot=structuredClone(input);
build(input,{title:'Input immutability'});
assert.deepEqual(input,snapshot);
if(process.env.COPYFREE_TEST_ARTIFACTS)
  fs.writeFileSync(path.join(process.env.COPYFREE_TEST_ARTIFACTS,'copyfree-joined-wrappers.epub'),three.bytes);
console.log('PASS: joined reader wrappers, whitespace, Unicode, source guards and immutable evidence.');

const weighted = (text, weight, children, kind='paragraph', dominant=weight) => ({
  ...b(kind,text), level:2,
  typography:{container:{fontWeight:weight},dominant:{fontWeight:dominant}},
  ...(children && {contentTree:element(kind==='heading'?'h2':'p',children,{class:'bold'},{fontWeight:weight})}),
});
const weightFixtures = [
  weighted('Whole',700),
  weighted('Plain',400,[literal('Plain')], 'paragraph',700),
  weighted('BeforeFocusAfter',400,[literal('Before'),
    element('span',[literal('Focus')],{},{fontWeight:700,fontSizePx:24}),literal('After')],'paragraph',700),
  weighted('BoldNormalBold',700,[literal('Bold'),
    element('strong',[literal('Normal')],{},{fontWeight:400}),literal('Bold')]),
  weighted('Heading',400,[element('span',[literal('Heading')],{},{fontWeight:700,fontSizePx:24})],'heading'),
  weighted('Medium',500),
  weighted('Heavy',900),
  ...[null,-1,Infinity,'700; color:red',1001,{},[]].map(weight=>weighted('Unsafe',weight)),
  {...b('paragraph','Historical'),typography:null},
];
const weightsBefore=structuredClone(weightFixtures);
const weightBook=build(weightFixtures,{title:'Weight projection'});
const weightBody=chapterText(weightBook);
assert.match(weightBody,/<p style="font-weight:700">Whole<\/p>/);
assert.match(weightBody,/<p>Plain<\/p>/);
assert.match(weightBody,/<p>Before<span style="font-size:1\.500em;font-weight:700">Focus<\/span>After<\/p>/);
assert.match(weightBody,/<p style="font-weight:700">Bold<strong style="font-weight:400">Normal<\/strong>Bold<\/p>/);
assert.match(weightBody,/<h2 id="heading-1" style="font-weight:400"><span style="font-size:1\.500em;font-weight:700">Heading<\/span><\/h2>/);
assert.match(weightBody,/<p style="font-weight:500">Medium<\/p><p style="font-weight:900">Heavy<\/p>/);
assert.equal((weightBody.match(/<p>Unsafe<\/p>/g)||[]).length,7);
assert.match(weightBody,/<p>Historical<\/p>/);
assert.deepEqual(weightFixtures,weightsBefore);
const weightedLayout=weighted('OneTwo',700,[
  layoutSplit(0,['One','Two'],{fontWeight:700}),
]);
weightedLayout.sourceUrl=readerUrl;
weightedLayout.contentTree.children[0].children.forEach(child=>child.visual={fontWeight:700});
assert.match(chapterText(build([weightedLayout])),/<p style="font-weight:700">OneTwo<\/p>/);
const weightTags=['strong','b','em','sub','sup'];
const weightedNote=weighted('ABCDE字zì1',400,[
  ...weightTags.map((tag,i)=>element(tag,[literal('ABCDE'[i])],{},{fontWeight:600})),
  element('ruby',[literal('字'),element('rt',[literal('zì')])],{},{fontWeight:800}),
  element('a',[literal('1')],{href:'#weighted-note',role:'doc-noteref'},{fontWeight:500}),
]);
const noteTarget=weighted('Note',400,[literal('Note')]);
noteTarget.contentTree.attrs={id:'weighted-note',role:'doc-footnote'};
const noteBody=chapterText(build([weightedNote,noteTarget]));
for(const tag of weightTags)assert.ok(noteBody.includes('<'+tag+' style="font-weight:600">'));
assert.match(noteBody,/<ruby style="font-weight:800">字<rt>zì<\/rt><\/ruby>/u);
assert.match(noteBody,/<a href="#(cf-id-\d+)" epub:type="noteref" style="font-weight:500">1<\/a><\/p><aside epub:type="footnote" id="\1"><p>Note<\/p><\/aside>/);
if(process.env.COPYFREE_TEST_ARTIFACTS){
  const directory=process.env.COPYFREE_TEST_ARTIFACTS;
  fs.writeFileSync(path.join(directory,'copyfree-font-weight.epub'),weightBook.bytes);
  fs.writeFileSync(path.join(directory,'copyfree-whole-weight.epub'),
    build([weightFixtures[0]],{title:'Whole paragraph weight'}).bytes);
  fs.writeFileSync(path.join(directory,'copyfree-mixed-weight.epub'),
    build(weightFixtures.slice(2,4),{title:'Mixed paragraph weights'}).bytes);
}

const singleTokenBlock=(text,{kind='paragraph',tag='p',url=readerUrl,attrs={},tokenAttrs={}}={})=>{
  const token=word(0,text);
  Object.assign(token.attrs,tokenAttrs);
  return {...b(kind,text),level:3,sourceUrl:url,contentTree:element(tag,[
    element('dfn',[token],{splited:'',...attrs},{fontWeight:700,whiteSpace:'pre-line'}),
  ],{},{textAlign:'center'})};
};
const singleBody=(text,options)=>chapterText(build([singleTokenBlock(text,options)],{title:'Single reader token'}));
assert.match(singleBody('🚀'),/<p[^>]*><span style="font-weight:700;white-space:pre-line">🚀<\/span><\/p>/u);
assert.match(singleBody('12',{kind:'heading',tag:'h3'}),/<h3[^>]*><span style="white-space:pre-line">12<\/span><\/h3>/);
for(const options of [
  {url:'https://reader.example/'},{tag:'div'},{attrs:{title:'Term'}},{attrs:{id:'anchor'}},
  {attrs:{'aria-label':'Term'}},{tokenAttrs:{'data-length':'1'}},
  {tokenAttrs:{'data-offset':'-1'}},{tokenAttrs:{'data-offset':'9007199254740992'}},
  {tokenAttrs:{class:'word annotation'}},{tokenAttrs:{id:'anchor'}},
])assert.match(singleBody('🚀',options),/<dfn\b/u);
const singleFixture=build([singleTokenBlock('42'),singleTokenBlock('🚀',{kind:'heading',tag:'h3'})],
  {title:'Single reader tokens'});
if(process.env.COPYFREE_TEST_ARTIFACTS)
  fs.writeFileSync(path.join(process.env.COPYFREE_TEST_ARTIFACTS,'copyfree-single-reader-token.epub'),singleFixture.bytes);
