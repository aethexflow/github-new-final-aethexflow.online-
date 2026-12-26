"""AethexFlow editor: project validation, FFmpeg export and model-independent commands."""
from __future__ import annotations
import copy, json, math, os, re, shutil, subprocess, tempfile, threading, uuid
from pathlib import Path
from timestamps import FLAGS, Cancelled, find_tool, parse_messages, filename, unique_path, seconds, stamp

IMAGE={".jpg",".jpeg",".png",".webp",".bmp",".tiff",".tif"}
RATIOS={"16:9":(16,9),"9:16":(9,16),"1:1":(1,1),"4:5":(4,5),"21:9":(21,9)}
def number(v,name,low=0,high=float("inf")):
    try: v=float(v)
    except (ValueError,TypeError): raise ValueError(f"Invalid {name}")
    if not math.isfinite(v) or not low<=v<=high: raise ValueError(f"Invalid {name}: {v}")
    return v

def media_info(path,fp):
    p=Path(path).expanduser().resolve(strict=True)
    if not p.is_file(): raise ValueError("Choose a media file")
    r=subprocess.run([fp,"-v","error","-show_streams","-show_format","-of","json",str(p)],capture_output=True,text=True,timeout=90,creationflags=FLAGS)
    if r.returncode: raise ValueError(r.stderr[-1500:] or "Media cannot be read")
    x=json.loads(r.stdout); streams=x.get("streams",[])
    v=next((s for s in streams if s.get("codec_type")=="video" and not s.get("disposition",{}).get("attached_pic")),None)
    a=next((s for s in streams if s.get("codec_type")=="audio"),None)
    kind="image" if v and p.suffix.lower() in IMAGE else "video" if v else "audio" if a else ""
    if not kind: raise ValueError("No supported video, image or audio stream")
    duration=0
    for value in [(v or {}).get("duration"),(a or {}).get("duration"),x.get("format",{}).get("duration")]:
        try:
            f=float(value)
            if f>0 and math.isfinite(f): duration=f;break
        except (ValueError,TypeError): pass
    if kind=="image":duration=5
    if not duration:raise ValueError("Could not determine media length")
    w,h=(int(v["width"]),int(v["height"])) if v else (0,0)
    if v:
        rotation=next((s.get("rotation",0) for s in v.get("side_data_list",[]) if "rotation" in s),0)
        if abs(int(rotation))%180==90:w,h=h,w
    return {"id":uuid.uuid4().hex,"path":str(p),"name":p.name,"kind":kind,"duration":duration,"width":w,"height":h,"audio":bool(a),"video_index":v["index"] if v else None,"audio_index":a["index"] if a else None}

