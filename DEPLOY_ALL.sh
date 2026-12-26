#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/platform"
node -e 'if(+process.versions.node.split(".")[0]<22)process.exit(1)'
npm install
npm run check
npm run check:attachments
npm run check:consolidated
if [[ "${1:-}" == '--check' ]]; then
  npm run deploy:all -- --recipes --check
  exit 0
fi
if [[ $# -ne 0 ]]; then echo 'Usage: bash DEPLOY_ALL.sh [--check]'; exit 2; fi
npx --no-install wrangler whoami
printf '%s\n' 'Deploy the four Workers and apply additive D1 schema and recipes. Verify the target account and resource IDs.'
read -r -p 'Type DEPLOY to proceed: ' answer
[[ "$answer" == DEPLOY ]] || { echo 'Cancelled.'; exit 0; }
npm run deploy:all -- --recipes
echo 'Deployment commands succeeded. Complete live verification in START_HERE.md.'
