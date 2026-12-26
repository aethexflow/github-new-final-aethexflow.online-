'use strict';
const base='https://aethexflow.online/chat', prefix='draft:';
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
 if(msg?.type==='open-draft'&&sender.url===chrome.runtime.getURL('popup.html')){
  (async()=>{const text=typeof msg.text==='string'?msg.text.trim():'';if(!text||text.length>16000)throw Error('Invalid draft');const tab=await chrome.tabs.create({url:base});if(!tab.id)throw Error('Tab unavailable');await chrome.storage.session.set({[prefix+tab.id]:{text,expires:Date.now()+120000}});return {ok:true};})().then(respond,e=>respond({ok:false,error:e.message}));return true;
 }
 if(msg?.type==='take-draft'&&sender.tab?.id&&sender.url?.startsWith(base)&&sender.frameId===0){
  (async()=>{const url=new URL(sender.url);if(url.origin!=='https://aethexflow.online'||url.pathname!=='/chat')return {ok:false};const key=prefix+sender.tab.id;const result=(await chrome.storage.session.get(key))[key];if(!result)return {ok:false};await chrome.storage.session.remove(key);return result.expires>Date.now()?{ok:true,text:result.text}:{ok:false};})().then(respond,()=>respond({ok:false}));return true;
 }
});
chrome.tabs.onRemoved.addListener(id=>{void chrome.storage.session.remove(prefix+id);});
