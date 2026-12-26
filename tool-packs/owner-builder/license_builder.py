"""Owner-side EXE packager; existing license contract, no server changes."""
from __future__ import annotations
import ast, hashlib, json, os, re, shutil, sys, tempfile, urllib.request, urllib.error
from dataclasses import dataclass
from pathlib import Path
from builder_core import SmartBuilderEngine, STDLIB_NAMES, IMPORT_TO_PIP, parse_requirements

ROOT=Path(__file__).resolve().parent
DLL_HASH='8639011d0e28a34cb11a9be896f60e463870081aad0cc4cf8c8c9e762b9f7283'
GATE_HASH='d1980185808c3757fe8272103d7baa906631e722c6a970b09e85fd0362164007'
LICENSE_ENDPOINT='https://polished-bread-83e2.aethexflow.workers.dev/api/verify?v=0001'
LICENSE_HEALTH='https://polished-bread-83e2.aethexflow.workers.dev/v1/health'
SKIP_DIRS={'.git','.venv','venv','__pycache__','node_modules','build','dist','.buildenv','local_resources','runtime','models','wheels','.wrangler','.pytest_cache'}
SKIP_SUFFIX={'.pyc','.pyo','.key','.pem','.pfx','.p12','.gguf','.onnx','.safetensors','.zip','.rar','.7z','.exe','.whl','.tar','.gz'}
SECRET_NAMES={'.env','.dev.vars','credentials.json','secrets.json','token.json','owner_token.txt','api_key.txt'}

@dataclass
class Brand:
    product_id:str
    product_name:str
    company:str='AethexFlow'
    version:str='1.0.0'
    description:str=''
    filename:str=''
    icon:str=str(ROOT/'assets/AethexFlow.ico')
    console:bool=False
    def validate(self):
        if not re.fullmatch(r'[a-z0-9_-]{1,64}',self.product_id): raise ValueError('Product ID must match your registered D1 product: 1–64 lowercase letters, numbers, _ or -.')
        for name,value in [('product name',self.product_name),('company',self.company)]:
            if not value.strip() or len(value)>128 or any(ord(c)<32 for c in value):raise ValueError('Invalid '+name)
        if len(self.description)>256 or any(ord(c)<32 for c in self.description):raise ValueError('Invalid description')
        if not re.fullmatch(r'\d+(?:\.\d+){1,3}',self.version) or any(int(x)>65535 for x in self.version.split('.')):raise ValueError('Version must be 2–4 numbers, each at most 65535.')
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}',self.app_filename) or self.app_filename.endswith((' ','.')) or re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)',self.app_filename,re.I):raise ValueError('Invalid Windows EXE filename')
        icon=Path(self.icon)
        if not icon.is_file() or icon.suffix.lower()!='.ico':raise ValueError('Select an existing .ico file. The original AethexFlow icon is included.')
        if icon.read_bytes()[:4]!=b'\x00\x00\x01\x00':raise ValueError('Invalid ICO file header.')
    @property
    def app_filename(self):
        value=self.filename.strip() or self.product_id
        return value[:-4] if value.lower().endswith('.exe') else value
    @property
    def version_tuple(self):return tuple((list(map(int,self.version.split('.')))+[0]*4)[:4])
    def values(self):return {'CompanyName':self.company,'FileDescription':self.description or self.product_name,'FileVersion':'.'.join(map(str,self.version_tuple)),'InternalName':self.app_filename,'OriginalFilename':self.app_filename+'.exe','ProductName':self.product_name,'ProductVersion':'.'.join(map(str,self.version_tuple)),'LegalCopyright':'© '+self.company}


def integrity():
    dll=ROOT/'licensing/AethexFlow.License.dll'
    if not dll.is_file() or hashlib.sha256(dll.read_bytes()).hexdigest()!=DLL_HASH:raise RuntimeError('The original AethexFlow License DLL is missing or modified.')
    return dll


