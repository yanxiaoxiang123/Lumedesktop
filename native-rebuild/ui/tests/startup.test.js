import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareInitialView } from "../startup.js";

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function fixture(images = []) {
  const font = deferred(), frames = [];
  const root = {
    ownerDocument: {
      fonts: { ready: font.promise },
      defaultView: {
        requestAnimationFrame(callback) { frames.push(callback); },
      },
    },
    querySelectorAll(selector) { return selector === "img" ? images : []; },
  };
  return { root, font, frames };
}
async function microtasks() { for (let i = 0; i < 8; i++) await Promise.resolve(); }

test("first-view readiness waits for decoded images and fonts, then two frames", async () => {
  const image = deferred(), decoded = [];
  const cover = { src: "assets/initial.webp", decode: () => { decoded.push("assets/initial.webp"); return image.promise; } };
  const state = fixture([cover]);
  let ready = false;
  const preparation = prepareInitialView(state.root).then(() => { ready = true; });
  await microtasks();
  assert.deepEqual(decoded, ["assets/initial.webp"]);
  assert.equal(ready, false);
  state.font.resolve();
  await microtasks();
  assert.equal(state.frames.length, 0);
  image.resolve();
  await microtasks();
  assert.equal(ready, false);
  assert.equal(state.frames.length, 1);
  state.frames.shift()(16);
  await microtasks();
  assert.equal(ready, false);
  assert.equal(state.frames.length, 1);
  state.frames.shift()(32);
  await preparation;
  assert.equal(ready, true);
});

test("a broken initial image is not silently called ready", async () => {
  const image = deferred();
  const state = fixture([{ src: "assets/initial.webp", decode: () => image.promise }]);
  const preparation = prepareInitialView(state.root);
  state.font.resolve();
  image.reject(new Error("decode failed"));
  await assert.rejects(preparation, /decode failed/);
  assert.equal(state.frames.length, 0);
});

test("ordinary inline images also finish decoding before first show", async () => {
  const inline = deferred();
  const state = fixture([{ decode: () => inline.promise }]);
  const preparation = prepareInitialView(state.root);
  state.font.resolve();
  await microtasks();
  assert.equal(state.frames.length, 0);
  inline.resolve();
  await microtasks();
  state.frames.shift()(16);
  await microtasks();
  state.frames.shift()(32);
  await preparation;
});
