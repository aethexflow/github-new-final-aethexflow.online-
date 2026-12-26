#!/usr/bin/env python3
"""AethexFlow 2.7.1 — Unified Build & Deploy Tool (GUI + CLI Check).

Zero pip dependencies (Python 3.10+ stdlib + Tkinter).
Auto-detects the extracted AethexFlow-Connected project, runs real
environment preflight checks, and launches the verified Cloudflare
deploy, Aethi 1.8 PyInstaller build, R2 publish, and live verification steps.

CLI check (headless):
    python AethexFlow_Build_Deploy_Tool.py --check [path_to_project]
"""
from __future__ import annotations

import argparse
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

APP_TITLE = "AethexFlow 2.7.1 — Build & Deploy Tool"
BG = "#0d0e11"
SURFACE = "#13151b"
ELEV = "#1a1d26"
BORDER = "#252a38"
ACCENT = "#f43f5e"
TEXT = "#eceef4"
MUTED = "#9299ab"
OK = "#34d399"
WARN = "#fbbf24"
ERR = "#fb7185"

MODEL_LABELS = [
    ("AethexFlow Brain", "AF_BRAIN_MODEL", "Smartest • Vision & Deep Work"),
    ("AethexFlow Flash", "AF_ROUTER_MODEL", "Fastest • Everyday Replies"),
    ("AethexFlow Code", "AF_FALLBACK_MODEL", "Reliable • Scripts & Builds"),
]


def detect_project_root(hint: Path | None = None) -> Path:
    candidates = []
    if hint:
        candidates.append(hint.expanduser().resolve())
    here = Path(__file__).resolve().parent
    candidates.extend([
        here,
        here / "AethexFlow-Connected",
        Path.cwd(),
        Path.cwd() / "AethexFlow-Connected",
    ])
    for c in candidates:
        if (c / "platform" / "gateway" / "wrangler.toml").is_file():
            return c
    return hint.resolve() if hint else here