def license_health(log):
    # No keys or account data in this public read-only request.
    integrity();log('Original license DLL SHA-256 matches.');log('Checking '+LICENSE_HEALTH)
    req=urllib.request.Request(LICENSE_HEALTH,headers={'Accept':'application/json','User-Agent':'AethexFlow-EXE-Builder/1.0'})
    with urllib.request.urlopen(req,timeout=15) as r:
        if r.status!=200:raise RuntimeError('License server HTTP '+str(r.status))
        data=json.loads(r.read(65536))
    if data.get('ok') is not True or data.get('service')!='aethexflow-license' or data.get('database_ready') is not True:raise RuntimeError('License health did not confirm a ready database.')
    log('LICENSE HEALTH OK: '+json.dumps({k:data.get(k) for k in ('service','version','revision','database_ready')}))
    log('This checks service and D1 health only. Test the actual licensed EXE using a registered product key on Windows.')


def version_resource(brand:Brand)->str:
    v=brand.version_tuple
    strings=',\n'.join(f'StringStruct({k!r},{value!r})' for k,value in brand.values().items())
    return f'''VSVersionInfo(ffi=FixedFileInfo(filevers={v!r},prodvers={v!r},mask=0x3f,flags=0x0,OS=0x40004,fileType=0x1,subtype=0x0,date=(0,0)),kids=[StringFileInfo([StringTable('040904B0',[{strings}])]),VarFileInfo([VarStruct('Translation',[1033,1200])])])\n'''


def should_skip(rel:Path)->bool:
    return any(p.lower() in SKIP_DIRS for p in rel.parts[:-1]) or rel.name.lower() in SECRET_NAMES or rel.name.startswith(('.env.','.dev.vars.')) or rel.suffix.lower() in SKIP_SUFFIX or rel.name=='.afx-extracted-sha256'


