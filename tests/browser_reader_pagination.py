"""Synthetic reader-specific capture with cropped paragraph and hidden noncurrent pages."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
src=(root/'capture-structure.js').read_text()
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
 b=pw.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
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
 b.close()
print('PASS: current page boundary, page IDs, clipped text, loose text, display:contents and explicit closed-shadow uncertainty')
