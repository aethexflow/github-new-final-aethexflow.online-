"""Smart Builder: real Cloudflare deployment and cached Windows EXE compilation."""
from __future__ import annotations
import os, queue, threading, tkinter as tk
from pathlib import Path
from tkinter import ttk, filedialog, messagebox, scrolledtext
from builder_core import SmartBuilderEngine
from deploy_core import CloudflareDeployer, DeploySettings
from runtime_discovery import browsers, open_browser

APP_NAME='AethexFlow Smart Builder 2.1 · Release 2.7.1'
BUNDLED=Path(__file__).resolve().parents[2]

class SmartBuilderApp:
    def __init__(self,root:tk.Tk):
        self.root=root;root.title(APP_NAME);root.geometry('1100x870');root.minsize(880,720)
        self.engine=SmartBuilderEngine();self.cloud=CloudflareDeployer(self.engine.cache_root)
        self.events=queue.Queue();self.busy=False;self.project=None;self.mode='unknown';self.controls=[]
        self.source=tk.StringVar(value=str(BUNDLED) if BUNDLED.is_dir() else '')
        self.state=tk.StringVar(value='Ready'); self.detected=tk.StringVar(value='Choose a project')
        self.compiler=tk.StringVar(value='pyinstaller')
        defaults=DeploySettings();self.settings={k:tk.StringVar(value=getattr(defaults,k)) for k in ('brain','router','fallback','vision','account_id','site','admin')};self.public=tk.BooleanVar(value=defaults.public_chat)
        self.browser_map=browsers();self.browser_name=tk.StringVar(value='Default browser');self.login_url='';self.python_path=tk.StringVar(value='')
        self.bindings={k:tk.StringVar(value='') for k in ('d1_name','d1_id','kv_id','r2_bucket')}
        self.build_ui();self.root.after(80,self.drain);self.root.protocol('WM_DELETE_WINDOW',self.close)
        if BUNDLED.is_dir(): self.inspect()
    def btn(self,parent,text,command,row=None,col=None,**kwargs):
        b=ttk.Button(parent,text=text,command=command,**kwargs);self.controls.append(b)
        if row is not None:b.grid(row=row,column=col,sticky='ew',padx=3,pady=4)
        else:b.pack(side='left',padx=(0,6))
        return b
    def build_ui(self):
        self.root.configure(bg='#111827');style=ttk.Style(self.root)
        if 'clam' in style.theme_names():style.theme_use('clam')
        style.configure('TFrame',background='#111827');style.configure('TLabel',background='#111827',foreground='#e2e8f0',font=('Segoe UI',10));style.configure('Heading.TLabel',font=('Segoe UI',18,'bold'),foreground='white');style.configure('Status.TLabel',foreground='#60a5fa',font=('Segoe UI',10,'bold'));style.configure('TButton',font=('Segoe UI',10),padding=7);style.configure('TCheckbutton',background='#111827',foreground='#e2e8f0');style.configure('TLabelframe',background='#111827',foreground='#e2e8f0');style.configure('TLabelframe.Label',background='#111827',foreground='#e2e8f0');style.configure('TNotebook',background='#111827');style.configure('TNotebook.Tab',padding=(12,7));
        top=ttk.Frame(self.root,padding=(16,9));top.pack(fill='x');ttk.Label(top,text=APP_NAME,style='Heading.TLabel').pack(side='left');ttk.Label(top,textvariable=self.state,style='Status.TLabel').pack(side='right')
        panel=ttk.Frame(self.root,padding=(16,3));panel.pack(fill='x');ttk.Label(panel,text='Source package or Python entry').pack(anchor='w');row=ttk.Frame(panel);row.pack(fill='x',pady=(4,5));entry=ttk.Entry(row,textvariable=self.source);entry.pack(side='left',fill='x',expand=True,padx=(0,8));self.controls.append(entry);self.btn(row,'Browse file',self.browse_file);self.btn(row,'Folder',self.browse_folder);self.btn(row,'Inspect',self.inspect)
        ttk.Label(panel,textvariable=self.detected,style='Status.TLabel').pack(anchor='w')
        tabs=ttk.Notebook(self.root);tabs.pack(fill='x',padx=16,pady=(4,5));cloud=ttk.Frame(tabs,padding=9);gen=ttk.Frame(tabs,padding=9);tabs.add(cloud,text='Cloudflare + Aethi');tabs.add(gen,text='Python EXE Builder');self.tabs=tabs;self.cloud_tab=cloud;self.generic_tab=gen
        config=ttk.Frame(cloud);config.pack(fill='x');config.columnconfigure(1,weight=1);config.columnconfigure(3,weight=1)
        fields=[('Main AI','brain'),('Intent router','router'),('Fallback AI','fallback'),('Vision AI','vision'),('Account ID (optional)','account_id'),('Website URL','site'),('Owner URL','admin')]
        for i,(label,key) in enumerate(fields):
            col=(i%2)*2;r=i//2;ttk.Label(config,text=label).grid(row=r,column=col,sticky='w',padx=(0,7),pady=3);e=ttk.Entry(config,textvariable=self.settings[key]);e.grid(row=r,column=col+1,sticky='ew',padx=(0,12),pady=3);self.controls.append(e)
        cb=ttk.Checkbutton(config,text='Enable signed-in users’ AI chat',variable=self.public);cb.grid(row=3,column=2,columnspan=2,sticky='w');self.controls.append(cb)
        resources=ttk.Frame(cloud);resources.pack(fill='x',pady=(4,0));resources.columnconfigure(1,weight=1);resources.columnconfigure(3,weight=1)
        for i,(label,key) in enumerate([('D1 name','d1_name'),('D1 ID','d1_id'),('KV ID','kv_id'),('R2 bucket','r2_bucket')]):
            col=(i%2)*2;r=i//2;ttk.Label(resources,text=label).grid(row=r,column=col,sticky='w',padx=(0,7),pady=2);e=ttk.Entry(resources,textvariable=self.bindings[key]);e.grid(row=r,column=col+1,sticky='ew',padx=(0,12),pady=2);self.controls.append(e)
        ttk.Label(cloud,text='Leave binding fields empty to reuse packaged/environment values.').pack(anchor='w')
        br=ttk.Frame(cloud);br.pack(fill='x',pady=(5,0));ttk.Label(br,text='Login browser').pack(side='left',padx=(0,6))
        self.browser_combo=ttk.Combobox(br,textvariable=self.browser_name,values=list(self.browser_map),state='readonly',width=20);self.browser_combo.pack(side='left',padx=(0,6));self.controls.append(self.browser_combo)
        self.btn(br,'Choose browser EXE',self.choose_browser)
        self.reopen_button=ttk.Button(br,text='Open login link',command=self.reopen_login,state='disabled');self.reopen_button.pack(side='left',padx=3)
        self.copy_button=ttk.Button(br,text='Copy login link',command=self.copy_login,state='disabled');self.copy_button.pack(side='left',padx=3)
        actions=ttk.Frame(cloud);actions.pack(fill='x',pady=(6,0));
        for i in range(3):actions.columnconfigure(i,weight=1)
        self.cloud_buttons=[self.btn(actions,'1. Cloudflare login',self.login,0,0),self.btn(actions,'2. Check / dry-run',self.check,0,1),self.btn(actions,'3. Deploy website + D1',self.deploy,0,2),self.btn(actions,'4. Build Aethi.exe',self.build_aethi,1,0),self.btn(actions,'5. Publish Aethi to R2',self.publish,1,1),self.btn(actions,'6. Verify live site',self.verify,1,2)]
        pyrow=ttk.Frame(self.root,padding=(16,0));pyrow.pack(fill='x',pady=(0,4));ttk.Label(pyrow,text='Python for builds (optional)').pack(side='left',padx=(0,6));pyent=ttk.Entry(pyrow,textvariable=self.python_path);pyent.pack(side='left',fill='x',expand=True,padx=6);self.controls.append(pyent);self.btn(pyrow,'Browse Python',self.choose_python)
        g=ttk.Frame(gen);g.pack(fill='x');ttk.Label(g,text='Compiler').pack(side='left',padx=(0,8));combo=ttk.Combobox(g,textvariable=self.compiler,values=('pyinstaller','nuitka'),state='readonly',width=16);combo.pack(side='left',padx=(0,12));self.controls.append(combo);self.generic_button=self.btn(g,'Build Windows EXE',self.build_generic);self.btn(g,'Open cache',lambda:self.open_path(self.engine.cache_root));self.btn(g,'Open project',self.open_project)
        loghead=ttk.Frame(self.root,padding=(16,3));loghead.pack(fill='x');ttk.Label(loghead,text='Execution console').pack(side='left');ttk.Button(loghead,text='Clear log',command=lambda:self.logbox.delete('1.0','end')).pack(side='right');ttk.Button(loghead,text='Save log',command=self.save_log).pack(side='right',padx=4)
        self.logbox=scrolledtext.ScrolledText(self.root,bg='#0b101b',fg='#dbeafe',insertbackground='#ffffff',font=('Consolas',10),wrap='word',relief='flat',padx=9,pady=8);self.logbox.pack(fill='both',expand=True,padx=16,pady=(0,10));self.log('Cache: '+str(self.engine.cache_root));self.refresh_controls()
    def log(self,text):self.events.put(('log',str(text)))
    def drain(self):
        while True:
            try:kind,value=self.events.get_nowait()
            except queue.Empty:break
            if kind=='log':self.logbox.insert('end',value+'\n');self.logbox.see('end')
            elif kind=='mode':
                self.project,self.mode=value;self.detected.set(('Cloudflare deployment package' if self.mode=='cloud' else 'Python project')+' — '+str(self.project))
                self.tabs.select(self.cloud_tab if self.mode=='cloud' else self.generic_tab)
            elif kind=='login_url':
                self.login_url=value;self.reopen_button.configure(state='normal');self.copy_button.configure(state='normal')
            elif kind=='done':
                self.busy=False;self.state.set(value);self.refresh_controls()
        self.root.after(80,self.drain)
    def refresh_controls(self):
        for b in self.controls:
            try:
                if isinstance(b,ttk.Combobox):b.configure(state='disabled' if self.busy else 'readonly')
                else:b.configure(state='disabled' if self.busy else 'normal')
            except tk.TclError:pass
        if not self.busy:
            for b in getattr(self,'cloud_buttons',[]):b.configure(state='normal' if self.mode=='cloud' else 'disabled')
            if hasattr(self,'generic_button'):self.generic_button.configure(state='normal' if self.mode=='python' else 'disabled')
    def choose_browser(self):
        path=filedialog.askopenfilename(title='Select installed browser',filetypes=[('Browser executable','*.exe'),('All files','*.*')])
        if path:
            self.browser_map['Custom browser']=path;self.browser_combo.configure(values=list(self.browser_map));self.browser_name.set('Custom browser')
    def choose_python(self):
        path=filedialog.askopenfilename(title='Select installed Python',filetypes=[('Python executable','python.exe'),('All files','*.*')])
        if path:self.python_path.set(path)
    def reopen_login(self):
        if self.login_url:
            try:open_browser(self.login_url,self.browser_map.get(self.browser_name.get(),''))
            except Exception as exc:messagebox.showerror(APP_NAME,str(exc))
    def copy_login(self):
        if self.login_url:self.root.clipboard_clear();self.root.clipboard_append(self.login_url)
    def save_log(self):
        p=filedialog.asksaveasfilename(defaultextension='.txt',initialfile='AethexFlow-builder-log.txt',filetypes=[('Text','*.txt')])
        if p:
            lines=self.logbox.get('1.0','end').splitlines();out=[];skip=False
            for line in lines:
                if line.startswith('=== '):skip=line.startswith('=== Cloudflare login')
                if not skip:out.append(line)
            Path(p).write_text('\n'.join(out),encoding='utf-8')
    def current_settings(self):
        return DeploySettings(**{k:v.get() for k,v in self.settings.items()},**{k:v.get() for k,v in self.bindings.items()},public_chat=self.public.get(),browser=self.browser_map.get(self.browser_name.get(),''),python_path=self.python_path.get().strip())
    def source_path(self):
        raw=self.source.get().strip().strip('"')
        if not raw:raise ValueError('Select a file or folder first.')
        p=Path(raw).expanduser()
        if not p.exists():raise FileNotFoundError(str(p))
        return p
    def browse_file(self):
        x=filedialog.askopenfilename(filetypes=[('ZIP or Python','*.zip *.py'),('All files','*.*')])
        if x:self.source.set(x);self.inspect()
    def browse_folder(self):
        x=filedialog.askdirectory()
        if x:self.source.set(x);self.inspect()
    def start(self,name,fn):
        if self.busy:return
        self.busy=True;self.state.set(name+'…');self.refresh_controls();self.log('\n=== '+name+' ===')
        def worker():
            try:fn();self.events.put(('done',name+' completed'))
            except Exception as e:self.log('[FAILED] '+str(e));self.events.put(('done',name+' failed'))
        threading.Thread(target=worker,daemon=True).start()
    def resolve(self,p):
        root=self.cloud.resolve(p)
        if root:self.events.put(('mode',(root,'cloud')));return root
        proj,entry,reqs=self.engine.prepare_source(p);self.events.put(('mode',(proj,'python')));return None
    def inspect(self):
        try:p=self.source_path();settings=self.current_settings()
        except Exception as e:messagebox.showerror(APP_NAME,str(e),parent=self.root);return
        self.mode='unknown';self.project=None
        def task():
            if (r:=self.resolve(p)) is not None:self.log(self.cloud.report(r,settings))
            else:
                proj,entry,reqs=self.engine.prepare_source(p);report=self.engine.inspect_dependencies(reqs)
                self.log('Entry: '+str(entry));self.log('Required imports: '+(', '.join(reqs) or 'standard library'));self.log('Cache candidates: '+(', '.join(report.cached_locally) or 'none'));self.log('Not found by package name: '+(', '.join(report.missing_to_download) or 'none'));self.log('Actual compatibility and transitive requirements are resolved by pip during build.')
        self.start('Inspect package',task)
    def cloud_action(self,name,method,confirm=None):
        try:p=self.source_path();settings=self.current_settings();root=self.cloud.resolve(p)
        except Exception as e:messagebox.showerror(APP_NAME,str(e),parent=self.root);return
        if root is None:messagebox.showerror(APP_NAME,'Select a complete AethexFlow deployment package.',parent=self.root);return
        if confirm and not messagebox.askyesno(APP_NAME,confirm+'\n\n'+self.cloud.report(root,settings),parent=self.root):return
        self.start(name,lambda:method(root,settings,self.log))
    def login(self):
        self.login_url='';self.reopen_button.configure(state='disabled');self.copy_button.configure(state='disabled')
        self.cloud_action('Cloudflare login',lambda r,s,l:self.cloud.login(r,s,l,lambda url:self.events.put(('login_url',url))))
    def check(self):self.cloud_action('Dry-run check',self.cloud.check)
    def deploy(self):self.cloud_action('Deploy platform',self.cloud.deploy,'This deploys the actual Workers and imports the additive D1 schema and recipes to your selected Cloudflare account. Confirm its bindings and existing deployment. Public AI may incur usage. Continue?')
    def build_aethi(self):
        self.cloud_action('Build Aethi',lambda r,s,l:self.engine.build_aethi(r,l,s.python_path))
    def publish(self):self.cloud_action('Publish Aethi',self.cloud.publish,'This replaces the public R2 Aethi.exe download. Have you launched and verified the built executable on Windows? This does not update an existing signed release manifest.')
    def verify(self):self.cloud_action('Verify live endpoints',self.cloud.verify)
    def build_generic(self):
        try:p=self.source_path();compiler=self.compiler.get();preferred=self.python_path.get().strip()
        except Exception as e:messagebox.showerror(APP_NAME,str(e),parent=self.root);return
        self.start('Build EXE',lambda:self.engine.build(p,compiler,self.log,preferred))
    def open_project(self):
        if self.project:self.open_path(self.project)
        else:messagebox.showinfo(APP_NAME,'Inspect a project first.',parent=self.root)
    def open_path(self,path):
        if os.name=='nt':os.startfile(str(path))
        else:self.log('Path: '+str(path))
    def close(self):
        if self.busy:messagebox.showwarning(APP_NAME,'A command is running. Wait until it finishes to close safely.',parent=self.root);return
        self.root.destroy()

def main():
    root=tk.Tk();SmartBuilderApp(root);root.mainloop()
if __name__=='__main__':
    import sys
    if len(sys.argv)>1 and sys.argv[1]=='--cli':
        from cli import main as cli_main
        raise SystemExit(cli_main(sys.argv[2:]))
    main()
