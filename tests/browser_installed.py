"""Installed MV3 acceptance via Chromium's extension toolbar action."""
import json
import os
from time import monotonic
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

from browser_support import artifacts

ROOT = Path(__file__).resolve().parents[1]
URL = 'https://copyfree-reader.test/read'
X = {'x': 'http://www.w3.org/1999/xhtml'}
PAGES = [
    '<h1>Same title</h1><p data-paragraph-id="shared">The lamp lit </p>',
    '<p data-paragraph-id="shared"><em>the room.</em></p><p data-paragraph-id="overlap">ABCDEFGHIJ</p>',
    '<p data-paragraph-id="overlap">HIJKLMNOP</p><blockquote><p>Keep this quote.</p></blockquote>'
    '<h1>Same title</h1><p><a href="#note" role="doc-noteref">See note</a>.</p><p id="note" role="doc-footnote">A note.</p>',
]


def launch(playwright, profile):
    context = playwright.chromium.launch_persistent_context(
        profile, channel='chromium', headless=True, accept_downloads=True,
        args=['--enable-unsafe-extension-debugging', f'--disable-extensions-except={ROOT}',
              f'--load-extension={ROOT}'])
    context.route(URL, lambda route: route.fulfill(
        content_type='text/html', body='<!doctype html><title>Reader acceptance</title>'
        '<nav>EXCLUDED TOOLBAR</nav><main></main><button>Next page</button><script>'
        f'const pages={json.dumps(PAGES)};let n=0;const main=document.querySelector("main");'
        'const render=()=>{main.innerHTML=pages[n]+'
        "'<div style=\"display:none\">EXCLUDED CACHED PAGE</div>'};render();"
        'document.querySelector("button").onclick=()=>{n++;render()};</script>'))
    session = context.browser.new_browser_cdp_session()
    session.send('Browser.setDownloadBehavior', {
        'behavior': 'allowAndName', 'downloadPath': str(artifacts), 'eventsEnabled': True})
    installed = session.send('Extensions.getExtensions')['extensions']
    extension = next(item for item in installed if item['name'] == 'CopyFree - Manual Pages')
    assert extension['enabled'], extension
    return context, session, extension['id']


def wait_until(reader, callback):
    deadline = monotonic() + 12
    while monotonic() < deadline:
        result = callback()
        if result:
            return result
        reader.wait_for_timeout(40)
    raise AssertionError('Timed out waiting for Chromium extension action')


class ActionPopup:
    def __init__(self, session, reader, target):
        self.browser = session
        self.reader = reader
        self.id = target['targetId']
        self.session = session.send('Target.attachToTarget', {'targetId': self.id})['sessionId']
        self.pending = {}
        self.sequence = 0
        session.on('Target.receivedMessageFromTarget', self.receive)

    def receive(self, event):
        if event.get('sessionId') != self.session:
            return
        message = json.loads(event['message'])
        if 'id' in message:
            self.pending[message['id']] = message

    def send(self, method, params=None):
        self.sequence += 1
        request = self.sequence
        self.browser.send('Target.sendMessageToTarget', {'sessionId': self.session,
            'message': json.dumps({'id': request, 'method': method, 'params': params or {}})})
        response = wait_until(self.reader, lambda: self.pending.pop(request, None))
        assert 'error' not in response, response
        return response['result']

    def evaluate(self, expression):
        response = self.send('Runtime.evaluate', {'expression': expression, 'returnByValue': True})
        assert 'exceptionDetails' not in response, response
        return response['result'].get('value')

    def click(self, selector):
        response = self.send('Runtime.evaluate', {
            'expression':f'document.querySelector({json.dumps(selector)}).click()', 'userGesture':True})
        assert 'exceptionDetails' not in response, response

    def count(self, expected):
        wait_until(self.reader, lambda: self.evaluate(
            "document.querySelector('#collector-count')?.textContent") == f'{expected} 页')

    def close(self):
        self.browser.remove_listener('Target.receivedMessageFromTarget', self.receive)
        targets=self.browser.send('Target.getTargets', {'filter':[{'type':'page'}]})['targetInfos']
        if any(target['targetId']==self.id for target in targets):
            self.browser.send('Target.closeTarget', {'targetId': self.id})
            wait_until(self.reader, lambda: all(target['targetId'] != self.id for target in
                self.browser.send('Target.getTargets', {'filter':[{'type':'page'}]})['targetInfos']))

    def restore(self, path):
        root = self.send('DOM.getDocument')['root']['nodeId']
        field = self.send('DOM.querySelector', {'nodeId': root, 'selector': '#collector-import-file'})
        self.send('DOM.setFileInputFiles', {'nodeId': field['nodeId'], 'files': [str(path)]})
        wait_until(self.reader, lambda: '已恢复 3 页' in self.evaluate(
            "document.querySelector('#message').textContent"))


