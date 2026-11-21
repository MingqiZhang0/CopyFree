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
  if(encoded?.encoding!=='gzip+base64'||typeof encoded.data!=='string'||
     !Number.isSafeInteger(encoded.rawBytes)||encoded.rawBytes<0||encoded.rawBytes>10000000)
    throw new Error('无效压缩 CSS 证据');
  if(typeof DecompressionStream!=='function'||typeof Response!=='function'||typeof Blob!=='function')
    throw new Error('当前环境不支持解压 CSS 证据');
  const bytes=new Uint8Array(encoded.rawBytes);
  let length=0,reader;
  try {
    reader=new Blob([fromBase64(encoded.data)]).stream()
      .pipeThrough(new DecompressionStream('gzip')).getReader();
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      if(length+value.length>bytes.length) {
        await reader.cancel();
        throw new Error('length');
      }
      bytes.set(value,length);
      length+=value.length;
    }
  } catch(_) {
    throw new Error('压缩 CSS 证据无效或超过声明的字节长度');
  } finally {
    reader?.releaseLock();
  }
  if(length!==bytes.length)throw new Error('压缩 CSS 证据字节长度不匹配');
  let output;
  try{output=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
  catch(_){throw new Error('解压 CSS 证据不是有效 JSON');}
  if(!Array.isArray(output))throw new Error('解压 CSS 证据结构无效');
  return output;
 }
 const api=Object.freeze({pack,unpack});
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.CopyFreeCodec=api;
})(typeof globalThis==='object'?globalThis:this);
