"""Manually sampled synthetic reflow, DOM replacement and ambiguous offsets."""
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from playwright.sync_api import sync_playwright
from browser_support import artifacts, launch_chromium

root = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser = launch_chromium(p)
    page = browser.new_page()
    page.route('https://pagination.test/', lambda route: route.fulfill(
        content_type='text/html', body='''<main><div id="clip" style="width:8ch;overflow:hidden;font:20px monospace">
<p style="width:max-content;margin:0"><strong>AB</strong>CDEFGHIJKLMNOP</p></div></main>'''))
    page.goto('https://pagination.test/')
    for script in ('capture-structure.js', 'rebuild.js', 'stitch.js', 'epub.js', 'session-backup.js'):
        page.add_script_tag(path=root / script)
    page.evaluate("""() => {
        window.samples = [];
        window.record = async () => samples.push({...await captureStructuredPage('screen-strict'), sourceUrl: location.href});
    }""")
    page.evaluate('record()')
    page.evaluate("""() => {
        const clip = document.querySelector('#clip');
        clip.style.fontSize = '24px';
        clip.scrollLeft = clip.querySelector('p').getBoundingClientRect().width / 2;
    }""")
    page.evaluate('record()')
    result = page.evaluate("""async () => CopyFreeStitch.merge(
        (await CopyFreeRebuild.prepare(samples, async page => page.styles)).pages)""")
    assert result['text'] == 'ABCDEFGHIJKLMNOP', result['seams']
    assert result['seams'][0]['source'] == 'same-live-node-inline-edge'
    assert result['blocks'][0]['contentTree']['children'][0]['tag'] == 'strong'
    exported = page.evaluate("""async () => {
        const before = JSON.stringify(samples.map(page => page.originalEvidence));
        const backup = CopyFreeBackup.exportJSON({version: 4, pages: samples}, 'fixture');
        const restored = CopyFreeBackup.importJSON(backup).session.pages;
        if (JSON.stringify(restored.map(page => page.originalEvidence)) !== before)
            throw Error('Backup changed original observations');
        const prepared = await CopyFreeRebuild.prepare(restored, async page => page.styles);
        const result = CopyFreeStitch.merge(prepared.pages);
        if (result.text !== 'ABCDEFGHIJKLMNOP' || result.seams[0].omitted)
            throw Error('Unexpected post-restore output');
        return Array.from(CopyFreeEpub.build(result.blocks, {title: 'Inline seam fixture'}).bytes);
    }""")
    output = artifacts / 'copyfree_cross_page_stitch.epub'
    output.write_bytes(bytes(exported))
    with ZipFile(output) as book:
        assert book.testzip() is None
        chapter = ET.fromstring(book.read('OEBPS/chapter-001.xhtml'))
        paragraphs = chapter.findall('.//{http://www.w3.org/1999/xhtml}p')
        assert [''.join(node.itertext()) for node in paragraphs] == ['ABCDEFGHIJKLMNOP']
        assert paragraphs[0].find('{http://www.w3.org/1999/xhtml}strong').text == 'AB'
    page.evaluate("""() => {
        const clip = document.querySelector('#clip');
        clip.style.cssText = 'width:4ch;height:40px;overflow:hidden;font:20px/20px monospace';
        clip.innerHTML = '<div id="columns" style="height:40px;columns:1;column-gap:0;word-break:break-all"><p style="margin:0;orphans:1;widows:1">ABCDEFGHIJKLMNOP</p></div>';
        clip.scrollLeft = 0;
        const range = document.createRange();
        range.selectNodeContents(clip.querySelector('p'));
        if (new Set(Array.from(range.getClientRects(), rect => rect.left)).size !== 2)
            throw Error('Fixture did not produce two visual columns');
        samples.length = 0;
    }""")
    page.evaluate('record()')
    page.evaluate("""() => {
        const clip = document.querySelector('#clip');
        clip.scrollLeft = clip.clientWidth;
    }""")
    page.evaluate('record()')
    result = page.evaluate("""async () => CopyFreeStitch.merge(
        (await CopyFreeRebuild.prepare(samples, async page => page.styles)).pages)""")
    assert result['text'] == 'ABCDEFGHIJKLMNOP', result['seams']
    assert result['seams'][0]['source'] == 'same-live-node-contiguous'
    page.evaluate("""() => {
        document.querySelector('#clip').style.cssText =
            'width:8ch;overflow:hidden;font:24px monospace';
    }""")
    for replace in (False, True):
        page.evaluate("""replace => {
            const clip = document.querySelector('#clip');
            if (replace) clip.innerHTML = '<p data-paragraph-id="P" data-offset="0">ABCDEFGH</p>';
            else clip.innerHTML = '<p>ABCDEFGH</p>';
            samples.length = 0;
        }""", replace)
        page.evaluate('record()')
        page.evaluate("""replace => {
            document.querySelector('#clip').innerHTML = replace ?
                '<p data-paragraph-id="P" data-offset="8">IJKLMNOP</p>' : '<p>IJKLMNOP</p>';
        }""", replace)
        page.evaluate('record()')
        result = page.evaluate("""async () => CopyFreeStitch.merge(
            (await CopyFreeRebuild.prepare(samples, async page => page.styles)).pages)""")
        assert result['text'] == 'ABCDEFGH\nIJKLMNOP', result['seams']
        assert result['seams'][0]['uncertain'] or not replace
    page.route('https://read.douban.com/reader/ebook/17/', lambda route: route.fulfill(
        content_type='text/html', body='<main></main>'))
    page.goto('https://read.douban.com/reader/ebook/17/')
    for script in ('capture-structure.js', 'rebuild.js', 'stitch.js', 'epub.js', 'session-backup.js'):
        page.add_script_tag(path=root / script)
    exported = page.evaluate("""async () => {
        const record = async (pagination, pid, offset, parts) => {
            const words = parts.map(text => {
                const word = '<span class="word" data-offset="'+offset+'" data-length="'+text.length+'">'+text+'</span>';
                offset += text.length;
                return word;
            }).join('');
            document.querySelector('main').innerHTML = '<div class="page curr-page" data-pagination="'+
                pagination+'"><div class="bd"><div class="content"><p class="paragraph left" data-pid="'+
                pid+'"><dfn splited>'+words+'</dfn></p></div></div></div>';
            return {...await captureStructuredPage('screen-strict'), sourceUrl:location.href};
        };
        const left = await record(2,'71',0,['甲𠀀','；']);
        const right = await record(3,'71',4,['乙','。']);
        async function merge(pages) {
            const raw = CopyFreeBackup.exportJSON({version:4,pages}, 'fixture');
            const restored = CopyFreeBackup.importJSON(raw).session.pages;
            const prepared = await CopyFreeRebuild.prepare(restored, async page => page.styles);
            return CopyFreeStitch.merge(prepared.pages);
        }
        const result = await merge([left,right]);
        if (result.seams[0]?.state !== 'PROVEN_JOIN' || result.text !== '甲𠀀；乙。')
            throw Error(JSON.stringify(result.seams));
        const rejects = [await record(3,'71',5,['乙','。']), await record(4,'71',4,['乙','。']),
            await record(3,'72',4,['乙','。']), {...right,joinPrevious:'paragraph'}];
        for(const next of rejects)
            if ((await merge([left,next])).text !== '甲𠀀；\\n乙。') throw Error('Unexpected join');
        return Array.from(CopyFreeEpub.build(result.blocks,{title:'Cross-DOM fixture'}).bytes);
    }""")
    (artifacts / 'copyfree_douban_offsets.epub').write_bytes(bytes(exported))
    with ZipFile(artifacts / 'copyfree_douban_offsets.epub') as book:
        chapter = ET.fromstring(book.read('OEBPS/chapter-001.xhtml'))
        paragraphs = chapter.findall('.//{http://www.w3.org/1999/xhtml}p')
        assert [''.join(node.itertext()) for node in paragraphs] == ['甲𠀀；乙。']
        assert chapter.find('.//{http://www.w3.org/1999/xhtml}dfn') is None
    browser.close()
print('PASS: Douban-shaped Chromium DOM replacement, backup, rebuild, seam guards and EPUB')

print('PASS: reflow of inline text and abstention for recreated DOM with unverified offsets')
