"""Synthetic reader-specific capture with cropped paragraph and hidden noncurrent pages."""
import json
import subprocess
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree
from playwright.sync_api import sync_playwright
from browser_support import artifacts, launch_chromium
root=Path(__file__).resolve().parents[1]
src=(root/'capture-structure.js').read_text(encoding='utf-8')
reader_line=next(x for x in src.splitlines() if 'const reader = ' in x)
src=src.replace(reader_line,'  const reader = true;')
fixture=r'''<!doctype html><html><head><style>
body{margin:0}.page{width:440px;margin:0 auto;padding:16px;overflow:hidden;height:165px;background:white}
.old-page{display:none}.paragraph{font:16px/28px serif;margin:0 0 9px;text-indent:2em}
.pretitle{font-size:27px;font-weight:bold;text-align:center}
#cover{position:fixed;background:#444;top:500px}
</style></head><body>
<div class="page old-page"><p class="paragraph">前一页不应进入当前记录</p></div>
<div class="page curr-page" data-page-number="29" data-chapter-id="chapter-a">
  <h2 class="pretitle">阅读章节</h2>
  <p class="paragraph" data-paragraph-id="p1">这段文字在当前分页内能够全部看到。</p>
  <p class="paragraph" data-paragraph-id="p2">起初看起来很平常的句子，后面却很长很长很长很长很长很长很长很长很长很长很长很长，正因为页面裁切，它的后半部分应当被判为不可见，不应该自动认为已经完整采集完毕。</p>
</div>
<div class="page old-page"><p class="paragraph">下一页也不应该被预先读取</p></div>
</body></html>'''
with sync_playwright() as pw:
 b=launch_chromium(pw)
 p=b.new_page(viewport={'width':900,'height':500})
 p.set_content(fixture)
 p.add_script_tag(content=src)
 result=p.evaluate("captureStructuredPage('screen-strict')")
 assert result['hasCurrentReaderPage'] is True
 assert result['pageEvidence']['pageNumber']==29
 assert result['text'].count('阅读章节')==1
 assert '前一页不应进入' not in result['text'] and '下一页也不应该' not in result['text']
 block=next(b for b in result['blocks'] if '起初看起来' in b['text'])
 assert block['endsMidParagraph'] is True,block
 assert len(block['text'])<len(p.locator('[data-paragraph-id="p2"]').inner_text()),block
 assert 'chapter-a'==block['source']['chapterId']
 # Direct text + loose inline content + display:contents must not disappear.
 p.set_content('''<main><div style="display:contents"><p>Display contents 正文</p></div>
   这是一段未包裹的可见文本，<a href="https://example.com">以及内联链接</a>，仍属于同一段。
   <custom-closed id="host"></custom-closed></main><script>
   document.getElementById('host').attachShadow({mode:'closed'}).innerHTML='<span>封闭 Shadow DOM</span>';
   </script>''')
 # With synthetic reader flag but no curr-page, root defaults to main.
 p.add_script_tag(content=src)
 r=p.evaluate("captureStructuredPage('screen-strict')")
 assert 'Display contents 正文' in r['text'],r
 assert '未包裹的可见文本' in r['text'] and '以及内联链接' in r['text'],r
 assert any(e['code']=='opaque-custom-element' for e in r['audit']['events']),r['audit']
 assert '封闭 Shadow DOM' not in r['text']
 # Public preview shape: a small explicit heading followed by a centered
 # quote whose font is larger than the page's typography baseline.
 p.set_content("""
 <style>h3{font:14px serif}p{font:13.333px serif}.quote{font-size:16px;text-align:center;line-height:32px}</style>
 <div class="page curr-page"><h3>Preview heading</h3>
 <p>Ordinary paragraph supplying the page typography baseline.</p>
 <p class="paragraph center quote"><em>A short quotation</em></p></div>
 """)
 p.add_script_tag(content=src)
 preview=p.evaluate("captureStructuredPage('screen-strict')")
 assert [block['text'] for block in preview['blocks']]==[
     'Preview heading', 'Ordinary paragraph supplying the page typography baseline.', 'A short quotation'
 ]
 assert [block['kind'] for block in preview['blocks']]==['heading','paragraph','quote'], [
     block['classification'] for block in preview['blocks']
 ]
 p.set_content("""<main><p>Control</p><div style="height:0;width:0">
    <p style="position:absolute;left:20px;top:80px">Visible overflow descendant</p>
 </div></main>""")
 p.add_script_tag(content=src)
 overflow=p.evaluate("captureStructuredPage('screen-strict')")
 assert 'Visible overflow descendant' in overflow['text'],overflow['text']
 assert any(n.get('value')=='Visible overflow descendant' for n in overflow['originalEvidence']['nodes'])
 counter_url='https://read.douban.com/reader/ebook/42/'
 p.route(counter_url, lambda route: route.fulfill(content_type='text/html; charset=utf-8', body="""<!doctype html>
 <style>h3{text-align:center}dfn[splited]{font-style:normal}p>dfn[splited]{font-weight:700}
 .centered{text-align:center;text-indent:0;font-weight:700}
 dfn>sup{display:inline-block;cursor:pointer;width:12px;height:12px;
 background-image:url("https://static.arkread.com/ark/pics/reader/icon-asterisk.fixture.svg")}
 dfn>sup>span{display:none}</style>
 <div class="page curr-page" data-pagination="1"><h1>章节</h1><p>1902年</p>
 <h3><dfn splited><span class="word" data-offset="0" data-length="2">12</span></dfn></h3>
 <p><dfn splited><span class="word" data-offset="0" data-length="2">🚀</span></dfn></p>
 <div class="annotation-counter-layer"><a class="annotation-counter">1</a></div>
 <p>111</p><div class="annotation-counter-layer"><a class="annotation-counter">1</a><a class="annotation-counter">1</a><a class="annotation-counter">1</a></div>
 <div class="content"><p class="paragraph centered" data-pid="12"><dfn splited><span class="word" data-offset="0" data-length="1">甲</span><span class="word" data-offset="1" data-length="1">乙</span><sup><span></span></sup></dfn></p></div>
 <p>正文<a href="#note" role="doc-noteref"><sup>1</sup></a></p><p id="note" role="doc-footnote">书中脚注</p>
 </div>"""))
 p.goto(counter_url)
 p.add_script_tag(path=str(root/'capture-structure.js'))
 counters=p.evaluate("captureStructuredPage('screen-strict')")
 b.close()
