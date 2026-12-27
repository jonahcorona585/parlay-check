import React,{useEffect,useRef,useState} from "react";
import {PERSONAL_APP_ORIGIN,PERSONAL_BOARD_ORIGIN,PERSONAL_BOARD_URL,PERSONAL_PROTOCOL,personalWatchBookmarklet,readPersonalWatchMessage,advancePersonalWatch} from "./quickdraw-personal-watch.js";

export default function QuickDrawPersonalWatcher({active,predictions,onProvisional,onObservedNext,onObservation,stale}){
 const [status,setStatus]=useState("Not connected");
 const [latest,setLatest]=useState(null);
 const [paired,setPaired]=useState(false);
 const [notice,setNotice]=useState("");
 const boardRef=useRef(null),nonceRef=useRef(null),watchRef=useRef(null);
 const dataRef=useRef({active,predictions,onProvisional,onObservedNext,onObservation});
 const bookmarkRef=useRef(null);
 dataRef.current={active,predictions,onProvisional,onObservedNext,onObservation};
 const bookmark=personalWatchBookmarklet();
 function disconnect(text="Stopped"){
  const board=boardRef.current,nonce=nonceRef.current;
  if(board&&!board.closed&&nonce){try{board.postMessage({protocol:PERSONAL_PROTOCOL,type:"STOP",nonce},PERSONAL_BOARD_ORIGIN)}catch{}}
  boardRef.current=null;nonceRef.current=null;watchRef.current=null;
  dataRef.current.onObservedNext?.(null);setPaired(false);setStatus(text);
 }
 function start(){
  if(!active)return;
  if(location.origin!==PERSONAL_APP_ORIGIN){setNotice("Personal watcher is available on the public ParlayIQ GitHub Pages address.");return;}
  disconnect("Opening official board…");setLatest(null);setNotice("");
  try{
   const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);nonceRef.current=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
   const board=window.open(PERSONAL_BOARD_URL,"_blank");
   if(!board){nonceRef.current=null;setStatus("Browser blocked the second tab");setNotice("Allow the new tab and try again, or use the manual result check.");return;}
   boardRef.current=board;watchRef.current=null;setStatus("Official board opened · run your saved watcher bookmark there");
  }catch{setStatus("Unable to connect");setNotice("Use the manual result check or try a regular desktop browser.")}
 }
 async function copyBookmark(){
  try{await navigator.clipboard.writeText(bookmark);setNotice("Bookmark URL copied. Save it as a browser bookmark, then open the official board using Start.");}
  catch{bookmarkRef.current?.focus();bookmarkRef.current?.select();setNotice("Select and copy the bookmark URL manually.");}
 }
 useEffect(()=>{
  const listen=event=>{
   if(!dataRef.current.active)return;
   const msg=readPersonalWatchMessage(event,{source:boardRef.current,nonce:nonceRef.current});
   if(!msg)return;
   if(msg.type==="HELLO"&&nonceRef.current){
    try{boardRef.current.postMessage({protocol:PERSONAL_PROTOCOL,type:"PAIR",nonce:nonceRef.current},PERSONAL_BOARD_ORIGIN);setPaired(true);setStatus("Connected · waiting for a stable displayed result");}catch{setStatus("Connection blocked by browser");}
    return;
   }
   if(msg.type==="BYE"){disconnect("Watcher stopped");return;}
   if(msg.type==="OBSERVATION"){
    const {state,entry}=advancePersonalWatch(watchRef.current,msg.observation,dataRef.current.predictions);
    watchRef.current=state;
    if(state.latest?.observedAt===msg.observation.observedAt)dataRef.current.onObservation?.(msg.observation);
    dataRef.current.onObservedNext?.(state.pending??null);
    if(state.latest){setLatest(state.latest);setStatus(state.pending?"Watching draw #"+state.pending.drawId+" for its saved prediction":"Connected · next exact pre-draw match pending");}
    if(entry){dataRef.current.onProvisional?.(entry);setNotice("Observed draw #"+entry.drawNumber+" matched its pre-draw ID and saved time. Local provisional result recorded.");}
   }
  };
  window.addEventListener("message",listen);
  const timer=setInterval(()=>{
   if(watchRef.current?.latest&&Date.now()-watchRef.current.latest.observedAt>20000)setStatus("Waiting for fresh board data · last result retained");
   if(boardRef.current&&boardRef.current.closed){boardRef.current=null;nonceRef.current=null;watchRef.current=null;dataRef.current.onObservedNext?.(null);setPaired(false);setStatus("Board tab closed or browser detached it");}
  },5000);
  return()=>{window.removeEventListener("message",listen);clearInterval(timer);const b=boardRef.current,n=nonceRef.current;if(b&&!b.closed&&n){try{b.postMessage({protocol:PERSONAL_PROTOCOL,type:"STOP",nonce:n},PERSONAL_BOARD_ORIGIN)}catch{}}};
 },[]);
 useEffect(()=>{if(!active&&boardRef.current)disconnect("Stopped · Quick Draw page closed");},[active]);
 return <details className="qd-history-panel qd-personal-watch" open={stale&&!paired?true:undefined}>
  <summary><span>Live-board accuracy viewer <small>{paired?"Connected · recording exact draw IDs":"Not connected · connect for immediate accuracy"}</small></span><span aria-hidden="true">⌄</span></summary>
  <p className="qd-note">Use the official website in a second browser tab. This optional personal watcher reads only the displayed draw number, countdown and 20 winning numbers, with no extra requests to the Lottery. It stores provisional matches on this browser only; nothing is uploaded or used to train the model. Keep both tabs open; this is not an always-on server agent.</p>
  <ol className="qd-note"><li>Copy the bookmark URL and create a new browser bookmark named ParlayIQ Personal Watcher. Paste the copied URL as its address.</li><li>Click Start personal watcher below to open the official board in a paired tab.</li><li>On that board, run the saved bookmark. The official board updates normally and your local provisional matches appear here for exact observed draw IDs.</li></ol>
  <div className="qd-manual-form">
   <button type="button" className="qd-refresh" onClick={copyBookmark}>Copy personal watcher bookmark</button>
   <label>Bookmark URL<textarea ref={bookmarkRef} rows={2} readOnly value={bookmark} aria-label="Personal watcher bookmark URL"/></label>
   <button type="button" className="qd-refresh" onClick={start} disabled={!active}>Start personal watcher</button>
   <button type="button" className="qd-refresh" onClick={()=>disconnect()} disabled={!boardRef.current&&!paired}>Stop watcher</button>
  </div>
  <p className="qd-note" role="status"><b>Status:</b> {status}</p>
  {latest?<div className="qd-native-board"><div className="qd-board-top"><span>OBSERVED DRAW #{latest.latestId}</span><span>PERSONAL · PROVISIONAL</span></div><div className="qd-result-balls" aria-label="Twenty locally observed provisional winning numbers">{latest.numbers.map(n=><span key={n}>{String(n).padStart(2,"0")}</span>)}</div><p className="qd-note">Next draw #{latest.nextId} · last received {new Date(latest.observedAt).toLocaleTimeString()}</p></div>:null}
  {notice?<p className="qd-source-warning" role="status">{notice}</p>:null}
  <p className="qd-note">The board displays an ID and countdown, not a certified timestamp. The watcher records a match only if it saw that exact next ID before the saved scheduled time and that same ID as the latest result afterward. Skipped, missed, conflicting or delayed observations stay pending. Official archive confirmation remains the sole source of verified performance. Some browsers (including mobile app webviews) may prevent paired tabs or bookmarklets; the manual check remains available.</p>
 </details>;
}
