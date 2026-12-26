"""Timestamp parsing and reusable runtime utilities."""
from __future__ import annotations
import argparse, dataclasses, json, math, os, queue, re, shutil, subprocess, sys
import tempfile, threading, time, uuid, webbrowser
from fractions import Fraction
from pathlib import Path

BASE = Path(sys.executable if getattr(sys,"frozen",False) else __file__).resolve().parent
FLAGS = getattr(subprocess,"CREATE_NO_WINDOW",0)
MEDIA = {".mp4",".mov",".mkv",".webm",".m4v",".avi",".ts"}
TC = r"\d{1,4}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?"
RANGE = re.compile(rf"(?<![\d:])({TC})\s*(?:to|till|until|se|->|→|[-–—])\s*({TC})(?![\d:])",re.I)
WHATSAPP = re.compile(r"^\s*\[[^\]]+\]\s*(?:[^:\n]+:\s*)?")
UNBRACKETED = re.compile(r"^\s*\d{1,2}/\d{1,2}/\d{2,4},?\s+\d{1,2}:\d{2}(?:\s*[AP]M)?\s*[-–]\s*[^:\n]+:\s*",re.I)
TYPO = re.compile(r"(?<![\d:])(\d{1,3}:\d{2})[ \t]+(\d{2})(?![\d:])")
SEPARATE = re.compile(r"\b(?:separate(?:ly)?|individual(?:ly)?|alag|each (?:as|into))\b",re.I)
MERGE_ALL = re.compile(r"\b(?:merge|combine|join)\s+(?:all|everything|all of them)\b",re.I)
IGNORABLE = re.compile(r"^(?:that(?:'s| is) all|thanks|thank you|these are all|done\b|all the timestamps|please\b[^:]*$)",re.I)

@dataclasses.dataclass
class Cut:
    start: float
    end: float
    @property
    def duration(self): return self.end-self.start
@dataclasses.dataclass
class Group:
    name: str
    cuts: list[Cut]
    @property
    def duration(self): return sum(c.duration for c in self.cuts)

def seconds(raw):
    parts=raw.replace(",",".").split(":")
    if len(parts) not in (2,3): raise ValueError(f"Invalid timestamp: {raw}")
    vals=[float(x) for x in parts]
    if any(not math.isfinite(x) or x<0 for x in vals) or any(x>=60 for x in vals[1:]):
        raise ValueError(f"Invalid timestamp: {raw}")
    return sum(x*60**i for i,x in enumerate(reversed(vals)))

def stamp(value):
    ms=round(value*1000);h,ms=divmod(ms,3600000);m,ms=divmod(ms,60000);s,ms=divmod(ms,1000)
    return f"{h:02}:{m:02}:{s:02}"+(f".{ms:03}" if ms else "")

def clean_name(text):
    text=re.sub(r"^\s*(?:(?:timestamps?|cut|clips?|speaker|topic)\b\s*[:\-]?\s*)+", "",text,flags=re.I)
    text=re.sub(r"^\s*\d+[.)]\s*","",text).strip(" +,;:-–—\t")
    return text if re.search(r"[\w]",text) else ""

def parse_messages(text):
    groups=[]; warnings=[]; pending=""; merge_all=False
    for lineno,raw in enumerate(text.splitlines(),1):
        line=UNBRACKETED.sub("",WHATSAPP.sub("",raw.strip())).strip()
        if not line: continue
        def fix(m):
            corrected=m.group(1)+":"+m.group(2)
            warnings.append(f"Line {lineno}: {m.group()} interpreted as {corrected}. Review before export.")
            return corrected
        line=TYPO.sub(fix,line)
        matches=list(RANGE.finditer(line))
        if not matches:
            if MERGE_ALL.search(line):merge_all=True;continue
            if IGNORABLE.match(line) or re.search(r"\b(?:clips?\s+(?:to be\s+)?merged|merge\s+(?:the|these)\s+clips)\b",line,re.I):continue
            if re.search(TC,line):
                raise ValueError(f"Line {lineno}: incomplete timestamp range. Use START to END: {line}")
            if line.endswith(":") or (len(line)<100 and not re.search(r"[.!?]$",line)):
                pending=clean_name(line)
            continue
        label=clean_name(line[:matches[0].start()]) or pending
        pending=""
        cuts=[]
        for m in matches:
            a,b=seconds(m.group(1)),seconds(m.group(2))
            if b<=a:raise ValueError(f"Line {lineno}: end must follow start: {m.group()}")
            cuts.append(Cut(a,b))
        # Reject an unparsed leftover timestamp rather than silently losing a cut.
        remainder=RANGE.sub("",line)
        if re.search(TC,remainder):
            raise ValueError(f"Line {lineno}: unmatched timestamp in {line}")
        if SEPARATE.search(line):
            for i,c in enumerate(cuts,1):
                groups.append(Group(f"{label or 'Clip'} {i}" if len(cuts)>1 else (label or f"Clip {len(groups)+1}"),[c]))
        elif label:
            groups.append(Group(label,cuts))
        elif groups and re.match(r"^\s*[+&]",line):
            groups[-1].cuts.extend(cuts)
        else:
            groups.append(Group(f"Clip {len(groups)+1}",cuts))
    if not groups:raise ValueError("No timestamp ranges found. Paste messages containing START to END.")
    if merge_all:groups=[Group("Combined clips",[c for g in groups for c in g.cuts])]
    return groups,warnings

