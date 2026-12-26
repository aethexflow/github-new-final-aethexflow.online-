"""Owner-only release signing helper. Do not distribute the private key.
Usage:
  python RELEASE.py init D:\\private\\aethi-signing.pem
  python RELEASE.py manifest D:\\private\\aethi-signing.pem dist/Aethi.exe 1 1.5.0
Optional: --recipe my-recipe.json (repeatable), --out release_upload
Run init BEFORE building to embed the public key in Aethi.py. Manifest contains
only hashes, sizes and public asset paths. Key material is never uploaded.
"""
from pathlib import Path
import argparse, base64, getpass, hashlib, json, re, shutil
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey


def pin_source(pub):
    src=Path(__file__).with_name('Aethi.py')
    text=src.read_text(encoding='utf-8')
    match=re.search(r"^OWNER_PUBLIC_KEY = '([a-f0-9]*)'$",text,re.M)
    if not match: raise SystemExit('Owner key marker missing; no changes made.')
    if match[1] and match[1]!=pub: raise SystemExit('Source already pins another key; rotation needs an explicit reviewed release.')
    src.write_text(text[:match.start()]+f"OWNER_PUBLIC_KEY = '{pub}'"+text[match.end():],encoding='utf-8')


def load_key(path):
    key=serialization.load_pem_private_key(path.read_bytes(),password=getpass.getpass('Signing key passphrase: ').encode())
    if not isinstance(key,Ed25519PrivateKey): raise SystemExit('Expected Ed25519 signing key.')
    return key


def public(key):
    return key.public_key().public_bytes(serialization.Encoding.Raw,serialization.PublicFormat.Raw).hex()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest='command',required=True)
    init=sub.add_parser('init');init.add_argument('key',type=Path)
    m=sub.add_parser('manifest');m.add_argument('key',type=Path);m.add_argument('exe',type=Path);m.add_argument('sequence',type=int);m.add_argument('version');m.add_argument('--recipe',action='append',type=Path,default=[]);m.add_argument('--out',type=Path,default=Path('release_upload'))
    args=parser.parse_args()
    if args.key.resolve().is_relative_to(Path(__file__).resolve().parent.parent):
        raise SystemExit('Keep the signing key outside the entire deployment package.')
    if args.command=='init':
        if args.key.exists(): key=load_key(args.key)
        else:
            if args.key.resolve().is_relative_to(Path(__file__).resolve().parent): raise SystemExit('Keep the signing key outside the distribution and repository folder.')
            password=getpass.getpass('New signing key passphrase (at least 12 characters): ')
            if len(password)<12 or password!=getpass.getpass('Repeat passphrase: '): raise SystemExit('Passphrase invalid or mismatch.')
            key=Ed25519PrivateKey.generate();args.key.parent.mkdir(parents=True,exist_ok=True)
            with args.key.open('xb') as f: f.write(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.BestAvailableEncryption(password.encode())))
        pin_source(public(key));print('Public key pinned in Aethi.py:',public(key));print('Build the EXE after this step. Keep the PEM private.');return
    if args.sequence<1 or not re.fullmatch(r'\d+\.\d+\.\d+',args.version): raise SystemExit('Specify a positive increasing sequence and x.y.z version.')
    key=load_key(args.key); pub=public(key)
    if f"OWNER_PUBLIC_KEY = '{pub}'" not in Path(__file__).with_name('Aethi.py').read_text(encoding='utf-8'): raise SystemExit('Source does not pin this key; run init and build again.')
    out=args.out; artifacts=out/'artifacts'; artifacts.mkdir(parents=True,exist_ok=True)
    def asset(path,asset_id,kind):
        if not path.is_file() or not 1<=path.stat().st_size<=256*1024*1024: raise SystemExit('Invalid asset: '+str(path))
        with path.open('rb') as f: digest=hashlib.file_digest(f,'sha256').hexdigest() if hasattr(hashlib,'file_digest') else hashlib.sha256(f.read()).hexdigest()
        artifact_id=asset_id+'-'+digest[:24]
        shutil.copyfile(path,artifacts/artifact_id)
        return {'id':asset_id,'kind':kind,'path':'/api/v1/aethi/releases/artifacts/'+artifact_id,'sha256':digest,'size':path.stat().st_size}
    if args.exe.suffix.lower()!='.exe': raise SystemExit('Use the actual built Aethi.exe.')
    with args.exe.open('rb') as f:
        if f.read(2)!=b'MZ': raise SystemExit('The selected file is not a Windows executable.')
    rows=[asset(args.exe,'aethi-windows','binary')];seen={'aethi-windows'}
    for recipe in args.recipe:
        rid=recipe.stem.lower()
        if rid in seen or not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,63}',rid): raise SystemExit('Invalid or duplicate recipe ID.')
        raw=json.loads(recipe.read_text(encoding='utf-8'))
        if not isinstance(raw,list) or not 1<=len(raw)<=12: raise SystemExit('Recipe must be a JSON action array (1–12 steps). Aethi validates every action before running.')
        rows.append(asset(recipe,rid,'recipe'));seen.add(rid)
    payload=json.dumps({'schema':1,'sequence':args.sequence,'version':args.version,'assets':rows},ensure_ascii=False,separators=(',',':')).encode()
    (out/'current.json').write_text(json.dumps({'payload':base64.b64encode(payload).decode(),'signature':key.sign(payload).hex()},separators=(',',':')),encoding='utf-8')
    shutil.copyfile(args.exe,out/'Aethi.exe')
    print('Upload artifacts/ files to R2 aethi/releases/artifacts/ first; then Aethi.exe to aethi/releases/Aethi.exe; then current.json to aethi/releases/current.json. Do not upload the private key.')

if __name__=='__main__': main()
