/* CopyFree v1.10: evidence-driven, append-only page stitching.
 * Keep legacy records readable and NEVER deduplicate or reorder user text.
 * A clipping observation alone is a hypothesis; explicit stable paragraph
 * identifiers are stronger evidence (but are still reader-dependent).
 */
(function (global) {
  'use strict';
  const kinds = new Set(['heading','paragraph','quote','list-item','pre',
    'book-title','book-subtitle','book-author','book-translator','book-publisher','book-copyright',
    'table','figure']);
  const allowedMarks = new Set(['strong','em','code','sub','sup','s','u','ruby','rt']);
  function normalizeText(value) {return String(value ?? '').replace(/\r\n?/g, '\n');}
  function flag(value) {return typeof value === 'boolean' ? value : null;}
  function inlineOf(block,text) {
    if(!Array.isArray(block.inline) || block.inline.length > 10000) return null;
    const runs=[];
    for(const item of block.inline) {
      if(!item || typeof item.text !== 'string' || !Array.isArray(item.marks)) return null;
      const marks=item.marks.filter(tag=>allowedMarks.has(tag));
      if(marks.length !== item.marks.length) return null;
      const sizeEm=Number(item.sizeEm);
      runs.push({text:item.text,marks,...(Number.isFinite(sizeEm)&&sizeEm>=.5&&sizeEm<=2.5?{sizeEm}: {})});
    }
    // Do not trust an imported markup representation if it differs from text.
    return runs.map(r=>r.text).join('') === text ? runs : null;
  }
  function blocksOf(page) {
    const raw = Array.isArray(page?.blocks) && page.blocks.length ? page.blocks :
      String(page?.text || '').split(/\n\s*\n/).map(text=>({kind:'paragraph',text}));
    return raw.filter(block=>block && typeof block.text==='string' && block.text.trim())
      .map(block=>{
        const text=normalizeText(block.text);
        const kind=kinds.has(block.kind)?block.kind:'paragraph';
        const source=block.source && typeof block.source==='object' ? {...block.source} : null;
        const level=Number.isInteger(block.level) && block.level >= 1 && block.level <= 6 ? block.level : 1;
        return {
          kind,text, ...(kind==='heading'?{level}:{}),
          ...(kind==='list-item'?{listType:block.listType==='ol'?'ol':'ul',
            listGroup:typeof block.listGroup==='string'?block.listGroup:''}:{}),
          ...(source?{source}:{}),
          ...(Array.isArray(block.witness)?{witness:block.witness}:{}),
          ...(block.contentTree&&typeof block.contentTree==='object'?{contentTree:block.contentTree}:{}),
          ...(typeof page?.sourceUrl==='string'?{sourceUrl:page.sourceUrl}:{}),
          ...(typeof block.originalKind==='string'?{originalKind:block.originalKind}:{}),
          ...(block.originalClassification?{originalClassification:block.originalClassification}:{}),
          ...(Number.isInteger(block.originalLevel)?{originalLevel:block.originalLevel}:{}),
          ...(block.typography&&typeof block.typography==='object'?{typography:block.typography}:{}),
          ...(block.geometry&&typeof block.geometry==='object'?{geometry:block.geometry}:{}),
          ...(block.classification&&typeof block.classification==='object'?{classification:block.classification}:{}),
          ...(typeof block.rawText==='string'?{rawText:block.rawText}:{}),
          ...(inlineOf(block,text)?{inline:inlineOf(block,text)}:{}),
          startsMidParagraph:flag(block.startsMidParagraph),
          endsMidParagraph:flag(block.endsMidParagraph)
        };
      });
  }
  // Match a page suffix against the next page's prefix in linear time.
  function hasBoundaryOverlap(previous,next) {
    const length=Math.min(previous.length,next.length);
    const prefix=new Uint32Array(length);
    let matched=0;
    for(let i=1;i<length;i++){
      while(matched&&next[i]!==next[matched])matched=prefix[matched-1];
      if(next[i]===next[matched])matched++;
      prefix[i]=matched;
    }
    matched=0;
    for(let i=previous.length-length;i<previous.length;i++){
      while(matched&&previous[i]!==next[matched])matched=prefix[matched-1];
      if(previous[i]===next[matched])matched++;
    }
    return matched>0;
  }
  function decideSeam(previous,next,page) {
    if(page?.joinPrevious==='join'||page?.joinPrevious==='paragraph') {
      return {mode:page.joinPrevious,source:'manual',uncertain:false,evidence:'user-override'};
    }
    if(!previous||!next||previous.kind!=='paragraph'||next.kind!=='paragraph') {
      return {mode:'paragraph',source:'structure',uncertain:false,evidence:'different-block-types'};
    }
    const id1=previous.source?.paragraphId;
    const id2=next.source?.paragraphId;
    if(id1 && id2) {
      const chapter1=previous.source?.chapterId;
      const chapter2=next.source?.chapterId;
      if(chapter1 && chapter2 && chapter1!==chapter2) {
        return {mode:'paragraph',source:'different-chapter-ids',uncertain:true,evidence:'chapter-scope-conflict'};
      }
      if(id1===id2) {
        if(hasBoundaryOverlap(previous.text,next.text)) {
          // Could be a repeated recording of a partially overlapping reader page.
          return {mode:'paragraph',source:'matching-id-overlapping-text',uncertain:true,
            evidence:'same-id-but-text-overlap'};
        }
        // A matching DOM attribute is strong evidence, but this reader has not
        // been shown to use stable *original* paragraph IDs across page turns.
        return {mode:'join',source:'matching-paragraph-id',uncertain:true,
          evidence:'matching-unverified-reader-id'};
      }
      return {mode:'paragraph',source:'different-paragraph-ids',
        uncertain:previous.endsMidParagraph===true || next.startsMidParagraph===true,
        evidence:'conflicting-explicit-source-ids'};
    }
    const ending=previous.endsMidParagraph,starting=next.startsMidParagraph;
    if((previous.witness||next.witness)&&(ending===true||starting===true))
      return {mode:'paragraph',source:'offline-unproven-continuation',uncertain:true,
        evidence:'clipping-without-matching-source-identity'};
    if(ending===true && starting===true) {
      return {mode:'join',source:'dom-both-sides-clipped',uncertain:true,evidence:'viewport-heuristic'};
    }
    if(ending===true && starting===false) {
      return {mode:'join',source:'dom-previous-page-clipped',uncertain:true,evidence:'viewport-heuristic'};
    }
    if(ending===false && starting===true) {
      return {mode:'paragraph',source:'conflicting-dom-boundaries',uncertain:true,evidence:'viewport-heuristic'};
    }
    if(ending===false && starting===false) {
      return {mode:'paragraph',source:'dom-complete-paragraph',
        uncertain:page?.pageEvidence?.reader===true,evidence:'dom-boundaries'};
    }
    if(ending===true || starting===true) {
      return {mode:'join',source:'partial-dom-boundary',uncertain:true,evidence:'incomplete-dom-boundaries'};
    }
    return {mode:'paragraph',source:'unknown-markup',uncertain:true,evidence:'no-boundary-evidence'};
  }
  function merge(rawPages) {
    const result=[],seams=[];
    const pages=Array.isArray(rawPages)?rawPages:[];
    let pagesUsed=0;
    for(let i=0;i<pages.length;i++) {
      const page=pages[i];
      const next=blocksOf(page);
      if(!next.length) continue;
      pagesUsed++;
      for(const block of next) {
        block.provenance=[{page:i+1,source:block.source||null,
          rawText:typeof block.rawText==='string'?block.rawText:block.text,
          contentTree:block.contentTree||null,
          ...(block.witness?{witness:block.witness}:{}),
          typography:block.typography||null,classification:block.classification||null}];
      }
      if(result.length) {
        const old=result[result.length-1], first=next[0];
        const decision=decideSeam(old,first,page);
        seams.push({page:i+1,...decision,
          previous:old.text.slice(-35),next:first.text.slice(0,35),
          previousParagraphId:old.source?.paragraphId||null,
          nextParagraphId:first.source?.paragraphId||null,
          previousPageFingerprint:pages[i-1]?.pageEvidence?.fingerprint||null,
          nextPageFingerprint:page?.pageEvidence?.fingerprint||null});
        if(decision.mode==='join' && old.kind==='paragraph' && first.kind==='paragraph') {
          old.text+=first.text;
          old.endsMidParagraph=first.endsMidParagraph;
          old.provenance.push(...first.provenance);
          if(old.contentTree?.type==='element'&&first.contentTree?.type==='element'&&
             ['p','div','span'].includes(old.contentTree.tag)&&['p','div','span'].includes(first.contentTree.tag)) {
            old.contentTree={...old.contentTree,children:[...(old.contentTree.children||[]),
              ...(first.contentTree.children||[])]};
          } else delete old.contentTree;
          if(Array.isArray(old.inline) && Array.isArray(first.inline)) {
            old.inline.push(...first.inline);
          } else {
            delete old.inline; // Never emit mismatched markup.
          }
          next.shift();
        }
      }
      result.push(...next);
    }
    return {text:result.map(block=>block.text).join('\n'),blocks:result,pages:pagesUsed,seams,
      auditEvents:pages.flatMap((p,i)=>(p.audit?.events||[]).map(e=>({page:i+1,...e}))),
      uncertainSeams:seams.filter(seam=>seam.uncertain)};
  }
  function exactDuplicate() {return 0;}
  const api=Object.freeze({merge,blocksOf,decideSeam,exactDuplicate});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else global.CopyFreeStitch=api;
})(typeof globalThis==='object'?globalThis:this);
