"""Strict-mode visibility regression: no characters beyond clipped current page."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import time
root=Path(__file__).resolve().parents[1]
src=(root/'extract.js').read_text()
site_rule=next(line for line in src.splitlines() if line.strip().startswith('const isReader = '))
src=src.replace(site_rule,'  const isReader = true;')
with sync_playwright() as p:
 browser=p.chromium.launch(**({'executable_path':'/usr/bin/chromium'} if Path('/usr/bin/chromium').exists() else {}),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':900,'height':720})
 full='开始。'+'可见正文ABC123。'*1800+'隐藏的末尾-END'
 page.set_content('''<html><head><style>body{margin:0}.page{margin:16px auto;width:520px;height:290px;
 overflow:hidden;font:18px/28px serif}p{margin:0}</style></head><body><div class="page curr-page">
 <p class="paragraph" id="long"></p></div></body></html>''')
 page.locator('#long').evaluate('(el,text)=>{el.textContent=text}',full)
 page.add_script_tag(content=src)
 start=time.monotonic()
 data=page.evaluate("extractPageText('screen-strict')")
 duration=time.monotonic()-start
 assert data['blocks'],data
 b=data['blocks'][0]
 assert b['text'].startswith('开始。')
 assert len(b['text'])<len(full)/5,(len(b['text']),len(full))
 assert '隐藏的末尾-END' not in b['text']
 assert b['endsMidParagraph'] is True,b
 assert data['truncated'] is False,data
 assert len(b['inline'])<20,'Run segmentation must not devolve into one segment per character'
 print('PASS: viewport/overflow clipping, no hidden end text, faithful boundary flag, bounded inline runs;',round(duration,2),'s')
 browser.close()
