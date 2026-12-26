# Dynamic local tool packs

A tool manifest is a JSON object beside its executable:
```json
{"action":"tool_text_stats","description":"Analyze local text and create a JSON report","fields":["source","destination"],"executable":"TextStats.exe"}
```
All parameters are strings. The executable receives one JSON object on stdin,
with the exact named fields only; it runs in the approved project folder.
On success return `{"ok":true,"outputs":["report.json"]}` on stdout and
exit zero. On failure exit nonzero. Outputs must refer to actual ordinary files
within the approved workspace. No shell invocation or AI-selected executable.
The device verifies output paths and asks for local outcome confirmation.
The executable itself must implement path/argument validation and safe behavior.
The user must trust it: it is not OS-sandboxed.

The sample text-stats tool actually creates a JSON text-analysis report.
On Windows run text-stats/BUILD.cmd to create TextStats.exe using the existing
Python/PyInstaller. Then in Aethi, stop/disconnect, select Install tool pack,
choose text-stats/tool.json, and approve the executable checksum. Reconnect
to update D1 capability registry. The engine uses the registered tool without
being rebuilt. The same source is exercised as a locally executable Python
script in the Linux end-to-end test; a Windows binary is not claimed.