def clip_duration(c):return (c["out"]-c["in"])/c["speed"]
def total(p):return sum(clip_duration(c) for c in p["clips"])
def dimensions(ratio,height):
    a,b=RATIOS[ratio]
    # resolution refers to short edge for portrait; horizontal video uses height
    h=int(height if a>=b else height*b/a)
    w=int(height*a/b if a>=b else height)
    return max(2,w//2*2),max(2,h//2*2)
def fresh_clip(asset,begin=0,end=None):
    return {"id":uuid.uuid4().hex,"asset":asset["id"],"in":begin,"out":asset["duration"] if end is None else end,"speed":1,"volume":1,"fit":"contain","brightness":0,"contrast":1,"saturation":1,"fadein":0,"fadeout":0}
def validate(p,assets):
    if not isinstance(p,dict):raise ValueError("Invalid project")
    p=copy.deepcopy(p);p["name"]=str(p.get("name","Untitled"))[:180];p["ratio"]=p.get("ratio","16:9")
    if p["ratio"] not in RATIOS:raise ValueError("Unsupported aspect ratio")
    p["height"]=int(number(p.get("height",720),"resolution",144,4320))
    p["fps"]=int(number(p.get("fps",30),"frame rate",1,120))
    p["clips"]=p.get("clips",[]);p["audio"]=p.get("audio",[]);p["titles"]=p.get("titles",[])
    for c in p["clips"]:
        a=assets.get(c.get("asset"))
        if not a or a["kind"]=="audio":raise ValueError("Video/image source missing")
        c["in"]=number(c.get("in",0),"clip in",0,a["duration"]+.03 if a["kind"]!="image" else float("inf"))
        c["out"]=number(c.get("out",a["duration"]),"clip out",0,a["duration"]+.03 if a["kind"]!="image" else float("inf"))
        if c["out"]<=c["in"]:raise ValueError("Clip out must follow in")
        c["speed"]=number(c.get("speed",1),"speed",.05,20)
        if clip_duration(c)<1/p["fps"]:raise ValueError("Clip is shorter than one output frame")
        c["volume"]=number(c.get("volume",1),"volume",0,8);c["fit"]=c.get("fit","contain")
        if c["fit"] not in ("contain","cover"):raise ValueError("Invalid fit")
        for key,default,lo,hi in [("brightness",0,-1,1),("contrast",1,0,3),("saturation",1,0,3),("fadein",0,0,clip_duration(c)),("fadeout",0,0,clip_duration(c))]:
            c[key]=number(c.get(key,default),key,lo,hi)
    for a in p["audio"]:
        src=assets.get(a.get("asset"))
        if not src or not src["audio"]:raise ValueError("Audio source missing")
        a["start"]=number(a.get("start",0),"audio timeline start")
        a["in"]=number(a.get("in",0),"audio in",0,src["duration"])
        a["out"]=number(a.get("out",src["duration"]),"audio out",a["in"],src["duration"]+.025)
        if a["out"]<=a["in"]:raise ValueError("Empty audio clip")
        a["volume"]=number(a.get("volume",1),"audio volume",0,8)
        a["fadein"]=number(a.get("fadein",0),"audio fade in",0,a["out"]-a["in"])
        a["fadeout"]=number(a.get("fadeout",0),"audio fade out",0,a["out"]-a["in"])
    for t in p["titles"]:
        t["start"]=number(t.get("start",0),"title start");t["end"]=number(t.get("end"),"title end",t["start"])
        if t["end"]<=t["start"]:raise ValueError("Empty title")
        t["text"]=str(t.get("text",""));t["size"]=number(t.get("size",5),"title size (% of height)",1,30)
        t["position"]=t.get("position","bottom")
        if t["position"] not in ("top","center","bottom"):raise ValueError("Invalid title position")
        t["color"]=str(t.get("color","#ffffff"))
        if not re.fullmatch("#[0-9a-fA-F]{6}",t["color"]):raise ValueError("Invalid title color")
    return p

def atempo(speed):
    vals=[]
    while speed>2:vals.append(2);speed/=2
    while speed<.5:vals.append(.5);speed/=.5
    vals.append(speed)
    return ",".join(f"atempo={x:.7f}" for x in vals)

def run_ff(args,cancel,progress,duration,cwd=None):
    if cancel.is_set():raise Cancelled()
    with tempfile.TemporaryFile() as err:
        proc=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=err,creationflags=FLAGS,cwd=cwd)
        done=threading.Event()
        def watcher():
            while not done.wait(.1):
                if cancel.is_set():
                    try:proc.terminate()
                    except OSError:pass
                    return
        threading.Thread(target=watcher,daemon=True).start()
        try:
            for line in proc.stdout:
                if line.startswith(b"out_time_us="):
                    try:progress(max(0,min(.995,float(line.split(b"=",1)[1])/1e6/max(duration,.001))))
                    except (ValueError,TypeError):pass
            rc=proc.wait()
        finally:
            done.set()
            if proc.poll() is None:proc.kill();proc.wait()
            proc.stdout.close()
        if cancel.is_set():raise Cancelled()
        if rc:err.seek(0);raise RuntimeError(err.read().decode("utf-8","replace")[-4000:] or "FFmpeg failed")
        progress(1)

def prefix(ff):return [ff,"-hide_banner","-nostdin","-y","-loglevel","error","-filter_complex_threads","1","-progress","pipe:1","-nostats"]
def fade_audio(fi,fo,d):
    return (f",afade=t=in:st=0:d={fi}" if fi else "")+(f",afade=t=out:st={max(0,d-fo)}:d={fo}" if fo else "")
def fade_video(fi,fo,d):
    return (f",fade=t=in:st=0:d={fi}" if fi else "")+(f",fade=t=out:st={max(0,d-fo)}:d={fo}" if fo else "")
def ass_time(v):
    x=round(v*100);h,x=divmod(x,360000);m,x=divmod(x,6000);s,x=divmod(x,100)
    return f"{h}:{m:02}:{s:02}.{x:02}"
def make_ass(titles,w,h,path,duration):
    s=f"""[Script Info]
ScriptType: v4.00+
PlayResX: {w}
PlayResY: {h}
WrapStyle: 0
ScaledBorderAndShadow: yes
[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Default,Arial,{max(10,h//20)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,2,1,2,20,20,{h//18},1
[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
"""
    for i,t in enumerate(titles):
        if t["start"]>=duration:continue
        col=t["color"][1:]; bgr=col[4:]+col[2:4]+col[:2]
        alignment={"top":8,"center":5,"bottom":2}[t["position"]]
        safe=t["text"].replace("\\","＼").replace("{","｛").replace("}","｝").replace("\r","").replace("\n",r"\N")
        tag=r"{\an"+str(alignment)+r"\fs"+str(max(1,round(h*t["size"]/100)))+r"\c&H"+bgr+"&}"
        s+=f"Dialogue: {i},{ass_time(t['start'])},{ass_time(min(t['end'],duration))},Default,,0,0,0,,{tag}{safe}\n"
    path.write_text(s,encoding="utf-8")

