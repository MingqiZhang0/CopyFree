'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {runInNewContext} = require('node:vm');
const {performance} = require('node:perf_hooks');

const baseline = {exports: {}};
runInNewContext(execFileSync('git', ['show', '32c8645c25fd314a988d74d6bab1da87fc6b6d77:stitch.js'],
  {encoding: 'utf8'}), {module: baseline});
const current = require('../stitch.js');

const leaf = (value, start, end, liveNode) =>
  ({type: 3, value, liveNode, visibility: {ranges: [[start, end]]}});
const literal = text => ({type: 'text', text});
function capture(rows, {id = 'P', chapter = 'C', decoration = false, geometry = false} = {}) {
  const texts = rows.map(row => row.value.slice(...row.visibility.ranges[0]));
  const block = {kind: 'paragraph', text: texts.join(''), startsMidParagraph: false,
    endsMidParagraph: false, geometry: {atEdge: geometry}, source: {paragraphId: id, chapterId: chapter},
    witness: rows.map((row, node) => ({node, ranges: row.visibility.ranges})),
    contentTree: {type: 'element', tag: 'p', children: texts.map(literal)}};
  return {sourceUrl: 'https://fixture.test/', pageEvidence: {reader: true},
    originalEvidence: {nodes: rows}, blocks: decoration ?
      [block, {kind: 'paragraph', text: '42', source: {attrs: {role: 'doc-pagebreak'}}}] : [block]};
}

function ranged(label, before, after, {intro = '', outro = '', overlap = 0} = {}) {
  const full = before + after;
  const left = capture([...(intro ? [leaf(intro, 0, intro.length, 'intro')] : []),
    leaf(full, 0, before.length + overlap, 'P')]);
  const right = capture([leaf(full, before.length, full.length, 'P'),
    ...(outro ? [leaf(outro, 0, outro.length, 'outro')] : [])]);
  return {label, join: true, pages: [left, right], canonical: intro + full + outro, overlap};
}
const fixtures = [
  ranged('plain', '清晨蝴', '蝶飞过。'),
  ranged('overlap', '一阵风', '穿过山谷。', {overlap: 1}),
  ranged('inline-left', '白色蝴', '蝶飞过。', {intro: '窗外，'}),
  ranged('inline-right', 'A sentence. ', '另一个句子。', {outro: '后记'}),
  ranged('inline-both-unicode', '甲🚀\u00a0', 'e\u0301\u200b乙。', {intro: '（', outro: '）'}),
  ranged('manual', '山谷', '回声'),
];
fixtures.at(-1).pages[1].joinPrevious = 'join';
for (const [label, a, b, join, options] of [
  ['recreated-known-fixture-coordinates', '晨光穿', '过山谷。', true, {trusted: true, geometry: true}],
  ['virtualized-continuation', '他们所', '期待的消息。', true, {geometry: true}],
  ['ambiguous-twin-separate', '他们所', '期待的消息。', false, {geometry: true}],
  ['reused-id-repeat', '请勿忘记。', '请勿忘记。', false, {geometry: true}],
  ['colon', '下一节：', '练习', false, {}],
  ['same-flow-different-paragraphs', '灯亮了。', '他看见窗外。', false, {id: 'Q'}],
  ['new-chapter', '转身', '立刻离开', false, {chapter: 'D'}],
  ['title-before-body', '标题', '正文', false, {kind: 'heading'}],
  ['list-boundary', '第一项', '第二项', false, {kind: 'list-item'}],
  ['quotation-boundary', '“稍等”', '他说道。', false, {kind: 'quote'}],
  ['matching-id-page-gap', '前面写着', '另一处文字', false, {geometry: true}],
]) {
  const pages = [capture([leaf(a, 0, a.length, 'A')], options),
    capture([leaf(b, 0, b.length, 'B')], options)];
  pages[0].blocks[0].source = {paragraphId: 'P', chapterId: 'C'};
  pages[0].blocks[0].kind = options.kind || 'paragraph';
  fixtures.push({label, pages, join, canonical: a + b, trusted: options.trusted && {
    left: {paragraph: 'canonical-P', start: 0, end: a.length},
    right: {paragraph: 'canonical-P', start: a.length, end: a.length + b.length},
  }});
}

function prototype(fixture, stage) {
  const output = current.merge(fixture.pages);
  const seam = output.seams[0];
  if (seam.mode === 'join' || !seam.uncertain) return output;
  const [a, b] = fixture.pages.map(page => page.blocks[0]);
  const ids = a.source.paragraphId === b.source.paragraphId && a.source.chapterId === b.source.chapterId;
  const trusted = fixture.trusted;
  if (stage === 'id' && ids ||
      stage === 'geometry' && ids && a.geometry.atEdge && b.geometry.atEdge ||
      stage === 'text' && ids && a.geometry.atEdge && b.geometry.atEdge && !/[。！？：]$/u.test(a.text) ||
      stage === 'verified' && trusted?.left.paragraph === trusted?.right.paragraph &&
        trusted?.left.end === trusted?.right.start && trusted) {
    return {...output, text: a.text + b.text, seams: [{mode: 'join', uncertain: false}]};
  }
  return output;
}

const algorithms = {
  baseline: fixture => baseline.exports.merge(fixture.pages),
  production: fixture => current.merge(fixture.pages),
  unsafeId: fixture => prototype(fixture, 'id'),
  unsafeGeometry: fixture => prototype(fixture, 'geometry'),
  unsafeText: fixture => prototype(fixture, 'text'),
  verifiedFixtureCoordinates: fixture => prototype(fixture, 'verified'),
};
for (const [name, algorithm] of Object.entries(algorithms)) {
  const counts = {tp: 0, fp: 0, fn: 0, tn: 0, review: 0, lostUnits: 0, repeatedUnits: 0, wrongOmissions: 0};
  const mistakes = [];
  for (const fixture of fixtures) {
    const snapshot = JSON.stringify(fixture.pages);
    const output = algorithm(fixture);
    assert.equal(JSON.stringify(fixture.pages), snapshot);
    const seam = output.seams[0];
    const joined = seam.mode === 'join';
    counts[joined ? fixture.join ? 'tp' : 'fp' : fixture.join ? 'fn' : 'tn']++;
    if (seam.uncertain && !joined) counts.review++;
    if (joined !== fixture.join) mistakes.push(fixture.label);
    const rendered = output.text.replace('\n', '');
    const extra = fixture.overlap && !joined ? fixture.overlap : 0;
    const [left, right] = fixture.pages.map(page => page.blocks[0].text);
    assert.equal(rendered, extra ? left + right : fixture.canonical);
    counts.repeatedUnits += extra;
    if (seam.omitted && (!fixture.overlap || seam.omitted.range[1] - seam.omitted.range[0] !== fixture.overlap))
      counts.wrongOmissions++;
  }
  global.gc?.();
  const heap = process.memoryUsage().heapUsed;
  const start = performance.now();
  for (let i = 0; i < 200; i++) for (const fixture of fixtures) algorithm(fixture);
  const msPerSeam = (performance.now() - start) / (200 * fixtures.length);
  const heapDelta = process.memoryUsage().heapUsed - heap;
  console.log(JSON.stringify({name, ...counts, precision: counts.tp / (counts.tp + counts.fp),
    recall: counts.tp / (counts.tp + counts.fn), falseJoinRate: counts.fp / (counts.fp + counts.tn),
    mistakes, msPerSeam, heapDelta}));
}
