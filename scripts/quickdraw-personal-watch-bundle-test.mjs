import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build, transformWithEsbuild } from "vite";

// Exercise the actual Vite/Rollup/esbuild production pipeline, without writing dist
// or depending on unminified source names. Then isolate the runtime bookmarklet.
const result=await build({configFile:false,publicDir:false,logLevel:"error",build:{
  write:false,lib:{entry:resolve("src/quickdraw-personal-watch.js"),formats:["es"],fileName:"personal-watch"},
  minify:"esbuild",target:"modules",rollupOptions:{output:{inlineDynamicImports:true}}
}});
const chunk=(Array.isArray(result)?result:[result]).flatMap(r=>r.output??[]).find(x=>x.type==="chunk"&&x.isEntry);
assert.ok(chunk,"Vite must emit the watcher production entry");
const minified=await transformWithEsbuild(chunk.code,"watcher.js",{loader:"js",minify:true,target:"es2020"});
const {personalWatchBookmarklet,PERSONAL_PROTOCOL,PERSONAL_APP_ORIGIN,PERSONAL_BOARD_ORIGIN}=
  await import("data:text/javascript;base64,"+Buffer.from(minified.code).toString("base64"));
const target=Date.parse("2026-12-27T19:00:00Z"),pre=target-60000,after=target+5000;
const firstNumbers=Array.from({length:20},(_,i)=>i+1),newNumbers=Array.from({length:20},(_,i)=>i+21);
const nav=id=>"Draw navigation and status\nLATEST DRAW\nDraw # "+id+"\nSun 12/27/26";
const summary=nums=>"Quick Draw results summary\n\nWinning numbers: "+nums.join(", ")+".\n\nMultiplier: 1.\nMoney Dots: number 80 equals $5.";
const next=(id,time)=>"Next drawing\nNext Drawing\n#"+id+"\n"+time+"\nDrawings closed 3:30–4:00";
const bookmark=personalWatchBookmarklet();assert.ok(bookmark.startsWith("javascript:"));const bookmarkCode=decodeURIComponent(bookmark.slice("javascript:".length));
assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon/.test(bookmarkCode),"watcher must not make network requests");
const nonce="0123456789abcdef0123456789abcdef";
const sent=[],handlers=new Map(),opener={closed:false,postMessage:(msg,origin)=>sent.push({msg,origin})};
const fakeWindow={opener,addEventListener:(name,handler)=>handlers.set(name,handler),removeEventListener:name=>handlers.delete(name)};
const byId={"qdls-draw-navigation-heading":nav("1000"),"qdls-draw-results-summary-heading":summary(firstNumbers),"qdls-next-drawing-heading":next("1001","01:00")};
const doc={getElementById:id=>({parentElement:{innerText:byId[id]}})};
let callback=null,clock=pre;
new Function("window","document","location","Date","setInterval","clearInterval","alert",bookmarkCode)(fakeWindow,doc,{origin:PERSONAL_BOARD_ORIGIN,pathname:"/live-drawings/quickdraw/"},{now:()=>clock},
 fn=>{callback=fn;return 1},()=>{callback=null},msg=>{throw Error(msg)});
assert.equal(sent[0].msg.type,"HELLO");assert.equal(sent[0].origin,PERSONAL_APP_ORIGIN);
handlers.get("message")({origin:"https://other.test",source:opener,data:{protocol:PERSONAL_PROTOCOL,type:"PAIR",nonce}});
callback();assert.equal(sent.at(-1).msg.type,"HELLO","wrong-origin handshake ignored");
handlers.get("message")({origin:PERSONAL_APP_ORIGIN,source:opener,data:{protocol:PERSONAL_PROTOCOL,type:"PAIR",nonce}});
callback();clock+=1000;callback();
assert.equal(sent.at(-1).msg.type,"OBSERVATION");assert.equal(sent.at(-1).msg.nonce,nonce);assert.equal(sent.at(-1).msg.observation.latestId,"1000");
handlers.get("message")({origin:PERSONAL_APP_ORIGIN,source:opener,data:{protocol:PERSONAL_PROTOCOL,type:"STOP",nonce}});assert.equal(callback,null);assert.equal(sent.at(-1).msg.type,"BYE");
console.log("Minified production bookmarklet is self-contained and passed the isolated browser handshake.");
