"""Exercise actual desktop workflow execution and a locally registered executable.
Only OS-specific DPAPI/hardware and the human approval UI are replaced in this test."""
import hashlib,json,sys,tempfile,threading,time,shutil,subprocess,re
from pathlib import Path
import Aethi as a
import workflow_engine as w

class Desktop:
    def __init__(self,pack): self.stop=threading.Event();self.ffmpeg=None;self.desktop_target=None;self.approved_target=None;self.pack=pack
    def approve(self,title,details): return True
    def send(self,*args): pass
    def load_settings(self): return {'tool_packs':[self.pack]}
    def desktop_action(self,step): raise AssertionError('Unexpected desktop action')

def main():
    with tempfile.TemporaryDirectory() as d:
        root=Path(d);workspace=root/'workspace';workspace.mkdir()
        origin=sys.argv[1]
        assert re.fullmatch(r'http://127\.0\.0\.1:[0-9]+',origin), 'Local test server only'
        original_origin=a.site_origin
        try: original_origin(origin)
        except ValueError: pass
        else: raise AssertionError('Production must reject non-HTTPS origins')
        a.site_origin=lambda value: origin if value==origin else original_origin(value)
        a.SITE=origin;a.APP=root/'app';a.hardware_hash=lambda:hashlib.sha256(b'workflow-fixture').hexdigest()
        a.save_protected=lambda path,obj: None;a.dpapi=lambda data,protect:data
        video=len(sys.argv)>3 and sys.argv[3]=='video'
        packfolder=Path(__file__).resolve().parents[1]/'tool-packs'/('video-editor' if video else 'multi-tools')
        if video:
            ff=shutil.which('ffmpeg');assert ff,'FFmpeg required'
            subprocess.run([ff,'-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=24:d=2','-c:v','libx264','-threads','2',str(workspace/'source.mp4')],check=True)
        packs=w.extension_protocol.register(packfolder/'tool.json',sys.executable)
        pack=next(x for x in packs if x['action']==('tool_render_video' if video else 'tool_text_stats'));desktop=Desktop(pack);g=a.Gateway()
        try:
            creds=g.enroll(sys.argv[2]);db=a.WorkflowDB(creds['userId']);g.request('POST',a.API+'/aethi/capabilities',{'tools':w.catalog(a,workspace,None,None,[pack])});g.tasks()
            print('READY '+creds['deviceId'],flush=True)
            end=time.monotonic()+20
            while time.monotonic()<end:
                tasks=g.tasks()
                if tasks:
                    assert tasks[0]['task_type']=='workflow-v1'
                    w.execute(desktop,g,db,workspace,tasks[0],a)
                    if video:
                        assert (workspace/'render.mp4').is_file() and (workspace/'render.preview.jpg').is_file()
                        probe=json.loads(subprocess.check_output([shutil.which('ffprobe'),'-v','error','-show_streams','-show_format','-of','json',str(workspace/'render.mp4')],text=True));assert 1.4<float(probe['format']['duration'])<1.9
                        assert any(x['codec_type']=='video' for x in probe['streams'])
                    else:
                        assert (workspace/'project'/'notes.txt').read_text()=='Aethi dynamic workflow'
                        assert json.loads((workspace/'project'/'stats.json').read_text())['words']==3
                        assert (workspace/'project.zip').is_file()
                        actual=subprocess.check_output([sys.executable,str(workspace/'project'/'main.py')],text=True);assert actual.strip()=='AethexFlow generated source'
                    print('WORKFLOW_OUTPUT_VERIFIED',flush=True);break
                time.sleep(.2)
            else: raise RuntimeError('No task')
        finally: g.close()

if __name__ == "__main__": main()
