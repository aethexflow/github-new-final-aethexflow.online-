#!/usr/bin/python3
"""Aethi tool-pack example: analyze a local UTF-8 file and create a JSON report."""
import json,os,sys
from pathlib import Path
def path(name,exists):
 root=Path.cwd().resolve();p=Path(name)
 if p.is_absolute() or p.drive or any(x=='..' or ':' in x for x in p.parts): raise ValueError('Use a relative path.')
 cur=root
 for part in p.parts:
  cur=cur/part
  if cur.is_symlink() or (hasattr(cur,'is_junction') and cur.is_junction()): raise ValueError('Links are not allowed.')
 out=cur.resolve(strict=exists)
 if not out.is_relative_to(root) or out==root: raise ValueError('Invalid workspace path.')
 return out
def main():
 request=json.load(sys.stdin); action=request["action"];args=request["arguments"]
 print(json.dumps({"type":"log","text":"Processing "+action}),flush=True)
 if set(args)!={'source','destination'}: raise ValueError('Expected source and destination.')
 src=path(args['source'],True);dest=path(args['destination'],False)
 if not src.is_file() or src.stat().st_size>2*1024*1024: raise ValueError('Expected a UTF-8 file up to 2 MiB.')
 b=src.read_bytes();text=b.decode('utf-8')
 if action=='tool_text_stats':
  stats={'bytes':len(b),'characters':len(text),'words':len(text.split()),'lines':len(text.splitlines())}
 elif action=='tool_csv_summary':
  import csv,io
  rows=csv.reader(io.StringIO(text));header=next(rows,[]);count=0;ragged=0
  for row in rows:
   count+=1;ragged+=len(row)!=len(header)
  stats={'columns':header,'rows':count,'ragged_rows':ragged}
 else:raise ValueError('Unknown action')
 with dest.open('x',encoding='utf-8') as f: json.dump(stats,f,indent=2);f.write('\n')
 print(json.dumps({'type':'result','ok':True,'outputs':[args['destination']]}),flush=True)
if __name__=='__main__':
 try: main()
 except Exception as exc: print(str(exc),file=sys.stderr);sys.exit(1)
