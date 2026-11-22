"""Synthetic Chromium DOM -> exact evidence -> validated backup -> EPUB export.
This does NOT emulate Douban's unpublished real DOM or prove source completeness.
"""
import base64
import json
import subprocess
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_support import launch_chromium, artifacts
ROOT=Path(__file__).resolve().parents[1]
TINY_PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLsvAAAAABJRU5ErkJggg=='
fixture=r'''<!doctype html><html lang="zh-CN"><head><title>深度结构验收</title><style>
body{font-family:serif;margin:10px}.content{max-width:690px}
p{font-size:16px;line-height:24px;margin:8px 0;text-indent:2em}
h2{font-size:32px}p.subtle-title{font-size:25px;font-weight:700;text-indent:0;text-align:center}
strong.hl{background-color:rgb(255,255,0)}
#pseudo::before{content:"〖序 空格〗" / "ACCESSIBLE ALTERNATIVE"}#pseudo::after{content:"〔尾〕"}
#counter::before{content:counter(chapter);font-weight:900}
  #pseudo strong::before{content:"HIDDEN GENERATED";display:none}
#offscreen{position:absolute;left:15000px;top:15000px}
blockquote{border-left:2px solid gray}
</style></head><body>
<nav><p>应排除导航栏</p></nav>
<main class="content" data-chapter-id="chapter-1">
  <h2 id="intro">章节标题</h2>
  <p>普通正文基线：这里有足够长的普通自然段作为相对字号判断标准。</p>
  <p class="subtle-title"><span>“多余人意识”</span></p>
  <p data-paragraph-id="para-33" data-evidence="keep-me">段落有 <strong class="hl">黄色加粗文字</strong> 与 <a href="https://example.org/reference?id=7" id="ext-link">安全的外部链接</a>，以及<a href="#footnote-1">脚注</a>。</p>
  <p id="counter">计数器证据。</p>
    <p id="pseudo">本句前后有 <strong>CSS</strong> 生成文字。</p>
  <table><caption>人物关系</caption><thead><tr><th scope="col">人物</th><th>作品</th></tr></thead><tbody><tr><td>太宰治</td><td>人间失格</td></tr></tbody></table>
  <p><ruby>漢<rt>かん</rt></ruby>字，<sup>上标</sup><sub>下标</sub></p>
  <blockquote><p>这是一段引文。</p></blockquote>
  <ul><li>第一条 <em>强调</em></li><li>第二条</li></ul>
  <figure><img id="sample-image" src="data:image/png;base64,PNGDATA" alt="像素图片"/><figcaption>插图说明</figcaption></figure>
  <p><a href="#footnote-1"><img src="data:image/png;base64,PNGDATA" alt="链接图片"/></a></p>
  <div id="shadow-host"></div>
  <p id="footnote-1">注释内容。</p>
  <p><a href="javascript:alert('evil')">危险链接文字应保留，但不可携带可执行地址</a></p>
  <p><a href="#note-target">Cross chapter</a> <a href="#shared">Ambiguous</a>
  <a href="#missing">Missing</a> <a href="#note-target">Repeated link</a></p>
  <p id="shared">First duplicate target</p>
  <h2>Second chapter</h2>
  <p id="note-target">Cross chapter target</p>
  <p id="shared">Second duplicate target</p>
  <p id="offscreen">屏幕之外文本绝不可记录</p>
</main><script>
const host=document.getElementById('shadow-host');
const shadow=host.attachShadow({mode:'open'});
shadow.innerHTML='<p data-hidden="false" style="font-size:16px">开放 Shadow DOM 里的可见文字</p>';
</script></body></html>'''.replace('PNGDATA',TINY_PNG)
with sync_playwright() as playwright:
 browser=launch_chromium(playwright)
 page=browser.new_page(viewport={'width':1100,'height':2100})
 page.set_content(fixture)
 page.wait_for_function("document.querySelector('#sample-image').complete")
 page.add_script_tag(path=str(ROOT/'capture-structure.js'))
 result=page.evaluate("captureStructuredPage('screen-strict')")
 assert result['truncated'] is False, [e for e in result['audit']['events'] if e['severity']=='error']
 blocks=result['blocks']
 print('collector blocks:',[(b['kind'],b['text'][:35]) for b in blocks])
 print('collector audit:',result['audit']['counts'],result['audit']['events'][:8])
 assert result['audit']['counts']['cssStyles']>=1
 assert result['audit']['counts']['cssProperties']>200
 assert '应排除导航栏' not in result['text']
 assert '屏幕之外' not in result['text']
 assert 'HIDDEN GENERATED' not in result['text']
 assert any(e['code']=='css-generated-text-hidden' for e in result['audit']['events'])
 assert all('HIDDEN GENERATED' not in json.dumps(b) for b in blocks)
 assert '开放 Shadow DOM 里的可见文字' in result['text']
 assert '〖序 空格〗' in result['text'] and '〔尾〕' in result['text']
 assert 'ACCESSIBLE ALTERNATIVE' not in result['text']
 assert '太宰治\t人间失格' in result['text']
 heading=next(b for b in blocks if b['text']=='“多余人意识”')
 assert heading['kind']=='heading',heading
 para=next(b for b in blocks if '黄色加粗文字' in b['text'])
 assert para['source']['attrs']['data-evidence']=='keep-me'
 def nodes(tree):
  if tree.get('type')=='element':yield tree
  for child in tree.get('children',[]):yield from nodes(child)
 strong=next(node for node in nodes(para['contentTree']) if node['tag']=='strong')
 assert strong['visual']['backgroundColor']=='rgb(255, 255, 0)',strong['visual']
 assert any(n['tag']=='a' and n['attrs'].get('href')=='#footnote-1' for n in nodes(para['contentTree']))
 table=next(b for b in blocks if b['kind']=='table')
 assert any(n['tag']=='th' for n in nodes(table['contentTree']))
 img=next(n for b in blocks for n in nodes(b['contentTree']) if n['tag']=='img')
 assert img['media']['encoded'] and img['media']['alt']=='像素图片'
 ruby=next(b for b in blocks if 'かん' in b['text'])
 assert any(n['tag']=='ruby' for n in nodes(ruby['contentTree']))
 assert any(b['kind']=='quote' for b in blocks)
 assert sum(b['kind']=='list-item' for b in blocks)==2
 original=result['originalEvidence']['nodes']
 raw_counter=next(row for row in original if ['id','counter'] in row.get('attributes',[]))
 assert raw_counter['pseudo'][0][1]=='counter(chapter)'
 assert result['styles'][raw_counter['pseudo'][0][2]]['font-weight']=='900'
 counter=next(b['contentTree']['pseudoBefore'] for b in blocks if b['contentTree']['attrs'].get('id')=='counter')
 assert counter['raw']=='counter(chapter)' and counter['rendered'] is False
 assert result['styles'][counter['styleId']]['font-weight']=='900'
 assert any(e['code']=='pseudo-unresolved' for e in result['audit']['events'])
 browser.close()

