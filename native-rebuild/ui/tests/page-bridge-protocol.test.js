// The page's send() allowlist (ui/bridge.js) and the host's parser
// (core/ui/page_bridge.cpp) are written separately. This test reads the C++
// table and checks both directions: every message the host accepts can be
// sent by the page, and every message the page sends is accepted by the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBridge} from '../bridge.js';
import {validExpandedLayout} from '../expanded-widgets.js';

const source = readFileSync(new URL('../../core/ui/page_bridge.cpp', import.meta.url), 'utf8');
const layoutSource = readFileSync(new URL('../../core/dynamic_island/expanded_widgets.h', import.meta.url), 'utf8');
const layoutConstants=new Map();
for(const [,name,expression] of layoutSource.matchAll(/inline constexpr unsigned (\w+)=([^;]+);/g)){
  const terms=expression.split('+').map(term=>term.trim());
  assert.ok(terms.every(term=>/^\d+$/.test(term)||layoutConstants.has(term)),`unrecognized layout limit: ${expression}`);
  layoutConstants.set(name,terms.reduce((value,term)=>value+(layoutConstants.has(term)?layoutConstants.get(term):Number(term)),0));
}
const exact = new Set([...source.matchAll(/\{\s*L"(v1\|[^"]*)"\s*,\s*PageCommand::\w+\s*\}/g)].map(m => m[1]));
const numeric = [...source.matchAll(/\{L"(v1\|[^"]*\|)",(\d+),(\d+|dynamic_island::ExpandedLayoutMaximum),PageCommand::\w+\}/g)]
  .map(m => ({prefix: m[1], min: Number(m[2]), max: m[3]==='dynamic_island::ExpandedLayoutMaximum'?layoutConstants.get('ExpandedLayoutMaximum'):Number(m[3])}));
const delay = source.match(/delayPrefix = L"(v1\|[^"]*\|)";[\s\S]*?if \(delay < (\d+) \|\| delay > (\d+)\)/);
numeric.push({prefix: delay[1], min: Number(delay[2]), max: Number(delay[3])});
// Drops carry files and go through postMessageWithAdditionalObjects, not send().
const dropMessages = ['v1|wallpaper|dropFiles'];

const maxNumberDigits = Number(source.match(/number\.empty\(\)\|\|number\.size\(\)>(\d+)/)[1]);
const hostAccepts = message => exact.has(message) || numeric.some(({prefix, min, max}) => {
  if (!message.startsWith(prefix)) return false;
  const digits = message.slice(prefix.length);
  if (digits.length > maxNumberDigits || !/^(0|[1-9]\d*)$/.test(digits)) return false;
  const value = Number(digits);
  if (value < min || value > max) return false;
  if (prefix === 'v1|dock|summonShortcut|') return hostSummonShortcut(value);
  return true;
});

// Evaluate the same shortcut predicates as the native host.
function shortcutPredicate(cpp, pattern) {
  const body = cpp.match(pattern)[1].replace(/const (int|bool|unsigned) /g, 'const ')
    .replace('code / 256', 'Math.trunc(code / 256)');
  return new Function('code', body);
}
const dockSource = readFileSync(new URL('../../core/dock/dock_model.cpp', import.meta.url), 'utf8');
const hostSummonShortcut = shortcutPredicate(dockSource, /bool ValidSummonShortcut\(unsigned code\) noexcept \{([\s\S]*?)\n\}/);

const pageSends = parts => {
  const sent = [];
  const ok = createBridge({postMessage: value => sent.push(value)}).send(...parts);
  return ok ? sent[0] : null;
};
const toParts = message => message.split('|').slice(1)
  .map(part => part === 'true' ? true : part === 'false' ? false : part);

test('the C++ table was read', () => {
  assert.ok(exact.size > 100, `exact commands: ${exact.size}`);
  assert.ok(numeric.length >= 16, `numeric command ranges: ${numeric.length}`);
  for (const message of dropMessages) assert.ok(exact.has(message), message);
});

test('every exact host command can be sent by the page', () => {
  for (const message of exact) {
    if (dropMessages.includes(message)) continue;
    assert.equal(pageSends(toParts(message)), message, message);
  }
});

test('numeric ranges agree at and beyond both ends', () => {
  for (const {prefix, min, max} of numeric) {
    // Per-style settings carry an extra word: v1|spectrum|blocks|barWidth|9.
    const words = prefix.split('|').slice(1, -1);
    if (prefix === 'v1|dock|summonShortcut|') continue;  // checked value by value below
    // Style values arrive from HTML select controls as decimal strings.
    const asInput = value => words[1] === 'style' ? String(value) : value;
    for (const value of [min, max]) {
      const message=pageSends([...words, asInput(value)]);
      if(prefix==='v1|dynamicIsland|expandedLayout|') {
        assert.equal(message!==null,validExpandedLayout(value),prefix+value);
        if(message!==null)assert.equal(hostAccepts(message),true,message);
      } else assert.equal(message,prefix+value,prefix+value);
    }
    for (const value of [min - 1, max + 1]) assert.equal(pageSends([...words, asInput(value)]), null, prefix + value);
  }
});

test('Dock summon shortcuts agree for every code', () => {
  for (let code = -1; code <= 4096; ++code) {
    assert.equal(pageSends(['dock', 'summonShortcut', code]) !== null, hostAccepts(`v1|dock|summonShortcut|${code}`), String(code));
  }
});

test('everything the page sends is accepted by the host', () => {
  const words = new Set(), numbers = new Set([0, 1, -1]);
  for (const message of exact) for (const part of message.split('|').slice(1)) words.add(part);
  for (const {prefix, min, max} of numeric) {
    for (const part of prefix.split('|').slice(1, -1)) words.add(part);
    for (const value of [min - 1, min, min + 1, max - 1, max, max + 1]) numbers.add(value);
  }
  // Names the page knows that the host table may not mention.
  const page = readFileSync(new URL('../legacy-command-protocol.js', import.meta.url), 'utf8');
  const protocol = readFileSync(new URL('../host-message-protocol.js', import.meta.url), 'utf8');
  // Command words live in the pure allowlist module; bridge.js only sends the
  // already encoded payload. Shared value tables live with the host validators.
  for (const m of page.matchAll(/['"]([A-Za-z][\w-]*)['"]/g)) words.add(m[1]);
  for (const m of protocol.matchAll(/^const (?:styles|themes|materials|cities) = \[([^\]]*)\]/gm))
    for (const w of m[1].matchAll(/"([^"]+)"/g)) words.add(w[1]);
  words.add('solid');
  const kinds = [...words], values = [...words, true, false, ...numbers];
  let accepted = 0;
  for (const kind of kinds) {
    const single = pageSends([kind]);
    if (single !== null) { ++accepted; assert.ok(hostAccepts(single), single); }
    for (const action of kinds) {
      const pair = pageSends([kind, action]);
      if (pair !== null) { ++accepted; assert.ok(hostAccepts(pair), pair); }
      for (const value of values) {
        const triple = pageSends([kind, action, value]);
        if (triple !== null) { ++accepted; assert.ok(hostAccepts(triple), triple); }
      }
    }
  }
  assert.ok(accepted > exact.size, `accepted ${accepted}`);
});

// The settings pages carry a third copy of each range: the slider or number
// field bounds, the state validator and the dock spacing list. Each must
// match the host's range for the command it sends.
test('settings page controls use the host ranges', () => {
  const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const host = Object.fromEntries(numeric.map(({prefix, min, max}) => [prefix, [min, max]]));
  const found = [];
  const expect = (where, prefix, min, max) => found.push({where, prefix, actual: [Number(min), Number(max)]});
  const dock = read('dock.js'), organizer = read('organizer.js'),
    icons = read('desktop-icons.js');
  const dockKey = {'dock-animation-duration': 'animationDuration', 'dock-icon-scale': 'iconScale', 'dock-bottom-offset': 'bottomOffset', 'dock-icon-spacing': 'iconSpacing',
    'dock-position-offset': 'positionOffset', 'dock-reflection-ratio': 'reflectionRatio', 'dock-reflection-transparency': 'reflectionTransparency',
    'dock-launchpad-scale': 'launchpadScale', 'dock-launchpad-icon-scale': 'launchpadIconScale'};
  for (const m of dock.matchAll(/rangeControl\('([\w-]+)',t\([^)]*\),[^,]+,(\d+),(\d+),/g))
    expect(`dock.js slider ${m[1]}`, `v1|dock|${dockKey[m[1]]}|`, m[2], m[3]);
  for (const m of dock.matchAll(/syncRange\('([\w-]+)',[^,]+,(\d+),(\d+),/g))
    expect(`dock.js sync ${m[1]}`, `v1|dock|${dockKey[m[1]]}|`, m[2], m[3]);
  for (const m of dock.matchAll(/inRange\(message\.(\w+),(\d+),(\d+)\)/g))
    if (host[`v1|dock|${m[1]}|`]) expect(`dock.js state ${m[1]}`, `v1|dock|${m[1]}|`, m[2], m[3]);
  for (const [id,key,label] of [['organizer-icon-scale','iconScale','icon scale'],
    ['organizer-icon-spacing','iconSpacing','icon spacing']]) {
    const range=organizer.match(new RegExp(`ettingsRange\\((?:root,)?'${id}',[^]*?\\?\\?\\d+,(\\d+),(\\d+),`));
    assert.ok(range,`organizer.js declares ${label} range`);
    expect(`organizer.js ${label}`, `v1|organizer|${key}|`, range[1], range[2]);
  }
  const delay = icons.match(/id="icons-delay" type="number" min="(\d+)" max="(\d+)"/);
  expect('desktop-icons.js delay', 'v1|icons|delay|', delay[1], delay[2]);
  assert.ok(found.length >= 19, `controls found: ${found.length}`);
  for (const {where, prefix, actual} of found) assert.deepEqual(actual, host[prefix], `${where} (${prefix})`);
});

test("a state batch validates its envelope and each snapshot, excluding nested batches and control messages",()=>{
  let listener,groups=0;
  const received=[];
  const bridge=createBridge({addEventListener:(type,fn)=>{if(type==="message")listener=fn;},
    removeEventListener:(type,fn)=>{if(fn===listener)listener=null;}});
  const stop=bridge.subscribe(m=>received.push(m),deliver=>{++groups;deliver();});
  const snapshot={version:1,type:"settings",clock:{enabled:true,style:"simple",material:"liquid-glass"},saved:true,error:""};
  const batch={version:1,type:"state-batch",items:[snapshot]};
  const navigate={version:1,type:"navigate",page:"taskbar"};
  const visibility={version:1,type:"visibility",visible:false,generation:3};
  for(const data of [{...batch,extra:true},{...batch,version:2},{...batch,items:{}},
    {...batch,items:[]},{...batch,items:Array(33).fill(snapshot)}])listener({data});
  assert.equal(groups,0);
  listener({data:{...batch,items:[batch,null,navigate,{...snapshot,saved:1},snapshot,visibility,
    {type:"window",version:1,fullscreen:true},{version:1,type:"unknown-state"}]}});
  assert.equal(groups,1);
  assert.deepEqual(received,[snapshot]);
  listener({data:navigate});
  listener({data:visibility});
  assert.deepEqual(received,[snapshot,navigate,visibility]);
  stop();
  assert.equal(listener,null);
});