def open_popup(session, extension, reader):
    reader.bring_to_front()
    targets = session.send('Target.getTargets', {'filter': [{'type': 'tab'}]})['targetInfos']
    tab = next(target for target in targets if target['url'] == reader.url and
               target.get('embedderData', {}).get('tabActive'))
    session.send('Extensions.triggerAction', {'id': extension, 'targetId': tab['targetId']})

    def find_popup():
        targets = session.send('Target.getTargets', {'filter': [{'type': 'page'}]})['targetInfos']
        return next((target for target in targets
                     if target['url'] == f'chrome-extension://{extension}/popup.html'), None)

    popup = ActionPopup(session, reader, wait_until(reader, find_popup))
    wait_until(reader, lambda: popup.evaluate("Boolean(document.querySelector('#record-page'))"))
    return popup


def download(popup, selector, filename):
    events = {}
    def track(event):
        if event['state'] in ('completed', 'canceled'):
            events[event['guid']] = event
    popup.browser.on('Browser.downloadProgress', track)
    try:
        popup.click(selector)
        event = wait_until(popup.reader, lambda: next(iter(events.values()), None))
        assert event['state'] == 'completed', event
        path = artifacts / filename
        (artifacts / event['guid']).replace(path)
        return path
    finally:
        popup.browser.remove_listener('Browser.downloadProgress', track)


