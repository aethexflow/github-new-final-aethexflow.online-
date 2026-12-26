"""Data-only dynamic workflows; trusted local tool packs are executable extensions.
Cloud never supplies a program, shell command or executable path."""
import base64, hashlib, json, os, re, subprocess, tempfile, time, threading
from pathlib import Path
import extension_protocol, live_display

DESCRIPTIONS={
 'list_files':'List directory entries locally; field path is relative.',
 'file_info':'Inspect a file size.', 'hash_file':'Compute SHA-256 for a file.',
 'read_text':'Preview UTF-8 text locally.', 'format_json':'Format JSON into a new file.',
 'resize_image':'Resize a JPG/PNG/WebP to the requested positive max_pixels and a new output.',
 'convert_video':'Convert an existing video to a new MP4 at a requested positive even height.',
 'copy_file':'Copy source to a new destination.', 'write_text':'Write literal text to a new file at path.',
 'zip_folder':'Archive source folder to new destination ZIP.', 'extract_zip':'Extract source ZIP into new destination folder.',
 'open_website':'Open ordinary HTTPS url in browser (requires outcome verification).',
 'open_folder':'Open workspace folder (requires outcome verification).',
 'desktop_click':'Click x/y relative to approved window. Only known coordinates.',
 'desktop_type':'Type printable ASCII text into approved window.',
 'desktop_key':'Send navigation key: tab,left,right,up,down,home,end,escape,back,forward,find,save,refresh,pageup,pagedown.',
 'desktop_element':'Activate exact visible named control in selected window.',
 'find_files':'Find filenames matching pattern in workspace.',
 'make_folder':'Create a new folder at relative path.',
 'desktop_wait':'Wait the requested positive number of seconds in selected window.'
}
ACTION=re.compile(r'tool_[a-z0-9_]{1,58}$')
FIELD=re.compile(r'[a-z][a-z0-9_]{0,39}$')
def digest(path):
 h=hashlib.sha256()
 with open(path,'rb') as f:
  for chunk in iter(lambda:f.read(1024*1024),b''): h.update(chunk)
 return h.hexdigest()

def register_manifest(path):
 path=Path(path).resolve(strict=True)
 if path.stat().st_size>16384: raise ValueError('Manifest too large.')
 v=json.loads(path.read_text(encoding='utf-8'))
 if not isinstance(v,dict) or set(v)!={'action','description','fields','executable'}: raise ValueError('Invalid tool manifest fields.')
 if not isinstance(v['action'],str) or not ACTION.fullmatch(v['action']): raise ValueError('Tool actions must begin tool_ and contain lowercase letters, digits or underscores.')
 if not isinstance(v['description'],str) or not 1<=len(v['description'])<=500: raise ValueError('Invalid description.')
 fields=v['fields']
 if not isinstance(fields,list) or len(fields)>20 or any(not isinstance(x,str) or not FIELD.fullmatch(x) or x in ('action','constructor') for x in fields) or len(set(fields))!=len(fields): raise ValueError('Invalid string fields.')
 name=v['executable']
 if not isinstance(name,str) or Path(name).name!=name or '/' in name or '\\' in name or ':' in name: raise ValueError('Select an executable beside its manifest.')
 raw=path.parent/name
 if raw.is_symlink(): raise ValueError('Executable must not be a link.')
 exe=raw.resolve(strict=True)
 if not exe.is_file() or exe.parent!=path.parent or (os.name=='nt' and exe.suffix.lower()!='.exe'): raise ValueError('Expected a local executable beside the manifest.')
 return {'action':v['action'],'description':v['description'],'fields':sorted(fields),'exe':str(exe),'sha256':digest(exe)}

def catalog(core,workspace,ffmpeg,target,packs):
 available=[]
 for action,fields in core.SCHEMA.items():
  if action.startswith('desktop_') and not target: continue
  if not action.startswith('desktop_') and action!='open_website' and not workspace: continue
  if action=='convert_video' and not ffmpeg: continue
  available.append({'action':action,'description':DESCRIPTIONS[action],'fields':sorted(fields)})
 if workspace:
  for p in packs:
   try:
    if ACTION.fullmatch(p['action']) and Path(p['exe']).is_file():
     available.append({k:p[k] for k in ('action','description','fields')})
   except (OSError,KeyError,TypeError): continue
 return available