def collect_source(project:Path,entry:Path,dest:Path,brand:Brand,log):
    """Copy to isolated owner build stage; never mutate the original product."""
    if not entry.is_relative_to(project):raise ValueError('Entry not inside selected project')
    datas=[];local_names=set();total=0;known_gate=False;license_ids=set();source_files=[]
    for p in sorted(project.rglob('*')):
        if p.is_symlink():continue
        if not p.is_file():continue
        rel=p.relative_to(project)
        if should_skip(rel):continue
        if rel.name in ('afx_license_gate.py','afx_launcher.py','afx_build_brand.json','afx_version.txt','AethexFlow.ico','AethexFlow.License.dll'):
            if rel.name=='AethexFlow.License.dll':
                if hashlib.sha256(p.read_bytes()).hexdigest()!=DLL_HASH:raise RuntimeError('Project has a different licensing DLL. Review it before replacing.');
                continue
            if rel.name=='AethexFlow.ico':continue
            raise RuntimeError('Project has a reserved builder filename: '+str(rel))
        q=dest/rel;q.parent.mkdir(parents=True,exist_ok=True)
        if p.suffix.lower()=='.py':
            if p.name=='license_gate.py':
                digest=hashlib.sha256(p.read_bytes()).hexdigest()
                upgraded=hashlib.sha256((ROOT/'licensing/afx_license_gate.py').read_bytes()).hexdigest()
                if digest not in (GATE_HASH,upgraded):raise RuntimeError('Existing custom license_gate.py is different. Review its contract before adding a second gate.')
                known_gate=True;shutil.copy2(ROOT/'licensing/afx_license_gate.py',q)
            else:shutil.copy2(p,q)
            source_files.append(q);local_names.add(rel.parts[0] if len(rel.parts)>1 else q.stem)
            try:
                tree=ast.parse(q.read_text(encoding='utf-8-sig'),filename=str(q))
                for n in ast.walk(tree):
                    if isinstance(n,(ast.Assign,ast.AnnAssign)) and isinstance(n.value,ast.Constant) and isinstance(n.value.value,str):
                        targets=n.targets if isinstance(n,ast.Assign) else [n.target]
                        if any(isinstance(t,ast.Name) and t.id=='PRODUCT_ID' for t in targets):license_ids.add(n.value.value)
                    if isinstance(n,ast.Call) and isinstance(n.func,(ast.Name,ast.Attribute)) and ((isinstance(n.func,ast.Name) and n.func.id=='require_license') or (isinstance(n.func,ast.Attribute) and n.func.attr=='require_license')) and n.args and isinstance(n.args[0],ast.Constant) and isinstance(n.args[0].value,str):license_ids.add(n.args[0].value)
            except (SyntaxError,UnicodeError):
                if p==entry:raise
            continue
        # Keep resources; external tools/models and secrets remain outside the distribution.
        if p.name in ('requirements.txt','README.md','README.txt'):continue
        total+=p.stat().st_size
        if total>512*1024*1024:raise RuntimeError('Project data exceeds 512 MiB. Keep runtimes/models external or choose a narrower source project.')
        shutil.copy2(p,q);datas.append((str(q),str(rel.parent)))
    if known_gate and (not license_ids or license_ids!={brand.product_id}):raise RuntimeError('Existing license gate found but product ID is missing or does not match: '+', '.join(sorted(license_ids)))
    for p in source_files:
        if p.name=='license_gate.py':continue
        try:tree=ast.parse(p.read_text(encoding='utf-8-sig'))
        except (SyntaxError,UnicodeError):continue
        for n in ast.walk(tree):
            if isinstance(n,ast.ImportFrom) and n.module and n.module.split('.')[0]=='license_gate' and not known_gate:raise RuntimeError('App imports an unidentified license_gate module. Supply the original gate for review.')
            if isinstance(n,ast.Import) and any(a.name.split('.')[0]=='license_gate' for a in n.names) and not known_gate:raise RuntimeError('App imports an unidentified license_gate module.')
    main=dest/entry.relative_to(project)
    if main.parent!=dest:raise ValueError('Choose the actual entry directory as project root.')
    module=main.stem
    if not module.isidentifier():
        module='afx_target_entry';shutil.copy2(main,dest/(module+'.py'))
    if module in ('afx_license_gate','afx_launcher'):raise ValueError('Reserved entry name')
    if known_gate:log('Existing compatible AethexFlow gate retained and made embedded-DLL aware. Its per-export checks remain active.')
    reqs=parse_requirements(project/'requirements.txt')
    if not reqs:
        imported=set()
        for p in source_files:
            if p.name.startswith(('test_','verify_')):continue
            try:t=ast.parse(p.read_text(encoding='utf-8-sig'))
            except Exception:continue
            for n in ast.walk(t):
                if isinstance(n,ast.Import):imported.update(a.name.split('.')[0] for a in n.names)
                elif isinstance(n,ast.ImportFrom) and n.module and n.level==0:imported.add(n.module.split('.')[0])
        reqs=[IMPORT_TO_PIP.get(n,n) for n in sorted(imported-local_names-STDLIB_NAMES) if not n.startswith('_') and n!='afx_license_gate']
    log(f'Bundling {len(datas)} non-code resources ({total:,} bytes); model/runtime/cache/key files are not bundled.')
    return module,list(dict.fromkeys(reqs+['pyinstaller'])),datas


def write_launcher(stage:Path,module:str,brand:Brand):
    # The target module is not imported or executed until the existing licensing DLL returns valid=true.
    (stage/'afx_launcher.py').write_text(f'''import os, sys, runpy\nimport afx_license_gate\nPRODUCT_ID={brand.product_id!r}\nPRODUCT_NAME={brand.product_name!r}\nCOMPANY={brand.company!r}\nif __name__ == "__main__":\n    if not afx_license_gate.require_license(PRODUCT_ID, PRODUCT_NAME, gui=True):\n        raise SystemExit(1)\n    os.environ['AETHEXFLOW_PRODUCT_NAME']=PRODUCT_NAME\n    os.environ['AETHEXFLOW_COMPANY']=COMPANY\n    runpy.run_module({module!r}, run_name='__main__', alter_sys=True)\n''',encoding='utf-8')


