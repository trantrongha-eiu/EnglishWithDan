'use strict';

// Progressive-render behaviour of dictionary-lookup.js: the Vietnamese
// meaning (Google Translate) must paint as soon as it returns, without
// waiting on the slower dictionaryapi.dev / MyMemory calls.
const { loadScript } = require('../helpers/loadScript');

function setupDom() {
  document.body.innerHTML = `
    <div id="dict-popup" class="hidden">
      <span id="dict-word"></span><span id="dict-phonetic"></span>
      <div id="dict-body"></div>
    </div>
    <div id="dict-vocab-modal" class="hidden"><div id="dict-vocab-book-list"></div>
      <input id="dict-new-book-name" /></div>
    <div id="lookup-container">the quick brown fox</div>`;
}

beforeAll(() => {
  window.escHtml = (s) => String(s == null ? '' : s);
  window.AuthService = { API: 'http://x/api', authHeader: () => ({}) };
  window.showVocabToast = () => {};
  loadScript('dictionary-lookup.js');
});

beforeEach(setupDom);

afterEach(() => { delete global.fetch; });

const flush = () => new Promise((r) => setTimeout(r, 0));

test('renders the meaning as soon as Google Translate returns, before the slow calls settle', async () => {
  let dictApiResolved = false;
  let myMemResolved = false;

  global.fetch = jest.fn((url) => {
    if (String(url).includes('translate.googleapis.com')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve([[['con cáo', 'fox', null, null, 1]]]) });
    }
    if (String(url).includes('dictionaryapi.dev')) {
      return new Promise((resolve) => setTimeout(() => { dictApiResolved = true; resolve({ ok: true, json: () => Promise.resolve(null) }); }, 5000));
    }
    // mymemory
    return new Promise((resolve) => setTimeout(() => { myMemResolved = true; resolve({ ok: true, json: () => Promise.resolve({ matches: [] }) }); }, 5000));
  });

  // window.setupDictionaryDouble binds a dblclick handler that calls the
  // internal lookupWord — drive it directly by faking a double-click with a
  // one-word selection.
  window.setupDictionaryDouble('lookup-container', 'test');
  window.getSelection = () => ({
    rangeCount: 1, isCollapsed: false, toString: () => 'fox',
    anchorNode: document.getElementById('lookup-container').firstChild,
  });
  const el = document.getElementById('lookup-container');
  el.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, clientX: 10, clientY: 10 }));

  await flush(); // Google's promise chain drains here; the 5s timers do NOT

  expect(dictApiResolved).toBe(false);
  expect(myMemResolved).toBe(false);
  expect(document.getElementById('dict-body').textContent).toContain('con cáo');
  expect(document.getElementById('dict-body').textContent).not.toContain('Đang tra');
});

// Task 1/2, Speaking and Noun Phrase course drag-to-classify/reorder tiles
// (.t1-chip, .t1-ord-row) set user-select:none so dragging doesn't also
// start a text selection — but that also blocks the browser's own native
// double-click word-selection, so window.getSelection() returns nothing
// there and the popup used to silently never open. Regression test for the
// caretRangeFromPoint fallback that fixes it.
test('falls back to caretRangeFromPoint when the target has user-select:none (drag tiles)', async () => {
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve([[['con cáo', 'fox', null, null, 1]]]) }));

  window.setupDictionaryDouble('lookup-container', 'test');
  // Selection API returns nothing — this is what really happens on a
  // user-select:none element, since the browser never lets a selection
  // form there in the first place.
  window.getSelection = () => ({ rangeCount: 0, isCollapsed: true, toString: () => '' });
  window.getComputedStyle = () => ({ userSelect: 'none' });

  const el = document.getElementById('lookup-container');
  const textNode = el.firstChild; // "the quick brown fox"
  document.caretRangeFromPoint = () => ({
    startContainer: textNode,
    startOffset: textNode.textContent.indexOf('fox') + 1, // land mid-word
  });

  el.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, clientX: 10, clientY: 10 }));
  await flush();

  expect(document.getElementById('dict-word').textContent).toBe('fox');
  expect(document.getElementById('dict-body').textContent).toContain('con cáo');
});

