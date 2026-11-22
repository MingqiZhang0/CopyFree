"""Installed extension regression for CSS scope and fail-closed recording."""
import json
import os
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

import browser_installed as ui
import browser_public_acceptance as p3

URL = 'https://capture-scope.test/read'
FIRST = '这是译者的第一段说明，包含连续文字与中文标点。' * 12
SECOND = '第二段保留引号“原样记录”，也保留自然的停顿。' * 10
OUTSIDE = 'EXCLUDED ADJACENT'
TITLE = '译者前言'
NS = {'x': 'http://www.w3.org/1999/xhtml'}


with TemporaryDirectory(prefix='copyfree-rejection-') as tmp, sync_playwright() as playwright:
    branded = os.environ.get('COPYFREE_BROWSER_EXE')
    if branded:
        context, session, extension = p3.launch(playwright, tmp, branded, ui.artifacts)
    else:
        context, session, extension = ui.launch(playwright, tmp)
    try:
        # These reader-cached adjacent elements have rendered boxes beyond
        # the viewport and distinct computed styles. No style should be
        # registered merely while determining whether to traverse them.
        context.route(URL, lambda route: route.fulfill(content_type='text/html', body=f"""
            <!doctype html><meta charset="utf-8"><style>
              main {{width:690px;margin:auto;color:#222}} p {{line-height:1.65;text-indent:2em}}
              .adjacent {{position:absolute;top:1800px}} nav {{position:fixed;right:0;top:0}}
            </style>
            <nav>上一页 / 下一页</nav>
            <main><h1>{TITLE}</h1><p>{FIRST}</p><p><em>{SECOND}</em></p>
            {''.join(f'<span class="adjacent" style="--cache-id:{i};color:rgb(1,{i//256},{i%256})">{OUTSIDE}</span>' for i in range(380))}
            </main>"""))
        reader = context.pages[0]
        reader.goto(URL)
        popup = ui.open_popup(session, extension, reader)
        popup.count(0)
        ui.wait_until(reader, lambda: popup.evaluate("!document.querySelector('#record-page').disabled"))
        popup.click('#record-page')
        # Inspect the actual product response rather than timing out on a
        # count when the old collector reports failure.
        message = "document.querySelector('#message').textContent"
        ui.wait_until(reader, lambda: popup.evaluate(message))
        assert '已记录第 1 页' in popup.evaluate(message), popup.evaluate(message)
        popup.close()
        popup = ui.ActionPopup(session, reader, session.send('Target.createTarget', {
            'url': f'chrome-extension://{extension}/popup.html', 'background': True}))
        popup.count(1)
        popup.click('#backup-panel summary')
        popup.evaluate('CopyFreeOpenMaintenance()')
        popup.evaluate("document.querySelector('#collector-block-kind').value='heading-1'")
        popup.click('#collector-block-apply')
        ui.wait_until(reader, lambda: '结构修正已保存' in popup.evaluate(message))
        before = ui.download(popup, '#collector-backup', 'rejection_before.json')
        baseline = json.loads(before.read_text(encoding='utf-8'))['session']
        saved = baseline['pages'][0]
        assert saved['blocks'][0]['classification']['method']=='manual'
        assert saved['text'] == '\n\n'.join([TITLE, FIRST, SECOND])
        ranges = [row for row in saved['originalEvidence']['nodes'] if row.get('value') in (FIRST, SECOND)]
        assert [row['value'] for row in ranges] == [FIRST, SECOND]
        for row in ranges:
            assert row['visibility']['ranges'] == [[0, len(row['value'])]]
        assert OUTSIDE not in saved['text']
        # A real in-scope oversized value must still fail before any write.
        reader.evaluate("document.querySelector('p').setAttribute('data-limit','u'.repeat(4097))")
        popup.click('#record-page')
        ui.wait_until(reader, lambda: 'CF-ATTR' in popup.evaluate(message))
        assert '属性' in popup.evaluate(message)
        popup.count(1)
        popup.click('#diagnose-page')
        diagnostic_value = "document.querySelector('#diagnostic-preview').value"
        diagnostic = ui.wait_until(reader, lambda: popup.evaluate(diagnostic_value))
        summary = json.loads(diagnostic)
        assert summary['failureCode']=='CF-ATTR'
        assert summary['capture']['originalObservationAborted'] is True
        assert summary['capture']['limits']['attributeCharacters']==4096
        assert not any(value in diagnostic for value in (URL, FIRST, SECOND, 'data-limit', 'uuuu'))
        after = ui.download(popup, '#collector-backup', 'rejection_after.json')
        assert json.loads(after.read_text(encoding='utf-8'))['session'] == baseline
        txt = ui.download(popup, '#collector-export', 'rejection.txt')
        assert txt.read_text(encoding='utf-8-sig') == '\n'.join([TITLE, FIRST, SECOND])
        output = ui.download(popup, '#collector-epub', 'copyfree_rejection.epub')
        with ZipFile(output) as book:
            body = ET.fromstring(book.read('OEBPS/chapter-001.xhtml'))
            assert [''.join(p.itertext()) for p in body.findall('.//x:p', NS)] == [FIRST, SECOND]
            assert body.find('.//x:em', NS).text == SECOND
        reader.evaluate('''() => {
          const p=document.querySelector('p');
          p.removeAttribute('data-limit');
          p.replaceChildren(...Array.from({length:380},(_,i)=>{
            const span=document.createElement('span');
            span.style.color='rgb(1,'+Math.floor(i/256)+','+i%256+')';
            span.textContent='字';
            return span;
          }));
        }''')
        popup.click('#record-page')
        ui.wait_until(reader, lambda: 'CF-CSS' in popup.evaluate(message))
        popup.count(1)
        reader.locator('main p').first.evaluate('(element,text)=>{element.textContent=text}', FIRST)
        popup.click('#record-page')
        popup.count(2)
        final = ui.download(popup, '#collector-backup', 'rejection_final.json')
        assert json.loads(final.read_text(encoding='utf-8'))['session']['pages'][0] == saved
        observed = reader.locator('main p').first.evaluate("""p => {
          Object.assign(p.style, {width:'1em', textIndent:'0', overflowWrap:'anywhere'});
          p.textContent='字'.repeat(300);
          const range=document.createRange();
          range.selectNodeContents(p.firstChild);
          return Array.from(range.getClientRects(), r=>[r.left,r.top,r.width,r.height]);
        }""")
        assert len(observed) == 300
        popup.click('#record-page')
        ui.wait_until(reader, lambda: '已记录第 3 页' in popup.evaluate(message) or 'CF-' in popup.evaluate(message))
        assert '已记录第 3 页' in popup.evaluate(message), popup.evaluate(message)
        fragmented = ui.download(popup, '#collector-backup', 'rejection_fragmented.json')
        pages = json.loads(fragmented.read_text(encoding='utf-8'))['session']['pages']
        row = next(row for row in pages[-1]['originalEvidence']['nodes'] if row.get('value') == '字'*300)
        assert row['rects'] == observed
        assert 0 < pages[-1]['text'].count('字') < 300
        assert pages[0] == saved
        context.on('dialog', lambda dialog: dialog.accept())
        popup.restore(fragmented)
        restored = ui.download(popup, '#collector-backup', 'rejection_fragmented_restored.json')
        assert json.loads(restored.read_text(encoding='utf-8'))['session']['pages'] == pages
        print('PASS: 300 exact Range rectangles saved, backed up and restored without adding offscreen glyphs to output')
        print('PASS:',context.browser.version,'offscreen CSS excluded, real limit rejected, long Chinese TXT/EPUB exact, prior session intact')
    finally:
        context.close()
