"""Real Chromium storage, restart and portable backup for varied synthetic DOMs."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from xml.etree import ElementTree
from playwright.sync_api import sync_playwright
from browser_support import artifacts

ROOT = Path(__file__).resolve().parents[1]
SIZES = (10, 50, 100, 200, 300)
URL = 'https://copyfree-storage.test/'
SCRIPTS = ('capture-structure.js', 'session-store.js', 'evidence-codec.js',
           'session-backup.js', 'stitch.js', 'epub.js', 'rebuild.js')


def open_fixture(playwright, profile):
    context = playwright.chromium.launch_persistent_context(
        profile, accept_downloads=True, executable_path=os.environ.get('COPYFREE_CHROMIUM'))
    context.route(URL, lambda route: route.fulfill(body='<main></main>', content_type='text/html'))
    page = context.pages[0]
    page.goto(URL)
    page.evaluate(r"""() => {
        globalThis.legacy = {version: 3, title: 'Previous session', pages: [
          {text: 'Legacy page', capturedAt: 1, blocks: [{kind: 'paragraph', text: 'Legacy page'}]}
        ]};
        globalThis.chrome = {storage:{local:{
          get: async key => key === 'legacy' ? {[key]: legacy} : {},
          remove: async () => { throw new Error('cleanup unavailable'); }
        }}};
    }""")
    for name in SCRIPTS:
        page.add_script_tag(content=(ROOT / name).read_text(encoding='utf-8'))
    return context, page


with TemporaryDirectory(prefix='copyfree-profile-') as profile, sync_playwright() as playwright:
    context, page = open_fixture(playwright, profile)
    page.evaluate(r"""async () => {
      const older = await CopyFreeStore.load('legacy');
      const next = {...older, pages: [...older.pages, {text: 'New page'}]};
      await CopyFreeStore.write('legacy', older, next);
      const current = await CopyFreeStore.load('legacy');
      await CopyFreeStore.write('legacy', older, {...older, pages: []}).then(
        () => { throw new Error('stale writer unexpectedly committed'); },
        error => { if (!error.message.includes('窗口')) throw error; }
      );
      if (current.pages.map(p => p.text).join('|') !== 'Legacy page|New page')
        throw new Error('legacy migration lost pages');
      await CopyFreeStore.write('legacy', current, {...current, pages: []});
      if ((await CopyFreeStore.load('legacy')).pages.length) throw new Error('legacy resurrection');
    }""")
    for count in SIZES:
        print(page.evaluate(r"""async count => {
          let session = await CopyFreeStore.load('long') ||
            {version: 4, title: 'Storage fixture', createdAt: 1, pages: []};
          const start = performance.now();
          const structures = [
            '<p>Line with <em>emphasis</em> and <ruby>字<rt>zi</rt></ruby>.</p>',
            '<ol><li>First list item</li><li><strong>Second</strong> list item</li></ol>',
            '<table><tbody><tr><th>Label</th><td>Cell value</td></tr></tbody></table>'
          ];
          for (let n = session.pages.length + 1; n <= count; n++) {
            const spans = Array.from({length: 8}, (_,i) =>
              `<span style="letter-spacing:${i/10}px;color:rgb(${n%255},${i},0)"> Detail ${i}.</span>`).join('');
            document.querySelector('main').innerHTML =
              `<h2>Document page ${n}</h2>${structures[n%3]}<p>${spans}</p>`;
            const result = captureStructuredPage('screen-strict');
            if (result.truncated) throw new Error('capture truncated');
            const {text, blocks, styles, pageEvidence, originalEvidence} = result;
            const next = {...session, pages: [...session.pages,
              {text, blocks, styles, pageEvidence, originalEvidence, title: 'Storage fixture', capturedAt: n}]};
            await CopyFreeStore.write('long', session, next);
            session = next;
          }
          const stored = await CopyFreeStore.load('long');
          if (JSON.stringify(stored) !== JSON.stringify(session)) throw new Error('storage mismatch');
          const first=stored.pages[0];
          if(!Object.isFrozen(first.originalEvidence.nodes[0])) throw new Error('raw witness not frozen');
          const changed={...first, originalEvidence:{...first.originalEvidence}};
          await CopyFreeStore.write('long', stored, {...stored, pages:[changed,...stored.pages.slice(1)]}).then(
            () => { throw new Error('evidence replacement unexpectedly committed'); },
            error => { if (!error.message.includes('原始证据')) throw error; }
          );
          for (let attempt = 0; attempt < 2; attempt++) {
            const pages = [{text: 'Overwrite'}, {text: 'Invalid', cloneError: () => {}}];
            await CopyFreeStore.write('long', stored, {...stored, pages}, {replace:true}).then(
              () => { throw new Error('partial write unexpectedly committed'); },
              error => { if (error.name !== 'DataCloneError') throw error; }
            );
          }
          if (JSON.stringify(await CopyFreeStore.load('long')) !== JSON.stringify(stored))
            throw new Error('failed transaction changed stored pages');
          return {count, captureAndPersistMs: Math.round(performance.now()-start),
            originUsage: (await navigator.storage.estimate()).usage};
        }""", count), flush=True)
        context.close()
        context, page = open_fixture(playwright, profile)
        with page.expect_download() as download:
            result = page.evaluate(r"""async count => {
              const start = performance.now();
              const original = await CopyFreeStore.load('long');
              const loadMs = performance.now()-start;
              if (original.pages.length !== count) throw new Error('restart page count');
              const backup = CopyFreeBackup.exportJSON(original, 'long');
              const backupMs = performance.now()-start-loadMs;
              const restored = CopyFreeBackup.importJSON(backup).session;
              const restoreMs = performance.now()-start-loadMs-backupMs;
              const destination = await CopyFreeStore.load('restored') || {pages: []};
              await CopyFreeStore.write('restored', destination, restored);
              const saved = await CopyFreeStore.load('restored');
              if (JSON.stringify(saved.pages) !== JSON.stringify(restored.pages))
                throw new Error('restored storage mismatch');
              await CopyFreeStore.write('restored', saved, {pages: []});
              const expected = CopyFreeBackup.validateSession(original);
              if (JSON.stringify(restored) !== JSON.stringify(expected))
                throw new Error('backup roundtrip mismatch');
              function canonical(value) {
                if (Array.isArray(value)) return value.map(canonical);
                if (value && typeof value === 'object')
                  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
                return value;
              }
              for (let i = 0; i < count; i++) {
                const source = original.pages[i], result = restored.pages[i];
                if (JSON.stringify(source.originalEvidence) !== JSON.stringify(result.originalEvidence) ||
                    source.text !== result.text || JSON.stringify(source.styles) !== JSON.stringify(result.styles) ||
                    JSON.stringify(canonical(source.blocks.map(b => b.contentTree))) !== JSON.stringify(canonical(result.blocks.map(b => b.contentTree))))
                  throw new Error('capture evidence changed during backup on page '+(i+1));
              }
              const exportStart = performance.now();
              const rebuilt = await CopyFreeRebuild.prepare(restored.pages, CopyFreeCodec.unpack);
              if(rebuilt.decisions.length) throw new Error(JSON.stringify(rebuilt.decisions.slice(0, 3)));
              const merged = CopyFreeStitch.merge(rebuilt.pages);
              const expectedHeadings = Array.from({length:count}, (_,i) => 'Document page '+(i+1));
              const headings = merged.text.split('\n').filter(line => line.startsWith('Document page '));
              if (JSON.stringify(headings) !== JSON.stringify(expectedHeadings))
                throw new Error('TXT page order');
              const txtMs = performance.now()-exportStart;
              const epub = CopyFreeEpub.build(merged.blocks, {title: restored.title});
              const epubMs = performance.now()-exportStart-txtMs;
              const link = document.createElement('a');
              link.download = `copyfree_long_${count}.epub`;
              link.href = URL.createObjectURL(new Blob([epub.bytes]));
              link.click();
              URL.revokeObjectURL(link.href);
              return {backupBytes: new Blob([backup]).size, loadMs: Math.round(loadMs),
                backupMs: Math.round(backupMs), restoreMs: Math.round(restoreMs),
                txtMs: Math.round(txtMs), epubMs: Math.round(epubMs),
                jsHeapBytes: performance.memory?.usedJSHeapSize};
            }""", count)
        if count == 300:
            assert result['backupBytes'] >= 40_000_000, result
        filename = artifacts / f'copyfree_long_{count}.epub'
        download.value.save_as(filename)
        with ZipFile(filename) as epub:
            assert epub.testzip() is None
            nav = ElementTree.fromstring(epub.read('OEBPS/nav.xhtml'))
            headings = [element.text for element in nav.iter('{http://www.w3.org/1999/xhtml}a')
                        if element.text and element.text.startswith('Document page ')]
            assert headings == [f'Document page {i}' for i in range(1, count + 1)]
        print(result, flush=True)
    context.close()
print('PASS: 10-300 pages persisted and reopened in Chromium, with backup, TXT and EPUB')
