"""Versioned multi-tool local extension protocol. Old single EXE manifests remain supported."""
from __future__ import annotations
import hashlib,json,os,re,signal,subprocess,sys,threading,queue,time
from pathlib import Path

ACTION=re.compile(r'tool_[a-z0-9_]{1,58}$');FIELD=re.compile(r'[a-z][a-z0-9_]{0,39}$')
def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    return h.hexdigest()
def relative(root,name):
    if not isinstance(name,str) or not name or '\\' in name or ':' in name:raise ValueError('Invalid relative pack path')
    p=Path(name)
    if p.is_absolute() or any(x in ('..','.') for x in p.parts):raise ValueError('Invalid pack path')
    cur=root
    for part in p.parts:
        cur=cur/part
        if cur.is_symlink() or (hasattr(cur,'is_junction') and cur.is_junction()):raise ValueError('Pack links are not allowed')
    out=cur.resolve(strict=True)
    if not out.is_relative_to(root) or not out.is_file():raise ValueError('Pack file not found')
    return out

def register(path,python=None):
    manifest=Path(path).resolve(strict=True);root=manifest.parent
    if manifest.stat().st_size>48000:raise ValueError('Pack manifest is too large')
    v=json.loads(manifest.read_text(encoding='utf-8'))
    if not isinstance(v,dict) or set(v)!={'protocol','name','runtime','entry','files','tools','timeout_seconds'} or v['protocol']!='aethi-tool-v2':raise ValueError('Invalid v2 tool pack')
    if not isinstance(v['name'],str) or not 1<=len(v['name'])<=128:raise ValueError('Invalid name')
    entry=relative(root,v['entry']);runtime=v['runtime'];seconds=v['timeout_seconds']
    if not isinstance(seconds,int) or not 5<=seconds<=7200:raise ValueError('Invalid tool timeout')
    if runtime=='python':
        if not python or entry.suffix.lower()!='.py':raise ValueError('Choose an existing local Python interpreter')
        exe=Path(os.path.abspath(python))
        if not exe.is_file() or (os.name=='nt' and exe.suffix.lower()!='.exe'):raise ValueError('Invalid Python interpreter')
        cmd=[str(exe),'-B',str(entry)]
    elif runtime=='executable':
        exe=entry;cmd=[str(entry)]
        if os.name=='nt' and entry.suffix.lower()!='.exe':raise ValueError('Expected Windows EXE')
    else:raise ValueError('Unknown tool runtime')
    files=v['files']
    if not isinstance(files,list) or not 1<=len(files)<=200 or any(not isinstance(x,str) for x in files) or len(set(files))!=len(files) or v['entry'] not in files:raise ValueError('List the entry and every trusted pack source/file')
    hashes={str(relative(root,x)):sha(relative(root,x)) for x in files}
    hashes[str(manifest)]=sha(manifest);hashes[str(exe)]=sha(exe)
    tools=v['tools'];seen=set();out=[]
    if not isinstance(tools,list) or not 1<=len(tools)<=40:raise ValueError('Invalid tool list')
    for t in tools:
        if not isinstance(t,dict) or set(t)!={'action','description','fields'} or not isinstance(t['action'],str) or not ACTION.fullmatch(t['action']) or t['action'] in seen or not isinstance(t['description'],str) or not 1<=len(t['description'])<=500:raise ValueError('Invalid tool')
        fields=t['fields']
        if not isinstance(fields,list) or len(fields)>20 or any(not isinstance(x,str) or not FIELD.fullmatch(x) or x in ('action','constructor') for x in fields) or len(set(fields))!=len(fields):raise ValueError('Invalid fields')
        seen.add(t['action']);out.append({'action':t['action'],'description':t['description'],'fields':sorted(fields),'protocol':'aethi-tool-v2','name':v['name'],'exe':str(exe),'entry':str(entry),'cmd':cmd,'files':hashes,'timeout':seconds})
    return out

