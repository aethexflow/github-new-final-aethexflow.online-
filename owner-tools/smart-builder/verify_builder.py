"""Offline orchestration contract checks; no real Cloudflare or Windows commands."""
import json, subprocess, tempfile, shutil, sys
from pathlib import Path
from unittest.mock import patch
from Release_Builder import ReleaseRunner,SafeSettings,Cancelled,project_details
from project_io import digest_file,unpack_project,locate_deploy
from builder_core import SmartBuilderEngine

archive=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[2]
fixture_env={'NEXT_D1_NAME':'aethexflow-next-fixture','NEXT_D1_ID':'12345678-1234-1234-1234-123456789abc','NEXT_KV_ID':'f'*32,'NEXT_R2_BUCKET':'aethexflow-next-fixture','NEXT_PUBLIC_DOMAIN':'frontend.example.invalid','NEXT_OWNER_DOMAIN':'owner.example.invalid','OWNER_PASSWORD':'fixture-password','NEXT_RATE_SECRET':'r'*32,'NEXT_ADMIN_KEY':'a'*32}
with tempfile.TemporaryDirectory(prefix='release-builder-test-') as tmp, patch.dict('os.environ',fixture_env):
    t=Path(tmp);root=locate_deploy(unpack_project(archive,t/'staging')) if archive.is_file() else locate_deploy(archive)
    if root and archive.is_dir():
        # Copy only source markers; fixture must never modify an existing user's dist.
        work=t/'source';shutil.copytree(root,work,ignore=shutil.ignore_patterns('node_modules','.git','.venv','dist','build','.env','.generated'));root=work
    assert root is not None
    d=project_details(root,SafeSettings())
    assert d['aethi']=='1.8.0' and d['database']=='aethexflow-next-fixture'
    print('PASS: isolated project selection, version and target configuration')
    class Cloud:
        def __init__(self,fail=None):self.calls=[];self.fail=fail
        def resolve(self,p):return root
        def report(self,*a):return 'fixture account'
        def node(self):return 'node'
        def npm(self):return ['npm']
        def install(self,*a):self.calls.append('install')
        def check(self,*a):
            self.calls.append('check')
            if self.fail=='check':raise RuntimeError('fixture source check failed')
        def wrangler(self,r):return ['node','wrangler.js']
        def login_wrangler(self,*args):return ['node','auth-wrangler.js']
        def run(self,args,*a,**k):
            if any('next-platform/deploy.mjs' in str(a).replace('\\','/') for a in args):stage='deploy'
            elif any('publish-aethi.mjs' in str(a) for a in args):stage='publish'
            elif any('VERIFY_LIVE' in s for s in args):stage='verify'
            else:stage=' '.join(args)
            self.calls.append(stage)
            if self.fail==stage:raise RuntimeError('fixture failure at '+stage)
        def login(self,*a):raise AssertionError('No login expected for fixture')
    class Engine:
        def __init__(self):self.builds=0
        def build_aethi(self,root,log,python):
            self.builds+=1
            f=root/'aethi-desktop/dist/Aethi.exe';f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(b'new verified build')
            return f
    def fake_check(exe,version):
        assert version=='1.8.0'
        if exe.read_bytes()==b'old':raise RuntimeError('old fixture')
        return digest_file(exe)
    def fixture(exe,approve=True,fail=None,mismatch=False,website_only=False):
        dist=root/'aethi-desktop/dist/Aethi.exe';dist.unlink(missing_ok=True)
        engine=Engine();cloud=Cloud(fail);verified=[]
        def download(site,sha,size):
            assert sha==digest_file(dist) and size==dist.stat().st_size
            verified.append('hash')
        runner=ReleaseRunner(engine,cloud,lambda m:None,lambda n:None,lambda m:approve,fake_check,download)
        with patch.dict('os.environ',{'NEXT_D1_ID':'bad'} if mismatch else {}):
            try:runner.run(archive,exe,SafeSettings(),website_only=website_only);outcome='ok'
            except Cancelled:outcome='cancel'
            except RuntimeError:outcome='failed'
        return engine,cloud,verified,outcome
    existing=t/'Existing_Aethi.exe';existing.write_bytes(b'compatible fixture')
    eng,cloud,v,outcome=fixture(existing)
    assert outcome=='ok' and eng.builds==0 and not v and cloud.calls.index('deploy')<cloud.calls.index('publish')<cloud.calls.index('verify')
    assert existing.read_bytes()==b'compatible fixture'
    print('PASS: compatible executable reused; deploy -> R2 -> live/hash verification in order')
    existing.write_bytes(b'old')
    eng,cloud,v,outcome=fixture(existing)
    assert outcome=='ok' and eng.builds==1 and not v and existing.read_bytes()==b'old'
    print('PASS: incompatible executable rebuilt; original preserved')
    for fail,mismatch,approve,expected in [(None,False,False,'cancel'),('check',False,True,'failed'),(None,True,True,'failed'),('deploy',False,True,'failed')]:
        eng,cloud,v,outcome=fixture(None,approve,fail,mismatch)
        assert outcome==expected and 'publish' not in cloud.calls and not v
        if fail!='deploy':assert 'deploy' not in cloud.calls
    print('PASS: cancelled approval, source failure, invalid D1 UUID and Worker failure prevent R2 publication')
    eng,cloud,v,outcome=fixture(None,website_only=True)
    assert outcome=='ok' and eng.builds==0 and 'deploy' in cloud.calls and 'publish' not in cloud.calls and 'verify' in cloud.calls and not v
    print('PASS: website-only deployment performs no EXE build, upload or download check')
    with patch.dict('os.environ',{'AF_RATE_SECRET':'existing-secret','AETHI_WORKERS_AI_MODELS':'custom-model-list'}):
        env=SafeSettings().env()
        assert env['AF_RATE_SECRET']=='existing-secret' and env['AETHI_WORKERS_AI_MODELS']=='custom-model-list'
    print('PASS: existing app secrets preserved and configured model list unchanged')
