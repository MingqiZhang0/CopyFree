"""Chromium observations -> backup -> offline reconstruction -> EPUB."""
import base64
import hashlib
import json
import os
import tarfile
import subprocess
from pathlib import Path
from html import escape
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from playwright.sync_api import expect, sync_playwright
from browser_support import artifacts, launch_chromium

ROOT = Path(__file__).resolve().parents[1]
GLYPHS = '这是一段用逐字包装复现阅读器结构的合成正文，原样保留文字。'
with sync_playwright() as pw:
    browser = launch_chromium(pw)
    page = browser.new_page()
    page.set_content("""<!doctype html><style>.literal::before{content:"序："} ol > li::marker{content:counter(list-item) ". "}</style><main><h1>章节</h1><p class="literal">正文</p>
      <ol start="7"><li><p>第一层 <em>强调</em></p><ul><li>第二层</li></ul><p>列表末段</p></li>
      <li>下一项</li></ol>
      <table><caption>数据</caption><thead><tr><th colspan="2">表头</th></tr></thead>
      <tbody><tr><td rowspan="2"><p>甲</p><p>乙</p></td><td><a href="#last">链接</a></td></tr>
      <tr><td>丙<br>丁</td></tr></tbody><tfoot><tr><td colspan="2">合计</td></tr></tfoot></table>
      <blockquote><p>引用一</p><p id="last">引用二</p></blockquote>
      </main>""".replace('</main>', '<p><dfn>' +
        ''.join(f'<span>{escape(char)}</span>' for char in GLYPHS) +
        '</dfn></p><p>术语：<dfn title="重排">重排</dfn></p>' +
        '<p class="page-number" role="doc-pagebreak">7</p></main>'))
    page.add_script_tag(path=str(ROOT / 'capture-structure.js'))
    page.locator('.literal').evaluate("(el)=>el.setAttribute('data-fixture','x'.repeat(4095))")
    result = page.evaluate("captureStructuredPage('screen-strict')")
    assert not result['truncated']
    assert any(event['code']=='custom-marker-native-fallback' for event in result['audit']['events'])
    browser.close()

output = artifacts / 'copyfree_complex.epub'
subprocess.run(['node', '-e', r"""
const assert = require('node:assert/strict'), fs = require('node:fs');
const B = require('./session-backup'), R = require('./rebuild'), S = require('./stitch'), E = require('./epub');
const capture = JSON.parse(fs.readFileSync(0, 'utf8'));
const page = B.importJSON(B.exportJSON({version:4,pages:[capture]},'fixture')).session.pages[0];
const evidence = JSON.stringify(page.originalEvidence);
assert.ok(page.originalEvidence.nodes.some(row=>row.attributes?.some(([key,value])=>
  key==='data-fixture'&&value==='x'.repeat(4095))));
const result = R.analyze(page.originalEvidence,page.styles);
assert.ok(result.blocks, result.reason);
assert.ok(result.blocks.some(b=>b.witness.some(w=>w.basis==='computed-literal')));
assert.deepEqual(result.blocks.map(b=>b.text),page.blocks.map(b=>b.text));
R.prepare([page],async p=>p.styles).then(async prepared=>{
  assert.deepEqual(prepared.decisions,[]);
  assert.deepEqual(prepared.pages[0].blocks.map(b=>b.text),page.blocks.map(b=>b.text));
  const output=E.build(S.merge(prepared.pages).blocks,{title:'复杂结构'});
  assert.ok(page.originalEvidence.nodes.some(row=>row.value==='7'));
  assert.ok(S.merge(prepared.pages).auditEvents.some(event=>event.detail==='print-page-number'));
  const revised={...page,blocks:page.blocks.map((block,index)=>index!==0?block:{
    ...block,originalKind:block.kind,originalLevel:block.level,kind:'omit-output',
    classification:{method:'manual'}})};
  const restored=B.importJSON(B.exportJSON({version:4,pages:[revised]},'fixture')).session.pages[0];
  const manual=await R.prepare([restored],async p=>p.styles);
  assert.ok(!S.merge(manual.pages).text.startsWith('章节'));
  assert.equal(JSON.stringify(restored.originalEvidence),evidence);
  assert.equal(JSON.stringify(page.originalEvidence),evidence);
  fs.writeFileSync(process.argv[1],output.bytes);
}).catch(error=>{console.error(error);process.exitCode=1;});
""", str(output)], input=json.dumps(result), cwd=ROOT, encoding='utf-8', check=True)
ns = {'x': 'http://www.w3.org/1999/xhtml'}
with ZipFile(output) as archive:
    doc = ET.fromstring(archive.read('OEBPS/chapter-001.xhtml'))
    ol = doc.find('.//x:ol', ns)
    assert ol.get('start') == '7'
    assert ol.find('x:li/x:ul/x:li', ns).text == '第二层'
    assert len(ol.findall('x:li/x:p', ns)) == 2
    assert doc.find('.//x:thead/x:tr/x:th', ns).get('colspan') == '2'
    assert doc.find('.//x:tbody/x:tr/x:td', ns).get('rowspan') == '2'
    assert doc.find('.//x:td/x:br', ns) is not None
    assert doc.find('.//x:tfoot/x:tr/x:td', ns).text == '合计'
    assert len(doc.findall('.//x:blockquote/x:p', ns)) == 2
    paragraphs = doc.findall('.//x:p', ns)
    exact = next(p for p in paragraphs if ''.join(p.itertext()) == GLYPHS)
    assert len(exact) == 0
    assert doc.find('.//x:dfn', ns).get('title') == '重排'
    assert not any(p.text == '7' for p in paragraphs)
