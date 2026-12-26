"""Bounded local-only multi-clip render; no user-supplied FFmpeg expressions or paths."""
import json, math, os, struct, subprocess

def render(packet, directory, demuxer, output_cap):
    with open(packet,'rb') as f:
        head=f.read(4)
        if len(head)!=4: raise ValueError('Invalid project')
        n=struct.unpack('>I',head)[0]
        if not 0<n<=8192: raise ValueError('Invalid project header')
        project=json.loads(f.read(n)); clips=project.get('clips'); overlay=project.get('audio')
        if not isinstance(clips,list) or not 1<=len(clips)<=6: raise ValueError('Choose 1–6 clips')
        ratio=project.get('ratio','16:9'); sizes={'16:9':(1280,720),'9:16':(720,1280),'1:1':(720,720)}
        if ratio not in sizes: raise ValueError('Invalid aspect')
        w,h=sizes[ratio]; duration=0; segments=[]
        def copy_blob(size,path):
            if type(size) is not int or not 0<size<=20*1024*1024: raise ValueError('Invalid clip size')
            with open(path,'wb') as out:
                while size:
                    data=f.read(min(65536,size))
                    if not data: raise ValueError('Incomplete project')
                    out.write(data);size-=len(data)
        def number(v,lo,hi):
            if type(v) not in (int,float) or not math.isfinite(v) or not lo<=v<=hi: raise ValueError('Invalid time or volume')
            return float(v)
        def run(args,timeout=90):
            subprocess.run(['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-y',*args],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=timeout)
        def probe(path):
            r=subprocess.run(['ffprobe','-v','error','-protocol_whitelist','file,pipe','-f',demuxer(path),'-show_entries','format=duration:stream=codec_type,width,height','-of','json',path],capture_output=True,check=True,timeout=12)
            return json.loads(r.stdout)
        def source_args(path):return ['-protocol_whitelist','file,pipe','-f',demuxer(path),'-i',path]
        for i,clip in enumerate(clips):
            if not isinstance(clip,dict):raise ValueError('Invalid clip')
            start=number(clip.get('start'),0,86400);length=number(clip.get('duration'),.25,30);duration+=length
            if duration>60:raise ValueError('Timeline exceeds 60 seconds')
            path=os.path.join(directory,f'clip-{i}');copy_blob(clip.get('size'),path);info=probe(path); streams=info.get('streams',[])
            if not any(s.get('codec_type')=='video' for s in streams) or any(s.get('width',0)>4096 or s.get('height',0)>4096 for s in streams):raise ValueError('Invalid video track')
            limit=float(info.get('format',{}).get('duration',0));
            if not math.isfinite(limit) or start+length>limit+.05:raise ValueError('Clip exceeds source duration')
            target=os.path.join(directory,f'part-{i}.mp4');args=['-ss',str(start),*source_args(path)];has_audio=any(s.get('codec_type')=='audio' for s in streams)
            if not has_audio:args+=['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']
            args+=['-t',str(length),'-map','0:v:0','-map','0:a:0' if has_audio else '1:a:0','-vf',f'scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30','-af','aresample=48000,apad','-c:v','libx264','-preset','veryfast','-crf','25','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2','-b:a','128k','-threads','2','-map_metadata','-1','-map_chapters','-1','-fs',str(output_cap),target];run(args)
            if not 0<os.path.getsize(target)<output_cap:raise ValueError('Segment too large')
            segments.append(f'part-{i}.mp4')
        soundtrack=None
        layers=[]; tracks=[]
        base_volume=number(project.get('baseVolume',1),0,1)
        if overlay is not None:
            if not isinstance(overlay,dict):raise ValueError('Invalid soundtrack')
            soundtrack=os.path.join(directory,'soundtrack');copy_blob(overlay.get('size'),soundtrack);info=probe(soundtrack)
            if not any(s.get('codec_type')=='audio' for s in info.get('streams',[])):raise ValueError('Soundtrack has no audio')
            volume=number(overlay.get('volume',.5),0,1)
        def read_track(obj,kind,index):
            if not isinstance(obj,dict):raise ValueError('Invalid layer')
            path=os.path.join(directory,f'{kind}-{index}');copy_blob(obj.get('size'),path)
            info=probe(path);streams=info.get('streams',[])
            if not any(s.get('codec_type')==kind for s in streams) or any(s.get('width',0)>4096 or s.get('height',0)>4096 for s in streams):raise ValueError('Invalid layer media')
            start=number(obj.get('start',0),0,86400);length=number(obj.get('duration'),.25,60);at=number(obj.get('at',0),0,60)
            limit=float(info.get('format',{}).get('duration',0))
            if not math.isfinite(limit) or start+length>limit+.05 or at+length>duration+.05:raise ValueError('Layer exceeds source or timeline')
            return dict(path=path,start=start,length=length,at=at)
        video_layers=project.get('videoLayers',[]);audio_layers=project.get('audioLayers',[])
        if not isinstance(video_layers,list) or len(video_layers)>2 or not isinstance(audio_layers,list) or len(audio_layers)>3:raise ValueError('Too many layers')
        for i,obj in enumerate(video_layers):
            layer=read_track(obj,'video',i);layer.update(x=number(obj.get('x',.65),0,1),y=number(obj.get('y',.65),0,1),scale=number(obj.get('scale',.3),.1,1),opacity=number(obj.get('opacity',1),.1,1));layers.append(layer)
        for i,obj in enumerate(audio_layers):
            track=read_track(obj,'audio',i);track['volume']=number(obj.get('volume',.5),0,1);tracks.append(track)
        if f.read(1):raise ValueError('Unexpected trailing data')
    listing=os.path.join(directory,'segments.txt');open(listing,'w').write(''.join("file '"+x+"'\n" for x in segments));joined=os.path.join(directory,'joined.mp4');target=os.path.join(directory,'timeline.mp4')
    run(['-protocol_whitelist','file,pipe','-f','concat','-safe','1','-i',listing,'-c','copy','-movflags','+faststart','-fs',str(output_cap),joined]);
    if not 0<os.path.getsize(joined)<output_cap:raise ValueError('Timeline exceeds output cap')
    if layers or tracks or base_volume!=1:
        args=['-protocol_whitelist','file,pipe','-i',joined];filters=[];video='0:v';audios=['basea'];idx=1
        filters.append(f'[0:a]volume={base_volume}[basea]')
        if soundtrack:
            args+=source_args(soundtrack);filters.append(f'[{idx}:a]aresample=48000,volume={volume},apad[music]');audios.append('music');idx+=1
        for i,layer in enumerate(layers):
            args+=source_args(layer['path']);a,b=layer['at'],layer['at']+layer['length'];lw=max(2,int(w*layer['scale'])//2*2);lh=max(2,int(h*layer['scale'])//2*2)
            filters.append(f'[{idx}:v]trim=start={layer["start"]}:duration={layer["length"]},setpts=PTS-STARTPTS+{a}/TB,scale={lw}:{lh}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=rgba,colorchannelmixer=aa={layer["opacity"]}[ov{i}]')
            filters.append(f'[{video}][ov{i}]overlay=x=(W-w)*{layer["x"]}:y=(H-h)*{layer["y"]}:enable=\'between(t,{a},{b})\':eof_action=pass:repeatlast=0[v{i}]');video=f'v{i}';idx+=1
        for i,track in enumerate(tracks):
            args+=source_args(track['path']);ms=round(track['at']*1000)
            filters.append(f'[{idx}:a]atrim=start={track["start"]}:duration={track["length"]},asetpts=PTS-STARTPTS,aresample=48000,volume={track["volume"]},adelay={ms}:all=1,apad[a{i}]');audios.append(f'a{i}');idx+=1
        filters.append(''.join(f'[{a}]' for a in audios)+f'amix=inputs={len(audios)}:duration=first:normalize=0,alimiter=limit=0.95[outa]' if len(audios)>1 else '[basea]alimiter=limit=0.95[outa]')
        run([*args,'-filter_complex',';'.join(filters),'-map',f'[{video}]' if layers else '0:v:0','-map','[outa]','-c:v','libx264' if layers else 'copy',*(['-preset','veryfast','-crf','23','-pix_fmt','yuv420p'] if layers else []),'-c:a','aac','-threads','2','-t',str(duration),'-movflags','+faststart','-fs',str(output_cap),target],timeout=150)
    elif soundtrack:
        run(['-protocol_whitelist','file,pipe','-i',joined,*source_args(soundtrack),'-filter_complex',f'[1:a]volume={volume},apad[m];[0:a][m]amix=inputs=2:duration=first:normalize=0[a]','-map','0:v:0','-map','[a]','-c:v','copy','-c:a','aac','-t',str(duration),'-movflags','+faststart','-fs',str(output_cap),target]);
    else:os.rename(joined,target)
    if not 0<os.path.getsize(target)<output_cap:raise ValueError('Output exceeds cap')
    return target
