'use strict';
const assert=require('node:assert/strict');
const {merge,blocksOf,decideSeam}=require('../stitch.js');
const B=(text,endsMidParagraph=false,startsMidParagraph=false,kind='paragraph')=>({kind,text,startsMidParagraph,endsMidParagraph});
const P=(...blocks)=>({blocks});
const join=(pages)=>merge(pages).text;
// 1. Text split at an arbitrary character with DOM indicating clipping.
let pages=[P(B('我过的是一种充满耻辱的生',true)),P(B('活。'))];
assert.equal(join(pages),'我过的是一种充满耻辱的生活。');
assert.equal(merge(pages).seams[0].mode,'join');
assert.equal(merge(pages).seams[0].source,'dom-previous-page-clipped');
// 2. Paragraph completed on the bottom of a page -> exactly one newline.
pages=[P(B('第一段已经写完。')),P(B('第二段从新的一页开始。'))];
assert.equal(join(pages),'第一段已经写完。\n第二段从新的一页开始。');
assert.equal(merge(pages).seams[0].mode,'paragraph');
// 3. The full stop ends a sentence but the same paragraph CONTINUES.
pages=[P(B('这一句已经有句号。',true)),P(B('但是下一句仍然属于同一个自然段。'))];
assert.equal(join(pages),'这一句已经有句号。但是下一句仍然属于同一个自然段。');
// 4. No full stop is needed to determine a complete DOM paragraph.
pages=[P(B('他说……')),P(B('第二段开始'))];
assert.equal(join(pages),'他说……\n第二段开始');
// 5. Repetitions on different pages MUST survive untouched.
pages=[P(B('只是一切都将逝去。')),P(B('只是一切都将逝去。'))];
assert.equal(join(pages),'只是一切都将逝去。\n只是一切都将逝去。');
// 6. Multiple blocks on one page and a split across pages.
pages=[P(B('序章',false,false,'heading'),B('第一段完。'),B('第二段的前一',true)),P(B('半段。'),B('第三段完。'))];
assert.equal(join(pages),'序章\n第一段完。\n第二段的前一半段。\n第三段完。');
// 7. Manual overrides do not modify source characters.
pages=[P(B('跨页前')), {...P(B('跨页后')).blocks.length && P(B('跨页后')), joinPrevious:'paragraph'}];
assert.equal(join(pages),'跨页前\n跨页后');
pages[1].joinPrevious='join';
assert.equal(join(pages),'跨页前跨页后');
// 8. Incomplete metadata -> review flag, no punctuation magic.
pages=[P({kind:'paragraph',text:'无法核实的原始页面一'}),P({kind:'paragraph',text:'原始页面二'})];
assert.equal(merge(pages).uncertainSeams.length,1);
assert.equal(join(pages),'无法核实的原始页面一\n原始页面二');
// 9. Contradictory previous-complete and next-start-clipped -> flagged.
pages=[P(B('第一段确实完整。',false)),P(B('被裁切的下一页',false,true))];
assert.equal(merge(pages).uncertainSeams.length,1);
// 10. Existing source arrays never mutated, even when joining.
pages=[P(B('源文本的前',true)),P(B('后半部分'))];
const old=JSON.stringify(pages);const merged=merge(pages);
assert.equal(merged.text,'源文本的前后半部分');
assert.equal(JSON.stringify(pages),old);
// 11. Interleaved repeat including literal same sentence at boundary not removed.
pages=[P(B('原文重复。',true)),P(B('原文重复。'))];
assert.equal(join(pages),'原文重复。原文重复。');
console.log('PASS: 11 paragraph boundary / append-only / manual override regression tests');
