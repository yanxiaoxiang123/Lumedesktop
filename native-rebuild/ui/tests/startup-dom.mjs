import assert from "node:assert/strict";

const flushMicrotasks = async () => {
  for (let index = 0; index < 8; index++) await Promise.resolve();
};

// jsdom supplies the DOM but not these browser rendering APIs. Keep their
// completion explicitly controlled so a failed or skipped startup cannot be
// mistaken for a passing interaction test.
export function installStartupBrowserApis(view) {
  if (typeof view.matchMedia !== "function") view.matchMedia = query => {
    const result = new view.EventTarget();
    result.media = String(query);
    result.matches = Boolean(globalThis.matchMedia?.(query)?.matches);
    result.onchange = null;
    result.addListener = listener => result.addEventListener("change", listener);
    result.removeListener = listener => result.removeEventListener("change", listener);
    return result;
  };
  const frames = [], decoded = [];
  let resolveFonts;
  const fontsReady = new Promise(resolve => { resolveFonts = resolve; });
  const fonts = new view.EventTarget();
  fonts.ready = fontsReady;
  Object.defineProperty(view.document, "fonts", {
    configurable: true,
    value: fonts,
  });
  view.HTMLImageElement.prototype.decode = function () {
    decoded.push(this.src);
    return Promise.resolve();
  };
  view.Element.prototype.getAnimations = () => [];
  view.requestAnimationFrame = callback => frames.push(callback);

  return async (commands, connected = true) => {
    const readyCount = () => commands.filter(message => message === "v1|ready").length;
    await flushMicrotasks();
    assert.equal(readyCount(), 0, "ready waits for the initial fonts");
    const expectedArt = ["hero", "controls", "controls", "controls", "controls", "skyline"]
      .map(name => new URL("assets/manager-y2k/" + name + ".webp", view.document.baseURI).href);
    assert.deepEqual(decoded, expectedArt, "ready waits for all manager art and no wallpaper covers");
    assert.equal(view.document.querySelectorAll(".wallpaper-detail img, .wallpaper-card img").length, 0,
      "startup does not decode wallpaper covers before the library arrives");
    for (const page of ["wallpaperLocal","desktopBeauty","widgets","applicationSettings"])
      assert.ok(view.document.querySelector(`.lume-nav-link[data-view="${page}"]`),
        `${page} navigation is ready before the first snapshot arrives`);
    assert.equal(frames.length, 0, "render frames cannot precede resources");
    resolveFonts();
    await flushMicrotasks();
    assert.equal(frames.length, 1, "startup requests its first render frame");
    frames.shift()(16);
    await flushMicrotasks();
    assert.equal(readyCount(), 0, "one render frame cannot signal ready");
    assert.equal(frames.length, 1, "startup requests its second render frame");
    frames.shift()(32);
    await flushMicrotasks();
    assert.equal(readyCount(), connected ? 1 : 0,
      "connected DOM interactions require exactly one completed manager ready command");
    assert.doesNotMatch(view.document.querySelector("#notice").textContent,
      /界面资源加载失败/, "startup errors must fail the integration runner");
  };
}
