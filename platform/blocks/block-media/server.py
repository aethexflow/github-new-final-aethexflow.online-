"""Private FFmpeg process. No internet, arbitrary commands, or permanent storage."""
import json, math, os, subprocess, tempfile, threading, shutil
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs
from timeline import render as render_timeline
CAP = 20 * 1024 * 1024
OUTPUT_CAP = 32 * 1024 * 1024
LOCK = threading.BoundedSemaphore(1)
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass # do not record filenames, URLs or payloads
    def fail(self, code, message):
        data = json.dumps({"ok":False,"error":message}).encode()
        self.send_response(code)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.path != "/health": return self.fail(404,"Not found")
        self.send_response(200); self.send_header("Content-Length","0"); self.end_headers()
    def do_POST(self):
        u=urlsplit(self.path)
        if u.path!="/process" or self.headers.get("X-AFX-Internal")!="media-v1":
            return self.fail(403,"Internal service only")
        if not LOCK.acquire(blocking=False): return self.fail(429,"Media processor busy")
        try:
            self.connection.settimeout(60)
            try: size=int(self.headers.get("Content-Length","0"))
            except ValueError: return self.fail(400,"Invalid upload")
            if not 0<size<=CAP: return self.fail(413,"Upload must be 1 byte to 20 MB")
            q=parse_qs(u.query); op=q.get("operation",[""])[0]
            if op not in {"trim","mp4","mp3","timeline"}: return self.fail(400,"Unsupported operation")
            try:
                start=float(q.get("start",["0"])[0]); duration=float(q.get("duration",["120"])[0])
                if not math.isfinite(start) or not math.isfinite(duration) or not 0<=start<=86400 or not .1<=duration<=120: raise ValueError()
            except ValueError: return self.fail(400,"Invalid time range")
            with tempfile.TemporaryDirectory(prefix="afx-") as d:
                source=os.path.join(d,"source")
                target=os.path.join(d,"output."+("mp3" if op=="mp3" else "mp4"))
                with open(source,"wb") as f:
                    remaining=size
                    while remaining:
                        chunk=self.rfile.read(min(65536,remaining))
                        if not chunk: return self.fail(400,"Incomplete upload")
                        f.write(chunk); remaining-=len(chunk)
                if op=="timeline":
                    try: target=render_timeline(source,d,self.demuxer,OUTPUT_CAP)
                    except (ValueError,subprocess.CalledProcessError,KeyError,TypeError):return self.fail(422,"Invalid timeline, unsupported media or rendering failure")
                    self.send_response(200);self.send_header("Content-Type","video/mp4");self.send_header("Content-Length",str(os.path.getsize(target)));self.send_header("Cache-Control","no-store");self.end_headers()
                    with open(target,"rb") as f:shutil.copyfileobj(f,self.wfile,65536)
                    return
                # Probe a fixed local file. Disable networking and playlist/concat protocols.
                probe=subprocess.run(["ffprobe","-v","error","-protocol_whitelist","file,pipe","-f",self.demuxer(source),"-show_entries","format=duration:stream=codec_type,width,height","-of","json",source],capture_output=True,timeout=15)
                if probe.returncode: return self.fail(422,"Unsupported or damaged media")
                info=json.loads(probe.stdout)
                length=float(info.get("format",{}).get("duration",0))
                if not math.isfinite(length) or length<=0: return self.fail(422,"Unknown media duration")
                if op!="trim" and length>120: return self.fail(422,"Use a clip of 120 seconds or shorter")
                if op=="trim" and start>=length: return self.fail(422,"Start exceeds media duration")
                streams=info.get("streams",[])
                if any(s.get("width",0)>4096 or s.get("height",0)>4096 for s in streams): return self.fail(422,"Resolution exceeds processing limit")
                if not any(s.get("codec_type")==("audio" if op=="mp3" else "video") for s in streams): return self.fail(422,"Required media track is missing")
                args=["ffmpeg","-nostdin","-hide_banner","-loglevel","error","-threads","2","-protocol_whitelist","file,pipe","-f",self.demuxer(source)]
                if op=="trim":args+=["-ss",str(start)]
                args+=["-i",source,"-t",str(duration if op=="trim" else min(length,120)),"-map_metadata","-1","-map_chapters","-1"]
                if op=="mp3":args+=["-map","0:a:0","-vn","-c:a","libmp3lame","-b:a","128k"]
                else:args+=["-map","0:v:0","-map","0:a:0?","-vf","scale='min(1280,iw)':-2,setsar=1","-c:v","libx264","-preset","veryfast","-crf","25","-pix_fmt","yuv420p","-c:a","aac","-b:a","128k","-threads","2","-movflags","+faststart"]
                args+=["-fs",str(OUTPUT_CAP),"-y",target]
                p=subprocess.run(args,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=150)
                if p.returncode or not os.path.isfile(target) or not 0<os.path.getsize(target)<OUTPUT_CAP:
                    return self.fail(422,"Media processing failed or output exceeded limit")
                self.send_response(200)
                self.send_header("Content-Type","audio/mpeg" if op=="mp3" else "video/mp4")
                self.send_header("Content-Length",str(os.path.getsize(target)))
                self.send_header("Cache-Control","no-store")
                self.send_header("X-Content-Type-Options","nosniff")
                self.end_headers()
                with open(target,"rb") as f: shutil.copyfileobj(f,self.wfile,65536)
        except (subprocess.TimeoutExpired,TimeoutError): self.fail(504,"Media processing timed out")
        except (ValueError,KeyError,TypeError): self.fail(422,"Unsupported media")
        except (BrokenPipeError,ConnectionResetError): pass
        except Exception: self.fail(500,"Media processing unavailable")
        finally: LOCK.release()
    @staticmethod
    def demuxer(path):
        with open(path,"rb") as f: b=f.read(32)
        if b[4:8]==b"ftyp": return "mov"
        if b[:4]==b"\x1a\x45\xdf\xa3": return "matroska"
        if b[:4]==b"RIFF" and b[8:12]==b"WAVE": return "wav"
        if b[:4]==b"RIFF" and b[8:12]==b"AVI ": return "avi"
        if b[:4]==b"OggS": return "ogg"
        if b[:4]==b"fLaC": return "flac"
        if b[:3]==b"ID3" or len(b)>2 and b[0]==255 and b[1]&224==224: return "mp3"
        raise ValueError("Unsupported container")
ThreadingHTTPServer(("0.0.0.0",8080),Handler).serve_forever()
