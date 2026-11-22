'use strict';

{
  const assert=require('node:assert/strict');
  const {merge}=require('../stitch.js');
  const text=(value,extra={})=>({kind:'paragraph',text:value,...extra});
  const running={kind:'heading',text:'前言',source:{attrs:{class:'running-header'},chapterId:'intro'}};
  const numbered=n=>text(String(n),{source:{attrs:{role:'doc-pagebreak'}}});
  const linked=text('111',{contentTree:{type:'element',tag:'p',children:[
    {type:'element',tag:'a',attrs:{href:'#note'},children:[{type:'text',text:'111'}]}]}});
  const part=(value,start,end)=>text(value,{witness:[{node:0,ranges:[[start,end]]}]});
  const page=(n,blocks,start,end)=>({sourceUrl:'https://reader.example/read',
    pageEvidence:{fingerprint:String(n)},blocks,
    originalEvidence:{nodes:[{type:3,liveNode:'fixed',value:'文字相接',visibility:{ranges:[[start,end]]}}]}});
  const pages=[page(1,[running,{kind:'heading',text:'前言'},part('文字',0,2),numbered(2)],0,2),
    page(2,[running,part('相接',2,4),linked,text('77'),numbered(3)],2,4)];
  const saved=JSON.stringify(pages);
  const output=merge(pages);
  assert.equal(output.text,'前言\n文字相接\n111\n77');
  assert.equal(output.seams[0].source,'same-live-node-contiguous');
  assert.equal(output.auditEvents.filter(event=>event.code==='reading-output-excluded').length,4);
  assert.equal(JSON.stringify(pages),saved);
  assert.equal(merge([pages[0],pages[0]]).blocks.filter(block=>block.text==='前言').length,4);
  const uncertain=structuredClone(pages);
  delete uncertain[1].originalEvidence;
  assert.equal(merge(uncertain).text,'前言\n文字\n相接\n111\n77');
  assert.equal(merge(uncertain).seams[0].uncertain,true);
  assert.equal(merge([{blocks:[text('保留'),text('留在备份',{kind:'omit-output',originalKind:'paragraph',
    classification:{method:'manual'}})]}]).text,'保留');
  const figure=attrs=>({kind:'figure',text:'[图像]',contentTree:{type:'element',tag:'svg',attrs,children:[]}});
  const figures=merge([{blocks:[figure({'aria-hidden':'true',role:'presentation'}),figure({})]}]);
  assert.equal(figures.text,'[图像]');
  assert.equal(figures.auditEvents[0].detail,'explicitly-decorative-media');
  assert.equal(figures.auditEvents[1].detail,'unresolved-media-purpose');

  const element=(tag,attrs,children)=>({type:'element',tag,attrs,children});
  const literal=text=>({type:'text',text});
  const current={tag:'div',attrs:{class:'page curr-page'}};
  const header={kind:'heading',text:'前言',source:{tag:'h3',ancestors:[
    {tag:'div',attrs:{class:'hd'}},current]},
    contentTree:element('h3',{},[element('a',{href:'/ebook/10/',target:'_blank'},[literal('前言')])])};
  const footer=n=>text(String(n),{source:{tag:'div',attrs:{class:'ft'},ancestors:[current]},
    contentTree:element('div',{class:'ft'},[literal(String(n))])});
  const annotation={...linked,source:{tag:'div',attrs:{class:'annotation-counter-layer'}}};
  const dot={...figure({}),source:{tag:'svg',ancestors:[
    {attrs:{class:'note-dot hot-note'}},{attrs:{class:'note'}},
    {attrs:{class:'page-marking-container'}},current]}};
  const douban=(n,blocks)=>({sourceUrl:'https://read.douban.com/reader/ebook/10/',
    pageEvidence:{reader:true,region:{method:'current-marker'},fingerprint:String(n)},blocks});
  const readerPages=[douban(1,[header,{kind:'heading',text:'前言'},text('未证实的上半段'),footer(2)]),
    douban(2,[header,text('未证实的下半段'),text('40'),footer(3),dot,annotation])];
  const readerOutput=merge(readerPages);
  assert.equal(readerOutput.text,'前言\n未证实的上半段\n未证实的下半段\n40\n111');
  assert.equal(readerOutput.seams[0].source,'unverified-after-pagination-cleanup');
  assert.equal(readerOutput.auditEvents.filter(e=>e.code==='reading-output-excluded').length,5);
  const altered=structuredClone(readerPages);
  altered[0].blocks[0].contentTree.children[0].attrs.href='#note';
  assert.equal(merge(altered).blocks.filter(block=>block.kind==='heading').length,3);
  const sameName=readerPages.map((page,i)=>douban(i+1,[{kind:'heading',text:'相同标题'},text('正文')]));
  assert.equal(merge(sameName).blocks.filter(block=>block.kind==='heading').length,2);
  assert.ok(merge(sameName).auditEvents.some(e=>e.detail==='unverified-running-heading'));

  const counter=(...items)=>({...text(items.map(item=>item.children[0].text).join('')),
    source:{tag:'div',attrs:{class:'annotation-counter-layer'},ancestors:[current],path:'synthetic-counter'},
    contentTree:element('div',{class:'annotation-counter-layer'},items)});
  const badge=()=>element('a',{class:'annotation-counter',style:'font-size:12px'},[literal('1')]);
  const footnote=element('a',{class:'annotation-counter',href:'#note','epub:type':'noteref'},[literal('1')]);
  const mixed=counter(badge());
  mixed.contentTree.children.push(literal('正文'));
  mixed.text+='正文';
  const protectedCounter=counter(badge());
  protectedCounter.originalKind='paragraph';
  protectedCounter.classification={method:'manual'};
  const annotationPages=[douban(1,[text('1902年'),counter(badge()),text('1'),counter(badge(),badge(),badge()),
    text('111'),counter(footnote),mixed,protectedCounter]),
    {sourceUrl:'https://reader.example/',blocks:[counter(badge())]}];
  const untouched=JSON.stringify(annotationPages);
  const annotationOutput=merge(annotationPages);
  assert.equal(annotationOutput.text,'1902年\n1\n111\n1\n1正文\n1\n1');
  assert.deepEqual(annotationOutput.auditEvents.filter(e=>e.detail==='douban-annotation-counter')
    .map(e=>[e.page,e.block,e.counterCount]),[[1,2,1],[1,4,3]]);
  assert.ok(annotationOutput.auditEvents.some(e=>e.block===7&&e.detail==='possible-annotation-counter'));
  assert.equal(JSON.stringify(annotationPages),untouched);
}
const assert=require('node:assert/strict');
const {merge,blocksOf,decideSeam}=require('../stitch.js');
const B=(text,endsMidParagraph=false,startsMidParagraph=false,kind='paragraph')=>({kind,text,startsMidParagraph,endsMidParagraph});
const P=(...blocks)=>({blocks});
const join=(pages)=>merge(pages).text;
// 1. Text split at an arbitrary character with DOM indicating clipping.
let pages=[P(B('我过的是一种充满耻辱的生',true)),P(B('活。'))];
assert.equal(join(pages),'我过的是一种充满耻辱的生活。');
assert.equal(merge(pages).seams[0].mode,'join');
assert.equal(merge(pages).seams[0].source,'dom-previous-page-clipped');
// 2. Paragraph completed on the bottom of a page -> exactly one newline.
pages=[P(B('第一段已经写完。')),P(B('第二段从新的一页开始。'))];
assert.equal(join(pages),'第一段已经写完。\n第二段从新的一页开始。');
assert.equal(merge(pages).seams[0].mode,'paragraph');
// 3. The full stop ends a sentence but the same paragraph CONTINUES.
pages=[P(B('这一句已经有句号。',true)),P(B('但是下一句仍然属于同一个自然段。'))];
assert.equal(join(pages),'这一句已经有句号。但是下一句仍然属于同一个自然段。');
// 4. No full stop is needed to determine a complete DOM paragraph.
pages=[P(B('他说……')),P(B('第二段开始'))];
assert.equal(join(pages),'他说……\n第二段开始');
// 5. Repetitions on different pages MUST survive untouched.
pages=[P(B('只是一切都将逝去。')),P(B('只是一切都将逝去。'))];
assert.equal(join(pages),'只是一切都将逝去。\n只是一切都将逝去。');
// 6. Multiple blocks on one page and a split across pages.
pages=[P(B('序章',false,false,'heading'),B('第一段完。'),B('第二段的前一',true)),P(B('半段。'),B('第三段完。'))];
assert.equal(join(pages),'序章\n第一段完。\n第二段的前一半段。\n第三段完。');
// 7. Manual overrides do not modify source characters.
pages=[P(B('跨页前')), {...P(B('跨页后')).blocks.length && P(B('跨页后')), joinPrevious:'paragraph'}];
assert.equal(join(pages),'跨页前\n跨页后');
pages[1].joinPrevious='join';
assert.equal(join(pages),'跨页前跨页后');
// 8. Incomplete metadata -> review flag, no punctuation magic.
pages=[P({kind:'paragraph',text:'无法核实的原始页面一'}),P({kind:'paragraph',text:'原始页面二'})];
assert.equal(merge(pages).uncertainSeams.length,1);
assert.equal(join(pages),'无法核实的原始页面一\n原始页面二');
// 9. Contradictory previous-complete and next-start-clipped -> flagged.
pages=[P(B('第一段确实完整。',false)),P(B('被裁切的下一页',false,true))];
assert.equal(merge(pages).uncertainSeams.length,1);
// 10. Existing source arrays never mutated, even when joining.
pages=[P(B('源文本的前',true)),P(B('后半部分'))];
const old=JSON.stringify(pages);const merged=merge(pages);
assert.equal(merged.text,'源文本的前后半部分');
assert.equal(JSON.stringify(pages),old);
// 11. Interleaved repeat including literal same sentence at boundary not removed.
pages=[P(B('原文重复。',true)),P(B('原文重复。'))];
assert.equal(join(pages),'原文重复。原文重复。');
// Range proof does not depend on matching paragraph labels or characters
// adjacent to the seam. One live-node key is shared only by the fixture rows.
function observed(value,start,end,{key='node',id='reader-id',chapter='one'}={}) {
 const text=value.slice(start,end),ranges=[[start,end]];
 return {sourceUrl:'https://fixture.test/reader',originalEvidence:{nodes:[{type:3,value,liveNode:key,visibility:{ranges}}]},
   blocks:[{kind:'paragraph',text,source:{paragraphId:id,chapterId:chapter},
    witness:[{node:0,ranges}],contentTree:{type:'element',tag:'p',children:[{type:'text',text}]}}]};
}
for(const [left,right] of [['走进房间','间或回头'],['Wait…','…then go'],['word ',' tail'],['seen','north']]){
 const seam=merge([observed(left,0,left.length),observed(right,0,right.length,{key:'different-node'})]).seams[0];
 assert.equal(seam.evidence,'weak-text-match');
 assert.equal(seam.mode,'paragraph');
}
const same='第一段，段尾。';
assert.equal(merge([observed(same,0,4),observed(same,4,same.length)]).seams[0].source,'same-live-node-contiguous');
const source=[observed(same,0,5),observed(same,4,same.length)];
const snapshot=JSON.stringify(source);
const rebuilt=merge(source);
assert.equal(rebuilt.text,same);
assert.deepEqual(rebuilt.seams[0].omitted,{node:0,range:[4,5],page:2});
assert.deepEqual(rebuilt.blocks[0].provenance[1].witness[0].ranges,[[5,same.length]]);
assert.equal(JSON.stringify(source),snapshot);
assert.equal(merge([source[1],source[1]]).seams[0].mode,'paragraph');
assert.equal(merge([source[0],observed(same,4,same.length,{chapter:'two'})]).seams[0].source,'different-chapter-ids');
assert.equal(merge([source[0],observed('Different text',0,9,{key:'another'})]).seams[0].source,'unverified-paragraph-id');
console.log('PASS: legacy seams, manual overrides, weak matches and original UTF-16 range evidence');
const multiLeft=observed('蝴蝶飞过。',0,1);
const multiRight=observed('蝴蝶飞过。',1,5);
const leftBlock=multiLeft.blocks[0];
multiLeft.originalEvidence.nodes.push({type:3,value:'窗外',liveNode:'intro',visibility:{ranges:[[0,2]]}});
leftBlock.witness.unshift({node:1,ranges:[[0,2]]});
leftBlock.text='窗外'+leftBlock.text;
leftBlock.contentTree.children.unshift({type:'element',tag:'em',children:[{type:'text',text:'窗外'}]});
assert.equal(merge([multiLeft,multiRight]).text,'窗外蝴蝶飞过。');
assert.deepEqual(merge([multiLeft,multiRight]).seams[0].continuity,{
  previous:{node:0,range:[0,1]},next:{node:0,range:[1,5]}});