output=artifacts/'copyfree_preview_quote.epub'
subprocess.run(['node','-e',r"""
const fs = require('node:fs');
const assert = require('node:assert/strict');
const backup = require('./session-backup.js');
const stitch = require('./stitch.js');
const epub = require('./epub.js');
const rebuild = require('./rebuild.js');
const page = {...JSON.parse(fs.readFileSync(0, 'utf8')), createdAt: 1};
const restored = backup.importJSON(backup.exportJSON({version: 4, pages: [page]}, 'preview')).session;
assert.deepEqual(restored.pages[0].blocks.map(b => b.contentTree), page.blocks.map(b => b.contentTree));
const [saved] = restored.pages;
const before = JSON.stringify(saved.originalEvidence);
const legacy = rebuild.analyze(saved.originalEvidence, saved.styles, {reader:true,legacyQuote:true});
const fresh = rebuild.analyze(saved.originalEvidence, saved.styles, {reader:true});
assert.equal(legacy.blocks.at(-1).kind,'heading');
assert.equal(fresh.blocks.at(-1).kind,'quote');
assert.equal(JSON.stringify(saved.originalEvidence),before);
const clipped = {...fresh.blocks[1],endsMidParagraph:true};
assert.equal(stitch.decideSeam(clipped,fresh.blocks[1],{}).source,'offline-unproven-continuation');
assert.equal(stitch.decideSeam(clipped,fresh.blocks[1],{joinPrevious:'join'}).source,'manual');
const older = stitch.merge([{blocks:legacy.blocks}]);
assert.ok(Buffer.from(epub.build(older.blocks,{title:'Legacy quote fixture'}).bytes).includes('A short quotation</a>'));
const merged = stitch.merge([{blocks:fresh.blocks}]);
assert.equal(merged.blocks.at(-1).provenance[0].witness.length,1);
assert.equal(merged.text, page.blocks.map(b => b.text).join('\n'));
fs.writeFileSync(process.argv[1], epub.build(merged.blocks, {title: 'Preview fixture'}).bytes);
""",str(output)], input=json.dumps(preview), encoding='utf-8', cwd=root, check=True)
with ZipFile(output) as archive:
 doc=ElementTree.fromstring(archive.read('OEBPS/chapter-001.xhtml'))
 nav=ElementTree.fromstring(archive.read('OEBPS/nav.xhtml'))
 ns={'x':'http://www.w3.org/1999/xhtml'}
 assert [''.join(e.itertext()) for e in doc.findall('.//x:blockquote/x:p',ns)]==['A short quotation']
 assert doc.find('.//x:blockquote//x:em',ns) is not None
 assert all('A short quotation' not in ''.join(e.itertext()) for e in nav.findall('.//x:a',ns))
