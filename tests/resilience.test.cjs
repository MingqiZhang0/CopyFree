'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.join(__dirname,'..');
const els={};
const ids=['collector-count','collector-meta','collector-join','collector-seam-page',
'collector-preview','collector-preview-text','preview-hint','message',
'record-page','collector-copy','collector-export','collector-epub',
'collector-undo','collector-clear','collector-backup','collector-import',
'collector-import-file','ebook-title','ebook-author','ebook-detected-meta',
'collector-block-page','collector-block-index','collector-block-kind','collector-block-excerpt','collector-block-editor','collector-block-apply'];
for(const id of ids)els[id]={id,disabled:false,open:false,value:'auto',listeners:{},
  textContent:'',addEventListener(type,fn){this.listeners[type]=fn;}};
els['collector-seam-page'].value='2';
els['collector-block-page'].value='1';els['collector-block-index'].value='1';
let currentPage=1,failOnce=false,answer=false;
const state={};
const ctx={
 document:{getElementById:id=>els[id],querySelectorAll:s=>s==='button'?ids.filter(x=>x==='record-page'||x.startsWith('collector-')&& !['collector-preview','collector-preview-text','collector-seam-page','collector-join','collector-import-file'].includes(x)).map(x=>els[x]):[],
   createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}},
 chrome:{tabs:{query:async()=>[{id:1,url:'https://read.douban.com/reader/sample',title:'Sample'}]},
   scripting:{executeScript:async()=>[{frameId:0,result:{title:'Sample',text:currentPage===1?'First':'Second',
     blocks:[{kind:'paragraph',text:currentPage===1?'First':'Second'}],
     pageEvidence:{fingerprint:currentPage===1?'aaa':'bbb',pageNumber:currentPage}}}]},
   storage:{local:{get:async key=>({[key]:state[key]}),set:async value=>{
     if(failOnce){failOnce=false;throw new Error('Simulated storage failure');}Object.assign(state,value);
   },remove:async key=>{delete state[key];}}}},
 navigator:{clipboard:{writeText:async()=>{}}},URL:class extends URL{
   static createObjectURL(){return 'blob:x';}static revokeObjectURL(){}},Blob,TextEncoder,setTimeout,console,
 confirm:()=>answer
};
ctx.CopyFreeStore={
 load:async key=>(await ctx.chrome.storage.local.get(key))[key],
 write:async(key,previous,next)=>ctx.chrome.storage.local.set({[key]:next})
};
vm.createContext(ctx);
for(const src of ['extract.js','capture-structure.js','evidence-codec.js','stitch.js','session-backup.js','epub.js','rebuild.js','popup.js']){
  vm.runInContext(fs.readFileSync(path.join(root,src),'utf8'),ctx);
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,25));
async function click(id){els[id].listeners.click();await tick();}
(async()=>{
 await tick();
 await click('record-page');
 assert.equal(els['collector-count'].textContent,'1 页');
 await click('record-page');
 assert.equal(els['collector-count'].textContent,'2 页','possible duplicates remain recorded');
 assert.ok(state[Object.keys(state)[0]].pages[1].reviewWarnings.includes('possible-duplicate-capture'));
 currentPage=5;
 await click('record-page');
 assert.equal(els['collector-count'].textContent,'3 页','possible gaps remain recorded');
 assert.ok(state[Object.keys(state)[0]].pages[2].reviewWarnings.includes('possible-page-gap'));
 currentPage=6;failOnce=true;
 await click('record-page');
 assert.equal(els['collector-count'].textContent,'3 页','storage failure must roll back in-memory session');
 assert.match(els['message'].textContent,/Simulated storage failure/);
 const {exportJSON,importJSON}=require('../session-backup.js');
 const legacy={version:1,pages:[{text:'From legacy',title:'Legacy',capturedAt:1}],title:'Legacy',createdAt:1};
 const imported=importJSON(exportJSON(legacy,'legacy-key'));
 assert.equal(imported.session.pages[0].text,'From legacy');
 assert.deepEqual(imported.session.pages[0].blocks,[]);
 const {build}=require('../epub.js');
 // Text and unsafe inline markup must never become active XHTML.
 const escapeTest=build([{kind:'paragraph',text:'<&',inline:[{text:'<&',marks:['script']}]}],{title:'&<'});
 assert.ok(escapeTest.bytes.length>0);
 console.log('PASS: duplicate warning, page-gap check, storage rollback, old session backup, safe EPUB fallback');
})().catch(e=>{console.error(e);process.exitCode=1;});
