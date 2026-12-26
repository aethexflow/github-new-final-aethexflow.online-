/* AethexFlow browser UI. No cloud AI or remote third-party scripts. */
const $ = id => document.getElementById(id);
const page = document.body.dataset.page;
let catalog = [];
const deskLink=href=>String(href||"").replace(/^\/(chat|tools|bots|bot-rental|media-studio|settings|dubbing)(?=[?#]|$)/,"/desk/$1");
let toastTimeout;
function toast(message) {
  const el = $('toast');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { el.hidden = true; }, 4000);
}
function loadPreferences() {
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem('aethexflow.preferences') || '{}'); } catch {}
  return prefs && typeof prefs === 'object' && !Array.isArray(prefs) ? prefs : {};
}
function savePreferences(p) { localStorage.setItem('aethexflow.preferences', JSON.stringify(p)); }
function applyPreferences(p) {
  document.documentElement.dataset.theme = p.appearance === 'dark' ? 'dark' : 'light';
  document.body.dataset.density = p.density === 'compact' ? 'compact' : 'comfortable';
  document.body.classList.toggle('left-hidden', !!p.leftHidden);
  document.body.classList.toggle('right-hidden', !!p.rightHidden);
}
const prefs = loadPreferences();
applyPreferences(prefs);
function bindNav() {
  $('toggle-left')?.addEventListener('click', () => {
    if (window.innerWidth <= 760) { $('left-sidebar')?.classList.toggle('mobile-open'); return; }
    prefs.leftHidden = !prefs.leftHidden; savePreferences(prefs); applyPreferences(prefs);
  });
  $('toggle-right')?.addEventListener('click', () => { prefs.rightHidden = !prefs.rightHidden; savePreferences(prefs); applyPreferences(prefs); });
  document.querySelectorAll('#left-sidebar a').forEach(el => el.addEventListener('click', () => $('left-sidebar')?.classList.remove('mobile-open')));
}
async function api(path, options = {}) {
  const resp = await fetch(path.replace(/^\/api\//,'/api/desk/'), { cache: 'no-store', credentials: 'same-origin', ...options });
  let data;
  try { data = await resp.json(); } catch { throw new Error(`HTTP ${resp.status}: invalid response`); }
  if (!resp.ok || data?.ok === false) throw new Error(data?.error || `HTTP ${resp.status}`);
  return data;
}
async function fetchCatalog() {
  try { catalog = (await api('/api/catalog')).items; }
  catch {
    const response = await fetch('/catalog.json');
    if (!response.ok) throw new Error('Catalog unavailable');
    catalog = await response.json();
  }
  return catalog;
}
async function status() {
  try {
    const data = await api('/api/health');
    const text = `Edge connected · D1 ${data.bindings.d1 ? 'bound' : 'not bound'} · R2 ${data.bindings.r2 ? 'bound' : 'not bound'}`;
    $('connection-status').textContent = 'Edge connected';
    $('right-status').textContent = text;
  } catch { $('connection-status').textContent = 'Static only'; $('right-status').textContent = 'Backend not connected'; }
}
function el(tag, text, klass) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (klass) n.className = klass;
  return n;
}
function createSearchLink(item) {
  const link = el('a'); link.href = deskLink(item.href);
  link.append(el('strong', item.title), el('small', item.description));
  return link;
}
function filterCatalog(q, kind = null, category = null) {
  const needle = q.trim().toLowerCase();
  return catalog.filter(i => i.enabled !== false && (!kind || i.kind === kind) && (!category || i.category === category) &&
    `${i.title} ${i.description} ${i.category}`.toLowerCase().includes(needle));
}
function initHome() {
  const d = new Date();
  const hour = d.getHours();
  const name = typeof prefs.name === 'string' && prefs.name.length <= 40 ? prefs.name.trim() : '';
  $('greeting').textContent = `Peace be upon you${name ? ', ' + name : ''}.`;
  const input = $('super-search'), results = $('search-results');
  const render = () => {
    const query = input.value;
    results.replaceChildren();
    if (!query.trim()) { results.hidden = true; return; }
    const found = filterCatalog(query).slice(0, 8);
    if (!found.length) results.append(el('p', 'No matching tools or bots in the current catalog.', 'small muted'));
    found.forEach(item => results.append(createSearchLink(item)));
    results.hidden = false;
  };
  input.addEventListener('input', render);
  $('super-search-form').addEventListener('submit', e => { e.preventDefault(); render(); });
}
function openWorkbench(slug) {
  const root = $('tool-workbench');
  if (!root) return;
  const item = catalog.find(x => x.id === slug && x.kind === 'tool');
  if (!item) return;
  if (!['json-formatter', 'csv-json', 'text-diff'].includes(slug)) { location.href = deskLink(item.href); return; }
  $('workbench-title').textContent = item.title;
  const body = $('workbench-body');
  if (slug === 'text-diff') body.innerHTML = '<div class="form-grid"><label>Original<textarea id="diff-left" rows="8"></textarea></label><label>Updated<textarea id="diff-right" rows="8"></textarea></label></div><div class="button-row"><button id="run-tool" type="button">Compare lines</button><button class="secondary" id="copy-result" type="button">Copy results</button></div><pre id="tool-result" class="code-display"></pre>';
  else body.innerHTML = `<label>Input<textarea id="tool-input" rows="10" spellcheck="false" placeholder="Paste ${slug === 'csv-json' ? 'CSV' : 'JSON'} here"></textarea></label><div class="button-row"><button id="run-tool" type="button">${slug === 'csv-json' ? 'Convert to JSON' : 'Format & Validate'}</button><button class="secondary" id="copy-result" type="button">Copy results</button></div><pre id="tool-result" class="code-display"></pre>`;
  $('run-tool').addEventListener('click', () => {
    try {
      const output = slug === 'json-formatter' ? JSON.stringify(JSON.parse($('tool-input').value), null, 2)
        : slug === 'csv-json' ? JSON.stringify(csvToJson($('tool-input').value), null, 2)
        : lineDiff($('diff-left').value, $('diff-right').value);
      $('tool-result').textContent = output;
    } catch (e) { $('tool-result').textContent = `Error: ${e.message}`; }
  });
  $('copy-result').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('tool-result').textContent); toast('Results copied'); } catch { toast('Clipboard blocked by browser'); } });
  root.hidden = false;
  root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  history.replaceState(null, '', `/tools?open=${encodeURIComponent(slug)}`);
}
function csvToJson(text) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else if (quoted) quoted = false;
      else if (!field) quoted = true;
      else throw new Error('Unexpected quote in CSV');
    } else if (quoted) field += ch;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(x => x !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (quoted) throw new Error('Unclosed quote');
  row.push(field); if (row.some(x => x !== '')) rows.push(row);
  if (rows.length < 2) throw new Error('CSV needs a header and at least one data row');
  const [head, ...data] = rows;
  if (head.some(x => !x)) throw new Error('Headers must not be empty');
  if (new Set(head).size !== head.length) throw new Error('Headers must be unique');
  return data.map((fields, index) => {
    if (fields.length !== head.length) throw new Error(`Row ${index + 2} has ${fields.length} fields; expected ${head.length}`);
    return Object.fromEntries(head.map((h, i) => [h, fields[i]]));
  });
}
function lineDiff(oldText, newText) {
  const a = oldText.split(/\r?\n/), b = newText.split(/\r?\n/);
  if (a.length * b.length > 200_000) throw new Error('Input too large for browser diff (max 200k pairwise lines)');
  const matrix = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) matrix[i][j] = a[i] === b[j] ? matrix[i+1][j+1] + 1 : Math.max(matrix[i+1][j],matrix[i][j+1]);
  let i = 0, j = 0; const lines = [];
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { lines.push('  '+a[i]); i++; j++; }
    else if (matrix[i+1][j] >= matrix[i][j+1]) lines.push('- '+a[i++]);
    else lines.push('+ '+b[j++]);
  }
  while (i < a.length) lines.push('- '+a[i++]);
  while (j < b.length) lines.push('+ '+b[j++]);
  return lines.join('\n');
}
function renderCatalog() {
  const root = $('catalog-grid');
  if (!root) return;
  const kind = root.dataset.kind;
  const cats = [...new Set(catalog.filter(i => i.kind === kind).map(i => i.category))].sort();
  for (const cat of cats) { const opt = el('option', cat); opt.value = cat; $('category-filter').append(opt); }
  function render() {
    const entries = filterCatalog($('catalog-filter').value, kind, $('category-filter').value);
    root.replaceChildren();
    if (!entries.length) root.append(el('p', 'No items match this filter.', 'muted'));
    for (const item of entries) {
      const article = el('article', null, 'tool-card');
      const img = el('img', null, 'tool-thumb'); img.src = item.thumbnail; img.alt = `${item.title} thumbnail`; img.loading = 'lazy';
      const content = el('div', null, 'tool-copy');
      const title = el('h3', item.title), desc = el('p', item.description);
      const meta = el('div', null, 'tool-meta');
      meta.append(el('span', item.category));
      const label = item.availability === 'ready' ? 'READY' : item.availability === 'manual' ? 'MANUAL WORKFLOW' : 'NEEDS AGENT';
      meta.append(el('span', label, `availability ${item.availability}`));
      const action = el('button', kind === 'bot' ? 'View status' : 'Open tool');
      action.type = 'button';
      action.addEventListener('click', () => {
        if (kind === 'bot') toast(`${item.title}: agent connection and rental checkout are not configured.`);
        else openWorkbench(item.id);
      });
      content.append(meta, title, desc, action); article.append(img, content); root.append(article);
    }
  }
  $('catalog-filter').addEventListener('input', render);
  $('category-filter').addEventListener('change', render);
  $('close-workbench')?.addEventListener('click', () => { $('tool-workbench').hidden = true; history.replaceState(null, '', '/tools'); });
  render();
  if (kind === 'tool') { const slug = new URLSearchParams(location.search).get('open'); if (slug) openWorkbench(slug); }
}
function initChat() {
  const form = $('chat-form'), input = $('chat-input'), messages = $('chat-messages');
  const routes = [['dubbing','/dubbing'],['subtitle','/dubbing'],['media','/media-studio'],['studio','/media-studio'],['bot','/bots'],['tools','/tools'],['settings','/settings'],['home','/']];
  function bubble(msg, klass) { const item = el('article', msg, 'chat-bubble '+klass); messages.append(item); messages.scrollTop = messages.scrollHeight; }
  form.addEventListener('submit', e => {
    e.preventDefault(); const q = input.value.trim(); if (!q) return;
    bubble(q, 'user'); input.value = '';
    const r = routes.find(([term]) => q.toLowerCase().includes(term));
    if (r) {
      const link=el('a','Open '+r[0]+' ↗');link.href=deskLink(r[1]);messages.append(link);return;

    } else if (/help|commands|what can/i.test(q)) bubble('Commands: open dubbing, show tools, bot rental, media studio, settings. This interface is a deterministic local command router, not AI inference.', 'assistant');
    else {
      const found = filterCatalog(q).slice(0,3);
      bubble(found.length ? 'Matches: '+found.map(i => `${i.title} (${i.href})`).join('; ') : 'No route matched. Try help, tools, dubbing, media, bot or settings.', 'assistant');
    }
  });
  $('speech-input').addEventListener('click', () => {
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Speech) return toast('Browser speech input unavailable');
    const recognition = new Speech(); recognition.lang = navigator.language || 'en-US';
    recognition.onresult = e => { input.value = e.results[0][0].transcript; input.focus(); };
    recognition.onerror = () => toast('Microphone or speech service unavailable');
    recognition.start();
  });
}
function parseTime(value) {
  const m = /^(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/.exec(value.trim());
  if (!m) throw new Error('Use HH:MM:SS.mmm');
  const [h,mi,s,ms] = m.slice(1).map(Number);
  if (mi > 59 || s > 59) throw new Error('Minutes and seconds must be 00–59');
  return ((h*60+mi)*60+s)*1000+ms;
}
function formatTime(ms, srt = false) {
  const h = Math.floor(ms / 3600000).toString().padStart(2,'0');
  const m = Math.floor(ms / 60000 % 60).toString().padStart(2,'0');
  const s = Math.floor(ms / 1000 % 60).toString().padStart(2,'0');
  const frac = (ms % 1000).toString().padStart(3,'0');
  return `${h}:${m}:${s}${srt ? ',' : '.'}${frac}`;
}
function download(content, filename, mime) {
  const blob = new Blob([content], { type:mime }); const u = URL.createObjectURL(blob);
  const a = el('a'); a.href=u; a.download=filename; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1500);
}
function initDubbing() {
  let segments = [];
  try { const val=JSON.parse(localStorage.getItem('aethexflow.segments') || '[]'); if (Array.isArray(val)) segments=val.filter(x=>Number.isInteger(x.start)&&Number.isInteger(x.end)&&typeof x.text==='string'); } catch {}
  const persist = () => localStorage.setItem('aethexflow.segments', JSON.stringify(segments));
  const draw = () => {
    const root = $('segments-list'); root.replaceChildren();
    if (!segments.length) root.append(el('p','No segments added yet.','muted'));
    segments.sort((a,b) => a.start-b.start);
    segments.forEach((s,ix) => {
      const row=el('div',null,'segment'), info=el('div');
      info.append(el('strong', s.speaker || 'Dialogue'),el('small', `  ·  ${formatTime(s.start)} → ${formatTime(s.end)}`),el('p',s.text));
      const remove=el('button','Remove','secondary'); remove.type='button'; remove.addEventListener('click',()=>{ segments.splice(ix,1);persist();draw(); });
      row.append(info,remove);root.append(row);
    });
  };
  $('add-segment').addEventListener('click', () => {
    try {
      const start=parseTime($('segment-start').value),end=parseTime($('segment-end').value),text=$('segment-text').value.trim();
      if (end<=start) throw new Error('End must be after start');
      if (!text || text.length>5000) throw new Error('Dialogue must contain 1–5000 characters');
      if (segments.some(s=>start < s.end && end > s.start)) throw new Error('Time range overlaps an existing segment');
      segments.push({ start,end,text,speaker:$('segment-speaker').value.trim().slice(0,60) });
      persist();draw();$('segment-text').value='';$('segment-start').value=formatTime(end);$('segment-end').value=formatTime(end+3000);toast('Segment added');
    } catch(e) {toast(e.message);}
  });
  function exportSegments(srt) {
    if (!segments.length) return toast('Add at least one segment');
    const lines=segments.map((x,i)=>`${i+1}\n${formatTime(x.start,srt)} ${srt ? '-->' : '-->'} ${formatTime(x.end,srt)}\n${x.speaker ? x.speaker+': ' : ''}${x.text}\n`).join('\n');
    download(srt ? lines : 'WEBVTT\n\n'+lines, srt?'captions.srt':'captions.vtt',srt?'application/x-subrip':'text/vtt');
  }
  $('export-vtt').addEventListener('click',()=>exportSegments(false));
  $('export-srt').addEventListener('click',()=>exportSegments(true));
  $('clear-segments').addEventListener('click',()=>{ if (!confirm('Delete local subtitle segments?')) return; segments=[];persist();draw(); });
  draw();
}
function initMedia() {
  const video=$('media-preview'); let u=null; let clipStop=null;
  $('media-file').addEventListener('change', e => {
    if (u) URL.revokeObjectURL(u);
    const file=e.target.files?.[0];
    if (!file) return;
    u=URL.createObjectURL(file);video.src=u;
    $('media-file-info').textContent = `${file.name} · ${(file.size/1024/1024).toFixed(2)} MB · local browser preview`;
  });
  video.addEventListener('loadedmetadata',()=>{ $('clip-start').value='0'; $('clip-end').value=Number.isFinite(video.duration)?video.duration.toFixed(3):'0'; });
  $('set-clip-start').addEventListener('click',()=>{ $('clip-start').value=video.currentTime.toFixed(3); });
  $('set-clip-end').addEventListener('click',()=>{ $('clip-end').value=video.currentTime.toFixed(3); });
  const range=()=>{
    if (!video.src || !Number.isFinite(video.duration) || !video.duration) throw new Error('Choose a supported video file first');
    const start=Number($('clip-start').value),end=Number($('clip-end').value);
    if (!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>video.duration+.001) throw new Error('Start and end must fit the video duration');
    return { start:Math.round(start*1000)/1000,end:Math.round(end*1000)/1000 };
  };
  $('preview-clip').addEventListener('click',async()=>{
    try { const t=range();clipStop=t.end;video.currentTime=t.start;await video.play(); }
    catch(e){toast(e.message);}
  });
  video.addEventListener('timeupdate',()=>{if(clipStop!=null && video.currentTime>=clipStop){video.pause();clipStop=null;}});
  $('export-edit-plan').addEventListener('click',()=>{
    try { const t=range(),file=$('media-file').files[0];download(JSON.stringify({format:'aethexflow-edl-v1',sourceName:file.name,sourceSizeBytes:file.size,clip:t,output:'requires-transcoder'},null,2),'clip-edit-plan.json','application/json'); }
    catch(e){toast(e.message);}
  });
  window.addEventListener('beforeunload',()=>{if(u) URL.revokeObjectURL(u);});
}
function initSettings() {
  $('pref-appearance').value=prefs.appearance==='dark'?'dark':'light';$('pref-name').value=typeof prefs.name==='string'?prefs.name:'';$('pref-density').value=prefs.density==='compact'?'compact':'comfortable';
  $('save-settings').addEventListener('click',()=>{prefs.appearance=$('pref-appearance').value;prefs.name=$('pref-name').value.slice(0,40);prefs.density=$('pref-density').value;savePreferences(prefs);applyPreferences(prefs);toast('Browser preferences saved');});
  $('reset-settings').addEventListener('click',()=>{localStorage.removeItem('aethexflow.preferences');location.reload();});
}
async function initOwner() {
  const refresh=async()=>{
    const [health,me]=await Promise.all([api('/api/health'),api('/api/team/me')]);
    $('whoami').textContent=JSON.stringify({identity:me.identity,bindings:health.bindings,accessConfigured:health.authorization},null,2);
  };
  const safe=fn=>async()=>{try{await fn();}catch(e){toast(e.message);}};
  $('refresh-admin').addEventListener('click',safe(refresh));
  $('create-job').addEventListener('click',safe(async()=>{
    const type=$('job-type').value,input=JSON.parse($('job-input').value);
    const result=await api('/api/admin/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,input})});
    toast(`Job created ${result.id}`);
  }));
  const select=$('catalog-select');
  catalog.forEach(item=>{const opt=el('option',item.title);opt.value=item.id;select.append(opt);});
  select.addEventListener('change',()=>{const item=catalog.find(x=>x.id===select.value);$('catalog-json').value=item?JSON.stringify(item,null,2):'';});
  $('save-catalog').addEventListener('click',safe(async()=>{
    const item=JSON.parse($('catalog-json').value);
    if(item.id!==select.value) throw new Error('Select the matching entry before editing');
    await api('/api/admin/catalog',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(item)});
    toast('Catalog item saved to D1');
  }));
  await refresh();
}
async function initTeam() {
  const safe=fn=>async()=>{try{await fn();}catch(e){toast(e.message);}};
  const identity=await api('/api/team/me');
  $('team-identity').textContent=JSON.stringify(identity.identity,null,2);
  async function list() {
    const root=$('jobs-list');root.replaceChildren();
    const data=await api('/api/team/jobs');
    if(!data.items.length) root.append(el('p','No D1 jobs found.','muted'));
    for(const job of data.items){
      const container=el('article',null,'job');container.append(el('h3',`${job.type} · ${job.status}`),el('p',`ID: ${job.id}`,'tiny muted'));
      const pre=el('pre',job.input_json,'code-display');container.append(pre);
      const actions=el('div',null,'button-row');
      const canClaim=job.status==='queued',canFinish=job.status==='running'&&job.claimed_by===identity.identity.email;
      if(canClaim){const btn=el('button','Claim job');btn.addEventListener('click',safe(async()=>{await api(`/api/team/jobs/${job.id}/claim`,{method:'POST'});toast('Job claimed');await list();}));actions.append(btn);}
      if(canFinish) for(const [action,label] of [['complete','Mark done'],['fail','Mark failed']]){
        const btn=el('button',label,action==='fail'?'secondary':'');btn.addEventListener('click',safe(async()=>{
          const result=prompt('Enter JSON result object:','{"note":"Reviewed manually"}');if(result===null)return;
          const output=JSON.parse(result);
          await api(`/api/team/jobs/${job.id}/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(output)});
          toast('Job updated');await list();
        }));actions.append(btn);
      }
      container.append(actions);root.append(container);
    }
  }
  $('refresh-jobs').addEventListener('click',safe(list));await list();
}
async function initialize() {
  bindNav();
  status();
  try { await fetchCatalog(); }
  catch(e){catalog=[]; if(['home','tools','bots'].includes(page))toast('Catalog load failed: '+e.message);}
  try {
    if(page==='home') initHome();
    if(page==='chat') initChat();
    if(page==='tools'||page==='bots')renderCatalog();
    if(page==='dubbing')initDubbing();
    if(page==='media-studio')initMedia();
    if(page==='settings')initSettings();
    if(page==='owner')await initOwner();
    if(page==='team')await initTeam();
  }catch(e){console.error('init_error',e);toast(`Page error: ${e.message}`);}
}
initialize();
