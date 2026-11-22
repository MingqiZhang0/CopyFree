"""Opt-in P3 compatibility probe. Public text and exports stay in a temporary profile."""
import argparse
import difflib
import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

import browser_installed as ui

SITES = {
    'wikisource': ("https://en.wikisource.org/wiki/Alice%27s_Adventures_in_Wonderland_(1866)/Chapter_1",
                   '.mw-parser-output p'),
    'standardebooks': ('https://standardebooks.org/ebooks/lewis-carroll/alices-adventures-in-wonderland/john-tenniel/text/chapter-1',
                      'section p'),
}
TEXT_NS = {'x': 'http://www.w3.org/1999/xhtml'}


def normal(text):
    # Ignore browser whitespace collapsing only. Preserve punctuation, Unicode,
    # character order and word boundaries; U+200B has no visible glyph.
    return re.sub(r'[ \t\r\n\f]+', ' ', text.replace(chr(8203), '')).strip(' ')


def launch(playwright, profile, executable, output, extension_root=ui.ROOT):
    context = playwright.chromium.launch_persistent_context(
        profile, executable_path=executable, headless=False, viewport={'width': 1280, 'height': 900},
        ignore_default_args=['--disable-extensions'],
        args=['--enable-unsafe-extension-debugging', '--disable-first-run-ui'])
    session = context.browser.new_browser_cdp_session()
    extension = session.send('Extensions.loadUnpacked', {'path': str(extension_root)})['id']
    session.send('Browser.setDownloadBehavior', {
        'behavior': 'allowAndName', 'downloadPath': str(output), 'eventsEnabled': True})
    return context, session, extension


def sample(reader, selector):
    return reader.locator(selector).evaluate_all("""ps => ps.flatMap(p=>{
      const r=p.getBoundingClientRect(), css=getComputedStyle(p);
      if(!r.width||!r.height||r.left<0||r.right>innerWidth||r.top<0||
         r.bottom>innerHeight||css.visibility!=='visible')return [];
      const lines=document.createRange();
      lines.selectNodeContents(p);
      const visible=[...lines.getClientRects()].filter(rect=>rect.width&&rect.height).every(rect=>{
        if(rect.top<0||rect.bottom>innerHeight||rect.left<0||rect.right>innerWidth)return false;
        return [.1,.5,.9].every(f=>p.contains(document.elementFromPoint(
          rect.left+rect.width*f,(rect.top+rect.bottom)/2)));
      });
      return visible&&p.innerText.trim().length>=30?[p.innerText]:[];
    })""")


def check_order(document, paragraphs, label):
    document = normal(document)
    offset = 0
    for index, paragraph in enumerate(paragraphs, 1):
        needle = normal(paragraph)
        found = document.find(needle, offset)
        if found < 0:
            match=difflib.SequenceMatcher(None,needle,document[offset:],autojunk=False).find_longest_match()
            raise AssertionError(f'{label}: paragraph {index}, {len(needle)} chars, best matching run {match.size} at paragraph offset {match.a}, zero width {needle.count(chr(8203))}')
        offset = found + len(needle)


def epub_text(path):
    with ZipFile(path) as book:
        assert book.testzip() is None
        opf = ET.fromstring(book.read('OEBPS/package.opf'))
        ns = {'o': 'http://www.idpf.org/2007/opf'}
        manifest = {item.get('id'): item.get('href') for item in opf.findall('o:manifest/o:item', ns)}
        chapters = [manifest[item.get('idref')] for item in opf.findall('o:spine/o:itemref', ns)
                    if manifest[item.get('idref')].startswith('chapter-')]
        assert chapters
        return '\n'.join(''.join(ET.fromstring(book.read('OEBPS/' + chapter)).find('x:body', TEXT_NS).itertext())
                         for chapter in chapters)


