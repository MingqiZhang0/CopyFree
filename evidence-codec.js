/* Lossless CSS evidence codec. DOM/semantic tree remains transparently readable JSON.
 * CompressionStream is native in modern Chromium. No remote dependency.
 */
(function(root){
 'use strict';
 const te=new TextEncoder();
 function toBase64(bytes) {
  let binary='';for(let i=0;i<bytes.length;i+=12000)binary+=String.fromCharCode(...bytes.subarray(i,i+12000));
  return btoa(binary);
 }
 function fromBase64(str) {
  const binary=atob(str),bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
 }
 async function pack(styles) {
  if(!Array.isArray(styles))throw new Error('CSS 样式源必须是数组');
  const text=JSON.stringify(styles);
  if(typeof CompressionStream!=='function'||typeof Response!=='function'||typeof Blob!=='function')
    return {styles};
  const bytes=te.encode(text);
  const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const packed=new Uint8Array(await new Response(stream).arrayBuffer());
  // If compression is not useful, never spend space just to claim compressed data.
  if(packed.length>=bytes.length*.90)return {styles};
  return {cssCompressed:{encoding:'gzip+base64',rawBytes:bytes.length,data:toBase64(packed)}};
 }
 async function unpack(payload) {
  if(Array.isArray(payload.styles))return payload.styles;
  const encoded=payload.cssCompressed;
  if(encoded?.encoding!=='gzip+base64'||typeof encoded.data!=='string')throw new Error('无效压缩 CSS 证据');
  if(typeof DecompressionStream!=='function'||typeof Response!=='function'||typeof Blob!=='function')
    throw new Error('当前环境不支持解压 CSS 证据');
  const stream=new Blob([fromBase64(encoded.data)]).stream().pipeThrough(new DecompressionStream('gzip'));
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  if(bytes.length!==encoded.rawBytes)throw new Error('压缩 CSS 证据字节长度不匹配');
  const output=JSON.parse(new TextDecoder().decode(bytes));
  if(!Array.isArray(output))throw new Error('解压 CSS 证据结构无效');
  return output;
 }
 const api=Object.freeze({pack,unpack});
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.CopyFreeCodec=api;
})(typeof globalThis==='object'?globalThis:this);
