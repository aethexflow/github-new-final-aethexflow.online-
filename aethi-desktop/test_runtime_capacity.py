"""Regression of removed local limits; no cloud deployment, no real model inference."""
import hashlib
import json
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import Aethi as a
import workflow_engine
import runtime_policy

def main():
    stop=threading.Event()
    assert runtime_policy.get('file_bytes')==0 and runtime_policy.get('archive_bytes')==0
    with tempfile.TemporaryDirectory(prefix='aethi-capacity-') as td:
        root=Path(td); source=root/'source'; source.mkdir()
        item=source/'large.dat'
        with item.open('wb') as f: f.truncate(130*1024*1024)
        other=source/'also-large.dat'
        with other.open('wb') as f: f.truncate(130*1024*1024)
        local=a.LocalExecutor(root,stop,lambda text: None)
        local.execute([{'action':'copy_file','source':'source/large.dat','destination':'copy.dat'}])
        assert (root/'copy.dat').stat().st_size==item.stat().st_size
        assert hashlib.sha256((root/'copy.dat').read_bytes()).digest()==hashlib.sha256(item.read_bytes()).digest()
        result=local.execute([{'action':'zip_folder','source':'source','destination':'large.zip'}, {'action':'extract_zip','source':'large.zip','destination':'expanded'}])
        assert result[0]['files']==2
        assert sum(p.stat().st_size for p in (root/'expanded').iterdir())==260*1024*1024
        (root/'input.json').write_text(json.dumps({'text':'a'*1100000}),encoding='utf-8')
        local.execute([{'action':'format_json','source':'input.json','destination':'formatted.json'}])
        assert json.loads((root/'formatted.json').read_text())==json.loads((root/'input.json').read_text())
        for n in range(240): (root/f'entry{n}').touch()
        assert local.action({'action':'list_files','path':'.'})['count_shown']>200
        plan=[{'action':'file_info','path':'copy.dat'}]*140
        assert len(a.validate_plan(plan))==140
        tools=[{'action':'file_info','fields':['path']}]
        assert len(workflow_engine.validate(plan,tools,a))==140
        assert a.validate_plan([{'action':'convert_video','source':'in.mp4','destination':'out.mp4','height':'2160'}])
    seen=[]
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_POST(self):
            d=json.loads(self.rfile.read(int(self.headers['Content-Length']))); seen.append(d)
            payload=json.dumps({'choices':[{'message':{'content':'x'*40000}}]}).encode()
            self.send_response(200);self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload)
    srv=HTTPServer(('127.0.0.1',0),Handler); thread=threading.Thread(target=srv.serve_forever,daemon=True);thread.start()
    try:
        adapter=a.HubAdapter(srv.server_port,'fixture')
        msgs=[{'role':'user','content':'hello'}]*40
        assert len(adapter.chat(msgs))==40000 and 'max_tokens' not in seen[-1]
        assert len(adapter.chat(msgs,max_tokens=8192))==40000 and seen[-1]['max_tokens']==8192
    finally:
        srv.shutdown();srv.server_close()
    print('PASS: 130 MiB copy/hash, 260 MiB archive round trip, >1 MiB JSON, >200 files, 140-step validation, 2160p validation, 40-message local API + 8192 tokens and unrestricted default (HTTP fixture).')
import unittest
class CapacityTest(unittest.TestCase):
    def test_capacity(self): main()

if __name__=='__main__': main()