def validate(steps,tools,core):
 if not isinstance(steps,list) or not 1<=len(steps)<=core.MAX_STEPS: raise ValueError('Invalid workflow.')
 known={x['action']:x for x in tools}
 for s in steps:
  if not isinstance(s,dict) or s.get('action') not in known: raise ValueError('Tool is not available on this device.')
  fields=known[s['action']]['fields']
  if set(s)!=set(fields)|{'action'} or any(not isinstance(s[k],str) or '\x00' in s[k] or len(s[k].encode())>(48000 if k in ('text','project') else 4096) for k in fields): raise ValueError('Invalid tool parameters.')
  if s['action'] in core.SCHEMA: core.validate_plan([s])
 return steps

def run_pack(pack,step,executor,stop,core,log=lambda _:None):
 if pack.get("protocol")=="aethi-tool-v2": return extension_protocol.run(pack,step,executor,stop,log)
 raw=Path(pack['exe'])
 if raw.is_symlink() or not raw.is_file() or digest(raw)!=pack['sha256']: raise ValueError('Installed tool changed; re-register it locally.')
 # Local trust decision: third-party executable has the OS privileges of the user.
 # No model-supplied executable path, flags or shell; parameters are JSON on stdin.
 payload=json.dumps({k:v for k,v in step.items() if k!='action'},ensure_ascii=False).encode()
 with tempfile.TemporaryFile() as stdin,tempfile.TemporaryFile() as stdout,tempfile.TemporaryFile() as stderr:
  stdin.write(payload);stdin.seek(0)
  proc=subprocess.Popen([str(raw)],cwd=str(executor.root),stdin=stdin,stdout=stdout,stderr=stderr,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),shell=False)
  try:
   end=time.monotonic()+600
   while proc.poll() is None:
    if stop.wait(.1) or time.monotonic()>end or os.fstat(stdout.fileno()).st_size>65536 or os.fstat(stderr.fileno()).st_size>65536: raise ValueError('Tool stopped or exceeded execution budget.')
   if proc.returncode!=0 or os.fstat(stdout.fileno()).st_size>65536: raise ValueError('Tool failed or returned too much data.')
   stdout.seek(0); data=json.loads(stdout.read(65537))
   if not isinstance(data,dict) or data.get('ok') is not True or not isinstance(data.get('outputs',[]),list): raise ValueError('Tool returned invalid result.')
   outputs=data.get('outputs',[])
   if len(outputs)>20 or any(not isinstance(x,str) for x in outputs): raise ValueError('Invalid output paths.')
   for name in outputs:
    if not executor.path(name).is_file(): raise ValueError('Tool output not found in approved workspace.')
   return {'action':step['action'],'verified_output_files':len(outputs),'reported':True,'dispatched':True},outputs
  finally:
   if proc.poll() is None: proc.kill();proc.wait()

