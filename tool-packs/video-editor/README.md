# AethexFlow Video Editor extension

Install this directory's tool.json in Aethi's trusted local tool-pack settings, selecting an existing Python interpreter. Use locally available FFmpeg + FFprobe; the device-selected FFmpeg directory is passed to the extension. No model or FFmpeg download is required if compatible tools already exist.

The registered tool is tool_render_video. From the website, describe the clips, output and edits; preview and approve the generated workflow. The tool uses a JSON project string and new relative MP4 destination. Example project:

```json
{"ratio":"16:9","height":720,"fps":30,"clips":[{"source":"interview.mp4","in":15.06,"out":20.15}],"audio":[],"titles":[{"text":"Interview","start":0,"end":2}]}
```

Times are seconds (15.06 seconds is NOT 15 minutes and six seconds). Multiple clips are concatenated; optional speed, volume, fit, brightness, contrast, saturation, fades, audio layers, title overlays and resolution are supported. All inputs must be inside the user-selected workspace. The output is an actual MP4 verified by FFprobe, accompanied by a thumbnail when available. The complete original editor GUI is preserved as an owner-side product archive; the website tool uses its render engine, not a mock video editor.

Run `python verify.py` using an environment with the installed FFmpeg/FFprobe to reproduce the real rendering check.
