/* global __PAGE_JS__ */
// Classic scripts of the old static pages (js/shared/cd-footer.js, …) that a
// route still runs. Loaded in the given order, once per page load — their
// globals (window.CDFooter, …) then stay for every later visit.
const loaded = new Map(); // name → Promise

function loadOne(name) {
  if (!loaded.has(name)) {
    loaded.set(name, new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = __PAGE_JS__[name];
      el.async = false;
      el.onload = () => resolve();
      el.onerror = () => { loaded.delete(name); el.remove(); reject(new Error(`Không tải được ${name}.js`)); };
      document.body.appendChild(el);
    }));
  }
  return loaded.get(name);
}

// Sequential: a later script may read an earlier one's globals at load time.
export async function loadScripts(names) {
  for (const n of names) await loadOne(n);
}