if __name__ == '__main__':
    with TemporaryDirectory(prefix='copyfree-installed-') as profile, sync_playwright() as playwright:
        context, session, extension = launch(playwright, profile)
        print('Installed CopyFree on Chromium', context.browser.version, flush=True)
        reader = context.pages[0]
        reader.goto(URL)
        popup = open_popup(session, extension, reader)
        # The production manifest has no persistent host permissions.
        assert popup.evaluate("chrome.runtime.getManifest().host_permissions === undefined")
        popup.count(0)
        wait_until(reader, lambda: popup.evaluate("!document.querySelector('#record-page').disabled"))
        popup.click('#record-page')
        popup.count(1)
        popup.close()
        context.close()

        context, session, extension = launch(playwright, profile)
        reader = context.pages[0]
        reader.goto(URL)
        for index in (2, 3):
            reader.get_by_role('button', name='Next page').click()
            popup = open_popup(session, extension, reader)
            popup.count(index - 1)
            popup.click('#record-page')
            popup.count(index)
            popup.close()
        # The headless native popup can close on focus loss. Keep the same
        # extension document in a background tab for downloads and the file picker.
        target = session.send('Target.createTarget', {
            'url': f'chrome-extension://{extension}/popup.html', 'background': True})
        popup = ActionPopup(session, reader, target)
        popup.count(3)
        # The fixture knows this is a continuation. The separate source nodes do
        # not prove it to the extension, so use the existing manual seam control.
        popup.evaluate("""(() => {
          CopyFreeOpenMaintenance();
          const page=document.querySelector('#collector-seam-page');
          page.value='2';page.dispatchEvent(new Event('change'));
          const join=document.querySelector('#collector-join');
          join.value='join';join.dispatchEvent(new Event('change'));
        })()""")
        wait_until(reader, lambda:'衔接已更新' in popup.evaluate("document.querySelector('#message').textContent"))
        popup.send('Emulation.setFocusEmulationEnabled', {'enabled': True})
        popup.click('#collector-copy')
        wait_until(reader, lambda: '已复制' in popup.evaluate("document.querySelector('#message').textContent"))
        context.grant_permissions(['clipboard-read'], origin='https://copyfree-reader.test')
        reader.bring_to_front()
        copied = reader.evaluate('navigator.clipboard.readText()')
        txt_path = download(popup, '#collector-export', 'copyfree_installed.txt')
        assert txt_path.read_text(encoding='utf-8-sig') == (
            'Same title\nThe lamp lit the room.\nABCDEFGHIJ\nHIJKLMNOP\nKeep this quote.\n'
            'Same title\nSee note.\nA note.')
        assert copied.replace('\r\n', '\n') == txt_path.read_text(encoding='utf-8-sig'), repr(copied)
        epub_path = download(popup, '#collector-epub', 'copyfree_installed.epub')
        popup.click('#backup-panel summary')
        json_path = download(popup, '#collector-backup', 'copyfree_installed.json')
        data = json.loads(json_path.read_text(encoding='utf-8'))
        pages = data['session']['pages']
        assert len(pages) == 3 and all(page['originalEvidence']['nodes'] for page in pages)
        assert [page['text'] for page in pages] == [
            'Same title\n\nThe lamp lit ', 'the room.\n\nABCDEFGHIJ',
            'HIJKLMNOP\n\nKeep this quote.\n\nSame title\n\nSee note.\n\nA note.'
        ]
        context.on('dialog', lambda dialog: dialog.accept())
        popup.restore(json_path)
        restored_path = download(popup, '#collector-backup', 'copyfree_installed_restored.json')
        restored = json.loads(restored_path.read_text(encoding='utf-8'))['session']['pages']
        assert [p['originalEvidence'] for p in restored] == [p['originalEvidence'] for p in pages]
        popup.evaluate('CopyFreeOpenMaintenance()')
        audit_path = download(popup, '#collector-audit-report', 'copyfree_installed_audit.json')
        audit = json.loads(audit_path.read_text(encoding='utf-8'))
        assert [seam['source'] for seam in audit['seams']] == [
            'manual', 'matching-id-overlapping-text']
        assert audit['seams'][1]['uncertain']
        assert audit['reconstruction'] == []
        assert [entry['page'] for entry in audit['outputWitnesses'][1]] == [1, 2]
        with ZipFile(epub_path) as book:
            assert book.testzip() is None
            package = ET.fromstring(book.read('OEBPS/package.opf'))
            opf = {'o': 'http://www.idpf.org/2007/opf'}
            manifest = {item.get('id'): item.get('href') for item in package.findall('o:manifest/o:item', opf)}
            assert [manifest[item.get('idref')] for item in package.findall('o:spine/o:itemref', opf)] == [
                'cover.xhtml', 'chapter-001.xhtml', 'chapter-002.xhtml']
            nav = ET.fromstring(book.read('OEBPS/nav.xhtml'))
            targets = [link.get('href') for link in nav.findall('.//x:a', X) if link.text == 'Same title']
            assert len(targets) == 2 and len(set(targets)) == 2, targets
            chapters = [ET.fromstring(book.read(f'OEBPS/chapter-{i:03}.xhtml')) for i in (1, 2)]
            blocks = [[(''.join(node.itertext())) for node in doc.findall('.//x:p', X)] for doc in chapters]
            assert blocks == [['The lamp lit the room.', 'ABCDEFGHIJ', 'HIJKLMNOP', 'Keep this quote.'],
                              ['See note.', 'A note.']], blocks
            assert chapters[0].find('.//x:em', X).text == 'the room.'
            assert chapters[0].find('.//x:blockquote/x:p', X).text == 'Keep this quote.'
            link = next(el for el in chapters[1].findall('.//x:a', X) if el.text == 'See note')
            target = link.get('href').split('#', 1)[1]
            semantic = '{http://www.idpf.org/2007/ops}type'
            assert link.get(semantic) == 'noteref'
            note = chapters[1].find('.//x:aside', X)
            assert note.get('id') == target and note.get(semantic) == 'footnote'
        popup.close()
        # Reflow and scroll one actual text node while leaving cached pages hidden.
        ranges_url = URL + '-ranges'
        context.route(ranges_url, lambda route: route.fulfill(content_type='text/html', body="""
            <main><div id="clip" style="width:10ch;overflow:hidden;font:20px monospace">
            <p style="width:max-content;margin:0">ABCDEFGHIJKLMNOP</p></div>
            <div style="display:none">CACHED ADJACENT PAGE</div></main>
            <button onclick="const c=document.querySelector('#clip');c.style.fontSize='24px';c.style.width='9ch';
                c.scrollLeft=c.querySelector('p').getBoundingClientRect().width*7/16">
            Reflow and advance</button>"""))
        reader.goto(ranges_url)
        targets = session.send('Target.getTargets', {'filter': [{'type': 'tab'}]})['targetInfos']
        tab = next(target for target in targets if target['url'] == ranges_url)
        session.send('Extensions.triggerAction', {'id': extension, 'targetId': tab['targetId']})
        popup = ActionPopup(session, reader, session.send('Target.createTarget', {
            'url': f'chrome-extension://{extension}/popup.html', 'background': True}))
        popup.count(0)
        for index in (1, 2, 3):
            if index == 2:
                reader.set_viewport_size({'width': 900, 'height': 700})
                reader.get_by_role('button', name='Reflow and advance').click()
            wait_until(reader, lambda: popup.evaluate("!document.querySelector('#record-page').disabled"))
            popup.click('#record-page')
            popup.count(index)
        range_txt = download(popup, '#collector-export', 'copyfree_live_ranges.txt')
        popup.evaluate('CopyFreeOpenMaintenance()')
        range_audit = download(popup, '#collector-audit-report', 'copyfree_live_ranges.json')
        audit = json.loads(range_audit.read_text(encoding='utf-8'))
        assert range_txt.read_text(encoding='utf-8-sig') == 'ABCDEFGHIJKLMNOP\nHIJKLMNOP', (range_txt.read_text(encoding='utf-8-sig'),audit['seams'],audit['reconstruction'])
        assert audit['seams'][0]['source'] == 'same-live-node-overlap'
        assert audit['seams'][0]['retained']['page'] == 1
        assert audit['seams'][0]['omitted']['page'] == 2
        assert audit['seams'][0]['omitted']['range'] == [7,10]
        assert audit['outputWitnesses'][0][1]['witness'][0]['ranges'] == [[10,16]]
        assert audit['seams'][1]['source'] == 'same-live-node-repeat'
        range_book = download(popup, '#collector-epub', 'copyfree_live_ranges.epub')
        with ZipFile(range_book) as book:
            chapter = ET.fromstring(book.read('OEBPS/chapter-001.xhtml'))
            assert [''.join(el.itertext()) for el in chapter.findall('.//x:p', X)] == [
                'ABCDEFGHIJKLMNOP', 'HIJKLMNOP']
        popup.close()
        # Render extracted XHTML with the EPUB stylesheet in Chromium.
        with ZipFile(epub_path) as book:
            css = book.read('OEBPS/styles.css').decode()
            chapter = book.read('OEBPS/chapter-001.xhtml').decode()
        preview = context.new_page()
        preview.route('https://epub-preview.test/**', lambda route: route.fulfill(
            content_type='text/css' if route.request.url.endswith('.css') else 'application/xhtml+xml',
            body=css if route.request.url.endswith('.css') else chapter))
        preview.goto('https://epub-preview.test/chapter-001.xhtml')
        assert preview.locator('blockquote p').inner_text() == 'Keep this quote.'
        assert preview.locator('blockquote').evaluate("(e)=>parseFloat(getComputedStyle(e).borderLeftWidth)") > 0
        assert preview.locator('em').evaluate("(e)=>getComputedStyle(e).fontStyle") == 'italic'
        preview.close()

        # Restricted page must fail before recording.
        reader.goto('chrome://version/')
        popup = ActionPopup(session, reader, session.send('Target.createTarget', {
            'url': f'chrome-extension://{extension}/popup.html', 'background': True}))
        wait_until(reader, lambda: popup.evaluate("document.querySelector('#message')?.textContent"))
        assert popup.evaluate("document.querySelector('#record-page').disabled")
        context.close()
    print('PASS: installed toolbar action, real injection, persistent pages, TXT, EPUB and JSON restore')


    def undo(popup, accept, count):
        dialogs = []

        def observe(event):
            if event.get('sessionId') != popup.session:
                return
            message = json.loads(event['message'])
            if message.get('method') == 'Page.javascriptDialogOpening':
                dialogs.append(message['params'])

        popup.browser.on('Target.receivedMessageFromTarget', observe)
        try:
            popup.send('Page.enable')
            popup.evaluate("setTimeout(()=>document.querySelector('#collector-undo').click(),0)")
            wait_until(popup.reader, lambda: dialogs)
            assert dialogs[0]['type'] == 'confirm' and f'第 {count} 页' in dialogs[0]['message']
            popup.send('Page.handleJavaScriptDialog', {'accept': accept})
            popup.count(count-int(accept))
        finally:
            popup.browser.remove_listener('Target.receivedMessageFromTarget', observe)


    def snapshot(session, extension, reader, filename):
        popup = ActionPopup(session, reader, session.send('Target.createTarget', {
            'url': f'chrome-extension://{extension}/popup.html', 'background': True}))
        wait_until(reader, lambda: popup.evaluate("document.querySelector('#collector-backup')?.disabled === false"))
        popup.click('#backup-panel summary')
        backup = download(popup, '#collector-backup', filename)
        popup.close()
        return json.loads(backup.read_text(encoding='utf-8'))['session']


    with TemporaryDirectory(prefix='copyfree-undo-') as profile, sync_playwright() as playwright:
        context, session, extension = launch(playwright, profile)
        reader = context.pages[0]
        reader.goto(URL)
        popup = open_popup(session, extension, reader)
        popup.count(0)
        wait_until(reader, lambda: popup.evaluate("""(()=>{
          const undo=document.querySelector('#collector-undo');
          const rect=undo.getBoundingClientRect();
          return undo.disabled && rect.width>0 && rect.height>0 &&
            rect.right<=document.body.clientWidth &&
            document.body.scrollWidth===document.body.clientWidth &&
            document.querySelector('#maintenance').hidden &&
            !document.querySelector('#collector-clear').getClientRects().length;
        })()"""))
        for count in (1, 2):
            wait_until(reader, lambda: popup.evaluate("!document.querySelector('#record-page').disabled"))
            popup.click('#record-page')
            popup.count(count)
            wait_until(reader, lambda: popup.evaluate("!document.querySelector('#collector-undo').disabled"))
            popup.close()
            if count == 1:
                reader.get_by_role('button', name='Next page').click()
                popup = open_popup(session, extension, reader)
                popup.count(1)
        before = snapshot(session, extension, reader, 'undo_before.json')
        popup = open_popup(session, extension, reader)
        popup.count(2)
        undo(popup, False, 2)
        popup.close()
        assert snapshot(session, extension, reader, 'undo_cancelled.json') == before
        popup = open_popup(session, extension, reader)
        popup.count(2)
        undo(popup, True, 2)
        popup.close()
        assert snapshot(session, extension, reader, 'undo_after.json')['pages'] == before['pages'][:1]
        context.close()

        context, session, extension = launch(playwright, profile)
        reader = context.pages[0]
        reader.goto(URL)
        popup = open_popup(session, extension, reader)
        popup.count(1)
        undo(popup, True, 1)
        assert popup.evaluate("document.querySelector('#collector-undo').disabled")
        popup.close()
        popup = open_popup(session, extension, reader)
        popup.count(0)
        wait_until(reader, lambda: popup.evaluate("!document.querySelector('#record-page').disabled"))
        popup.click('#record-page')
        popup.count(1)
        context.close()
    print('PASS: installed toolbar undo visibility, cancellation, exact retained page, restart, empty session and recording again')

    if os.environ.get('COPYFREE_PUBLIC_PREVIEW') == '1':
        with TemporaryDirectory(prefix='copyfree-public-') as profile, sync_playwright() as playwright:
            context, session, extension = launch(playwright, profile)
            reader = context.pages[0]
            reader.goto('https://read.douban.com/reader/ebook/154591703/toc/1/', wait_until='domcontentloaded')
            quote = reader.locator('.curr-page p.quote').first
            quote.wait_for(timeout=15000)
            expected = quote.inner_text().strip()
            popup = open_popup(session, extension, reader)
            popup.count(0)
            wait_until(reader, lambda: popup.evaluate("!document.querySelector('#record-page').disabled"))
            popup.click('#record-page')
            popup.count(1)
            popup.close()
            popup = ActionPopup(session, reader, session.send('Target.createTarget', {
                'url': f'chrome-extension://{extension}/popup.html', 'background': True}))
            popup.count(1)
            txt = download(popup, '#collector-export', 'public-preview.txt')
            assert expected in txt.read_text(encoding='utf-8-sig').splitlines()
            epub = download(popup, '#collector-epub', 'public-preview.epub')
            with ZipFile(epub) as book:
                nav = ET.fromstring(book.read('OEBPS/nav.xhtml'))
                assert all(''.join(link.itertext()) != expected for link in nav.findall('.//x:a', X))
                chapters = [ET.fromstring(book.read(name)) for name in book.namelist()
                            if name.startswith('OEBPS/chapter-') and name.endswith('.xhtml')]
                assert any(''.join(block.itertext()) == expected for chapter in chapters
                           for block in chapter.findall('.//x:blockquote/x:p', X))
            txt.unlink()
            epub.unlink()
            context.close()
        print('PASS: public preview recorded through installed toolbar and exported TXT/EPUB')
