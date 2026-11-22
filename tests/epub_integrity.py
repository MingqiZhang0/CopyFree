"""Lightweight ZIP/XML/spine/navigation checks (NOT a substitute for EPUBCheck)."""
from pathlib import Path
import os
from zipfile import ZipFile, ZIP_STORED
from lxml import etree

output = os.environ.get('COPYFREE_TEST_ARTIFACTS')
if not output:
    raise SystemExit('Use python scripts/run_browser_tests.py to generate and check fresh EPUB fixtures.')
paths = [Path(output) / name for name in (
    'copyfree_v19_structure_test.epub', 'copyfree-test-output.epub',
    'copyfree_v19_typography_test.epub', 'copyfree_v19_titlepage_test.epub',
    'copyfree_v110_deep_structure.epub', 'copyfree_v19_manual_editor_test.epub',
    'copyfree_v19_manual_restore_test.epub',
    'copyfree_visibility.epub',
    'copyfree_preview_quote.epub',
    'copyfree_installed.epub', 'copyfree_live_ranges.epub', 'copyfree_complex.epub', 'copyfree_rejection.epub',
)]
ns={'opf':'http://www.idpf.org/2007/opf',
    'xhtml':'http://www.w3.org/1999/xhtml'}
for epub in paths:
    assert epub.is_file(),epub
    with ZipFile(epub) as z:
        assert z.testzip() is None
        names=set(z.namelist())
        assert z.infolist()[0].filename=='mimetype'
        assert z.infolist()[0].compress_type==ZIP_STORED
        assert z.read('mimetype')==b'application/epub+zip'
        for filename in names:
            if filename.endswith(('.xhtml','.opf','.xml','.ncx')):
                etree.fromstring(z.read(filename))
        doc=etree.fromstring(z.read('OEBPS/package.opf'))
        nav=doc.xpath('//opf:manifest/opf:item[@properties="nav"]',namespaces=ns)
        assert len(nav)==1,epub
        items={e.get('id'):e.get('href') for e in doc.xpath('//opf:manifest/opf:item',namespaces=ns)}
        assert len(items)==len(doc.xpath('//opf:manifest/opf:item',namespaces=ns)),epub
        for fn in items.values():
            assert 'OEBPS/'+fn in names,(epub,fn)
        reading=[x.get('idref') for x in doc.xpath('//opf:spine/opf:itemref',namespaces=ns)]
        assert reading and all(ref in items for ref in reading)
        navdoc=etree.fromstring(z.read('OEBPS/'+nav[0].get('href')))
        anchors=navdoc.xpath('//xhtml:a/@href',namespaces=ns)
        assert anchors
        for href in anchors:
            target,_,fragment=href.partition('#')
            assert 'OEBPS/'+target in names,href
            if fragment:
                tree=etree.fromstring(z.read('OEBPS/'+target))
                assert tree.xpath('//*[@id=$target]',target=fragment),href
        if 'structure_test' in epub.name:
            first=etree.fromstring(z.read('OEBPS/chapter-001.xhtml'))
            second=etree.fromstring(z.read('OEBPS/chapter-002.xhtml'))
            assert len(first.xpath('//xhtml:h2',namespaces=ns))==1
            assert len(first.xpath('//xhtml:h3',namespaces=ns))==1
            assert len(first.xpath('//xhtml:strong',namespaces=ns))==1
            assert len(second.xpath('//xhtml:blockquote',namespaces=ns))==1
            assert len(second.xpath('//xhtml:ol/xhtml:li',namespaces=ns))==2
            assert len(second.xpath('//xhtml:pre',namespaces=ns))==1
        print('PASS:',epub.name,'ZIP CRC, XML, manifest, spine, NAV targets, heading/inline semantics')
