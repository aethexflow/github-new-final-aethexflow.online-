"""Local Aethi adapter for the five supplied distributions, no Worker Python or provider lock."""
from __future__ import annotations
import asyncio, ipaddress, json, math, os, shutil, subprocess, sys, tempfile, zipfile
from pathlib import Path
from urllib.parse import urlsplit

SERVERS={
    'ddgs':('from ddgs_mcp_server.main import main;main()','search_text'),
    'universal':('from universal_vibet_search_mcp.server import main;main()','web_search'),
    'zero':('from zero_api_key_web_search.mcp_server import run;run()','search_web'),
}
ROOT=Path.cwd().resolve()
def log(message):
    print(json.dumps({'type':'log','text':str(message)},ensure_ascii=True),flush=True)
def relative(value,exists=True):
    if not isinstance(value,str) or not value:raise ValueError('Expected relative workspace path')
    p=Path(value)
    if p.is_absolute() or p.drive or any(x=='..' or ':' in x for x in p.parts):raise ValueError('Use relative workspace path')
    cur=ROOT
    for x in p.parts:
        cur=cur/x
        if cur.is_symlink() or (hasattr(cur,'is_junction') and cur.is_junction()):raise ValueError('Linked paths are not supported')
    out=cur.resolve(strict=exists)
    if out==ROOT or not out.is_relative_to(ROOT):raise ValueError('Outside approved workspace')
    return out
def destination(value,suffix):
    out=relative(value,False)
    if out.suffix.lower()!=suffix or out.exists():raise ValueError('Specify a new '+suffix+' destination')
    out.parent.mkdir(parents=True,exist_ok=True)
    return out
def publish(src,out):
    if not src.is_file() or not src.stat().st_size:raise ValueError('Tool produced no output')
    with src.open('rb') as source,out.open('xb') as target:
        try:shutil.copyfileobj(source,target)
        except BaseException:
            target.close();out.unlink(missing_ok=True);raise
def write_json(out,value):
    with tempfile.TemporaryDirectory(dir=out.parent) as d:
        src=Path(d)/'result.json';src.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8');publish(src,out)
def public_url(value):
    parsed=urlsplit(value)
    if parsed.scheme!='https' or not parsed.hostname or parsed.username or parsed.password or parsed.port not in (None,443):raise ValueError('Only public HTTPS video URLs supported')
    host=parsed.hostname.lower().rstrip('.')
    if '.' not in host or host.endswith(('.local','.internal','.localhost')):raise ValueError('Public host required')
    try:addr=ipaddress.ip_address(host)
    except ValueError:pass
    else:
        if not addr.is_global:raise ValueError('Public host required')
    return value
async def mcp_call(provider,query=None,maximum=10):
    from mcp import ClientSession,StdioServerParameters
    from mcp.client.stdio import stdio_client
    code,tool=SERVERS[provider]
    parameters=StdioServerParameters(command=sys.executable,args=['-B','-c',code],env={**os.environ,'PYTHONUNBUFFERED':'1'})
    async with stdio_client(parameters) as (read,write):
        async with ClientSession(read,write) as session:
            await session.initialize()
            tools=(await session.list_tools()).tools
            if not any(t.name==tool for t in tools):raise RuntimeError('Expected tool not advertised: '+tool)
            if query is None:return [t.name for t in tools]
            args={'query':query}
            if provider=='ddgs':args.update(max_results=maximum,fetch_full_content=False)
            elif provider=='universal':args.update(max_results=maximum)
            else:args.update(type='text')
            result=await session.call_tool(tool,args)
            if result.isError:raise RuntimeError('MCP search failed: '+str(result.content))
            packet=result.model_dump(mode='json')
            for item in packet.get('content',[]):
                if item.get('type')=='text':
                    try:value=json.loads(item.get('text',''))
                    except (ValueError,TypeError):continue
                    if isinstance(value,dict) and (value.get('status')=='error' or value.get('error')):raise RuntimeError('Search service reported an error: '+str(value.get('error')))
            return {'provider':provider,'query':query,'requested_results':maximum,'response':packet}
def run_cli(code,args):
    env=os.environ.copy();env.pop('YTFETCH_UPDATE',None)
    result=subprocess.run([sys.executable,'-B','-c',code,*args],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,errors='replace')
    if result.returncode:raise RuntimeError('Local tool exit '+str(result.returncode)+': '+result.stdout[-2000:])
