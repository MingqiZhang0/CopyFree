/* CopyFree v1.10 EPUB 3 structure-aware export: local-only, no runtime dependencies.
 * Reuses already-merged manual page records: no new extraction and no dedup.
 * ZIP writer intentionally uses STORE for broad Chromium compatibility.
 */
(function (root) {
  'use strict';
  const encoder = new TextEncoder();
  const encode = s => encoder.encode(String(s));
  const xmlSafe = s => String(s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/\r\n?/g, '\n');
  const escapeXml = s => xmlSafe(s).replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
  const fragment = s => escapeXml(s).replace(/\n/g, '<br/>');
  const crcTable = (() => {
    const result = new Uint32Array(256);
    for(let i=0;i<256;i++) {
      let x=i;
      for(let k=0;k<8;k++)x=(x&1)?(0xEDB88320^(x>>>1)):(x>>>1);
      result[i]=x>>>0;
    }
    return result;
  })();
  function crc32(buf) {
    let c=0xffffffff;
    for(const v of buf)c=crcTable[(c^v)&255]^(c>>>8);
    return (c^0xffffffff)>>>0;
  }
  const put16=(a,p,v)=>{a[p]=v&255;a[p+1]=(v>>>8)&255;};
  const put32=(a,p,v)=>{put16(a,p,v&65535);put16(a,p+2,v>>>16);};
  function concat(chunks) {
    let len=0;
    for(const x of chunks)len+=x.length;
    const out=new Uint8Array(len);
    let ptr=0;
    for(const x of chunks){out.set(x,ptr);ptr+=x.length;}
    return out;
  }
  function zipStore(items, date) {
    if(items.length>65000)throw new Error('Too many EPUB entries');
    const local=[],central=[];
    let offset=0,centralLength=0;
    const time=((date.getHours()&31)<<11)|((date.getMinutes()&63)<<5)|((date.getSeconds()>>>1)&31);
    const day=(((Math.max(1980,date.getFullYear())-1980)&127)<<9)|(((date.getMonth()+1)&15)<<5)|(date.getDate()&31);
    for(const item of items) {
      const filename=encode(item.path);
      const bytes=typeof item.body==='string'?encode(item.body):item.body;
      const crc=crc32(bytes),fileSize=bytes.length;
      if(fileSize>0xffffffff)throw new Error('EPUB entry too large');
      const flags=0x800;
      const lh=new Uint8Array(30+filename.length);
      put32(lh,0,0x04034b50);put16(lh,4,20);put16(lh,6,flags);put16(lh,8,0);
      put16(lh,10,time);put16(lh,12,day);put32(lh,14,crc);
      put32(lh,18,fileSize);put32(lh,22,fileSize);put16(lh,26,filename.length);
      lh.set(filename,30);
      local.push(lh,bytes);
      const ch=new Uint8Array(46+filename.length);
      put32(ch,0,0x02014b50);put16(ch,4,20);put16(ch,6,20);
      put16(ch,8,flags);put16(ch,10,0);put16(ch,12,time);put16(ch,14,day);
      put32(ch,16,crc);put32(ch,20,fileSize);put32(ch,24,fileSize);
      put16(ch,28,filename.length);put32(ch,42,offset);ch.set(filename,46);
      central.push(ch);centralLength+=ch.length;
      offset+=lh.length+bytes.length;
    }
    const end=new Uint8Array(22);
    put32(end,0,0x06054b50);put16(end,8,items.length);put16(end,10,items.length);
    put32(end,12,centralLength);put32(end,16,offset);
    return concat([...local,...central,end]);
  }
  // A single EPUB chapter starts at the shallowest heading observed. Deeper
  // headings remain inside the chapter instead of becoming fake new chapters.
  function chaptersOf(blocks) {
    const chapters=[];
    const usable=(blocks||[]).filter(b=>b&&typeof b.text==='string'&&b.text.trim() &&
      !/^book-(title|subtitle|author|translator|publisher|copyright)$/.test(b.kind));
    const levels=usable.filter(b=>b.kind==='heading')
      .map(b=>Number.isInteger(b.level)&&b.level>=1&&b.level<=6?b.level:1);
    const baseLevel=levels.length?Math.min(...levels):1;
    for(const block of usable) {
      const allowed=['heading','paragraph','quote','list-item','pre','table','figure'];
      const kind=allowed.includes(block.kind)?block.kind:'paragraph';
      const level=kind==='heading'&&Number.isInteger(block.level)&&block.level>=1&&block.level<=6 ? block.level : 1;
      const b={kind,text:xmlSafe(block.text),
        ...(kind==='heading'?{level}:{}),
        ...(kind==='list-item'?{listType:block.listType==='ol'?'ol':'ul',
          listGroup:typeof block.listGroup==='string'?block.listGroup:''}:{}),
        ...(Array.isArray(block.inline)?{inline:block.inline.map(r=>({
          text:r.text,marks:[...(r.marks||[])],...(Number.isFinite(r.sizeEm)?{sizeEm:r.sizeEm}:{})}))}:{}),
        ...(block.typography?{typography:block.typography}:{}),
        ...(block.contentTree?{contentTree:block.contentTree}:{}),
        ...(block.source?{source:block.source}:{}),
        ...(typeof block.sourceUrl==='string'?{sourceUrl:block.sourceUrl}:{}),
        ...(block.classification?{classification:block.classification}:{})};
      if(kind==='heading' && level===baseLevel) {
        chapters.push({title:b.text.trim().replace(/\s+/g,' ').slice(0,160),blocks:[b],hasTitle:true,level});
      } else {
        if(!chapters.length)chapters.push({title:'Body',blocks:[],hasTitle:false,level:baseLevel});
        chapters[chapters.length-1].blocks.push(b);
      }
    }
    return chapters;
  }
  const inlineTags=new Set(['strong','em','code','sub','sup','s','u','ruby','rt']);
  function inlineFragment(block) {
    const runs=block.inline;
    if(!Array.isArray(runs)||!runs.every(r=>r&&typeof r.text==='string'&&Array.isArray(r.marks))||
        runs.map(r=>r.text).join('')!==block.text)return fragment(block.text);
    let result='',opened=[];
    for(const run of runs){
      const marks=run.marks;
      if(marks.some(m=>!inlineTags.has(m))||new Set(marks).size!==marks.length||
        (marks.includes('rt')&&(!marks.includes('ruby')||marks.indexOf('rt')<marks.indexOf('ruby'))))
        return fragment(block.text);
      const size=Number(run.sizeEm);
      const safeSize=Number.isFinite(size)&&size>=.5&&size<=2.5;
      const tags=[...marks,...(safeSize?[`size:${size.toFixed(2)}`]:[])];
      let common=0;
      while(common<opened.length&&common<tags.length&&opened[common]===tags[common])common++;
      for(let i=opened.length-1;i>=common;i--)result+=opened[i].startsWith('size:')?'</span>':`</${opened[i]}>`;
      for(let i=common;i<tags.length;i++)result+=tags[i].startsWith('size:')?
        `<span style="font-size:${tags[i].slice(5)}em">`:`<${tags[i]}>`;
      result+=fragment(run.text);
      opened=tags;
    }
    for(let i=opened.length-1;i>=0;i--)result+=opened[i].startsWith('size:')?'</span>':`</${opened[i]}>`;
    return result;
  }
  function fontWeight(value) {
    return typeof value==='number'&&Number.isFinite(value)&&value>=1&&value<=1000 ? value : null;
  }
  function blockWeight(block) {
    return fontWeight(block.typography?.container?.fontWeight)??fontWeight(block.contentTree?.visual?.fontWeight);
  }
  function blockStyle(block) {
    const container=block.typography?.container||{},dominant=block.typography?.dominant||{};
    const attrs=[];
    const weight=blockWeight(block);
    if(weight!==null&&weight!==(block.kind==='heading'?700:400))attrs.push('font-weight:'+weight);
    const root=block.contentTree;
    const paragraphLayout=block.kind==='paragraph'&&root?.tag==='p'&&block.source?.tag==='p'?
      root.visual:null;
    const align=container.textAlign??(paragraphLayout?.textAlign==='center'?'center':null)??(root?.children?.length===1&&
      singleReaderWrapper(root.children[0],root,{blockRoot:root,blockKind:block.kind,baseUrl:block.sourceUrl})?
      root.visual?.textAlign:null);
    if(align==='center'||align==='right')attrs.push('text-align:'+align);
    if(block.kind==='paragraph'&&(container.textIndentPx===0 ||
       (typeof container.textIndent==='string'&&parseFloat(container.textIndent)===0)||
       (container.textIndentPx==null&&container.textIndent==null&&
        paragraphLayout?.textAlign==='center'&&paragraphLayout.textIndent==='0px')))attrs.push('text-indent:0');
    if(block.kind==='heading'||block.kind==='paragraph'){
      const baseline=Number(block.classification?.baselineFontSizePx);
      const font=Number(dominant.fontSizePx);
      if(Number.isFinite(baseline)&&baseline>0&&Number.isFinite(font)){
        const ratio=font/baseline;
        if(ratio>=.5&&ratio<=2.5&&(ratio>=1.08||ratio<=.92))attrs.push('font-size:'+ratio.toFixed(2)+'em');
      }
    }
    return attrs.length?' style="'+attrs.join(';')+'"':'';
  }
  // This serializer never imports arbitrary page HTML or scripts. Only
  // explicitly mapped semantic nodes and individually validated CSS survive.
  const semanticTags=new Set(['span','a','strong','b','em','i','u','s','del','ins','code',
    'sub','sup','ruby','rt','rp','abbr','cite','q','time','small','mark','dfn','kbd',
    'var','bdi','bdo','br','wbr','p','div','section','blockquote','ol','ul','li',
    'table','caption','thead','tbody','tfoot','tr','td','th','colgroup','col',
    'figure','figcaption','pre','hr']);
  const isSafeColor = s => typeof s==='string' && s.length<65 &&
    /^(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([0-9.,%\s]+\)|transparent|currentColor|[a-zA-Z]+)$/.test(s);
  function safeExternalLink(href,base) {
    if(typeof href!=='string'||href.length>2048)return null;
    try {
      const u=new URL(href,base||undefined);
      if(['https:','http:','mailto:'].includes(u.protocol)&&!u.username&&!u.password)return u.href;
    }catch(_){}
    return null;
  }
  function resolveLink(href,context) {
    if(typeof href!=='string'||!href)return null;
    if(href.startsWith('#')) {
      let id;
      try{if(href.length<=2048)id=decodeURIComponent(href.slice(1));}catch(_){}
      const targets=context.ids.get(id);
      if(targets?.length===1) {
        const target=targets[0];
        return (target.name===context.name?'':target.name)+'#'+target.id;
      }
      context.resources.warnings.push({
        code:targets?.length?'ambiguous-internal-link':'unresolved-internal-link',
        detail:href.slice(0,160),chapter:context.name
      });
      return null;
    }
    const url=safeExternalLink(href,context.baseUrl);
    if(!url)context.resources.warnings.push({code:'unresolved-or-unsafe-link',detail:href.slice(0,160)});
    return url;
  }
  function epubStyle(node,parent=null,baseline=16,layoutWrapper=false,
      defaultWeight=fontWeight(parent?.visual?.fontWeight)??400) {
    const s=node.visual||{},base=parent?.visual||{};
    const out=[];
    const childFont=Number(s.fontSizePx),parentFont=Number(base.fontSizePx)||baseline;
    if(childFont>0&&parentFont>0&&Math.abs(childFont/parentFont-1)>.06) {
      const ratio=childFont/parentFont;
      if(ratio>=.45&&ratio<=3)out.push('font-size:'+ratio.toFixed(3)+'em');
    }
    const weight=fontWeight(s.fontWeight);
    if(weight!==null&&weight!==defaultWeight)out.push('font-weight:'+weight);
    if(s.fontStyle==='italic'&&base.fontStyle!=='italic')out.push('font-style:italic');
    if(s.backgroundColor&&isSafeColor(s.backgroundColor)&&
       !['transparent','rgba(0, 0, 0, 0)'].includes(s.backgroundColor)&&
       s.backgroundColor!==base.backgroundColor)out.push('background-color:'+s.backgroundColor);
    if(s.color&&isSafeColor(s.color)&&base.color&&s.color!==base.color)out.push('color:'+s.color);
    if(s.textDecoration&&s.textDecoration!==base.textDecoration&&
      /(?:underline|line-through)/.test(s.textDecoration))
      out.push('text-decoration:'+(s.textDecoration.includes('underline')?'underline':'line-through'));
    if(['center','right','left','justify'].includes(s.textAlign)&&s.textAlign!==base.textAlign&&
      ['p','figcaption','caption','div','td','th'].includes(node.tag))out.push('text-align:'+s.textAlign);
    if(s.verticalAlign==='super'||s.verticalAlign==='sub')out.push('vertical-align:'+s.verticalAlign);
    if(s.whiteSpace?.startsWith('pre')&&base.whiteSpace!==s.whiteSpace)
      out.push('white-space:'+(layoutWrapper&&s.whiteSpace==='pre-line'?'pre-line':'pre-wrap'));
    return out.length?' style="'+escapeXml(out.join(';'))+'"':'';
  }
  function structureText(node){
    if(!node)return '';
    if(node.type==='text'||node.type==='generated')return node.text||'';
    if(node.tag==='br')return '\n';
    if(['img','svg','canvas'].includes(node.tag))return node.media?.alt||'[图像]';
    if(node.tag==='hr')return '\n';
    if(node.tag==='table') {
      const rows=[];
      const visit=n=>{
        if(n.type!=='element')return;
        if(n.tag==='tr')rows.push((n.children||[]).filter(c=>c.type==='element'&&['td','th'].includes(c.tag))
          .map(c=>structureText(c)).join('\t'));
        else (n.children||[]).forEach(visit);
      };
      visit(node);
      const caption=node.children?.find(n=>n.type==='element'&&n.tag==='caption');
      return [caption?structureText(caption):'',...rows].filter(Boolean).join('\n');
    }
    return (node.children||[]).map(structureText).join('');
  }
  function registerImage(node,resources) {
    const media=node.media;
    const encoded=media?.encoded;
    if(encoded?.mime!=='image/png'||typeof encoded.base64!=='string')return null;
    if(resources.byPayload.has(encoded.base64))return resources.byPayload.get(encoded.base64);
    const name='images/image-'+String(resources.items.length+1).padStart(4,'0')+'.png';
    try {
      const binary=atob(encoded.base64),bytes=new Uint8Array(binary.length);
      if(bytes.length>1250000)throw new Error('Image exceeds export budget');
      for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
      const header=new DataView(bytes.buffer);
      if(bytes.length<33||header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0x0d0a1a0a||
         header.getUint32(8)!==13||header.getUint32(12)!==0x49484452)
        throw new Error('Invalid PNG header');
      const width=header.getUint32(16),height=header.getUint32(20);
      if(!width||!height)throw new Error('Invalid PNG dimensions');
      const image={name,width,height};
      resources.items.push({path:'OEBPS/'+name,body:bytes});
      resources.byPayload.set(encoded.base64,image);
      return image;
    } catch(e) {resources.warnings.push({code:'image-encoding-invalid',detail:e.message});return null;}
  }
  function listStart(attrs) {
    const start=attrs?.start;
    return /^[+-]?\d{1,7}$/.test(start||'')?' start="'+Number(start)+'"':'';
  }
  function layoutAttributes(attrs,extra=[]) {
    return Object.keys(attrs||{}).every(name=>name==='class'||name.startsWith('data-')||extra.includes(name));
  }
  function neutralSpan(node,parent,baseline) {
    return node.tag==='span'&&layoutAttributes(node.attrs)&&!epubStyle(node,parent,baseline)&&
      (!node.visual?.direction||node.visual.direction===parent?.visual?.direction);
  }
  function layoutDefinition(node) {
    const attrs=node.attrs||{};
    return node.tag==='dfn'&&layoutAttributes(attrs,['splited'])&&
      !/(?:^|[\s_-])(?:term|definition|dfn)(?:$|[\s_-])/i.test(attrs.class||'');
  }
  function plainSpan(node) {
    return node.tag==='span'&&node.children?.length&&node.children.every(part=>part.type==='text');
  }
  function singleReaderWrapper(node,parent,context) {
    if(!node||node.tag!=='dfn'||node.attrs?.splited!==''||
       !/^https:\/\/(?:read|reader)\.douban\.com\/reader\/ebook\/\d+\//.test(context.baseUrl)||
       parent!==context.blockRoot||!['paragraph','heading'].includes(context.blockKind)||
       !/^(?:p|h[1-6])$/.test(parent.tag)||parent.children.length!==1||
       node.children?.length!==1||Object.keys(node.attrs).length!==1)return false;
    const token=node.children[0],attrs=token.attrs||{};
    if(!plainSpan(token)||attrs.class!=='word'||Object.keys(attrs).length!==3||
       !/^\d+$/.test(attrs['data-offset']||'')||!/^\d+$/.test(attrs['data-length']||''))return false;
    const start=Number(attrs['data-offset']),length=Number(attrs['data-length']);
    return length>0&&Number.isSafeInteger(start+length)&&length===structureText(token).length;
  }
  function readerParagraphWrapper(node,baseline) {
    if(!layoutDefinition(node)||!Object.hasOwn(node.attrs||{},'splited')||node.attrs.class?.trim())
      return false;
    const children=node.children||[];
    return children.filter(plainSpan).length>=2&&children.every(child=>
      (plainSpan(child)||(!child.children?.length&&neutralSpan(child,node,baseline)))&&
      /(?:^|\s)word(?:\s|$)/.test(child.attrs?.class||'')&&
      /^\d+$/.test(child.attrs?.['data-offset']||'')&&
      /^\d+$/.test(child.attrs?.['data-length']||''));
  }
  function paragraphWrapper(node,parent,context) {
    if(!parent||!layoutDefinition(node))return false;
    if(Object.hasOwn(node.attrs||{},'splited')){
      if(!/^https:\/\/(?:read|reader)\.douban\.com\/reader\/ebook\/\d+\//.test(context.baseUrl))
        return false;
      if(singleReaderWrapper(node,parent,context))return true;
      if(parent.tag!=='p')return false;
      // Stitching appends the fragments as siblings. Require evidence for every
      // sibling before changing any wrapper in the paragraph.
      const {readerWrapperParents,baseline}=context;
      if(!readerWrapperParents.has(parent))
        readerWrapperParents.set(parent,parent.children.every(child=>readerParagraphWrapper(child,baseline)));
      return readerWrapperParents.get(parent);
    }
    if(parent.tag!=='p')return false;
    const children=node.children||[];
    if(parent.children.length!==1||children.length<16||
       !children.every(child=>plainSpan(child)&&neutralSpan(child,node,context.baseline)))return false;
    const lengths=children.map(child=>Array.from(structureText(child)).length);
    return lengths.every(length=>length===1)||
      (lengths.filter(length=>length>=1&&length<=4).length>=lengths.length*.8&&
       lengths.every(length=>length<=16)&&/[，。！？、；,.!?;]/u.test(structureText(node)));
  }
  function renderTreeNode(node,context,parent=null,inheritedWeight=400) {
    if(!node)return '';
    if(node.type==='text')return fragment(node.text);
    if(node.type==='generated')return '<span class="css-generated">'+fragment(node.text)+'</span>';
    if(node.type!=='element')return '';
    const t=node.tag,attrs=node.attrs||{};
    const wrapper=paragraphWrapper(node,parent,context);
    const safeTag=!wrapper&&semanticTags.has(t)?t:'span';
    // XHTML applies bolder to emphasis tags and bold to table headers.
    const defaultWeight=safeTag==='th'?700:['b','strong'].includes(safeTag) ?
      (inheritedWeight<350?400:inheritedWeight<550?700:inheritedWeight<900?900:inheritedWeight) :
      inheritedWeight;
    const style=epubStyle(wrapper&&!singleReaderWrapper(node,parent,context)?
      {...node,visual:{...node.visual,fontStyle:parent.visual?.fontStyle}}:node,
      parent,context.baseline,wrapper,defaultWeight);
    if(['img','canvas','svg'].includes(t)) {
      const alt=node.media?.alt||'[图像]';
      const image=registerImage(node,context.resources);
      if(image)return '<img src="'+escapeXml(image.name)+'" alt="'+escapeXml(alt==='[图像]'?'':alt)+
        '" width="'+image.width+'" height="'+image.height+'"/>';
      context.resources.warnings.push({code:'image-fallback',detail:t+': '+alt.slice(0,80)});
      return '<span class="media-fallback" role="img">'+escapeXml(alt)+'</span>';
    }
    if(t==='br')return '<br/>';
    if(t==='hr')return '<hr/>';
    if(t==='wbr')return '<wbr/>';
    let a=anchorAttr(node,context);
    if(safeTag==='a') {
      const href=resolveLink(attrs.href,context);
      if(href) {
        a+=' href="'+escapeXml(href)+'"';
        if(/^(?:chapter-\d+\.xhtml)?#/.test(href)&&
          (attrs.role==='doc-noteref'||attrs['epub:type']==='noteref'))a+=' epub:type="noteref"';
      }
    }
    if(safeTag==='td'||safeTag==='th')for(const key of ['colspan','rowspan']) {
      const n=Number(attrs[key]);if(Number.isInteger(n)&&n>1&&n<40)a+=' '+key+'="'+n+'"';
    }
    if(safeTag==='th'&&['row','col','rowgroup','colgroup'].includes(attrs.scope))a+=' scope="'+attrs.scope+'"';
    if(safeTag==='ol')a+=listStart(attrs);
    const direction=attrs.dir||(node.visual?.direction!==parent?.visual?.direction?node.visual?.direction:null);
    if(['ltr','rtl'].includes(direction)||(safeTag!=='bdo'&&direction==='auto'))a+=' dir="'+direction+'"';
    const language=attrs.lang||attrs['xml:lang'];
    if(typeof language==='string'&&/^[a-zA-Z0-9-]{2,35}$/.test(language))
      a+=' lang="'+language+'" xml:lang="'+language+'"';
    if(safeTag==='dfn'&&attrs.title)a+=' title="'+escapeXml(attrs.title)+'"';
    if(t==='span'){
      if(typeof attrs.title==='string'&&attrs.title)a+=' title="'+escapeXml(attrs.title)+'"';
      if(/^(?:note|term|definition|presentation|none|doc-noteref|doc-pagebreak)$/.test(attrs.role||''))
        a+=' role="'+attrs.role+'"';
      if(typeof attrs['aria-label']==='string'&&attrs['aria-label'])
        a+=' aria-label="'+escapeXml(attrs['aria-label'])+'"';
      if(['true','false'].includes(attrs['aria-hidden']))a+=' aria-hidden="'+attrs['aria-hidden']+'"';
      for(const name of ['aria-labelledby','aria-describedby']){
        if(typeof attrs[name]!=='string')continue;
        const ids=attrs[name].trim().split(/\s+/).flatMap(id=>{
          const targets=context.ids.get(id);
          return targets?.length===1&&targets[0].name===context.name?[targets[0].id]:[];
        });
        if(ids.length)a+=' '+name+'="'+ids.join(' ')+'"';
      }
    }
    const weight=fontWeight(node.visual?.fontWeight)??defaultWeight;
    const children=(node.children||[]).map(child=>renderTreeNode(child,context,node,weight)).join('');
    if(!a&&!style&&(wrapper||neutralSpan(node,parent,context.baseline)))return children;
    // tbody/thead/tr/caption are retained within real XHTML tables.
    return '<'+safeTag+a+style+'>'+children+'</'+safeTag+'>';
  }
  function anchorAttr(node,context) {
    const id=context.ownIds.get(node);
    return id?' id="'+escapeXml(id)+'"':'';
  }
  function indexAnchors(chapters,resources) {
    const ids=new Map(),blockIds=new WeakMap();let count=0;
    for(const {name,blocks} of chapters) for(const block of blocks) {
      const tree=block.contentTree;
      if(tree?.type!=='element'||structureText(tree)!==block.text)continue;
      const ownIds=new WeakMap();
      const repeated=new WeakSet();
      blockIds.set(block,ownIds);
      const walk=node=>{
        if(node?.type!=='element')return;
        const special=['img','canvas','svg','br','hr','wbr'].includes(node.tag);
        if(special&&(node!==tree||block.kind==='figure'))return;
        const id=node.attrs?.id;
        if(typeof id==='string'&&id.length&&id.length<180) {
          const rewritten='cf-id-'+(++count);
          if(ownIds.has(node)||repeated.has(node)) {
            ownIds.delete(node);
            repeated.add(node);
          } else ownIds.set(node,rewritten);
          const targets=ids.get(id);
          if(targets) {
            targets.push({name,id:rewritten});
            resources.warnings.push({code:'duplicate-source-id',detail:id.slice(0,100),chapter:name});
          } else ids.set(id,[{name,id:rewritten}]);
        }
        if(block.kind!=='pre')(node.children||[]).forEach(walk);
      };
      walk(tree);
    }
    return {ids,blockIds,resources};
  }
  function renderStructuredBlock(block,context) {
    const tree=block.contentTree;
    if(!tree||tree.type!=='element')return null;
    if(structureText(tree)!==block.text){
      context.resources.warnings.push({code:'structure-text-mismatch',detail:block.text.slice(0,75)});
      return null; // never present reconstructed markup with mismatched plain text
    }
    const own={...context,ownIds:context.blockIds.get(block),baseUrl:block.sourceUrl||'',
      blockRoot:tree,blockKind:block.kind,readerWrapperParents:new WeakMap()};
    const anchor=anchorAttr(tree,own);
    if(block.kind==='pre')return '<pre'+anchor+blockStyle(block)+'>'+fragment(block.text)+'</pre>';
    if(block.kind==='table'&&tree.tag==='table')return renderTreeNode(tree,own);
    if(block.kind==='figure')return tree.tag==='figure'?renderTreeNode(tree,own):'<figure>'+renderTreeNode(tree,own)+'</figure>';
    const weight=blockWeight(block)??(block.kind==='heading'?700:400);
    const inner=(tree.children||[]).map(node=>renderTreeNode(node,own,tree,weight)).join('');
    const blockClass=blockStyle(block);
    if(block.kind==='table')return '<table'+anchor+blockClass+'>'+inner+'</table>';
    if(block.kind==='list-item')return '<li'+anchor+blockClass+'>'+inner+'</li>';
    if(block.kind==='heading')return anchor?'<span'+anchor+'>'+inner+'</span>':inner;
    if(block.kind==='paragraph'&&anchor&&
       (tree.attrs?.role==='doc-footnote'||tree.attrs?.['epub:type']==='footnote'))
      return '<aside epub:type="footnote"'+anchor+'><p'+blockClass+'>'+inner+'</p></aside>';
    return '<p'+anchor+blockClass+'>'+inner+'</p>';
  }
  function renderBlocks(blocks,context) {
    let html='',list=null,listGroup='',quote=false,headings=[];
    let openSections=[];
    const closeList=()=>{if(list){html+=`</${list}>`;list=null;listGroup='';}};
    const closeQuote=()=>{if(quote){html+='</blockquote>';quote=false;}};
    const enterStructure=(block)=>{
      const ancestors=Array.isArray(block.source?.ancestors)?block.source.ancestors:[];
      const ancestorsToKeep=ancestors.filter(a=>['article','section'].includes(a.tag)&&typeof a.path==='string').reverse();
      const next=ancestorsToKeep.map(a=>a.path);
      let common=0;while(common<next.length&&common<openSections.length&&next[common]===openSections[common])common++;
      if(common===next.length&&common===openSections.length)return;
      closeList();closeQuote();
      for(let i=openSections.length-1;i>=common;i--)html+='</section>';
      for(let i=common;i<next.length;i++)html+='<section class="source-section">';
      openSections=next;
    };
    let h=0;
    for(const block of blocks) {
      enterStructure(block);
      const structured=renderStructuredBlock(block,context);
      const body=structured===null?inlineFragment(block):structured;
      if(block.kind==='list-item') {
        closeQuote();
        const type=block.listType==='ol'?'ol':'ul';
        const group=block.listGroup||'';
        if(list!==type || (group && listGroup && group!==listGroup)){
          const origin=block.source?.ancestors?.find(ancestor=>ancestor.tag===type);
          closeList();html+='<'+type+(type==='ol'?listStart(origin?.attrs):'')+'>';list=type;listGroup=group;
        }
        html+=structured!==null?body:`<li${blockStyle(block)}>${body}</li>`;
        continue;
      }
      closeList();
      if(block.kind==='quote') {
        if(!quote){html+='<blockquote>';quote=true;}
        html+=structured!==null?body:`<p${blockStyle(block)}>${body}</p>`;
        continue;
      }
      closeQuote();
      if(block.kind==='heading') {
        h++;
        const level=Math.min(6,Math.max(1,Number(block.level)||1));
        const id='heading-'+h;
        headings.push({id,level,title:block.text.trim().replace(/\s+/g,' ').slice(0,160)});
        html+=`<h${level} id="${id}"${blockStyle(block)}>${body}</h${level}>`;
      } else if(block.kind==='pre') {
        html+=structured!==null?structured:`<pre${blockStyle(block)}>${escapeXml(block.text)}</pre>`;
      } else if(block.kind==='table'||block.kind==='figure') {
        html+=structured!==null?structured:`<p class="media-fallback">${fragment(block.text)}</p>`;
      } else {
        html+=structured!==null?structured:`<p${block.text.includes('\n')?' class="poetry"':''}${blockStyle(block)}>${body}</p>`;
      }
    }
    closeList();closeQuote();
    for(let i=openSections.length-1;i>=0;i--)html+='</section>';
    return {html,headings};
  }
  function navForChapter(section) {
    const roots=[],stack=[];
    for(const heading of section.headings||[]) {
      const node={...heading,children:[]};
      while(stack.length&&stack[stack.length-1].level>=node.level)stack.pop();
      if(stack.length)stack[stack.length-1].children.push(node);
      else roots.push(node);
      stack.push(node);
    }
    const serialize=items=>'<ol>'+items.map(node=>
      `<li><a href="${escapeXml(section.name)}#${escapeXml(node.id)}">${escapeXml(node.title)}</a>`+
      (node.children.length?serialize(node.children):'')+'</li>').join('')+'</ol>';
    // The top chapter heading is already represented by the chapter TOC entry.
    const subnodes=roots.length&&section.hasTitle ? roots[0].children.concat(roots.slice(1)) : roots;
    return subnodes.length?serialize(subnodes):'';
  }
  // All book front-matter nodes are typed; they are not chapter headings.
  // EPUB book metadata and title-page content are derived from the same blocks.
  function frontInfoOf(blocks) {
    const info={};
    const prefix=/^[^:\uff1a\n]{1,12}[:\uff1a]\s*/;
    for(const block of blocks||[]) {
      if(!block || typeof block.text!=='string')continue;
      const key=({
        'book-title':'title','book-subtitle':'subtitle',
        'book-author':'author','book-translator':'translator',
        'book-publisher':'publisher','book-copyright':'copyright'
      })[block.kind];
      if(!key || info[key])continue;
      let value=xmlSafe(block.text).trim();
      if(['author','translator','publisher'].includes(key))value=value.replace(prefix,'').trim();
      if(value)info[key]=value;
    }
    return info;
  }
  const css=`@charset "UTF-8";
html { writing-mode: horizontal-tb; }
body { font-family: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "SimSun", serif; line-height: 1.85; margin: 0 5%; color: #21201e; }
h1, h2, h3, h4, h5, h6 { line-height: 1.6; break-after: avoid; }
h1 { font-size: 1.48em; font-weight: 700; text-align: center; margin: 1.8em 0 2em; }
h2 { font-size: 1.28em; margin: 1.5em 0 1em; }
h3 { font-size: 1.16em; margin: 1.3em 0 .8em; }
h4, h5, h6 { font-size: 1.05em; margin: 1em 0 .6em; }
p { font-size: 1em; line-height: 1.85; text-align: justify; text-indent: 2em; margin: 0 0 .32em; overflow-wrap: break-word; }
p.poetry { white-space: pre-wrap; text-indent: 0; margin: 1em 0 1.1em 1em; }
blockquote { margin: 1em 0 1em 1.4em; padding: 0 .5em; border-left: .12em solid #aaa; }
blockquote p { text-indent: 0; }
ul, ol { margin: .8em 0; padding-left: 1.8em; }
li { line-height: 1.7; margin: .15em 0; }
pre { white-space: pre-wrap; font-family: monospace; font-size: .9em; overflow-wrap: anywhere; }
ruby rt { font-size: .55em; }
table { border-collapse: collapse; margin: 1em 0; max-width: 100%; }
th, td { border: 1px solid #777; padding: .25em .45em; vertical-align: top; }
figure { margin: 1.1em auto; text-align: center; }
img { max-width: 100%; height: auto; }
figcaption { font-size: .85em; line-height: 1.5; }
.media-fallback { font-style: italic; color: #666; }
.css-generated { font-style: inherit; }
.cover { margin: 16% 4% 0; break-after: page; }
.cover h1 { font-size: 2.15em; text-align: left; margin: 0 0 .15em; line-height: 1.5; }
.cover .subtitle { font-size: 1.02em; font-weight: 400; line-height: 1.65; margin: 0; text-align: left; text-indent: 0; }
.cover .credits { margin-top: 3.1em; }
.cover .credit { font-size: .88em; line-height: 1.65; margin: .05em 0; text-indent: 0; text-align: left; }
.cover .rights { font-size: .72em; color: #77716a; line-height: 1.55; margin-top: 4.8em; text-align: left; text-indent: 0; }
`;
  const xhtmlHead=(title)=>`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN"><head><title>${escapeXml(title)}</title><meta charset="utf-8"/><link rel="stylesheet" type="text/css" href="styles.css"/></head>`;
  function build(blocks, opts={}) {
    const sourceInfo=frontInfoOf(blocks);
    const info={...sourceInfo,...Object.fromEntries(
      Object.entries(opts.bookInfo||{}).filter(([,value])=>typeof value==='string'&&value.trim()))};
    const title=String(opts.title||info.title||'CopyFree').trim().slice(0,200)||'CopyFree';
    const author=String(opts.author||info.author||'').trim().slice(0,160);
    const subtitle=String(info.subtitle||'').trim().slice(0,400);
    const translator=String(info.translator||'').trim().slice(0,160);
    const publisher=String(info.publisher||'').trim().slice(0,160);
    const rights=String(info.copyright||'').trim().slice(0,1600);
    const language=opts.language||'zh-CN';
    const when=(opts.date instanceof Date && !Number.isNaN(opts.date.getTime()))?opts.date:new Date();
    const identifier=opts.identifier || ('urn:uuid:'+('xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx').replace(/[xy]/g,c=>{
      const r=Math.floor(Math.random()*16);return(c==='x'?r:((r&3)|8)).toString(16);
    }));
    const chapters=chaptersOf(blocks).map((chapter,i)=>({...chapter,
      name:'chapter-'+String(i+1).padStart(3,'0')+'.xhtml'}));
    if(!chapters.length && !info.title)throw new Error('There is no captured text to export');
    const items=[
      {path:'mimetype',body:'application/epub+zip'},
      {path:'META-INF/container.xml',body:'<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'},
      {path:'OEBPS/styles.css',body:css}
    ];
    const sections=[];
    const resources={items:[],byPayload:new Map(),warnings:[]};
    const anchors=indexAnchors(chapters,resources);
    for(let i=0;i<chapters.length;i++) {
      const chapter=chapters[i];
      const {name}=chapter;
      const output=renderBlocks(chapter.blocks,{...anchors,name,baseline:16});
      const section={name,title:chapter.hasTitle?chapter.title:(i===0?'正文':('第'+(i+1)+'节')),
        hasTitle:chapter.hasTitle,headings:output.headings};
      sections.push(section);
      items.push({path:'OEBPS/'+name,
        body:xhtmlHead(chapter.title)+`<body><main>${output.html}</main></body></html>`});
    }
    const navEntries=`<li><a href="cover.xhtml">扉页</a></li>`+
      sections.map(ch=>`<li><a href="${escapeXml(ch.name)}">${escapeXml(ch.title)}</a>`+
        navForChapter(ch)+'</li>').join('');
    items.push(...resources.items);
    items.push({path:'OEBPS/nav.xhtml',body:xhtmlHead('目录')+
      `<body><nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc" id="toc"><h1>目录</h1><ol>${navEntries}</ol></nav></body></html>`});
    const coverLines=[
      author?`<p class="credit">\u4f5c\u8005\uff1a${escapeXml(author)}</p>`:'',
      translator?`<p class="credit">\u8bd1\u8005\uff1a${escapeXml(translator)}</p>`:'',
      publisher?`<p class="credit">\u51fa\u7248\u65b9\uff1a${escapeXml(publisher)}</p>`:''
    ].filter(Boolean).join('');
    const coverBody=`<body><main class="cover"><h1>${escapeXml(title)}</h1>`+
      (subtitle?`<p class="subtitle">${fragment(subtitle)}</p>`:'')+
      (coverLines?`<div class="credits">${coverLines}</div>`:'')+
      (rights?`<p class="rights">${fragment(rights)}</p>`:'')+
      `</main></body></html>`;
    items.push({path:'OEBPS/cover.xhtml',body:xhtmlHead(title)+coverBody});
    const modified=when.toISOString().replace(/\.\d{3}Z$/,'Z');
    const opf=`<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="${escapeXml(language)}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="pub-id">${escapeXml(identifier)}</dc:identifier><dc:title id="main-title">${escapeXml(title)}</dc:title><meta refines="#main-title" property="title-type">main</meta>${subtitle?`<dc:title id="subtitle-title">${escapeXml(subtitle)}</dc:title><meta refines="#subtitle-title" property="title-type">subtitle</meta>`:''}${author?`<dc:creator>${escapeXml(author)}</dc:creator>`:''}${translator?`<dc:contributor id="book-translator">${escapeXml(translator)}</dc:contributor><meta refines="#book-translator" property="role" scheme="marc:relators">trl</meta>`:''}${publisher?`<dc:publisher>${escapeXml(publisher)}</dc:publisher>`:''}${rights?`<dc:rights>${escapeXml(rights)}</dc:rights>`:''}<dc:language>${escapeXml(language)}</dc:language><meta property="dcterms:modified">${modified}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="styles.css" media-type="text/css"/><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>${sections.map((ch,i)=>`<item id="c${i+1}" href="${ch.name}" media-type="application/xhtml+xml"/>`).join('')}${resources.items.map((asset,i)=>`<item id="image${i+1}" href="${asset.path.replace(/^OEBPS\//,'')}" media-type="image/png"/>`).join('')}</manifest><spine toc="ncx"><itemref idref="cover"/>${sections.map((ch,i)=>`<itemref idref="c${i+1}"/>`).join('')}</spine></package>`;
    items.push({path:'OEBPS/package.opf',body:opf});
    const ncx=`<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${escapeXml(identifier)}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${escapeXml(title)}</text></docTitle><navMap><navPoint id="nav-cover" playOrder="1"><navLabel><text>\u6249\u9875</text></navLabel><content src="cover.xhtml"/></navPoint>${sections.map((ch,i)=>`<navPoint id="nav${i+1}" playOrder="${i+2}"><navLabel><text>${escapeXml(ch.title)}</text></navLabel><content src="${ch.name}"/></navPoint>`).join('')}</navMap></ncx>`;
    items.push({path:'OEBPS/toc.ncx',body:ncx});
    return {bytes:zipStore(items,when),chapters:chapters.length,title,author,subtitle,translator,publisher,
      images:resources.items.length,warnings:resources.warnings};
  }
  const api=Object.freeze({build,chaptersOf,frontInfoOf,escapeXml,zipStore});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.CopyFreeEpub=api;
})(typeof globalThis==='object'?globalThis:this);
