"""Install exact attached wheels in a dedicated local virtual environment."""
import hashlib,json,os,subprocess,sys,venv
from pathlib import Path
ROOT=Path(__file__).resolve().parent
def verify():
    lock=json.loads((ROOT/'wheel-lock.json').read_text())
    files=[]
    for name,digest in lock.items():
        p=ROOT/'wheels'/name
        if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=digest:raise RuntimeError('Wheel integrity error: '+name)
        files.append(str(p))
    return files
if __name__=='__main__':
    files=verify()
    if '--verify-only' in sys.argv:print('PASS: all five supplied wheel SHA256 hashes match');sys.exit(0)
    env=ROOT/'.venv'
    venv.EnvBuilder(with_pip=True).create(env)
    python=env/('Scripts/python.exe' if os.name=='nt' else 'bin/python')
    subprocess.run([str(python),'-m','pip','install','-c',str(ROOT/'constraints.txt'), 'PySocks',*files],check=True)
    subprocess.run([str(python),'-m','pip','check'],check=True)
    subprocess.run([str(python),str(ROOT/'verify.py')],check=True)
    print('Local Python:',python,'\nRegister this manifest in Aethi:',ROOT/'tool.json')