code=r'''
const fs=require('fs'),assert=require('node:assert/strict');
const root=process.argv[1],data=JSON.parse(fs.readFileSync(0,'utf8'));
const Backup=require(root+'/session-backup.js'),Stitch=require(root+'/stitch.js'),Epub=require(root+'/epub.js');
const input={version:4,title:data.title,pages:[{text:data.text,title:data.title,blocks:data.blocks,
  styles:data.styles,audit:data.audit,pageEvidence:data.pageEvidence,
  sourceUrl:'https://example.test/reader/chapter',capturedAt:1}],createdAt:1};
const json=Backup.exportJSON(input,'copyfree:test');
const recovered=Backup.importJSON(json).session;
assert.deepEqual(recovered.pages[0].blocks.map(b=>b.contentTree),data.blocks.map(b=>b.contentTree),
  'DOM tree must survive without silent loss');
assert.deepEqual(recovered.pages[0].styles,data.styles,'all sampled computed styles must survive');
assert.deepEqual(recovered.pages[0].audit,data.audit,'audit must round-trip');
const merged=Stitch.merge(recovered.pages);
assert.deepEqual(merged.blocks.map(b=>b.text),data.blocks.map(b=>b.text));
assert.deepEqual(recovered.pages[0].blocks.map(b=>b.rawText),data.blocks.map(b=>b.rawText));
assert.equal(merged.text.includes('太宰治\t人间失格'),true);
const output=Epub.build(merged.blocks,{title:'深度结构验收',date:new Date('2026-11-21T12:00:00Z')});
assert.equal(output.images,1,JSON.stringify(output.warnings));
fs.writeFileSync(process.argv[2],output.bytes);
process.stdout.write(JSON.stringify({backupBytes:json.length,epubBytes:output.bytes.length,
  blocks:merged.blocks.length,cssStyles:recovered.pages[0].styles.length,
  warnings:output.warnings}));
'''
epub_path=artifacts/'copyfree_v110_deep_structure.epub'
result2=subprocess.run(['node','-e',code,str(ROOT),str(epub_path)],input=json.dumps(result,ensure_ascii=False),capture_output=True,encoding='utf-8')
if result2.returncode:raise AssertionError(result2.stderr)
print('Node roundtrip:',result2.stdout)
with zipfile.ZipFile(epub_path) as z:
 assert z.testzip() is None
 files=z.namelist()
 assert any('images/image-' in name for name in files),files
 opf=ET.fromstring(z.read('OEBPS/package.opf'))
 names={'x':'http://www.w3.org/1999/xhtml'}
 docs=[]
 for f in files:
  if f.endswith('.xhtml'):
   doc=ET.fromstring(z.read(f)); docs.append(doc)
 assert sum(len(doc.findall('.//x:table',names)) for doc in docs)==1
 assert sum(len(doc.findall('.//x:td',names)) for doc in docs)>=2
 assert sum(len(doc.findall('.//x:ruby',names)) for doc in docs)>=1
 assert sum(len(doc.findall('.//x:rt',names)) for doc in docs)>=1
 images=[img for doc in docs for img in doc.findall('.//x:img',names)]
 assert [img.get('alt') for img in images]==['像素图片','链接图片']
 assert images[0].get('src')==images[1].get('src')
 assert [f for f in files if f.endswith('.png')]==['OEBPS/'+images[0].get('src')]
 assert all((img.get('width'),img.get('height'))==('1','1') for img in images)
 assert any(doc.find('.//x:a/x:img',names) is not None for doc in docs)
 assert any(doc.find('.//x:figure/x:figcaption',names).text=='插图说明'
            for doc in docs if doc.find('.//x:figure/x:figcaption',names) is not None)
 assert sum(len(doc.findall('.//x:h3',names)) for doc in docs)>=1
 assert any('css-generated' in z.read(f).decode('utf-8') for f in files if f.endswith('.xhtml'))
 assert any('yellow' in z.read(f).decode('utf-8') or 'rgb(255, 255, 0)' in z.read(f).decode('utf-8') for f in files if f.endswith('.xhtml'))
 assert all('javascript:' not in z.read(f).decode('utf-8') for f in files if f.endswith('.xhtml'))
 chapter=ET.fromstring(z.read('OEBPS/chapter-001.xhtml'))
 footnotes=[a for a in chapter.findall('.//x:a',names) if ''.join(a.itertext())=='脚注']
 assert len(footnotes)==1
 target=chapter.find(".//*[@id='"+footnotes[0].get('href')[1:]+"']")
 assert target is not None and target.tag.endswith('}p'), 'footnote must resolve to its paragraph'
 assert 'HIDDEN GENERATED' not in ''.join(chapter.itertext())
 links={''.join(a.itertext()):a.get('href') for a in chapter.findall('.//x:a',names)}
 cross=links['Cross chapter']
 assert cross and cross.startswith('chapter-002.xhtml#'), links
 assert links['Repeated link']==cross
 target_file,target_id=cross.split('#')
 target_doc=ET.fromstring(z.read('OEBPS/'+target_file))
 target=target_doc.find(".//*[@id='"+target_id+"']")
 assert target is not None and ''.join(target.itertext())=='Cross chapter target'
 assert links['Ambiguous'] is None and links['Missing'] is None
 warnings=json.loads(result2.stdout)['warnings']
 assert any(w['code']=='ambiguous-internal-link' and '#shared' in w['detail'] for w in warnings)
 assert any(w['code']=='unresolved-internal-link' and '#missing' in w['detail'] for w in warnings)
 assert b'image/png' in z.read('OEBPS/package.opf')
 print('PASS: visible DOM + CSS catalog + geometry + pseudo + Shadow DOM + table + ruby + image + safe footnote/link + JSON round-trip + EPUB structure')
