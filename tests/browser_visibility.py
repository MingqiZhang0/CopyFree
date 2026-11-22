"""Synthetic reader geometry and explicit uncertainty, through backup and EPUB."""
import json
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright
from browser_support import artifacts, launch_chromium

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = launch_chromium(pw)
    page = browser.new_page(viewport={'width': 640, 'height': 520})
    page.route('https://read.douban.com/**', lambda route: route.fulfill(body="""<!doctype html>
<style>
body {margin: 0; font: 20px/24px monospace}
#outer {width: 9ch; overflow: auto; height: 70px}
#clip {width: 5ch; overflow: hidden; white-space: nowrap}
p {margin: 0}
#cover {position:absolute; left:0; top:175px; width:220px; height:35px; background:#fff}
#covered {position:absolute; left:0; top:175px}
#uncertain {position:absolute; left:0; top:220px}
#translucent {position:absolute; left:0; top:220px; width:220px; height:35px; background:#fff; opacity:.5}
</style>
<div class="page curr-page" style="display:none">Inactive page</div>
<div class="page curr-page" data-page-number="2">
<div id="outer"><div id="clip"><p data-original="  Exact &amp; value  ">ABCDEFGHIJ</p></div><p>Second line</p><p>Clipped away</p></div>
<p style="display:contents">Contents text</p>
<p id="exact"><span><em><strong>  Exact  \n Unicode &#x1F642; e&#x301;  </strong></em></span></p>
<p style="visibility:hidden"><span style="visibility:visible">Restored visibility</span></p>
<p style="display:none">Display gone</p><p style="opacity:0">Opacity gone</p>
<p style="opacity:.4;zoom:1.1;transform:translateX(14px)">Zoomed and moved</p>
<div id="slot-host"><span>Slotted text</span></div>
<p id="covered">Covered text</p><div id="cover"></div>
<p id="uncertain">Uncertain text</p><div id="translucent"></div>
<p style="position:absolute;top:260px;transform:rotate(3deg)">Rotated text</p>
<iframe style="position:absolute;top:290px" srcdoc="<p>Frame text</p>"></iframe>
</div><script>
document.querySelector('#slot-host').attachShadow({mode:'open'}).innerHTML='Shadow root text <slot></slot>';
</script>""", content_type='text/html'))
    page.goto('https://read.douban.com/fixture')
    page.add_script_tag(path=str(root / 'capture-structure.js'))
    baseline = page.locator('#clip p').evaluate("""el => {
      const range=document.createRange();
      range.selectNodeContents(el.firstChild);
      const css=getComputedStyle(el);
      return {text:el.firstChild.nodeValue,
        rects:[...range.getClientRects()].map(r=>[r.x,r.y,r.width,r.height]),
        attrs:[...el.attributes].map(a=>[a.name,a.value]),
        css:Object.fromEntries(Array.from(css,key=>[key,css.getPropertyValue(key)]))};
    }""")
    result = page.evaluate("captureStructuredPage('screen-strict')")
    rows=result['originalEvidence']['nodes']
    offset=next(i for i,row in enumerate(rows) if row.get('attributes')==baseline['attrs'])
    raw=next(row for row in rows if row['parent']==offset and row['type']==3)
    assert raw['value']==baseline['text']=='ABCDEFGHIJ'
    assert raw['rects']==baseline['rects']
    assert raw['visibility']['ranges']==[[0,5]]
    assert result['styles'][rows[offset]['styleId']]==baseline['css']
    expected=page.locator('#exact strong').evaluate('(el)=>el.firstChild.nodeValue')
    observed=next(row for row in rows if row.get('value')==expected)
    parent=observed['parent']
    for name in ('strong','em','span','p'):
        assert rows[parent]['name']==name
        parent=rows[parent]['parent']
    assert any(row.get('shadow')=='open' for row in rows)
    assert any(row.get('lightParent') for row in rows)
    assert any(row.get('excluded')=='hidden-or-outside' for row in rows)
    for inaccessible in ('Inactive page','Display gone','Opacity gone','Frame text'):
        assert all(row.get('value')!=inaccessible for row in rows)
    assert not result['truncated'], result['audit']
    assert result['pageEvidence']['pageNumber'] == 2
    assert 'ABCDE' in result['text'] and 'ABCDEFGHIJ' not in result['text']
    assert 'Second line' in result['text']
    for value in ('Contents text','Restored visibility','Zoomed and moved','Shadow root text','Slotted text','Uncertain text'):
        assert value in result['text'], (value, result['text'])
    for value in ('Inactive page','Clipped away','Display gone','Opacity gone','Covered text','Frame text'):
        assert value not in result['text'], (value, result['text'])
    assert result['pageEvidence']['visibility']['uncertain'] > 0
    assert result['pageEvidence']['visibility']['clipped'] > 0
    assert result['pageEvidence']['visibility']['occluded'] > 0
    def leaves(node):
        if node.get('type')=='text':
            yield node
        for child in node.get('children',[]):
            yield from leaves(child)
    observed=[leaf for block in result['blocks'] for leaf in leaves(block['contentTree'])]
    clipped=next(leaf for leaf in observed if leaf['text']=='ABCDE')
    assert clipped['clippedAfter'] and clipped['visibility']['clipped']
    clip_width=page.locator('#clip').evaluate('(el)=>el.getBoundingClientRect().width')
    assert abs(clipped['visibility']['clipRect'][2]-clip_width)<=0.051
    assert next(leaf for leaf in observed if leaf['text']=='Rotated text')['visibility']['state']=='uncertain'
    assert any(e['code']=='visibility-occlusion-uncertain' for e in result['audit']['events'])
    page.locator('#outer').evaluate('(el) => {el.scrollTop=el.scrollHeight}')
    scrolled=page.evaluate("captureStructuredPage('screen-strict')")
    assert 'ABCDE' not in scrolled['text'] and 'Clipped away' in scrolled['text']
    page.evaluate("""() => {
      const old=document.querySelector('.curr-page');
      old.style.display='block';
    }""")
    ambiguous=page.evaluate("captureStructuredPage('screen-strict')")
    assert ambiguous['truncated'] and not ambiguous['text']
    assert ambiguous['pageEvidence']['region']['method']=='ambiguous-marker'
    page.set_content("""
      <main><p>Top document control</p>
      <div id="frame-scroll" style="width:240px;height:110px;overflow:auto">
        <div style="height:50px"></div>
        <iframe id="nested" style="width:180px;height:100px"
          srcdoc="<p>Nested host text</p><iframe srcdoc='Nested text'></iframe>"></iframe>
        <div style="height:120px"></div>
      </div>
      <iframe id="opaque" sandbox srcdoc="<p>Protected frame text</p>"
        style="position:absolute;left:320px;top:60px;width:80px;height:40px"></iframe>
      <iframe id="rotated" srcdoc="<p>Rotated frame text</p>"
        style="position:absolute;left:460px;top:60px;width:80px;height:40px;transform:rotate(8deg)"></iframe>
      <div style="position:absolute;left:310px;top:45px;width:120px;height:80px;background:rgb(30,30,30)"></div>
      </main>
    """)
    page.add_script_tag(path=str(root / 'capture-structure.js'))
    frames=page.evaluate("captureStructuredPage('screen-strict')")
    assert frames['text']=='Top document control'
    reports={event['path'].rsplit('#',1)[-1]: event['detail'] for event in frames['audit']['events']
             if event['code']=='iframe-not-captured'}
    assert 'same-origin-document; partially-clipped' in reports['nested'], reports
    assert 'document-unavailable; occluded' in reports['opaque'], reports
    assert 'same-origin-document; exposure-uncertain' in reports['rotated'], reports
    page.locator('#frame-scroll').evaluate('(el)=>{el.scrollTop=el.scrollHeight}')
    scrolled_frames=page.evaluate("captureStructuredPage('screen-strict')")
    assert any('#nested' in event['path'] and 'partially-clipped' not in event['detail']
               for event in scrolled_frames['audit']['events'] if event['code']=='iframe-not-captured'), scrolled_frames['audit']
    browser.close()

