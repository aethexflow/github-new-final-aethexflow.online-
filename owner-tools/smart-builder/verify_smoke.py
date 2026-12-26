"""Local package/cache safety and real command construction checks (no remote mutation)."""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib, os, zipfile, sqlite3
from builder_core import SmartBuilderEngine
from deploy_core import CloudflareDeployer, DeploySettings
from project_io import unpack_project

root=Path(__file__).resolve().parent
package=root.parents[1]
with TemporaryDirectory() as td:
    temp=Path(td);engine=SmartBuilderEngine(temp/'cache');cloud=CloudflareDeployer(engine.cache_root)
    assert cloud.resolve(package)==package
    settings=DeploySettings(); env=settings.env()
    assert env['AF_BRAIN_MODEL']=='@cf/google/gemma-4-26b-a4b-it'
    assert env['AF_ROUTER_MODEL']=='@cf/zai-org/glm-4.7-flash'
    assert env['AF_VISION_MODELS']==env['AF_BRAIN_MODEL']
    assert 'aethexflow_admin_db' in cloud.report(package,settings)
    # Actual project archive detection and preservation of existing build output.
    z=temp/'sample.zip'
    with zipfile.ZipFile(z,'w') as f:
        f.writestr('sample/main.py','import requests\nprint("hello")\n');f.writestr('sample/requirements.txt','requests>=2.0\n')
    project,entry,reqs=engine.prepare_source(z);assert entry.name=='main.py' and reqs==['requests>=2.0']
    (project/'dist').mkdir();(project/'dist/kept.txt').write_text('existing output')
    again,_,_=engine.prepare_source(z);assert again==project and (again/'dist/kept.txt').read_text()=='existing output'
    bad=temp/'bad.zip'
    with zipfile.ZipFile(bad,'w') as f:f.writestr('../outside.txt','bad')
    try:unpack_project(bad,engine.staging_dir)
    except ValueError:pass
    else:raise AssertionError('Unsafe ZIP path was not rejected')
    # Test command choreography only, never invoke Wrangler against production.
    calls=[]
    cloud.run=lambda args,cwd,env,log,stdin=None:calls.append((list(args),cwd,env,stdin))
    cloud.node=lambda:'node';cloud.npm=lambda:['npm'];cloud.wrangler=lambda r:['node','wrangler.js']
    cloud.check(package,settings,lambda _:None)
    assert calls[-1][0]==['npm','run','deploy:all','--','--recipes','--check']
    assert not any(c[0]==['npm','run','deploy:all','--','--recipes'] for c in calls)
    calls.clear();cloud.deploy(package,settings,lambda _:None)
    assert ['node','wrangler.js','whoami'] in [c[0] for c in calls]
    assert calls[-1][0]==['npm','run','deploy:all','--','--recipes']
    assert calls[-1][2]['AF_PUBLIC_CHAT']=='true'
    assert calls[-1][2]['AF_ROUTER_MODEL']=='@cf/zai-org/glm-4.7-flash'
    print('PASS: package detection, model settings, persistent extraction, ZIP traversal rejection, deploy/dry-run command construction (fixture, no remote access).')
    sql=package/'AethexFlow_D1_Recipes.sql';db=sqlite3.connect(':memory:');db.executescript((package/'platform/gateway/schema.sql').read_text());db.executescript(sql.read_text());db.executescript(sql.read_text())
    assert db.execute('SELECT COUNT(*) FROM aethi_recipes').fetchone()[0]==56
    assert db.execute('SELECT COUNT(*) FROM aethi_recipe_sources').fetchone()[0]==39
    assert hashlib.sha256(sql.read_bytes()).hexdigest()=='f3ba2117d7d9e4ae157c1bf587652102aa55308134d6a85c1a762a97ea35be7e'
    print('PASS: bundled D1 recipe integrity and duplicate-safe import.')
