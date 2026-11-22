'use strict';

const MAX_PAGES=300;
const T={
  noTab:'\u627e\u4e0d\u5230\u5f53\u524d\u6807\u7b7e\u9875',
  noAccess:'\u8bfb\u53d6\u5931\u8d25\uff0c\u8bf7\u68c0\u67e5\u5f53\u524d\u662f\u5426\u4e3a\u666e\u901a\u7f51\u9875',
  unsupported:'\u4ec5\u652f\u6301 http/https \u7f51\u9875',
  noText:'\u672c\u9875\u672a\u627e\u5230\u53ef\u8bb0\u5f55\u7684\u6b63\u6587'
};
let activeTab=null;
let sessionKey=null;
let session=null;
let working=false;
let metadataSave=Promise.resolve();
const countEl=document.getElementById('collector-count');
const metaEl=document.getElementById('collector-meta');
const joinEl=document.getElementById('collector-join');
const seamPageEl=document.getElementById('collector-seam-page');
const importFileEl=document.getElementById('collector-import-file');
const blockPageEl=document.getElementById('collector-block-page');
const blockIndexEl=document.getElementById('collector-block-index');
const blockKindEl=document.getElementById('collector-block-kind');
const blockExcerptEl=document.getElementById('collector-block-excerpt');
const blockPanel=document.getElementById('collector-block-editor');
const previewPanel=document.getElementById('collector-preview');
const previewEl=document.getElementById('collector-preview-text');
const ebookTitleEl=document.getElementById('ebook-title');
const ebookAuthorEl=document.getElementById('ebook-author');
const ebookDetectedEl=document.getElementById('ebook-detected-meta');
const previewHint=document.getElementById('preview-hint');
const messageEl=document.getElementById('message');
const buttons=[...document.querySelectorAll('button')];
function show(text,kind=''){messageEl.textContent=text;messageEl.className=kind;}
async function findTab(){
 const tabs=await chrome.tabs.query({active:true,currentWindow:true});
 const tab=tabs[0];
 if(!tab||typeof tab.id!=='number')throw new Error(T.noTab);
 if(!/^https?:\/\//i.test(tab.url||tab.pendingUrl||''))throw new Error(T.unsupported);
 return tab;
}
function busy(next){working=next;updateUI();}
async function handle(fn){
 if(working)return;
 busy(true);
 try{if(!activeTab)activeTab=await findTab();if(!session)await load();await metadataSave;await fn();}
 catch(e){show('\u64cd\u4f5c\u5931\u8d25\uff1a'+(e?.message||T.noAccess),'error');}
 finally{busy(false);}
}

async function extractCurrent(){
 // Child-frame geometry is local to that frame and cannot prove tab visibility.
 const results=await chrome.scripting.executeScript({
   target:{tabId:activeTab.id,frameIds:[0]},func:captureStructuredPage,args:['screen-strict']
 });
 const main=results.find(entry=>entry?.frameId===0);
 return main?.result?{...main.result,frameId:0}:{text:''};
}
function makeSessionKey(tab){
 const url=new URL(tab.url||tab.pendingUrl||'');
 const path=url.pathname.replace(/\/page\/\d+\/?$/i,'/').replace(/\/+$/,'')||'/';
 return 'copyfree:v13:manual:'+url.origin+path;
}
function emptySession(){return{version:4,title:'',pages:[],createdAt:Date.now()};}
function defaultBookTitle(text){
 const value=String(text||'CopyFree').split(/\s+[-|_]\s+/)[0].trim();
 return value||'CopyFree';
}
function showEbookMetadata(){
 const meta=session?.epubMeta||{};
 ebookTitleEl.value=meta.title ?? session?.bookInfo?.title ?? defaultBookTitle(session?.title||activeTab?.title);
 ebookAuthorEl.value=meta.author ?? session?.bookInfo?.author ?? '';
 if(ebookDetectedEl){
   const info=session?.bookInfo||{};
   const tags=[info.subtitle?'\u526f\u6807\u9898':null,info.translator?'\u8bd1\u8005\uff1a'+info.translator:null,info.publisher?'\u51fa\u7248\u65b9\uff1a'+info.publisher:null,info.copyright?'\u7248\u6743\u58f0\u660e':null].filter(Boolean);
   ebookDetectedEl.hidden=!tags.length;
   ebookDetectedEl.textContent=tags.length?'\u5df2\u8bc6\u522b\uff1a'+tags.join('\u00b7'):'';
 }
}
async function saveEbookMetadata(){
 if(!session)return;
 const epubMeta={title:ebookTitleEl.value.trim().slice(0,200),author:ebookAuthorEl.value.trim().slice(0,160)};
 await save({...session,epubMeta});
}

async function rebuiltOutput(){
 const rebuilt=await CopyFreeRebuild.prepare(session.pages,CopyFreeCodec.unpack);
 const result=CopyFreeStitch.merge(rebuilt.pages);
 result.auditEvents.push(...rebuilt.decisions);
 return {...result,rebuildDecisions:rebuilt.decisions};
}
function rebuildNotice(decisions){return decisions.length?' '+decisions.length+' 页使用已保存的结构。':'';}
function merged(){return CopyFreeStitch.merge(session?.pages||[]);}
function selectedBlockPage(){
 const n=session?.pages?.length||0;
 const value=Number(blockPageEl?.value);
 return n?(!Number.isInteger(value)||value<1?1:Math.min(n,value)):1;
}
function selectedBlockIndex(){
 const blocks=session?.pages?.[selectedBlockPage()-1]?.blocks||[];
 const value=Number(blockIndexEl?.value);
 return blocks.length?(!Number.isInteger(value)||value<1?1:Math.min(blocks.length,value)):1;
}
function drawBlockEditor(){
 if(!blockPageEl)return;
 const page=selectedBlockPage();
 const blocks=session?.pages?.[page-1]?.blocks||[];
 blockPageEl.max=String(Math.max(1,session?.pages?.length||0));
 blockIndexEl.max=String(Math.max(1,blocks.length));
 const idx=selectedBlockIndex();
 blockPageEl.value=String(page);blockIndexEl.value=String(idx);
 blockPageEl.disabled=working||!session?.pages?.length;
 blockIndexEl.disabled=working||!blocks.length;
 blockKindEl.disabled=working||!blocks.length;
 const block=blocks[idx-1];
 if(!block){blockExcerptEl.textContent='当前页面没有可编辑的结构块。';blockKindEl.value='auto';return;}
 const style=block.typography?.dominant||{};
 const baseline=block.classification?.baselineFontSizePx||block.originalClassification?.baselineFontSizePx;
 const source=block.classification?.method||'legacy';
 const current=block.kind==='heading'?('heading-'+(block.level||1)):block.kind;
 blockKindEl.value=block.originalKind && block.classification?.method==='manual'?current:'auto';
 const details=[source,style.fontSizePx?'字号 '+style.fontSizePx+'px':null,
  baseline?'正文基线 '+baseline+'px':null,style.fontWeight?'字重 '+style.fontWeight:null].filter(Boolean);
 blockExcerptEl.textContent='第 '+page+' 页 · 块 '+idx+' / '+blocks.length+' · '+details.join(' · ')+
  '\n当前：'+(block.kind==='heading'?('标题 h'+block.level):block.kind)+'\n原文：'+block.text.slice(0,240);
}
function selectedSeamPage(){
 const n=session?.pages?.length||0;
 const raw=Number(seamPageEl.value);
 return n<2?2:(Number.isInteger(raw)?Math.min(n,Math.max(2,raw)):n);
}
function updateUI(){
 const n=session?.pages?.length||0;
 countEl.textContent=n+' 页';
 metaEl.textContent=n?'已保存':'尚未记录页面';
 for(const btn of buttons){
   const alwaysAllowed=['record-page','collector-import','diagnose-page'].includes(btn.id);
   btn.disabled=working||!activeTab||(!alwaysAllowed&&n===0);
 }
 joinEl.disabled=working||n<2;
 seamPageEl.disabled=working||n<2;
 seamPageEl.max=String(Math.max(2,n));
 if(n<2)seamPageEl.value='2';
 else if(!seamPageEl.value||Number(seamPageEl.value)>n)seamPageEl.value=String(n);
 joinEl.value=session?.pages?.[selectedSeamPage()-1]?.joinPrevious||'auto';
 if(previewPanel.open)drawPreview();
 if(blockPanel?.open)drawBlockEditor();
}
function drawPreview(m=merged()){
 const str=m.text||'',max=12000;
 previewEl.value=str.length>max?str.slice(0,5000)+'\n\n[PREVIEW ONLY]\n\n'+str.slice(-7000):str;
 const page=selectedSeamPage();
 const seam=m.seams.find(s=>s.page===page);
 const decision=seam?(seam.mode==='join'?'连写':'换段'):'无跨页衔接';
 previewHint.textContent='第 '+Math.max(1,page-1)+'–'+page+' 页：'+decision+
   (seam?(seam.uncertain?'（推断，需核对）':'（有结构证据）')+
     ' · 依据 '+seam.source+' · 前页末「'+seam.previous+'」 后页首「'+seam.next+'」':'')+
   (m.uncertainSeams.length?'；累计 '+m.uncertainSeams.length+' 处待核对':'')+
   (str.length>max?'；仅预览首尾片段':'');
}
async function load(){
 sessionKey=makeSessionKey(activeTab);
 const found=await CopyFreeStore.load(sessionKey);
 session=found&&Array.isArray(found.pages)?found:emptySession();
 showEbookMetadata();
 updateUI();
}
async function save(next,options){
 await CopyFreeStore.write(sessionKey,session,next,options);
 session=next;
 updateUI();
}
async function copy(text){await navigator.clipboard.writeText(text);}
function exportTxt(text,title){
 const name=(title||'CopyFree').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,75)||'CopyFree';
 const blob=new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download=name+'.txt';document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function exportEpub(result,bookTitle,author){
 const publication=CopyFreeEpub.build(result.blocks,{title:bookTitle,author,bookInfo:session?.bookInfo||{}});
 session.lastExportWarnings=publication.warnings?.length||0;
 const filename=bookTitle.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,75)||'CopyFree';
 const blob=new Blob([publication.bytes],{type:'application/epub+zip'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download=filename+'.epub';
 document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),10000);
 return publication;
}
const captureFailures={
 'reader-current-region-uncertain':['CF-REGION','无法唯一确认当前阅读页面'],
 'visible-text-uncovered':['CF-TEXT','阅读区域内有可见文字未被完整识别'],
 'dom-node-limit':['CF-NODES','当前阅读区域的 DOM 元素数量超限'],
 'original-dom-limit':['CF-DOM','原始 DOM 的节点数量或嵌套层级超限'],
 'visible-text-limit':['CF-CHARS','当前阅读页的可见文字处理量超限'],
 'original-text-limit':['CF-CHARS','当前阅读页的原始文字节点总量超限'],
 'css-catalog-limit':['CF-CSS','当前阅读页的样式种类过多'],
 'css-property-size':['CF-CSS','当前阅读页有样式值超出长度限制'],
 'pseudo-content-limit':['CF-CSS','当前阅读页的 CSS 生成内容表达式过长'],
 'pseudo-text-limit':['CF-CSS','当前阅读页的 CSS 生成文字过长'],
 'serialized-page-limit':['CF-SIZE','当前阅读页的证据体积超限'],
 'original-attribute-limit':['CF-ATTR','当前阅读页的 DOM 属性数量或长度超限'],
 'attribute-size':['CF-ATTR','当前阅读页有 DOM 属性超出长度限制'],
 'dom-depth-limit':['CF-DEPTH','当前阅读页的 DOM 嵌套层级超限'],
 'original-geometry-limit':['CF-RECTS','当前阅读页的节点几何矩形数量超限'],
 'audit-event-limit':['CF-AUDIT','当前阅读页需要记录的审计事件数量超限']
};
function captureErrorCodes(result){
 const codes=result.captureSummary?.failureCodes||
   (result.audit?.events||[]).filter(event=>event.severity==='error').map(event=>event.code);
 return [...new Set(codes.filter(code=>Object.hasOwn(captureFailures,code)))];
}
function captureError(result){
 const [code,detail]=captureFailures[captureErrorCodes(result)[0]]||
   ['CF-UNKNOWN','当前页的证据完整性检查未通过'];
 return detail+'，本次未保存，已有记录不受影响。 ['+code+']';
}

