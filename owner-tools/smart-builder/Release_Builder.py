"""AethexFlow owner release launcher — one workflow, real commands, no credentials saved."""
from __future__ import annotations
import hashlib, json, os, queue, re, shutil, subprocess, sys, tempfile, threading
from pathlib import Path
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
import urllib.request
from builder_core import SmartBuilderEngine
from deploy_core import CloudflareDeployer, DeploySettings
from project_io import digest_file, locate_deploy
from runtime_discovery import browsers, open_browser
from dataclasses import dataclass

TITLE='AethexFlow Release Builder · 2.7.1'
LEGACY_HASH='7dc64f35f9a09e19ad7bff4010415ecbc20dacadee081e48373e9b80760650a4'
APP_SECRETS=('ADMIN_API_KEY','AF_RATE_SECRET','AF_CHAT_HISTORY_SECRET','YOUTUBE_API_KEY','REPLICATE_API_TOKEN')
CF_TOKENS=('CLOUDFLARE_API_TOKEN','CF_API_TOKEN','CLOUDFLARE_API_KEY','CF_API_KEY')
STEPS=('Prepare project','Connect Cloudflare','Check source','Prepare Aethi.exe','Deploy Workers and D1','Publish Aethi to R2','Verify live release')

class Cancelled(Exception): pass

@dataclass
class SafeSettings(DeploySettings):
    def env(self):
        env=super().env()
        # This updater is for the already-configured site. Preserve its secrets.
        for key in APP_SECRETS: env.pop(key,None)
        if os.environ.get("AETHI_WORKERS_AI_MODELS"):
            env["AETHI_WORKERS_AI_MODELS"]=os.environ["AETHI_WORKERS_AI_MODELS"]
        return env

def quiet():
    return {'creationflags':subprocess.CREATE_NO_WINDOW} if os.name=='nt' else {}

def verify_exe(exe:Path, expected:str):
    SmartBuilderEngine.verify_pe(exe)
    if digest_file(exe)==LEGACY_HASH:
        raise RuntimeError('Archived Aethi 1.6.0 is not compatible with this release.')
    with tempfile.TemporaryDirectory(prefix='aethi-check-') as d:
        report=Path(d)/'runtime.json'
        proc=subprocess.run([str(exe),'--build-self-test',str(report)],cwd=exe.parent,timeout=120,**quiet())
        result=json.loads(report.read_text(encoding='utf-8')) if report.is_file() else {}
        if proc.returncode or result.get('ok') is not True or result.get('frozen') is not True or result.get('version')!=expected:
            raise RuntimeError(f'Expected frozen Aethi {expected}; runtime report version: {result.get("version","unavailable")}. '+str(result.get('error','Self-test failed or unavailable.')))
    return digest_file(exe)

def project_details(root:Path, settings:SafeSettings):
    config=(root/'platform/gateway/wrangler.toml').read_text(encoding='utf-8')
    version=json.loads((root/'platform/package.json').read_text(encoding='utf-8'))['version']
    source=(root/'aethi-desktop/Aethi.py').read_text(encoding='utf-8')
    match=re.search(r"^VERSION\s*=\s*['\"]([\d.]+)['\"]",source,re.M)
    worker_version=re.search(r'^APP_VERSION\s*=\s*"([^"]+)"',config,re.M)
    if version not in ('2.7.0','2.7.1') or not match or match[1]!='1.8.0' or not worker_version or worker_version[1]!=version:
        raise RuntimeError('Select an AethexFlow 2.7.x package with matching gateway version and Aethi 1.8.0 source.')
    env=settings.env()
    def field(var, key):
        v=env.get(var) or re.search(r'^'+key+r'\s*=\s*"([^"]+)"',config,re.M).group(1)
        return v
    d1=field('AF_D1_NAME','database_name');d1id=field('AF_D1_ID','database_id');kv=field('AF_KV_ID','id');bucket=field('AF_R2_BUCKET','bucket_name')
    if not re.fullmatch(r'[-_a-zA-Z0-9]+',d1) or not re.fullmatch(r'[a-fA-F0-9-]{36}',d1id) or not re.fullmatch(r'[a-fA-F0-9]{32}',kv) or not re.fullmatch(r'[-a-z0-9]+',bucket):
        raise RuntimeError('Project Cloudflare resource identifiers are invalid.')
    return {'platform':version,'aethi':match[1],'database':d1,'d1_id':d1id,'kv':kv,'bucket':bucket,
            'site':settings.site,'admin':settings.admin,'account':env.get('CLOUDFLARE_ACCOUNT_ID','Wrangler signed-in account')}

