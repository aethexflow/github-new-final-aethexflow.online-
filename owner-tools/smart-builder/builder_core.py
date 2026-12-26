"""
AethexFlow Smart Builder v1.0 — Persistent Wheelhouse, Reusable Venv & All-Drives Cache Engine.
Accepts any .py file or .zip package, reuses cached dependencies, and downloads ONLY missing ones.
"""

from __future__ import annotations

import ast
import ctypes
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from runtime_discovery import python_candidates
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

STDLIB_NAMES: Set[str] = getattr(sys, "stdlib_module_names", set()) | {
    "tkinter", "ctypes", "winreg", "msvcrt", "winsound", "sqlite3", "asyncio", "concurrent",
}

IMPORT_TO_PIP = {
    "PIL": "Pillow",
    "cv2": "opencv-python",
    "yaml": "PyYAML",
    "bs4": "beautifulsoup4",
    "sklearn": "scikit-learn",
    "Crypto": "pycryptodome",
    "win32api": "pywin32",
    "win32con": "pywin32",
    "win32gui": "pywin32",
    "pythoncom": "pywin32",
    "speech_recognition": "SpeechRecognition",
    "faster_whisper": "faster-whisper",
    "kokoro_onnx": "kokoro-onnx",
    "playwright": "playwright",
    "pytesseract": "pytesseract",
    "pyautogui": "pyautogui",
    "pyperclip": "pyperclip",
    "uiautomation": "uiautomation",
    "pynput": "pynput",
    "pyttsx3": "pyttsx3",
    "sounddevice": "sounddevice",
    "cryptography": "cryptography",
    "requests": "requests",
    "numpy": "numpy",
    "psutil": "psutil",
    "mss": "mss",
}


def default_cache_root() -> Path:
    if os.name == "nt":
        base = Path(os.environ.get("LOCALAPPDATA", "") or (Path.home() / "AppData" / "Local"))
        return base / "AethexFlow" / "BuilderCache"
    return Path.home() / ".cache" / "AethexFlow_BuilderCache"


def normalize_pkg_name(name: str) -> str:
    base = re.split(r"[<>=!~;\[\s]", (name or "").strip())[0]
    return re.sub(r"[-_.]+", "-", base).lower()


def extract_imports_from_py(py_path: Path) -> List[str]:
    src = py_path.read_text(encoding="utf-8", errors="replace")
    tree = ast.parse(src, filename=str(py_path))
    found: Set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                found.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            found.add(node.module.split(".")[0])
    pkgs: List[str] = []
    for mod in sorted(found):
        if mod in STDLIB_NAMES or mod.startswith("_"):
            continue
        if (py_path.parent / f"{mod}.py").is_file() or (py_path.parent / mod).is_dir():
            continue
        pkgs.append(IMPORT_TO_PIP.get(mod, mod))
    return list(dict.fromkeys(pkgs))


def parse_requirements(req_path: Path) -> List[str]:
    if not req_path.is_file():
        return []
    out: List[str] = []
    for line in req_path.read_text(encoding="utf-8", errors="replace").splitlines():
        s = line.split("#", 1)[0].strip()
        if s and not s.startswith("-"):
            out.append(s)
    return out


def diagnose_build_error(error_msg: str) -> str:
    """Local deterministic diagnostics; build logs are not sent to any AI endpoint."""
    low=(error_msg or '').lower()
    if 'no module named' in low: return 'Check requirements.txt and the selected Python environment.'
    if 'microsoft visual c++' in low or 'cl.exe' in low: return 'Use PyInstaller or install compatible Visual C++ Build Tools.'
    return 'Review the actual installer/compiler output and check your Windows Python and dependency versions.'


@dataclass
class CacheReport:
    required: List[str] = field(default_factory=list)
    cached_locally: List[str] = field(default_factory=list)
    missing_to_download: List[str] = field(default_factory=list)