def spec_text(stage:Path,module:str,brand:Brand,datas):
    exact=[(str(stage/'AethexFlow.License.dll'),'.')];datas=[*datas,(str(stage/'AethexFlow.ico'),'.'),(str(stage/'afx_build_brand.json'),'.')]
    hidden=[module,'afx_license_gate']
    if (stage/'license_gate.py').is_file():hidden.append('license_gate')
    return f'''# -*- mode: python ; coding: utf-8 -*-\na = Analysis([{str(stage/'afx_launcher.py')!r}], pathex=[{str(stage)!r}], binaries={exact!r}, datas={datas!r}, hiddenimports={hidden!r}, hookspath=[], hooksconfig={{}}, runtime_hooks=[], excludes=[], noarchive=False)\npyz = PYZ(a.pure)\nexe = EXE(pyz, a.scripts, a.binaries, a.datas, [], name={brand.app_filename!r}, debug=False, bootloader_ignore_signals=False, strip=False, upx=False, console={brand.console!r}, icon={str(stage/'AethexFlow.ico')!r}, version={str(stage/'afx_version.txt')!r})\n'''

class LicensedBuilder(SmartBuilderEngine):
    def inspect_project(self,path:Path):
        proj,entry,reqs=self.prepare_source(path);return proj,entry,reqs
    def build_licensed(self,source:Path,brand:Brand,log=print)->Path:
        if os.name!='nt':raise RuntimeError('Build on Windows using the installed compatible Python. No Windows EXE is claimed on this OS.')
        brand.validate();dll=integrity();proj,entry,_=self.prepare_source(source);dist=proj/'dist';dist.mkdir(exist_ok=True)
        log('Project: '+str(proj));log('D1 product: '+brand.product_id);log('License contract: '+LICENSE_ENDPOINT)
        with tempfile.TemporaryDirectory(prefix='afx_licensed_',dir=self.staging_dir) as name:
            stage=Path(name);module,reqs,datas=collect_source(proj,entry,stage,brand,log)
            shutil.copy2(dll,stage/'AethexFlow.License.dll');shutil.copy2(ROOT/'licensing/afx_license_gate.py',stage/'afx_license_gate.py');shutil.copy2(brand.icon,stage/'AethexFlow.ico')
            write_launcher(stage,module,brand)
            metadata={'product_id':brand.product_id,'entry_module':module,'branding':brand.values(),'dll_sha256':DLL_HASH}
            (stage/'afx_build_brand.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2),encoding='utf-8')
            (stage/'afx_version.txt').write_text(version_resource(brand),encoding='utf-8')
            spec=stage/'afx_licensed.spec';spec.write_text(spec_text(stage,module,brand,datas),encoding='utf-8')
            py=self._venv_for_reqs(reqs,log);self._install(py,reqs,proj,log)
            target=stage/'out';target.mkdir();cache_work=self.cache_root/'licensed-build'/hashlib.sha256((str(proj)+brand.product_id).encode()).hexdigest()[:16];cache_work.mkdir(parents=True,exist_ok=True)
            self._run([str(py),'-m','PyInstaller','--noconfirm','--distpath',str(target),'--workpath',str(cache_work),str(spec)],stage,log)
            built=target/(brand.app_filename+'.exe');self.verify_pe(built)
            self._run([str(py),str(ROOT/'verify_artifact.py'),str(built),str(stage/'afx_build_brand.json'),str(stage/'AethexFlow.ico')],stage,log)
            result=dist/built.name;shutil.copy2(built,result)
            sha=hashlib.sha256(result.read_bytes()).hexdigest();metadata['exe_sha256']=sha
            manifest=result.with_suffix('.build.json');manifest.write_text(json.dumps(metadata,ensure_ascii=False,indent=2),encoding='utf-8')
            log('BUILT AND PACKAGING VERIFIED: '+str(result));log('SHA256: '+sha);log('Activate this EXE using a test license for its registered product before shipping. Real server license and app behavior must be verified on Windows.')
            return result
