/**
 * @jest-environment jsdom
 */
// Smoke test for the 🎁 on the walking linh thú (js/shared/pets.js): it
// renders from API data and reacts to clicks without throwing.
const fs = require('fs');
const path = require('path');

const load = (rel) => {
  new Function(fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8'))();
};
const flush = () => new Promise(r => setTimeout(r, 0));

function mockFetch(routes) {
  const calls = [];
  global.fetch = jest.fn((url, opts = {}) => {
    const key = (opts.method || 'GET') + ' ' + url.replace(/^.*\/api/, '');
    calls.push(key);
    const body = routes[key] || { success: false };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
  });
  return calls;
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.body.className = 'has-global-nav';
  delete window.Pets;
  window.showToast = jest.fn();
  window.AuthService = {
    API: 'http://x/api', authHeader: () => ({}), isLoggedIn: () => true,
    getUser: () => ({ id: 'u1', role: 'student' }),
  };
  window.matchMedia = () => ({ matches: true }); // reduced motion: no rAF loop
  localStorage.clear();
});

test('the walking pet carries a 🎁 when ready and opens it on click', async () => {
  const calls = mockFetch({
    'GET /shop/pet': { success: true, activePet: 'meo', gift: 'ready' },
    'POST /shop/pet-gift': { success: true, flames: 3, item: { key: 'cake', name: 'Bánh Kem Úp Mặt', emoji: '🎂', qty: 1 }, wallet: 13, petId: 'meo' },
  });
  const opened = jest.fn();
  document.addEventListener('ews:pet-gift', opened);
  load('js/shared/pets.js');
  await flush(); await flush();
  const pet = document.querySelector('.ews-pet');
  expect(pet).not.toBeNull();
  expect(pet.classList.contains('has-gift')).toBe(true);

  pet.click();
  await flush(); await flush();
  expect(calls).toContain('POST /shop/pet-gift');
  expect(pet.classList.contains('has-gift')).toBe(false);
  expect(document.querySelector('.ews-pet-bubble').textContent).toContain('+3 🔥');
  expect(opened).toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem('ews-pet-v1'))).toMatchObject({ id: 'meo', u: 'u1', gift: 'claimed' });
});

test('up to 3 pets walk: the leader carries the 🎁, a companion gets its own 🍪', async () => {
  const calls = mockFetch({
    'GET /shop/pet': { success: true, activePet: 'meo', gift: 'ready', lv: 1, treats: 2, acc: 'ac_bow', walk: [{ id: 'shiba', lv: 3, acc: 'ac_nonla' }, { id: 'cut', lv: 1 }, { id: 'cao', lv: 1 }] },
    'POST /shop/use': { success: true, owned: 1, petId: 'shiba', xpGain: 10, lv: { level: 3, xp: 50, from: 40, next: 80 } },
  });
  load('js/shared/pets.js');
  await flush(); await flush();
  const pets = [...document.querySelectorAll('#ews-pet-layer .ews-pet')];
  expect(pets.map(p => p.dataset.pet)).toEqual(['meo', 'shiba', 'cut']); // never more than 3
  expect(document.querySelectorAll('#ews-pet-layer').length).toBe(1);
  // each wears its own 🎀
  expect(pets[0].querySelector('.pt-acc-ac_bow')).not.toBeNull();
  expect(pets[1].querySelector('.pt-acc-ac_nonla')).not.toBeNull();
  expect(pets[2].querySelector('.pt-acc')).toBeNull();
  expect(pets[0].classList.contains('has-gift')).toBe(true);
  expect(pets[1].classList.contains('has-gift')).toBe(false);

  // A companion's click never opens the leader's gift — it offers the 🍪
  pets[1].click();
  expect(calls).not.toContain('POST /shop/pet-gift');
  const bubbles = document.querySelectorAll('.ews-pet-bubble');
  expect(bubbles).toHaveLength(3);
  const feed = bubbles[1].querySelector('.ews-pet-feed');
  expect(feed).not.toBeNull();
  feed.click();
  await flush(); await flush();
  const use = global.fetch.mock.calls.find(([u, o]) => /\/shop\/use$/.test(u) && o.method === 'POST');
  expect(JSON.parse(use[1].body)).toEqual({ key: 'petTreat', petId: 'shiba' });

  // 💤 rests all of them
  pets[2].click();
  bubbles[2].querySelector('.ews-pet-rest').click();
  expect(document.getElementById('ews-pet-layer')).toBeNull();
});

test('🌿 Nhân Sâm gets its own "Cho ăn" button and is sent as petGinseng', async () => {
  mockFetch({
    'GET /shop/pet': { success: true, activePet: 'meo', gift: 'none', lv: 1, treats: 0, ginseng: 2 },
    'POST /shop/use': { success: true, key: 'petGinseng', owned: 1, petId: 'meo', xpGain: 20, lv: { level: 2, xp: 20, from: 15, next: 35 } },
  });
  load('js/shared/pets.js');
  await flush(); await flush();
  document.querySelector('.ews-pet').click();
  const btns = [...document.querySelectorAll('.ews-pet-bubble .ews-pet-feed')];
  expect(btns.map(b => b.dataset.food)).toEqual(['petGinseng']); // no 🍪 owned → no cookie button
  expect(btns[0].textContent).toContain('còn 2');
  btns[0].click();
  await flush(); await flush();
  const use = global.fetch.mock.calls.find(([u, o]) => /\/shop\/use$/.test(u) && o.method === 'POST');
  expect(JSON.parse(use[1].body)).toEqual({ key: 'petGinseng', petId: 'meo' });
  expect(document.querySelector('.ews-pet-cookie, .ews-pet-pop')).not.toBeNull();
});

test('pets stay on practice screens and hide only in exam mode', async () => {
  mockFetch({ 'GET /shop/pet': { success: true, activePet: 'meo', gift: 'none', walk: [{ id: 'shiba', lv: 1 }] } });
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
  window.history.pushState({}, '', '/app/reading');
  let act = null;
  window.EwdActivity = { get: () => act };
  window.__ewsExamActive = () => true; // stale from the last test: ignored on R/L
  load('js/shared/pets.js');
  for (let i = 0; i < 10; i++) await Promise.resolve();
  const layer = () => document.getElementById('ews-pet-layer');
  expect(layer().style.display).toBe('');
  act = { skill: 'reading', mode: 'practice' };
  jest.advanceTimersByTime(700);
  expect(layer().style.display).toBe('');
  act = { skill: 'reading', mode: 'simulation' };
  jest.advanceTimersByTime(700);
  expect(layer().style.display).toBe('none');
  // Elsewhere the page's own flag decides (Writing/Speaking test screens)
  window.history.pushState({}, '', '/app/dictation');
  jest.advanceTimersByTime(700);
  expect(layer().style.display).toBe('none');
  window.__ewsExamActive = () => false;
  jest.advanceTimersByTime(700);
  expect(layer().style.display).toBe('');
  window.history.pushState({}, '', '/app/mindset-exam');
  jest.advanceTimersByTime(700);
  expect(layer().style.display).toBe('none');
  jest.useRealTimers();
  delete window.EwdActivity; delete window.__ewsExamActive;
  window.history.pushState({}, '', '/');
});