def verify_download(site,expected_sha,expected_size):
    # Validate the actual public response, not only a HEAD or R2 put return code.
    url=site.rstrip('/')+'/api/bridge/download'
    request=urllib.request.Request(url,headers={'Cache-Control':'no-cache','Accept-Encoding':'identity','User-Agent':'AethexFlow-Release-Builder/1.0'})
    h=hashlib.sha256();size=0
    with urllib.request.urlopen(request,timeout=60) as response:
        if response.status!=200 or response.geturl()!=url:
            raise RuntimeError('Public Aethi download returned an unexpected URL/status.')
        while chunk:=response.read(1024*1024):
            size+=len(chunk)
            if size>expected_size: raise RuntimeError('Public executable exceeds expected size.')
            h.update(chunk)
    if size!=expected_size or h.hexdigest()!=expected_sha:
        raise RuntimeError('Public executable hash/size does not match the selected build.')

class ReleaseRunner:
    def __init__(self,engine,cloud,log,stage,confirm,exe_check=verify_exe,download_check=verify_download,login_url=None):
        self.engine=engine;self.cloud=cloud;self.log=log;self.stage=stage;self.confirm=confirm
        self.exe_check=exe_check;self.download_check=download_check;self.login_url=login_url
        self.completed=[];self.current='';self.details={};self.sha='';self.executable=None
    def begin(self,n):
        self.current=STEPS[n];self.stage(n);self.log('\n['+str(n+1)+'/7] '+self.current)
    def done(self):
        self.completed.append(self.current);self.log('[OK] '+self.current)
    def run(self,project:Path,selected_exe:Path|None,settings:SafeSettings,website_only=False):
        self.begin(0)
        root=self.cloud.resolve(project)
        if root is None:raise RuntimeError('Choose the prior complete deployment ZIP or its extracted folder.')
        self.details=project_details(root,settings);d=self.details
        self.log(self.cloud.report(root,settings));self.done()
        p=root/'platform';env=settings.env();node=self.cloud.node()
        self.begin(1)
        # Authenticate with the existing or cached Wrangler before installing full site dependencies.
        auth=self.cloud.login_wrangler(root,settings,self.log)
        try:
            self.cloud.run(auth+['whoami'],p,env,self.log)
        except RuntimeError:
            if any(env.get(key) for key in CF_TOKENS):
                raise RuntimeError('Existing Cloudflare API credentials were rejected. Correct them or remove them before browser login.')
            self.cloud.login(root,settings,self.log,self.login_url)
        self.cloud.install(root,settings,self.log)
        w=self.cloud.wrangler(root)
        self.cloud.run(w+['whoami'],p,env,self.log)
        # Name AND UUID must match. Never silently create a new database.
        probe=subprocess.run(w+['d1','info',d['database'],'--json'],cwd=p,env={**env,'NO_COLOR':'1','FORCE_COLOR':'0'},capture_output=True,text=True,encoding='utf-8',errors='replace',**quiet())
        if probe.returncode!=0:
            raise RuntimeError('D1 access check failed: '+probe.stderr.strip()[-1500:])
        try:
            found=json.loads(probe.stdout)
        except json.JSONDecodeError as exc:
            raise RuntimeError('Wrangler did not return D1 JSON; cannot safely confirm the target database.') from exc
        # Older supported Wrangler versions return either a dict or a one-row list.
        def contains_id(obj):
            if isinstance(obj,dict):return any((k in ('uuid','id','database_id') and v==d['d1_id']) or contains_id(v) for k,v in obj.items())
            if isinstance(obj,list):return any(contains_id(v) for v in obj)
            return False
        if not contains_id(found):
            raise RuntimeError('D1 name and configured UUID do not match. No deployment performed.')
        self.cloud.run(w+['r2','bucket','info',d['bucket']],p,env,self.log)
        self.done()
        self.begin(2)
        checks=['check','check:attachments','check:consolidated']
        if 'check:release-clean' in json.loads((p/'package.json').read_text(encoding='utf-8')).get('scripts',{}): checks.append('check:release-clean')
        for check in checks:
            self.cloud.run(self.cloud.npm()+['run',check],p,env,self.log)
        self.done()
        if website_only:
            self.log('[SKIP] Aethi build and public EXE replacement — website-only mode.')
        else:
            self.begin(3)
            dest=root/'aethi-desktop/dist/Aethi.exe'
            candidate=selected_exe or (dest if dest.is_file() else None)
            if candidate is not None:
                self.log('Checking existing trusted Aethi EXE: '+str(candidate))
                try:
                    sha=self.exe_check(candidate,d['aethi'])
                    # Publish a stable staged copy; preserve the original selected file.
                    if candidate.resolve()!=dest.resolve():
                        dest.parent.mkdir(parents=True,exist_ok=True)
                        with tempfile.TemporaryDirectory(dir=dest.parent,prefix='reuse_') as tmp:
                            copy=Path(tmp)/'Aethi.exe';shutil.copy2(candidate,copy)
                            if digest_file(copy)!=sha:raise RuntimeError('Selected EXE changed during copy.')
                            os.replace(copy,dest)
                    self.log('[REUSE] Compatible frozen Aethi '+d['aethi']+'; no recompilation.')
                except (RuntimeError,OSError,ValueError,subprocess.TimeoutExpired) as exc:
                    self.log('[REBUILD] Existing executable not eligible: '+str(exc))
                    candidate=None
            if candidate is None:
                self.log('Building Aethi with the existing cached wheelhouse/interpreter discovery.')
                dest=self.engine.build_aethi(root,self.log,settings.python_path)
                sha=self.exe_check(dest,d['aethi'])
            if digest_file(dest)!=sha:raise RuntimeError('Release executable changed after verification.')
            self.sha=sha;self.executable=dest
            self.log('Aethi '+d['aethi']+' verified: '+str(dest)+'\nSHA-256: '+sha)
            self.done()
        summary=(f"Website {d['platform']}"+('' if website_only else f" + Aethi {d['aethi']}")+"\n\n"+
                 f"Account: {d['account']} (see account details in console)\n"
                 f"D1: {d['database']} / {d['d1_id']}\nKV: {d['kv']}\n"
                 f"R2: {d['bucket']}/aethi/releases/Aethi.exe\n"
                 f"Website: {d['site']}\n\n" +
                 ("This updates the existing four Workers and optional media Worker, " if env.get("AF_MEDIA_ENABLED")=="true" else "This updates the existing four Workers, ") +
                 "imports additive D1 schema and recipes, " +
                 ("and leaves the public EXE unchanged. " if website_only else "and replaces the public EXE. ") +
                 "Existing routes, licensing service, secrets "
                 "and signed update manifest will not be changed by this builder. "
                 "Check the account and make sure you have a database backup.")
        if not self.confirm(summary):raise Cancelled('Cancelled before remote changes. Prepared EXE remains available.')
        self.begin(4)
        self.cloud.run(self.cloud.npm()+['run','deploy:all','--','--recipes'],p,env,self.log)
        self.done()
        if not website_only:
            self.begin(5)
            if digest_file(dest)!=sha:raise RuntimeError('EXE was changed after approval; refusing upload.')
            self.cloud.run(w+['r2','object','put',d['bucket']+'/aethi/releases/Aethi.exe','--remote','--file',str(dest),'--content-type','application/octet-stream'],p,env,self.log)
            self.done()
        self.begin(6)
        args=[node,str(root/'VERIFY_LIVE.mjs'),d['site'],d['admin']]
        if website_only:args.append('--site-only')
        self.cloud.run(args,root,env,self.log)
        if not website_only:
            self.download_check(d['site'],sha,dest.stat().st_size)
            self.log('[OK] Public download SHA-256 matches built EXE.')
        self.done()
        return root