def render(project,assets,out,ff,fp,cancel,report,preview=False):
    p=validate(project,assets);d=total(p)
    if not p["clips"]:raise ValueError("Add at least one video/image to the timeline")
    w,h=dimensions(p["ratio"],p["height"]);fps=p["fps"]
    out=Path(out).resolve();out.parent.mkdir(parents=True,exist_ok=True)
    if out.exists():raise FileExistsError(out)
    tempout=out.parent/("."+out.stem+"."+uuid.uuid4().hex+".partial.mp4")
    try:
        with tempfile.TemporaryDirectory(prefix="aethex-render-") as td:
            root=Path(td);completed=0.;segments=[]
            for i,c in enumerate(p["clips"]):
                a=assets[c["asset"]];cd=clip_duration(c);srcdur=c["out"]-c["in"];seg=root/f"segment_{i:06}.mkv";segments.append(seg)
                args=prefix(ff)
                if a["kind"]=="image":args+=["-loop","1","-framerate",str(fps),"-i",a["path"]]
                else:args+=["-ss",str(c["in"]),"-t",str(srcdur),"-i",a["path"]]
                if not a["audio"] or a["kind"]=="image":args+=["-f","lavfi","-i","anullsrc=r=48000:cl=stereo"]
                if c["fit"]=="cover":fit=f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}"
                else:fit=f"scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black"
                video=f"[0:{a['video_index']}]setpts=(PTS-STARTPTS)/{c['speed']},fps={fps},{fit},setsar=1,eq=brightness={c['brightness']}:contrast={c['contrast']}:saturation={c['saturation']},format=yuv420p"+fade_video(c["fadein"],c["fadeout"],cd)+f",tpad=stop_mode=clone:stop_duration={1/fps},trim=duration={cd}[v]"
                if a["audio"] and a["kind"]!="image":
                    audio=f"[0:{a['audio_index']}]asetpts=PTS-STARTPTS,{atempo(c['speed'])},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume={c['volume']},apad,atrim=duration={cd}"+fade_audio(c["fadein"],c["fadeout"],cd)+"[a]"
                else:audio=f"[1:a]atrim=duration={cd}[a]"
                args+=["-filter_complex",video+";"+audio,"-map","[v]","-map","[a]","-t",str(cd),"-c:v","libx264","-preset","ultrafast" if preview else "veryfast","-crf","25" if preview else "17","-c:a","pcm_s16le","-threads","2",str(seg)]
                report("stage",f"Rendering clip {i+1}/{len(p['clips'])}")
                run_ff(args,cancel,lambda x:report("progress",.78*(completed+cd*x)/d),cd);completed+=cd
            listing=root/"concat.txt"
            listing.write_text("".join(f"file '{f.name}'\n" for f in segments),encoding="utf-8")
            args=prefix(ff)+["-f","concat","-safe","0","-i",str(listing)]
            tracks=[a for a in p["audio"] if a["start"]<d]
            for a in tracks:args+=["-ss",str(a["in"]),"-t",str(a["out"]-a["in"]),"-i",assets[a["asset"]]["path"]]
            graph=[];vmap="0:v:0";amap="0:a:0"
            if p["titles"]:
                make_ass(p["titles"],w,h,root/"titles.ass",d)
                # Run in render work directory; relative ASS filename avoids Windows filter escaping.
                graph.append("[0:v]ass=filename=titles.ass[v]");vmap="[v]"
            if tracks:
                inputs=["[0:a]"]
                for i,a in enumerate(tracks,1):
                    span=min(a["out"]-a["in"],d-a["start"]);src=assets[a["asset"]]
                    graph.append(f"[{i}:{src['audio_index']}]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume={a['volume']},atrim=duration={span}"+fade_audio(min(a["fadein"],span),min(a["fadeout"],span),span)+f",adelay={round(a['start']*1000)}:all=1[a{i}]")
                    inputs.append(f"[a{i}]")
                graph.append("".join(inputs)+f"amix=inputs={len(inputs)}:duration=first:normalize=0,alimiter=limit=0.98[a]");amap="[a]"
            if graph:args+=["-filter_complex",";".join(graph)]
            args+=["-map",vmap,"-map",amap,"-t",str(d)]
            if p["titles"]:args+=["-c:v","libx264","-preset","veryfast","-crf","25" if preview else "19","-threads","2"]
            else:args+=["-c:v","copy"]
            args+=["-c:a","aac","-b:a","192k","-ar","48000","-movflags","+faststart",str(tempout)]
            report("stage","Mixing audio and titles")
            run_ff(args,cancel,lambda x:report("progress",.78+.21*x),d,cwd=root)
            m=media_info(tempout,fp)
            if (m["width"],m["height"])!=(w,h) or abs(m["duration"]-d)>max(.3,len(segments)*2/fps) or not m["audio"]:raise RuntimeError(f"Export verification failed: {m['width']}x{m['height']}, {m['duration']:.3f}s (expected {w}x{h}, {d:.3f}s)")
            if cancel.is_set():raise Cancelled()
            # Atomic publish without replacing an existing output.
            if out.exists():raise FileExistsError(out)
            try:os.link(tempout,out);tempout.unlink()
            except OSError:
                if out.exists():raise FileExistsError(out)
                with out.open("xb") as o,tempout.open("rb") as inp:
                    try:shutil.copyfileobj(inp,o)
                    except BaseException:o.close();out.unlink(missing_ok=True);raise
                tempout.unlink()
            report("progress",1.);return str(out)
    finally:tempout.unlink(missing_ok=True)
