import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {productIcon, productName} from '../lume-brand.js';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url));
const text = path => read(path).toString('utf8');
const pngSize = (path, size) => {
  const png = read(path);
  assert.equal(png.toString('ascii', 12, 16), 'IHDR', path);
  assert.equal(png.readUInt32BE(16), size, path);
  assert.equal(png.readUInt32BE(20), size, path);
  assert.equal(png[25], 6, `${path} has an alpha channel`);
};

test('Silkdesk branding uses local transparent assets', () => {
  assert.equal(productName, 'Silkdesk');
  const page = text('ui/index.html');
  assert.match(page, /<title>Silkdesk<\/title>/);
  for (const size of [16, 32, 128]) {
    const asset = `assets/brand/silkdesk-${size}.png`;
    pngSize(`ui/${asset}`, size);
    assert.ok((size === 16 ? page : productIcon(size)).includes(asset));
  }
  pngSize('packaging/silkdesk-1024.png', 1024);
});

test('Windows icon includes a dedicated 16 px frame and remains at the existing resource path', () => {
  const ico = read('packaging/lume.ico');
  assert.equal(ico.readUInt16LE(2), 1);
  const count = ico.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < count; ++i) {
    const entry = 6 + i * 16;
    const size = ico[entry] || 256;
    sizes.push(size);
    assert.equal(ico[entry + 1] || 256, size);
    assert.equal(ico.readUInt16LE(entry + 6), 32);
    const offset = ico.readUInt32LE(entry + 12);
    assert.ok(offset >= 6 + count * 16 && offset + ico.readUInt32LE(entry + 8) <= ico.length);
    if (size === 16) {
      assert.equal(ico.readUInt32LE(offset), 40, '16 px frame is a Windows bitmap');
      assert.equal(ico.readUInt32LE(offset + 4), 16);
      assert.equal(ico.readUInt32LE(offset + 8), 32, 'includes the transparency mask');
    }
  }
  assert.deepEqual(sizes, [16, 20, 24, 32, 40, 48, 64, 128, 256]);
  const resource = text('platform/windows/lume_app.rc');
  assert.match(resource, /IDI_LUME_APP ICON "\.\.\/\.\.\/packaging\/lume\.ico"/);
  assert.match(resource, /VALUE "ProductName", "Silkdesk"/);
  const installer = text('packaging/LumeSetup.iss');
  assert.match(installer, /^AppName=Silkdesk\r?$/m);
  assert.match(installer, /^AppId=\{\{8B29B016-65A4-4F35-8F0A-F6D7B9C10101\}\r?$/m);
  assert.match(installer, /^DefaultDirName=D:\\lume\r?$/m);
  assert.ok(installer.includes('Filename: "{app}\\LumeShell.exe"'));
});
