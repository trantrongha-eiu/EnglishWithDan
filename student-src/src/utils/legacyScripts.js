/* global __PAGE_JS__ */
// Classic scripts of the old static pages (js/shared/cd-footer.js, …) that a
// route still runs. Loaded once per page load — their globals
// (window.CDFooter, …) then stay for every later visit.
const loaded = new Map(); // name → Promise

function loadOne(name) {
  if (!loaded.has(name)) {
    loaded.set(name, new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = __PAGE_JS__[name];
      // Inserted scripts with async=false download in parallel but run in
      // insertion order — a later one may read an earlier one's globals.
      el.async = false;
      el.onload = () => resolve();
      el.onerror = () => { loaded.delete(name); el.remove(); reject(new Error(`Không tải được ${name}.js`)); };
      document.body.appendChild(el);
    }));
  }
  return loaded.get(name);
}

// All requested at once (they were fetched one after another: 15+ round trips
// before Reading/Listening could show anything); still run in the given order.
export function loadScripts(names) {
  return Promise.all(names.map(loadOne)).then(() => undefined);
}