print('PASS: current page boundary, page IDs, clipped text, loose text, display:contents and explicit closed-shadow uncertainty, public-preview quote and EPUB navigation')

counter_book=artifacts/'copyfree_annotation_counters.epub'
subprocess.run(['node','-e',r"""
const fs=require('node:fs'), assert=require('node:assert/strict');
const B=require('./session-backup'), R=require('./rebuild'), S=require('./stitch'), E=require('./epub');
const page={...JSON.parse(fs.readFileSync(0,'utf8')),sourceUrl:'https://read.douban.com/reader/ebook/42/'};
const session=B.importJSON(B.exportJSON({version:4,pages:[page]},'fixture')).session;
const original=JSON.stringify(session.pages[0].originalEvidence);
assert.deepEqual(session.pages[0].blocks.filter(b=>b.source.attrs.class==='annotation-counter-layer')
  .map(b=>b.text),['1','111']);
R.prepare(session.pages,async saved=>saved.styles).then(prepared=>{
  const result=S.merge(prepared.pages);
  assert.equal(result.text,'章节\n1902年\n12\n🚀\n111\n甲乙\n正文1\n书中脚注');
  assert.ok(result.auditEvents.some(e=>e.code==='offline-reader-star-omitted'&&e.count===1));
  assert.equal(result.blocks.find(b=>b.text==='12').kind,'heading');
  assert.equal(result.blocks.find(b=>b.text==='🚀').kind,'paragraph');
  assert.deepEqual(result.auditEvents.filter(e=>e.detail==='douban-annotation-counter')
    .map(e=>e.counterCount),[1,3]);
  assert.equal(JSON.stringify(session.pages[0].originalEvidence),original);
  fs.writeFileSync(process.argv[1],E.build(result.blocks,{title:'Annotation counter fixture'}).bytes);
}).catch(error=>{console.error(error);process.exitCode=1;});
""",str(counter_book)],input=json.dumps(counters),encoding='utf-8',cwd=root,check=True)
with ZipFile(counter_book) as archive:
 doc=ElementTree.fromstring(archive.read('OEBPS/chapter-001.xhtml'))
 assert [''.join(p.itertext()) for p in doc.findall('.//x:p',ns)]==['1902年','🚀','111','甲乙','正文1','书中脚注']
 assert doc.find('.//x:dfn',ns) is None
 heading=doc.find('.//x:h3',ns)
 assert ''.join(heading.itertext())=='12'
 assert 'text-align:center' in heading.get('style','')
 nav=ElementTree.fromstring(archive.read('OEBPS/nav.xhtml'))
 assert any(a.get('href')=='chapter-001.xhtml#'+heading.get('id') for a in nav.findall('.//x:a',ns))
 assert any('font-weight:700' in span.get('style','') and span.text=='🚀' for span in doc.findall('.//x:span',ns))
 ref=doc.find('.//x:a[@href]',ns)
 note=doc.find('.//x:aside',ns)
 assert ref.get('href')=='#'+note.get('id')
 assert ref.get('{http://www.idpf.org/2007/ops}type')=='noteref'
 assert [sup.text for sup in doc.findall('.//x:sup',ns)]==['1']
 assert set(doc.findall('.//x:p',ns)[3].get('style','').split(';'))=={
     'font-weight:700','text-align:center','text-indent:0'}
print('PASS: live Chromium annotation DOM through backup, rebuild, TXT and EPUB with formal footnote')