def parse_wrangler_vars(toml_path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not toml_path.is_file():
        return out
    for line in toml_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        m = re.match(r'^\s*([A-Z0-9_]+)\s*=\s*"([^"]*)"', line)
        if m:
            out[m.group(1)] = m.group(2)
    return out


def get_version_output(cmd: list[str]) -> str:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
        if r.returncode == 0:
            return (r.stdout or r.stderr).strip().splitlines()[0]
    except (OSError, subprocess.SubprocessError):
        pass
    return ""


def run_preflight(root: Path) -> dict[str, object]:
    node_ver = get_version_output(["node", "--version"]) if shutil.which("node") else ""
    node_major = 0
    if node_ver:
        m = re.search(r"v?(\d+)", node_ver)
        if m:
            node_major = int(m.group(1))
    npm_ver = get_version_output(["npm", "--version"]) if shutil.which("npm") else ""
    ff_ver = get_version_output(["ffmpeg", "-version"]) if shutil.which("ffmpeg") else ""

    wrangler_toml = root / "platform" / "gateway" / "wrangler.toml"
    vars_map = parse_wrangler_vars(wrangler_toml)

    checks = [
        ("Project root", (root / "platform" / "gateway" / "wrangler.toml").is_file(), str(root)),
        ("Node.js >= 22", node_major >= 22, node_ver or "Not installed (required for Cloudflare deploy)"),
        ("npm", bool(npm_ver), npm_ver or "Not found"),
        ("Python 3.10+", sys.version_info >= (3, 10), f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"),
        ("FFmpeg (optional)", bool(ff_ver), ff_ver.split("Copyright")[0].strip() if ff_ver else "Not installed locally"),
        ("Workspace polish CSS", (root / "platform" / "gateway" / "public" / "afx" / "workspace-polish.css").is_file(), "workspace-polish.css"),
        ("D1 Recipes SQL", (root / "AethexFlow_D1_Recipes.sql").is_file(), "56 recipes SQL"),
        ("Aethi 1.8 Source", (root / "aethi-desktop" / "Aethi.py").is_file(), "aethi-desktop/Aethi.py"),
    ]
    return {"root": str(root), "checks": checks, "vars": vars_map, "ready_deploy": all(c[1] for c in checks[:4])}


def build_command(action: str, root: Path) -> list[str]:
    is_win = os.name == "nt"
    if action == "login":
        if is_win and (root / "LOGIN_CLOUDFLARE.cmd").is_file():
            return ["cmd", "/c", str(root / "LOGIN_CLOUDFLARE.cmd")]
        return ["npx", "wrangler", "login"]
    if action == "check":
        if is_win and (root / "DEPLOY_CHECK.cmd").is_file():
            return ["cmd", "/c", str(root / "DEPLOY_CHECK.cmd")]
        return ["bash", str(root / "DEPLOY_ALL.sh"), "--check"]
    if action == "deploy":
        if is_win and (root / "DEPLOY_ALL.cmd").is_file():
            return ["cmd", "/c", str(root / "DEPLOY_ALL.cmd")]
        return ["bash", str(root / "DEPLOY_ALL.sh")]
    if action == "build_aethi":
        if is_win and (root / "BUILD_AETHI.cmd").is_file():
            return ["cmd", "/c", str(root / "BUILD_AETHI.cmd")]
        return [sys.executable, str(root / "owner-tools" / "smart-builder" / "cli.py"), "build-aethi", str(root)]
    if action == "publish_aethi":
        if is_win and (root / "PUBLISH_AETHI.cmd").is_file():
            return ["cmd", "/c", str(root / "PUBLISH_AETHI.cmd")]
        return ["node", str(root / "publish-aethi.mjs")]
    if action == "verify_live":
        return ["node", str(root / "VERIFY_LIVE.mjs")]
    raise ValueError(f"Unknown action: {action}")


def cli_check(target: str | None) -> int:
    root = detect_project_root(Path(target) if target else None)
    report = run_preflight(root)
    print(f"=== {APP_TITLE} ===")
    print(f"Project: {report['root']}")
    for name, ok, detail in report["checks"]:
        tag = "PASS" if ok else "MISS"
        print(f"  [{tag}] {name}: {detail}")
    print("\nBranded Models -> Configured Mapping:")
    vars_map = report["vars"]
    for brand, env_key, role in MODEL_LABELS:
        print(f"  - {brand} ({role}) -> {vars_map.get(env_key, 'not set')}")
    return 0 if (root / "platform" / "gateway" / "wrangler.toml").is_file() else 1


def launch_gui(initial_root: Path) -> int:
    try:
        import tkinter as tk
        from tkinter import filedialog, messagebox
    except ImportError:
        print("Tkinter is not available in this Python environment. Run with --check instead.")
        return 1

    class BuildDeployApp:
        def __init__(self, master: tk.Tk):
            self.master = master
            self.root_dir = initial_root
            self.proc: subprocess.Popen[str] | None = None
            self.log_q: queue.Queue[str] = queue.Queue()

            master.title(APP_TITLE)
            master.geometry("920x660")
            master.minsize(780, 560)
            master.configure(bg=BG)

            self._build_ui()
            self.refresh_preflight()
            master.after(120, self._drain_logs)
            master.protocol("WM_DELETE_WINDOW", self.on_close)

        def _build_ui(self) -> None:
            # Top Header
            hdr = tk.Frame(self.master, bg=SURFACE, padx=20, pady=14, highlightthickness=1, highlightbackground=BORDER)
            hdr.pack(fill="x")
            tk.Label(hdr, text="AF", bg=ACCENT, fg="#ffffff", font=("Segoe UI", 12, "bold"), width=3, pady=4).pack(side="left")
            title_box = tk.Frame(hdr, bg=SURFACE)
            title_box.pack(side="left", padx=12)
            tk.Label(title_box, text="AethexFlow Build & Deploy Tool", bg=SURFACE, fg=TEXT, font=("Segoe UI", 15, "bold")).pack(anchor="w")
            tk.Label(title_box, text="v2.7.1  •  Cloudflare Workers + D1 + Aethi 1.8 EXE", bg=SURFACE, fg=MUTED, font=("Segoe UI", 9)).pack(anchor="w")
            self.status_var = tk.StringVar(value="Ready")
            tk.Label(hdr, textvariable=self.status_var, bg=ELEV, fg=OK, font=("Segoe UI", 9, "bold"), padx=10, pady=4).pack(side="right")

            # Folder Picker
            bar = tk.Frame(self.master, bg=BG, padx=20, pady=10)
            bar.pack(fill="x")
            tk.Label(bar, text="Project Folder:", bg=BG, fg=MUTED, font=("Segoe UI", 9, "bold")).pack(side="left")
            self.path_var = tk.StringVar(value=str(self.root_dir))
            tk.Entry(bar, textvariable=self.path_var, bg=SURFACE, fg=TEXT, insertbackground=TEXT, relief="flat", font=("Consolas", 9)).pack(side="left", fill="x", expand=True, padx=10, ipady=5)
            self._btn(bar, "Browse", self.browse_folder, bg=ELEV, fg=TEXT).pack(side="left", padx=(0, 6))
            self._btn(bar, "Re-Check", self.refresh_preflight, bg=ELEV, fg=TEXT).pack(side="left")

            # Main Content Grid
            body = tk.Frame(self.master, bg=BG, padx=20)
            body.pack(fill="x")

            # Left: Preflight & Branded Models
            left = tk.Frame(body, bg=SURFACE, padx=14, pady=12, highlightthickness=1, highlightbackground=BORDER)
            left.pack(side="left", fill="both", expand=True, padx=(0, 8))
            tk.Label(left, text="ENVIRONMENT PREFLIGHT", bg=SURFACE, fg=MUTED, font=("Segoe UI", 8, "bold")).pack(anchor="w", pady=(0, 6))
            self.preflight_frame = tk.Frame(left, bg=SURFACE)
            self.preflight_frame.pack(fill="x")

            tk.Label(left, text="AETHEXFLOW BRANDED MODELS", bg=SURFACE, fg=MUTED, font=("Segoe UI", 8, "bold")).pack(anchor="w", pady=(12, 4))
            self.models_frame = tk.Frame(left, bg=SURFACE)
            self.models_frame.pack(fill="x")

            # Right: 1-Click Actions
            right = tk.Frame(body, bg=SURFACE, padx=14, pady=12, width=290, highlightthickness=1, highlightbackground=BORDER)
            right.pack(side="right", fill="y")
            right.pack_propagate(False)
            tk.Label(right, text="1-CLICK BUILD & DEPLOY", bg=SURFACE, fg=MUTED, font=("Segoe UI", 8, "bold")).pack(anchor="w", pady=(0, 8))
            self.action_btns: list[tk.Button] = []
            actions = [
                ("1. Cloudflare Login", "login", ELEV, TEXT),
                ("2. Dry-Run Check", "check", ELEV, TEXT),
                ("3. Deploy All (Workers + D1)", "deploy", ACCENT, "#ffffff"),
                ("4. Build Aethi 1.8 EXE", "build_aethi", ELEV, TEXT),
                ("5. Publish Aethi.exe → R2", "publish_aethi", ELEV, TEXT),
                ("6. Verify Live Endpoints", "verify_live", ELEV, TEXT),
            ]
            for label, key, bgc, fgc in actions:
                b = self._btn(right, label, lambda k=key, l=label: self.run_action(k, l), bg=bgc, fg=fgc)
                b.pack(fill="x", pady=4, ipady=4)
                self.action_btns.append(b)
            self.stop_btn = self._btn(right, "Stop Running Job", self.stop_job, bg="#2c161b", fg=ERR)
            self.stop_btn.configure(state="disabled")
            self.stop_btn.pack(fill="x", pady=(10, 0), ipady=3)

            # Console Log
            log_hdr = tk.Frame(self.master, bg=BG, padx=20, pady=(12, 4))
            log_hdr.pack(fill="x")
            tk.Label(log_hdr, text="LIVE OUTPUT LOG", bg=BG, fg=MUTED, font=("Segoe UI", 8, "bold")).pack(side="left")
            self._btn(log_hdr, "Clear Log", self.clear_log, bg=BG, fg=MUTED).pack(side="right")

            log_box = tk.Frame(self.master, bg=SURFACE, highlightthickness=1, highlightbackground=BORDER)
            log_box.pack(fill="both", expand=True, padx=20, pady=(0, 14))
            scroll = tk.Scrollbar(log_box)
            scroll.pack(side="right", fill="y")
            self.log = tk.Text(
                log_box, bg="#0a0b0e", fg=TEXT, relief="flat", wrap="word",
                font=("Consolas", 9), padx=12, pady=10, yscrollcommand=scroll.set,
                state="disabled"
            )
            self.log.pack(fill="both", expand=True)
            scroll.config(command=self.log.yview)

        def _btn(self, parent: tk.Misc, text: str, cmd, bg: str, fg: str) -> tk.Button:
            return tk.Button(
                parent, text=text, command=cmd, bg=bg, fg=fg, activebackground=ACCENT,
                activeforeground="#ffffff", relief="flat", bd=0, cursor="hand2",
                font=("Segoe UI", 9, "bold"), padx=10, pady=5
            )

        def append_log(self, line: str) -> None:
            self.log.configure(state="normal")
            self.log.insert("end", line)
            self.log.see("end")
            self.log.configure(state="disabled")

        def clear_log(self) -> None:
            self.log.configure(state="normal")
            self.log.delete("1.0", "end")
            self.log.configure(state="disabled")

        def browse_folder(self) -> None:
            chosen = filedialog.askdirectory(initialdir=str(self.root_dir))
            if chosen:
                self.root_dir = detect_project_root(Path(chosen))
                self.path_var.set(str(self.root_dir))
                self.refresh_preflight()

        def refresh_preflight(self) -> None:
            self.root_dir = detect_project_root(Path(self.path_var.get().strip()))
            self.path_var.set(str(self.root_dir))
            report = run_preflight(self.root_dir)
            for w in self.preflight_frame.winfo_children():
                w.destroy()
            for name, ok, detail in report["checks"]:
                row = tk.Frame(self.preflight_frame, bg=SURFACE)
                row.pack(fill="x", pady=2)
                tk.Label(row, text="●" if ok else "○", bg=SURFACE, fg=OK if ok else WARN, font=("Segoe UI", 9)).pack(side="left")
                tk.Label(row, text=name, bg=SURFACE, fg=TEXT, font=("Segoe UI", 9, "bold"), width=18, anchor="w").pack(side="left", padx=(6, 0))
                tk.Label(row, text=str(detail), bg=SURFACE, fg=MUTED, font=("Consolas", 8), anchor="w").pack(side="left", fill="x", expand=True)

            for w in self.models_frame.winfo_children():
                w.destroy()
            vars_map = report["vars"]
            for brand, env_key, role in MODEL_LABELS:
                row = tk.Frame(self.models_frame, bg=ELEV, padx=8, pady=4)
                row.pack(fill="x", pady=2)
                tk.Label(row, text=brand, bg=ELEV, fg=ACCENT, font=("Segoe UI", 9, "bold")).pack(side="left")
                tk.Label(row, text=f"  {role}", bg=ELEV, fg=MUTED, font=("Segoe UI", 8)).pack(side="left")
                tk.Label(row, text=vars_map.get(env_key, "not set").split("/")[-1], bg=ELEV, fg=MUTED, font=("Consolas", 8)).pack(side="right")

            self.append_log(f"[{time.strftime('%H:%M:%S')}] Preflight checked: {self.root_dir}\n")

        def run_action(self, action: str, label: str) -> None:
            if self.proc is not None:
                messagebox.showinfo(APP_TITLE, "A job is already running. Stop it first.")
                return
            if action in {"deploy", "publish_aethi"}:
                if not messagebox.askyesno(APP_TITLE, f"Confirm live action:\n\n{label}\n\nProject:\n{self.root_dir}"):
                    return
            try:
                cmd = build_command(action, self.root_dir)
            except Exception as exc:
                self.append_log(f"ERROR: {exc}\n")
                return
            self.status_var.set(f"Running: {label}")
            self.stop_btn.configure(state="normal")
            for b in self.action_btns:
                b.configure(state="disabled")
            self.append_log(f"\n[{time.strftime('%H:%M:%S')}] >>> {label}\nCMD: {' '.join(cmd)}\n")

            def worker() -> None:
                try:
                    cwd = str(self.root_dir / "platform") if action == "login" and os.name != "nt" else str(self.root_dir)
                    self.proc = subprocess.Popen(
                        cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                        text=True, bufsize=1, universal_newlines=True
                    )
                    assert self.proc.stdout is not None
                    for line in self.proc.stdout:
                        self.log_q.put(line)
                    rc = self.proc.wait()
                    self.log_q.put(f"\n[{time.strftime('%H:%M:%S')}] Finished with exit code {rc}\n")
                except Exception as exc:
                    self.log_q.put(f"\nERROR: {exc}\n")
                finally:
                    self.proc = None
                    self.log_q.put("__AFX_DONE__")

            threading.Thread(target=worker, daemon=True).start()

        def stop_job(self) -> None:
            if self.proc is not None:
                try:
                    self.proc.terminate()
                    self.log_q.put("\n[Terminated by user]\n")
                except OSError:
                    pass

        def _drain_logs(self) -> None:
            try:
                while True:
                    item = self.log_q.get_nowait()
                    if item == "__AFX_DONE__":
                        self.status_var.set("Ready")
                        self.stop_btn.configure(state="disabled")
                        for b in self.action_btns:
                            b.configure(state="normal")
                    else:
                        self.append_log(item)
            except queue.Empty:
                pass
            self.master.after(120, self._drain_logs)

        def on_close(self) -> None:
            if self.proc is not None:
                self.stop_job()
            self.master.destroy()

    win = tk.Tk()
    BuildDeployApp(win)
    win.mainloop()
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=APP_TITLE)
    parser.add_argument("--check", action="store_true", help="Run headless preflight check and exit")
    parser.add_argument("path", nargs="?", help="Optional path to AethexFlow-Connected folder")
    args = parser.parse_args()
    if args.check:
        return cli_check(args.path)
    return launch_gui(detect_project_root(Path(args.path) if args.path else None))


if __name__ == "__main__":
    raise SystemExit(main())
