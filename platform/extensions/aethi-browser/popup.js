'use strict';
const $=id=>document.getElementById(id),draft=$('draft'),status=$('status');
$('capture').onclick=async()=>{try{const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id)throw Error('No active tab.');const [r]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>({text:String(window.getSelection()||'').slice(0,14000),title:document.title.slice(0,200)})});if(!r?.result?.text.trim())throw Error('Select text on the page first.');draft.value='Source: '+r.result.title+'\n\n'+r.result.text;status.textContent='Review the selected text before opening it.';}catch(e){status.textContent='Cannot read this selection: '+e.message;}};
$('open').onclick=async()=>{if(!draft.value.trim()){status.textContent='Enter a draft first.';return;}$('open').disabled=true;try{const r=await chrome.runtime.sendMessage({type:'open-draft',text:draft.value});if(!r?.ok)throw Error(r?.error||'Unable to open workspace');status.textContent='Workspace opened. Review and send the draft yourself.';}catch(e){status.textContent=e.message;}finally{$('open').disabled=false;}};

let reviewedLinks=[];
async function inspect(mode){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id)throw Error('No active tab.');
 const [r]=await chrome.scripting.executeScript({target:{tabId:tab.id},args:[mode],func:(mode)=>{
  if(!['https:','http:'].includes(location.protocol))throw Error('Web pages only');
  const visible=n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return r.width>0&&r.height>0&&s.visibility==='visible'&&s.display!=='none'&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth&&!n.closest('form,[contenteditable=true],[aria-hidden=true]');};
  if(mode==='links')return {links:[...document.querySelectorAll('a[href]')].filter(visible).map(a=>({title:(a.innerText||a.getAttribute('aria-label')||'Link').trim().slice(0,120),url:a.href})).filter(x=>{try{const u=new URL(x.url);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&x.url.length<=2048;}catch{return false;}}).slice(0,60)};
  const main=document.querySelector('main,[role=main],article')||document.body;const nodes=main.querySelectorAll('h1,h2,h3,h4,p,li,td,blockquote,pre');const text=[...nodes].filter(visible).map(n=>n.innerText.trim()).filter(Boolean).join('\n').slice(0,14000);return {title:document.title.slice(0,200),text};
 }});return r?.result;
}
$('page').onclick=async()=>{try{const r=await inspect('text');if(!r?.text)throw Error('No visible article text found. Use selected text.');draft.value='Source: '+r.title+'\n\n'+r.text;status.textContent='Page text captured locally. Review it before sharing.';}catch(e){status.textContent=e.message;}};
function preview(){const item=reviewedLinks[Number($('destination').value)];$('destinationPreview').textContent=item?.url||'';$('visit').disabled=!item;}
$('links').onclick=async()=>{try{const r=await inspect('links');reviewedLinks=r?.links||[];$('destination').replaceChildren(...reviewedLinks.map((x,i)=>new Option(x.title+' — '+new URL(x.url).hostname,String(i))));$('destinations').hidden=!reviewedLinks.length;preview();status.textContent=reviewedLinks.length?'Choose and review a link. Opening it requires your click.':'No visible web links found.';}catch(e){reviewedLinks=[];$('destinations').hidden=true;status.textContent=e.message;}};
$('destination').onchange=preview;
$('visit').onclick=async()=>{try{const item=reviewedLinks[Number($('destination').value)];if(!item)throw Error('Choose a link.');const u=new URL(item.url);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('Unsupported destination');await chrome.tabs.create({url:u.href});status.textContent='Approved link opened.';}catch(e){status.textContent=e.message;}};