// "Nghĩa của tôi": the student types their own meaning; it shows first (with
// the dictionary's one kept as a chip), sticks for the next lookup, and a
// blank entry goes back to the dictionary's meaning.
test('student can set, reuse and clear their own meaning', async () => {
  localStorage.clear();
  global.fetch = jest.fn((url) => {
    if (String(url).includes('translate.googleapis.com')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve([[['cái hộp', 'box', null, null, 1]]]) });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
  });
  const el = document.getElementById('lookup-container');
  el.textContent = 'a big box';
  window.setupDictionaryDouble('lookup-container', 'test');
  window.getSelection = () => ({ rangeCount: 1, isCollapsed: false, toString: () => 'box', anchorNode: el.firstChild });
  const open = async () => {
    el.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, clientX: 10, clientY: 10 }));
    await flush(); await flush();
  };
  const primary = () => document.getElementById('dict-primary-meaning').textContent;
  const typeAndEnter = (v) => {
    document.querySelector('#dict-body .dict-edit-btn').click();
    const input = document.getElementById('dict-my-input');
    expect(document.getElementById('dict-my-edit').hidden).toBe(false);
    input.value = v;
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };

  await open();
  expect(primary()).toBe('cái hộp');
  expect(document.querySelector('#dict-body .dict-my-tag')).toBeNull();

  typeAndEnter('  thùng   đựng đồ ');
  expect(primary()).toBe('thùng đựng đồ');
  expect(document.querySelector('#dict-body .dict-my-tag')).not.toBeNull();
  expect(document.getElementById('dict-my-edit').hidden).toBe(true);
  const chips = [...document.querySelectorAll('#dict-body .dict-meaning-chip')].map((b) => b.dataset.meaning);
  expect(chips).toContain('cái hộp');
  expect(JSON.parse(localStorage.getItem('ewd_dict_my_meanings'))).toEqual({ box: 'thùng đựng đồ' });

  // Next lookup of the same word opens on the student's meaning.
  window.closeDictPopup();
  await open();
  expect(primary()).toBe('thùng đựng đồ');

  // Blank → back to the dictionary meaning.
  typeAndEnter('');
  expect(primary()).toBe('cái hộp');
  expect(document.querySelector('#dict-body .dict-my-tag')).toBeNull();
  expect(JSON.parse(localStorage.getItem('ewd_dict_my_meanings'))).toEqual({});
});

// Synced per account (/api/dictionary/my-meanings): the first lookup uploads
// meanings typed on this device before sync existed (never overwriting the
// server's), takes the server's list, and every edit is POSTed.
test('own meanings sync with the account', async () => {
  localStorage.clear();
  localStorage.setItem('ewd_dict_my_meanings', JSON.stringify({ cup: 'cốc', box: 'thùng cũ' }));
  const savedAuth = window.AuthService;
  window.AuthService = { API: 'http://x/api', authHeader: () => ({ Authorization: 'Bearer t' }),
    isLoggedIn: () => true, getUser: () => ({ _id: 'u-sync' }) };
  const posts = [];
  global.fetch = jest.fn((url, opts) => {
    url = String(url);
    if (url.includes('/dictionary/my-meanings')) {
      if (opts && opts.method === 'POST') {
        posts.push(JSON.parse(opts.body));
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, meanings: { box: 'cái thùng', cup: 'cốc' } }) });
    }
    if (url.includes('translate.googleapis.com')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve([[['cái hộp', 'box', null, null, 1]]]) });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
  });
  const el = document.getElementById('lookup-container');
  el.textContent = 'a big box';
  window.setupDictionaryDouble('lookup-container', 'test');
  window.getSelection = () => ({ rangeCount: 1, isCollapsed: false, toString: () => 'box', anchorNode: el.firstChild });
  const settle = async () => { for (let i = 0; i < 8; i++) await flush(); };
  el.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, clientX: 10, clientY: 10 }));
  await settle();

  expect(posts[0]).toEqual({ meanings: { cup: 'cốc', box: 'thùng cũ' }, onlyIfMissing: true });
  // The server's meaning wins and is painted into the open popup.
  expect(JSON.parse(localStorage.getItem('ewd_dict_my_meanings'))).toEqual({ box: 'cái thùng', cup: 'cốc' });
  expect(localStorage.getItem('ewd_dict_my_meanings_uid')).toBe('u-sync');
  expect(document.getElementById('dict-primary-meaning').textContent).toBe('cái thùng');

  // An edit is sent to the server and leaves nothing pending.
  document.querySelector('#dict-body .dict-edit-btn').click();
  const input = document.getElementById('dict-my-input');
  input.value = 'hộp các-tông';
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await settle();
  expect(posts[posts.length - 1]).toEqual({ meanings: { box: 'hộp các-tông' } });
  expect(JSON.parse(localStorage.getItem('ewd_dict_my_meanings_pending'))).toEqual({});

  // Logged out (or another account): this account's meanings stay hidden.
  window.AuthService = savedAuth;
  window.closeDictPopup();
  el.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, clientX: 10, clientY: 10 }));
  await settle();
  expect(document.getElementById('dict-primary-meaning').textContent).toBe('cái hộp');
});
