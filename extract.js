/* CopyFree v1.9: current-visible DOM -> evidence-bearing document blocks.
 * This function MUST remain self-contained: Chrome serializes it for executeScript.
 * No requests, automatic navigation, access-control bypass, or remote dependencies.
 */
'use strict';
function extractPageText(mode) {
  const MAX_CHARS = 2000000;
  const MAX_SCAN_CHARS = 160000;
  let scannedChars = 0;
  let scanTruncated = false;
  const clean = value => String(value ?? '')
    .replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ')
    .split('\n').map(line => line.replace(/[ \t]+$/g, '')).join('\n')
    .replace(/\n[ \t]*\n[ \t]*\n+/g, '\n\n').trim();
  const isReader = /(^|\.)(read|reader)\.douban\.com$/i.test(location.hostname);
  const currentReaderPage = isReader ? document.querySelector('.page.curr-page') : null;
  const limited = (text, found, blocks = [], frontMatter = null, pageEvidence = null) => ({
    text: text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text,
    title: document.title, url: location.href,
    truncated: text.length > MAX_CHARS || scanTruncated,
    paragraphs: found || 0, blocks, frontMatter, pageEvidence,
    isReaderPage: isReader, hasCurrentReaderPage: Boolean(currentReaderPage)
  });
  const tagName = el => (el?.tagName || '').toLowerCase();
  function pathFor(el) {
    const parts = [];
    let node = el;
    const root = currentReaderPage || document.body;
    for (let depth = 0; node && node.nodeType === 1 && depth < 14; depth++, node = node.parentElement) {
      const tag = tagName(node);
      let nth = 1;
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (tagName(sibling) === tag) nth++;
      }
      parts.unshift(tag + ':nth-of-type(' + nth + ')');
      if (node === root) break;
    }
    return parts.join(' > ').slice(0, 800);
  }
  const structuralAttrs = [
    'data-paragraph-id', 'data-para-id', 'data-original-paragraph-id',
    'data-source-paragraph-id', 'data-heading-level', 'aria-level',
    'data-page-number', 'data-page-index', 'data-page-id', 'role'
  ];
  function sourceFor(el, level = null) {
    const attrs = {};
    for (const key of structuralAttrs) {
      const value = el.getAttribute?.(key);
      if (value && value.length <= 120) attrs[key] = value;
    }
    const paragraphAttrs = [
      'data-paragraph-id','data-para-id','data-original-paragraph-id','data-source-paragraph-id'
    ];
    // A source paragraph identity must be explicit; CSS classes and DOM path
    // are diagnostic evidence, NOT proof that two pages share a paragraph.
    let paragraphId = null;
    let node = el;
    for (let depth = 0; node && depth < 3 && node !== currentReaderPage; depth++, node = node.parentElement) {
      for (const attr of paragraphAttrs) {
        const value = node.getAttribute?.(attr);
        if (value && value.length <= 120) {
          paragraphId = attr + ':' + value;
          break;
        }
      }
      if (paragraphId) break;
    }
    const chapter = el.closest('[data-chapter-id]') || currentReaderPage?.closest('[data-chapter-id]');
    const chapterId = chapter?.getAttribute('data-chapter-id') || null;
    const ancestors=[];
    for(let parent=el.parentElement;parent&&ancestors.length<12;parent=parent.parentElement){
      ancestors.push({tag:tagName(parent),
        id:String(parent.id||'').slice(0,120),
        classes:String(parent.className?.baseVal??parent.className??'').slice(0,160),
        role:String(parent.getAttribute('role')||'').slice(0,60),
        chapterId:String(parent.getAttribute('data-chapter-id')||'').slice(0,120)});
      if(parent===currentReaderPage||parent===document.body)break;
    }
    return {
      ancestors,
      tag: tagName(el), classes: String(el.className?.baseVal ?? el.className ?? '').slice(0, 160),
      path: pathFor(el), attrs, paragraphId,
      chapterId:chapterId?.slice(0,150)||null,
      ...(level ? {headingLevel:level} : {})
    };
  }
  // Resolved CSS values are evidence about the *displayed* document, not proof
  // of the publisher's original semantics. Keep the finite, auditable subset.
  const number = value => Number.isFinite(parseFloat(value)) ?
    Math.round(parseFloat(value)*100)/100 : null;
  const fontWeight = value => value === 'bold' ? 700 : value === 'normal' ? 400 :
    (Number.isFinite(Number(value)) ? Number(value) : 400);
  const styleCache = new Map();
  function styleFor(el) {
    if (styleCache.has(el)) return styleCache.get(el);
    const st = getComputedStyle(el);
    const value = {
      fontSizePx:number(st.fontSize),fontWeight:fontWeight(st.fontWeight),
      fontStyle:st.fontStyle,fontFamily:String(st.fontFamily||'').slice(0,180),
      fontVariant:String(st.fontVariant||'').slice(0,100),verticalAlign:st.verticalAlign,
      textTransform:st.textTransform,direction:st.direction,
      lineHeightPx:number(st.lineHeight),lineHeight:st.lineHeight,
      textAlign:st.textAlign,textIndentPx:number(st.textIndent),
      marginTopPx:number(st.marginTop),marginBottomPx:number(st.marginBottom),
      letterSpacingPx:number(st.letterSpacing),color:String(st.color||'').slice(0,50),
      textDecoration:st.textDecorationLine||'none',whiteSpace:st.whiteSpace,
      writingMode:st.writingMode,display:st.display,transform:String(st.transform||'').slice(0,100)
    };
    styleCache.set(el,value);
    return value;
  }
  function rectFor(el) {
    const r=el.getBoundingClientRect();
    const rounded=v=>Math.round(v*10)/10;
    return {x:rounded(r.left),y:rounded(r.top),width:rounded(r.width),
      height:rounded(r.height)};
  }
  function renderedTextStyle(el) {
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    const styles=new Map();
    let count=0;
    while(walker.nextNode() && count++<120) {
      const n=walker.currentNode;
      const content=n.nodeValue||'';
      if(!content.trim())continue;
      const parent=n.parentElement;
      if(!parent || !parent.getClientRects().length)continue;
      const st=styleFor(parent);
      const key=[st.fontSizePx,st.fontWeight,st.fontStyle].join('|');
      const item=styles.get(key)||{style:st,weight:0};
      item.weight+=Math.min(content.trim().length,160);
      styles.set(key,item);
    }
    const sorted=[...styles.values()].sort((a,b)=>b.weight-a.weight);
    return sorted[0]?.style||styleFor(el);
  }
  function weightedMedian(values) {
    const sorted=values.filter(v=>Number.isFinite(v.x)&&v.x>0&&v.weight>0).sort((a,b)=>a.x-b.x);
    const half=sorted.reduce((n,item)=>n+item.weight,0)/2;
    let cumulative=0;
    for(const item of sorted){cumulative+=item.weight;if(cumulative>=half)return item.x;}
    return 16;
  }
  function isExplicitHeading(el) {
    return /^H[1-6]$/.test(el.tagName)||el.getAttribute('role')==='heading'||
      el.hasAttribute('data-heading-level')||
      /(?:^|\s)(?:headline|headline-level-[1-6]|chapter-title|section-title|chapter-heading|article-title)(?:\s|$)/i
        .test(String(el.className||''));
  }
  function readingBaseline(paragraphs) {
    const values=[];
    for(const el of paragraphs){
      if(isExplicitHeading(el))continue;
      const t=clean(el.textContent||'');
      const style=renderedTextStyle(el);
      values.push({x:style.fontSizePx,weight:Math.min(t.length,240)});
    }
    return weightedMedian(values);
  }
  function classify(el,baselinePx,explicitReference,readerContext) {
    const text=clean(el.innerText||el.textContent);
    const st=renderedTextStyle(el),container=styleFor(el);
    const tag=/^H([1-6])$/.exec(el.tagName);
    const explicit=isExplicitHeading(el);
    const clues=[];
    if(tag)clues.push('html-heading-tag');
    else if(explicit)clues.push('explicit-heading-attribute-or-class');
    if(explicit) return {kind:'heading',level:headingLevel(el),
      classification:{method:'explicit-dom',confidence:'high',signals:clues,
        baselineFontSizePx:baselinePx,score:null}};
    if(text.length>110 || text.includes('\n'))return {kind:'paragraph',classification:{method:'typography',
      confidence:'high',signals:['long-or-multiline-body'],score:0,baselineFontSizePx:baselinePx}};
    const ratio=(st.fontSizePx||0)/(baselinePx||16);
    let score=0;
    if(ratio>=1.16){score+=2;clues.push('font-size-ratio:'+ratio.toFixed(2));}
    else if(ratio>=1.08){score+=1;clues.push('font-size-ratio:'+ratio.toFixed(2));}
    const baseWeight=readerContext.baseWeight||400;
    if(st.fontWeight>=600&&st.fontWeight>baseWeight+80){score+=1.2;clues.push('distinct-bold-weight');}
    if((container.textAlign==='center'||st.textAlign==='center') && readerContext.baseAlign!=='center'){
      score+=0.7;clues.push('centered');
    }
    const indent=container.textIndentPx;
    if(readerContext.baseIndentPx>5 && indent!==null && indent<=2){
      score+=0.5;clues.push('different-indentation');
    }
    if(container.marginTopPx!==null&&readerContext.baseMarginTopPx!==null&&
       container.marginTopPx>readerContext.baseMarginTopPx+8){
      score+=0.5;clues.push('section-spacing');
    }
    const cssClass=String(el.className||'');
    if(/(?:^|[\s_-])(?:title|subtitle|subhead|section|chapter)(?:$|[\s_-])/i.test(cssClass)){
      score+=2;clues.push('semantic-css-class');
    }
    const eligible=score>=2.5 && clues.length>=2;
    if(!eligible)return {kind:'paragraph',classification:{method:'typography',confidence:'medium',
      score:Math.round(score*10)/10,signals:clues,baselineFontSizePx:baselinePx}};
    // Absolute CSS px values are only comparative and are never exported as font sizes.
    let level=ratio>=1.55?1:ratio>=1.30?2:3;
    if(explicitReference){
      const refStyle=renderedTextStyle(explicitReference);
      const refLevel=headingLevel(explicitReference);
      level=(st.fontSizePx||0) < (refStyle.fontSizePx||0)*0.98 ?
        Math.min(6,refLevel+1) : refLevel;
    }
    return {kind:'heading',level,classification:{method:'inferred-typography',
      confidence:'medium',score:Math.round(score*10)/10,
      signals:clues,baselineFontSizePx:baselinePx}};
  }
  function headingLevel(el) {
    const h = /^h([1-6])$/i.exec(el.tagName);
    if (h) return Number(h[1]);
    const fromClass = /(?:^|\s)headline-level-([1-6])(?:\s|$)/.exec(String(el.className || ''));
    if (fromClass) return Number(fromClass[1]);
    const explicit = el.getAttribute('aria-level') || el.getAttribute('data-heading-level');
    return /^[1-6]$/.test(explicit || '') ? Number(explicit) : 1;
  }
  function pageEvidenceFor(text, blocks) {
    const r = currentReaderPage;
    const attrs = {};
    for (const key of ['data-page-number','data-page-index','data-page-id','aria-label','id']) {
      const value = key === 'id' ? r?.id : r?.getAttribute(key);
      if (value && value.length <= 120) attrs[key] = value;
    }
    const numberText = attrs['data-page-number'] || attrs['data-page-index'] || '';
    const pageNumber = /^\d+$/.test(numberText) ? Number(numberText) : null;
    // FNV-1a is a quick duplicate warning signal, not a cryptographic digest.
    const identity = blocks.map(b => b.kind + ':' + b.text).join('\u0003') || text;
    let hash = 2166136261;
    for (let i = 0; i < identity.length; i++) {
      hash ^= identity.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return {
      extractor: 'visible-dom-v3', reader: isReader, hasCurrentPage: Boolean(r),
      pageNumber: Number.isSafeInteger(pageNumber) ? pageNumber : null,
      attributes: attrs, currentPagePath: r ? pathFor(r) : null,
      fingerprint: (hash >>> 0).toString(16).padStart(8, '0'),
      blockCount: blocks.length,
      textLength: text.length,
      inferredHeadings:blocks.filter(b=>b.classification?.method==='inferred-typography').length,
      viewport:{width:window.innerWidth,height:window.innerHeight,devicePixelRatio:window.devicePixelRatio||1},
      unsupportedMedia: currentReaderPage?.querySelectorAll('img,svg,canvas,video')?.length||0
    };
  }

  if (mode === 'selection') {
    let selection = window.getSelection()?.toString() || '';
    if (!selection) {
      let field = document.activeElement;
      while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement;
      if (field && typeof field.value === 'string' &&
          typeof field.selectionStart === 'number' && typeof field.selectionEnd === 'number') {
        selection = field.value.substring(field.selectionStart, field.selectionEnd);
      }
    }
    return limited(clean(selection), selection ? 1 : 0);
  }

  if (mode === 'screen' || mode === 'screen-strict' || (isReader && mode !== 'selection')) {
    const W = document.documentElement.clientWidth || window.innerWidth;
    const H = document.documentElement.clientHeight || window.innerHeight;
    function isOnScreen(el) {
      if (!el || !el.isConnected) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return false;
      for (let current = el; current && current.nodeType === 1; current = current.parentElement) {
        const st = getComputedStyle(current);
        if (st.display === 'none' || st.visibility === 'hidden' ||
            st.visibility === 'collapse' || Number(st.opacity) === 0) return false;
        if (current !== el && /(hidden|clip|auto|scroll)/.test(st.overflowX + ' ' + st.overflowY)) {
          const clip = current.getBoundingClientRect();
          if (r.bottom <= clip.top || r.top >= clip.bottom || r.right <= clip.left || r.left >= clip.right) return false;
        }
      }
      return true;
    }
    const isDecorative = el => Boolean(el.closest(
      'nav, aside, header, footer, [role="navigation"], [aria-hidden="true"], ' +
      '.toolbar, .sidebar, .reader-sidebar, .pagination, .page-number, .page-num, ' +
      '.reader-controls, .reading-tools, [class*="captcha"], [class*="verify"]'
    ));
    const inCurrentPage = el => !currentReaderPage || currentReaderPage.contains(el);
    const prioritized = [...document.querySelectorAll('p.paragraph')]
      .filter(el => isOnScreen(el) && !isDecorative(el) && inCurrentPage(el));
    function findReadingHeadings(paragraphs) {
      const candidates = [...document.querySelectorAll(
        'p.headline, h1, h2, h3, h4, h5, h6, [role="heading"], ' +
        '.title, .chapter-title, .section-title, .article-title, .chapter-heading'
      )];
      const pRects = paragraphs.map(p => p.getBoundingClientRect());
      const refX = pRects.length ?
        pRects.reduce((sum, rect) => sum + (rect.left + rect.right)/2, 0) / pRects.length : null;
      const output = [];
      for (const el of candidates) {
        if (!isOnScreen(el) || !inCurrentPage(el) || isDecorative(el) ||
            el.closest('nav, aside, header, footer') || paragraphs.some(p => p.contains(el))) continue;
        const content = clean(el.innerText || el.textContent);
        if (!content || content.length > 140) continue;
        const explicit = isReader && el.matches('p.headline') && Boolean(el.closest('.page .content'));
        if (explicit) {
          const column = el.closest('.page .content');
          if (paragraphs.length && !paragraphs.some(p => p.closest('.page .content') === column)) continue;
          output.push(el);
          continue;
        }
        if (!paragraphs.length) continue;
        const rect = el.getBoundingClientRect();
        const headingStyle = getComputedStyle(el);
        const paragraphStyle = getComputedStyle(paragraphs[0]);
        const size = parseFloat(headingStyle.fontSize) || 0;
        const baseSize = parseFloat(paragraphStyle.fontSize) || 16;
        const bold = Number(headingStyle.fontWeight) >= 600 || headingStyle.fontWeight === 'bold';
        if (size < baseSize * .95 || (!bold && size < baseSize * 1.10)) continue;
        if (refX !== null && Math.abs((rect.left + rect.right)/2 - refX) > 150) continue;
        const gap = Math.min(...pRects.map(r => rect.bottom <= r.top ? r.top-rect.bottom :
          (rect.top >= r.bottom ? rect.top-r.bottom : 0)));
        if (gap > 165) continue;
        output.push(el);
      }
      return output;
    }
    function marksFor(textNode,stop) {
      const marks=[];
      const mapping={STRONG:'strong',B:'strong',EM:'em',I:'em',CODE:'code',
        SUP:'sup',SUB:'sub',S:'s',DEL:'s',U:'u',RUBY:'ruby',RT:'rt'};
      for(let node=textNode.parentElement;node && node!==stop.parentElement;node=node.parentElement){
        const tag=mapping[node.tagName];
        if(tag && !marks.includes(tag)) marks.unshift(tag);
        if(node===stop)break;
      }
      const textStyle=styleFor(textNode.parentElement),baseStyle=styleFor(stop);
      if(textStyle.fontWeight>=600 && textStyle.fontWeight>baseStyle.fontWeight+80 && !marks.includes('strong'))
        marks.push('strong');
      if(textStyle.fontStyle==='italic' && baseStyle.fontStyle!=='italic' && !marks.includes('em'))
        marks.push('em');
      if(textStyle.textDecoration?.includes('underline') && !marks.includes('u'))marks.push('u');
      if(textStyle.verticalAlign==='super'&&!marks.includes('sup'))marks.push('sup');
      if(textStyle.verticalAlign==='sub'&&!marks.includes('sub'))marks.push('sub');
      return marks;
    }
    // Formatting is associated with the exact visible characters, even if
    // normalisation removes a whitespace character at a run boundary.
    function normalizedInline(runs,text) {
      const characters=[];
      for(const run of runs){
        const value=run.text.replace(/\r\n?/g,'\n').replace(/\u00a0/g,' ');
        for(const char of value)characters.push({char,marks:run.marks,sizeEm:run.sizeEm||null});
      }
      const output=[];
      let offset=0;
      for(const char of text){
        while(offset<characters.length && characters[offset].char!==char)offset++;
        if(offset===characters.length)return null;
        const item=characters[offset++];
        const previous=output[output.length-1];
        if(previous && previous.marks.join('|')===item.marks.join('|') && (previous.sizeEm??null)===(item.sizeEm??null))
          previous.text+=char;
        else output.push({text:char,marks:[...item.marks],...(item.sizeEm?{sizeEm:item.sizeEm}:{})});
      }
      return output;
    }
    function visibleTextOnly(el) {
      let count = 0, before = false, after = false, sawVisible = false, clipped = false;
      const pieces = [], runs = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      const range = document.createRange();
      const append=(text,marks,sizeEm=null)=>{
        if(!text)return;
        const last=runs[runs.length-1];
        if(last&&last.marks.join('\u0001')===marks.join('\u0001')&&last.sizeEm===sizeEm)last.text+=text;
        else runs.push({text,marks:[...marks],sizeEm});
      };
      const visibleAt = (rect, textNode) => {
        if (!rect?.width || !rect?.height) return false;
        const x = (rect.left + rect.right)/2;
        const y = (rect.top + rect.bottom)/2;
        if (x < 0 || x >= W || y < 0 || y >= H) return false;
        for (let ancestor = textNode.parentElement; ancestor; ancestor = ancestor.parentElement) {
          const style = getComputedStyle(ancestor);
          if (style.display === 'none' || style.visibility === 'hidden' ||
              style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
          if (/(auto|scroll|hidden|clip)/.test(style.overflowX + ' ' + style.overflowY)) {
            const r = ancestor.getBoundingClientRect();
            if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return false;
          }
        }
        // A sibling overlay covering the text is not visible to the reader.
        // Do not use elementFromPoint to access any new or hidden content.
        const top = document.elementFromPoint?.(x,y);
        if (top && !el.contains(top) && !top.contains(el)) return false;
        return true;
      };
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.tagName === 'BR' && isOnScreen(node.parentElement)) {
            pieces.push('\n');
            append('\n',marksFor(node,el));
          }
          continue;
        }
        const str = node.nodeValue || '';
        const marks=marksFor(node,el);
        const inner=styleFor(node.parentElement),parent=styleFor(el);
        const ratio=inner.fontSizePx&&parent.fontSizePx?inner.fontSizePx/parent.fontSizePx:1;
        const sizeEm=(ratio>=1.12||ratio<=0.88)?Math.max(.5,Math.min(2.5,Math.round(ratio*100)/100)):null;
        for(let start=0;start<str.length;){
          let end=Math.min(str.length,start+128);
          if(end<str.length && str.charCodeAt(end)>=0xdc00 && str.charCodeAt(end)<=0xdfff)end++;
          range.setStart(node,start);range.setEnd(node,end);
          const intersects=[...range.getClientRects()].some(rect=>rect.width>0&&rect.height>0&&
            rect.bottom>0&&rect.top<H&&rect.right>0&&rect.left<W);
          if(!intersects){
            if(str.slice(start,end).trim()){
              if(sawVisible)after=true;
              else before=true;
            }
            start=end;continue;
          }
          for(let i=start;i<end;){
            if(++count>80000||++scannedChars>MAX_SCAN_CHARS){clipped=true;scanTruncated=true;break;}
            const cp=str.codePointAt(i);
            const step=cp>0xffff?2:1;
            range.setStart(node,i);range.setEnd(node,i+step);
            const visible=[...range.getClientRects()].some(rect=>visibleAt(rect,node));
            const char=str.slice(i,i+step);
            if(visible){pieces.push(char);append(char,marks,sizeEm);sawVisible=true;after=false;}
            else if(char.trim()){
              if(sawVisible)after=true;
              else before=true;
            }
            i+=step;
          }
          if(clipped)break;
          start=end;
        }
        if (clipped) break;
      }
      range.detach?.();
      const rawText = pieces.join('');
      const text = clean(rawText);
      // Never emit markup that does not exactly account for the exported text.
      const inline=runs.length?normalizedInline(runs,text):null;
      return {text,rawText,inline,startsMidParagraph:before,
        endsMidParagraph:after || clipped};
    }
    const makeBlock = (el,kind,scan,level=null) => ({
      kind,text:scan.text,rawText:scan.rawText, ...(scan.inline ? {inline:scan.inline} : {}),
      ...(level ? {level} : {}),
      ...(kind === 'list-item' ? {listType:el.closest('ol') ? 'ol' : 'ul',
        listGroup:el.closest('ol,ul') ? pathFor(el.closest('ol,ul')) : ''} : {}),
      startsMidParagraph:scan.startsMidParagraph,
      endsMidParagraph:scan.endsMidParagraph,
      source:sourceFor(el,level),
      typography:{container:styleFor(el),dominant:renderedTextStyle(el)},
      geometry:rectFor(el)
    });
    // Douban title page: typed blocks, never treated as chapter headings.
    const titlePage = isReader && currentReaderPage?.querySelector('.title-page-wrapper');
    if (titlePage && isOnScreen(titlePage)) {
      const fields = [
        ['title','h1.title','book-title'], ['subtitle','h2.subtitle','book-subtitle'],
        ['author','.info-list .author','book-author'],
        ['translator','.info-list .translator','book-translator'],
        ['publisher','.info-list .publisher','book-publisher'],
        ['copyright','.copyright','book-copyright']
      ];
      const info = {}, bookBlocks = [];
      for (const [key,selector,kind] of fields) {
        const el = titlePage.querySelector(selector);
        if (!el || !isOnScreen(el) || isDecorative(el)) continue;
        const scan = visibleTextOnly(el);
        if (!scan.text) continue;
        bookBlocks.push(makeBlock(el,kind,scan));
        info[key] = ['author','translator','publisher'].includes(key) ?
          scan.text.replace(/^[^:\uff1a\n]{1,12}[:\uff1a]\s*/, '').trim() : scan.text;
      }
      if (info.title) {
        const text = bookBlocks.map(b=>b.text).join('\n');
        return limited(text,bookBlocks.length,bookBlocks,info,pageEvidenceFor(text,bookBlocks));
      }
    }
    let nodes = prioritized;
    if (!nodes.length && !isReader) {
      const candidates = [...document.querySelectorAll(
        'main p, article p, [role="main"] p, .article-content p, .entry-content p,'+
        ' main pre, article pre, main li, article li'
      )];
      nodes = candidates.filter(el => isOnScreen(el) && !isDecorative(el) &&
        !(el.matches('li') && el.querySelector('p,li,pre')) &&
        !(el.matches('pre') && el.closest('li')?.querySelector('p')));
    }
    if (!nodes.length && !isReader) {
      nodes = [...document.querySelectorAll('p')].filter(el=>isOnScreen(el)&&
        !isDecorative(el)&&clean(el.innerText).length>=20);
    }
    const headings=findReadingHeadings(nodes);
    const sections=[...headings.map(node=>({node,explicitCandidate:true})),
      ...nodes.map(node=>({node,explicitCandidate:false}))];
    const baselinePx=readingBaseline(nodes);
    const base=nodes.find(el=>!isExplicitHeading(el))||nodes[0]||null;
    const baseStyle=base?styleFor(base):{fontWeight:400,textAlign:'start',textIndentPx:0,marginTopPx:0};
    const context={baseWeight:base?renderedTextStyle(base).fontWeight:400,
      baseAlign:baseStyle.textAlign,baseIndentPx:baseStyle.textIndentPx||0,
      baseMarginTopPx:baseStyle.marginTopPx};
    const explicitReference=headings.find(el=>isExplicitHeading(el))||nodes.find(el=>isExplicitHeading(el))||null;
    sections.sort((a,b) => a.node === b.node ? 0 :
      (a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const texts=[],blocks=[],seen=new Set();
    for (const {node} of sections) {
      if (seen.has(node)) continue;
      seen.add(node);
      const scan = mode === 'screen-strict' ? visibleTextOnly(node) :
        {text:clean(node.innerText || node.textContent),rawText:node.innerText || node.textContent,
          startsMidParagraph:false,endsMidParagraph:false};
      if (!scan.text) continue;
      const structuralKind=node.matches('pre,code')?'pre':
        (node.closest('li')?'list-item':(node.closest('blockquote')?'quote':null));
      const decision=structuralKind?{kind:structuralKind,classification:{method:'explicit-dom',confidence:'high',signals:[structuralKind]}}:
        classify(node,baselinePx,explicitReference,context);
      const level=decision.kind==='heading'?decision.level:null;
      const block=makeBlock(node,decision.kind,scan,level);
      block.classification=decision.classification;
      blocks.push(block);
      texts.push(scan.text);
    }
    const text=texts.join('\n\n');
    return limited(text,texts.length,blocks,null,pageEvidenceFor(text,blocks));
  }
  const body = document.body;
  if (!body) return limited('',0);
  let root = body;
  if (mode === 'article') {
    const candidates = [...document.querySelectorAll(
      'article, main, [role="main"], .article-content, .article-body, .post-content, .entry-content'
    )];
    const scored = candidates.map(node=>({node,length:clean(node.innerText).length}));
    scored.sort((a,b)=>b.length-a.length);
    if (scored[0]?.length > 120) root=scored[0].node;
  }
  return limited(clean(root.innerText),0);
}
if (typeof module === 'object' && module.exports) module.exports = extractPageText;
