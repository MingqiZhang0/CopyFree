'use strict';

const CopyFreeRebuild = (() => {
  const terminals = new Set(['p','h1','h2','h3','h4','h5','h6','li','pre','table']);
  const unsupported = new Set(['img','svg','canvas','figure']);
  const missing = reason => ({reason});

  function readerCurrentPage(page, rows) {
    const evidence=page?.pageEvidence;
    if(evidence?.reader!==true||evidence.hasCurrentPage!==true||
       evidence.region?.method!=='current-marker'||!evidence.currentPagePath||
       evidence.region.path!==evidence.currentPagePath)
      return false;
    try {
      const url=new URL(page.sourceUrl);
      if(url.protocol!=='https:'||!['read.douban.com','reader.douban.com'].includes(url.hostname)||
         !/^\/reader\/ebook\/\d+\/$/.test(url.pathname))return false;
    }catch(_){return false;}
    const isCurrent=row=>{
      const classes=row.attributes?.find(([name])=>name==='class')?.[1].split(/\s+/);
      return classes?.includes('page')&&classes.includes('curr-page');
    };
    const root=rows[0];
    return root.name==='div'&&root.parent===-1&&!root.excluded&&isCurrent(root)&&
      /^\d+$/.test(root.attributes.find(([name])=>name==='data-pagination')?.[1])&&
      rows.filter(isCurrent).length===1;
  }

  const plainHtml = row => row.namespace==='http://www.w3.org/1999/xhtml'&&
    row.shadow==='unobserved'&&row.omitted?.length===0&&row.pseudo?.length===0;

  function readerStar(index, rows, children, styles) {
    const row=rows[index], style=styles[row.styleId];
    if(row.name!=='sup'||row.excluded||!plainHtml(row)||row.attributes?.length!==0||
       row.value!==undefined||row.visibility!==undefined||children[index].length!==1||
       style?.cursor!=='pointer'||style.content!=='normal'||style.display!=='inline-block'||
       !/^url\("https:\/\/static\.arkread\.com\/ark\/pics\/reader\/icon-asterisk(?:\.[a-z0-9-]+)?\.svg"\)$/.test(style['background-image']))
      return false;
    const child=children[index][0], stub=rows[child];
    // A redacted observation stub carries position and a reason only.
    return stub.type===1&&stub.excluded==='hidden-or-outside'&&children[child].length===0&&
      Object.keys(stub).every(key=>['type','parent','index','domIndex','excluded'].includes(key));
  }

  function readerStars(rows, nodes, children, styles, page) {
    const omitted=new Set();
    const events=[];
    if(!readerCurrentPage(page,rows))return {omitted,events};
    for(const [index,wrapper] of nodes.entries()){
      if(wrapper?.tag!=='dfn'||wrapper.attrs.splited!==''||
         rows[index].attributes.length!==1||!plainHtml(rows[index]))continue;
      const parent=rows[index].parent, paragraph=nodes[parent];
      if(paragraph?.tag!=='p'||!paragraph.attrs.class?.split(/\s+/).includes('paragraph')||
         !/^\d+$/.test(paragraph.attrs['data-pid']||'')||
         children[parent].some(i=>i!==index&&(nodes[i]?.type!=='text'||nodes[i].text)))continue;
      let ancestor=rows[parent].parent, insideContent=false;
      while(ancestor>0&&nodes[ancestor]?.tag==='div'){
        insideContent ||= nodes[ancestor].attrs.class?.split(/\s+/).includes('content');
        ancestor=rows[ancestor].parent;
      }
      if(ancestor!==0||!insideContent)continue;
      const stars=children[index].filter(i=>nodes[i]?.tag==='sup');
      if(!stars.length)continue;
      let end=null, count=0;
      const valid=children[index].every(i=>{
        if(nodes[i]?.tag==='sup')return readerStar(i,rows,children,styles);
        const word=nodes[i], attrs=word?.attrs;
        if(word?.tag!=='span'||!plainHtml(rows[i])||attrs.class!=='word'||
           rows[i].attributes.length!==3||!/^\d+$/.test(attrs['data-offset']||'')||
           !/^\d+$/.test(attrs['data-length']||'')||
           !children[i].every(j=>nodes[j]?.type==='text'))return false;
        const start=Number(attrs['data-offset']), length=Number(attrs['data-length']);
        if(!length||!Number.isSafeInteger(start+length)||(end!==null&&start!==end)||
           length!==children[i].map(j=>nodes[j].text).join('').length)return false;
        end=start+length;
        count++;
        return true;
      });
      // Leave mixed wrappers intact, including superscripts whose role is unclear.
      const certified=valid&&count>=2;
      if(certified)stars.forEach(i=>omitted.add(i));
      events.push({code:certified?'offline-reader-star-omitted':'offline-reader-star-review',
        node:index,count:stars.length});
    }
    return {omitted,events};
  }

  function analyze(evidence, styles, {legacyQuote=false, reader=false, page}={}) {
    if(!evidence?.nodes?.length)return missing('no-original-observations');
    const rows=evidence.nodes;
    const children=rows.map(()=>[]);
    const nodes=rows.map((row,index)=>{
      if(row.parent>=0)children[row.parent].push(index);
      if(row.excluded)return null;
      if(row.type===3)return {type:'text',text:row.visibility.ranges.map(([a,b])=>row.value.slice(a,b)).join('')};
      const css=styles[row.styleId];
      if(!css)return null;
      return {type:'element',tag:row.name,attrs:Object.fromEntries(row.attributes),children:[],
        visual:{fontSizePx:parseFloat(css['font-size']),fontWeight:parseFloat(css['font-weight']),
          fontStyle:css['font-style'],verticalAlign:css['vertical-align'],
          textDecoration:css['text-decoration-line'],whiteSpace:css['white-space'],
          textAlign:css['text-align'],direction:css.direction,
          textIndent:css['text-indent'],lineHeight:css['line-height'],marginTop:css['margin-top'],
          marginBottom:css['margin-bottom'],letterSpacing:css['letter-spacing'],writingMode:css['writing-mode']}};
    });
    const generated=rows.map(row=>{
      if(row.excluded||row.type!==1)return [];
      return row.pseudo.flatMap(([position,content,styleId])=>{
        const style=styles[styleId];
        if(position==='marker'||style?.display==='none'||style?.visibility==='hidden'||
           style?.visibility==='collapse'||Number(style?.opacity)===0)return [];
        // CSS escapes and expressions require the existing capture-time parser.
        const literal=content.match(/^"([^"\\]*)"$/);
        return [{position,styleId,text:literal?.[1]??null}];
      });
    });
    if(rows.some((row,i)=>!row.excluded&&(!nodes[i]||
        (row.type===1&&unsupported.has(row.name)))))return missing('unsupported-runtime-structure');
    if(generated.some(items=>items.some(item=>item.text===null)))return missing('generated-content-unresolved');

    const selected=new Set();
    for(let i=0;i<rows.length;i++){
      const node=nodes[i];
      if(!node)continue;
      if(node.type==='element'&&terminals.has(node.tag)){
        let ancestor=rows[i].parent;
        while(ancestor>=0&&!['li','table'].includes(nodes[ancestor]?.tag))ancestor=rows[ancestor].parent;
        if(ancestor<0)selected.add(i);
      }
      if(node.type==='text'&&node.text.trim()) {
        let fallback=-1,parent=rows[i].parent;
        while(parent>=0&&!terminals.has(nodes[parent]?.tag)){
          if(fallback<0&&nodes[parent]?.tag==='div'&&styles[rows[parent].styleId]?.display==='block')
            fallback=parent;
          parent=rows[parent].parent;
        }
        if(parent<0){
          if(fallback<0)return missing('loose-reading-text');
          selected.add(fallback);
        }
      }
    }
    const candidates=[...selected].sort((a,b)=>a-b);
    if(candidates.some(index=>{
      for(let parent=rows[index].parent;parent>=0;parent=rows[parent].parent)
        if(selected.has(parent))return true;
      return false;
    }))return missing('nested-document-blocks');

    const stars=readerStars(rows,nodes,children,styles,page);
    function build(index, refs) {
      const node=nodes[index];
      if(!node||stars.omitted.has(index))return null;
      if(node.type==='text'){
        if(node.text)refs.push({node:index,ranges:rows[index].visibility.ranges.map(range=>[...range])});
        return node.text?node:null;
      }
      const pseudo=(position)=>generated[index].filter(item=>item.position===position&&item.text).map(item=>{
        refs.push({node:index,pseudo:position,styleId:item.styleId,basis:'computed-literal'});
        return {type:'generated',text:item.text,source:'::'+position};
      });
      return {...node,children:[...pseudo('before'),
        ...children[index].map(child=>build(child,refs)).filter(Boolean),...pseudo('after')]};
    }
    function textOf(node) {
      if(node.type==='text'||node.type==='generated')return node.text;
      if(node.tag==='br'||node.tag==='hr')return '\n';
      if(node.tag==='table'){
        const rows=[];
        function visit(child){
          if(child.type!=='element')return;
          if(child.tag==='tr')rows.push(child.children.filter(cell=>['td','th'].includes(cell.tag)).map(textOf).join('\t'));
          else child.children.forEach(visit);
        }
        visit(node);
        const caption=node.children.find(child=>child.tag==='caption');
        return [caption?textOf(caption):'',...rows].filter(Boolean).join('\n');
      }
      return node.children.map(textOf).join('');
    }
    const blocks=[];
    const baseline=candidates.map(i=>nodes[i]).find(n=>n.tag==='p'&&
      !n.attrs.class?.split(/\s+/).includes('quote'))?.visual.fontSizePx||16;
    for(const index of candidates) {
      const refs=[];
      const tree=build(index,refs);
      const text=textOf(tree);
      if(!text.trim())continue;
      const {tag,attrs,visual}=tree;
      const parents=[];
      let listParent=-1;
      for(let parent=rows[index].parent;parent>=0;parent=rows[parent].parent){
        parents.push({...nodes[parent],path:'offline:'+parent});
        if(listParent<0&&['ol','ul'].includes(nodes[parent]?.tag))listParent=parent;
      }
      const classes=attrs.class?.split(/\s+/)||[];
      const quote=reader&&tag==='p'&&classes.includes('paragraph')&&classes.includes('quote');
      let kind='paragraph',level;
      if(/^h[1-6]$/.test(tag)){kind='heading';level=Number(tag[1]);}
      else if(attrs.role==='heading'){kind='heading';level=Number(attrs['aria-level'])||2;}
      else if(quote&&legacyQuote&&visual.fontSizePx/baseline>=1.16&&visual.textAlign==='center'){
        kind='heading';level=3;
      }else if(quote&&!legacyQuote||parents.some(n=>n?.tag==='blockquote'))kind='quote';
      else if(tag==='pre'||tag==='table')kind=tag;
      else if(tag==='li'&&listParent>=0)kind='list-item';
      else if(tag==='li')return missing('list-context-unavailable');
      const ancestry=[tree,...parents].filter(Boolean);
      const identity=['data-paragraph-id','data-para-id','data-original-paragraph-id','data-source-paragraph-id']
        .flatMap(name=>ancestry.map(n=>n.attrs?.[name]?name+':'+n.attrs[name]:null)).find(Boolean);
      blocks.push({kind,...(level?{level}:{}),text,contentTree:tree,
        ...(kind==='list-item'?{listType:nodes[listParent].tag,listGroup:'offline-'+listParent}:{}),
        witness:refs,source:{tag,attrs,paragraphId:identity||null,
          ancestors:parents.filter(Boolean).map(parent=>({tag:parent.tag,attrs:parent.attrs,path:parent.path})),
          chapterId:ancestry.map(n=>n.attrs?.['data-chapter-id']).find(Boolean)||null},
        classification:{method:legacyQuote?'offline-legacy-quote-rule':'offline-observations',
          signals:[quote?'reader-quote-class':tag]},
        startsMidParagraph:rows[refs[0]?.node]?.visibility?.before||false,
        endsMidParagraph:rows[refs.at(-1)?.node]?.visibility?.after||false});
    }
    return blocks.length?{blocks,events:stars.events}:missing('no-rebuildable-blocks');
  }

  async function prepare(pages, unpack) {
    const decisions=[];
    const rebuilt=[];
    for(const [i,page] of pages.entries()){
      const result=page.originalEvidence?analyze(page.originalEvidence,await unpack(page),
        {reader:page.pageEvidence?.reader===true,page}):missing('historical-derived');
      // Keep existing output for unsupported or changed topology and record why.
      // The offline analyzer itself has no access to saved semantic blocks.
      const aligned=result.blocks&&result.blocks.length===page.blocks?.length&&
        result.blocks.every((block,index)=>block.text===page.blocks[index].text&&
          (!page.blocks[index].kind.startsWith('book-'))&&
          (block.kind===page.blocks[index].kind||block.kind==='quote'||page.blocks[index].originalKind===block.kind)&&
          (block.kind!=='heading'||block.level===(page.blocks[index].originalLevel||page.blocks[index].level)));
      if(!aligned){
        decisions.push({page:i+1,code:'offline-rebuild-fallback',detail:result.reason||'derived-structure-disagreement'});
        rebuilt.push(page);
        continue;
      }
      rebuilt.push({...page,...(result.events.length?{
        audit:{...page.audit,events:[...(page.audit?.events||[]),...result.events]}
      }:{}),blocks:result.blocks.map((block,index)=>{
        const saved=page.blocks[index];
        const rebuiltBlock={...block,source:saved.source||block.source};
        return saved.originalKind?{...rebuiltBlock,kind:saved.kind,level:saved.level,
          originalKind:saved.originalKind,classification:saved.classification}:rebuiltBlock;
      })});
    }
    return {pages:rebuilt,decisions};
  }

  return Object.freeze({analyze,prepare});
})();
if(typeof module==='object'&&module.exports)module.exports=CopyFreeRebuild;
