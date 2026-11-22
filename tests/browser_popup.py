"""Run the real popup HTML/JS inside Chromium with a mock extension API."""
import base64
import gzip
import json
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from playwright.sync_api import expect, sync_playwright
from browser_support import launch_chromium, artifacts

root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=launch_chromium(p)
    page=browser.new_page(viewport={'width':430,'height':920},accept_downloads=True)
    js_errors=[]
    page.on('pageerror',lambda error:js_errors.append(str(error)))
    mock='''() => {
      window.confirm=()=>true;
      window.__recorded=0;
      Object.defineProperty(navigator,'clipboard',{value:{
        writeText:async text=>{window.__copied=text;}
      }});
      const storage={};window.__storage=storage;
      window.CopyFreeStore={load:async key=>storage[key],
        write:async(key,previous,next)=>{storage[key]=next;}};
      window.chrome={
        tabs:{query:async()=>[{id:7,url:'https://read.douban.com/reader/book123',title:'Fixture Book'}]},
        scripting:{executeScript:async(options)=>{
          window.__captureTarget=options.target;
          return [{frameId:5,result:{text:'PRIVATE_FRAME',hasCurrentReaderPage:true}},
          {frameId:0,result:{title:'PRIVATE_TITLE',url:'https://read.douban.com/reader/book123?token=private',
          text:'一段正文。',blocks:[{kind:'paragraph',text:'一段正文。',
          startsMidParagraph:false,endsMidParagraph:false,
          source:{tag:'p',classes:'paragraph',path:'div:nth-of-type(1) > p:nth-of-type(1)',paragraphId:null}}],
          pageEvidence:{fingerprint:'abc'+(++window.__recorded),pageNumber:window.__recorded,
            region:{method:'current-marker',path:'div#PRIVATE_ID',rects:[[0,0,100,100]]},
            viewport:{width:430,height:920,devicePixelRatio:1},visibility:{visible:1,excluded:0,uncertain:0}},
          audit:{events:[{code:'visibility-occlusion-uncertain',path:'PRIVATE_PATH',detail:'PRIVATE_DETAIL'}]}}}];
        }},
        storage:{local:{get:async key=>({[key]:storage[key]}),set:async value=>Object.assign(storage,value),
          remove:async key=>{delete storage[key]}}}
      };
    }'''
    import re
    html=re.sub(r'<script[^>]*></script>','',(root/'popup.html').read_text(encoding='utf-8'))
    html=html.replace('<link rel="stylesheet" href="popup.css">','')
    page.set_content(html)
    page.add_style_tag(content=(root/'popup.css').read_text(encoding='utf-8'))
    page.evaluate(mock)
    for script in ['extract.js','capture-structure.js','evidence-codec.js','stitch.js','session-backup.js','epub.js','rebuild.js','popup.js']:
        page.add_script_tag(content=(root/script).read_text(encoding='utf-8'))
    page.wait_for_timeout(350)
    assert page.locator('#collector-count').inner_text()=='0 页'
    expect(page.locator('#collector-undo')).to_be_visible()
    expect(page.locator('#collector-undo')).to_be_disabled()
    assert not js_errors,js_errors
    page.locator('#record-page').click()
    page.wait_for_timeout(300)
    assert page.locator('#collector-count').inner_text()=='1 页',page.locator('#message').inner_text()
    assert page.locator('button:visible').evaluate_all('(buttons)=>buttons.map(b=>b.id)') == [
        'record-page', 'collector-copy', 'collector-export', 'collector-epub', 'collector-undo']
    page.locator('#collector-copy').click()
    expect(page.locator('#message')).to_contain_text('1')
    assert page.evaluate('window.__copied') == next(iter(
        page.evaluate('window.__storage').values()))['pages'][0]['text']
    with page.expect_download() as txt:
        page.locator('#collector-export').click()
    assert txt.value.suggested_filename.endswith('.txt')
    assert Path(txt.value.path()).read_text(encoding='utf-8-sig') == page.evaluate('window.__copied')
    page.evaluate('CopyFreeOpenMaintenance()')
    # Manual structural correction must persist and be reversible.
    page.locator('#collector-block-editor').evaluate('(el)=>el.open=true')
    page.locator('#collector-block-kind').select_option('heading-3')
    page.locator('#collector-block-apply').click()
    page.wait_for_timeout(250)
    assert '标题 h3' in page.locator('#collector-block-excerpt').inner_text(),page.locator('#message').inner_text()
    assert page.evaluate('Object.values(window.__storage)[0].pages[0].blocks[0].classification.method')=='manual'
    with page.expect_download() as obtained:
        page.locator('#collector-epub').click()
    manual_epub=artifacts/'copyfree_v19_manual_editor_test.epub'
    obtained.value.save_as(manual_epub)
    with ZipFile(manual_epub) as archive:
        doc=ET.fromstring(archive.read('OEBPS/chapter-001.xhtml'))
        assert len(doc.findall('.//{http://www.w3.org/1999/xhtml}h3'))==1

    page.locator('#collector-block-kind').select_option('auto')
    page.locator('#collector-block-apply').click()
    page.wait_for_timeout(250)
    assert '当前：paragraph' in page.locator('#collector-block-excerpt').inner_text()
    assert page.evaluate('Object.values(window.__storage)[0].pages[0].blocks[0].originalKind') is None
    with page.expect_download() as obtained:
        page.locator('#collector-epub').click()
    plain_epub=artifacts/'copyfree_v19_manual_restore_test.epub'
    obtained.value.save_as(plain_epub)
    with ZipFile(plain_epub) as archive:
        doc=ET.fromstring(archive.read('OEBPS/chapter-001.xhtml'))
        assert len(doc.findall('.//{http://www.w3.org/1999/xhtml}h3'))==0

    page.locator('#record-page').click()
    page.wait_for_timeout(300)
    assert page.locator('#collector-count').inner_text()=='2 页'
    page.locator('#collector-preview').evaluate('(el)=>el.open=true')
    assert '第 1–2 页' in page.locator('#preview-hint').inner_text()
    page.locator('#backup-panel').evaluate('(el)=>el.open=true')
    saved=page.evaluate('JSON.stringify(window.__storage)')
    page.locator('#diagnose-page').evaluate('(el)=>el.closest("details").open=true')
    page.locator('#diagnose-page').click()
    expect(page.locator('#diagnostic-download')).to_be_visible()
    diagnostic=page.locator('#diagnostic-preview').input_value()
    assert not any(secret in diagnostic for secret in ('PRIVATE','https:','book123','一段正文'))
    assert page.evaluate('window.__captureTarget')=={'tabId':7,'frameIds':[0]}
    assert json.loads(diagnostic)['frameId']==0
    assert json.loads(diagnostic)['region']['rects']==[[0,0,100,100]]
    with page.expect_download() as diagnostic_download:
        page.locator('#diagnostic-download').click()
    assert diagnostic_download.value.path().read_text(encoding='utf-8')==diagnostic
    assert page.evaluate('JSON.stringify(window.__storage)')==saved
    nested={'type':'text','text':'visible'}
    for _ in range(91):
        nested={'type':'element','tag':'span','children':[nested]}
    valid={'text':'valid first page','blocks':[]}
    wrong_styles=b'[{"color":123}]'
    for invalid, error in (
        ({'text':'visible','blocks':[{'text':'visible','contentTree':nested}]},'DOM'),
        ({'text':'visible','styles':[],'cssCompressed':{
            'encoding':'gzip+base64','rawBytes':4,'data':'AAAA'
        }},'CSS'),
        ({'text':'visible','cssCompressed':{
            'encoding':'gzip+base64','rawBytes':len(wrong_styles),
            'data':base64.b64encode(gzip.compress(wrong_styles)).decode('ascii')
        }},'CSS'),
    ):
        backup={'format':'copyfree-session/v4','session':{'pages':[valid,invalid]}}
        input_file=page.locator('#collector-import-file')
        input_file.set_input_files({
            'name':'invalid.json','mimeType':'application/json',
            'buffer':json.dumps(backup).encode('utf-8'),
        })
        expect(input_file).to_have_value('')
        assert page.evaluate('JSON.stringify(window.__storage)')==saved
        assert page.locator('#collector-count').inner_text()=='2 页'
        assert error in page.locator('#message').inner_text()
    assert not js_errors,js_errors
    page.screenshot(path=str(artifacts/'popup_preview.png'),full_page=True)
    print('PASS: Chromium popup renders and records twice, manual heading override/reversal, preview and backup sections open; no JS pageerrors')
    browser.close()
