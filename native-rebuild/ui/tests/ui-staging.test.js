import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,writeFile,access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const repo=fileURLToPath(new URL('../../../',import.meta.url));
const stageScript=path.join(repo,'native-rebuild/cmake/StageUi.cmake');

test('UI staging excludes browser evidence and removes artifacts from incremental output',async t=>{
  const artifacts=path.join(repo,'build-artifacts/ui-staging-tests');
  await mkdir(artifacts,{recursive:true});
  const root=await mkdtemp(path.join(artifacts,'case-'));
  const source=path.join(root,'source'),destination=path.join(root,'staged');
  const header=path.join(root,'generated/ui_integrity_manifest.h');
  const put=async(base,relative,text='fixture')=>{
    const file=path.join(base,relative);await mkdir(path.dirname(file),{recursive:true});await writeFile(file,text);
  };
  const run=()=>{
    const result=spawnSync(process.env.CMAKE||'cmake',[
      `-DUI_SOURCE=${source}`,`-DUI_DESTINATION=${destination}`,`-DUI_INTEGRITY_HEADER=${header}`,'-P',stageScript,
    ],{encoding:'utf8',windowsHide:true});
    assert.equal(result.status,0,result.error?.message||result.stderr||result.stdout);
  };
  const included=['index.html','app.js','assets/icons/example.png','assets/sources/example.md',
    'assets/icons/lume-rounded-v1/example-64.png','music-desktop.js','music-desktop-controller.js','music-desktop-protocol.js',
    'assets/fonts/anthropic/NotoSansSC-OFL.txt','assets/icons/island-compact/LUCIDE-LICENSE.txt'];
  const retired=['vendor/notes-editor/LICENSE.txt','vendor/notes-editor/editor.js','notes.js','notes.css',
    'radial.js','radial.css','minimize.js','compact-widgets.js','compact-widget-thumbnails.js',
    'island-preview-controller.js','dynamic-island-preview.html','assets/island-preview/test.webp',
    'assets/icons/lume-rounded-v1/example-256.png','assets/notifications/off-work-squidward.png',
    'assets/notifications/off-work-squidward.wav','assets/notifications/lume.png','daily-update-reminder.js','lume-modal.js',
    'assets/fonts/lume/inter.css','assets/fonts/lume/Inter-OFL.txt','assets/fonts/lume/inter-0.woff2',
    'assets/icons/lume-rounded-v1/clock-default-24.png','assets/icons/lume-rounded-v1/control-center-selected-72.png',
    'assets/icons/lume-rounded-v1/back.svg'];
  const excluded=[...retired,'build-artifacts/screenshots/new.png','test-results/example.png','playwright-report/report.html',
    'coverage/report.js','.cache/example.png','tests/fixture.js','tools/probe.js','node_modules/example/index.js',
    'music-visualizers/reference/verification/frame.png','music-effects/rain/evidence/frame.png',
    'music-visualizers/reference/source/editor.js','music.js','music.css','music.html','assets/music/forest.webp',
    'assets/icons/example.txt','vendor/example-LICENSE.txt'];
  for(const relative of [...included,...excluded])await put(source,relative);
  run();
  const manifest=await readFile(path.join(destination,'payload-manifest.txt'),'utf8');
  const integrity=await readFile(header,'utf8');
  assert.deepEqual(manifest.trim().split(/\r?\n/).sort(),[...included].sort());
  for(const relative of included)assert.equal(await readFile(path.join(destination,relative),'utf8'),'fixture');
  for(const relative of excluded){
    await assert.rejects(access(path.join(destination,relative)),{code:'ENOENT'});
    assert.ok(!integrity.includes(relative),'compiled integrity manifest excludes development files');
  }
  const stale=[...retired,'build-artifacts/old-browser/frame.png','music-visualizers/reference/verification/stale.png',
    'music.js','music.html','music-provider-account.js','music-provider-qr/vendor.js','assets/music/forest.webp',
    'account.js','settings-account-protocol.js','assets/black-texture.webp','assets/sources/settings-account-icons.md'];
  for(const relative of stale)await put(destination,relative,'stale evidence');
  await put(source,'build-artifacts/new-browser/extra.png');
  run();
  for(const relative of stale)await assert.rejects(access(path.join(destination,relative)),{code:'ENOENT'});
  assert.equal(await readFile(path.join(destination,'payload-manifest.txt'),'utf8'),manifest);
  assert.equal(await readFile(header,'utf8'),integrity,'new test evidence cannot change the product identity');
  t.diagnostic(`UI staging fixture: ${root}`);
});
