/* CopyFree v1.10 portable, inspectable session backup (no implicit import).
 * The browser remains the sole authority for the destination storage key.
 */
(function (root) {
  'use strict';
  const FORMAT='copyfree-session/v4';
  const MAX_PAGES=300,MAX_CHARS=400000,MAX_JSON=12*1024*1024;
  const marks=new Set(['strong','em','code','sub','sup','s','u','ruby','rt']);
  function plain(x) {return Boolean(x && typeof x==='object' && !Array.isArray(x));}
  function asText(value,max) {return typeof value==='string'?value.slice(0,max):'';}
  // Retain all non-executable source attributes; never silently abbreviate.
  function attrsOf(obj) {
    if(!plain(obj))return {};
    if(Object.keys(obj).length>100)throw new Error('DOM 属性数量超过安全限制');
    const attrs={};
    for(const [key,value] of Object.entries(obj)) {
      if(typeof key!=='string'||key.length>160||!/^[\w:.-]+$/.test(key)||
        /^on/i.test(key)||['value','srcdoc','nonce','integrity'].includes(key))continue;
      if(typeof value!=='string'||value.length>2048)throw new Error('DOM 属性过长或格式无效');
      attrs[key]=value;
    }
    return attrs;
  }
  function sourceOf(obj) {
    if(!plain(obj))return null;
    const ancestors=Array.isArray(obj.ancestors)?obj.ancestors.filter(plain).slice(0,20).map(x=>({
      tag:asText(x.tag,32),id:asText(x.id,120),classes:asText(x.classes,160),
      role:asText(x.role,60),chapterId:asText(x.chapterId,120),
      ...(typeof x.path==='string'?{path:asText(x.path,1250)}:{}),
      ...(plain(x.attrs)?{attrs:attrsOf(x.attrs)}:{}),
      ...(Number.isInteger(x.styleId)&&x.styleId>=0&&x.styleId<360?{styleId:x.styleId}:{}),
      ...(plain(x.visual)?{visual:styleOf(x.visual)}:{}),
      ...(Array.isArray(x.rects)?{rects:rectsOf(x.rects)}:{}),
      ...(x.shadowHost===true?{shadowHost:true}:{})})):[];
    return {tag:asText(obj.tag,32),classes:asText(obj.classes,160),path:asText(obj.path,1250),
      ancestors,
      attrs:attrsOf(obj.attrs),paragraphId:asText(obj.paragraphId,150)||null,
      chapterId:asText(obj.chapterId,150)||null,
      ...(Number.isInteger(obj.headingLevel)&&obj.headingLevel>=1&&obj.headingLevel<=6?
        {headingLevel:obj.headingLevel}:{})};
  }
  const cssStringFields=new Set(['fontStyle','fontFamily','lineHeight','textAlign','color',
    'backgroundColor','textIndent','letterSpacing','marginTop','marginBottom',
    'textDecoration','whiteSpace','writingMode','display',
    'fontVariant','verticalAlign','textTransform','direction','transform']);
  const cssNumberFields=new Set(['fontSizePx','fontWeight','lineHeightPx','textIndentPx',
    'marginTopPx','marginBottomPx','letterSpacingPx']);
  function styleOf(input) {
    if(!plain(input))return {};
    const result={};
    for(const [key,value] of Object.entries(input)){
      if(cssStringFields.has(key)&&typeof value==='string')result[key]=value.slice(0,180);
      else if(cssNumberFields.has(key)&&typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<100000)
        result[key]=value;
    }
    return result;
  }
  // Match the capture serializer: the root is at depth zero.
  const MAX_DOM_DEPTH=90;
  function treeOf(value, limits={nodes:0}, depth=0) {
    if(depth>MAX_DOM_DEPTH)throw new Error('DOM 结构深度超过限制（最大 90 层）');
    if(!plain(value))throw new Error('DOM 结构节点无效');
    if(++limits.nodes>3500)throw new Error('DOM 结构节点超过限制');
    if(value.type==='text'||value.type==='generated') {
      if(typeof value.text!=='string'||value.text.length>160000)throw new Error('DOM 文本无效');
      const n={type:value.type,text:value.text};
      if(value.type==='text'&&Number.isSafeInteger(value.composedIndex)&&value.composedIndex>=0)
        n.composedIndex=value.composedIndex;
      if(value.type==='generated')n.source=asText(value.source,25);
      if(value.clippedBefore===true)n.clippedBefore=true;
      if(value.clippedAfter===true)n.clippedAfter=true;
      if(Array.isArray(value.rects))n.rects=rectsOf(value.rects);
      if(plain(value.visibility)&&['visible','uncertain'].includes(value.visibility.state)) {
        const evidence=value.visibility;
        n.visibility={state:evidence.state,clipped:evidence.clipped===true,
          occluded:evidence.occluded===true,clipRect:rectsOf([evidence.clipRect])[0]};
      }
      return n;
    }
    if(value.type!=='element'||typeof value.tag!=='string'||!/^[-a-z0-9]+$/.test(value.tag)||
      ['script','style','iframe','object','embed','form','input','textarea'].includes(value.tag))
      throw new Error('DOM 元素类型不合法');
    const children=Array.isArray(value.children)?value.children:[];
    if(children.length>3500)throw new Error('DOM 子节点数量异常');
    const n={type:'element',tag:asText(value.tag,64),attrs:attrsOf(value.attrs),
      styleId:Number.isInteger(value.styleId)&&value.styleId>=0&&value.styleId<360?value.styleId:null,
      visual:styleOf(value.visual),path:asText(value.path,1250),rects:rectsOf(value.rects),
      children:children.map(child=>treeOf(child,limits,depth+1))};
    if(value.shadowMode==='open')n.shadowMode='open';
    if(plain(value.pseudoMarker))n.pseudoMarker={content:asText(value.pseudoMarker.content,500),
      fontSize:asText(value.pseudoMarker.fontSize,80),color:asText(value.pseudoMarker.color,80),
      ...(Number.isInteger(value.pseudoMarker.styleId)?{styleId:value.pseudoMarker.styleId}:{})};
    for(const name of ['pseudoBefore','pseudoAfter'])if(plain(value[name])) {
      const pseudo=value[name];
      if(typeof pseudo.text==='string'&&pseudo.text.length>2000)throw new Error('伪元素文字过长');
      n[name]={position:asText(pseudo.position,12),raw:asText(pseudo.raw,2000),
        ...(Number.isInteger(pseudo.styleId)&&pseudo.styleId>=0&&pseudo.styleId<360?{styleId:pseudo.styleId}:{}),
        ...(typeof pseudo.text==='string'?{text:pseudo.text}:{}),rendered:pseudo.rendered===true};
    }
    if(plain(value.media)) {
      const media=value.media;
      n.media={kind:asText(media.kind,12),src:asText(media.src,2048),alt:asText(media.alt,2000),
        width:Number.isFinite(media.width)?media.width:0,height:Number.isFinite(media.height)?media.height:0,encoded:null};
      if(media.encoded!=null) {
        if(!plain(media.encoded)||media.encoded.mime!=='image/png'||
          typeof media.encoded.base64!=='string'||media.encoded.base64.length>1800000||
          !/^[A-Za-z0-9+/]*={0,2}$/.test(media.encoded.base64))throw new Error('图片资源编码无效');
        n.media.encoded={mime:'image/png',base64:media.encoded.base64};
      }
    }
    return n;
  }
  function rectsOf(value) {
    if(!Array.isArray(value))return [];
    if(value.length>25)throw new Error('几何矩形数量过多');
    return value.map(r=>{
      if(!Array.isArray(r)||r.length!==4||r.some(v=>!Number.isFinite(v)||Math.abs(v)>1000000))
        throw new Error('几何矩形无效');
      return [...r];
    });
  }
  function stylesOf(value) {
    if(value==null)return [];
    if(!Array.isArray(value)||value.length>360)throw new Error('CSS 样式字典过大');
    return value.map(style=>{
      if(!plain(style)||Object.keys(style).length>750)throw new Error('CSS 属性集无效');
      const out={};
      for(const [k,v] of Object.entries(style)){
        if(!/^(?:--?[\w-]+|[a-zA-Z][\w-]*)$/.test(k)||k.length>150||typeof v!=='string'||v.length>1800)
          throw new Error('CSS 属性值无效');
        out[k]=v;
      }
      return out;
    });
  }
  function auditOf(value) {
    if(!plain(value))return null;
    const events=Array.isArray(value.events)?value.events:[];
    if(events.length>150)throw new Error('审计事件数量过多');
    const counts={};
    for(const [k,v] of Object.entries(plain(value.counts)?value.counts:{})) {
      if(k.length>80||!Number.isSafeInteger(v)||v<0)throw new Error('审计计数无效');
      counts[k]=v;
    }
    return {events:events.map(e=>({code:asText(e?.code,100),path:asText(e?.path,400),
      detail:asText(e?.detail,240),severity:asText(e?.severity,20)})),counts};
  }
  function blockOf(b) {
    if(!plain(b)||typeof b.text!=='string'||b.text.length>MAX_CHARS)throw new Error('备份包含无效正文块');
    const block={kind:asText(b.kind,32)||'paragraph',text:b.text,
      startsMidParagraph:typeof b.startsMidParagraph==='boolean'?b.startsMidParagraph:null,
      endsMidParagraph:typeof b.endsMidParagraph==='boolean'?b.endsMidParagraph:null};
    if(typeof b.rawText==='string') {
      if(b.rawText.length>MAX_CHARS)throw new Error('备份原始文字块过长');
      block.rawText=b.rawText;
    }
    if(typeof b.originalKind==='string')block.originalKind=asText(b.originalKind,32);
    if(Number.isInteger(b.originalLevel)&&b.originalLevel>=1&&b.originalLevel<=6)
      block.originalLevel=b.originalLevel;
    if(plain(b.originalClassification)){
      const c=b.originalClassification;
      block.originalClassification={method:asText(c.method,60),confidence:asText(c.confidence,30),
        signals:Array.isArray(c.signals)?c.signals.filter(x=>typeof x==='string').slice(0,16).map(x=>x.slice(0,90)):[],
        score:Number.isFinite(c.score)?c.score:null,
        baselineFontSizePx:Number.isFinite(c.baselineFontSizePx)?c.baselineFontSizePx:null};
    }
    if(b.source)block.source=sourceOf(b.source);
    if(b.contentTree)block.contentTree=treeOf(b.contentTree);
    if(plain(b.typography))block.typography={container:styleOf(b.typography.container),
      dominant:styleOf(b.typography.dominant)};
    if(plain(b.geometry)) {
      block.geometry={};
      if(Array.isArray(b.geometry.rects))block.geometry.rects=rectsOf(b.geometry.rects);
      for(const name of ['x','y','width','height'])if(typeof b.geometry[name]==='number'&&
        Number.isFinite(b.geometry[name])&&Math.abs(b.geometry[name])<100000)
        block.geometry[name]=b.geometry[name];
    }
    if(plain(b.classification)){
      const c=b.classification;
      block.classification={method:asText(c.method,60),confidence:asText(c.confidence,30),
        signals:Array.isArray(c.signals)?c.signals.filter(x=>typeof x==='string').slice(0,16).map(x=>x.slice(0,90)):[],
        score:Number.isFinite(c.score)?c.score:null,
        baselineFontSizePx:Number.isFinite(c.baselineFontSizePx)?c.baselineFontSizePx:null};
    }
    if(Number.isInteger(b.level)&&b.level>=1&&b.level<=6)block.level=b.level;
    if(b.listType==='ol'||b.listType==='ul')block.listType=b.listType;
    if(typeof b.listGroup==='string')block.listGroup=b.listGroup.slice(0,800);
    if(Array.isArray(b.inline)) {
      if(b.inline.length>10000)throw new Error('备份行内标记数量异常');
      const runs=b.inline.map(run=>{
        if(!plain(run)||typeof run.text!=='string'||!Array.isArray(run.marks)||
          run.marks.length>10||run.marks.some(mark=>!marks.has(mark))) {
          throw new Error('备份行内格式不合法');
        }
        const sizeEm=Number(run.sizeEm);
        return {text:run.text,marks:[...run.marks],
          ...(Number.isFinite(sizeEm)&&sizeEm>=.5&&sizeEm<=2.5?{sizeEm}:{})};
      });
      if(runs.map(r=>r.text).join('')!==b.text)throw new Error('备份行内格式与正文不一致');
      block.inline=runs;
    }
    return block;
  }
  function pageOf(p) {
    if(!plain(p)||typeof p.text!=='string')throw new Error('备份包含无效页面');
    if(p.text.length>MAX_CHARS)throw new Error('备份页面超长');
    if(p.blocks!=null && (!Array.isArray(p.blocks)||p.blocks.length>20000))throw new Error('备份正文块列表无效');
    const page={title:asText(p.title,300),text:p.text,blocks:(p.blocks||[]).map(blockOf),
      capturedAt:Number.isFinite(p.capturedAt)?p.capturedAt:Date.now(),
      frontMatter:null};
    if(plain(p.frontMatter)) {
      page.frontMatter={};
      for(const field of ['title','subtitle','author','translator','publisher','copyright']) {
        if(typeof p.frontMatter[field]==='string')page.frontMatter[field]=p.frontMatter[field].slice(0,1600);
      }
    }
    if(p.joinPrevious==='join'||p.joinPrevious==='paragraph'||p.joinPrevious==='auto')page.joinPrevious=p.joinPrevious;
    if(plain(p.pageEvidence)) {
      page.pageEvidence={extractor:asText(p.pageEvidence.extractor,60),
        reader:p.pageEvidence.reader===true,hasCurrentPage:p.pageEvidence.hasCurrentPage===true,
        pageNumber:Number.isSafeInteger(p.pageEvidence.pageNumber)?p.pageEvidence.pageNumber:null,
        attributes:attrsOf(p.pageEvidence.attributes),
        currentPagePath:asText(p.pageEvidence.currentPagePath,800)||null,
        fingerprint:asText(p.pageEvidence.fingerprint,16),
        blockCount:Number(p.pageEvidence.blockCount)||0,
        textLength:Number(p.pageEvidence.textLength)||0,
        inferredHeadings:Number(p.pageEvidence.inferredHeadings)||0,
        unsupportedMedia:Number(p.pageEvidence.unsupportedMedia)||0};
      if(plain(p.pageEvidence.region)) {
        const region=p.pageEvidence.region;
        page.pageEvidence.region={method:asText(region.method,40),path:asText(region.path,1250),
          rects:rectsOf(region.rects)};
      }
      if(plain(p.pageEvidence.visibility)) {
        const visibility=p.pageEvidence.visibility;
        page.pageEvidence.visibility={};
        for(const key of ['visible','excluded','uncertain','clipped','occluded','hidden']) {
          if(Number.isSafeInteger(visibility[key])&&visibility[key]>=0)
            page.pageEvidence.visibility[key]=visibility[key];
        }
      }
      if(plain(p.pageEvidence.viewport)){
        page.pageEvidence.viewport={};
        for(const name of ['width','height','devicePixelRatio'])if(Number.isFinite(p.pageEvidence.viewport[name]))
          page.pageEvidence.viewport[name]=p.pageEvidence.viewport[name];
      }
    }
    if(p.styles!=null)page.styles=stylesOf(p.styles);
    if(p.cssCompressed!=null){
      const entry=p.cssCompressed;
      if(!plain(entry)||entry.encoding!=='gzip+base64'||!Number.isSafeInteger(entry.rawBytes)||
        entry.rawBytes<0||entry.rawBytes>10000000||typeof entry.data!=='string'||
        entry.data.length>4000000||!/^[A-Za-z0-9+/]*={0,2}$/.test(entry.data))
        throw new Error('压缩 CSS 证据格式无效');
      page.cssCompressed={encoding:entry.encoding,rawBytes:entry.rawBytes,data:entry.data};
    }
    if(p.audit!=null)page.audit=auditOf(p.audit);
    if(typeof p.sourceUrl==='string')page.sourceUrl=asText(p.sourceUrl,2000);
    if(Number.isInteger(p.frameId))page.frameId=p.frameId;
    if(Array.isArray(p.reviewWarnings))page.reviewWarnings=p.reviewWarnings.filter(x=>typeof x==='string').slice(0,20);
    return page;
  }
  function validateSession(data) {
    if(!plain(data)||!Array.isArray(data.pages)||data.pages.length>MAX_PAGES)throw new Error('备份页面数量无效');
    if(data.pages.some(p=>!p||typeof p.text!=='string'))throw new Error('备份正文缺失');
    const size=data.pages.reduce((n,p)=>n+p.text.length,0);
    if(size>MAX_CHARS)throw new Error('备份超过本地记录容量限制');
    const pages=data.pages.map(pageOf);
    const result={version:4,title:asText(data.title,300),pages,
      createdAt:Number.isFinite(data.createdAt)?data.createdAt:Date.now()};
    if(plain(data.bookInfo)) {
      result.bookInfo={};
      for(const field of ['title','subtitle','author','translator','publisher','copyright']) {
        if(typeof data.bookInfo[field]==='string')result.bookInfo[field]=data.bookInfo[field].slice(0,1600);
      }
    }
    if(plain(data.epubMeta))result.epubMeta={title:asText(data.epubMeta.title,200),
      author:asText(data.epubMeta.author,160)};
    if(JSON.stringify(result).length>7*1024*1024)throw new Error('结构证据达到本地安全容量上限，请先备份并分卷记录');
    return result;
  }
  function exportJSON(session,sourceKey) {
    const safe=validateSession(session);
    return JSON.stringify({format:FORMAT,exportedAt:new Date().toISOString(),
      sourceKey:asText(sourceKey,2000),session:safe},null,2);
  }
  function importJSON(text) {
    if(typeof text!=='string'||text.length>MAX_JSON)throw new Error('备份文件过大或格式错误');
    let input;
    try{input=JSON.parse(text);}catch(_){throw new Error('备份不是有效 JSON');}
    if(!plain(input)||![FORMAT,'copyfree-session/v3','copyfree-session/v2'].includes(input.format))
      throw new Error('备份格式不是 CopyFree v1.8/v1.9/v1.10');
    return {sourceKey:asText(input.sourceKey,2000),session:validateSession(input.session)};
  }
  const api=Object.freeze({FORMAT,validateSession,exportJSON,importJSON,validateStyles:stylesOf});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.CopyFreeBackup=api;
})(typeof globalThis==='object'?globalThis:this);
