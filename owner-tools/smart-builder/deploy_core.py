"""AethexFlow deployment adapter: calls the included real platform and release scripts."""
from __future__ import annotations
import json, os, re, shutil, subprocess, sys
from runtime_discovery import node_executable, is_device_url, open_browser
from dataclasses import dataclass
from pathlib import Path
from typing import Callable
from project_io import unpack_project, locate_deploy

Log=Callable[[str],None]

@dataclass
class DeploySettings:
    brain: str=os.environ.get('AF_BRAIN_MODEL','@cf/google/gemma-4-26b-a4b-it')
    router: str=os.environ.get('AF_ROUTER_MODEL','@cf/zai-org/glm-4.7-flash')
    fallback: str=os.environ.get('AF_FALLBACK_MODEL','@cf/openai/gpt-oss-20b')
    vision: str=os.environ.get('AF_VISION_MODELS','@cf/google/gemma-4-26b-a4b-it')
    public_chat: bool=os.environ.get('AF_PUBLIC_CHAT','true').lower()=='true'
    account_id: str=''
    site: str='https://aethexflow.online'
    admin: str='https://admin.aethexflow.online'
    browser: str=''
    d1_id: str=''
    d1_name: str=''
    kv_id: str=''
    r2_bucket: str=''
    python_path: str=''
    def env(self) -> dict[str,str]:
        env=os.environ.copy()
        models=[s.strip() for s in (self.brain,self.router,self.fallback,self.vision) if s.strip()]
        for key, val in [('AF_BRAIN_MODEL',self.brain),('AF_ROUTER_MODEL',self.router),('AF_FALLBACK_MODEL',self.fallback),('AF_VISION_MODELS',self.vision)]:
            if val.strip(): env[key]=val.strip()
        if models: env['AETHI_WORKERS_AI_MODELS']=','.join(dict.fromkeys(models))
        env['AF_PUBLIC_CHAT']='true' if self.public_chat else 'false'
        if self.account_id.strip():
            if not re.fullmatch(r'[0-9a-fA-F]{32}',self.account_id.strip()): raise ValueError('Cloudflare account ID must have 32 hex characters')
            env['CLOUDFLARE_ACCOUNT_ID']=self.account_id.strip()
        for key,value in [('AF_D1_ID',self.d1_id),('AF_D1_NAME',self.d1_name),('AF_KV_ID',self.kv_id),('AF_R2_BUCKET',self.r2_bucket)]:
            if value.strip(): env[key]=value.strip()
        return env

