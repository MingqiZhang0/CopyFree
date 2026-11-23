const assert = require('node:assert/strict');
const {merge} = require('../stitch');

function page(pagination, words, pid='71') {
  const marker = {class:'page curr-page','data-pagination':String(pagination)};
  const attrs = {class:'paragraph left','data-pid':pid};
  const nodes = [];
  function element(name, parent, attrs) {
    const index = nodes.length;
    nodes.push({type:1,name,parent,attributes:Object.entries(attrs),pseudo:[],omitted:[]});
    return index;
  }
  element('div',-1,marker);
  element('div',0,{class:'content'});
  element('p',1,attrs);
  element('dfn',2,{splited:''});
  const children = words.map(([text,offset,length=text.length])=>{
    const attrs={class:'word','data-offset':String(offset),'data-length':String(length)};
    const parent=element('span',3,attrs);
    nodes.push({type:3,parent,value:text,visibility:{ranges:[[0,text.length]]}});
    return {type:'element',tag:'span',attrs,children:[{type:'text',text}]};
  });
  return {sourceUrl:'https://read.douban.com/reader/ebook/17/',
    pageEvidence:{reader:true,region:{method:'current-marker'}},originalEvidence:{nodes},
    blocks:[{kind:'paragraph',text:words.map(word=>word[0]).join(''),
      source:{tag:'p',attrs,ancestors:[{tag:'div',attrs:marker}]},
      contentTree:{type:'element',tag:'p',attrs,children:[
        {type:'element',tag:'dfn',attrs:{splited:''},children}]}}]};
}

const left = () => page(2,[['甲',0],['𠀀；',1]]);
const right = (offset=4,pagination=3,pid='71') => page(pagination,[['乙',offset]],pid);
function superscript(visible=false) {
  const next=right();
  const rows=next.originalEvidence.nodes;
  const parent=rows.push({type:1,name:'sup',parent:3,attributes:[],pseudo:[],omitted:[]})-1;
  rows.push(visible?{type:3,parent,value:'2',visibility:{ranges:[[0,1]]}}:
    {type:3,parent,value:'',excluded:'hidden-or-outside'});
  return next;
}
assert.equal(merge([left(),superscript()]).seams[0].state,'PROVEN_JOIN');
const cases = [
  ['visible superscript',()=>superscript(true),'REVIEW'],
  ['gap',()=>right(5),'REVIEW'],
  ['overlap',()=>right(3),'REVIEW'],
  ['different pid',()=>right(4,3,'72'),'PROVEN_SEPARATE'],
  ['missing pid',()=>right(4,3,''),'REVIEW'],
  ['other book',()=>({...right(),sourceUrl:'https://read.douban.com/reader/ebook/18/'}),'PROVEN_SEPARATE'],
  ['skipped page',()=>right(4,4),'REVIEW'],
  ['repeated page',()=>right(4,2),'REVIEW'],
  ['reversed page',()=>right(4,1),'REVIEW'],
  ['internal gap',()=>page(3,[['乙',4],['丙',6]]),'REVIEW'],
  ['wrong UTF-16 length',()=>page(3,[['𠀀',4,1]]),'REVIEW'],
  ['reversed offsets',()=>page(3,[['乙',4],['丙',3]]),'REVIEW'],
  ['duplicated offsets',()=>page(3,[['乙',4],['丙',4]]),'REVIEW'],
  ['unexpected visible number',()=>page(3,[['111',4,1]]),'REVIEW'],
  ['raw pid conflict',()=>{const p=right();p.originalEvidence.nodes[2].attributes[1][1]='72';return p;},'REVIEW'],
  ['duplicate pid',()=>{const p=right();p.originalEvidence.nodes.push(p.originalEvidence.nodes[2]);return p;},'REVIEW'],
  ['footnote anchor',()=>{const p=right();p.blocks[0].contentTree.children[0].children[0].attrs.id='note';return p;},'REVIEW'],
  ['chapter conflict',()=>{const p=right();p.blocks[0].source.chapterId='b';return p;},undefined],
];
for(const [name,makeNext,state] of cases){
  const previous=left(),next=makeNext();
  if(name==='chapter conflict')previous.blocks[0].source.chapterId='a';
  const result=merge([previous,next]);
  assert.equal(result.seams[0].mode,'paragraph',name);
  assert.equal(result.seams[0].state,state,name);
  assert.equal(result.blocks.length,2,name);
}

for(const punctuation of ['。','；','：','”']){
  const pages=[page(2,[['甲𠀀'+punctuation,0]]),right(),right(5,4)];
  const saved=JSON.stringify(pages);
  const result=merge(pages);
  assert.deepEqual(result.seams.map(seam=>seam.state),['PROVEN_JOIN','PROVEN_JOIN']);
  assert.equal(result.text,'甲𠀀'+punctuation+'乙乙');
  assert.equal(JSON.stringify(pages),saved);
}
for(const mode of ['join','paragraph']){
  const next=right();
  next.joinPrevious=mode;
  const seam=merge([left(),next]).seams[0];
  assert.equal(seam.source,'manual');
  assert.equal(seam.mode,mode);
}
for(const kind of ['non-Douban','legacy']){
  const pages=[left(),right()];
  for(const p of pages){
    if(kind==='non-Douban')p.sourceUrl='https://example.test/reader/ebook/17/';
    else delete p.originalEvidence;
  }
  assert.equal(merge(pages).seams[0].state,undefined,kind);
}

console.log('Douban paragraph offsets: verified joins and conservative rejection cases passed.');