print('PASS: offline nested lists, row/column spans, caption, header/footer and quote paragraphs')


# Optional independent renderer. Read official, integrity-pinned packages
# from disk and feed the complete EPUB archive to the reader.
reader_bundles = os.environ.get('COPYFREE_READER_BUNDLES')
if reader_bundles:
    bundles = (
        ('jszip-3.10.1.tgz', 'package/dist/jszip.min.js',
         'xXDvecyTpGLrqFrvkrUSoxxfJI5AH7U8zxxtVclpsUtMCq4JQ290LY8AW5c7Ggnr/Y/oK+bQMbqK2qmtk3pN4g=='),
        ('epubjs-0.3.93.tgz', 'package/dist/epub.min.js',
         'c06pNSdBxcXv3dZSbXAVLE1/pmleRhOT6mXNZo6INKmvuKpYB65MwU/lO7830czCtjIiK9i+KR+3S+p0wtljrw=='),
    )
    with sync_playwright() as pw:
        browser = launch_chromium(pw)
        reader = browser.new_page(viewport={'width': 960, 'height': 850})

        reader.route('https://reader-fixture.test/', lambda route: route.fulfill(
            body='<!doctype html><div id="reader"></div>', content_type='text/html'))

        def display(book, title):
            reader.goto('https://reader-fixture.test/')
            for package, member, digest in bundles:
                path = Path(reader_bundles) / package
                assert base64.b64encode(hashlib.sha512(path.read_bytes()).digest()).decode() == digest
                with tarfile.open(path) as tar:
                    reader.add_script_tag(content=tar.extractfile(member).read().decode())
            location = reader.evaluate("""async ([archive,title])=>{
              const bytes=Uint8Array.from(atob(archive),c=>c.charCodeAt(0));
              const book=ePub(bytes.buffer);
              const rendition=book.renderTo('reader',{width:900,height:790,flow:'scrolled-doc'});
              window.readerRendition=rendition;
              const {toc}=await Promise.race([book.loaded.navigation,
                new Promise((_,reject)=>setTimeout(()=>reject(new Error('EPUB navigation timed out')),8000))]);
              const target=toc.find(item=>item.label.trim()===title);
              if(!target)throw new Error('Missing chapter in reader TOC');
              await rendition.display(target.href);
              return rendition.currentLocation()?.start?.href;
            }""", [base64.b64encode(book.read_bytes()).decode(), title])
            assert location and location.endswith('chapter-001.xhtml'), location
            return reader.frame_locator('#reader iframe').last

        frame = display(output, '章节')
        expect(frame.locator('ol[start="7"] ul li')).to_have_text('第二层')
        expect(frame.locator('blockquote p').last).to_have_text('引用二')
        expect(frame.get_by_text(GLYPHS, exact=True)).to_be_visible()
        expect(frame.locator('dfn')).to_have_text('重排')
        assert frame.locator('table').evaluate('(el)=>el.getBoundingClientRect().width<=el.ownerDocument.documentElement.clientWidth')
        frame = display(artifacts / 'copyfree_v110_deep_structure.epub', '章节标题')
        expect(frame.locator('ruby rt')).to_have_text('かん')
        expect(frame.locator('figure figcaption')).to_have_text('插图说明')
        expect(frame.locator('figure img')).to_have_js_property('naturalWidth', 1)
        frame.get_by_role('link', name='Cross chapter', exact=True).click()
        frame = reader.frame_locator('#reader iframe').last
        expect(frame.get_by_text('Cross chapter target', exact=True)).to_be_visible()
        frame = display(artifacts / 'copyfree_installed.epub', 'Same title')
        expect(frame.get_by_text('The lamp lit the room.')).to_be_visible()
        reader.evaluate("readerRendition.display('chapter-002.xhtml')")
        frame = reader.frame_locator('#reader iframe').last
        note = frame.get_by_role('link', name='See note')
        target = note.get_attribute('href').split('#', 1)[1]
        note.click()
        expect(frame.locator(f'[id="{target}"]')).to_have_text('A note.')
        browser.close()
    print('PASS: EPUB.js opened archives, navigated TOC and note, rendered lists/table, linked images, ruby and stitched text')