def ensure_integrity(pack):
    for name,expected in pack['files'].items():
        p=Path(name)
        if not p.is_file() or (p.is_symlink() and name!=pack['exe']) or sha(p)!=expected:raise ValueError('Tool pack changed. Re-register after local review: '+p.name)

def stop_process(proc):
    if proc.poll() is not None:return
    if os.name=='nt':
        try:subprocess.run([os.path.join(os.environ.get('SystemRoot','C:\\Windows'),'System32','taskkill.exe'),'/PID',str(proc.pid),'/T','/F'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=8,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        except Exception:pass
    else:
        try:os.killpg(proc.pid,signal.SIGKILL)
        except OSError:pass
    if proc.poll() is None:proc.kill()
    proc.wait(timeout=10)

def run(pack,step,executor,stop,log):
    ensure_integrity(pack)
    # No remote executable, shell flags, interpreter path or arbitrary command.
    body=json.dumps({'action':step['action'],'arguments':{k:v for k,v in step.items() if k!='action'}},ensure_ascii=False).encode('utf-8')
    kw={'creationflags':getattr(subprocess,'CREATE_NO_WINDOW',0)|getattr(subprocess,'CREATE_NEW_PROCESS_GROUP',0)} if os.name=='nt' else {'start_new_session':True}
    env=os.environ.copy();env['PYTHONUNBUFFERED']='1';env['PYTHONDONTWRITEBYTECODE']='1'
    if getattr(executor,'ffmpeg',None):env['AETHI_LOCAL_FFMPEG']=str(executor.ffmpeg)
    proc=subprocess.Popen(pack['cmd'],cwd=str(executor.root),stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,**kw)
    q=queue.Queue(maxsize=256);done=threading.Event()
    def drain(stream,kind):
        try:
            while not done.is_set():
                line=stream.readline(65537)
                if not line:break
                if len(line)>65536:line=b'{"type":"invalid_oversized_line"}' if kind=='out' else b'[Oversized stderr line withheld]'
                while not done.is_set():
                    try:q.put((kind,line),timeout=.2);break
                    except queue.Full:continue
        finally:
            while not done.is_set():
                try:q.put((kind,None),timeout=.2);break
                except queue.Full:continue
    threads=[threading.Thread(target=drain,args=(proc.stdout,'out'),daemon=True),threading.Thread(target=drain,args=(proc.stderr,'err'),daemon=True)]
    for t in threads:t.start()
    result=None;ended=set();deadline=time.monotonic()+pack['timeout']
    try:
        assert proc.stdin;proc.stdin.write(body);proc.stdin.close()
        while len(ended)<2 or proc.poll() is None:
            if stop.is_set() or time.monotonic()>deadline:raise ValueError('Tool stopped or exceeded locally approved timeout')
            try:kind,line=q.get(timeout=.2)
            except queue.Empty:continue
            if line is None:ended.add(kind);continue
            text=line.decode('utf-8','replace').strip()
            if kind=='err':log(text[:1500]);continue
            try:data=json.loads(text)
            except Exception:raise ValueError('Invalid extension protocol line')
            if not isinstance(data,dict):raise ValueError('Invalid extension protocol')
            if data.get('type')=='log' and isinstance(data.get('text'),str):log(data['text'][:1500])
            elif data.get('type')=='result' and result is None:result=data
            else:raise ValueError('Unexpected extension response')
        if proc.wait()!=0 or not result or result.get('ok') is not True:raise ValueError('Extension failed; inspect actual console output')
        outputs=result.get('outputs',[])
        if not isinstance(outputs,list) or len(outputs)>20 or any(not isinstance(x,str) for x in outputs):raise ValueError('Invalid output receipt')
        for name in outputs:
            if not executor.path(name).is_file():raise ValueError('Output not found in approved workspace')
        return {'action':step['action'],'verified_output_files':len(outputs),'reported':True,'dispatched':True},outputs
    finally:
        done.set()
        if proc.poll() is None:stop_process(proc)
        for stream in (proc.stdout,proc.stderr):
            try:stream.close()
            except Exception:pass
