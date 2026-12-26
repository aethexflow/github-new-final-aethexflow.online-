"""Local integration check using installed FFmpeg and FFprobe (no download)."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from timestamps import search_tools

ff,fp=search_tools(None)
entry=Path(__file__).with_name('adapter.py').resolve()
with tempfile.TemporaryDirectory(prefix='aethi-editor-test-') as tmp:
    root=Path(tmp)
    subprocess.run([ff,'-v','error','-nostdin','-f','lavfi','-i','testsrc2=s=320x180:r=24:d=2','-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-threads','2','-c:a','aac','-shortest',str(root/'source.mp4')],check=True,timeout=60)
    project={'ratio':'16:9','height':180,'fps':24,'clips':[{'source':'source.mp4','in':0,'out':0.75},{'source':'source.mp4','in':0.75,'out':1.75}],'audio':[{'source':'source.mp4','in':0,'out':1.5,'volume':0.15,'start':0}],'titles':[{'text':'Aethi render check','start':0,'end':1.5}]}
    req={'action':'tool_render_video','arguments':{'project':json.dumps(project),'destination':'merged.mp4'}}
    result=subprocess.run([sys.executable,str(entry)],cwd=root,input=json.dumps(req),text=True,capture_output=True,timeout=180,check=True)
    lines=[json.loads(s) for s in result.stdout.splitlines()]
    assert lines[-1]['ok'],lines
    assert lines[-1]['outputs']==['merged.mp4','merged.preview.jpg'],lines
    meta=json.loads(subprocess.check_output([fp,'-v','error','-show_format','-show_streams','-of','json',str(root/'merged.mp4')],text=True))
    duration=float(meta['format']['duration'])
    assert abs(duration-1.75)<0.3,duration
    assert {'audio','video'}<={s['codec_type'] for s in meta['streams']}
    assert (root/'merged.preview.jpg').read_bytes().startswith(b'\xff\xd8\xff')
    print(f'PASS: real merged MP4 ({duration:.3f}s), audio/title render, JPEG preview')
