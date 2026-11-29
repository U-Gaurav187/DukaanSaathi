#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root=path.resolve(import.meta.dirname,'..');
const required=['README.md','PRODUCTION-READINESS.md','api/src/server.js','api/src/intent.js','api/src/speech.js','api/src/number-words.js','api/src/language-eval.js','api/test/voice-core.test.js','api/test/fixtures/multilingual-commands.json','web/index.html','web/app.js','web/styles.css','web/public/voice-core.js','web/public/service-worker.js','web/DEMO-SCRIPT.md','LANGUAGE-VALIDATION.md','LANGUAGE-SPEAKER-TEST.csv','db/init/001-bootstrap.sh','db/init/002-schema.sql','db/init/003-business-operations.sql','db/init/004-shop-profile.sql','db/init/005-customer-offline-ids.sql','db/init/006-payment-webhook-idempotency.sql','db/init/007-reminder-unknown-outcome.sql','api/src/numeric.js','api/test/numeric.test.js','ops/backup-postgres.sh','ops/restore-postgres.sh','ops/Caddyfile','SECURITY.md','.github/workflows/ci.yml','.github/dependabot.yml','docker-compose.yml','Dockerfile','.env.example'];
const missing=required.filter(file=>!fs.existsSync(path.join(root,file)));
if(missing.length){console.error(`Missing release files: ${missing.join(', ')}`);process.exit(1);}
const scanRoots=['api','web','db','ops','scripts','.github'];
const sourceFiles=[];
function collectFiles(directory){
  for(const entry of fs.readdirSync(path.join(root,directory),{withFileTypes:true})){
    const relative=path.join(directory,entry.name);
    if(entry.isDirectory()){
      if(['node_modules','dist','coverage','backups','.git'].includes(entry.name))continue;
      collectFiles(relative);
    }else sourceFiles.push(relative);
  }
}
for(const directory of scanRoots)collectFiles(directory);
sourceFiles.push('README.md','SECURITY.md','.env.example','package.json','docker-compose.yml','Dockerfile');
const rootPrivateEnvFiles=fs.readdirSync(root).filter(file=>file==='.env'||(file.startsWith('.env.')&&file!=='.env.example'));
const privateEnvFiles=[...rootPrivateEnvFiles,...sourceFiles.filter(file=>/(^|\/)\.env(?:\..+)?$/u.test(file)&&file!=='.env.example')];
if(privateEnvFiles.length){console.error(`Private environment files are not allowed in a release: ${privateEnvFiles.join(', ')}`);process.exit(1);}
const secretPatterns=[/sk-proj-[A-Za-z0-9_-]{24,}/u,/rzp_live_[A-Za-z0-9]{14,}/u,/ghp_[A-Za-z0-9]{30,}/u,/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u,/sb_secret_[A-Za-z0-9_-]{20,}/u];
const secretFindings=[];
for(const file of sourceFiles){
  const full=path.join(root,file);
  const stat=fs.statSync(full);
  if(stat.size>2_000_000||/\.(?:mp4|png|jpe?g|webp|woff2?|ttf|ico)$/iu.test(file))continue;
  const content=fs.readFileSync(full,'utf8');
  if(secretPatterns.some(pattern=>pattern.test(content)))secretFindings.push(file);
}
if(secretFindings.length){console.error(`Possible embedded credentials/private keys detected in: ${secretFindings.join(', ')}`);process.exit(1);}
const html=fs.readFileSync(path.join(root,'web/index.html'),'utf8');
const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]);
const idSet=new Set(ids);
const duplicateIds=[...new Set(ids.filter((id,index)=>ids.indexOf(id)!==index))];
const missingIds=[...new Set([...app.matchAll(/\$\(['"]([^'"]+)['"]\)/g)].map(match=>match[1]).filter(id=>!idSet.has(id)))];
if(duplicateIds.length||missingIds.length){console.error(JSON.stringify({duplicateIds,missingIds},null,2));process.exit(1);}
if(/\.innerHTML\s*=/.test(app)){console.error('Dynamic innerHTML assignment detected in web/app.js');process.exit(1);}
const syntaxFiles=['api/src/server.js','api/src/db.js','api/src/auth.js','api/src/crypto.js','api/src/intent.js','api/src/numeric.js','api/src/number-words.js','api/src/language-eval.js','api/src/speech.js','web/app.js','web/public/voice-core.js','web/public/service-worker.js','scripts/evaluate-language.mjs','scripts/smoke-deployment.mjs'];
for(const file of syntaxFiles)execFileSync(process.execPath,['--check',path.join(root,file)],{stdio:'pipe'});
const sw=fs.readFileSync(path.join(root,'web/public/service-worker.js'),'utf8');
if(!/dukaan-ledger-outbox/.test(sw)||!/dukaansaathi-server-shell-v8/.test(sw))throw new Error('Service worker cache or offline sync tag is not at the expected release version.');
process.stdout.write(`${JSON.stringify({ok:true,requiredFiles:required.length,htmlIds:ids.length,syntaxFiles:syntaxFiles.length,hasPackageLock:fs.existsSync(path.join(root,'package-lock.json')),privateEnvFiles:privateEnvFiles.length,secretScan:'passed',note:fs.existsSync(path.join(root,'package-lock.json'))?'Dependency lockfile found.':'No lockfile: transitive dependency versions are not yet reproducible.'},null,2)}\n`);

const shBin = process.platform === 'win32'
  ? (['C:\\Program Files\\Git\\bin\\sh.exe', 'C:\\Program Files\\Microsoft Visual Studio\\18\\Community\\Common7\\IDE\\CommonExtensions\\Microsoft\\TeamFoundation\\Team Explorer\\Git\\usr\\bin\\sh.exe'].find(p => fs.existsSync(p)) || 'sh')
  : 'sh';

for (const file of ['ops/backup-postgres.sh','ops/restore-postgres.sh','db/init/001-bootstrap.sh']) {
  try {
    execFileSync(shBin,['-n',path.join(root,file)],{stdio:'pipe'});
  } catch (err) {
    if (process.platform === 'win32' && err.code === 'ENOENT') {
      console.warn(`[WARN] Skipped shell syntax validation for ${file} on Windows (sh not in PATH)`);
    } else {
      throw err;
    }
  }
}
