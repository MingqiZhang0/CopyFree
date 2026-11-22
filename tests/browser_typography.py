"""End-to-end real Chromium fixture: CSS-only titles, nested-span headings, false positives.
This tests our synthetic DOM, NOT a logged-in Douban page or original publisher source.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_support import launch_chromium, artifacts
import json,os,subprocess,zipfile,xml.etree.ElementTree as ET
root=Path(__file__).resolve().parents[1]
source=(root/'extract.js').read_text(encoding='utf-8')
site_rule=next(line for line in source.splitlines() if line.strip().startswith('const isReader = '))
source=source.replace(site_rule,'  const isReader = true;')
assert source != (root/'extract.js').read_text(encoding='utf-8')
fixture=r'''<!doctype html><html lang="zh-CN"><head><title>排版分类夹具</title><meta charset="utf-8"/>
<style>
body{margin:0;background:#e8e8e8;font-family:serif}
.page{width:680px;margin:5px auto;background:white;padding:25px 40px}
.page.curr-page{min-height:1580px}
.content{font-family:"Songti SC",serif}
p.paragraph{font-size:16px;font-weight:400;line-height:28px;margin:6px 0;text-align:justify;text-indent:32px}
p.chapter-head{font-size:28px;font-weight:700;text-align:center;text-indent:0;margin:15px 0}
p.subhead{font-size:23px;font-weight:700;text-align:center;text-indent:0;margin:21px 0 11px}
p.paragraph.inner-style{text-align:center;text-indent:0;margin:22px 0 11px}
p.paragraph.inner-style span{font-size:23px;font-weight:700}
.bold-ordinary{font-weight:700}
.page.old-page{display:none}
</style></head><body>
<div class="page old-page"><p class="paragraph">页面不应收录</p></div>
<div class="page curr-page" data-page-number="17"><div class="content">
<p class="headline headline-level-2 chapter-head">导读文章</p>
<p class="paragraph">这里是一段常规正文字号的阅读器文本，用来建立正文排版基线，同时提供足够的参照字数。</p>
<p class="paragraph subhead">“多余人意识”</p>
<p class="paragraph">这是第一小节的正文，字体、字重和缩进都遵循普通文本的布局规则。</p>
<p class="paragraph inner-style"><span>无产阶级运动与“叛徒意识”</span></p>
<p class="paragraph">这是第二小节的正文内容，其字体大小与第一小节的正文相同。</p>
<p class="paragraph subhead">“丑角精神”</p>
<p class="paragraph">这是第三小节的正文，只有<span class="bold-ordinary">这几个强调文字</span>是粗体，整段仍应归为正文。</p>
<p class="paragraph inner-style"><span>太宰治与《圣经》</span></p>
<p class="paragraph">这是第四小节的正文。<span style="font-size:20px">这里的大字号强调</span>也不能导致整段被当成标题。</p>
<p class="paragraph subhead">“永远的少年”</p>
<p class="paragraph">这里是最后一节正文，包含标准字体大小。<em>还包括斜体强调</em>与<u>下划线</u>。</p>
</div></div></body></html>'''
with sync_playwright() as playwright:
 browser=launch_chromium(playwright)
 page=browser.new_page(viewport={'width':1200,'height':2400},device_scale_factor=1.25)
 page.set_content(fixture)
 page.add_script_tag(content=source)
 result=page.evaluate("extractPageText('screen-strict')")
 if result['truncated']: raise AssertionError('Unexpected truncation')
 titles=['“多余人意识”','无产阶级运动与“叛徒意识”','“丑角精神”','太宰治与《圣经》','“永远的少年”']
 for title in titles:
  b=next((b for b in result['blocks'] if b['text']==title),None)
  assert b,('missing block',title)
  assert b['kind']=='heading' and b['level']==3,(title,b)
  assert b['classification']['method']=='inferred-typography',b
  assert 'font-size-ratio:' in str(b['classification']['signals']),b
  assert b['typography']['dominant']['fontSizePx']==23,b
  assert b['classification']['baselineFontSizePx']==16,b
  assert b['geometry']['width']>0,b
  assert b['source']['path'],b
 paragraphs=[b for b in result['blocks'] if '这里是' in b['text'] or '这里的大字号' in b['text']]
 assert paragraphs and all(b['kind']=='paragraph' for b in paragraphs),paragraphs
 assert result['pageEvidence']['inferredHeadings']==5,result['pageEvidence']
 assert result['pageEvidence']['viewport']['devicePixelRatio']==1.25
 assert '页面不应收录' not in result['text']
 # Semantic and CSS-derived inline styles survive the typography tests.
 body=next(b for b in result['blocks'] if '这里的大字号强调' in b['text'])
 assert any(r.get('sizeEm') for r in body.get('inline',[])),body
 assert all(''.join(r['text'] for r in b.get('inline',[]))==b['text'] for b in result['blocks'] if 'inline' in b)
 # Relative classification should survive user font scaling (no fixed 18/20px thresholds).
 scaled=(fixture.replace('font-size:16px','font-size:20px')
         .replace('font-size:23px','font-size:29px')
         .replace('font-size:28px','font-size:35px'))
 page.set_content(scaled)
 scaled_result=page.evaluate("extractPageText('screen-strict')")
 for title in titles:
  block=next(b for b in scaled_result['blocks'] if b['text']==title)
  assert block['kind']=='heading' and block['level']==3,(title,block)
  assert block['classification']['baselineFontSizePx']==20,block
 browser.close()
 payload=json.dumps(result,ensure_ascii=False)
 node_script=r'''
const fs=require('node:fs'),assert=require('node:assert/strict');
const data=JSON.parse(fs.readFileSync(0,'utf8'));
const root=process.argv[1];
const B=require(root+'/session-backup.js'),S=require(root+'/stitch.js'),E=require(root+'/epub.js');
const page={text:data.text,blocks:data.blocks,title:data.title,pageEvidence:data.pageEvidence,createdAt:123};
const backup=B.exportJSON({version:3,pages:[page],title:'Typography proof'},'source-key');
const restored=B.importJSON(backup).session;
assert.deepEqual(restored.pages[0].blocks.map(b=>b.typography.dominant.fontSizePx),data.blocks.map(b=>b.typography.dominant.fontSizePx));
assert.equal(restored.pages[0].pageEvidence.inferredHeadings,5);
const merged=S.merge(restored.pages);
const epub=E.build(merged.blocks,{title:'Typography proof',date:new Date('2026-11-21T12:00:00Z')});
fs.writeFileSync(require('node:path').join(process.argv[2],'copyfree_v19_typography_test.epub'),epub.bytes);
process.stdout.write(JSON.stringify({backupBytes:backup.length,chapters:epub.chapters,blocks:merged.blocks.length}));
'''
 process=subprocess.run(['node','-e',node_script,str(root),str(artifacts)],input=payload,capture_output=True,encoding='utf-8',check=True)
 details=json.loads(process.stdout)
 with zipfile.ZipFile(artifacts/'copyfree_v19_typography_test.epub') as z:
  names=z.namelist()
  assert z.testzip() is None
  doc=ET.fromstring(z.read('OEBPS/chapter-001.xhtml'))
  nav=ET.fromstring(z.read('OEBPS/nav.xhtml'))
  x={'x':'http://www.w3.org/1999/xhtml'}
  h3=[''.join(e.itertext()) for e in doc.findall('.//x:h3',x)]
  assert h3==titles,(h3,titles)
  nav_names=[''.join(e.itertext()) for e in nav.findall('.//x:a',x)]
  for title in titles:assert title in nav_names,(title,nav_names)
  spans=doc.findall('.//x:span',x)
  assert any('font-size' in e.attrib.get('style','') for e in spans),'nested font-size missing'
  assert len(doc.findall('.//x:p',x))>=6
 with zipfile.ZipFile(artifacts/'copyfree_v19_typography_test.epub') as z:
  css=z.read('OEBPS/styles.css').decode()
 node_weight_env=dict(os.environ,COPYFREE_TEST_ARTIFACTS=str(artifacts))
 weight_epub=artifacts/'copyfree-font-weight.epub'
 if not weight_epub.exists():
  subprocess.run(['node',str(root/'tests'/'epub.test.cjs')],env=node_weight_env,check=True)
 with zipfile.ZipFile(weight_epub) as z:
  browser=launch_chromium(playwright)
  page=browser.new_page()
  for chapter in ('chapter-001.xhtml','chapter-002.xhtml'):
   html=z.read('OEBPS/'+chapter).decode()
   page.route('https://weights.test/**',lambda route: route.fulfill(
    content_type='text/css' if route.request.url.endswith('.css') else 'application/xhtml+xml',
    body=css if route.request.url.endswith('.css') else html))
   page.goto('https://weights.test/'+chapter)
   if chapter=='chapter-001.xhtml':
    assert page.locator('main p').evaluate_all(
     'ps => ps.map(p => getComputedStyle(p).fontWeight)')==['700','400','400','700']
    assert page.locator('main p span, main strong').evaluate_all(
     'nodes => nodes.map(n => getComputedStyle(n).fontWeight)')==['700','400']
   else:
    assert page.locator('main h2, main h2 span').evaluate_all(
     'nodes => nodes.map(n => getComputedStyle(n).fontWeight)')==['400','700']
   page.unroute_all()
  browser.close()
 print('PASS: Chromium computed weights for plain, whole, mixed, reset and heading fixtures')
 print('PASS: Chromium 5 CSS-only heading recoveries, no bold-body false positives, font scaling, nested-span font size, DOM evidence, JSON round-trip, EPUB XHTML and TOC')
 print(json.dumps(details,ensure_ascii=False))
