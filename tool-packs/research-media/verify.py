"""Offline functional smoke test: real MCP handshakes, ytFetch CLI, real local frame ZIP."""
import asyncio,json,os,subprocess,sys,tempfile,zipfile
from pathlib import Path
import adapter
from install import verify
verify()
async def check():
    for provider in adapter.SERVERS:
        tools=await asyncio.wait_for(adapter.mcp_call(provider),60)
        print('PASS:',provider,'MCP handshake:',tools,flush=True)
asyncio.run(check())
adapter.run_cli('from ytfetch.main import main;main()',['-h'])
print('PASS: ytFetch CLI',flush=True)
with tempfile.TemporaryDirectory() as d:
    root=Path(d);src=root/'fixture.mp4'
    ff=os.environ.get('AETHI_LOCAL_FFMPEG','ffmpeg')
    subprocess.run([ff,'-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=12:duration=2','-c:v','libx264','-threads','2',str(src)],check=True)
    req={'action':'tool_sample_video_frames','arguments':{'source':'fixture.mp4','interval':'0.2','destination':'frames.zip'}}
    result=subprocess.run([sys.executable,str(Path(adapter.__file__).resolve())],cwd=root,text=True,input=json.dumps(req),capture_output=True,check=True)
    assert json.loads(result.stdout.splitlines()[-1])['ok'],result.stdout
    with zipfile.ZipFile(root/'frames.zip') as z:
        manifest=json.loads(z.read('manifest.json'));assert manifest['frames']
        assert all(z.read(x).startswith((b'\xff\xd8\xff',b'\x89PNG')) for x in manifest['frames'])
        print('PASS: actual frame archive',len(manifest['frames']))