for(const mutate of [
  page=>{page.blocks[0].contentTree.attrs={id:'destination'};},
  page=>{page.blocks[0].source.chapterId='other';},
  page=>{page.originalEvidence.nodes[0].liveNode='recreated';},
  page=>{page.blocks[0].contentTree.children[0].text='mismatched tree';},
  page=>{page.joinPrevious='paragraph';}
]){
  const copy=structuredClone(multiRight);
  mutate(copy);
  assert.equal(merge([multiLeft,copy]).seams[0].mode,'paragraph');
}
const markedPage=structuredClone(multiLeft);
markedPage.blocks.push({kind:'paragraph',text:'42',source:{attrs:{role:'doc-pagebreak'}}});
const cleaned=merge([markedPage,multiRight]);
assert.equal(cleaned.text,'窗外蝴蝶飞过。');
assert.ok(cleaned.auditEvents.some(event=>event.detail==='print-page-number'));

const {build}=require('../epub.js');
for(const rightWeight of [700,400]){
 const weightedPages=[observed('BoldText',0,4),observed('BoldText',4,8)];
 weightedPages[0].blocks[0].contentTree.visual={fontWeight:700};
 weightedPages[1].blocks[0].contentTree.visual={fontWeight:rightWeight};
 const before=structuredClone(weightedPages);
 const joined=merge(weightedPages);
 assert.equal(joined.seams[0].source,'same-live-node-contiguous');
 const output=Buffer.from(build(joined.blocks,{title:'Weighted join'}).bytes).toString();
 const right=rightWeight===700?'Text':'<span style="font-weight:400">Text</span>';
 assert.ok(output.includes('<p style="font-weight:700">Bold'+right+'</p>'));
 assert.deepEqual(weightedPages,before);
}