class SmartBuilderEngine:
    def __init__(self, cache_root: Optional[Path] = None) -> None:
        self.cache_root = Path(cache_root or default_cache_root())
        self.wheels_dir = self.cache_root / "wheels"
        self.venvs_dir = self.cache_root / "venvs"
        self.nuitka_cache = self.cache_root / "nuitka_cache"
        self.staging_dir = self.cache_root / "staging"
        for d in (self.wheels_dir, self.venvs_dir, self.nuitka_cache, self.staging_dir):
            d.mkdir(parents=True, exist_ok=True)

    def cached_wheel_names(self) -> Set[str]:
        names=set()
        for f in self.wheels_dir.iterdir():
            if f.is_file() and f.name.lower().endswith(('.whl','.tar.gz','.zip')):
                names.add(normalize_pkg_name(f.name.split('-')[0]))
        return names

    def inspect_dependencies(self, reqs: List[str]) -> CacheReport:
        # Name matches are candidates, not proof of platform/version compatibility.
        wheels=self.cached_wheel_names(); rep=CacheReport(required=list(reqs))
        for r in reqs:
            (rep.cached_locally if normalize_pkg_name(r) in wheels else rep.missing_to_download).append(r)
        return rep

    def prepare_source(self, input_path: Path) -> Tuple[Path, Path, List[str]]:
        from project_io import unpack_project, locate_deploy
        p=Path(input_path).expanduser().resolve()
        if not p.exists(): raise FileNotFoundError(f'Input not found: {p}')
        if p.is_file() and p.suffix.lower()=='.zip': p=unpack_project(p,self.staging_dir)
        if p.is_dir():
            if locate_deploy(p): raise ValueError('AethexFlow platform package: use Cloudflare deploy mode or Build Aethi.')
            candidates=[f for f in p.rglob('*.py') if not any(x in f.parts for x in ('__pycache__','.venv','venv','node_modules','build','dist')) and not f.name.startswith(('verify_','test_'))]
            mains=[f for f in candidates if f.name=='main.py']
            entry=mains[0] if len(mains)==1 else candidates[0] if len(candidates)==1 else None
            if entry is None: raise ValueError('Select the exact Python entry script inside the extracted project: '+str(p))
        elif p.is_file() and p.suffix.lower()=='.py': entry=p
        else: raise ValueError('Select a Python file, project folder, or ZIP.')
        proj=entry.parent
        reqs=parse_requirements(proj/'requirements.txt') or extract_imports_from_py(entry)
        return proj,entry,list(dict.fromkeys(reqs))

    def _venv_for_reqs(self, reqs: List[str], log_cb: Callable[[str],None], candidate) -> Path:
        if os.name!='nt': raise RuntimeError('Windows EXE compilation requires an actual Windows machine.')
        import platform
        executable,version,bits=candidate
        fingerprint=json.dumps({'python':executable,'version':version,'bits':bits,'requirements':sorted(reqs)},sort_keys=True)
        key=hashlib.sha256(fingerprint.encode()).hexdigest()[:16]
        d=self.venvs_dir/f'env_{key}'; py=d/'Scripts/python.exe'
        if not py.is_file():
            log_cb('[Cache] Creating venv using installed Python: '+executable)
            self._run([executable,'-m','venv','--system-site-packages',str(d)],d.parent,log_cb)
        else: log_cb('[Cache] Reusing '+str(d))
        if not py.is_file(): raise RuntimeError('Python virtual environment was not created.')
        return py

    @staticmethod
    def _run(args: List[str],cwd: Path,log: Callable[[str],None],env=None) -> None:
        log('> '+' '.join(str(x) for x in args))
        kw={'creationflags':subprocess.CREATE_NO_WINDOW} if os.name=='nt' else {}
        output=[]
        with subprocess.Popen(args,cwd=str(cwd),env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf-8',errors='replace',**kw) as proc:
            assert proc.stdout
            for line in proc.stdout:
                line=line.rstrip();log(line);output.append(line);output=output[-25:]
            code=proc.wait()
        if code: raise RuntimeError(f'Command failed (exit {code}): '+diagnose_build_error('\n'.join(output)))

    def _install(self,py: Path,reqs: List[str],proj: Path,log: Callable[[str],None]) -> None:
        flags=['--find-links',str(self.wheels_dir)]
        local=proj/'LOCAL_RESOURCES'
        if local.is_dir(): flags+=['--find-links',str(local)]
        base=[str(py),'-m','pip','--disable-pip-version-check']
        try:
            self._run(base+['install','--no-index',*flags,*reqs],proj,log)
        except RuntimeError:
            log('[Cache] Some compatible wheels or transitive requirements are missing. Downloading with local candidates and pip cache first.')
            self._run(base+['install','--prefer-binary','--cache-dir',str(self.cache_root/'pip-cache'),*flags,*reqs],proj,log)

    @staticmethod
    def verify_pe(exe: Path) -> None:
        import struct
        if not exe.is_file() or exe.stat().st_size<1024: raise RuntimeError('Compiler did not produce a valid EXE: '+str(exe))
        with exe.open('rb') as f:
            head=f.read(64)
            if head[:2]!=b'MZ' or len(head)<64: raise RuntimeError('Missing Windows executable signature.')
            offset=struct.unpack_from('<I',head,0x3c)[0];f.seek(offset)
            if f.read(4)!=b'PE\x00\x00': raise RuntimeError('Invalid Windows PE signature.')

    def _compile(self,proj: Path,entry: Path,reqs: List[str],compiler: str,log: Callable[[str],None],aethi=False,preferred='') -> Path:
        if os.name!='nt': raise RuntimeError('Windows EXE compilation must run on Windows.')
        import struct
        if compiler not in ('pyinstaller','nuitka'): raise ValueError('Unknown compiler')
        if aethi: compiler='pyinstaller'
        reqs=list(dict.fromkeys(reqs+[compiler]))
        candidates=python_candidates(preferred,aethi)
        if not candidates: raise RuntimeError('No compatible installed Python 3.10+ with Tk found'+(' (64-bit required for Aethi)' if aethi else '')+'.')
        failures=[]
        py=None
        for candidate in candidates:
            log('[Python] '+candidate[0]+' / '+'.'.join(map(str,candidate[1]))+' / '+str(candidate[2])+'-bit')
            try:
                envpy=self._venv_for_reqs(reqs,log,candidate)
                self._install(envpy,reqs,proj,log)
                self._run([str(envpy),'-m',('PyInstaller' if compiler=='pyinstaller' else 'nuitka'),'--version'],proj,log)
                if aethi:
                    self._run([str(envpy),'-c','import requests,cryptography,PIL,uiautomation,pyautogui,sounddevice,vosk,comtypes; print("Aethi build imports passed")'],proj,log)
                py=envpy;break
            except (RuntimeError,OSError) as exc:
                failures.append(candidate[0]+': '+str(exc));log('[Python fallback] '+failures[-1])
        if py is None: raise RuntimeError('No installed Python could resolve the required dependencies.\n'+'\n'.join(failures))

        dist=proj/'dist';dist.mkdir(exist_ok=True); name='Aethi' if aethi else entry.stem
        with tempfile.TemporaryDirectory(prefix='afx_build_',dir=dist) as d:
            tmp=Path(d); build=proj/'build';build.mkdir(exist_ok=True)
            if compiler=='nuitka':
                env=os.environ.copy();env['NUITKA_CACHE_DIR']=str(self.nuitka_cache)
                cmd=[str(py),'-m','nuitka','--onefile','--windows-console-mode=disable','--enable-plugin=tk-inter',f'--output-dir={tmp}',f'--output-filename={name}.exe',str(entry)]
            else:
                env=None;cmd=[str(py),'-m','PyInstaller','--noconfirm','--onefile','--windowed','--name',name,'--distpath',str(tmp),'--workpath',str(build),'--specpath',str(build)]
                if aethi:
                    for module in ('uiautomation','vosk','sounddevice','_sounddevice_data','comtypes'): cmd+=['--collect-all',module]
                else:
                    for sib in proj.glob('*.py'):
                        if sib!=entry and not sib.name.startswith(('verify_','test_')): cmd+=['--hidden-import',sib.stem]
                cmd.append(str(entry))
            self._run(cmd,proj,log,env); built=tmp/(name+'.exe');self.verify_pe(built)
            if aethi:
                report=tmp/'runtime-check.json'
                try:
                    proc=subprocess.run([str(built),'--build-self-test',str(report)],cwd=proj,timeout=120,creationflags=subprocess.CREATE_NO_WINDOW)
                except subprocess.TimeoutExpired as exc: raise RuntimeError('Built Aethi startup check timed out; previous EXE retained.') from exc
                result=json.loads(report.read_text(encoding='utf-8')) if report.is_file() else {}
                expected=re.search(r"^VERSION\s*=\s*['\"]([\d.]+)['\"]",entry.read_text(encoding='utf-8'),re.M)
                if proc.returncode or result.get('ok') is not True or result.get('frozen') is not True or not expected or result.get('version')!=expected[1]:
                    raise RuntimeError('Built Aethi runtime/version check failed: '+str(result.get('error','EXE did not produce a matching frozen runtime report')))
                runtime_version=result['version']
                log('[Runtime] Frozen Aethi imports, native voice libraries and Tk startup passed.')

            result=dist/(name+'.exe');os.replace(built,result)
            if aethi:
                receipt={'version':runtime_version,'ok':True,'frozen':True,'sha256':hashlib.sha256(result.read_bytes()).hexdigest(),'size':result.stat().st_size}
                temp_receipt=tmp/'Aethi.release.json'
                temp_receipt.write_text(json.dumps(receipt),encoding='utf-8')
                os.replace(temp_receipt,result.with_suffix('.release.json'))
        log('[BUILT] Verified Windows PE file: '+str(result));return result

    def build(self,input_path: Path,compiler='pyinstaller',log_cb=None,preferred='') -> Path:
        log=log_cb or print; proj,entry,reqs=self.prepare_source(input_path)
        log('[Source] '+str(entry));aethi=entry.name.lower()=='aethi.py' and (proj/'workflow_engine.py').is_file()
        if aethi:
            if compiler!='pyinstaller':raise ValueError('Use PyInstaller for verified Aethi packaging.')
            reqs=list(dict.fromkeys(reqs+['requests','cryptography','pillow','uiautomation','pyautogui','sounddevice','vosk']))
        return self._compile(proj,entry,reqs,compiler,log,aethi=aethi,preferred=preferred)

    def build_aethi(self,root: Path,log_cb=None,preferred='') -> Path:
        log=log_cb or print;proj=root/'aethi-desktop';entry=proj/'Aethi.py'
        if not entry.is_file() or not (proj/'workflow_engine.py').is_file(): raise RuntimeError('Aethi package is incomplete.')
        reqs=['requests','cryptography','pillow','uiautomation','pyautogui','sounddevice','vosk']
        return self._compile(proj,entry,reqs,'pyinstaller',log,aethi=True,preferred=preferred)
