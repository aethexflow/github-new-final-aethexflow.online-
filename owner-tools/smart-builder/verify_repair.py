"""Repair-specific regression checks. No browser launch, remote mutation or Windows compilation."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os, zipfile, json, subprocess
from unittest.mock import patch
from runtime_discovery import is_device_url, python_candidates
from deploy_core import CloudflareDeployer, DeploySettings
from project_io import locate_deploy
from builder_core import SmartBuilderEngine

root=Path(__file__).resolve().parent
project=root.parents[1]
assert locate_deploy(project)==project
assert is_device_url('https://dash.cloudflare.com/oauth2/device')
assert not is_device_url('https://dash.cloudflare.com.evil.invalid/oauth2/device')
assert not is_device_url('https://dash.cloudflare.com@evil.invalid/oauth2/device')
with TemporaryDirectory() as td:
    cloud=CloudflareDeployer(Path(td))
    calls=[];browser=[];links=[];logs=[]
    cloud.login_wrangler=lambda *a:['node','wrangler.js']
    def run(args,cwd,env,log,stdin=None):
        calls.append(args)
        if 'login' in args:
            log('Please visit:')
            log('  \x1b[34mhttps://dash.cloudflare.com/oauth2/device\x1b[0m')
            log('TEST_ONLY_CODE')
            log('Successfully logged in.')
    cloud.run=run
    with patch('deploy_core.open_browser',lambda url,exe: browser.append((url,exe))):
        cloud.login(project,DeploySettings(browser='test-browser.exe'),logs.append,links.append)
    assert calls==[['node','wrangler.js','login','--device','--browser=false'],['node','wrangler.js','whoami']]
    assert browser==[('https://dash.cloudflare.com/oauth2/device','test-browser.exe')]
    assert links==['https://dash.cloudflare.com/oauth2/device']
    settings=DeploySettings(d1_id='a'*36,d1_name='demo',kv_id='b'*32,r2_bucket='test-bucket')
    assert settings.env()['AF_D1_NAME']=='demo'
    assert settings.env()['AF_R2_BUCKET']=='test-bucket'
    assert 'demo' in cloud.report(project,settings)
    # CLI deployment gates must not require Python desktop test dependencies.
    calls.clear();cloud.install=lambda *a:None;cloud.npm=lambda:['npm'];cloud.wrangler=lambda r:['node','wrangler.js']
    cloud.deploy(project,settings,logs.append)
    assert ['node','wrangler.js','d1','info','demo'] in calls
    assert ['node','wrangler.js','r2','bucket','info','test-bucket'] in calls
    assert not any('check:connect' in c or 'check:workflow' in c for c in calls)
    assert calls[-1]==['npm','run','deploy:all','--','--recipes']
assert python_candidates()
print('PASS: nested project detection, official OAuth device URL validation, browser selection and callback, account preflight, deployment independent of desktop tests, installed Python discovery.')