class CloudflareDeployer:
    def __init__(self, cache: Path):
        self.cache=cache; self.staging=cache/'staging'; self.npm_cache=cache/'npm-cache'; self.npm_cache.mkdir(parents=True,exist_ok=True)
    def resolve(self, source: Path) -> Path|None:
        source=source.expanduser().resolve()
        if source.is_file() and source.suffix.lower()=='.zip': source=unpack_project(source,self.staging)
        return locate_deploy(source) if source.is_dir() else None
    @staticmethod
    def node() -> str:
        return node_executable()
    @staticmethod
    def npm() -> list[str]:
        node=Path(CloudflareDeployer.node())
        npm=shutil.which('npm.cmd' if os.name=='nt' else 'npm') or shutil.which('npm')
        candidates=[node.parent/'node_modules/npm/bin/npm-cli.js']
        if npm: candidates.extend([Path(npm).parent/'node_modules/npm/bin/npm-cli.js',Path(npm).resolve()])
        for cli in candidates:
            if cli.is_file() and cli.suffix.lower() in ('.js','.mjs'): return [str(node),str(cli)]
        if os.name!='nt' and npm: return [npm]
        raise RuntimeError('npm CLI missing from Node.js installation. Repair the installed Node.js/npm package.')
    @staticmethod
    def run(args: list[str], cwd: Path, env: dict[str,str], log: Log, stdin: str|None=None) -> None:
        # Arguments are separate (no shell interpolation of paths or model IDs).
        shown=' '.join(str(x) for x in args)
        log('> '+shown)
        env=dict(env)
        if Path(args[0]).name.lower() in ('node','node.exe') and Path(args[0]).is_absolute():
            env['PATH']=str(Path(args[0]).parent)+os.pathsep+env.get('PATH','')
        env['NO_COLOR']='1';env['FORCE_COLOR']='0'
        kw={}
        if os.name=='nt': kw['creationflags']=subprocess.CREATE_NO_WINDOW
        with subprocess.Popen(args,cwd=str(cwd),env=env,stdin=subprocess.PIPE if stdin is not None else subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf-8',errors='replace',bufsize=1,**kw) as proc:
            if stdin is not None:
                assert proc.stdin; proc.stdin.write(stdin); proc.stdin.close()
            assert proc.stdout
            for line in proc.stdout: log(line.rstrip())
            result=proc.wait()
        if result: raise RuntimeError(f'Command failed (exit {result}): {shown}')
    def report(self,root: Path,settings: DeploySettings) -> str:
        platform=root/'platform'; data=json.loads((platform/'package.json').read_text(encoding='utf-8'))
        config=(platform/'gateway/wrangler.toml').read_text(encoding='utf-8')
        def val(name):
            m=re.search(r'^'+name+r'\s*=\s*"([^"]+)"',config,re.M); return m[1] if m else '(missing)'
        env=settings.env(); items=[f'Platform version: {data.get("version")}','Project: '+str(root),'Node: '+str(shutil.which('node') or 'NOT FOUND'),'npm: '+str(shutil.which('npm.cmd' if os.name=='nt' else 'npm') or shutil.which('npm') or 'NOT FOUND'),'D1: '+env.get('AF_D1_NAME',val('database_name'))+' / '+env.get('AF_D1_ID',val('database_id')),'KV: '+env.get('AF_KV_ID',val('id')),'R2: '+env.get('AF_R2_BUCKET',val('bucket_name')),'Gateway: '+val('name'),'Account: '+env.get('CLOUDFLARE_ACCOUNT_ID','Wrangler signed-in account'),'Recipe file: '+str((root/'AethexFlow_D1_Recipes.sql').stat().st_size)+' bytes','Aethi executable: '+str(root/'aethi-desktop/dist/Aethi.exe')+' ('+('present' if (root/'aethi-desktop/dist/Aethi.exe').is_file() else 'not built')+')','No live deployment status inferred.']
        return '\n'.join(items)
    def install(self,root: Path,settings: DeploySettings,log: Log) -> None:
        env=settings.env(); env['npm_config_cache']=str(self.npm_cache); env['npm_config_prefer_offline']='true'
        platform=root/'platform'; node=self.node()
        self.run([node,'-e',"console.log('Node '+process.version)"],platform,env,log)
        # Existing complete installation is reused. Verify both exact dependency versions.
        check="const fs=require('node:fs');const p=require('./package.json');for(const [n,v] of Object.entries({...p.dependencies,...p.devDependencies})){const a=JSON.parse(fs.readFileSync('node_modules/'+n+'/package.json','utf8'));if(a.version!==v)process.exit(1)}"
        probe=subprocess.run([node,'-e',check],cwd=platform,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,**({'creationflags':subprocess.CREATE_NO_WINDOW} if os.name=='nt' else {}))
        if probe.returncode:
            self.run(self.npm()+['ci' if (platform/'package-lock.json').is_file() else 'install','--prefer-offline','--no-audit','--no-fund','--cache',str(self.npm_cache)],platform,env,log)
        else: log('[Cache] Existing Node dependencies match package.json.')
        self.run([node,str(platform/'scripts/prepare-pdf.mjs')],platform,env,log)
    def wrangler(self,root: Path) -> list[str]:
        script=root/'platform/node_modules/wrangler/bin/wrangler.js'
        if not script.is_file(): raise RuntimeError('Wrangler not installed; run Check or Login first.')
        return [self.node(),str(script)]
    def login_wrangler(self,root: Path,settings: DeploySettings,log: Log) -> list[str]:
        node=self.node(); platform=root/'platform'
        auth=self.cache/'auth-tools'; auth.mkdir(parents=True,exist_ok=True)
        candidates=[platform/'node_modules/wrangler/bin/wrangler.js',auth/'node_modules/wrangler/bin/wrangler.js']
        global_cmd=shutil.which('wrangler.cmd' if os.name=='nt' else 'wrangler')
        if global_cmd:
            g=Path(global_cmd)
            candidates.extend([g.parent/'node_modules/wrangler/bin/wrangler.js',g.parent.parent/'lib/node_modules/wrangler/bin/wrangler.js',g.resolve()])
        for candidate in candidates:
            if not candidate.is_file() or candidate.suffix.lower()!='.js':continue
            try:
                out=subprocess.check_output([node,str(candidate),'--version'],cwd=platform,stderr=subprocess.STDOUT,text=True,timeout=20,**({'creationflags':subprocess.CREATE_NO_WINDOW} if os.name=='nt' else {}))
                match=re.search(r'\b(\d+)\.(\d+)\.(\d+)\b',out)
                if match and tuple(map(int,match.groups()))>=(4,119,0):
                    log('[Auth] Reusing Wrangler '+match.group(0));return [node,str(candidate)]
            except (OSError,subprocess.SubprocessError):pass
        version=json.loads((platform/'package.json').read_text(encoding='utf-8'))['devDependencies']['wrangler']
        env=settings.env();env['npm_config_cache']=str(self.npm_cache)
        log('[Auth] Installing only Wrangler; site/PDF dependencies are not required to sign in.')
        self.run(self.npm()+['install','--prefix',str(auth),'--prefer-offline','--no-audit','--no-fund','wrangler@'+version],auth,env,log)
        result=auth/'node_modules/wrangler/bin/wrangler.js'
        if not result.is_file():raise RuntimeError('Wrangler auth tool was not installed.')
        return [node,str(result)]
    def login(self,root: Path,settings: DeploySettings,log: Log,login_url=None) -> None:
        wrangler=self.login_wrangler(root,settings,log)
        env=settings.env()
        # Avoid an inherited API token shadowing the interactive OAuth session.
        for key in ('CLOUDFLARE_API_TOKEN','CLOUDFLARE_API_KEY','CLOUDFLARE_EMAIL','CF_API_TOKEN','CF_API_KEY','CF_EMAIL'):
            if env.get(key): log('Existing '+key+' environment variable omitted for interactive OAuth only.'); env.pop(key,None)
        opened=False
        def relay(line):
            nonlocal opened
            line=re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]','',line)
            log(line)
            for url in re.findall(r'https://\S+',line):
                url=url.rstrip('.,);')
                if not opened and is_device_url(url):
                    opened=True
                    if login_url: login_url(url)
                    try: open_browser(url,settings.browser);log('Browser opened. Enter the device code shown above/below, then approve.')
                    except Exception as exc: log('Browser could not open: '+str(exc)+'. Copy the verification URL and code into any browser.')
        log('Cloudflare device login (no localhost callback). Approve in the browser within 5 minutes.')
        self.run(wrangler+['login','--device','--browser=false'],root/'platform',env,relay)
        self.run(wrangler+['whoami'],root/'platform',env,log)
        if any(settings.env().get(k) for k in ('CLOUDFLARE_API_TOKEN','CLOUDFLARE_API_KEY','CF_API_TOKEN','CF_API_KEY')):
            log('WARNING: deployment will use the existing API-token environment unless you remove it and restart Builder.')
    def preflight(self,root: Path,settings: DeploySettings,log: Log) -> None:
        env=settings.env(); p=root/'platform'; w=self.wrangler(root)
        self.run(w+['whoami'],p,env,log)
        config=(p/'gateway/wrangler.toml').read_text(encoding='utf-8')
        def get(key,toml):
            match=re.search(r'^'+toml+r'\s*=\s*"([^"]+)"',config,re.M)
            return env.get(key) or (match[1] if match else '')
        d1=get('AF_D1_NAME','database_name'); bucket=get('AF_R2_BUCKET','bucket_name')
        log('Checking access to existing D1 and R2 before deployment.')
        self.run(w+['d1','info',d1],p,env,log)
        self.run(w+['r2','bucket','info',bucket],p,env,log)
    def check(self,root: Path,settings: DeploySettings,log: Log) -> None:
        self.install(root,settings,log); env=settings.env(); p=root/'platform'; npm=self.npm()
        self.run(npm+['run','check'],p,env,log)
        self.run(npm+['run','check:attachments'],p,env,log)
        self.run(npm+['run','check:consolidated'],p,env,log)
        if 'check:release-clean' in json.loads((p/'package.json').read_text(encoding='utf-8')).get('scripts',{}):
            self.run(npm+['run','check:release-clean'],p,env,log)
        self.run(npm+['run','deploy:all','--','--recipes','--check'],p,env,log)
        log('CHECK PASSED: local checks and actual Wrangler dry-run; no remote import or deployment.')
    def deploy(self,root: Path,settings: DeploySettings,log: Log) -> None:
        self.install(root,settings,log); env=settings.env(); p=root/'platform'; npm=self.npm()
        self.preflight(root,settings,log)
        self.run(npm+['run','check'],p,env,log)
        self.run(npm+['run','check:attachments'],p,env,log)
        self.run(npm+['run','check:consolidated'],p,env,log)
        if 'check:release-clean' in json.loads((p/'package.json').read_text(encoding='utf-8')).get('scripts',{}):
            self.run(npm+['run','check:release-clean'],p,env,log)
        self.run(npm+['run','deploy:all','--','--recipes'],p,env,log)
        log('DEPLOY COMMANDS SUCCEEDED: verify existing domain routes, model output and actual paired-device workflow. No route change performed.')
    def publish(self,root: Path,settings: DeploySettings,log: Log) -> None:
        exe=root/'aethi-desktop/dist/Aethi.exe'
        if not exe.is_file(): raise RuntimeError('Build and verify Aethi.exe first: '+str(exe))
        self.install(root,settings,log)
        self.run(self.wrangler(root)+['whoami'],root/'platform',settings.env(),log)
        self.run([self.node(),str(root/'publish-aethi.mjs'),str(exe)],root,settings.env(),log,stdin='PUBLISH\n')
    def verify(self,root: Path,settings: DeploySettings,log: Log) -> None:
        self.run([self.node(),str(root/'VERIFY_LIVE.mjs'),settings.site.strip(),settings.admin.strip()],root,settings.env(),log)
