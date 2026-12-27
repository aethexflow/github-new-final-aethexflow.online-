/* Browser/device speech only. No text is sent to AethexFlow or a remote voice. */
(() => {
  'use strict';
  const synth=window.speechSynthesis;
  const supported=!!synth&&typeof window.SpeechSynthesisUtterance==='function';
  const list=()=>supported?synth.getVoices().filter(v=>v.localService===true):[];
  let current=null,serial=0,choice='';
  try{choice=localStorage.getItem('afx.local.voice')||'';}catch{}
  const setChoice=value=>{choice=value;try{localStorage.setItem('afx.local.voice',value);}catch{}};
  const stop=()=>{const prev=current;current=null;serial++;if(supported)synth.cancel();prev?.notify('Stopped.');};
  function chunks(text){const result=[];let rest=text.trim();while(rest.length>260){let n=rest.lastIndexOf(' ',260);if(n<100)n=260;if(/[\uD800-\uDBFF]/.test(rest[n-1]))n--;result.push(rest.slice(0,n));rest=rest.slice(n).trimStart();}if(rest)result.push(rest);return result;}
  function play(text,notify=()=>{},rate=1){
    if(!supported){notify('Device speech is unavailable in this browser.');return false;}
    if(!String(text).trim()){notify('Enter text to read.');return false;}
    const voices=list(),lang=/[\u0600-\u06ff]/.test(text)?'ur':(navigator.language||'en').split('-')[0];
    const voice=voices.find(v=>v.voiceURI===choice)||voices.find(v=>v.lang.toLowerCase().startsWith(lang))||voices.find(v=>v.default)||voices[0];
    if(!voice){notify('No local voice found. Install or enable a device voice and try again.');return false;}
    stop();const token=++serial,parts=chunks(String(text));current={token,notify,paused:false,utterance:null};
    let index=0;
    function next(){if(current?.token!==token)return;if(index===parts.length){current=null;notify('Finished.');return;}
      const u=new SpeechSynthesisUtterance(parts[index++]);u.voice=voice;u.lang=voice.lang;u.rate=rate;current.utterance=u;
      u.onend=next;u.onerror=e=>{if(current?.token===token){current=null;notify('Device speech error: '+e.error);}};
      try{synth.speak(u);notify('Reading · '+voice.name);}catch(e){current=null;notify(e.message);}
    }
    next();return true;
  }
  function pause(){if(current&&!current.paused){synth.pause();current.paused=true;current.notify('Paused.');}}
  function resume(){if(current?.paused){synth.resume();current.paused=false;current.notify('Reading…');}}
  function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
  function button(label,fn){const b=node('button',label,'btn btn-secondary');b.type='button';b.onclick=fn;return b;}
  function controls(parent,getText,notify,getRate=()=>1){
    parent.append(button('Read aloud',()=>play(getText(),notify,getRate())),button('Pause',pause),button('Resume',resume),button('Stop audio',stop));
  }
  function mount(root){
    const panel=node('section',null,'card afx-local-voice');panel.append(node('h2','Text to speech · on this device'),node('p','Read text using installed device voices. Voice availability and language support depend on this browser and operating system.'));
    const text=node('textarea');text.rows=7;text.placeholder='Type or paste text to read aloud…';text.setAttribute('aria-label','Text to speak');
    const settings=node('div',null,'afx-voice-settings'),voice=node('select'),rate=node('select'),vlabel=node('label','Device voice'),rlabel=node('label','Speed');
    for(const n of [.75,1,1.25,1.5])rate.append(new Option(n+'×',String(n)));rate.value='1';vlabel.append(voice);rlabel.append(rate);settings.append(vlabel,rlabel);
    const status=node('p',null,'afx-voice-status');status.setAttribute('role','status');
    function refresh(){const voices=list();voice.replaceChildren(new Option('Automatic language selection',''),...voices.map(v=>new Option(v.name+' · '+v.lang,v.voiceURI)));voice.value=voices.some(v=>v.voiceURI===choice)?choice:'';status.textContent=voices.length?voices.length+' local voices available.':'No local voice available yet. Cloud Voice remains optional below.';}
    voice.onchange=()=>setChoice(voice.value);refresh();synth?.addEventListener('voiceschanged',refresh);
    const actions=node('div',null,'afx-glass-actions');controls(actions,()=>text.value,s=>status.textContent=s,()=>Number(rate.value));
    panel.append(text,settings,actions,status);root.append(panel);
    return()=>{synth?.removeEventListener('voiceschanged',refresh);stop();};
  }
  window.AFXLocalVoice={mount,controls,stop};
})();
