# AethexFlow research and media tools
The five original supplied wheel files are retained untouched and checked against `wheel-lock.json`.
Run `INSTALL.cmd` (Windows with Python 3.12) or `python install.py` (macOS/Linux).
This creates a dedicated environment, installs the actual packages and dependencies, checks dependency consistency, starts all three real MCP servers, tests the ytFetch CLI and samples an actual generated video. FFmpeg/FFprobe must be on PATH (or set AETHI_LOCAL_FFMPEG).
In Aethi select **Install tool pack**, open `tool.json`, select `.venv/Scripts/python.exe` (Windows) or `.venv/bin/python` and approve the locally installed sources/interpreter. Pair/connect Aethi and select an existing approved workspace.
The site receives the registered action descriptions. Search, metadata, source video and frame operations run on the device, not the Worker. The search query or video URL necessarily goes to the chosen external source. No keys are bundled; original packages may impose their own result limits.
- `tool_web_search`: provider = ddgs, universal, or zero; query, max_results, destination (new JSON).
- `tool_video_metadata`: url, destination (new JSON; descriptive metadata, no signed media URLs).
- `tool_fetch_owned_video`: public HTTPS url, authorization = authorized, destination (new verified silent MP4; only authorized footage; no audio).
- `tool_sample_video_frames`: source (relative local video), interval (positive seconds), destination (new ZIP).
No dependency installation is attempted by the Worker or at every tool invocation. Real online search/download availability depends on the source service and local network; automated CI does not contact media/search sources.
