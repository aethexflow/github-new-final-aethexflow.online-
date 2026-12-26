"""Dedicated AethexFlow EXE Builder — no website deployment controls."""
from __future__ import annotations
import os,queue,re,threading,tkinter as tk,webbrowser
from pathlib import Path
from tkinter import ttk,filedialog,messagebox,scrolledtext
from license_builder import Brand,LicensedBuilder,ROOT,integrity,license_health,LICENSE_ENDPOINT

APP='AethexFlow EXE Builder • Licensed & Branded'
class App:
    def __init__(self,root):
        self.root=root;root.title(APP);root.geometry('960x720');root.minsize(780,620)
        try:root.iconbitmap(str(ROOT/'assets/AethexFlow.ico'))
        except tk.TclError:pass
        self.engine=LicensedBuilder();self.q=queue.Queue();self.busy=False;self.controls=[];self.project=None
        self.source=tk.StringVar();self.values={'product_id':tk.StringVar(),'product_name':tk.StringVar(),'company':tk.StringVar(value='AethexFlow'),'version':tk.StringVar(value='1.0.0'),'description':tk.StringVar(),'filename':tk.StringVar(),'icon':tk.StringVar(value=str(ROOT/'assets/AethexFlow.ico'))};self.console=tk.BooleanVar(value=False);self.status=tk.StringVar(value='Ready');self.ui();root.after(80,self.drain);root.protocol('WM_DELETE_WINDOW',self.close)
    def button(self,p,text,fn):
        b=ttk.Button(p,text=text,command=fn);b.pack(side='left',padx=(0,6));self.controls.append(b);return b
    def entry(self,p,var):
        e=ttk.Entry(p,textvariable=var);self.controls.append(e);return e
    def ui(self):
        self.root.configure(bg='#101827');style=ttk.Style(self.root)
        if 'clam' in style.theme_names():style.theme_use('clam')
        style.configure('TFrame',background='#101827');style.configure('TLabel',background='#101827',foreground='#e5e7eb',font=('Segoe UI',10));style.configure('Header.TLabel',font=('Segoe UI',18,'bold'),foreground='white');style.configure('Status.TLabel',foreground='#60a5fa',font=('Segoe UI',10,'bold'));style.configure('TButton',padding=8,font=('Segoe UI',10));style.configure('TCheckbutton',background='#101827',foreground='#e5e7eb');style.configure('TLabelframe',background='#101827',foreground='#e5e7eb');style.configure('TLabelframe.Label',background='#101827',foreground='#e5e7eb')
        header=ttk.Frame(self.root,padding=14);header.pack(fill='x');ttk.Label(header,text='AethexFlow EXE Builder',style='Header.TLabel').pack(side='left');ttk.Label(header,textvariable=self.status,style='Status.TLabel').pack(side='right')
        p=ttk.Frame(self.root,padding=(14,0));p.pack(fill='x');ttk.Label(p,text='Python source, project ZIP or folder').pack(anchor='w');r=ttk.Frame(p);r.pack(fill='x',pady=(4,9));self.entry(r,self.source).pack(side='left',fill='x',expand=True,padx=(0,8));self.button(r,'Browse',self.browse);self.button(r,'Folder',self.folder);self.button(r,'Inspect',self.inspect)
        fields=ttk.LabelFrame(self.root,text='Product identity & branding',padding=10);fields.pack(fill='x',padx=14,pady=(4,6));fields.columnconfigure(1,weight=1);fields.columnconfigure(3,weight=1)
        items=[('Registered D1 product ID','product_id'),('Product name','product_name'),('Company / publisher','company'),('Version','version'),('EXE filename (without .exe)','filename'),('File description','description')]
        for i,(label,key) in enumerate(items):
            c=(i%2)*2;row=i//2;ttk.Label(fields,text=label).grid(row=row,column=c,sticky='w',padx=(0,7),pady=4);self.entry(fields,self.values[key]).grid(row=row,column=c+1,sticky='ew',pady=4,padx=(0,10))
        ttk.Label(fields,text='EXE & activation icon (.ico)').grid(row=3,column=0,sticky='w',padx=(0,7),pady=4);rowicon=ttk.Frame(fields);rowicon.grid(row=3,column=1,columnspan=3,sticky='ew');self.entry(rowicon,self.values['icon']).pack(side='left',fill='x',expand=True,padx=(0,8));self.button(rowicon,'Choose icon',self.choose_icon)
        cb=ttk.Checkbutton(fields,text='Console application (leave unchecked for desktop GUI)',variable=self.console);cb.grid(row=4,column=0,columnspan=4,sticky='w',pady=3);self.controls.append(cb)
        lic=ttk.LabelFrame(self.root,text='Existing AethexFlow D1 licensing',padding=10);lic.pack(fill='x',padx=14,pady=6);ttk.Label(lic,text='Original embedded DLL • HWID binding • live verification required at each launch').pack(anchor='w');line=ttk.Frame(lic);line.pack(fill='x',pady=(5,0));self.button(line,'Check license server',self.check_license);self.button(line,'Open License Hub',lambda:webbrowser.open('https://license.aethexflow.online/owner'));self.button(line,'Open cache',lambda:self.open_path(self.engine.cache_root));self.button(line,'Open output',self.open_output)
        actions=ttk.Frame(self.root,padding=(14,7));actions.pack(fill='x');self.button(actions,'Build licensed & branded EXE',self.build);ttk.Label(actions,text='PyInstaller · one-file · cached dependencies').pack(side='left')
        self.logbox=scrolledtext.ScrolledText(self.root,bg='#0a111f',fg='#dbeafe',wrap='word',font=('Consolas',10),padx=9,pady=8,relief='flat');self.logbox.pack(fill='both',expand=True,padx=14,pady=(0,10));self.log('Select your product. Use its exact registered D1 product ID. No owner token or customer key is embedded.');self.log('Cache: '+str(self.engine.cache_root))
    def log(self,s):self.q.put(('log',str(s)))
    def drain(self):
        while True:
            try:k,v=self.q.get_nowait()
            except queue.Empty:break
            if k=='log':self.logbox.insert('end',v+'\n');self.logbox.see('end')
            elif k=='project':
                self.project=v[0]
                if not self.values['product_name'].get():self.values['product_name'].set(v[1].stem.replace('_',' '))
                if not self.values['filename'].get():self.values['filename'].set(re.sub(r'[^A-Za-z0-9 _.-]','_',v[1].stem)[:80])
            elif k=='done':self.busy=False;self.status.set(v);self.toggle()
        self.root.after(80,self.drain)
    def toggle(self):
        for c in self.controls:c.configure(state='disabled' if self.busy else 'normal')
    def task(self,name,fn):
        if self.busy:return
        self.busy=True;self.status.set(name+'…');self.toggle();self.log('\n=== '+name+' ===')
        def worker():
            try:fn();self.q.put(('done',name+' completed'))
            except Exception as e:self.log('[FAILED] '+str(e));self.q.put(('done',name+' failed'))
        threading.Thread(target=worker,daemon=True).start()
    def path(self):
        raw=self.source.get().strip().strip('"')
        if not raw:raise ValueError('Select source first')
        p=Path(raw).expanduser().resolve()
        if not p.exists():raise FileNotFoundError(str(p))
        return p
    def browse(self):
        p=filedialog.askopenfilename(filetypes=[('Python or ZIP','*.py *.zip'),('All files','*.*')])
        if p:self.source.set(p);self.inspect()
    def folder(self):
        p=filedialog.askdirectory()
        if p:self.source.set(p);self.inspect()
    def choose_icon(self):
        p=filedialog.askopenfilename(filetypes=[('Windows icon','*.ico')])
        if p:self.values['icon'].set(p)
    def inspect(self):
        try:p=self.path()
        except Exception as e:messagebox.showerror(APP,str(e));return
        def go():
            proj,entry,reqs=self.engine.inspect_project(p);self.q.put(('project',(proj,entry)));integrity();self.log('Entry: '+str(entry));self.log('Original license DLL integrity: PASS');self.log('Dependencies from entry/requirements: '+(', '.join(reqs) or 'standard library'));rep=self.engine.inspect_dependencies(reqs+['pyinstaller']);self.log('Wheel-cache candidates: '+(', '.join(rep.cached_locally) or 'none'));self.log('Missing by name: '+(', '.join(rep.missing_to_download) or 'none'));self.log('Final dependency resolution and branding checks occur during the actual build.')
        self.task('Inspect project',go)
    def check_license(self):self.task('License server check',lambda:license_health(self.log))
    def build(self):
        try:p=self.path();brand=Brand(**{k:v.get().strip() for k,v in self.values.items()},console=self.console.get());brand.validate();integrity()
        except Exception as e:messagebox.showerror(APP,str(e),parent=self.root);return
        if not messagebox.askyesno(APP,f'Build {brand.app_filename}.exe with product ID "{brand.product_id}"?\n\nConfirm the existing product ID is registered and the source is trusted. The original files are not changed. The built EXE fails closed if licensing is unavailable. No quota is consumed by Builder.',parent=self.root):return
        def go():result=self.engine.build_licensed(p,brand,self.log);self.q.put(('project',(result.parent.parent,result)))
        self.task('Build licensed EXE',go)
    def open_path(self,p):
        if os.name=='nt':os.startfile(str(p))
        else:self.log('Path: '+str(p))
    def open_output(self):
        if not self.project or not (self.project/'dist').is_dir():messagebox.showinfo(APP,'Build an EXE first.');return
        self.open_path(self.project/'dist')
    def close(self):
        if self.busy:messagebox.showwarning(APP,'A command is running. Wait until it finishes.');return
        self.root.destroy()

def main():
    root=tk.Tk();App(root);root.mainloop()
if __name__=='__main__':main()
