"""Discover installed runtimes without downloading browsers or Python."""
from __future__ import annotations
import os, sys, shutil, subprocess, json, webbrowser, re
from pathlib import Path
from urllib.parse import urlparse

def quiet():
    return {'creationflags':subprocess.CREATE_NO_WINDOW} if os.name=='nt' else {}

def python_candidates(preferred='', aethi=False):
    paths=[]
    def add(p):
        if p:
            p=os.path.expandvars(os.path.expanduser(str(p).strip().strip('"')))
            if p.lower().endswith('pythonw.exe'): p=str(Path(p).with_name('python.exe'))
            if os.path.isfile(p) and os.path.normcase(p) not in {os.path.normcase(q) for q in paths}: paths.append(p)
    if preferred:
        add(preferred)
        if not paths: raise RuntimeError('Selected Python executable not found: '+preferred)
    add(sys.executable)
    if os.name=='nt':
        launcher=shutil.which('py')
        if launcher:
            try:
                out=subprocess.check_output([launcher,'-0p'],text=True,stderr=subprocess.STDOUT,timeout=15,**quiet())
                for line in out.splitlines():
                    m=re.search(r'([A-Za-z]:\\.*?python(?:w)?\.exe)\s*$',line,re.I)
                    if m: add(m[1])
            except (OSError,subprocess.SubprocessError): pass
        try:
            import winreg
            for hive in (winreg.HKEY_CURRENT_USER,winreg.HKEY_LOCAL_MACHINE):
                for view in (winreg.KEY_WOW64_64KEY,winreg.KEY_WOW64_32KEY):
                    try:
                        with winreg.OpenKey(hive,r'SOFTWARE\Python\PythonCore',0,winreg.KEY_READ|view) as key:
                            for i in range(winreg.QueryInfoKey(key)[0]):
                                version=winreg.EnumKey(key,i)
                                try:
                                    with winreg.OpenKey(key,version+r'\InstallPath') as k:
                                        directory=winreg.QueryValue(k,None)
                                        try: add(winreg.QueryValueEx(k,'ExecutablePath')[0])
                                        except OSError: add(Path(directory)/'python.exe')
                                except OSError: pass
                    except OSError: pass
        except ImportError: pass
        for directory in (Path(os.environ.get('LOCALAPPDATA',''))/'Programs/Python',Path(os.environ.get('SystemDrive','C:')+'/'),Path(os.environ.get('ProgramFiles','C:/Program Files'))):
            if directory.is_dir():
                for p in directory.glob('Python*'):
                    if p.is_dir(): add(p/'python.exe')
    for name in ('python', 'python3'): add(shutil.which(name))
    code='import sys,struct,tkinter,json; print(json.dumps([list(sys.version_info[:3]),struct.calcsize("P")*8,sys.executable]))'
    good=[]
    for p in paths:
        try:
            info=json.loads(subprocess.check_output([p,'-c',code],text=True,stderr=subprocess.STDOUT,timeout=15,**quiet()).strip())
            version,bits,exe=info
            if tuple(version)>=(3,10,0) and (not aethi or bits==64): good.append((exe,tuple(version),bits))
        except (ValueError,OSError,subprocess.SubprocessError): pass
    # Prefer the explicitly selected interpreter, then broadly supported CPython releases.
    # Other versions remain candidates; dependency resolution determines compatibility.
    def rank(item):
        exe,v,bits=item
        return (0 if preferred and os.path.normcase(os.path.abspath(preferred))==os.path.normcase(os.path.abspath(exe)) else 1, 0 if v[:2] in ((3,12),(3,11),(3,13)) else 1, -v[1], -bits)
    return sorted(dict.fromkeys(good),key=rank)

def node_executable():
    candidates=[shutil.which('node')]
    if os.name=='nt':
        for location in (os.environ.get('ProgramFiles'),os.environ.get('ProgramW6432'),os.environ.get('LOCALAPPDATA'),os.environ.get('NVM_SYMLINK')):
            if location: candidates.extend([str(Path(location)/'nodejs/node.exe'),str(Path(location)/'Programs/nodejs/node.exe'),str(Path(location)/'node.exe')])
    for p in dict.fromkeys(x for x in candidates if x):
        if not Path(p).is_file(): continue
        try:
            major=int(subprocess.check_output([p,'-p',"process.versions.node.split('.')[0]"],text=True,timeout=10,**quiet()).strip())
            if major>=22: return p
        except (OSError,ValueError,subprocess.SubprocessError): pass
    raise RuntimeError('Node.js 22+ with npm not found; install/reuse it and reopen Builder. Download: https://nodejs.org/')

def browsers():
    found={'Default browser':''}
    if os.name=='nt':
        locations=[Path(os.environ.get(k,'')) for k in ('ProgramFiles','ProgramFiles(x86)','LOCALAPPDATA') if os.environ.get(k)]
        for label,relative,exe in [('Chrome','Google/Chrome/Application/chrome.exe','chrome.exe'),('Edge','Microsoft/Edge/Application/msedge.exe','msedge.exe'),('Brave','BraveSoftware/Brave-Browser/Application/brave.exe','brave.exe'),('Firefox','Mozilla Firefox/firefox.exe','firefox.exe'),('Opera','Programs/Opera/launcher.exe','opera.exe')]:
            candidates=[shutil.which(exe),*[str(d/relative) for d in locations]]
            for p in candidates:
                if p and Path(p).is_file(): found[label]=p; break
    else:
        for label,exe in [('Chrome','google-chrome'),('Edge','microsoft-edge'),('Brave','brave-browser'),('Firefox','firefox'),('Chromium','chromium')]:
            if p:=shutil.which(exe): found[label]=p
    return found

def is_device_url(url):
    p=urlparse(url)
    return p.scheme=='https' and p.netloc=='dash.cloudflare.com' and p.path=='/oauth2/device'

def open_browser(url, executable=''):
    if not url.startswith('https://'): raise ValueError('Only HTTPS URLs may be opened.')
    if executable:
        p=Path(executable)
        if not p.is_file(): raise FileNotFoundError('Selected browser not found: '+str(p))
        subprocess.Popen([str(p),url],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    elif os.name=='nt':
        os.startfile(url)
    elif not webbrowser.open(url,new=2):
        raise RuntimeError('No default browser opened.')
