"""Owner-only data publication. Run from repository root with existing Cloudflare credentials."""
import argparse, hashlib, json, pathlib, subprocess, tempfile, os, re, sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
KEYS={'greeting','tagline','accent','darkAccent','density','navigation','sidebarWidth','showGreeting','showPreview','order','hidden','labels','captions','thumbnails','downloadLabel'}
def validate(obj):
    if not isinstance(obj,dict) or set(obj)-KEYS:raise ValueError('Unknown presentation field')
    for k,n in [('greeting',90),('tagline',160),('downloadLabel',40)]:
        if k in obj and (not isinstance(obj[k],str) or not 0<len(obj[k].strip())<=n):raise ValueError(k)
    for k in ('accent','darkAccent'):
        if k in obj and (not isinstance(obj[k],str) or not re.fullmatch(r'#[0-9a-fA-F]{6}',obj[k])):raise ValueError(k)
    for k,options in [('density',('compact','comfortable')),('navigation',('compact','sidebar'))]:
        if k in obj and obj[k] not in options:raise ValueError(k)
    if 'sidebarWidth' in obj and (type(obj['sidebarWidth']) is not int or not 200<=obj['sidebarWidth']<=340):raise ValueError('sidebarWidth')
    for k in ('showGreeting','showPreview'):
        if k in obj and type(obj[k]) is not bool:raise ValueError(k)
    def valid_id(x):return isinstance(x,str) and re.fullmatch(r'[a-z0-9-]{1,64}',x)
    for k in ('order','hidden'):
        if k in obj and (not isinstance(obj[k],list) or len(obj[k])>100 or not all(valid_id(x) for x in obj[k])):raise ValueError(k)
    for k,n in [('labels',40),('captions',120)]:
        if k in obj and (not isinstance(obj[k],dict) or len(obj[k])>100 or not all(valid_id(i) and isinstance(v,str) and 0<len(v.strip())<=n for i,v in obj[k].items())):raise ValueError(k)
    if 'thumbnails' in obj and (not isinstance(obj['thumbnails'],dict) or len(obj['thumbnails'])>100 or not all(valid_id(i) and isinstance(v,str) and re.fullmatch(r'[a-f0-9]{64}',v) for i,v in obj['thumbnails'].items())):raise ValueError('thumbnails')
def wrangler(*args):
    cmd=['npx.cmd' if os.name=='nt' else 'npx','--no-install','wrangler',*args,'--config','gateway/wrangler.toml']
    subprocess.run(cmd,cwd=ROOT,check=True)
def sql(command):wrangler('d1','execute','DB','--remote','--command',command)
def main():
    p=argparse.ArgumentParser();p.add_argument('action',choices=['publish','rollback','status','reset']);p.add_argument('file',nargs='?',default='owner/presentation.json');p.add_argument('--bucket',default='aethexflow-assets');a=p.parse_args()
    if a.action=='status':sql("SELECT * FROM afx_ui_active WHERE slot='public'");return
    if a.action=='rollback':sql("UPDATE afx_ui_active SET hash=previous_hash, previous_hash=hash, updated_at=datetime('now') WHERE slot='public' AND previous_hash IS NOT NULL");return
    if a.action=='reset':sql("UPDATE afx_ui_active SET previous_hash=hash,hash=NULL,updated_at=datetime('now') WHERE slot='public'");return
    obj=json.loads((ROOT/a.file).read_text(encoding='utf-8'));validate(obj);raw=json.dumps(obj,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode();digest=hashlib.sha256(raw).hexdigest()
    if len(raw)>32768:raise ValueError('Public presentation is larger than 32 KiB')
    with tempfile.TemporaryDirectory() as temp:
        file=pathlib.Path(temp)/'presentation.json';file.write_bytes(raw);wrangler('r2','object','put',a.bucket+'/ui/presentation/'+digest+'.json','--file',str(file),'--content-type','application/json','--remote')
    sql("INSERT OR IGNORE INTO afx_ui_releases(hash) VALUES('"+digest+"'); UPDATE afx_ui_active SET previous_hash=hash,hash='"+digest+"',updated_at=datetime('now') WHERE slot='public' AND (hash IS NULL OR hash<>'"+digest+"');")
    print('Published presentation',digest,'— no Worker deploy requested.')
if __name__=='__main__':
    try:main()
    except (ValueError,OSError,subprocess.CalledProcessError) as e:print('Publication failed:',e,file=sys.stderr);sys.exit(1)