subprocess.run(['node','-e',r"""
const assert=require('node:assert/strict');
const B=require('./session-backup.js'), S=require('./stitch.js'), E=require('./epub.js');
const page=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const [restored]=B.importJSON(B.exportJSON({pages:[page]})).session.pages;
assert.deepEqual(restored.pageEvidence.region,page.pageEvidence.region);
assert.deepEqual(restored.pageEvidence.visibility,page.pageEvidence.visibility);
assert.deepEqual(restored.audit,page.audit);
assert.deepEqual(restored.originalEvidence,page.originalEvidence);
assert.deepEqual(restored.blocks.map(b=>b.contentTree),page.blocks.map(b=>b.contentTree));
const next={text:'Next manual page',joinPrevious:'paragraph'};
const merged=S.merge([restored,next]);
assert.deepEqual(merged.blocks.map(b=>b.text),[...page.blocks.map(b=>b.text),next.text]);
const epub=Buffer.from(E.build(merged.blocks,{title:'Geometry fixture'}).bytes);
assert.ok(epub.includes('Uncertain text'));
assert.ok(!epub.includes('Covered text'));
require('node:fs').writeFileSync(process.argv[1],epub);
""",str(artifacts/'copyfree_visibility.epub')],cwd=root,input=json.dumps(result),encoding='utf-8',check=True)
print('PASS: reader marker, clipping, visibility, overlays, slot, backup and EPUB')
