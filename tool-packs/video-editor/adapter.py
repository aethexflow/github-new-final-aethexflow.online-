"""Aethi extension for the original AethexFlow editor's verified FFmpeg render engine."""
from __future__ import annotations
import json,os,subprocess,sys,threading
from pathlib import Path
from engine import media_info, render
from timestamps import search_tools, FLAGS

def log(msg):
    print(json.dumps({'type':'log','text':str(msg)}),flush=True)
def workspace_path(name,exists=True):
    root=Path.cwd().resolve()
    if not isinstance(name,str) or not name:raise ValueError('Specify a relative path')
    relative=Path(name)
    if relative.is_absolute() or relative.drive or any(x=='..' or ':' in x for x in relative.parts):raise ValueError('Use relative project paths')
    cur=root
    for part in relative.parts:
        cur=cur/part
        if cur.is_symlink() or (hasattr(cur,'is_junction') and cur.is_junction()):raise ValueError('Links are not permitted')
    p=cur.resolve(strict=exists)
    if p==root or not p.is_relative_to(root):raise ValueError('Path is outside workspace')
    return p
def main():
    request=json.load(sys.stdin)
    if request.get('action')!='tool_render_video':raise ValueError('Unknown action')
    a=request['arguments'];p=json.loads(a['project'])
    if not isinstance(p,dict) or set(p)-{'name','ratio','height','fps','clips','audio','titles'}:raise ValueError('Invalid project fields')
    dest=workspace_path(a['destination'],False)
    if dest.suffix.lower()!='.mp4' or dest.exists():raise ValueError('Choose a new MP4 destination')
    thumbnail=dest.with_suffix('.preview.jpg')
    if thumbnail.exists():raise ValueError('Preview destination already exists')
    ffmpeg=os.environ.get('AETHI_LOCAL_FFMPEG')
    ff,fp=search_tools(str(Path(ffmpeg).parent) if ffmpeg else None)
    assets={}
    for group in ('clips','audio'):
        values=p.setdefault(group,[])
        if not isinstance(values,list) or len(values)>100:raise ValueError('Invalid timeline')
        for c in values:
            if not isinstance(c,dict):raise ValueError('Invalid clip')
            source=workspace_path(c.pop('source'))
            if not source.is_file():raise ValueError('Expected a local media file')
            asset=assets.get(str(source))
            if asset is None:asset=media_info(source,fp);assets[str(source)]=asset
            c['asset']=asset['id']
    metadata={a['id']:a for a in assets.values()}
    prior=-5
    def progress(kind,value):
        nonlocal prior
        if kind=='stage':log(value)
        elif kind=='progress':
            percent=int(value*100)
            if percent>=prior+5 or percent==100:log('Render '+str(percent)+'%');prior=percent
    render(p,metadata,dest,ff,fp,threading.Event(),progress)
    # Verified output already exists. Thumbnail is optional, never fabricated.
    outputs=[str(dest.relative_to(Path.cwd())).replace(os.sep,'/')]
    try:
        r=subprocess.run([ff,'-v','error','-nostdin','-n','-i',str(dest),'-frames:v','1','-vf','scale=480:-2','-q:v','4',str(thumbnail)],capture_output=True,timeout=60,creationflags=FLAGS)
        if r.returncode==0 and thumbnail.is_file() and thumbnail.stat().st_size:
            outputs.append(str(thumbnail.relative_to(Path.cwd())).replace(os.sep,'/'))
        else:thumbnail.unlink(missing_ok=True);log('MP4 verified; optional preview could not be generated.')
    except Exception:thumbnail.unlink(missing_ok=True);log('MP4 verified; optional preview could not be generated.')
    print(json.dumps({'type':'result','ok':True,'outputs':outputs}),flush=True)
if __name__=='__main__':
    try:main()
    except Exception as exc:log(str(exc));sys.exit(1)
