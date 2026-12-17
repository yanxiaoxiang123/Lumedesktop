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

// Activate the original link nodes in place to keep the theme's cascade order.
// Styles and modules load together. A failed link can be retried on the next visit.
const styles = new WeakMap();
export function ensurePageStyles(document, bundle) {
  return Promise.all([...document.querySelectorAll('link[data-bundle="'+bundle+'"]')].map(link => {
    if (!styles.has(link)) {
      const ready = new Promise((resolve, reject) => {
        link.onload = () => {
          link.onload = link.onerror = null;
          resolve();
        };
        link.onerror = () => {
          link.onload = link.onerror = null;
          styles.delete(link);
          link.removeAttribute("href");
          reject(new Error("Stylesheet unavailable: " + link.dataset.url));
        };
        link.href = link.dataset.url;
      });
      styles.set(link, ready);
    }
    return styles.get(link);
  }));
}
