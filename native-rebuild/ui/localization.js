let language = "zh-CN";
let convertTraditional;
let loading, attempt=0;
const traditionalCache = new Map();

export const languageReady = value => value !== "zh-TW" || !!convertTraditional;

// Load the dictionary and build the conversion trie only on first use. Keep
// translation synchronous within a render and share an in-flight request.
export function prepareLanguage(value) {
  if (languageReady(value)) return Promise.resolve();
  if (!loading) {
    // Chromium caches a failed dynamic import for the lifetime of the page.
    // A retry uses a new local URL, while concurrent requests share one promise.
    const source=attempt++ ? "./vendor/opencc-js.js?retry="+attempt : "./vendor/opencc-js.js";
    loading = import(source).then(({Converter}) => {
      convertTraditional = Converter({from:"cn",to:"tw"});
    }).finally(() => { loading = null; });
  }
  return loading;
}

export function localizeChinese(value, locale = language) {
  if (locale !== "zh-TW" || typeof value !== "string" || !value) return value;
  if (traditionalCache.has(value)) return traditionalCache.get(value);
  const converted = convertTraditional(value);
  if (traditionalCache.size >= 512) traditionalCache.delete(traditionalCache.keys().next().value);
  traditionalCache.set(value, converted);
  return converted;
}

// Persistence and rendering belong to the caller; only explicit UI copy is translated.
export function setLanguage(value) {
  language = value === "en" || value === "zh-TW" ? value : "zh-CN";
  return language;
}

export function getLanguage() {
  return language;
}

export function t(chinese, english = chinese) {
  return language === "en" ? english : localizeChinese(chinese);
}
