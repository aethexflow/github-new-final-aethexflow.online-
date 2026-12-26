"""Optional owner-trusted adapter for the existing real AethexFlow build engines."""
import json,os,sys,shutil
from pathlib import Path
from builder_core import SmartBuilderEngine
from license_builder import Brand,LicensedBuilder,license_health
from deploy_core import CloudflareDeployer,DeploySettings

def log(text): print(json.dumps({'type':'log','text':str(text)},ensure_ascii=True),flush=True)
def path(name,exists=True):
    root=Path.cwd().resolve();p=Path(name)
    if not name or p.is_absolute() or p.drive or any(x=='..' or ':' in x for x in p.parts):raise ValueError('Use a relative workspace path.')
    cur=root
    for part in p.parts:
        cur=cur/part
        if cur.is_symlink() or (hasattr(cur,'is_junction') and cur.is_junction()):raise ValueError('Workspace links are not allowed.')
    result=cur.resolve(strict=exists)
    if not result.is_relative_to(root):raise ValueError('Path outside workspace.')
    return result
def copy_output(src,name):
    dest=path(name,False)
    if dest.suffix.lower()!='.exe':raise ValueError('Destination must be an EXE filename.')
    if dest.exists():
        if src.resolve()==dest.resolve():return name
        raise ValueError('Destination already exists.')
    with src.open('rb') as a,dest.open('xb') as b:shutil.copyfileobj(a,b)
    SmartBuilderEngine.verify_pe(dest)
    return name
def main():
    data=json.load(sys.stdin);action=data['action'];a=data['arguments'];out=[]
    if action=='tool_build_exe':
        if os.name!='nt':raise ValueError('Build Windows EXE on Windows.')
        if a['compiler'] not in ('pyinstaller','nuitka'):raise ValueError('Select pyinstaller or nuitka.')
        dest=path(a['destination'],False)
        if dest.exists():raise ValueError('Destination already exists.')
        result=SmartBuilderEngine().build(path(a['source']),a['compiler'],log)
        out=[copy_output(result,a['destination'])]
    elif action=='tool_build_licensed':
        dest=path(a['destination'],False)
        if dest.exists() or dest.with_suffix('.build.json').exists():raise ValueError('Destination or build receipt already exists.')
        brand=Brand(product_id=a['product_id'],product_name=a['product_name'],company=a['company'],version=a['version'],filename=dest.name)
        result=LicensedBuilder().build_licensed(path(a['source']),brand,log)
        out=[copy_output(result,a['destination'])]
        src=result.with_suffix('.build.json');report=dest.with_suffix('.build.json')
        if src.resolve()!=report.resolve():
            with src.open('rb') as f,report.open('xb') as w:shutil.copyfileobj(f,w)
        out.append(str(report.relative_to(Path.cwd())).replace('\\','/'))
    elif action=='tool_check_license':
        license_health(log)
    elif action in ('tool_check_deploy','tool_deploy_cloudflare','tool_verify_deploy'):
        engine=SmartBuilderEngine();deployer=CloudflareDeployer(engine.cache_root)
        root=deployer.resolve(path(a['source']))
        if not root:raise ValueError('Selected source is not a complete AethexFlow deployment project.')
        # Owner chooses the models through local environment, never embedded model credentials.
        if action=='tool_deploy_cloudflare' and os.environ.get('AF_PUBLIC_CHAT','').lower() not in ('true','false'):raise ValueError('Set AF_PUBLIC_CHAT=true or false in the local owner deployment environment before deploying.')
        settings=DeploySettings(brain=os.environ.get('AF_BRAIN_MODEL',''),router=os.environ.get('AF_ROUTER_MODEL',''),fallback=os.environ.get('AF_FALLBACK_MODEL',''),vision=os.environ.get('AF_VISION_MODELS',''),public_chat=os.environ.get('AF_PUBLIC_CHAT','false').lower()=='true',account_id=os.environ.get('CLOUDFLARE_ACCOUNT_ID',''))
        if action=='tool_check_deploy':deployer.check(root,settings,log)
        elif action=='tool_deploy_cloudflare':deployer.deploy(root,settings,log)
        else:deployer.verify(root,settings,log)
    else:raise ValueError('Unknown owner tool action.')
    print(json.dumps({'type':'result','ok':True,'outputs':out}),flush=True)
if __name__=='__main__':
    try:main()
    except Exception as exc:log(str(exc));sys.exit(1)