def find_tool(name,folder=None):
    names=[name+".exe",name] if os.name=="nt" else [name,name+".exe"]
    roots=[Path(folder).expanduser()] if folder else [BASE,BASE/"runtime",BASE/"bin",BASE/"ffmpeg",BASE.parent/"runtime"]
    for root in roots:
        if not root.is_dir():continue
        for fn in names:
            for p in [root/fn,root/"bin"/fn]:
                if p.is_file():return str(p.resolve())
        if root!=BASE:
            for fn in names:
                try:
                    found=next((p for p in root.rglob(fn) if p.is_file()),None)
                    if found:return str(found.resolve())
                except OSError:pass
    return next((p for fn in names if (p:=shutil.which(fn))),None)

def search_tools(folder=None):
    ff,fp=find_tool("ffmpeg",folder),find_tool("ffprobe",folder)
    if not ff or not fp:raise ValueError("FFmpeg and FFprobe are required. Choose your existing runtime folder or put them on PATH.")
    return ff,fp

def probe(ffprobe,path):
    path=Path(path).expanduser().resolve()
    if not path.is_file():raise ValueError(f"Video not found: {path}")
    p=subprocess.run([ffprobe,"-v","error","-show_streams","-show_format","-of","json",str(path)],capture_output=True,text=True,timeout=60,creationflags=FLAGS)
    if p.returncode:raise RuntimeError(p.stderr[-1500:] or "FFprobe failed.")
    x=json.loads(p.stdout);streams=x.get("streams",[])
    v=next((s for s in streams if s.get("codec_type")=="video" and not s.get("disposition",{}).get("attached_pic")),None)
    if not v:raise ValueError("No playable video stream.")
    def positive(*values):
        for val in values:
            try:
                result=float(val)
                if math.isfinite(result) and result>0:return result
            except (TypeError,ValueError):pass
        return 0
    d=positive(v.get("duration"),x.get("format",{}).get("duration"))
    if not d:raise ValueError("Cannot determine duration.")
    w,h=int(v["width"]),int(v["height"])
    rotation=next((s.get("rotation",0) for s in v.get("side_data_list",[]) if "rotation" in s),0)
    if abs(int(rotation))%180==90:w,h=h,w
    try:
        frame=Fraction(v.get("avg_frame_rate","30/1"))
        if frame<=0:raise ValueError()
    except (ZeroDivisionError,ValueError):frame=Fraction(30,1)
    return {"duration":d,"width":w,"height":h,"fps":f"{frame.numerator}/{frame.denominator}",
            "audio":any(s.get("codec_type")=="audio" for s in streams),"path":str(path)}

def dimensions(meta,aspect):
    w,h=meta["width"],meta["height"]
    if aspect=="16:9":
        if abs(w/h-16/9)<.004:return w+(w%2),h+(h%2)
        return (1920,1080) if max(w,h)>=1080 else (1280,720)
    if aspect=="9:16":
        if abs(w/h-9/16)<.004:return w+(w%2),h+(h%2)
        return (1080,1920) if max(w,h)>=1080 else (720,1280)
    return w+(w%2),h+(h%2)

def filename(name):
    name=re.sub(r'[<>:"/\\|?*\x00-\x1f]',"_",name).strip(" .")[:100].rstrip(" .") or "Clip"
    if name.upper().split(".")[0] in {"CON","PRN","AUX","NUL",*(f"COM{i}" for i in range(1,10)),*(f"LPT{i}" for i in range(1,10))}:name="_"+name
    return name

def unique_path(path):
    idx=2;out=path
    while out.exists():
        out=path.with_name(f"{path.stem}_{idx}{path.suffix}");idx+=1
    return out

def plan_text(groups,warnings=()):
    out=[]
    for i,g in enumerate(groups,1):
        out.append(f"{i}. {g.name} — {stamp(g.duration)} ({len(g.cuts)} range{'s' if len(g.cuts)!=1 else ''})")
        for c in g.cuts:out.append(f"      {stamp(c.start)} → {stamp(c.end)}")
    out.append(f"\n{len(groups)} video(s) • {sum(len(g.cuts) for g in groups)} cuts • total {stamp(sum(g.duration for g in groups))}")
    if warnings:out.extend(["\nReview: ",*warnings])
    return "\n".join(out)

def validate(groups,meta):
    for group in groups:
        for c in group.cuts:
            if c.end>meta["duration"]+.025:
                raise ValueError(f"{group.name}: end {stamp(c.end)} exceeds source length {stamp(meta['duration'])}.")

class Cancelled(Exception):pass