class BuilderWindow:
    def __init__(self,root):
        self.root=root;root.title(TITLE);root.geometry('920x720');root.minsize(700,650)
        root.configure(bg='#101622')
        self.events=queue.Queue();self.busy=False;self.buttons=[]
        self.project=tk.StringVar();self.exe=tk.StringVar();self.status=tk.StringVar(value='Choose website-only or full release.')
        self.browser_map=browsers();self.browser_name=tk.StringVar(value='Default browser');self.login_url=''
        style=ttk.Style(root);style.theme_use('clam')
        style.configure('TFrame',background='#101622');style.configure('TLabel',background='#101622',foreground='#e5eaf2',font=('Segoe UI',10))
        style.configure('Heading.TLabel',font=('Segoe UI',21,'bold'),foreground='#f4f6fa')
        style.configure('TButton',font=('Segoe UI',10),padding=8)
        style.configure('Release.TButton',font=('Segoe UI',12,'bold'),foreground='white',background='#2267c7',padding=12)
        style.map('Release.TButton',background=[('active','#2d7ee8'),('disabled','#40516d')])
        style.configure('Horizontal.TProgressbar',background='#3990ed',troughcolor='#273349')
        frame=ttk.Frame(root,padding=22);frame.pack(fill='both',expand=True);frame.columnconfigure(0,weight=1);frame.rowconfigure(9,weight=1)
        ttk.Label(frame,text='AethexFlow',style='Heading.TLabel').grid(row=0,column=0,sticky='w')
        ttk.Label(frame,text='Release Builder · Website + Aethi').grid(row=1,column=0,sticky='w',pady=(2,16))
        ttk.Label(frame,text='Existing AethexFlow deploy ZIP or extracted folder').grid(row=2,column=0,sticky='w')
        self.picker(frame,3,self.project,[('ZIP',self.choose_project),('Folder',self.choose_folder)])
        ttk.Label(frame,text='Existing Aethi.exe (optional — otherwise build automatically)').grid(row=4,column=0,sticky='w',pady=(12,0))
        self.picker(frame,5,self.exe,[('Choose EXE',self.choose_exe)])
        br=ttk.Frame(frame);br.grid(row=6,column=0,sticky='ew',pady=(10,0))
        ttk.Label(br,text='Cloudflare login browser').pack(side='left')
        self.browser_combo=ttk.Combobox(br,textvariable=self.browser_name,values=list(self.browser_map),state='readonly',width=18)
        self.browser_combo.pack(side='left',padx=6);self.buttons.append(self.browser_combo)
        cb=ttk.Button(br,text='Choose browser',command=self.choose_browser);cb.pack(side='left',padx=3);self.buttons.append(cb)
        self.link_button=ttk.Button(br,text='Open login link',command=self.open_login,state='disabled');self.link_button.pack(side='left',padx=3)
        self.copy_button=ttk.Button(br,text='Copy link',command=self.copy_login,state='disabled');self.copy_button.pack(side='left',padx=3)
        bar=ttk.Frame(frame);bar.grid(row=7,column=0,sticky='ew',pady=(16,10));bar.columnconfigure(0,weight=1);bar.columnconfigure(1,weight=1)
        self.start_btn=ttk.Button(bar,text='Deploy Website Only',style='Release.TButton',command=lambda:self.start(True));self.start_btn.grid(row=0,column=0,sticky='ew',padx=(0,4));self.buttons.append(self.start_btn)
        full=ttk.Button(bar,text='Build & Deploy Full Release',style='Release.TButton',command=lambda:self.start(False));full.grid(row=0,column=1,sticky='ew',padx=(4,0));self.buttons.append(full)
        ttk.Label(frame,textvariable=self.status,wraplength=800).grid(row=8,column=0,sticky='w',pady=(0,8))
        console_frame=ttk.Frame(frame);console_frame.grid(row=9,column=0,sticky='nsew');console_frame.rowconfigure(0,weight=1);console_frame.columnconfigure(0,weight=1)
        self.console=tk.Text(console_frame,bg='#090e17',fg='#d5deeb',insertbackground='white',relief='flat',font=('Consolas',10),wrap='word',state='disabled',padx=10,pady=10)
        self.console.grid(row=0,column=0,sticky='nsew');scroll=ttk.Scrollbar(console_frame,command=self.console.yview);scroll.grid(row=0,column=1,sticky='ns');self.console.configure(yscrollcommand=scroll.set)
        self.progress=ttk.Progressbar(frame,maximum=len(STEPS),mode='determinate');self.progress.grid(row=10,column=0,sticky='ew',pady=(10,0))
        # Embedded package has priority; optionally open yesterday's or a separate release ZIP.
        base=Path(__file__).resolve().parents[2]
        if locate_deploy(base)==base:
            self.project.set(str(base))
        else:
            for folder in (Path(__file__).resolve().parent,Path(__file__).resolve().parent.parent,Path.home()/'Downloads'):
                for name in ('AethexFlow_Ultimate_Deploy_2.7.1.zip','AethexFlow_Ultimate_Deploy_2.7.0.zip'):
                    f=folder/name
                    if f.is_file():self.project.set(str(f));break
                if self.project.get():break
        root.protocol('WM_DELETE_WINDOW',self.close);root.after(100,self.pump)
    def picker(self,frame,row,var,actions):
        line=ttk.Frame(frame);line.grid(row=row,column=0,sticky='ew',pady=(4,0));line.columnconfigure(0,weight=1)
        ent=ttk.Entry(line,textvariable=var);ent.grid(row=0,column=0,sticky='ew',ipady=5);self.buttons.append(ent)
        for i,(label,action) in enumerate(actions,1):
            b=ttk.Button(line,text=label,command=action);b.grid(row=0,column=i,padx=(6,0));self.buttons.append(b)
    def choose_project(self):
        p=filedialog.askopenfilename(title='Select AethexFlow 2.7.x deploy ZIP',filetypes=[('ZIP archive','*.zip')]);self.project.set(p or self.project.get())
    def choose_folder(self):
        p=filedialog.askdirectory(title='Select extracted release folder');self.project.set(p or self.project.get())
    def choose_exe(self):
        p=filedialog.askopenfilename(title='Choose your own trusted Aethi.exe',filetypes=[('Windows executable','*.exe')]);self.exe.set(p or self.exe.get())
    def log(self,msg):self.events.put(('log',str(msg)))
    def confirm(self,msg):
        response=queue.Queue(maxsize=1);self.events.put(('confirm',(msg,response)));return response.get()
    def choose_browser(self):
        browser=filedialog.askopenfilename(title='Select installed browser executable',filetypes=[('Windows executable','*.exe'),('All files','*.*')])
        if browser:
            self.browser_map['Custom browser']=browser;self.browser_combo.configure(values=list(self.browser_map));self.browser_name.set('Custom browser')
    def open_login(self):
        if self.login_url:
            try:open_browser(self.login_url,self.browser_map.get(self.browser_name.get(),''))
            except Exception as exc:messagebox.showerror(TITLE,str(exc),parent=self.root)
    def copy_login(self):
        if self.login_url:self.root.clipboard_clear();self.root.clipboard_append(self.login_url)
    def start(self,website_only=False):
        p=Path(self.project.get().strip().strip('"')).expanduser()
        e=Path(self.exe.get().strip().strip('"')).expanduser() if self.exe.get().strip() and not website_only else None
        if not self.project.get().strip() or not p.exists():messagebox.showerror(TITLE,'Select the existing release ZIP or folder.');return
        if e and (not e.is_file() or e.suffix.lower()!='.exe'):messagebox.showerror(TITLE,'Select a valid trusted Aethi.exe or clear the field.');return
        if os.name!='nt' and not website_only:messagebox.showerror(TITLE,'Run full release on Windows to build and verify Aethi.exe.');return
        # EXE self-test executes only a user-selected/trusted release; never auto-run archived evidence.
        self.busy=True;self.login_url='';self.link_button.configure(state='disabled');self.copy_button.configure(state='disabled')
        browser=self.browser_map.get(self.browser_name.get(),'')
        for widget in self.buttons:widget.configure(state='disabled')
        self.progress['value']=0
        self.console.configure(state='normal');self.console.delete('1.0','end');self.console.configure(state='disabled')
        threading.Thread(target=self.worker,args=(p,e,website_only,browser),daemon=True).start()
    def worker(self,p,e,website_only,browser):
        runner=None
        try:
            engine=SmartBuilderEngine();cloud=CloudflareDeployer(engine.cache_root)
            runner=ReleaseRunner(engine,cloud,self.log,lambda n:self.events.put(('stage',n)),self.confirm,login_url=lambda url:self.events.put(('login_url',url)))
            root=runner.run(p,e,SafeSettings(browser=browser),website_only=website_only)
            detail='Website deploy and health endpoints verified. Public Aethi EXE was left unchanged.' if website_only else f'Release commands and public download hash verified. Aethi: {runner.executable}'
            self.events.put(('end',('success',detail+'\nDo a real signed-in chat and device pairing check.')))
        except Cancelled as exc:self.events.put(('end',('cancel',str(exc))))
        except Exception as exc:
            completed=', '.join(runner.completed) if runner and runner.completed else 'none'
            current=runner.current if runner else 'Setup'
            self.events.put(('end',('error',f'Stopped at: {current}\nCompleted: {completed}\n{exc}\nIf a remote stage started, changes may be partial. Review the console; no automatic rollback.')))
    def pump(self):
        try:
            for _ in range(300):
                kind,value=self.events.get_nowait()
                if kind=='log':
                    self.console.configure(state='normal');self.console.insert('end',value+'\n');self.console.see('end');self.console.configure(state='disabled')
                elif kind=='stage':
                    self.progress['value']=value;self.status.set(f'{value+1}/7 — {STEPS[value]}')
                elif kind=='login_url':
                    self.login_url=value;self.link_button.configure(state='normal');self.copy_button.configure(state='normal')
                elif kind=='confirm':
                    summary,response=value;response.put(messagebox.askyesno('Confirm release destination',summary,parent=self.root))
                elif kind=='end':
                    status,msg=value;self.busy=False
                    for widget in self.buttons:widget.configure(state='readonly' if widget is self.browser_combo else 'normal')
                    self.login_url='';self.link_button.configure(state='disabled');self.copy_button.configure(state='disabled')
                    self.log(msg);self.status.set({'success':'Release verified','cancel':'Cancelled — no remote changes','error':'Stopped — review console'}[status])
                    if status=='success':self.progress['value']=len(STEPS);messagebox.showinfo(TITLE,msg,parent=self.root)
                    elif status=='error':messagebox.showerror(TITLE,msg,parent=self.root)
        except queue.Empty:pass
        self.root.after(100,self.pump)
    def close(self):
        if self.busy:messagebox.showwarning(TITLE,'Wait for the current step to finish. Closing during deployment can leave a partial release.');return
        self.root.destroy()

if __name__=='__main__':
    root=tk.Tk();BuilderWindow(root);root.mainloop()
