"""Compare a private production export with the supplied baseline EPUB."""
from difflib import SequenceMatcher
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

NS = '{http://www.w3.org/1999/xhtml}'
EXPECTED = {3: ('1578899627', 236), 4: ('1578899629', 551),
            5: ('1578899632', 303), 7: ('1578899649', 66), 8: ('1578899654', 448)}

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def paragraphs(path):
    with ZipFile(path) as book:
        assert book.testzip() is None
        for name in book.namelist():
            if name.endswith(('.xml', '.opf', '.xhtml', '.ncx')):
                ET.fromstring(book.read(name))
        chapter = ET.fromstring(book.read('OEBPS/chapter-001.xhtml'))
        return [''.join(p.itertext()) for p in chapter.iter(NS + 'p')]

backup, baseline, output = map(Path, sys.argv[1:4])
assert output.resolve() != baseline.resolve()
original_hash = digest(backup)
assert original_hash == '6fc04879a7b400ed69323e696e2589b2ad7f3241f98dc832ac9db4addb6473b5'
assert digest(baseline) == 'cae18112d0c112171c38b31f8fbb1388879489a45d38833f47ace3824cc42c14'

runner = r"""
const assert=require('node:assert/strict'), fs=require('node:fs');
const backup=require('./session-backup');
(async()=>{
  const {session,sourceKey}=backup.importJSON(fs.readFileSync(process.argv[1],'utf8'));
  const restored=backup.importJSON(backup.exportJSON(session,sourceKey)).session;
  assert.deepEqual(restored,session);
  const evidence=JSON.stringify(restored.pages);
  const rebuilt=await require('./rebuild').prepare(restored.pages,require('./evidence-codec').unpack);
  const result=require('./stitch').merge(rebuilt.pages);
  assert.equal(JSON.stringify(restored.pages),evidence);
  const publication=require('./epub').build(result.blocks,{title:session.title,...session.epubMeta,bookInfo:session.bookInfo});
  fs.writeFileSync(process.argv[2],publication.bytes,{flag:'wx'});
  fs.writeFileSync(process.argv[2]+'.txt',result.text,{flag:'wx'});
  const body=result.blocks.filter(b=>b.kind==='paragraph').map(b=>b.text);
  assert.equal(result.text,result.blocks.map(b=>b.text).join('\n'));
  console.log(JSON.stringify({body, fallback:rebuilt.decisions.map(d=>d.page),
    seams:result.seams.map(({page,mode,state,douban,omitted})=>({page,mode,state,douban,omitted}))}));
})().catch(error=>{ console.error(error.code||error.name); process.exitCode=1; });
"""
root = Path(__file__).resolve().parents[1]
result = json.loads(subprocess.check_output(
    ['node', '-e', runner, str(backup.resolve()), str(output.resolve())], cwd=root, encoding='utf8',
    env={**os.environ, 'NODE_DISABLE_COLORS':'1'}))
before, after = paragraphs(baseline), paragraphs(output)
expected = []
for i, paragraph in enumerate(before, 1):
    if i in (3, 6, 10, 21, 25):
        expected[-1] += paragraph
    else:
        expected.append(paragraph)
joins = {s['page']: (s['douban']['previous']['pid'], s['douban']['previous']['end'])
         for s in result['seams'] if s.get('state') == 'PROVEN_JOIN'}
def units(text):
    return len(text.encode('utf-16-le')) // 2

old_text, new_text = ''.join(before), ''.join(after)
edits = SequenceMatcher(None, old_text, new_text, autojunk=False).get_opcodes()
correct = sum(EXPECTED.get(page) == proof for page, proof in joins.items())
join_count = sum(s['mode'] == 'join' for s in result['seams'])
omitted = [s['omitted'] for s in result['seams'] if s.get('omitted')]
print(json.dumps(dict(joins=joins, correct=correct, incorrect=join_count-correct,
                      missed=len(EXPECTED)-correct,
                      review=sum(s.get('state')=='REVIEW' for s in result['seams']),
                      lost_units=sum(units(old_text[a:b]) for op,a,b,_,_ in edits if op != 'equal'),
                      added_units=sum(units(new_text[c:d]) for op,_,_,c,d in edits if op != 'equal'),
                      omitted_ranges=omitted, paragraphs=[len(before),len(after)],
                      utf16_units=[units(old_text),units(new_text)],
                      fallback=result['fallback'], backup_sha256=digest(backup))))
assert joins == EXPECTED and join_count == len(EXPECTED)
assert not omitted
assert after == expected == result['body']
assert digest(backup) == original_hash
assert (len(before), len(after), units(old_text), units(new_text)) == (32, 27, 6136, 6136)
