/* CopyFree 1.10: bounded, self-contained, passive, rendered-document evidence collector.
 * Executed with chrome.scripting.executeScript({func: captureStructuredPage}).
 * It does not navigate, fetch, enumerate hidden book pages or defeat access controls.
 * Its contract is evidence completeness for the SELECTED, VISIBLE reading subtree,
 * never completeness of a publisher's source book.
 */
'use strict';
function captureStructuredPage(mode) {
  const MAX_NODES = 3500, MAX_TEXT = 160000, MAX_CSS_CATALOG = 360,
    MAX_CAPTURE_BYTES = 2800000, MAX_IMAGES = 6, MAX_IMAGE_BYTES = 1200000,
    MAX_ORIGINAL_RECTS = 65536; // Page-wide bound on rectangle allocations before serialization.
  const reader = /(^|\.)(read|reader)\.douban\.com$/i.test(location.hostname);
  let activePage = null;
  const W = document.documentElement.clientWidth || innerWidth;
  const H = document.documentElement.clientHeight || innerHeight;
  const audit = {events: [], counts: {elements:0,textNodes:0,blocks:0,cssStyles:0,
    cssProperties:0,imagesEmbedded:0,imagesUnembedded:0,pseudoText:0,shadowRoots:0,
    unsupported:0,excluded:0}};
  let exceeded = false, scanned = 0, imageBytes = 0, imageCount = 0;
  const failures=new Set();
  function warn(code, path, detail, severity='review') {
    if(severity==='error')failures.add(code);
    if (audit.events.length < 150) audit.events.push({code,path:String(path||'').slice(0,400),
      detail:String(detail||'').slice(0,240),severity});
    else { exceeded = true; failures.add('audit-event-limit'); }
  }
  const tag = el => (el?.localName || '').toLowerCase();
  const round = value => Math.round(Number(value)*10)/10;
  function domParent(node) {
    const p=node?.parentNode;
    return p?.nodeType===11 && p.host ? p.host : (p?.nodeType===1 ? p : null);
  }
  function pathFor(node) {
    const sections=[];
    for(let el=node?.nodeType===1?node:domParent(node), depth=0;el&&depth++<22;el=domParent(el)) {
      let nth=1;
      for(let prev=el.previousElementSibling;prev;prev=prev.previousElementSibling)
        if(tag(prev)===tag(el))nth++;
      sections.unshift(tag(el)+':nth-of-type('+nth+')'+(el.id?'#'+String(el.id).slice(0,50):''));
      if(el===activePage||el===document.body)break;
    }
    return sections.join(' > ').slice(0,1250);
  }
  function rectsOf(el, max=22) {
    const list = [];
    try {
      for(const r of el.getClientRects()) {
        if(list.length >= max) {warn('geometry-rect-limit',pathFor(el),'More than '+max+' client rects');break;}
        list.push([round(r.left),round(r.top),round(r.width),round(r.height)]);
      }
    } catch(e){warn('geometry-unavailable',pathFor(el),e?.name||'Range error');}
    return list;
  }
  const cssCache=new WeakMap(), styleIds=new Map(), styles=[];
  const shadowSeen=new WeakSet();
  function registerResolvedCSS(style,path){
    const computed={};
    for(let i=0;i<style.length;i++) {
      const property=style.item(i),value=style.getPropertyValue(property);
      if(!property)continue;
      if(value.length>1800){warn('css-property-size',path,property+' exceeded 1800 characters','error');exceeded=true;continue;}
      computed[property]=value;
    }
    const fingerprint=JSON.stringify(computed);
    let id=styleIds.get(fingerprint);
    if(id===undefined){
      if(styles.length>=MAX_CSS_CATALOG){warn('css-catalog-limit',path,'CSS catalog exhausted','error');exceeded=true;id=0;}
      else {id=styles.length;styles.push(computed);styleIds.set(fingerprint,id);
        audit.counts.cssProperties+=Object.keys(computed).length;}
    }
    return id;
  }
  function styleOf(el){
    if(!el||el.nodeType!==1)return null;
    let cached=cssCache.get(el);
    if(cached)return cached;
    const style=getComputedStyle(el);
    const id=registerResolvedCSS(style,pathFor(el));
    cached={id,style};cssCache.set(el,cached);
    return cached;
  }
  function visual(el) {
    if(!el||el.nodeType!==1)return {};
    const st=cssCache.get(el)?.style||getComputedStyle(el);
    return {fontSizePx:parseFloat(st.fontSize)||null,fontWeight:parseFloat(st.fontWeight)||
      (st.fontWeight==='bold'?700:400),fontStyle:st.fontStyle,fontFamily:st.fontFamily,
      color:st.color,backgroundColor:st.backgroundColor,textDecoration:st.textDecorationLine,
      lineHeight:st.lineHeight,textAlign:st.textAlign,textIndent:st.textIndent,
      letterSpacing:st.letterSpacing,whiteSpace:st.whiteSpace,display:st.display,
      marginTop:st.marginTop,marginBottom:st.marginBottom,direction:st.direction,
      writingMode:st.writingMode,verticalAlign:st.verticalAlign};
  }
  const layoutParent=node=>node?.assignedSlot||domParent(node);
  const visibility={visible:0,excluded:0,uncertain:0,clipped:0,occluded:0,hidden:0};
  function hidden(el) {
    for(let node=el;node;node=layoutParent(node)) {
      const st=getComputedStyle(node);
      if(st.display==='none'||st.contentVisibility==='hidden'||Number(st.opacity)===0)return true;
    }
    return false;
  }
  function intersect(rect) {
    return rect.width>0&&rect.height>0&&rect.right>0&&rect.bottom>0&&rect.left<W&&rect.top<H;
  }
  function onScreen(el) {
    if(!el||!el.isConnected||hidden(el))return false;
    // Eligibility checks must not spend the reading region's evidence budget.
    const style=getComputedStyle(el);
    if(style.display==='contents')return true;
    const r=el.getBoundingClientRect();
    // Zero-size layout wrappers can still contain positioned visible children.
    if((!r.width||!r.height)&&style?.overflowX==='visible'&&style.overflowY==='visible')return true;
    return intersect(r);
  }
  const banned = new Set(['script','style','noscript','template','button','input','textarea','select',
    'option','form','nav','aside','iframe','video','audio','object','embed','portal']);
  function decorative(el) {
    if(banned.has(tag(el)))return true;
    if(el.getAttribute('role')==='navigation'||el.getAttribute('role')==='button')return true;
    const className=String(el.getAttribute('class')||'');
    return /(?:^|[\s_-])(?:toolbar|sidebar|pagination|page-number|reader-controls|reading-tools|captcha|verify)(?:$|[\s_-])/i.test(className);
  }
  const composedIndices=new WeakMap();
  function indexChildren(children) {
    children.forEach((child,index)=>{
      if(child.nodeType===3)composedIndices.set(child,index);
    });
    return children;
  }
  function childrenOf(el) {
    if(el.shadowRoot) {
      if(!shadowSeen.has(el.shadowRoot)){shadowSeen.add(el.shadowRoot);audit.counts.shadowRoots++;}
      return indexChildren(Array.from(el.shadowRoot.childNodes));
    }
    if(tag(el)==='slot') {
      try {const assigned=el.assignedNodes({flatten:true});if(assigned.length)return indexChildren(assigned);}
      catch(e){warn('slot-assignment',pathFor(el),e.message);}
    }
    return indexChildren(Array.from(el.childNodes||[]));
  }
  const clippingValues=new Set(['hidden','scroll','auto','clip']);
  function layoutFor(node) {
    const ancestors=new Set();
    const clip={left:0,top:0,right:W,bottom:H};
    let complex=false;
    for(let el=layoutParent(node);el;el=layoutParent(el)) {
      ancestors.add(el);
      const st=getComputedStyle(el);
      const clipX=clippingValues.has(st.overflowX),clipY=clippingValues.has(st.overflowY);
      complex ||= st.clipPath!=='none'||st.maskImage!=='none'||
        (st.transform!=='none'&&!/^matrix\([^,]+, 0, 0, [^,]+, [^,]+, [^,]+\)$/.test(st.transform));
      if((!clipX&&!clipY)||st.display==='contents'||el===document.documentElement)continue;
      const r=el.getBoundingClientRect();
      const sx=el.offsetWidth?r.width/el.offsetWidth:1,sy=el.offsetHeight?r.height/el.offsetHeight:1;
      const left=r.left+el.clientLeft*sx,top=r.top+el.clientTop*sy;
      if(clipX){clip.left=Math.max(clip.left,left);clip.right=Math.min(clip.right,left+el.clientWidth*sx);}
      if(clipY){clip.top=Math.max(clip.top,top);clip.bottom=Math.min(clip.bottom,top+el.clientHeight*sy);}
    }
    return {ancestors,clip,complex};
  }
  function opaqueCover(el,rect) {
    const style=getComputedStyle(el),r=el.getBoundingClientRect();
    if(!['fixed','absolute'].includes(style.position)||
       !/^rgb\(\d+, \d+, \d+\)$/.test(style.backgroundColor)||style.borderRadius!=='0px'||
       r.left>rect.left||r.right<rect.right||r.top>rect.top||r.bottom<rect.bottom)return false;
    const {clip,complex}=layoutFor(el);
    if(complex||clip.left>rect.left||clip.right<rect.right||
       clip.top>rect.top||clip.bottom<rect.bottom)return false;
    for(let ancestor=el;ancestor;ancestor=layoutParent(ancestor)) {
      const st=getComputedStyle(ancestor);
      if(Number(st.opacity)!==1||st.transform!=='none'||st.filter!=='none'||st.clipPath!=='none'||
         st.maskImage!=='none'||st.mixBlendMode!=='normal'||st.backgroundClip!=='border-box')return false;
      if(st.borderRadius!=='0px'&&(clippingValues.has(st.overflowX)||clippingValues.has(st.overflowY)))return false;
    }
    return true;
  }
  function visibilityOf(rect,layout,whole) {
    const {clip,ancestors,complex}=layout;
    if(!rect.width||!rect.height)return 'clipped';
    const x=(rect.left+rect.right)/2,y=(rect.top+rect.bottom)/2;
    if(x<clip.left||x>=clip.right||y<clip.top||y>=clip.bottom)return 'clipped';
    if(whole&&(rect.left<clip.left||rect.right>clip.right||rect.top<clip.top||rect.bottom>clip.bottom))
      return 'partial';
    const hits=[.1,.5,.9].map(f=>document.elementFromPoint(rect.left+rect.width*f,y));
    if(!complex&&hits[0]&&hits.every(el=>el===hits[0])&&!ancestors.has(hits[0])&&opaqueCover(hits[0],rect))
      return 'occluded';
    return complex||hits.some(el=>!ancestors.has(el))?'uncertain':'visible';
  }
  // Host geometry is available in top-document coordinates. It does not
  // establish the visibility of text inside the embedded browsing context.
  function auditFrame(el) {
    if(!onScreen(el)||getComputedStyle(el).visibility!=='visible')return;
    const layout=layoutFor(el), rect=el.getBoundingClientRect();
    const {clip}=layout;
    const left=Math.max(rect.left,clip.left), top=Math.max(rect.top,clip.top);
    const right=Math.min(rect.right,clip.right), bottom=Math.min(rect.bottom,clip.bottom);
    const width=right-left,height=bottom-top;
    const transformed=layout.complex||getComputedStyle(el).transform!=='none';
    let status='exposure-uncertain';
    if(!transformed) {
      if(width<=0||height<=0)status='clipped';
      else if(visibilityOf(rect,{...layout,ancestors:new Set([...layout.ancestors,el])},true)==='occluded')
        status='occluded';
      else if(width<rect.width||height<rect.height)status='partially-clipped';
    }
    const access=el.contentDocument?'same-origin-document':'document-unavailable';
    warn('iframe-not-captured',pathFor(el),access+'; '+status+
      '; host intersection '+[left,top,Math.max(0,width),Math.max(0,height)].map(round).join(','));
    audit.counts.unsupported++;
  }
  const range=document.createRange();
  const capturedTextNodes=new WeakSet();
  const textObservations=new WeakMap();
  function visibleText(node) {
    if(!textObservations.has(node))textObservations.set(node,measureText(node));
    return textObservations.get(node);
  }
  function measureText(node) {
    const source=node.nodeValue||'';
    if(!source)return {text:'',before:false,after:false,rects:[]};
    const parent=layoutParent(node);
    if(!parent||hidden(parent)||getComputedStyle(parent).visibility!=='visible') {
      visibility.excluded++;
      visibility.hidden++;
      return {text:'',before:Boolean(source.trim()),after:false,rects:[]};
    }
    range.selectNodeContents(node);
    const rectangles=[...range.getClientRects()];
    const rects=rectangles.slice(0,22).map(r=>[round(r.left),round(r.top),round(r.width),round(r.height)]);
    if(!rectangles.some(intersect)) {
      visibility.excluded++;
      visibility.clipped++;
      return {text:'',before:Boolean(source.trim()),after:false,rects};
    }
    const layout=layoutFor(node);
    let uncertain=false,clipped=false,occluded=false;
    const states=rectangles.map(r=>visibilityOf(r,layout,true));
    function note() {
      if(uncertain&&visibility.uncertain++<12)warn('visibility-occlusion-uncertain',pathFor(node),
        'Hit testing or complex layout cannot prove paint visibility');
    }
    if(states.every(state=>state==='visible')) {
      visibility.visible++;
      scanned+=source.length;
      if(scanned>MAX_TEXT){exceeded=true;warn('visible-text-limit',pathFor(parent),'Exceeded character budget','error');}
      return {text:source,before:false,after:false,rects,ranges:[[0,source.length]]};
    }
    let text='',pendingSpace='',before=false,after=false,seen=false;
    const ranges=[];
    function retain(start,end) {
      const last=ranges.at(-1);
      if(last&&last[1]===start)last[1]=end;
      else ranges.push([start,end]);
    }
    for(let i=0;i<source.length;) {
      const code=source.codePointAt(i),len=code>0xffff?2:1;
      if(++scanned>MAX_TEXT){exceeded=true;warn('visible-text-limit',pathFor(parent),'Exceeded character budget','error');break;}
      range.setStart(node,i);range.setEnd(node,i+len);
      const glyphRects=[...range.getClientRects()];
      const ch=source.slice(i,i+len);
      // A wrap can collapse the separator's rectangle even when both words are visible.
      if(!ch.trim()&&glyphRects.every(r=>!r.width||!r.height)) {
        if(seen)pendingSpace+=ch;
        i+=len;
        continue;
      }
      const positions=glyphRects.map(r=>visibilityOf(r,layout,false));
      const yes=positions.some(state=>state==='visible'||state==='uncertain');
      uncertain ||= positions.includes('uncertain');
      clipped ||= positions.includes('clipped');
      occluded ||= positions.includes('occluded');
      if(yes){retain(i-pendingSpace.length,i+len);text+=pendingSpace+ch;pendingSpace='';seen=true;}
      else {
        pendingSpace='';
        if(ch.trim()){if(seen)after=true;else before=true;}
      }
      i+=len;
    }
    if(!uncertain)visibility[text?'visible':'excluded']++;
    if(clipped)visibility.clipped++;
    if(occluded&&visibility.occluded++<12)
      warn('visibility-opaque-cover',pathFor(node),'Sampled glyph rectangles inside simple opaque overlay');
    note();
    const {clip}=layout;
    const visibilityEvidence=clipped||occluded||uncertain?{
      state:uncertain?'uncertain':'visible',clipped,occluded,
      clipRect:[round(clip.left),round(clip.top),round(Math.max(0,clip.right-clip.left)),
        round(Math.max(0,clip.bottom-clip.top))]
    }:null;
    return {text,before,after,rects,visibilityEvidence,ranges};
  }
  function attrsOf(el) {
    const attrs={};
    for(const item of Array.from(el.attributes||[])) {
      // Never serialize executable handlers or input-related state.
      if(/^on/i.test(item.name)||['value','nonce','integrity','srcdoc','autofocus'].includes(item.name))continue;
      if(item.value.length>4096){exceeded=true;warn('attribute-size',pathFor(el),item.name+' exceeded 4096 characters','error');continue;}
      attrs[item.name]=item.value;
    }
    return attrs;
  }
  function simplePseudoContent(el,position) {
    let st;
    try{st=getComputedStyle(el,'::'+position);}catch(_){return null;}
    if(!st||!st.content||['none','normal','-moz-alt-content'].includes(st.content))return null;
    if(st.display==='none'||st.visibility!=='visible'||Number(st.opacity)===0) {
      warn('css-generated-text-hidden',pathFor(el),position);
      return null;
    }
    const raw=st.content;
    if(raw.length>2000){
      exceeded=true;
      warn('pseudo-content-limit',pathFor(el),position,'error');
      return null;
    }
    const styleId=registerResolvedCSS(st,pathFor(el)+'::'+position);
    // Slash separates accessibility alternatives from visual content.
    // Split only outside quoted strings and require a purely textual prefix.
    const strings=/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g;
    const syntax=raw.replace(strings,token=>' '.repeat(token.length));
    const slash=syntax.indexOf('/');
    const visualContent=slash<0?raw:raw.slice(0,slash);
    const tokens=[...visualContent.matchAll(strings)];
    if(!tokens.length||(slash<0?syntax:syntax.slice(0,slash)).trim()) {
      warn('pseudo-unresolved',pathFor(el),position+': '+raw);audit.counts.unsupported++;
      return {position,raw,rendered:false,styleId};
    }
    const decode=token=>token.slice(1,-1).replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/g,(_,hex,character)=>{
      if(hex){const n=parseInt(hex,16);return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';}
      return character||'';
    });
    const text=tokens.map(x=>decode(x[0])).join('');
    if(text.length>2000){exceeded=true;warn('pseudo-text-limit',pathFor(el),position,'error');return null;}
    if(text) audit.counts.pseudoText++;
    warn('css-generated-text-review',pathFor(el),position+': '+text.slice(0,100));
    return {position,raw,text,rendered:true,styleId};
  }
  function mediaFor(el,kind) {
    const info={kind,src:tag(el)==='img'?(el.currentSrc||el.src||''):null,
      alt:el.getAttribute('alt')||'',width:el.naturalWidth||el.width||0,
      height:el.naturalHeight||el.height||0,encoded:null};
    if(imageCount>=MAX_IMAGES){warn('image-count-limit',pathFor(el),'Too many images to embed');audit.counts.imagesUnembedded++;return info;}
    if(kind!=='img'&&kind!=='canvas') {
      warn('visual-resource-unembedded',pathFor(el),kind+' cannot be embedded');
      audit.counts.imagesUnembedded++;return info;
    }
    try {
      const canvas = kind==='canvas' ? el : document.createElement('canvas');
      if(kind==='img') {
        if(!el.complete||!el.naturalWidth||!el.naturalHeight)throw new Error('Image not loaded');
        const bound=1600,ratio=Math.min(1,bound/Math.max(el.naturalWidth,el.naturalHeight));
        if(ratio<1)warn('image-resampled',pathFor(el),'Image was resized to fit 1600px cap');
        canvas.width=Math.max(1,Math.floor(el.naturalWidth*ratio));
        canvas.height=Math.max(1,Math.floor(el.naturalHeight*ratio));
        canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height);
      }
      const url=canvas.toDataURL('image/png');
      const base64=url.startsWith('data:image/png;base64,')?url.slice(22):null;
      const bytes=base64?Math.floor(base64.length*3/4):0;
      if(!base64||bytes>MAX_IMAGE_BYTES||imageBytes+bytes>MAX_IMAGE_BYTES){
        warn('image-byte-limit',pathFor(el),'Resource not embedded due to size cap');
        audit.counts.imagesUnembedded++;return info;
      }
      info.encoded={mime:'image/png',base64};
      imageBytes+=bytes;imageCount++;audit.counts.imagesEmbedded++;
    }catch(e){
      warn('image-not-origin-clean',pathFor(el),e?.message||'Cannot read rendered pixels');
      audit.counts.imagesUnembedded++;
    }
    return info;
  }
  function serialize(node,depth=0) {
    if(depth>90){exceeded=true;warn('dom-depth-limit',pathFor(node),'90 levels exceeded','error');return null;}
    if(node.nodeType===3) {
      const t=visibleText(node);
      if(!t.text)return null;
      capturedTextNodes.add(node);
      audit.counts.textNodes++;
      return {type:'text',text:t.text,rects:t.rects,
        ...(composedIndices.has(node)?{composedIndex:composedIndices.get(node)}:{}),
        ...(t.visibilityEvidence?{visibility:t.visibilityEvidence}:{}),
        ...(t.before?{clippedBefore:true}:{}),...(t.after?{clippedAfter:true}:{})};
    }
    if(node.nodeType!==1)return null;
    const el=node;
    if(decorative(el)) {audit.counts.excluded++;
      if(tag(el)==='iframe')auditFrame(el);
      else if(['video','audio','object','embed'].includes(tag(el))){
        warn('interactive-resource-not-captured',pathFor(el),tag(el)+' requires an explicit capture pathway');audit.counts.unsupported++;}
      return null;}
    if(!onScreen(el))return null;
    audit.counts.elements++;
    if(audit.counts.elements>MAX_NODES){exceeded=true;warn('dom-node-limit',pathFor(el),'Exceeded node budget','error');return null;}
    const computed=styleOf(el);
    const result={type:'element',tag:tag(el),attrs:attrsOf(el),styleId:computed?.id??null,
      visual:visual(el),path:pathFor(el),rects:rectsOf(el),children:[]};
    function addPseudo(pseudo,key,source) {
      if(!pseudo)return;
      result[key]=pseudo;
      if(!pseudo.rendered||!pseudo.text)return;
      if(depth===90){exceeded=true;warn('dom-depth-limit',pathFor(el),'90 levels exceeded','error');return;}
      result.children.push({type:'generated',text:pseudo.text,source});
    }
    if(computed?.style?.backgroundImage && computed.style.backgroundImage!=='none') {
      warn('css-background-resource-not-embedded',pathFor(el),'Background image requires resource audit');audit.counts.unsupported++;
    }
    if(tag(el)==='li') {
      const marker=getComputedStyle(el,'::marker');
      if(marker?.content && marker.content!=='normal' && marker.content!=='none'){
        warn('custom-marker-native-fallback',pathFor(el),'Custom marker retained as evidence; EPUB uses the native list marker');
        result.pseudoMarker={content:String(marker.content).slice(0,500),fontSize:marker.fontSize,color:marker.color,
          styleId:registerResolvedCSS(marker,pathFor(el)+'::marker')};
      }
    }
    addPseudo(simplePseudoContent(el,'before'),'pseudoBefore','::before');
    if(el.shadowRoot)result.shadowMode='open';
    if(tag(el).includes('-')&&!el.shadowRoot&&!el.children.length&&!el.textContent?.trim()) {
      warn('opaque-custom-element',pathFor(el),'Possibly a closed Shadow DOM or canvas-like component');
      audit.counts.unsupported++;
    }
    if(['img','canvas','svg'].includes(tag(el))&&getComputedStyle(el).visibility==='visible')
      result.media=mediaFor(el,tag(el));
    if(tag(el)==='img'||tag(el)==='canvas'){
      // Replaced elements have no readable text children.
    }else {
      for(const child of childrenOf(el)){
        const item=serialize(child,depth+1);
        if(item)result.children.push(item);
      }
    }
    addPseudo(simplePseudoContent(el,'after'),'pseudoAfter','::after');
    if(!result.children.length&&!result.media&&
       !['br','hr','wbr','td','th'].includes(result.tag))return null;
    return result;
  }
  const contentNodes=new Set(['p','h1','h2','h3','h4','h5','h6','li','pre','table','figure','figcaption','img','canvas','svg','hr']);
  function isContentBlock(el) {
    if(reader&&activePage&&el.closest('.title-page-wrapper')){
      if(el.matches('.title-page-wrapper,.info-list'))return false;
      if(el.matches('h1.title,h2.subtitle,.info-list .author,.info-list .translator,.info-list .publisher,.copyright'))return true;
    }
    if(contentNodes.has(tag(el)))return true;
    if(el.getAttribute('role')==='heading'||el.getAttribute('role')==='paragraph')return true;
    if(tag(el)==='blockquote' && !el.querySelector('p,li,table'))return true;
    if(tag(el)==='div'||tag(el)==='section'||tag(el)==='span') {
      const childBlocks=Array.from(el.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,pre,table,figure,img,svg,canvas'));
      const hasOpenShadow=Boolean(el.shadowRoot);
      if(hasOpenShadow)return false;
      if(!childBlocks.length && (tag(el)==='div'||visual(el).display==='block')) {
        return Boolean((el.innerText||'').trim()) && el.getAttribute('role')!=='presentation';
      }
    }
    return false;
  }
  function collect(el,out,context={}) {
    if(!el||el.nodeType!==1||!onScreen(el))return;
    if(tag(el).includes('-')&&!el.shadowRoot&&!el.childNodes.length){
      warn('opaque-custom-element',pathFor(el),'Cannot inspect a possible closed Shadow DOM');audit.counts.unsupported++;
    }
    if(decorative(el)) {
      if(tag(el)==='iframe')auditFrame(el);
      else if(['video','audio','object','embed'].includes(tag(el))){
        warn('interactive-resource-not-captured',pathFor(el),tag(el)+' requires an explicit capture pathway');audit.counts.unsupported++;}
      return;
    }
    if(isContentBlock(el)) {
      const tree=serialize(el);
      if(tree)out.push({el,tree,context});
      return;
    }
    if(tag(el)==='blockquote')context={...context,quote:true};
    if(tag(el)==='ol'||tag(el)==='ul')context={...context,listTag:tag(el),listPath:pathFor(el)};
    let pending=[];
    function flush() {
      if(!pending.length)return;
      const nodes=pending.map(n=>serialize(n,1)).filter(Boolean);
      if(nodes.some(n=>n.type==='text'&&n.text.trim()||n.type==='element')) {
        const computed=styleOf(el);
        const tree={type:'element',tag:'span',attrs:{},styleId:computed?.id??null,
          visual:visual(el),path:pathFor(el)+' > [loose-inline-content]',
          rects:rectsOf(el),children:nodes};
        if(textOf(tree).trim())out.push({el,tree,context});
      }
      pending=[];
    }
    for(const child of childrenOf(el)) {
      if(child.nodeType===3){pending.push(child);continue;}
      if(child.nodeType!==1||!onScreen(child))continue;
      const childTag=tag(child);
      // Adjacent inline nodes and direct text belong to one logical paragraph;
      // unlike v1.9, they are not silently lost.
      const display=getComputedStyle(child).display;
      if(!isContentBlock(child)&&!['div','main','article','section','blockquote','ol','ul',
         'header','footer'].includes(childTag)&&display!=='block'&&display!=='flex'&&display!=='grid'&&
         !decorative(child))pending.push(child);
      else {flush();collect(child,out,context);}
    }
    flush();
  }
  function textOf(tree,indented=false) {
    if(!tree)return '';
    if(tree.type==='text'||tree.type==='generated')return tree.text||'';
    const t=tree.tag;
    if(t==='br')return '\n';
    if(t==='img'||t==='svg'||t==='canvas')return tree.media?.alt||'[图像]';
    if(t==='hr')return '\n';
    if(t==='table'){
      const rows=[];
      function visit(node){if(node.type!=='element')return;
        if(node.tag==='tr')rows.push(node.children.filter(n=>n.type==='element'&&['td','th'].includes(n.tag)).map(n=>textOf(n)).join('\t'));
        else node.children?.forEach(visit);
      }
      visit(tree);
      const caption=tree.children?.find(n=>n.type==='element'&&n.tag==='caption');
      return [caption?textOf(caption):'',...rows].filter(Boolean).join('\n');
    }
    return (tree.children||[]).map(child=>textOf(child)).join('');
  }
  function sourceOf(el,kind) {
    const allAttrs=attrsOf(el), paragraphAttrs=['data-paragraph-id','data-para-id',
      'data-original-paragraph-id','data-source-paragraph-id'];
    let identity=null,chapterId=null;
    for(let p=el,n=0;p&&n++<8;p=domParent(p)) {
      if(!identity)for(const name of paragraphAttrs)if(p.getAttribute(name)){
        identity=name+':'+p.getAttribute(name);break;
      }
      if(!chapterId&&p.getAttribute('data-chapter-id'))chapterId=p.getAttribute('data-chapter-id');
    }
    const ancestors=[];
    for(let p=domParent(el),n=0;p&&n++<20;p=domParent(p)){
      ancestors.push({tag:tag(p),id:String(p.id||''),classes:String(p.getAttribute('class')||''),
        role:String(p.getAttribute('role')||''),chapterId:String(p.getAttribute('data-chapter-id')||''),
        path:pathFor(p),attrs:attrsOf(p),styleId:styleOf(p)?.id??null,visual:visual(p),
        rects:rectsOf(p),shadowHost:Boolean(p.shadowRoot)});
      if(p===activePage||p===document.body)break;
    }
    return {tag:tag(el),path:pathFor(el),classes:allAttrs.class||'',attrs:allAttrs,
      ancestors,paragraphId:identity,chapterId,kind};
  }
  function headingLevel(el) {
    const m=/^h([1-6])$/.exec(tag(el));if(m)return Number(m[1]);
    const v=el.getAttribute('aria-level')||el.getAttribute('data-heading-level');
    if(/^[1-6]$/.test(v||''))return Number(v);
    const m2=/(?:^|\s)headline-level-([1-6])(?:\s|$)/.exec(el.className||'');
    return m2?Number(m2[1]):2;
  }
  function explicitHeading(el) {return /^h[1-6]$/.test(tag(el))||el.getAttribute('role')==='heading'||
    el.hasAttribute('data-heading-level')||/(?:headline|chapter-title|section-title|subhead)/i.test(el.className||'');}
  function dominantFont(el) {
    let best=null,bestWeight=-1;
    const recurse=(node,d)=>{
      if(d>50)return;
      if(node.nodeType===3&&capturedTextNodes.has(node)&&node.nodeValue?.trim()) {
        const length=visibleText(node).text.trim().length;
        const p=node.parentElement;
        const style=visual(p),weight=Math.min(length,250);
        const score=weight+(style.fontWeight||400)*.00001;
        if(score>bestWeight){best=style;bestWeight=score;}
      }else if(node.nodeType===1)for(const child of childrenOf(node))recurse(child,d+1);
    };
    recurse(el,0);return best||visual(el);
  }
  function classify(el,text,base,baseStyle,context,explicitRef) {
    if(explicitHeading(el))return {kind:'heading',level:headingLevel(el),classification:{method:'explicit-dom',confidence:'high',signals:['heading-tag-or-class'],baselineFontSizePx:base}};
    if(tag(el)==='table')return {kind:'table',classification:{method:'explicit-dom',confidence:'high',signals:['table']}};
    if(tag(el)==='img'||tag(el)==='svg'||tag(el)==='canvas'||tag(el)==='figure')
      return {kind:'figure',classification:{method:'explicit-dom',confidence:'high',signals:['figure-or-media']}};
    if(tag(el)==='pre')return {kind:'pre',classification:{method:'explicit-dom',confidence:'high',signals:['pre']}};
    if(tag(el)==='li')return {kind:'list-item',classification:{method:'explicit-dom',confidence:'high',signals:['li']}};
    if(context.quote||tag(el)==='blockquote')return {kind:'quote',classification:{method:'explicit-dom',confidence:'high',signals:['blockquote']}};
    if(reader&&tag(el)==='p'&&el.classList.contains('paragraph')&&el.classList.contains('quote'))
      return {kind:'quote',classification:{method:'inferred-reader-class',confidence:'medium',signals:['douban-quote-class']}};
    const st=dominantFont(el),container=visual(el), ratio=(st.fontSizePx||base)/base;
    let score=0;const signals=[];
    if(ratio>=1.16){score+=2;signals.push('relative-font-size:'+round(ratio));}
    else if(ratio>=1.08){score+=1;signals.push('relative-font-size:'+round(ratio));}
    if(st.fontWeight>=600 && st.fontWeight>(baseStyle.fontWeight||400)+80){score+=1.2;signals.push('heavier-font');}
    if(container.textAlign==='center'&&baseStyle.textAlign!=='center'){score+=.7;signals.push('centered');}
    const indent=parseFloat(container.textIndent)||0,baseIndent=parseFloat(baseStyle.textIndent)||0;
    if(baseIndent>5&&indent<3){score+=.5;signals.push('nonindented');}
    if(parseFloat(container.marginTop)>parseFloat(baseStyle.marginTop)+8){score+=.5;signals.push('different-spacing');}
    if(/(?:title|subhead|chapter)/i.test(el.className||'')){score+=2;signals.push('semantic-class');}
    const eligible=score>=2.5&&signals.length>=2&&text.length<=110&&!text.includes('\n');
    let inferred=ratio>=1.55?1:ratio>=1.30?2:3;
    if(explicitRef&&explicitRef!==el){
      const refPx=dominantFont(explicitRef).fontSizePx||base;
      const refLevel=headingLevel(explicitRef);
      if(st.fontSizePx<refPx*.98)inferred=Math.min(6,refLevel+1);
      else if(st.fontSizePx<=refPx*1.06)inferred=refLevel;
    }
    return eligible?{kind:'heading',level:inferred,
      classification:{method:'inferred-typography',confidence:'medium',signals,score,baselineFontSizePx:base}}:
      {kind:'paragraph',classification:{method:'typography',confidence:'medium',signals,score,baselineFontSizePx:base}};
  }
  function eligibleRoot(el) {
    if(!onScreen(el)||getComputedStyle(el).visibility!=='visible')return false;
    for(let node=el;node;node=layoutParent(node))if(decorative(node))return false;
    if(getComputedStyle(el).display==='contents')return true;
    const {clip}=layoutFor(el);
    const r=el.getBoundingClientRect();
    return Math.min(r.right,clip.right)>Math.max(r.left,clip.left)&&
      Math.min(r.bottom,clip.bottom)>Math.max(r.top,clip.top);
  }
  const marked=reader?[...document.querySelectorAll('.page.curr-page')]:[];
  const current=marked.filter(eligibleRoot);
  activePage=current.length===1?current[0]:null;
  function chooseRoot() {
    if(activePage)return {el:activePage,method:'current-marker'};
    if(marked.length) {
      warn('reader-current-region-uncertain','','No unique on-screen current reader marker','error');
      exceeded=true;
      return {el:null,method:'ambiguous-marker'};
    }
    for(const [selector,method] of [
      ['main,[role="main"],article','semantic-root'],
      ['.article-content,.entry-content,.post-content,.content','class-root']
    ]) {
      const candidates=[...document.querySelectorAll(selector)].filter(eligibleRoot);
      if(candidates.length) {
        const el=candidates.reduce((best,node)=>(node.innerText||'').length>(best.innerText||'').length?node:best);
        if(candidates.some(other=>other!==el&&!other.contains(el)&&!el.contains(other)))
          warn('reader-region-heuristic',pathFor(el),'Multiple disjoint reading regions matched');
        return {el,method};
      }
    }
    return {el:document.body,method:'body-fallback'};
  }
  const {el:root,method:regionMethod}=chooseRoot();
  // Snapshot the selected composed subtree before building semantic blocks.
  // Text with no eligible glyphs and other excluded branches never contribute
  // source values. A partially visible node retains its whole nodeValue.
  const originalEvidence={version:1,nodes:[]};
  // The isolated-world map only correlates the same live node. Navigation,
  // replacement, and browser restart create new identities.
  const liveNodes=globalThis.__copyFreeLiveTextNodes ||= new WeakMap();
  let originalChars=0, originalRects=0;
  function observe(node,parent,index,depth) {
    if(exceeded)return;
    if(depth>90||originalEvidence.nodes.length>=MAX_NODES){
      exceeded=true;warn('original-dom-limit',pathFor(node),'Original evidence exceeds node or depth budget','error');return;
    }
    const type=node.nodeType;
    if(type!==1&&type!==3)return;
    const row={type,parent,index,domIndex:Array.prototype.indexOf.call(node.parentNode.childNodes,node)};
    const rows=originalEvidence.nodes;
    const owner=layoutParent(node);
    if(type===1&&decorative(node))row.excluded=tag(node)==='iframe'?'frame':'out-of-scope-element';
    else if(type===1&&!onScreen(node))row.excluded='hidden-or-outside';
    else if(type===3) {
      const visible=visibleText(node);
      if(!visible.text&&(node.nodeValue.trim()||!owner||getComputedStyle(owner).visibility!=='visible'))
        row.excluded='no-eligible-text';
    }
    if(row.excluded){rows.push(row);return;}
    const position=rows.push(row)-1;
    let bounds;
    if(type===3) {
      row.value=node.nodeValue;
      if(!liveNodes.has(node)){
        const bytes=crypto.getRandomValues(new Uint8Array(16));
        liveNodes.set(node,Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''));
      }
      row.liveNode=liveNodes.get(node);
      originalChars+=row.value.length;
      if(originalChars>MAX_TEXT){
        exceeded=true;warn('original-text-limit',pathFor(node),'Original node values exceed text budget','error');return;
      }
      range.selectNodeContents(node);
      bounds=range.getClientRects();
      const visible=visibleText(node);
      row.visibility={ranges:visible.ranges||[],before:visible.before,after:visible.after,
        ...(visible.visibilityEvidence||{})};
    }else {
      row.name=node.localName;
      row.namespace=node.namespaceURI;
      row.attributes=[];
      row.omitted=[];
      for(const attr of node.attributes) {
        if(/^on/i.test(attr.name)||['value','nonce','integrity','srcdoc','autofocus'].includes(attr.name))
          row.omitted.push(attr.name);
        else row.attributes.push([attr.name,attr.value]);
      }
      if(node.attributes.length>100||[...node.attributes].some(a=>a.name.length>160||a.value.length>4096&&
         !row.omitted.includes(a.name))){
        exceeded=true;warn('original-attribute-limit',pathFor(node),'Original attributes exceed budget','error');return;
      }
      row.styleId=styleOf(node).id;
      row.shadow=node.shadowRoot?'open':'unobserved';
      row.pseudo=['before','after',...(tag(node)==='li'?['marker']:[])].map(name=>{
        const style=getComputedStyle(node,'::'+name);
        return [name,style];
      }).filter(([,style])=>style.content!=='none'&&style.content!=='normal')
        .map(([name,style])=>[name,style.content,registerResolvedCSS(style,pathFor(node)+'::'+name)]);
      bounds=node.getClientRects();
    }
    originalRects+=bounds.length;
    if(originalRects>MAX_ORIGINAL_RECTS){
      exceeded=true;warn('original-geometry-limit',pathFor(node),'Original client rectangles exceed page budget','error');return;
    }
    row.rects=Array.from(bounds,r=>[r.left,r.top,r.width,r.height]);
    if(node.assignedSlot)row.lightParent=pathFor(node.parentNode);
    if(type===1)childrenOf(node).forEach((child,childIndex)=>observe(child,position,childIndex,depth+1));
  }
  if(root)observe(root,-1,0,0);
  const originalObservationAborted=Boolean(root&&exceeded);
  audit.counts.originalRows=originalEvidence.nodes.length;
  audit.counts.originalRetained=originalEvidence.nodes.filter(row=>!row.excluded).length;
  audit.counts.originalUncertain=originalEvidence.nodes.filter(row=>row.visibility?.state==='uncertain').length;
  for(const row of originalEvidence.nodes)if(row.excluded) {
    const key='originalExcluded:'+row.excluded;
    audit.counts[key]=(audit.counts[key]||0)+1;
  }
  const candidates=[];collect(root,candidates);
  const uncovered=[];
  const scanCoverage=node=>{
    if(node.nodeType===3){
      const parent=layoutParent(node);
      if(!capturedTextNodes.has(node)&&node.nodeValue?.trim()&&parent&&onScreen(parent)) {
        const value=visibleText(node).text.trim();if(value)uncovered.push({path:pathFor(node),text:value.slice(0,70)});
      }
    }else if(node.nodeType===1&&!decorative(node)&&onScreen(node))
      for(const child of childrenOf(node))scanCoverage(child);
  };
  // Coverage is limited to material actually rendered in the selected root.
  if(root)scanCoverage(root);
  if(uncovered.length){
    // Every meaningful uncovered node is an explicit failure, not a hidden loss.
    for(const item of uncovered.slice(0,12))warn('visible-text-uncovered',item.path,item.text,'error');
    exceeded=true;
  }
  const totalWeights=new Map();
  for(const {el,tree} of candidates){
    if(explicitHeading(el)||['table','img','svg','canvas','figure','pre','li'].includes(tag(el)))continue;
    const content=textOf(tree),f=dominantFont(el).fontSizePx;
    if(!f||!content.trim())continue;
    totalWeights.set(f,(totalWeights.get(f)||0)+Math.min(content.length,250));
  }
  const ordered=[...totalWeights].sort((a,b)=>a[0]-b[0]);
  const half=ordered.reduce((n,x)=>n+x[1],0)/2;let seen=0,base=16;
  for(const [px,n] of ordered){seen+=n;if(seen>=half){base=px;break;}}
  const baselineCandidate=candidates.find(x=>!explicitHeading(x.el)&&
    Math.abs((dominantFont(x.el).fontSizePx||base)-base)<.01);
  const baseStyle=baselineCandidate?visual(baselineCandidate.el):{fontWeight:400,textAlign:'start',textIndent:'0px',marginTop:'0px'};
  const explicitRef=candidates.find(x=>explicitHeading(x.el))?.el||null;
  const blocks=[];
  for(const {el,tree,context} of candidates){
    const text=textOf(tree);
    if(!text.trim())continue;
    const cls=classify(el,text,base,baseStyle,context,explicitRef);
    const front=reader&&el.closest('.title-page-wrapper');
    if(front) {
      const name=el.matches('h1.title')?'book-title':el.matches('h2.subtitle')?'book-subtitle':
        el.matches('.author')?'book-author':el.matches('.translator')?'book-translator':
        el.matches('.publisher')?'book-publisher':el.matches('.copyright')?'book-copyright':null;
      if(name)cls.kind=name;
    }
    const source=sourceOf(el,cls.kind);
    const block={kind:cls.kind,text,rawText:text,contentTree:tree,
      source,geometry:{rects:tree.rects},typography:{container:visual(el),dominant:dominantFont(el)},
      classification:cls.classification,
      ...(cls.kind==='heading'?{level:cls.level}:{}),
      ...(cls.kind==='list-item'?{listType:context.listTag||'ul',listGroup:context.listPath||''}:{})};
    const textLeaves=[];const walk=node=>{if(node.type==='text')textLeaves.push(node);(node.children||[]).forEach(walk);};walk(tree);
    block.startsMidParagraph=Boolean(textLeaves[0]?.clippedBefore);
    block.endsMidParagraph=Boolean(textLeaves.at(-1)?.clippedAfter);
    blocks.push(block);
  }
  audit.counts.blocks=blocks.length;
  audit.counts.cssStyles=styles.length;
  const joined=blocks.map(b=>b.text).join('\n\n');
  let hash=2166136261;
  for(let i=0;i<joined.length;i++){hash^=joined.charCodeAt(i);hash=Math.imul(hash,16777619);}
  const attrs={};for(const a of ['data-page-number','data-page-index','data-page-id','aria-label']){
    const v=activePage?.getAttribute(a);if(v)attrs[a]=v;}
  const n=attrs['data-page-number']||attrs['data-page-index'];
  const frontMatter={};
  for(const b of blocks){const k={'book-title':'title','book-subtitle':'subtitle','book-author':'author',
    'book-translator':'translator','book-publisher':'publisher','book-copyright':'copyright'}[b.kind];
    if(k)frontMatter[k]=['author','translator','publisher'].includes(k)?
      b.text.replace(/^[^:\uff1a\n]{1,12}[:\uff1a]\s*/,'').trim():b.text.trim();}
  const result={text:joined,blocks,title:document.title,url:location.href,frontMatter:Object.keys(frontMatter).length?frontMatter:null,
    styles, originalEvidence,audit,truncated:exceeded,paragraphs:blocks.length,isReaderPage:reader,
    hasCurrentReaderPage:Boolean(activePage),pageEvidence:{extractor:'structure-capture-v4',
      reader,hasCurrentPage:Boolean(activePage),pageNumber:/^\d+$/.test(n||'')?Number(n):null,
      attributes:attrs,currentPagePath:activePage?pathFor(activePage):null,
      region:{method:regionMethod,path:root?pathFor(root):'',rects:root?rectsOf(root):[]},visibility,
      fingerprint:(hash>>>0).toString(16).padStart(8,'0'),blockCount:blocks.length,
      textLength:joined.length,inferredHeadings:blocks.filter(b=>b.classification.method==='inferred-typography').length,
      unsupportedMedia:audit.counts.imagesUnembedded,viewport:{width:W,height:H,devicePixelRatio:devicePixelRatio||1}}};
  // Measure the evidence payload (before the bounded diagnostic summary).
  const serializedCharacters=JSON.stringify(result).length;
  if(serializedCharacters>MAX_CAPTURE_BYTES){
    exceeded=true;
    warn('serialized-page-limit',pathFor(root),'Captured evidence exceeds per-page storage budget','error');
  }
  result.truncated=exceeded;
  result.captureSummary={failureCodes:[...failures],serializedCharacters,
    scannedCharacters:scanned,coverageChecked:Boolean(root),originalObservationAborted,
    limits:{elements:MAX_NODES,originalRows:MAX_NODES,characters:MAX_TEXT,
      cssStyles:MAX_CSS_CATALOG,serializedCharacters:MAX_CAPTURE_BYTES,
      attributesPerElement:100,attributeCharacters:4096,originalRectsPerPage:MAX_ORIGINAL_RECTS,depth:90,auditEvents:150}};
  try{range.detach?.();}catch(_){}
  return result;
}
if(typeof module==='object'&&module.exports)module.exports=captureStructuredPage;
