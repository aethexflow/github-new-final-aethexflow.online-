const $=id=>document.getElementById(id),c=document.querySelector('canvas'),g=c.getContext('2d');
let photo,turn=0,busy=false;
function draw(t=0){
 const odd=turn%2,w=photo&&(odd?photo.height:photo.width),h=photo&&(odd?photo.width:photo.height);
 const [W,H]=$('ratio').value==='original'?[w||1280,h||720]:$('ratio').value.split(',').map(Number);
 if(c.width!==W||c.height!==H){c.width=W;c.height=H}
 const bg=g.createLinearGradient(0,H,W,0);bg.addColorStop(0,'#141126');bg.addColorStop(.57,'#532b67');bg.addColorStop(1,'#f25f74');
 g.fillStyle=bg;g.fillRect(0,0,W,H);
 if(photo){
  g.save();g.translate(W/2,H/2);g.rotate(turn*Math.PI/2);
  const scale=Math.max(W/w,H/h)*Number($('zoom').value)/100*(1+t*.13);
  g.scale(scale,scale);g.filter='brightness('+$('brightness').value+'%) contrast('+$('contrast').value+'%) saturate('+$('saturation').value+'%)';
  g.drawImage(photo,-photo.width/2,-photo.height/2);g.restore();
 }else{
  g.save();g.translate(W*.73,H*.42);g.rotate(t*.65);
  for(let i=0;i<48;i++){g.rotate(.047);g.strokeStyle='rgba(255,226,220,.38)';g.lineWidth=W/950;g.beginPath();g.ellipse(0,0,W*.29,H*.14+i*H/690,0,0,Math.PI*2);g.stroke()}g.restore()
 }
 const title=$('title').value||(!photo?'AethexFlow':'');
 g.save();g.shadowColor='#170928aa';g.shadowBlur=16;g.font='bold '+Math.round(Math.min(W,H)*.094)+'px system-ui';g.fillStyle='white';g.fillText(title,W*.065,H*(.86-t*.05),W*.87);g.restore();
}
function save(blob,name){if(!blob){$('local').textContent='Export failed';return}const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
$('photo').onchange=async()=>{try{const next=await createImageBitmap($('photo').files[0]);photo?.close();photo=next;turn=0;$('ratio').value='original';draw()}catch{$('local').textContent='Could not decode photo.'}};
for(const id of ['ratio','title','brightness','contrast','saturation','zoom'])$(id).oninput=()=>draw();
$('rotate').onclick=()=>{turn=(turn+1)%4;draw()};
$('reset').onclick=()=>{for(const id of ['brightness','contrast','saturation','zoom'])$(id).value=100;turn=0;$('title').value='';draw()};
$('png').onclick=()=>c.toBlob(b=>save(b,'AethexFlow.png'));
$('motion').onclick=()=>{
 let stream;
 const finish=()=>{busy=false;stream?.getTracks().forEach(t=>t.stop());document.querySelectorAll('main>section :is(input,select,button),#motion,#png').forEach(x=>x.disabled=false);draw()};
 try{
  const mime=['video/webm;codecs=vp9','video/webm','video/mp4'].find(m=>MediaRecorder.isTypeSupported(m));if(!mime)throw Error();
  stream=c.captureStream(30);const rec=new MediaRecorder(stream,{mimeType:mime}),chunks=[];
  rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  rec.onerror=()=>{$('local').textContent='Recording failed';finish()};
  rec.onstop=()=>{if(!busy)return;finish();if(chunks.length)save(new Blob(chunks,{type:mime}),'AethexFlow.'+(mime.includes('mp4')?'mp4':'webm'));$('local').textContent=chunks.length?'Clip ready':'No frames recorded'};
  busy=true;document.querySelectorAll('main>section :is(input,select,button),#motion,#png').forEach(x=>x.disabled=true);
  rec.start();const start=performance.now();
  function frame(now){if(!busy)return;const t=Math.min(1,(now-start)/6000);draw(t);$('local').textContent='Rendering '+Math.round(t*100)+'%';if(t<1)requestAnimationFrame(frame);else rec.stop()}
  requestAnimationFrame(frame);
 }catch{finish();$('local').textContent='This browser does not support recording the canvas.'}
};
draw();
let available=[],referenceEditing=false,job=sessionStorage.getItem('afx.media.job'),timer;
const status=text=>$('status').textContent=text;
function controls(lock){for(const k of ['image','video'])$(k).disabled=lock||!available.includes(k);$('resume').hidden=!job||lock}
async function request(kind,id){
 clearTimeout(timer);controls(true);
 try{
  let reference;
  if(kind==='image'&&referenceEditing&&$('reference').checked){
   if(!photo)throw Error('Select a local photo to edit first.');
   const can=document.createElement('canvas'),scale=Math.min(1,512/Math.max(photo.width,photo.height));can.width=Math.max(1,Math.floor(photo.width*scale));can.height=Math.max(1,Math.floor(photo.height*scale));const ctx=can.getContext('2d');ctx.drawImage(photo,0,0,can.width,can.height);
   reference=can.toDataURL('image/jpeg',0.72).split(',')[1];if(reference.length>180000)reference=can.toDataURL('image/jpeg',0.5).split(',')[1];if(reference.length>180000)throw Error('Photo is too large after compression.');
  }
  const r=await fetch('/api/v1/generate'+(id?'?id='+encodeURIComponent(id):''),kind?{method:'POST',headers:{'Content-Type':'application/json','X-AFX-Media-Consent':'yes'},body:JSON.stringify({kind,prompt:$('prompt').value,...(reference?{reference}:{})})}:{cache:'no-store'});
  const d=await r.json();if(!d.ok)throw Error(d.error||'Service unavailable');
  if(d.available){available=d.available;referenceEditing=d.referenceEditing===true;$('referenceWrap').hidden=!referenceEditing;status(available.length?'Available · '+available.join(', '):'No generation provider connected.');controls(false);return}
  if(!d.immediate){job=d.id;sessionStorage.setItem('afx.media.job',job);}status(d.kind+' · '+d.status);
  if(['starting','processing','queued'].includes(d.status)){timer=setTimeout(()=>request(null,job),4000);return}
  if(d.status==='succeeded'){
   for(const src of d.outputs){
    const media=document.createElement(d.kind==='video'?'video':'img');media.src=src;media.controls=true;
    const a=document.createElement('a');a.href=src;a.target='_blank';a.rel='noreferrer';if(d.immediate){a.download='AethexFlow-generated.'+(src.startsWith('data:image/jpeg')?'jpg':src.startsWith('data:image/webp')?'webp':'png');a.textContent='Save generated image';}else a.textContent='Open original · save before the link expires';$('results').append(media,a)
   }
  }
  sessionStorage.removeItem('afx.media.job');job=null;
 }catch(e){status(e.message)}controls(false)
}
for(const k of ['image','video'])$(k).onclick=()=>{if(!$('consent').checked||!$('prompt').value.trim())return status('Enter a prompt and confirm cloud processing.');$('results').replaceChildren();request(k)};
$('resume').onclick=()=>request(null,job);request();
