"""Linux integration test: the real Gateway/HubAdapter with a deterministic model HTTP fixture.
Windows DPAPI and MachineGuid are substituted only inside this test; never in production."""
import hashlib, json, sys, tempfile, threading, time, re, shutil
from pathlib import Path
from http.server import BaseHTTPRequestHandler, HTTPServer
import Aethi as a

class ModelFixture(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        assert self.path=='/v1/chat/completions'
        data=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert data['model']=='test-model' and data['stream'] is False
        reply=json.dumps({'choices':[{'message':{'content':'Local model received: '+data['messages'][-1]['content']}}]}).encode()
        self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(reply)));self.end_headers();self.wfile.write(reply)

class Journal:
    def __init__(self): self.rows=[]
    def record(self,*args): self.rows.append(args)
    def state(self,tid): return None

class HeadlessDesktop:
    def approve(self,title,details): return True # test-only approved user
    def send(self,*args): pass

def main():
    origin=sys.argv[1]
    assert re.fullmatch(r'http://127\.0\.0\.1:[0-9]+',origin), 'Local test server only'
    original_origin=a.site_origin
    try: original_origin(origin)
    except ValueError: pass
    else: raise AssertionError('Production must reject non-HTTPS origins')
    a.site_origin=lambda value: origin if value==origin else original_origin(value)
    a.SITE=origin
    temp=tempfile.TemporaryDirectory(prefix='aethi-connect-')
    a.APP=Path(temp.name)

    a.hardware_hash=lambda:hashlib.sha256(b'integration-fixture').hexdigest()
    a.save_protected=lambda path,obj: None # no credential file in test
    model=HTTPServer(('127.0.0.1',0),ModelFixture);threading.Thread(target=model.serve_forever,daemon=True).start()
    gateway=a.Gateway()
    try:
        creds=gateway.enroll(sys.argv[2])
        assert gateway.status()['verified'] is True
        gateway.tasks()
        print('READY '+creds['deviceId'],flush=True)
        # Resolve the actual desktop class while avoiding GUI construction.
        cls=next(c for c in vars(a).values() if isinstance(c,type) and 'process_local_chat' in c.__dict__)
        desk=HeadlessDesktop();desk.stop=threading.Event();desk.hub=a.HubAdapter(model.server_port,'test-model')
        desk.process_local_chat=cls.process_local_chat.__get__(desk)
        deadline=time.monotonic()+15
        while time.monotonic()<deadline:
            tasks=gateway.tasks()
            if tasks:
                cls.process(desk,gateway,Journal(),None,tasks[0]);return
            time.sleep(.2)
        raise RuntimeError('No device task received')
    finally:
        gateway.close();model.shutdown();model.server_close();temp.cleanup()

if __name__=='__main__': main()