def execute(app,g,db,workspace,task,core):
 tid=task.get('id','')
 if not re.fullmatch(r'task_[a-f0-9]{32}',tid) or db.state(tid): return
 stop=app.stop
 packs=app.load_settings().get('tool_packs',[])
 tools=catalog(core,workspace,app.ffmpeg,app.desktop_target,packs)
 try:
  payload=json.loads(task['payload_json']);steps=validate(payload['steps'],tools,core)
  goal=payload['goal']
  if not isinstance(goal,str) or not goal.strip(): raise ValueError('Invalid goal.')
  error=None
 except (ValueError,KeyError,TypeError,core.AethiError): steps=[];goal='';error='Workflow contains unavailable or invalid device operations.'
 core.check_stop(stop);db.record(tid,'claiming')
 if not g.claim(tid): db.record(tid,'done');return
 db.record(tid,'running');results=[];outputs=[];current=0;preview=None
 relay=live_display.LiveDisplay(app,g,core,tid);stop=relay.stop;app.workflow_stop=stop
 def report(step,phase):
  try: g.request('POST',core.API+'/aethi/workflows/progress',{'taskId':tid,'step':step,'phase':phase})
  except core.AethiError: app.send('log','Progress relay temporarily unavailable; final result will be reconciled.')
 try:
  if error: raise ValueError(error)
  target=app.desktop_target if any(s['action'].startswith('desktop_') for s in steps) else None
  report(0,'awaiting_approval')
  extension=any(s['action'].startswith('tool_') for s in steps)
  if not app.approve('Approve AethexFlow workflow',goal+'\n\nWorkspace: '+str(workspace)+'\n\n'+json.dumps(steps,ensure_ascii=False,indent=2)+('\n\nLocal tool packs run with your Windows user permissions; only approve trusted tools.' if extension else '')+('\n\nFocus your selected window within 15 seconds after approval.' if target else '')):
   raise core.Denied('Workflow rejected.')
  core.check_stop(stop)
  console=app.approve("Share live console?","Stream this task’s actual console output to your signed-in website account? Logs may contain private project information.")
  preview_target=app.desktop_target if app.desktop_target and app.approve("Share selected window preview?","Send periodic images of your selected foreground window to your website account while this task runs? Private screen content may be visible. Deny to keep your screen local.") else None
  relay.consent(console,preview_target);core.check_stop(stop)
  app.approved_target=target
  if target:
   end=time.monotonic()+15
   while not core.same_scope(target):
    core.check_stop(stop)
    if time.monotonic()>end: raise ValueError('Approved window was not focused.')
    stop.wait(.15)
  executor=core.LocalExecutor(workspace,stop,relay.log,app.ffmpeg,app.desktop_action,db) if workspace else None
  for i,s in enumerate(steps,1):
   current=i;core.check_stop(stop);app.send('progress',(i-1,len(steps)));relay.set_step(i);relay.log(f'Step {i}/{len(steps)}: {s["action"]}');report(i,'step_started')
   if s['action'].startswith('tool_'):
    if not executor: raise ValueError('Choose a project folder.')
    result,created=run_pack(next(p for p in packs if p['action']==s['action']),s,executor,stop,core,relay.log);outputs.extend(created)
   elif executor:
    result=executor.execute([s])[0]
    if s['action'] in ('format_json','resize_image','convert_video','copy_file','zip_folder'): outputs.append(s['destination'])
    if s['action']=='write_text': outputs.append(s['path'])
   elif s['action'].startswith('desktop_'):
    result=app.desktop_action(s)
   elif s['action']=='open_website':
    import webbrowser,urllib.parse
    u=urllib.parse.urlsplit(s['url'])
    if u.scheme!='https' or not u.hostname or u.username or u.password or any(ord(c)<32 for c in s['url']) or not webbrowser.open(s['url'],new=2): raise ValueError('Website launch rejected.')
    result={'action':'open_website','dispatched':True}
   else: raise ValueError('Choose a project folder.')
   core.check_stop(stop);results.append(result);app.send('progress',(i,len(steps)));relay.log('Step '+str(i)+' finished: '+s['action']);report(i,'step_dispatched' if result.get('dispatched') else 'step_completed');current=0
  if any(r.get('dispatched') for r in results):
   report(0,'awaiting_verification')
   if not app.approve('Verify outcome','Inspect the local app or installed tool output. Confirm the actual requested result before marking the workflow complete.'):
    raise core.Denied('Outcome not verified.')
  if executor:
   for name in reversed(outputs):
    try:
     f=executor.path(name)
     if not f.is_file(): continue
     size=f.stat().st_size
     mime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}.get(f.suffix.lower())
     if mime and size<=100000:
      if app.approve('Share output preview','Send generated image '+name+' to your account chat preview? It will pass through the cloud relay.'):
       preview={'name':name,'mime':mime,'data':base64.b64encode(f.read_bytes()).decode()};break
     elif f.suffix.lower() in ('.txt','.md','.json','.csv','.log','.html','.py','.js','.xml') and size<=12000:
      text=f.read_text(encoding='utf-8')
      if app.approve('Share output preview','Send generated text '+name+' to your account chat preview? It will pass through the cloud relay.'):
       preview={'name':name,'mime':'text/plain','data':text};break
    except (OSError,ValueError,UnicodeError,core.AethiError): continue
  core.check_stop(stop);relay.log('Workflow completed after verification.')
  final={'status':'completed','result':{'ok':True,'summary':'Approved workflow completed on Aethi.','steps':results,**({'preview':preview} if preview else {})}}
 except Exception as exc:
  if current: report(current,'step_failed')
  relay.log(str(exc))
  final={'status':'failed','result':{'ok':False,'summary':'Workflow stopped or failed. Inspect local activity before retrying.','error':'Workflow did not complete.','steps':results}}
 finally: app.approved_target=None;app.workflow_stop=None;relay.finish()
 if relay.console_text():final['result']['console']=relay.console_text()
 db.record(tid,'report',final);g.complete(tid,final['status'],final['result']);db.record(tid,'done')
