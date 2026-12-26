"""Command-line and .cmd entry points share the identical builder engine."""
import argparse
from pathlib import Path
from builder_core import SmartBuilderEngine
from deploy_core import CloudflareDeployer, DeploySettings

def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['login','check','deploy','build-aethi','publish','verify','build-exe'])
    parser.add_argument('source',type=Path,nargs='?',default=Path(__file__).resolve().parents[2])
    parser.add_argument('--python',default='')
    parser.add_argument('--browser',default='')
    parser.add_argument('--yes',action='store_true')
    parser.add_argument('--compiler',choices=['pyinstaller','nuitka'],default='pyinstaller')
    args=parser.parse_args(argv)
    engine=SmartBuilderEngine();cloud=CloudflareDeployer(engine.cache_root);settings=DeploySettings(browser=args.browser,python_path=args.python)
    try:
        if args.action=='build-exe': engine.build(args.source,args.compiler,print,args.python);return 0
        root=cloud.resolve(args.source)
        if root is None: raise ValueError('AethexFlow deployment project not found.')
        if args.action=='build-aethi': engine.build_aethi(root,print,args.python);return 0
        print(cloud.report(root,settings))
        if args.action in ('deploy','publish') and not args.yes:
            prompt='Type DEPLOY to apply Workers and D1 changes: ' if args.action=='deploy' else 'Type PUBLISH to replace the public executable (only after Windows verification): '
            required='DEPLOY' if args.action=='deploy' else 'PUBLISH'
            if input(prompt).strip()!=required: print('Cancelled.');return 2
        getattr(cloud,args.action)(root,settings,print)
        return 0
    except Exception as exc:
        print('[FAILED]',exc);return 1
