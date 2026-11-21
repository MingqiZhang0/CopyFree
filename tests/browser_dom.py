"""Chromium DOM fixtures; no real site access and no automatic page turns."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
fixture = r'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>结构测试图书</title>
<style>
body{margin:0;background:#eee;font:18px/1.8 serif}
.page{width:640px;padding:24px;background:white;margin:20px auto}
.curr-page{height:540px;overflow:hidden}
.old-page{position:fixed;left:1200px;top:20px}
p{margin:6px 0} .headline{font-size:24px;font-weight:bold}
</style></head><body>
<div class="page old-page"><div class="content"><p class="paragraph">前一页不应被复制</p></div></div>
<div class="page curr-page" data-page-number="12">
 <div class="content">
  <p class="headline headline-level-2">第一章　开始</p>
  <p class="paragraph" data-paragraph-id="p19">第一自然段有<strong>加粗</strong>和<em>强调</em>，以及<ruby>漢<rt>かん</rt></ruby>字。</p>
  <p class="paragraph" data-paragraph-id="p20">第二自然段内容完整。</p>
  <p class="paragraph" style="display:none">隐藏的正文绝不能复制</p>
 </div>
</div><div class="toolbar">翻页导航 123</div>
</body></html>'''

with sync_playwright() as p:
    browser=p.chromium.launch(**({'executable_path':'/usr/bin/chromium'} if Path('/usr/bin/chromium').exists() else {}),headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1000,'height':760})
    page.set_content(fixture)
    # Test-only site flag: the real domain cannot be contacted in this environment.
    original=(root/'extract.js').read_text()
    host_rule=next(line for line in original.splitlines() if line.strip().startswith('const isReader = '))
    reader_source=original.replace(host_rule,'  const isReader = true;')
    assert reader_source!=original, 'test-only hostname patch needs an update'
    page.add_script_tag(content=reader_source)
    r=page.evaluate("extractPageText('screen-strict')")
    assert r['hasCurrentReaderPage'] and r['isReaderPage'],r
    assert r['pageEvidence']['pageNumber']==12,r
    assert r['pageEvidence']['fingerprint'],r
    assert len(r['blocks'])==3,r
    assert r['blocks'][0]['kind']=='heading' and r['blocks'][0]['level']==2,r
    assert r['blocks'][1]['source']['paragraphId']=='data-paragraph-id:p19',r
    assert '前一页不应被复制' not in r['text'],r
    assert '隐藏的正文绝不能复制' not in r['text'],r
    assert '翻页导航' not in r['text'],r
    marks=set(mark for run in r['blocks'][1].get('inline',[]) for mark in run['marks'])
    assert {'strong','em','ruby','rt'} <= marks,(marks,r['blocks'][1])
    assert ''.join(run['text'] for run in r['blocks'][1]['inline'])==r['blocks'][1]['text']
    assert all(b['source']['path'] for b in r['blocks'])
    # Explicit original ID remains stable although the reader swaps its page DOM.
    page.evaluate('''() => {
      const curr=document.querySelector('.page.curr-page');
      curr.setAttribute('data-page-number','13');
      curr.querySelector('.content').innerHTML='<p class="paragraph" data-paragraph-id="p19">后半段继续。</p>';
    }''')
    r2=page.evaluate("extractPageText('screen-strict')")
    assert r2['blocks'][0]['source']['paragraphId']=='data-paragraph-id:p19'
    assert r2['pageEvidence']['pageNumber']==13

    generic=r'''<!doctype html><html><head><title>Generic</title>
<style>body{font:18px/1.6 Arial}article{max-width:700px;margin:auto} h1{font-size:30px} h2{font-size:25px}</style></head><body>
<article><h1>Book heading</h1><p>This paragraph has <strong>bold</strong> and <em>emphasis</em>.</p>
<blockquote><p>Quoted passage.</p></blockquote><ul><li>First item</li><li>Second item</li></ul>
<pre>One  Two\nThree</pre></article></body></html>'''
    page2=browser.new_page(viewport={'width':1000,'height':760})
    page2.set_content(generic)
    page2.add_script_tag(content=original)
    g=page2.evaluate("extractPageText('screen-strict')")
    kinds=[b['kind'] for b in g['blocks']]
    assert 'heading' in kinds,kinds
    assert 'quote' in kinds,kinds
    assert kinds.count('list-item')==2,kinds
    assert 'pre' in kinds,kinds
    assert all(b['source']['path'] for b in g['blocks'])
    print('PASS: Chromium visible DOM, current-page scoping, heading levels, ruby/inline styles, IDs, generic quotes/lists/pre')
    print('Douban sample:',json.dumps({'blocks':len(r['blocks']),'title':r['blocks'][0]['text'],'paragraph_id':r['blocks'][1]['source']['paragraphId']},ensure_ascii=False))
    browser.close()