def run(playwright, executable, site):
    url, selector = SITES[site]
    with TemporaryDirectory(prefix='copyfree-p3-') as temporary:
        root = Path(temporary)
        profile = root / 'profile'
        ui.artifacts = root
        context, session, extension = launch(playwright, profile, executable, root)
        version = context.browser.version
        reader = context.pages[0]
        baselines = []
        try:
            for index in range(3):
                if index in (0, 2):
                    response = reader.goto(url, wait_until='domcontentloaded', timeout=20000)
                    assert response.ok, f'{site} HTTP {response.status}'
                    reader.locator(selector).first.wait_for(timeout=10000)
                if index == 0:
                    reader.locator(selector).evaluate_all(
                        "nodes=>nodes.find(p=>p.innerText.trim().length>100)?.scrollIntoView({block:'start'})")
                else:
                    reader.evaluate('(offset)=>window.scrollTo(0,offset)', offset)
                    reader.mouse.wheel(0, 650)
                    reader.wait_for_timeout(300)
                baseline = sample(reader, selector)
                assert baseline, f'{site}: no fully visible independent paragraph on screen {index+1}'
                if baselines:
                    assert baseline != baselines[-1], f'{site}: same screen after scroll'
                baselines.append(baseline)
                offset = reader.evaluate('window.scrollY')
                popup = ui.open_popup(session, extension, reader)
                popup.count(index)
                ui.wait_until(reader, lambda: popup.evaluate("!document.querySelector('#record-page').disabled"))
                popup.click('#record-page')
                try:
                    popup.count(index+1)
                except AssertionError:
                    print(json.dumps({'site':site,'screen':index+1,
                          'message':popup.evaluate("document.querySelector('#message').textContent")}),flush=True)
                    print(reader.evaluate('() => {'+(ui.ROOT/'capture-structure.js').read_text(encoding='utf-8')+
                        ';const r=captureStructuredPage("screen-strict");return {truncated:r.truncated,'
                        'length:r.text.length, events:r.audit.events.map(e=>e.code)};}'),flush=True)
                    raise
                popup.close()
                if index == 1:
                    context.close()
                    context, session, extension = launch(playwright, profile, executable, root)
                    reader = context.pages[0]
            popup = ui.ActionPopup(session, reader, session.send('Target.createTarget', {
                'url': f'chrome-extension://{extension}/popup.html', 'background': True}))
            popup.count(3)
            popup.click('#backup-panel summary')
            backup = ui.download(popup, '#collector-backup', 'before.json')
            pages = json.loads(backup.read_text(encoding='utf-8'))['session']['pages']
            for i, (saved, expected) in enumerate(zip(pages, baselines, strict=True), 1):
                check_order(saved['text'], expected, f'{site} capture {i}')
                nodes = saved['originalEvidence']['nodes']
                raw = ''.join(n.get('value','') for n in nodes)
                assert raw
                check_order(raw,expected,f'{site} original nodes {i}')
            all_paragraphs = [item for screen in baselines for item in screen]
            txt = ui.download(popup, '#collector-export', 'before.txt')
            epub = ui.download(popup, '#collector-epub', 'before.epub')
            check_order(txt.read_text(encoding='utf-8-sig'), all_paragraphs, f'{site} TXT')
            check_order(epub_text(epub), all_paragraphs, f'{site} EPUB')
            context.on('dialog', lambda dialog: dialog.accept())
            popup.restore(backup)
            after = ui.download(popup, '#collector-backup', 'after.json')
            restored = json.loads(after.read_text(encoding='utf-8'))['session']['pages']
            assert [item['originalEvidence'] for item in restored] == [item['originalEvidence'] for item in pages]
            assert ui.download(popup, '#collector-export', 'after.txt').read_bytes() == txt.read_bytes()
            assert epub_text(ui.download(popup,'#collector-epub','after.epub')) == epub_text(epub)
            popup.send('Emulation.setFocusEmulationEnabled', {'enabled': True})
            popup.click('#collector-copy')
            ui.wait_until(reader, lambda: '已复制' in popup.evaluate(
                "document.querySelector('#message').textContent"))
            context.grant_permissions(['clipboard-read'], origin='/'.join(reader.url.split('/')[:3]))
            reader.bring_to_front()
            clipboard = reader.evaluate('navigator.clipboard.readText()')
            assert clipboard.replace('\r\n','\n') == txt.read_text(encoding='utf-8-sig')
            popup.close()
            reader.goto('chrome://version/' if 'chrome.exe' in executable.lower() else 'edge://version/')
            restricted = ui.ActionPopup(session, reader, session.send('Target.createTarget', {
                'url': f'chrome-extension://{extension}/popup.html', 'background': True}))
            ui.wait_until(reader, lambda: restricted.evaluate("document.querySelector('#message')?.textContent"))
            assert restricted.evaluate("document.querySelector('#record-page').disabled")

        finally:
            context.close()
        print(json.dumps({'site': site, 'browserVersion': version, 'screens': len(pages),
                          'comparedParagraphsByScreen': list(map(len, baselines)),
                          'restart': True, 'restore': True}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('executable')
    parser.add_argument('site', choices=SITES)
    args = parser.parse_args()
    with sync_playwright() as playwright:
        run(playwright, args.executable, args.site)
