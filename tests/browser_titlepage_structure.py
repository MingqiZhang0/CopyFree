"""Rendered reader title-page evidence: metadata nodes do not become headings."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
src=(root/'capture-structure.js').read_text()
src=src.replace(next(x for x in src.splitlines() if 'const reader = ' in x),'  const reader = true;')
html='''<!doctype html><html><head><style>
body{margin:0}.page{max-width:760px;margin:auto;padding:30px}
h1{font-size:36px}.info-list div{font-size:17px;margin:5px}.title-page-wrapper{font-family:serif}
</style></head><body><div class="page curr-page" data-page-number="1">
<div class="title-page-wrapper"><h1 class="title">人间失格</h1>
<h2 class="subtitle">日本战后文学作品</h2><div class="info-list">
<div class="author">作者：太宰治</div><div class="translator">译者：杨伟</div>
<div class="publisher">出版方：某出版社</div></div>
<div class="copyright">© 权利声明</div>
</div></div></body></html>'''
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1200,'height':900})
 page.set_content(html)
 page.add_script_tag(content=src)
 r=page.evaluate("captureStructuredPage('screen-strict')")
 expected={'book-title':'人间失格','book-subtitle':'日本战后文学作品',
   'book-author':'作者：太宰治','book-translator':'译者：杨伟',
   'book-publisher':'出版方：某出版社','book-copyright':'© 权利声明'}
 by_kind={b['kind']:b['text'] for b in r['blocks']}
 for k,v in expected.items():assert by_kind.get(k)==v,(k,by_kind)
 assert r['frontMatter']['title']=='人间失格',r
 assert r['frontMatter']['author']=='太宰治',r
 assert not any(b['kind']=='heading' for b in r['blocks']),r
 browser.close()
print('PASS: rendered reader title page book-title/author/translator/publisher/copyright semantics')
