// Prepare the first page while the native parent remains hidden.
export async function prepareInitialView(root) {
  const document = root.ownerDocument;
  const view = document.defaultView;
  const pending = [...root.querySelectorAll("img")].map(image=>image.decode());
  await Promise.all([document.fonts.ready, ...pending]);
  // Let the decoded images and final styles reach the renderer before the
  // trusted native ready command permits the top-level window to be shown.
  await new Promise(resolve => view.requestAnimationFrame(resolve));
  await new Promise(resolve => view.requestAnimationFrame(resolve));
}
