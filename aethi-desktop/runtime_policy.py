"""Owner-adjustable local capacity. Zero means no arbitrary application cap."""
import json
import os
import sys
from pathlib import Path

POLICY_PATH = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "AethexFlow" / "Aethi" / "runtime-policy.json"
DEFAULTS = {
    "file_bytes": 0, "archive_bytes": 0, "archive_entries": 0,
    "local_plan_steps": 0, "local_text_bytes": 8*1024*1024,
    "json_bytes": 64*1024*1024, "preview_chars": 256*1024,
    "image_pixels": 60_000_000, "image_dimension": 0,
    "video_seconds": 0, "file_search_matches": 0, "file_search_entries": 0,
    "file_search_seconds": 0, "model_scan_entries": 0, "model_scan_results": 0,
    "model_scan_seconds": 0, "desktop_wait_seconds": 0, "desktop_type_chars": 0,
    "native_ai_request_bytes": 8*1024*1024, "native_ai_response_bytes": 16*1024*1024,
    "native_ai_messages": 0, "native_ai_max_tokens": 0, "native_ai_timeout_seconds": 600,
    "poll_seconds": 5,
}
def _load():
    data={}
    if POLICY_PATH.exists():
        data=json.loads(POLICY_PATH.read_text(encoding="utf-8"))
        if not isinstance(data,dict) or set(data)-set(DEFAULTS):
            raise ValueError(f"Unknown runtime-policy settings in {POLICY_PATH}")
    out={}
    for name,default in DEFAULTS.items():
        value=os.environ.get("AETHI_"+name.upper(),data.get(name,default))
        if isinstance(value,bool) or not str(value).isdigit():
            raise ValueError(f"Aethi runtime policy {name} must be a nonnegative integer")
        number=int(value)
        if number>sys.maxsize: raise ValueError(f"Aethi runtime policy {name} is too large")
        if name=="poll_seconds" and number<1:
            raise ValueError("poll_seconds must be at least 1")
        out[name]=number
    return out
VALUES=_load()
def get(name):
    return VALUES[name]
def cap(name):
    return VALUES[name] or sys.maxsize
def duration(name):
    return float(VALUES[name]) if VALUES[name] else float("inf")
def create_file():
    POLICY_PATH.parent.mkdir(parents=True,exist_ok=True)
    if not POLICY_PATH.exists():
        with POLICY_PATH.open("x",encoding="utf-8") as f:
            json.dump(VALUES,f,indent=2);f.write("\n")
    return POLICY_PATH
