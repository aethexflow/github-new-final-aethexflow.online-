"""Safe, content-addressed extraction shared by the EXE and Cloudflare builders."""
from __future__ import annotations
import hashlib, os, re, shutil, stat, tempfile, zipfile
from pathlib import Path, PurePosixPath

MAX_UNPACK = 4 * 1024**3
MAX_MEMBERS = 200_000


def digest_file(path: Path) -> str:
    h=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''): h.update(chunk)
    return h.hexdigest()


def unpack_project(archive: Path, staging: Path) -> Path:
    key=digest_file(archive)
    dest=staging/('project_'+key[:24]); marker=dest/'.afx-extracted-sha256'
    if marker.is_file() and marker.read_text(encoding='ascii').strip()==key:
        return dest
    staging.mkdir(parents=True,exist_ok=True)
    temp=Path(tempfile.mkdtemp(prefix='extract_',dir=staging)); seen=set(); total=0
    try:
        with zipfile.ZipFile(archive) as z:
            members=z.infolist()
            if len(members)>MAX_MEMBERS: raise ValueError('Archive has too many files')
            for info in members:
                raw=info.filename.replace('\\','/'); pp=PurePosixPath(raw)
                if pp.is_absolute() or not pp.parts or any(p in ('.','..') or ':' in p or p.endswith((' ','.')) or re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)',p,re.I) for p in pp.parts):
                    raise ValueError('Unsafe path in ZIP: '+raw)
                if stat.S_ISLNK(info.external_attr>>16): raise ValueError('ZIP contains a symbolic link: '+raw)
                full=temp.joinpath(*pp.parts); folded='/'.join(pp.parts).casefold()
                if folded in seen: raise ValueError('Duplicate archive path: '+raw)
                seen.add(folded); total+=info.file_size
                if total>MAX_UNPACK: raise ValueError('Archive exceeds safe unpack limit')
                if info.is_dir(): full.mkdir(parents=True,exist_ok=True); continue
                full.parent.mkdir(parents=True,exist_ok=True)
                with z.open(info) as src, full.open('xb') as out: shutil.copyfileobj(src,out,1024*1024)
        (temp/'.afx-extracted-sha256').write_text(key,encoding='ascii')
        if dest.exists(): raise RuntimeError('Staging cache exists without valid marker. Choose a different cache or remove the incomplete folder: '+str(dest))
        temp.rename(dest)
        return dest
    finally:
        if temp.exists(): shutil.rmtree(temp,ignore_errors=True)


def locate_deploy(root: Path) -> Path|None:
    def valid(p: Path) -> bool:
        return all((p/name).is_file() for name in ('platform/package.json','platform/setup.mjs','platform/gateway/wrangler.toml','platform/gateway/schema.sql','aethi-desktop/Aethi.py','AethexFlow_D1_Recipes.sql','publish-aethi.mjs','VERIFY_LIVE.mjs'))
    if valid(root): return root
    candidates=[]
    if root.is_dir():
        for folder, dirs, files in os.walk(root):
            current=Path(folder)
            dirs[:]=[d for d in dirs if d not in ('node_modules','.git','.venv','venv','.buildenv','build','dist','runtime','models','LOCAL_RESOURCES','__pycache__')]
            if valid(current): candidates.append(current);dirs[:]=[]
            elif len(current.relative_to(root).parts)>=5: dirs[:]=[]
    if len(candidates)>1: raise ValueError('ZIP contains multiple deployment projects; select one extracted project folder.')
    return candidates[0] if candidates else None
