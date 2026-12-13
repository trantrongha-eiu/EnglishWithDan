/**
 * @jest-environment jsdom
 */
// Smoke test for the 🎁 on the walking linh thú (js/shared/pets.js): it
// renders from API data and reacts to clicks without throwing.
const fs = require('fs');
const path = require('path');

const load = (rel) => {
  // eslint-disable-next-line no-new-func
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
