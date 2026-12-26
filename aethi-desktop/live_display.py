"""Optional account-scoped task console and selected foreground-window previews."""
from __future__ import annotations
import base64, collections, io, re, threading, time

# Best-effort obvious credential redaction; users explicitly approve console sharing.
SENSITIVE=re.compile(r'(?i)(?:password|passphrase|client[_ -]?secret|owner[_ -]?token|authorization|private[_ -]?key|api[_ -]?key|access[_ -]?token|AF_LICENSE_KEY|CLOUDFLARE_API_TOKEN|sk-[A-Za-z0-9_-]{16,}|afxdev_[0-9a-f]{64}|gh[pousr]_[A-Za-z0-9]{20,}|AF-[A-Fa-f0-9]{64}|bearer\s+\S+)')

def safe_line(value):
    text=str(value).replace('\x00','').strip()
    if SENSITIVE.search(text):return '[Sensitive-looking console line withheld]'
    return text[:1500]

class StopSignal:
    def __init__(self,external):self.external=external;self.remote=threading.Event()
    def is_set(self):return self.external.is_set() or self.remote.is_set()
    def wait(self,seconds):
        end=time.monotonic()+max(0,seconds)
        while not self.is_set() and time.monotonic()<end:self.remote.wait(min(.1,max(0,end-time.monotonic())))
        return self.is_set()

class LiveDisplay:
    def __init__(self,app,g,core,task):
        self.app=app;self.core=core;self.task=task;self.creds=dict(g.creds);self.stop=StopSignal(app.stop)
        self.closed=threading.Event();self.wake=threading.Event();self.lock=threading.Lock();self.lines=collections.deque(maxlen=120);self.seq=0;self.step=0;self.share=False;self.target=None
        self.thread=threading.Thread(target=self.loop,daemon=True);self.thread.start()
    def consent(self,console,target):
        with self.lock:self.share=console;self.target=target
        self.wake.set()
    def set_step(self,step):
        with self.lock:self.step=step
        self.wake.set()
    def log(self,text):
        self.app.send('log',str(text))
        with self.lock:
            if self.share:
                for line in str(text).splitlines()[:100]:
                    value=safe_line(line)
                    if value:self.lines.append(time.strftime('%H:%M:%S')+'  '+value)
    def console_text(self):
        with self.lock:
            if not self.share:return ''
            data='\n'.join(self.lines).encode('utf-8')[-12000:]
        return data.decode('utf-8','ignore')
    def frame(self,target):
        if not target or self.closed.is_set() or self.stop.is_set():return None
        try:
            from PIL import ImageGrab
            scope=self.core.same_scope(target)
            if not scope:return None
            im=ImageGrab.grab(bbox=scope[2],all_screens=True).convert('RGB');im.thumbnail((850,600))
            if not self.core.same_scope(target) or self.closed.is_set() or self.stop.is_set():return None
            for quality in (65,45,28):
                buf=io.BytesIO();im.save(buf,format='JPEG',quality=quality);data=buf.getvalue()
                if len(data)<=65000:return base64.b64encode(data).decode('ascii')
        except Exception:pass
        return None
    def loop(self):
        relay=self.core.Gateway(self.creds); reported_error=False
        try:
            while True:
                with self.lock:step=self.step;target=self.target;self.seq+=1;seq=self.seq
                frame=self.frame(target)
                try:
                    reply=relay.request('POST',self.core.API+'/aethi/workflows/telemetry',{'taskId':self.task,'seq':seq,'step':step,'consoleText':self.console_text(),'frame':frame})
                    if reply.get('stopRequested') is True:self.stop.remote.set()
                    reported_error=False
                except Exception:
                    if not reported_error and not self.closed.is_set():self.app.send('log','Live display/remote stop relay temporarily unavailable. Local Stop still works.');reported_error=True
                if self.closed.is_set():break
                self.wake.wait(3);self.wake.clear()
        finally:relay.close()
    def finish(self):
        # A final snapshot is sent by the relay; no screenshot is sent after close.
        with self.lock:self.target=None;self.step=0
        self.closed.set();self.wake.set();self.thread.join(timeout=4)
