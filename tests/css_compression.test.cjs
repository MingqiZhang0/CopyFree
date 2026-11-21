'use strict';
const assert=require('node:assert/strict');
const Codec=require('../evidence-codec.js');
const Backup=require('../session-backup.js');
(async()=>{
 const css=Array.from({length:35},(_,i)=>Object.fromEntries(
  Array.from({length:400},(_,j)=>['-webkit-prop-'+j,'computed-'+j+' value common '+(i%4)])));
 const packet=await Codec.pack(css);
 assert.equal(packet.cssCompressed?.encoding,'gzip+base64');
 assert.ok(packet.cssCompressed.data.length<JSON.stringify(css).length/10);
 const restored=await Codec.unpack(packet);
 assert.deepEqual(restored,css);
 await assert.rejects(Codec.unpack({cssCompressed:{...packet.cssCompressed,rawBytes:1}}),/CSS/);
 await assert.rejects(Codec.unpack({cssCompressed:{...packet.cssCompressed,
   rawBytes:packet.cssCompressed.rawBytes+1}}),/CSS/);
 const data={version:4,title:'Test',pages:[{text:'Hello',blocks:[{kind:'paragraph',text:'Hello'}],
   ...packet,audit:{events:[],counts:{cssProperties:14000}}}],createdAt:1};
 const backup=Backup.exportJSON(data,'key');
 const recovered=Backup.importJSON(backup).session;
 assert.deepEqual(await Codec.unpack(recovered.pages[0]),css);
 assert.throws(()=>Backup.importJSON(JSON.stringify({format:'copyfree-session/v4',
   session:{version:4,pages:[{text:'x',blocks:[],cssCompressed:{encoding:'gzip+base64',rawBytes:40000000,data:'AAAA'}}]}})),/CSS/);
 console.log('PASS: 14,000 CSS properties losslessly compressed, stored, backed up and restored; invalid payload rejected');
})().catch(err=>{console.error(err);process.exitCode=1;});