def metadata(url,out):
    with tempfile.TemporaryDirectory(dir=out.parent) as d:
        path=Path(d)
        run_cli('from ytfetch.main import main;main()',['--ignore-config','--no-playlist','--skip-download','--write-info-json','-o',str(path/'video.%(ext)s'),'--',public_url(url)])
        files=list(path.glob('*.info.json'))
        if len(files)!=1:raise RuntimeError('No single verified metadata result')
        data=json.loads(files[0].read_text(encoding='utf-8'))
        # Return only descriptive metadata; do not forward signed URLs, cookies or headers.
        desc={k:data.get(k) for k in ('id','title','description','duration','channel','uploader','webpage_url','width','height','fps','license','upload_date')}
        if not desc['title']:raise RuntimeError('Metadata has no title')
        write_json(out,desc)
def fetch_owned(url,authorization,out):
    if authorization!='authorized':raise ValueError('Confirm rights to the source video before fetching')
    with tempfile.TemporaryDirectory(dir=out.parent) as d:
        stage=Path(d)
        ff=os.environ.get('AETHI_LOCAL_FFMPEG') or shutil.which('ffmpeg')
        if not ff:raise RuntimeError('FFmpeg is required for MP4 export')
        fp=Path(ff).with_name('ffprobe.exe' if os.name=='nt' else 'ffprobe')
        if not fp.is_file():raise RuntimeError('FFprobe is required for verification')
        run_cli('from ytfetch.main import main;main()',['--ignore-config','--no-playlist','--no-mtime','--format','bv[ext=mp4]/bv','--ffmpeg-location',str(Path(ff).parent),'--recode-video','mp4','-o',str(stage/'video.%(ext)s'),'--',public_url(url)])
        video=stage/'video.mp4'
        if not video.is_file():raise RuntimeError('No MP4 was produced')
        report=json.loads(subprocess.check_output([str(fp),'-v','error','-show_streams','-show_format','-of','json',str(video)],text=True))
        streams=report.get('streams',[])
        if not any(x.get('codec_type')=='video' for x in streams) or any(x.get('codec_type')=='audio' for x in streams) or float(report['format']['duration'])<=0:raise RuntimeError('Output verification failed: expected silent video')
        publish(video,out)
def sample(source,interval,out):
    if not source.is_file() or source.suffix.lower() not in ('.mp4','.mov','.mkv','.webm','.avi','.m4v','.mpg','.mpeg','.ts','.wmv','.flv'):raise ValueError('Choose a local video file')
    if not math.isfinite(interval) or interval<=0:raise ValueError('Positive sampling interval required')
    with tempfile.TemporaryDirectory(dir=out.parent) as d:
        stage=Path(d);frames=stage/'frames';frames.mkdir()
        run_cli('from video_sampler.__main__ import main_loop;main_loop()',['hash',str(source),str(frames),'--min-frame-interval-sec',str(interval),'--no-keyframes-only','--threshold','0','--no-stats'])
        images=sorted(x for x in frames.rglob('*') if x.is_file() and x.suffix.lower() in ('.jpg','.jpeg','.png'))
        if not images:raise RuntimeError('Sampler returned no frames')
        archive=stage/'frames.zip'
        with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED) as z:
            for x in images:z.write(x,'frames/'+x.relative_to(frames).as_posix())
            z.writestr('manifest.json',json.dumps({'source':source.relative_to(ROOT).as_posix(),'interval_seconds':interval,'frames':['frames/'+x.relative_to(frames).as_posix() for x in images]},indent=2))
        publish(archive,out)
def main():
    req=json.load(sys.stdin);a=req['arguments'];action=req['action']
    if action=='tool_web_search':
        out=destination(a['destination'],'.json');provider=a['provider'];n=int(a['max_results'])
        if provider not in SERVERS or n<1 or not a['query'].strip():raise ValueError('Choose provider, query and positive result count')
        write_json(out,asyncio.run(mcp_call(provider,a['query'],n)))
    elif action=='tool_video_metadata':
        out=destination(a['destination'],'.json');metadata(a['url'],out)
    elif action=='tool_fetch_owned_video':
        out=destination(a['destination'],'.mp4');fetch_owned(a['url'],a['authorization'],out)
    elif action=='tool_sample_video_frames':
        out=destination(a['destination'],'.zip');sample(relative(a['source']),float(a['interval']),out)
    else:raise ValueError('Unknown action')
    print(json.dumps({'type':'result','ok':True,'outputs':[out.relative_to(ROOT).as_posix()]}),flush=True)
if __name__=='__main__':
    try:main()
    except Exception as exc:log(str(exc));sys.exit(1)
