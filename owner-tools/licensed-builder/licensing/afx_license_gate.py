"""AethexFlow Windows license gate.
Uses AethexFlow.License.dll for online HWID verification and Windows DPAPI for local key storage.
No third-party Python dependency is required.
"""
from __future__ import annotations
import ctypes
from ctypes import wintypes
import json
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

_KEY_RE = re.compile(r"^AF-[a-fA-F0-9]{64}$", re.I)
DLL_SHA256 = "8639011d0e28a34cb11a9be896f60e463870081aad0cc4cf8c8c9e762b9f7283"

def normalize_key(key: str) -> str:
    key = (key or "").strip()
    return "AF-" + key[3:].lower() if _KEY_RE.fullmatch(key) else ""


class _DATA_BLOB(ctypes.Structure):
    _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_ubyte))]

def _resource(name: str) -> Path:
    base = Path(sys._MEIPASS) if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS") else Path(__file__).resolve().parent
    return base / name

def _data_dir() -> Path:
    root = Path(os.getenv("LOCALAPPDATA") or Path.home()) / "AethexFlow" / "Licenses"
    root.mkdir(parents=True, exist_ok=True)
    return root

def _license_file(product_id: str) -> Path:
    safe = re.sub(r"[^a-z0-9_-]", "_", product_id.lower())
    return _data_dir() / (safe + ".bin")

def _dpapi(data: bytes, protect: bool) -> bytes:
    if os.name != "nt":
        raise RuntimeError("AethexFlow licensing requires Windows")
    in_buffer = ctypes.create_string_buffer(data)
    in_blob = _DATA_BLOB(len(data), ctypes.cast(in_buffer, ctypes.POINTER(ctypes.c_ubyte)))
    out_blob = _DATA_BLOB()
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p
    if protect:
        ok = crypt32.CryptProtectData(ctypes.byref(in_blob), "AethexFlow License", None, None, None, 0x1, ctypes.byref(out_blob))
    else:
        ok = crypt32.CryptUnprotectData(ctypes.byref(in_blob), None, None, None, None, 0x1, ctypes.byref(out_blob))
    if not ok:
        raise ctypes.WinError()
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        kernel32.LocalFree(out_blob.pbData)

def save_key(product_id: str, key: str) -> None:
    normalized=normalize_key(key)
    if not normalized: raise ValueError("Invalid license key")
    _license_file(product_id).write_bytes(_dpapi(normalized.encode("utf-8"), True))

def load_key(product_id: str) -> str:
    path = _license_file(product_id)
    if not path.is_file():
        return ""
    try:
        return _dpapi(path.read_bytes(), False).decode("utf-8").strip()
    except Exception:
        return ""

def clear_key(product_id: str) -> None:
    try:
        _license_file(product_id).unlink(missing_ok=True)
    except OSError:
        pass

def _powershell() -> str:
    return shutil.which("powershell.exe") or shutil.which("powershell") or "powershell.exe"

def _dll_call(action: str, key: str, product_id: str) -> str:
    dll = _resource("AethexFlow.License.dll")
    if not dll.is_file() or hashlib.sha256(dll.read_bytes()).hexdigest() != DLL_SHA256:
        raise RuntimeError("Original AethexFlow licensing DLL missing or invalid")
    calls = {
        "verify": "[AethexFlow.License]::Verify($env:AF_KEY,$env:AF_PRODUCT)",
        "consume": "[AethexFlow.License]::Consume($env:AF_KEY,$env:AF_PRODUCT)",
        "hwid": "[AethexFlow.License]::HardwareId()",
    }
    env = dict(os.environ)
    env.update(AF_DLL=str(dll), AF_KEY=key, AF_PRODUCT=product_id)
    command = "$ErrorActionPreference='Stop'; Add-Type -Path $env:AF_DLL; " + calls[action]
    proc = subprocess.run(
        [_powershell(), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
        env=env, capture_output=True, text=True, timeout=40, check=False,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        encoding="utf-8", errors="replace",
    )
    if proc.returncode != 0:
        raise RuntimeError("License verification could not start")
    return proc.stdout.strip()

def verify(key: str, product_id: str, consume: bool = False) -> dict:
    key = normalize_key(key)
    if not key:
        return {"valid": False, "error": "Invalid license key format"}
    try:
        data = json.loads(_dll_call("consume" if consume else "verify", key, product_id))
        if not isinstance(data, dict) or not isinstance(data.get("valid"), bool):
            return {"valid": False, "error": "Invalid verification response"}
        return data
    except Exception:
        return {"valid": False, "error": "Verification unavailable"}

def hardware_id() -> str:
    try:
        return _dll_call("hwid", "", "")
    except Exception:
        return "Unavailable"

def require_license(product_id: str, product_name: str, gui: bool = True) -> bool:
    key = load_key(product_id)
    if key:
        result = verify(key, product_id)
        if result.get("valid") is True:
            return True
        if result.get("error") == "Verification unavailable":
            if gui:
                from tkinter import messagebox
                messagebox.showerror(product_name, "License server unavailable. Saved key retained; reconnect and restart.")
            return False
        # Keep rejected keys until a replacement is successfully activated.
    env_key = os.getenv("AF_LICENSE_KEY", "").strip()
    if env_key:
        result = verify(env_key, product_id)
        if result.get("valid") is True:
            save_key(product_id, env_key)
            return True
        return False
    if not gui:
        return False
    try:
        import tkinter as tk
        from tkinter import simpledialog, messagebox
        root = tk.Tk(); root.withdraw()
        try: root.iconbitmap(str(_resource("AethexFlow.ico")))
        except tk.TclError: pass
        key = simpledialog.askstring(
            "Activate " + product_name,
            "Enter your AethexFlow license key.\n\nThe key will be bound to this Windows device and encrypted locally.",
            parent=root,
        )
        if not key:
            root.destroy(); return False
        result = verify(key.strip(), product_id)
        if result.get("valid") is True:
            save_key(product_id, key.strip())
            messagebox.showinfo("Activated", product_name + " is activated on this device.", parent=root)
            root.destroy(); return True
        reason = str(result.get("reason") or result.get("error") or "License rejected")
        messagebox.showerror("Activation failed", reason, parent=root)
        root.destroy(); return False
    except Exception:
        return False


def charge_export(product_id: str) -> None:
    """Called after generation, before final output publication; no automatic retries."""
    key = load_key(product_id) or os.getenv("AF_LICENSE_KEY", "").strip()
    result = verify(key, product_id, consume=True)
    if result.get("valid") is not True:
        raise ValueError("Export license check failed: " + str(result.get("reason") or result.get("error") or "denied"))
