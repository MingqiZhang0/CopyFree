/* CopyFree v1.10: evidence-driven, append-only page stitching.
 * Preserve recorded source pages. Only a proven repeated range may be omitted from derived text.
 * A clipping observation alone is a hypothesis; explicit stable paragraph
 * identifiers are stronger evidence (but are still reader-dependent).
 */
(function (global) {
  'use strict';
  const kinds = new Set(['heading','paragraph','quote','list-item','pre',
    'book-title','book-subtitle','book-author','book-translator','book-publisher','book-copyright',
    'table','figure']);
  const allowedMarks = new Set(['strong','em','code','sub','sup','s','u','ruby','rt']);
  function normalizeText(value) {return String(value ?? '').replace(/\r\n?/g, '\n');}
  function flag(value) {return typeof value === 'boolean' ? value : null;}
  function inlineOf(block,text) {
    if(!Array.isArray(block.inline) || block.inline.length > 10000) return null;
    const runs=[];
    for(const item of block.inline) {
      if(!item || typeof item.text !== 'string' || !Array.isArray(item.marks)) return null;
      const marks=item.marks.filter(tag=>allowedMarks.has(tag));
      if(marks.length !== item.marks.length) return null;
      const sizeEm=Number(item.sizeEm);
      runs.push({text:item.text,marks,...(Number.isFinite(sizeEm)&&sizeEm>=.5&&sizeEm<=2.5?{sizeEm}: {})});
    }
    // Do not trust an imported markup representation if it differs from text.
    return runs.map(r=>r.text).join('') === text ? runs : null;
  }
  function blocksOf(page) {
    const raw = Array.isArray(page?.blocks) && page.blocks.length ? page.blocks :
      String(page?.text || '').split(/\n\s*\n/).map(text=>({kind:'paragraph',text}));
    return raw.filter(block=>block && typeof block.text==='string' && block.text.trim())
      .map(block=>{
        const text=normalizeText(block.text);
        const kind=kinds.has(block.kind)?block.kind:'paragraph';
        const source=block.source && typeof block.source==='object' ? {...block.source} : null;
        const level=Number.isInteger(block.level) && block.level >= 1 && block.level <= 6 ? block.level : 1;
        return {
          kind,text, ...(block.kind==='omit-output'&&block.originalKind&&block.classification?.method==='manual'?
            {omitOutput:true}:{}), ...(kind==='heading'?{level}:{}),
          ...(kind==='list-item'?{listType:block.listType==='ol'?'ol':'ul',
            listGroup:typeof block.listGroup==='string'?block.listGroup:''}:{}),
          ...(source?{source}:{}),
          ...(Array.isArray(block.witness)?{witness:block.witness}:{}),
          ...(block.contentTree&&typeof block.contentTree==='object'?{contentTree:block.contentTree}:{}),
          ...(typeof page?.sourceUrl==='string'?{sourceUrl:page.sourceUrl}:{}),
          ...(typeof block.originalKind==='string'?{originalKind:block.originalKind}:{}),
          ...(block.originalClassification?{originalClassification:block.originalClassification}:{}),
          ...(Number.isInteger(block.originalLevel)?{originalLevel:block.originalLevel}:{}),
          ...(block.typography&&typeof block.typography==='object'?{typography:block.typography}:{}),
          ...(block.geometry&&typeof block.geometry==='object'?{geometry:block.geometry}:{}),
          ...(block.classification&&typeof block.classification==='object'?{classification:block.classification}:{}),
          ...(typeof block.rawText==='string'?{rawText:block.rawText}:{}),
          ...(inlineOf(block,text)?{inline:inlineOf(block,text)}:{}),
          startsMidParagraph:flag(block.startsMidParagraph),
          endsMidParagraph:flag(block.endsMidParagraph)
        };
      });
  }
  // Match a page suffix against the next page's prefix in linear time.
  function boundaryOverlap(previous,next) {
    const length=Math.min(previous.length,next.length);
    const prefix=new Uint32Array(length);
    let matched=0;
    for(let i=1;i<length;i++){
      while(matched&&next[i]!==next[matched])matched=prefix[matched-1];
      if(next[i]===next[matched])matched++;
      prefix[i]=matched;
    }
    matched=0;
    for(let i=previous.length-length;i<previous.length;i++){
      while(matched&&previous[i]!==next[matched])matched=prefix[matched-1];
      if(previous[i]===next[matched])matched++;
    }
    return matched;
  }
  function observedLeaf(ref,page) {
    const {node,ranges}=ref;
    const row=page?.originalEvidence?.nodes?.[node];
    if(row?.type!==3||typeof row.value!=='string'||!row.liveNode||ranges?.length!==1)return null;
    const [start,end]=ranges[0];
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start||
       end>row.value.length||!row.visibility?.ranges?.some(([a,b])=>a===start&&b===end))return null;
    return {node,liveNode:row.liveNode,value:row.value,start,end};
  }
  function observedEdges(block,page) {
    if(!block.witness?.length)return null;
    const ranges=block.witness.map(ref=>observedLeaf(ref,page));
    if(ranges.some(range=>!range))return null;
    const texts=ranges.map(({value,start,end})=>value.slice(start,end));
    if(texts.join('')!==block.text)return null;
    const tree=block.contentTree;
    let inlineParagraph=false;
    if(tree?.type==='element'&&tree.tag==='p'){
      let index=0;
      const matches=node=>node.type==='text'?node.text===texts[index++]:
        node.type==='element'&&['em','strong','span','b','i'].includes(node.tag)&&
        !node.attrs?.id&&!node.attrs?.name&&(node.children||[]).every(matches);
      inlineParagraph=tree.children?.every(matches)&&index===texts.length;
    }
    if(ranges.length>1&&!inlineParagraph)return null;
    const keys=new Set(ranges.map(range=>range.liveNode));
    return {first:ranges[0],last:ranges.at(-1),multiple:ranges.length>1,inlineParagraph,keys,
      unique:keys.size===ranges.length};
  }
  function rangeSeam(previous,next,page,previousPage) {
    const left=previous.observedEdges?.last,right=next.observedEdges?.first;
    if(!left||!right||!page?.sourceUrl||page.sourceUrl!==previousPage?.sourceUrl||
       left.liveNode!==right.liveNode||left.value!==right.value)return null;
    if(left.start===right.start&&left.end===right.end)
      return {mode:'paragraph',source:'same-live-node-repeat',uncertain:false,
        evidence:'same-range-recorded-again'};
    if(right.start<=left.start||right.start<(left.outputStart??left.start)||
       right.start>left.end||right.end<=left.end)return null;
    const overlap=left.end-right.start;
    if(previous.observedEdges.multiple||next.observedEdges.multiple){
      if(overlap||!previous.observedEdges.inlineParagraph||!next.observedEdges.inlineParagraph||
         !previous.contentTree||!next.contentTree||!previous.observedEdges.unique||!next.observedEdges.unique||
         [...next.observedEdges.keys].some(key=>key!==right.liveNode&&previous.observedEdges.keys.has(key))||
         Object.entries(next.contentTree.attrs||{}).some(([key,value])=>previous.contentTree.attrs?.[key]!==value)||
         next.contentTree.attrs?.id||next.contentTree.attrs?.name||
         next.source?.attrs?.id||next.source?.attrs?.name)return null;
      return {mode:'join',source:'same-live-node-inline-edge',uncertain:false,
        evidence:'same-observed-node-and-utf16-ranges',
        continuity:{previous:{node:left.node,range:[left.start,left.end]},
          next:{node:right.node,range:[right.start,right.end]}}};
    }
    if(overlap&&!next.contentTree)return null;
    return {mode:'join',source:overlap?'same-live-node-overlap':'same-live-node-contiguous',
      uncertain:false,evidence:'same-observed-node-and-utf16-ranges',
      ...(overlap?{omitted:{node:right.node,range:[right.start,left.end]},
        retained:{node:left.node,range:[right.start,left.end]}}:{})};
  }
  function trimTreePrefix(node,state) {
    if(node.type==='text'){
      const count=Math.min(state.remaining,node.text.length);
      state.remaining-=count;
      return {...node,text:node.text.slice(count)};
    }
    return {...node,children:(node.children||[]).map(child=>trimTreePrefix(child,state))};
  }
  // The reader's paragraph-level data-offset is layout geometry. Only word
  // spans inside a split paragraph carry the textual coordinates used here.
  const decimal = value => typeof value==='string'&&/^\d+$/.test(value)&&
    Number.isSafeInteger(Number(value))?Number(value):null;
  const attrsOf = row => Object.fromEntries(row?.attributes||[]);
  const sameAttrs = (left,right) => Object.keys(left||{}).length===Object.keys(right||{}).length&&
    Object.entries(left||{}).every(([key,value])=>right?.[key]===value);
  function doubanPage(page,book) {
    const rows=page.originalEvidence?.nodes;
    if(!book||!rows?.length)return null;
    const children=rows.map(()=>[]);
    const paragraphs=new Map();
    let markers=0;
    for(const [index,row] of rows.entries()){
      if(row.parent>=0)children[row.parent]?.push(index);
      if(row.type!==1)continue;
      const attrs=attrsOf(row);
      if(currentBox({attrs}))markers++;
      if(row.name==='p'&&attrs['data-pid']){
        const pid=attrs['data-pid'];
        paragraphs.set(pid,paragraphs.has(pid)?null:index);
      }
    }
    const root=rows[0],attrs=attrsOf(root);
    const pagination=decimal(attrs['data-pagination']);
    if(markers!==1||root.name!=='div'||root.parent!==-1||root.excluded||
       !currentBox({attrs})||pagination===null)return null;
    return {rows,children,paragraphs,pagination};
  }

  function doubanFragment(block,observed) {
    const {source,contentTree:tree}=block;
    const attrs=source?.attrs;
    const pid=attrs?.['data-pid'];
    if(!/^\d+$/.test(pid||'')||source.tag!=='p'||tree?.tag!=='p'||
       !hasClass(source,'paragraph')||hasClass(source,'quote')||
       !sameAttrs(attrs,tree.attrs)||attrs.id||attrs.name||attrs.role)
      return {issue:'invalid-paragraph-identity-or-structure'};
    const {rows,children,paragraphs,pagination}=observed;
    const index=paragraphs.get(pid),raw=rows[index];
    const scope=source.ancestors?.find(currentBox);
    if(!raw||raw.excluded||!sameAttrs(attrs,attrsOf(raw))||
       decimal(scope?.attrs?.['data-pagination'])!==pagination)
      return {issue:'ambiguous-or-conflicting-original-paragraph'};
    const chain=[];
    for(let i=raw.parent;i>=0;i=rows[i].parent)chain.push(i);
    if(chain.at(-1)!==0||chain.some(i=>rows[i].excluded||rows[i].name!=='div')||
       !chain.some(i=>hasClass({attrs:attrsOf(rows[i])},'content')))
      return {issue:'unexpected-paragraph-scope'};
    const chapters=new Set([source.chapterId,...[index,...chain].map(i=>
      attrsOf(rows[i])['data-chapter-id'])].filter(Boolean));
    if(chapters.size>1)return {issue:'conflicting-original-chapter'};
    const chapter=chapters.values().next().value;
    const visible = i => rows[i].excluded?'':
      (rows[i].visibility?.ranges||[]).map(([a,b])=>rows[i].value.slice(a,b)).join('');
    const wrapper = node => node?.tag==='dfn'&&sameAttrs(node.attrs,{splited:''});
    const word = node => node?.tag==='span'&&hasClass(node,'word')&&
      Object.keys(node.attrs).every(key=>['class','data-offset','data-length'].includes(key));
    const plain = row => !row.pseudo?.length&&!row.omitted?.length;
    const original=children[index].filter(i=>rows[i].type!==3||visible(i));
    const split=original[0];
    if(!plain(raw)||original.length!==1||rows[split].excluded||!plain(rows[split])||
       !wrapper({tag:rows[split].name,attrs:attrsOf(rows[split])})||
       tree.children?.length!==1||!wrapper(tree.children[0]))
      return {issue:'unsupported-split-wrapper'};
    const tokens=[];
    for(const i of children[split]){
      const row=rows[i];
      const token={tag:row.name,attrs:attrsOf(row)};
      if(row.excluded==='hidden-or-outside'||row.type===3&&!visible(i))continue;
      // A retained superscript shell may have no accessible text. Certify only
      // the word coordinates; exact derived-tree and block comparisons below
      // still reject any visible content outside the certified tokens.
      if(row.type===1&&row.name==='sup'&&!row.excluded&&plain(row)&&
         sameAttrs(token.attrs,{})&&children[i].length===1&&children[i].every(j=>
           [1,3].includes(rows[j].type)&&rows[j].excluded==='hidden-or-outside'&&
           !rows[j].value&&!rows[j].visibility?.ranges?.length&&!children[j].length))continue;
      if(!word(token)||!plain(row)||children[i].some(j=>rows[j].type!==3))
        return {issue:'unsupported-word-content'};
      if(row.excluded)continue;
      const value=children[i].map(visible).join('');
      if(value)tokens.push({...token,value});
    }
    const derived=tree.children[0].children?.filter(node=>!word(node)||node.children?.length!==0);
    if(!tokens.length||derived?.length!==tokens.length)return {issue:'word-count-mismatch'};
    let start,end;
    const text=[];
    for(const [i,token] of tokens.entries()){
      const node=derived[i];
      const offset=decimal(token.attrs['data-offset']),length=decimal(token.attrs['data-length']);
      if(!word(node)||!sameAttrs(token.attrs,node.attrs)||
         !node.children?.every(child=>child.type==='text')||
         node.children.map(child=>child.text).join('')!==token.value)
        return {issue:'derived-word-mismatch'};
      if(offset===null||length!==token.value.length||!Number.isSafeInteger(offset+length)||
         (i&&offset!==end))return {issue:'invalid-word-interval'};
      start??=offset;
      end=offset+length;
      text.push(token.value);
    }
    if(text.join('')!==block.text)return {issue:'block-text-mismatch'};
    return {pid,start,end,tokens:tokens.length,...(chapter?{chapter}:{})};
  }

  function doubanSeam(left,right,page,previousPage,context) {
    if(!context||(!context.leftBook&&!context.rightBook))return null;
    const {leftBook,rightBook,leftPage,rightPage}=context;
    if(!leftPage&&!rightPage&&!previousPage?.originalEvidence&&!page?.originalEvidence)return null;
    const bookMatch=Boolean(leftBook&&leftBook===rightBook&&page.sourceUrl===previousPage.sourceUrl);
    const previous=leftPage?doubanFragment(left,leftPage):{issue:'missing-current-page'};
    const next=rightPage?doubanFragment(right,rightPage):{issue:'missing-current-page'};
    const pidMatch=previous.pid&&next.pid?previous.pid===next.pid:null;
    const douban={bookMatch,pidMatch,pagination:[leftPage?.pagination??null,rightPage?.pagination??null],
      previous,next};
    const decision=(state,evidence)=>({mode:state==='PROVEN_JOIN'?'join':'paragraph',
      source:'douban-paragraph-offset',uncertain:state==='REVIEW',state,evidence,douban});
    if(!bookMatch)return decision('PROVEN_SEPARATE','reader-or-book-conflict');
    if(!leftPage||!rightPage||rightPage.pagination!==leftPage.pagination+1||
       context.repeated)return decision('REVIEW','unverified-physical-page-sequence');
    if(previous.issue||next.issue)return decision('REVIEW','unverified-word-interval');
    if(previous.chapter&&next.chapter&&previous.chapter!==next.chapter)
      return decision('PROVEN_SEPARATE','different-original-chapters');
    if(!pidMatch)return decision('PROVEN_SEPARATE','different-reader-paragraphs');
    if(previous.end!==next.start)return decision('REVIEW','noncontiguous-paragraph-offsets');
    if(left.contentTree.visual?.direction!==right.contentTree.visual?.direction||
       left.contentTree.visual?.writingMode!==right.contentTree.visual?.writingMode||
       attrsDifferForRendering(left.contentTree.attrs,right.contentTree.attrs))
      return decision('REVIEW','conflicting-paragraph-presentation');
    return decision('PROVEN_JOIN','douban-proven-paragraph-offset');
  }

  function attrsDifferForRendering(left,right) {
    const layout=new Set(['data-offset','data-height','style']);
    return !sameAttrs(Object.fromEntries(Object.entries(left).filter(([key])=>!layout.has(key))),
      Object.fromEntries(Object.entries(right).filter(([key])=>!layout.has(key))));
  }

  function decideSeam(previous,next,page,previousPage,context) {
    if(page?.joinPrevious==='join'||page?.joinPrevious==='paragraph') {
      return {mode:page.joinPrevious,source:'manual',uncertain:false,evidence:'user-override'};
    }
    if(!previous||!next||previous.kind!=='paragraph'||next.kind!=='paragraph') {
      return {mode:'paragraph',source:'structure',uncertain:false,evidence:'different-block-types'};
    }
    const id1=previous.source?.paragraphId;
    const id2=next.source?.paragraphId;
    {
      const chapter1=previous.source?.chapterId;
      const chapter2=next.source?.chapterId;
      if(chapter1 && chapter2 && chapter1!==chapter2) {
        return {mode:'paragraph',source:'different-chapter-ids',uncertain:true,evidence:'chapter-scope-conflict'};
      }
      const proof=rangeSeam(previous,next,page,previousPage);
      if(proof&&(!id1||!id2||id1===id2))return proof;
      const readerProof=(!id1||!id2||id1===id2)&&doubanSeam(context?.leftBlock||previous,next,page,previousPage,context);
      if(readerProof?.mode==='join'&&context.leftBlock.contentTree?.attrs!==previous.contentTree?.attrs&&
         (!previous.contentTree||previous.contentTree.tag!=='p'||
          attrsDifferForRendering(previous.contentTree.attrs||{},context.leftBlock.contentTree.attrs)))
        return {...readerProof,mode:'paragraph',state:'REVIEW',uncertain:true,
          evidence:'incompatible-previous-join'};
      if(readerProof)return readerProof;
      if(id1&&id2&&id1===id2) {
        const matching=boundaryOverlap(previous.text,next.text);
        if(matching) {
          // Could be a repeated recording of a partially overlapping reader page.
          return {mode:'paragraph',source:'matching-id-overlapping-text',uncertain:true,
            evidence: Array.from(next.text.slice(0,matching)).filter(char=>/[\p{L}\p{N}]/u.test(char)).length<2?
              'weak-text-match':'text-only-overlap',matchingUnits:matching};
        }
        if(previous.hasLiveEvidence||next.hasLiveEvidence)
          return {mode:'paragraph',source:'unverified-paragraph-id',uncertain:true,evidence:'identity-without-matching-node-range'};
        // A matching DOM attribute is strong evidence, but this reader has not
        // been shown to use stable *original* paragraph IDs across page turns.
        return {mode:'join',source:'matching-paragraph-id',uncertain:true,
          evidence:'matching-unverified-reader-id'};
      }
      if(id1&&id2)return {mode:'paragraph',source:'different-paragraph-ids',
        uncertain:previous.endsMidParagraph===true || next.startsMidParagraph===true,
        evidence:'conflicting-explicit-source-ids'};
    }
    const ending=previous.endsMidParagraph,starting=next.startsMidParagraph;
    if((previous.witness||next.witness||previous.hasLiveEvidence||next.hasLiveEvidence)&&
       (ending===true||starting===true))
      return {mode:'paragraph',source:'offline-unproven-continuation',uncertain:true,
        evidence:'clipping-without-matching-source-identity'};
    if(ending===true && starting===true) {
      return {mode:'join',source:'dom-both-sides-clipped',uncertain:true,evidence:'viewport-heuristic'};
    }
    if(ending===true && starting===false) {
      return {mode:'join',source:'dom-previous-page-clipped',uncertain:true,evidence:'viewport-heuristic'};
    }
    if(ending===false && starting===true) {
      return {mode:'paragraph',source:'conflicting-dom-boundaries',uncertain:true,evidence:'viewport-heuristic'};
    }
    if(ending===false && starting===false) {
      return {mode:'paragraph',source:'dom-complete-paragraph',
        uncertain:page?.pageEvidence?.reader===true,evidence:'dom-boundaries'};
    }
    if(ending===true || starting===true) {
      return {mode:'join',source:'partial-dom-boundary',uncertain:true,evidence:'incomplete-dom-boundaries'};
    }
    return {mode:'paragraph',source:'unknown-markup',uncertain:true,evidence:'no-boundary-evidence'};
  }
  function physicalRole(block) {
    const attrs=block.source?.attrs||{};
    const token=(value,name)=>String(value||'').split(/\s+/).includes(name);
    if(token(attrs.role,'doc-pagebreak')||token(attrs['epub:type'],'pagebreak'))return 'print-page-number';
    for(const source of [block.source,...(block.source?.ancestors||[])]){
      if(token(source?.attrs?.class,'running-header'))return 'running-header';
      if(token(source?.attrs?.class,'running-footer'))return 'running-footer';
    }
    return null;
  }
  function addressable(node) {
    return node?.type==='element'&&(node.tag==='a'||node.attrs?.id||node.attrs?.href||
      ['doc-noteref','doc-footnote'].includes(node.attrs?.role)||
      ['noteref','footnote'].includes(node.attrs?.['epub:type'])||node.children?.some(addressable));
  }
  function excludedDecoration(block) {
    const tree=block.contentTree;
    const media=tree?.tag==='figure'&&tree.children?.length===1?tree.children[0]:tree;
    return block.kind==='figure'&&block.text==='[图像]'&&['img','canvas','svg'].includes(media?.tag)&&
      !media.media?.alt&&!media.media?.encoded&&media.attrs?.['aria-hidden']==='true'&&
      (media.attrs.role==='presentation'||media.attrs.role==='none');
  }
  function doubanBook(page) {
    if(page.pageEvidence?.reader!==true||page.pageEvidence?.region?.method!=='current-marker')return null;
    try {
      const url=new URL(page.sourceUrl);
      if(url.protocol==='https:'&&['read.douban.com','reader.douban.com'].includes(url.hostname))
        return url.pathname.match(/^\/reader(\/ebook\/\d+\/)$/)?.[1]||null;
    }catch(_){}
    return null;
  }
  const hasClass=(node,name)=>String(node?.attrs?.class||'').split(/\s+/).includes(name);
  const currentBox=node=>hasClass(node,'page')&&hasClass(node,'curr-page');
  function doubanAnnotationCounterCount(block,book) {
    const source=block.source,tree=block.contentTree;
    const parent=source?.ancestors?.[0];
    const layoutAttrs=node=>Object.keys(node.attrs||{}).every(name=>name==='class'||name==='style');
    if(!book||block.kind!=='paragraph'||source?.tag!=='div'||tree?.tag!=='div'||
       parent?.tag!=='div'||!currentBox(parent)||!hasClass(source,'annotation-counter-layer')||
       !hasClass(tree,'annotation-counter-layer')||!layoutAttrs(source)||!layoutAttrs(tree))return 0;
    const counts=[];
    for(const badge of tree.children||[]){
      if(badge.type==='text'&&!badge.text.trim())continue;
      if(badge.type!=='element'||badge.tag!=='a'||!hasClass(badge,'annotation-counter')||
         !layoutAttrs(badge)||!badge.children?.length||!badge.children.every(child=>child.type==='text'))return 0;
      const label=badge.children.map(child=>child.text).join('');
      if(!/^[0-9]+$/.test(label))return 0;
      counts.push(label);
    }
    return counts.join('')===block.text.trim()?counts.length:0;
  }
  function doubanRole(block,book) {
    if(!book)return null;
    const source=block.source,ancestors=source?.ancestors||[],tree=block.contentTree;
    if(block.kind==='heading'&&source?.tag==='h3'&&hasClass(ancestors[0],'hd')&&currentBox(ancestors[1])&&
       tree?.children?.length===1){
      const link=tree.children[0];
      if(link.tag==='a'&&link.attrs?.href===book&&Object.keys(link.attrs).every(k=>k==='href'||k==='target')&&
         link.children?.length&&link.children.every(child=>child.type==='text'))return 'douban-running-header';
    }
    if(block.kind==='paragraph'&&source?.tag==='div'&&hasClass(source,'ft')&&currentBox(ancestors[0])&&
       /^[0-9]{1,8}$/.test(block.text.trim())&&tree?.children?.length&&
       tree.children.every(child=>child.type==='text')&&
       (!source.attrs.id||source.attrs.id==='page-captain'))return 'douban-print-page-number';
    if(block.kind==='figure'&&tree?.tag==='svg'&&block.text==='[图像]'&&!tree.media?.encoded&&!tree.media?.alt&&
       hasClass(ancestors[0],'note-dot')&&hasClass(ancestors[0],'hot-note')&&hasClass(ancestors[1],'note')&&
       hasClass(ancestors[2],'page-marking-container')&&ancestors.slice(3).some(currentBox))
      return 'douban-annotation-overlay-icon';
    return null;
  }
  function merge(rawPages) {
    const result=[],seams=[];
    const pages=Array.isArray(rawPages)?rawPages:[];
    const blocks=pages.map(blocksOf), exclusions=[],reviews=[];
    const books=pages.map(doubanBook);
    const observedPages=pages.map((page,i)=>doubanPage(page,books[i]));
    const pageCounts=new Map();
    const pageKeys=observedPages.map((observed,i)=>{
      if(!observed)return null;
      const key=JSON.stringify([books[i],observed.pagination]);
      pageCounts.set(key,(pageCounts.get(key)||0)+1);
      return key;
    });
    const readerRoles=blocks.map((items,i)=>items.map(block=>doubanRole(block,books[i])));
    const knownPageAnchorReferenced=blocks.some(items=>items.some(block=>{
      function references(node) {
        return node?.type==='element'&&(/#page-captain$/.test(node.attrs?.href||'')||
          node.children?.some(references));
      }
      return references(block.contentTree);
    }));
    const edge=(items,role)=>role==='running-footer'?items?.at(-1):items?.[0];
    function repeatedAtEdge(block,index,role,matchRole) {
      const page=pages[index];
      const fingerprint=page.pageEvidence?.fingerprint;
      if(!page.sourceUrl||!fingerprint||block.text.trim().length>80||
         edge(blocks[index],role)!==block)return false;
      return [index-1,index+1].some(neighbor=>{
        const other=pages[neighbor],match=edge(blocks[neighbor],role);
        return other?.sourceUrl===page.sourceUrl&&other.pageEvidence?.fingerprint&&
          other.pageEvidence.fingerprint!==fingerprint&&match?.text===block.text&&
          match.source?.chapterId===block.source?.chapterId&&matchRole(match);
      });
    }
    let pagesUsed=0,previousPage=null,previousIndex=-1,previousTailExcluded=false,previousTail=null;
    for(let i=0;i<pages.length;i++) {
      const page=pages[i];
      const next=blocks[i].filter((block,index)=>{
        const role=physicalRole(block), atEdge=index===0||index===blocks[i].length-1;
        const number=/^[0-9０-９]{1,8}$/.test(block.text.trim());
        const hasLinks=addressable(block.contentTree)||block.source?.attrs?.id||block.source?.attrs?.href||
          block.source?.ancestors?.some(ancestor=>ancestor.tag==='a');
        let reason=block.omitOutput?'manual-output-exclusion':null;
        const counterCount=doubanAnnotationCounterCount(block,books[i]);
        if(!reason&&counterCount&&!block.originalKind&&block.classification?.method!=='manual')
          reason='douban-annotation-counter';
        const readerRole=readerRoles[i][index];
        if(!reason&&!block.originalKind&&readerRole){
          if(readerRole==='douban-running-header'&&
             repeatedAtEdge(block,i,'running-header',match=>doubanRole(match,books[i])===readerRole)&&
             !block.source?.attrs?.id&&!block.contentTree?.attrs?.id)reason=readerRole;
          if(readerRole==='douban-print-page-number'&&
             !(block.source?.attrs?.id&&knownPageAnchorReferenced)&&
             blocks[i].slice(index+1).every(after=>hasClass(after.source,'annotation-counter-layer')||
               doubanRole(after,books[i])==='douban-annotation-overlay-icon')&&
             [i-1,i+1].some(neighbor=>books[neighbor]===books[i]&&pages[neighbor].sourceUrl===page.sourceUrl&&
               pages[neighbor].pageEvidence.fingerprint&&
               pages[neighbor].pageEvidence.fingerprint!==page.pageEvidence.fingerprint&&
               readerRoles[neighbor].some((candidate,j)=>candidate===readerRole&&
                 Number(blocks[neighbor][j].text)-Number(block.text)===neighbor-i)))reason=readerRole;
          if(readerRole==='douban-annotation-overlay-icon'&&!hasLinks)reason=readerRole;
        }
        if(!reason&&!block.originalKind&&!hasLinks){
          if(role==='print-page-number'&&number&&atEdge)reason=role;
          else if(role?.startsWith('running-')&&
            repeatedAtEdge(block,i,role,match=>physicalRole(match)===role))reason=role;
          else if(excludedDecoration(block))reason='explicitly-decorative-media';
        }
        const location={page:i+1,block:index+1,path:block.source?.path||'',witness:block.witness||[]};
        if(reason)exclusions.push({...location,code:'reading-output-excluded',detail:reason,
          ...(reason==='douban-annotation-counter'?{counterCount}:{})});
        else if(hasClass(block.source,'annotation-counter-layer')||hasClass(block.contentTree,'annotation-counter-layer'))
          reviews.push({...location,code:'reading-output-review',detail:'possible-annotation-counter'});
        else if(!hasLinks||readerRole){
          const repeatedHeading=block.kind==='heading'&&atEdge&&
            ['running-header','running-footer'].some(position=>
              repeatedAtEdge(block,i,position,match=>match.kind==='heading'));
          const review=readerRole||role||(number&&atEdge?'unverified-edge-number':
            repeatedHeading?'unverified-running-heading':
            block.kind==='figure'&&block.text==='[图像]'?'unresolved-media-purpose':null);
          if(review)reviews.push({...location,code:'reading-output-review',detail:review});
        }
        return !reason;
      });
      if(!next.length) continue;
      const tailExcluded=next.at(-1)!==blocks[i].at(-1);
      const tail={...next.at(-1)};
      pagesUsed++;
      const hasLiveEvidence=page.originalEvidence?.nodes?.some(row=>row.liveNode)===true;
      for(const block of next) {
        block.rawText ||= block.text;
        block.observedEdges=observedEdges(block,page);
        block.hasLiveEvidence=hasLiveEvidence;
        block.provenance=[{page:i+1,source:block.source||null,
          rawText:typeof block.rawText==='string'?block.rawText:block.text,
          contentTree:block.contentTree||null,
          ...(block.witness?{witness:block.witness}:{}),
          typography:block.typography||null,classification:block.classification||null}];
      }
      if(result.length&&previousIndex===i-1) {
        const old=result[result.length-1], first=next[0];
        let decision=decideSeam(old,first,page,previousPage,{
          leftBlock:previousTail,leftBook:books[i-1],rightBook:books[i],
          leftPage:observedPages[i-1],rightPage:observedPages[i],
          repeated:pageCounts.get(pageKeys[i-1])>1||pageCounts.get(pageKeys[i])>1
        });
        if((previousTailExcluded||first!==blocks[i][0])&&decision.source!=='manual'&&
           decision.evidence!=='same-observed-node-and-utf16-ranges'&&decision.source!=='douban-paragraph-offset'&&
           old.kind==='paragraph'&&first.kind==='paragraph')
          decision={mode:'paragraph',source:'unverified-after-pagination-cleanup',uncertain:true,
            evidence:'no-proven-contiguous-source-range'};
        seams.push({page:i+1,...decision,
          previous:old.text.slice(-35),next:first.text.slice(0,35),
          previousParagraphId:old.source?.paragraphId||null,
          nextParagraphId:first.source?.paragraphId||null,
          ...(decision.omitted?{omitted:{...decision.omitted,page:i+1},
            retained:{...decision.retained,page:old.provenance.at(-1).page}}:{}),
          previousPageFingerprint:previousPage?.pageEvidence?.fingerprint||null,
          nextPageFingerprint:page?.pageEvidence?.fingerprint||null});
        if(decision.mode==='join' && old.kind==='paragraph' && first.kind==='paragraph') {
          if(decision.omitted){
            const count=decision.omitted.range[1]-decision.omitted.range[0];
            first.text=first.text.slice(count);
            first.contentTree=trimTreePrefix(first.contentTree,{remaining:count});
            delete first.inline;
            first.provenance[0].witness=[{node:decision.omitted.node,
              ranges:[[decision.omitted.range[1],first.observedEdges.first.end]]}];
          }
          old.text+=first.text;
          old.observedEdges=first.observedEdges;
          if(decision.omitted)old.observedEdges.last.outputStart=decision.omitted.range[1];
          old.hasLiveEvidence=first.hasLiveEvidence;
          old.endsMidParagraph=first.endsMidParagraph;
          old.provenance.push(...first.provenance);
          if(old.contentTree?.type==='element'&&first.contentTree?.type==='element'&&
             ['p','div','span'].includes(old.contentTree.tag)&&['p','div','span'].includes(first.contentTree.tag)) {
            const rightChildren=first.contentTree.children||[];
            const leftWeight=old.typography?.container?.fontWeight??old.contentTree.visual?.fontWeight;
            const rightWeight=first.typography?.container?.fontWeight??first.contentTree.visual?.fontWeight;
            // Text leaves have no visual fields. Preserve the removed right root's
            // weight around its bare text when it differs from the surviving root.
            const parts=rightWeight!==leftWeight&&typeof rightWeight==='number'&&rightWeight>=1&&rightWeight<=1000 ?
              rightChildren.map(child=>child.type==='text'||child.type==='generated'?
                {type:'element',tag:'span',visual:{fontWeight:rightWeight},children:[child]}:child) : rightChildren;
            old.contentTree={...old.contentTree,children:[...(old.contentTree.children||[]),...parts]};
          } else delete old.contentTree;
          if(Array.isArray(old.inline) && Array.isArray(first.inline)) {
            old.inline=[...old.inline,...first.inline];
          } else {
            delete old.inline; // Never emit mismatched markup.
          }
          next.shift();
        }
      }
      result.push(...next);
      previousPage=page;
      previousIndex=i;
      previousTailExcluded=tailExcluded;
      previousTail=tail;
    }
    return {text:result.map(block=>block.text).join('\n'),blocks:result,pages:pagesUsed,seams,
      auditEvents:[...pages.flatMap((p,i)=>(p.audit?.events||[]).map(e=>({page:i+1,...e}))),
        ...exclusions,...reviews],
      uncertainSeams:seams.filter(seam=>seam.uncertain)};
  }
  function exactDuplicate() {return 0;}
  const api=Object.freeze({merge,blocksOf,decideSeam,exactDuplicate});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else global.CopyFreeStitch=api;
})(typeof globalThis==='object'?globalThis:this);
