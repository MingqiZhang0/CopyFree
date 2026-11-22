'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=path.join(__dirname,'..');
const storage={};
const clipboard={text:''};
const downloads=[];
const samplePages=[
  {text:'Part-one',blocks:[{kind:'paragraph',text:'Part-one',startsMidParagraph:false,endsMidParagraph:true}],title:'A Book'},
  {text:'-continues.',blocks:[{kind:'paragraph',text:'-continues.',startsMidParagraph:false,endsMidParagraph:false}],title:'A Book'}
];
let pageIndex=0;
const els={};
const names=['collector-count','collector-meta','collector-join','collector-preview','collector-preview-text','preview-hint','message','record-page','collector-copy','collector-export','collector-epub','collector-undo','collector-clear','collector-backup','collector-import','collector-import-file','collector-seam-page','ebook-title','ebook-author'];
function getEl(id){
  if(!els[id])els[id]={id,disabled:false,open:false,value:'auto',textContent:'',className:'',listeners:{},addEventListener(type,fn){this.listeners[type]=fn;}};
  return els[id];
}
for(const n of names)getEl(n);
const document={
 getElementById:getEl,
 querySelectorAll(sel){return sel==='button'?names.filter(x=>x==='record-page'||x==='collector-copy'||x==='collector-export'||x==='collector-epub'||x==='collector-undo'||x==='collector-clear'||x==='collector-backup'||x==='collector-import').map(getEl):[];},
 createElement(){return {href:'',download:'',click(){downloads.push({name:this.download,url:this.href});},remove(){}};},
 body:{appendChild(){}}
};
const chrome={
 tabs:{query:async()=>[{id:7,url:'https://read.douban.com/reader/abc',title:'A Book'}]},
 scripting:{executeScript:async()=>[{frameId:0,result:samplePages[pageIndex]}]},
 storage:{local:{get:async key=>({[key]:storage[key]}),set:async x=>Object.assign(storage,x),remove:async key=>{delete storage[key];}}}
};
const fakeUrl=class extends URL {static createObjectURL(blob){downloads.push({blob});return 'blob:unit';}static revokeObjectURL(){}};
const context={document,chrome,navigator:{clipboard:{writeText:async t=>{clipboard.text=t;}}},
 CopyFreeStore:{load:async key=>storage[key],write:async(key,previous,next)=>{
   if(next.pages.length)storage[key]=next;else delete storage[key];
 }}, URL:fakeUrl,Blob,TextEncoder,setTimeout,console,confirm:()=>true};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(src,'extract.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(src,'capture-structure.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(src,'evidence-codec.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(src,'stitch.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(src,'session-backup.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(src,'epub.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(src,'rebuild.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(src,'popup.js'),'utf8'),context);
const wait=()=>new Promise(resolve=>setTimeout(resolve,20));
async function click(id,type='click'){const fn=getEl(id).listeners[type];assert.equal(typeof fn,'function',id);fn();await wait();}
(async()=>{
 await wait();
 assert.equal(getEl('collector-count').textContent,'0 \u9875');
 await click('record-page');
 assert.equal(getEl('collector-count').textContent,'1 \u9875');
 pageIndex=1;
 await click('record-page');
 assert.equal(getEl('collector-count').textContent,'2 \u9875');
 await click('collector-copy');
 assert.equal(clipboard.text,'Part-one-continues.');
 getEl('ebook-title').value='Sample ebook';
 getEl('ebook-author').value='Example author';
 await click('collector-epub');
 assert.equal(downloads.filter(x=>x.name==='Sample ebook.epub').length,1);
 assert.equal(downloads.filter(x=>x.blob?.type==='application/epub+zip').length,1);
 assert.equal(storage[Object.keys(storage)[0]].epubMeta.author,'Example author');
 getEl('collector-join').value='paragraph';
 await click('collector-join','change');
 await click('collector-copy');
 assert.equal(clipboard.text,'Part-one\n-continues.');
 getEl('collector-preview').open=true;
 await click('collector-preview','toggle');
 assert.ok(getEl('collector-preview-text').value.includes('Part-one'));
 await click('collector-backup');
 const backed=downloads.find(x=>x.name==='A Book_CopyFree_Backup.json');
 assert.ok(backed,'JSON backup downloaded');
 const jsonBlob=downloads.filter(x=>x.blob?.type?.startsWith('application/json')).at(-1).blob;
 const backupJSON=await jsonBlob.text();
 await click('collector-undo');
 assert.equal(getEl('collector-count').textContent,'1 \u9875');
 await click('collector-clear');
 assert.equal(getEl('collector-count').textContent,'0 \u9875');
 assert.equal(Object.keys(storage).length,0);
 getEl('collector-import-file').files=[{size:backupJSON.length,text:async()=>backupJSON}];
 await click('collector-import-file','change');
 assert.equal(getEl('collector-count').textContent,'2 页');
 assert.equal(storage[Object.keys(storage)[0]].pages[1].joinPrevious,'paragraph');
 console.log('PASS: popup capture -> persistence -> EPUB export -> join override -> copy -> preview -> undo -> clear');
})().catch(e=>{console.error(e);process.exitCode=1;});