async function recordPage(){
 const r=await extractCurrent();
 if(r.truncated)throw new Error(captureError(r));
 if(!r.text)throw new Error(T.noText);
 const css=await CopyFreeCodec.pack(r.styles||[]);
 const page={title:r.title||activeTab.title||'',text:r.text,blocks:r.blocks||[],
   ...css,audit:r.audit||null,
   ...(r.originalEvidence?{originalEvidence:r.originalEvidence}:{}),
   frontMatter:r.frontMatter||null,capturedAt:Date.now(),
   pageEvidence:r.pageEvidence||null,sourceUrl:r.url||activeTab.url||'',
   frameId:r.frameId??0,reviewWarnings:[]};
 if(session.pages.length>=MAX_PAGES)throw new Error('达到 '+MAX_PAGES+' 页上限');
 if(page.pageEvidence?.unsupportedMedia>0)page.reviewWarnings.push('media-not-captured');
 if(page.audit?.events?.length)page.reviewWarnings.push('capture-audit-notes');
 const old=session.pages.at(-1);
 const fingerprint=page.pageEvidence?.fingerprint;
 if(fingerprint && session.pages.some(p=>p.pageEvidence?.fingerprint===fingerprint && p.text===page.text)){
   page.reviewWarnings.push('possible-duplicate-capture');
 }
 const prevNum=old?.pageEvidence?.pageNumber;
 const nextNum=page.pageEvidence?.pageNumber;
 if(Number.isSafeInteger(prevNum)&&Number.isSafeInteger(nextNum)&&nextNum>prevNum+1){
   page.reviewWarnings.push('possible-page-gap');
 }
 if(Number.isSafeInteger(prevNum)&&Number.isSafeInteger(nextNum)&&nextNum<=prevNum){
   page.reviewWarnings.push('non-increasing-page-number');
 }
 await save({...session,version:4,title:session.title||r.frontMatter?.title||page.title,
   pages:[...session.pages,page],...(r.frontMatter?{bookInfo:r.frontMatter}:{})});
 seamPageEl.value=String(Math.max(2,session.pages.length));
 if(r.frontMatter)showEbookMetadata();
 show('已记录第 '+session.pages.length+' 页。','ok');
}
document.getElementById('record-page').addEventListener('click',()=>handle(recordPage));
document.getElementById('collector-copy').addEventListener('click',()=>handle(async()=>{
 const {text,rebuildDecisions}=await rebuiltOutput();if(!text)throw new Error(T.noText);
 await copy(text);show('\u5df2\u590d\u5236 '+session.pages.length+' \u9875\u5408\u5e76\u6587\u5b57\u3002'+rebuildNotice(rebuildDecisions),'ok');
}));
document.getElementById('collector-export').addEventListener('click',()=>handle(async()=>{
 const {text,rebuildDecisions}=await rebuiltOutput();if(!text)throw new Error(T.noText);
 exportTxt(text,(session.title||'CopyFree')+'_Pages_'+session.pages.length);
 show('\u5df2\u5bfc\u51fa '+session.pages.length+' \u9875 TXT\u3002'+rebuildNotice(rebuildDecisions),'ok');
}));
document.getElementById('collector-epub').addEventListener('click',()=>handle(async()=>{
 const result=await rebuiltOutput();if(!result.text)throw new Error(T.noText);
 await saveEbookMetadata();
 const meta=session.epubMeta||{};
 const title=meta.title||session.bookInfo?.title||defaultBookTitle(session.title||activeTab?.title);
 exportEpub(result,title,meta.author||session.bookInfo?.author||'');
 show('EPUB 已导出。'+rebuildNotice(result.rebuildDecisions),'ok');
}));
function noteEbookMetadata(){
 if(!session||!sessionKey||working)return;
 metadataSave=metadataSave.then(saveEbookMetadata)
   .catch(e=>show('EPUB 元数据保存失败：'+(e?.message||T.noAccess),'error'));
}
ebookTitleEl.addEventListener('change',noteEbookMetadata);
ebookAuthorEl.addEventListener('change',noteEbookMetadata);
document.getElementById('collector-undo').addEventListener('click',()=>handle(async()=>{
 const count=session.pages.length;
 if(!count||!confirm('确定撤销最后记录的第 '+count+' 页吗？如需保留这页，请先导出 JSON 备份。'))return;
 const pages=session.pages.slice(0,-1);
 const info=pages.find(p=>p.frontMatter)?.frontMatter||null;
 const next={...session,pages,bookInfo:info};
 await save(next);showEbookMetadata();updateUI();show('已撤销上一页，原始备份不受影响。','ok');
}));
document.getElementById('collector-clear').addEventListener('click',()=>{
 if(!session?.pages?.length)return;
 if(!confirm('确认清空所有已记录的页面？建议先导出 JSON 备份。'))return;
 handle(async()=>{
   await save(emptySession());showEbookMetadata();updateUI();show('已清空。','ok');
 });
});
joinEl.addEventListener('change',()=>{
 const selected=joinEl.value;
 const page=selectedSeamPage();
 handle(async()=>{
   if(session.pages.length<2)return;
   const pages=[...session.pages];
   pages[page-1]={...pages[page-1],joinPrevious:selected};
   const next={...session,pages};
   await save(next);show('第 '+(page-1)+'–'+page+' 页衔接已更新，原始记录没有改动。','ok');
 });
});
seamPageEl.addEventListener('change',()=>{
 seamPageEl.value=String(selectedSeamPage());
 joinEl.value=session?.pages?.[selectedSeamPage()-1]?.joinPrevious||'auto';
 drawPreview();
});
function exportBackup(){
 const json=CopyFreeBackup.exportJSON(session,sessionKey);
 const name=(session?.bookInfo?.title||defaultBookTitle(session.title)).replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,75)||'CopyFree';
 const blob=new Blob([json],{type:'application/json;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download=name+'_CopyFree_Backup.json';
 document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),10000);
}
document.getElementById('collector-backup').addEventListener('click',()=>handle(async()=>{
 exportBackup();show('已导出完整结构记录 JSON 备份。','ok');
}));
document.getElementById('collector-import').addEventListener('click',()=>{
 if(!working)importFileEl.click();
});
importFileEl.addEventListener('change',()=>{
 const file=importFileEl.files?.[0];
 if(!file)return;
 handle(async()=>{
   const imported=CopyFreeBackup.importJSON(await file.text());
   // Validate gzip integrity before offering to overwrite an existing record.
   for(const page of imported.session.pages) {
     if(page.cssCompressed) {
       const styles=await CopyFreeCodec.unpack({cssCompressed:page.cssCompressed});
       CopyFreeBackup.validateStyles(styles);
       CopyFreeBackup.validateOriginalStyles(page.originalEvidence,styles);
     }
   }
   if(imported.sourceKey && imported.sourceKey!==sessionKey &&
      !confirm('备份来自另一个阅读记录。确认将其恢复到当前网站的记录吗？'))return;
   if(session.pages.length && !confirm('恢复将覆盖当前 '+session.pages.length+' 页记录。是否已备份且确认覆盖？'))return;
   await save(imported.session,{replace:true});seamPageEl.value=String(Math.max(2,session.pages.length));
   showEbookMetadata();updateUI();show('已恢复 '+session.pages.length+' 页（包含结构证据和人工修正）。','ok');
 }).finally(()=>{importFileEl.value='';});
});
blockPageEl.addEventListener('change',()=>{blockIndexEl.value='1';drawBlockEditor();});
blockIndexEl.addEventListener('change',drawBlockEditor);
blockPanel.addEventListener('toggle',()=>{if(blockPanel.open)drawBlockEditor();});
document.getElementById('collector-block-apply').addEventListener('click',()=>{
 const chosen=blockKindEl.value;
 handle(async()=>{
 const pageIndex=selectedBlockPage()-1,blockIndex=selectedBlockIndex()-1;
 const target=session.pages?.[pageIndex]?.blocks?.[blockIndex];
 if(!target)throw new Error('没有选择有效的文本块');
 if(chosen!=='auto'&&!['paragraph','quote','pre','omit-output'].includes(chosen)&&
   !/^heading-[1-6]$/.test(chosen))throw new Error('无效的结构类型');
 const pages=[...session.pages],blocks=[...pages[pageIndex].blocks];
 const result={...target};
 if(chosen==='auto'){
   if(!target.originalKind){show('此块没有人工修改记录，无需恢复。');return;}
   result.kind=target.originalKind;
   if(result.kind==='heading')result.level=target.originalLevel||1;
   else delete result.level;
   result.classification=target.originalClassification||null;
   delete result.originalKind;delete result.originalLevel;delete result.originalClassification;
 }else{
   if(!result.originalKind){
     result.originalKind=target.kind;
     if(target.kind==='heading')result.originalLevel=target.level||1;
     result.originalClassification=target.classification||null;
   }
   result.kind=chosen.startsWith('heading-')?'heading':chosen;
   if(result.kind==='heading')result.level=Number(chosen.slice(-1));
   else delete result.level;
   result.classification={method:'manual',confidence:'high',signals:['user-chosen-structure'],
     baselineFontSizePx:result.originalClassification?.baselineFontSizePx||null,score:null};
 }
 blocks[blockIndex]=result;pages[pageIndex]={...pages[pageIndex],blocks};
 const next={...session,version:4,pages};
 await save(next);
 show('结构修正已保存；原始文本、DOM 来源和采集时间不变。','ok');
 });
});
const diagnosticButton=document.getElementById('diagnose-page');
if(diagnosticButton) {
 const preview=document.getElementById('diagnostic-preview');
 const download=document.getElementById('diagnostic-download');
 diagnosticButton.addEventListener('click',()=>handle(async()=>{
   preview.value='';
   download.hidden=true;
   const result=await extractCurrent();
   const evidence=result.pageEvidence;
   const eventCounts={};
   const failureCodes=captureErrorCodes(result);
   const summary=result.captureSummary;
   const counts=result.audit?.counts;
   const safeLimits={};
   for(const name of ['elements','originalRows','characters','cssStyles','serializedCharacters',
     'attributesPerElement','attributeCharacters','originalRectsPerPage','depth','auditEvents']){
     const value=summary?.limits?.[name];
     if(Number.isSafeInteger(value)&&value>=0)safeLimits[name]=value;
   }
   for(const {code} of result.audit?.events||[])eventCounts[code]=(eventCounts[code]||0)+1;
   preview.value=JSON.stringify({format:'copyfree-visibility-diagnostic/v1',
     frameId:result.frameId??null,frameScope:'top-document',
     region:evidence?.region?{method:evidence.region.method,rects:evidence.region.rects}:null,
     viewport:evidence?.viewport??null,visibility:evidence?.visibility??null,
     blocks:evidence?.blockCount??0,aborted:result.truncated===true,eventCounts,
     failureCode:result.truncated?(captureFailures[failureCodes[0]]?.[0]||'CF-UNKNOWN'):null,
     failureReasons:failureCodes,
     capture:{elements:counts?.elements??null,originalRows:counts?.originalRows??null,
       cssStyles:counts?.cssStyles??null,textCharacters:evidence?.textLength??null,
       scannedCharacters:summary?.scannedCharacters??null,
       serializedCharacters:summary?.serializedCharacters??null,
       coverageChecked:summary?.coverageChecked??null,
       originalObservationAborted:summary?.originalObservationAborted??null,limits:safeLimits}},null,2);
   download.hidden=false;
   show('已生成脱敏诊断预览。','ok');
 }));
 download.addEventListener('click',()=>{
   if(!preview.value)return;
   const url=URL.createObjectURL(new Blob([preview.value],{type:'application/json;charset=utf-8'}));
   const link=document.createElement('a');
   link.href=url;
   link.download='CopyFree_Visibility_Diagnostic.json';
   document.body.appendChild(link);
   link.click();
   link.remove();
   setTimeout(()=>URL.revokeObjectURL(url),10000);
 });
}
// Separate machine-readable content audit, never make an EPUB validity claim
// based only on ZIP/XML parsing.
const auditButton=document.getElementById('collector-audit-report');
if(auditButton)auditButton.addEventListener('click',()=>handle(async()=>{
  if(!session.pages.length)return;
  const result=await rebuiltOutput();
  const options={title:session.epubMeta?.title||defaultBookTitle(session.title),
    author:session.epubMeta?.author||'',bookInfo:session.bookInfo||{}};
  const publication=CopyFreeEpub.build(result.blocks,options);
  const report={format:'copyfree-audit/v1',version:chrome.runtime?.getManifest?.()?.version||'',createdAt:new Date().toISOString(),
    scope:'Only manually captured visible DOM; not a guarantee of full source-book fidelity',
    pages:session.pages.map((p,i)=>({number:i+1,sourceUrl:p.sourceUrl,
      pageEvidence:p.pageEvidence,counts:p.audit?.counts||{},events:p.audit?.events||[],
      captureWarnings:p.reviewWarnings||[]})),
    seams:result.seams,reconstruction:result.rebuildDecisions,
    outputDecisions:result.auditEvents.filter(event=>event.code==='reading-output-excluded'||
      event.code==='reading-output-review'),
    outputWitnesses:result.blocks.map(block=>block.provenance.map(({page,witness})=>({page,witness}))),
    export:{chapters:publication.chapters,embeddedImages:publication.images,
      warnings:publication.warnings},unverified:['Logged-in real reading site','EPUBCheck official conformance']};
  const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='CopyFree_Audit_Report.json';document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
  show('已导出采集、跨页和 EPUB 导出审计报告。','ok');
}));
previewPanel.addEventListener('toggle',()=>{if(previewPanel.open)drawPreview();});
(async()=>{
 busy(true);
 try{activeTab=await findTab();await load();}
 catch(e){show(e?.message||T.noAccess,'error');}
 finally{busy(false);}
})();

function CopyFreeOpenMaintenance(){
 document.getElementById("maintenance").hidden=false;
}
