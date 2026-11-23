'use strict';
const assert = require('node:assert/strict');
const Rebuild = require('../rebuild');
const Stitch = require('../stitch');
const Epub = require('../epub');

const namespace = 'http://www.w3.org/1999/xhtml';
const styles = [
  {'font-weight':'700','font-style':'normal','font-size':'16px','text-align':'center','text-indent':'0px'},
  {'font-weight':'700','font-style':'italic','font-size':'16px'},
  {'font-weight':'700','font-style':'normal','font-size':'16px'},
  {cursor:'pointer',content:'normal',display:'inline-block',
    'background-image':'url("https://static.arkread.com/ark/pics/reader/icon-asterisk.fixture.svg")'}
];
function fixture() {
  const element = (parent,name,attrs={},styleId=0) => ({
    parent,type:1,name,attributes:Object.entries(attrs),styleId,
    pseudo:[],omitted:[],namespace,shadow:'unobserved'
  });
  const literal = (parent,value) => ({parent,type:3,value,visibility:{ranges:[[0,value.length]]}});
  const excluded = parent => ({parent,type:1,excluded:'hidden-or-outside'});
  const originalEvidence = {version:1,nodes:[
    element(-1,'div',{class:'page curr-page','data-pagination':'1'}),
    element(0,'div',{class:'content'}),
    element(1,'p',{class:'paragraph','data-pid':'1'}),
    element(2,'dfn',{splited:''},1),
    element(3,'span',{class:'word','data-offset':'0','data-length':'1'},2),
    literal(4,'甲'),
    element(3,'span',{class:'word','data-offset':'1','data-length':'1'},2),
    literal(6,'乙'),
    element(3,'sup',{},3),excluded(8),
    element(3,'sup',{},3),excluded(10)
  ]};
  const {blocks} = Rebuild.analyze(originalEvidence,styles);
  return {
    sourceUrl:'https://read.douban.com/reader/ebook/1/',
    pageEvidence:{reader:true,hasCurrentPage:true,currentPagePath:'div',
      region:{method:'current-marker',path:'div'}},
    originalEvidence,blocks
  };
}

async function run() {
  const page = fixture();
  const snapshot = structuredClone(page);
  const prepared = (await Rebuild.prepare([page],async()=>styles)).pages[0];
  const block = prepared.blocks[0];
  assert.equal(block.text,'甲乙');
  assert.equal(block.contentTree.children[0].children.length,2,'only the two word spans survive');
  assert.deepEqual(block.witness,page.blocks[0].witness);
  assert.deepEqual(page,snapshot);
  const epub = Epub.build(Stitch.merge([prepared]).blocks,{title:'Reader star fixture'});
  const xhtml = Buffer.from(epub.bytes).toString();
  assert.match(xhtml,/<p style="[^"]*font-weight:700[^"]*text-align:center[^"]*text-indent:0">甲乙<\/p>/);
  assert.doesNotMatch(xhtml,/<(?:sup|dfn)\b/);
  if(process.env.COPYFREE_TEST_ARTIFACTS)
    require('node:fs').writeFileSync(require('node:path').join(
      process.env.COPYFREE_TEST_ARTIFACTS,'copyfree-reader-star.epub'),epub.bytes);

  for(const attribute of ['id','name','title','role','aria-label','aria-labelledby','aria-describedby','data-reference','href']){
    const test = fixture();
    test.originalEvidence.nodes[8].attributes.push([attribute,'fixture']);
    await checkRetained(test);
  }
  const variants = [
    p=>{p.sourceUrl='https://example.org/reader/ebook/1/';},
    p=>{p.pageEvidence.hasCurrentPage=false;},
    p=>{p.originalEvidence.nodes[8].styleId=2;},
    p=>{p.originalEvidence.nodes[8].styleId=99;},
    p=>{p.originalEvidence.nodes[8].pseudo=[['before','"note"',2]];},
    p=>{p.originalEvidence.nodes[8].pseudo=[['after','"note"',2]];},
    p=>{p.originalEvidence.nodes[8].shadow='open';},
    p=>{p.originalEvidence.nodes[9].name='svg';},
    p=>{p.originalEvidence.nodes[9].value='hidden text';},
    p=>{p.originalEvidence.nodes[9].visibility={ranges:[[0,1]]};},
    p=>{p.originalEvidence.nodes[9].excluded='unknown';},
    p=>{p.originalEvidence.nodes[4].attributes[1][1]='8';},
    p=>{p.originalEvidence.nodes[3].attributes.push(['title','Term']);},
    p=>{p.originalEvidence.nodes.push({parent:9,type:3,value:'hidden text',excluded:'hidden-or-outside'});},
    p=>{Object.assign(p.originalEvidence.nodes[9],{type:3,value:'1',visibility:{ranges:[[0,1]]}}); delete p.originalEvidence.nodes[9].excluded;}
  ];
  for(const change of variants){
    const test=fixture();
    change(test);
    await checkRetained(test);
  }
  console.log('PASS: source-certified reader stars, retained superscripts, immutable evidence and block alignment');
}
async function checkRetained(page) {
  const analyzed=Rebuild.analyze(page.originalEvidence,styles);
  if(analyzed.blocks)page.blocks=analyzed.blocks;
  const prepared=(await Rebuild.prepare([page],async()=>styles)).pages[0];
  assert.equal(prepared.blocks[0].contentTree.children[0].children[2].tag,'sup');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
