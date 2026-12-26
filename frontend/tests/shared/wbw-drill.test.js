'use strict';

const { loadScript } = require('../helpers/loadScript');

beforeAll(() => {
  loadScript('wbw-drill.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

// Simulates one real keystroke: appends `ch` to the input's current value
// and fires the same 'input' event the browser would (WbwDrill listens to
// 'input', not 'keydown', for per-letter matching).
function typeChar(input, ch) {
  input.value += ch;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

// Simulates pressing Space/Enter — the per-word "I've finished this word"
// commit gesture WbwDrill listens for via 'keydown' (see _onKeydown).
function pressKey(input, key) {
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function mount(answer, extraOpts) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const onComplete = jest.fn();
  const mounted = window.WbwDrill.mount(host, Object.assign({ answer, onComplete }, extraOpts));
  const input = host.querySelector('[data-role="input"]');
  return { host, input, onComplete, mounted };
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function activeWordEl(host) {
  return host.querySelector('.wbwd-word.is-active');
}

describe('WbwDrill — punctuation inside a word (BUG-089: "energy-efficient")', () => {
  test('the hyphen auto-fills the moment it is reached, and typing it explicitly is a harmless no-op', () => {
    const { host, input } = mount('energy-efficient building');
    'energy'.split('').forEach((ch) => typeChar(input, ch));
    expect(activeWordEl(host).classList.contains('is-error')).toBe(false);
    // The hyphen is auto-revealed immediately — no keystroke required, and
    // (the old bug) no keystroke is silently swallowed with zero feedback
    // either, since it's already shown.
    expect(input.value).toBe('energy-');
    expect(activeWordEl(host).textContent).toContain('energy-');

    // The keystroke students were reporting as "not accepted" — pressing it
    // anyway must not error or change anything.
    typeChar(input, '-');
    expect(input.classList.contains('is-error')).toBe(false);
    expect(activeWordEl(host).classList.contains('is-error')).toBe(false);
    expect(input.value).toBe('energy-');
  });

  test('typing the hyphen does not eat into the remaining letter count', () => {
    const { host, input } = mount('energy-efficient building');
    'energy'.split('').forEach((ch) => typeChar(input, ch));
    const starsBefore = activeWordEl(host).querySelector('.wbwd-star').textContent.length;
    typeChar(input, '-');
    const starsAfter = activeWordEl(host).querySelector('.wbwd-star').textContent.length;
    // "efficient" = 9 letters still to go, whether or not "-" was pressed.
    expect(starsBefore).toBe(9);
    expect(starsAfter).toBe(9);
  });

  test('skipping the hyphen entirely (typing straight through) still completes the word', () => {
    const { host, input, onComplete } = mount('energy-efficient building');
    'energyefficient'.split('').forEach((ch) => typeChar(input, ch));
    expect(activeWordEl(host).classList.contains('is-error')).toBe(false);
    // First word done, second word ("building") now active.
    expect(host.querySelectorAll('.wbwd-word.is-done').length).toBe(1);
    expect(activeWordEl(host).getAttribute('data-i')).toBe('1');
    'building'.split('').forEach((ch) => typeChar(input, ch));
    return new Promise((resolve) => setTimeout(() => { expect(onComplete).toHaveBeenCalled(); resolve(); }, 500));
  }, 10000);

  test('typing the hyphen explicitly then finishing the word also completes it', () => {
    const { host, input } = mount('energy-efficient building');
    'energy-efficient'.split('').forEach((ch) => typeChar(input, ch));
    expect(host.querySelectorAll('.wbwd-word.is-done').length).toBe(1);
    expect(activeWordEl(host).getAttribute('data-i')).toBe('1');
  });

  test('a genuinely wrong letter after the hyphen still flashes an error', () => {
    const { host, input } = mount('energy-efficient building');
    'energy-x'.split('').forEach((ch) => typeChar(input, ch));
    expect(activeWordEl(host).classList.contains('is-error')).toBe(true);
    expect(input.value).toBe('energy-'); // the bad "x" was rejected, not appended
  });
});

describe('WbwDrill — Vietnamese tone-mark position (BUG-090: "thảm hoạ" vs "thảm họa")', () => {
  test('a dictionary-style meaning ("họa") is accepted when typed in the older-convention spelling ("hoạ")', () => {
    const { host, input, onComplete } = mount('thảm họa');
    'thảm'.split('').forEach((ch) => typeChar(input, ch));
    expect(host.querySelectorAll('.wbwd-word.is-done').length).toBe(1); // first word matched exactly

    // Student types the other (equally valid) tone-mark placement.
    'hoạ'.split('').forEach((ch) => typeChar(input, ch));
    return new Promise((resolve) => setTimeout(() => { expect(onComplete).toHaveBeenCalled(); resolve(); }, 500));
  }, 10000);

  test('works the other way too: target spelled the older way, student types the current-dictionary way', () => {
    const { onComplete, input } = mount('thảm hoạ');
    'thảm'.split('').forEach((ch) => typeChar(input, ch));
    'họa'.split('').forEach((ch) => typeChar(input, ch));
    return new Promise((resolve) => setTimeout(() => { expect(onComplete).toHaveBeenCalled(); resolve(); }, 500));
  }, 10000);

  test('a genuinely different tone is still rejected, not just a different vowel placement', () => {
    const { host, input } = mount('thảm họa'); // target tone = nặng (dot below)
    'thảm'.split('').forEach((ch) => typeChar(input, ch));
    // "hòa" = huyền (grave) tone, not nặng — a real wrong answer, not the
    // same tone on the other vowel.
    'hòa'.split('').forEach((ch) => typeChar(input, ch));
    expect(host.querySelectorAll('.wbwd-word.is-done').length).toBe(1); // still just "thảm"
    expect(activeWordEl(host).getAttribute('data-i')).toBe('1'); // still on the 2nd word
  });
});

// BUG: "check từ vựng" (vocab drills, maxErrors:3) for Vietnamese meanings —
// a student who typed a word's base letters correctly but whose tone mark
// hasn't landed yet (real Telex/VNI lag: typing "kem" then "s" converts it
// to "kém" a keystroke later) got marked wrong the moment they pressed
// Space/Enter to move on, even though nothing they typed was actually
// wrong — just not finished yet. Repeating that (out of habit, since
// nothing visibly happened) burned through maxErrors and failed the whole
// question before the student ever got to type the missing letter/tone.
describe('WbwDrill — committing (Space/Enter) on a still-in-progress word must not count as wrong', () => {
  function mountWithLimit(answer, maxErrors) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onComplete = jest.fn();
    const onFail = jest.fn();
    window.WbwDrill.mount(host, { answer, onComplete, onFail, maxErrors });
    const input = host.querySelector('[data-role="input"]');
    return { host, input, onComplete, onFail };
  }

  test('repeatedly pressing Space on "kem" (tone not yet applied to "kém") never fails the drill', async () => {
    const { host, input, onFail } = mountWithLimit('kém', 3);
    'kem'.split('').forEach((ch) => typeChar(input, ch));
    for (let i = 0; i < 5; i++) {
      pressKey(input, ' ');
      await sleep(300);
    }
    expect(onFail).not.toHaveBeenCalled();
    expect(input.disabled).toBe(false);
    expect(activeWordEl(host).classList.contains('is-error')).toBe(false);
    // Finishing the word (typing the tone) still completes normally.
    input.value = 'ké'; input.dispatchEvent(new Event('input', { bubbles: true }));
    input.value = 'kém'; input.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(500);
    expect(host.querySelector('.wbwd-word.is-done')).not.toBeNull();
  }, 20000);

  test('the same repeated-Space scenario, but now via Enter (previously a silent no-op) — also never fails', async () => {
    const { input, onFail } = mountWithLimit('kém', 3);
    'kem'.split('').forEach((ch) => typeChar(input, ch));
    for (let i = 0; i < 5; i++) {
      pressKey(input, 'Enter');
      await sleep(300);
    }
    expect(onFail).not.toHaveBeenCalled();
    expect(input.disabled).toBe(false);
  }, 20000);

  test('Enter now also commits a fully-typed word immediately, same as Space', async () => {
    const { host, input, onComplete } = mountWithLimit('kém quả', 3);
    'kém'.split('').forEach((ch) => typeChar(input, ch));
    expect(host.querySelectorAll('.wbwd-word.is-done').length).toBe(1); // auto-advanced on exact match already
    'qua'.split('').forEach((ch) => typeChar(input, ch)); // tone-pending "qua" of "quả"
    pressKey(input, 'Enter');
    await sleep(300);
    expect(activeWordEl(host).getAttribute('data-i')).toBe('1'); // still waiting, not advanced, not failed
    input.value = 'quả'; input.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(500);
    expect(onComplete).toHaveBeenCalled();
  }, 20000);

  test('a genuinely wrong word still flashes an error and still fails after the cap, committed via Space', async () => {
    const { input, onFail } = mountWithLimit('kém', 3);
    for (let i = 0; i < 4; i++) {
      input.value = 'xyz'; input.dispatchEvent(new Event('input', { bubbles: true }));
      pressKey(input, ' ');
      await sleep(300);
    }
    expect(input.disabled).toBe(true); // _fail() already ran, synchronously
    await sleep(500); // onFail() itself fires via a separate 450ms timer after _fail()
    expect(onFail).toHaveBeenCalledTimes(1);
  }, 20000);

  test('committing extra/overshooting letters (not just a missing tone) still flashes an error', async () => {
    const { host, input } = mountWithLimit('kém', 3);
    'kemxx'.split('').forEach((ch) => typeChar(input, ch)); // way past "kém"'s length
    pressKey(input, ' ');
    await sleep(50);
    expect(activeWordEl(host).classList.contains('is-error')).toBe(true);
  });
});

describe('WbwDrill — plain words (no punctuation) unaffected', () => {
  test('normal per-letter typing still advances and completes', () => {
    const { host, input, onComplete } = mount('hello world');
    'hello'.split('').forEach((ch) => typeChar(input, ch));
    expect(host.querySelectorAll('.wbwd-word.is-done').length).toBe(1);
    'world'.split('').forEach((ch) => typeChar(input, ch));
    return new Promise((resolve) => setTimeout(() => { expect(onComplete).toHaveBeenCalled(); resolve(); }, 500));
  }, 10000);

  test('a wrong letter flashes an error and is not appended', () => {
    const { host, input } = mount('hello world');
    typeChar(input, 'h');
    typeChar(input, 'x');
    expect(activeWordEl(host).classList.contains('is-error')).toBe(true);
    expect(input.value).toBe('h');
  });
});

describe('WbwDrill — maxErrors / onFail (vocab drills fail out after too many wrong attempts)', () => {
  function mountWithLimit(answer, maxErrors) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onComplete = jest.fn();
    const onFail = jest.fn();
    const mounted = window.WbwDrill.mount(host, { answer, onComplete, onFail, maxErrors });
    const input = host.querySelector('[data-role="input"]');
    return { host, input, onComplete, onFail, mounted };
  }

  test('omitting maxErrors/maxWordErrors keeps unlimited attempts — repeated wrong letters never fail the drill', async () => {
    const { host, input, onComplete } = mount('cat'); // no maxErrors passed
    for (let i = 0; i < 5; i++) {
      typeChar(input, 'x');
      await sleep(300);
    }
    expect(input.disabled).toBe(false);
    expect(onComplete).not.toHaveBeenCalled();
    expect(host.querySelector('.wbwd-word.is-wrong')).toBeNull();
  }, 10000);

  test('the 3rd wrong letter (maxErrors: 3) fails the question, reveals the answer, and calls onFail instead of onComplete', async () => {
    const { host, input, onComplete, onFail } = mountWithLimit('cat', 3);
    // Attempts 1-2 stay within the limit — still an ordinary error flash, no
    // fail yet. Spaced past the 260ms error-flash debounce so each keystroke
    // counts as its own distinct wrong attempt.
    for (let i = 0; i < 2; i++) {
      typeChar(input, 'x');
      await sleep(300);
      expect(onFail).not.toHaveBeenCalled();
      expect(input.disabled).toBe(false);
    }
    // 3rd wrong attempt hits maxErrors: 3 (site-wide "sai 3 lần là sai").
    typeChar(input, 'x');
    await sleep(800);
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
    expect(input.disabled).toBe(true);
    expect(host.querySelector('.wbwd-word.is-wrong')).not.toBeNull();
    // The green "X / X từ" pill would misread as success — must not show it.
    expect(host.querySelector('[data-role="count"]').classList.contains('is-full')).toBe(false);
  }, 10000);

  test('the rule is spelled out under the drill when a cap is set, and not otherwise', () => {
    const capped = mountWithLimit('cat', 3);
    expect(capped.host.querySelector('.wbwd-hint').textContent).toContain('Gõ sai 3 lần là tính sai');
    const free = mount('cat');
    expect(free.host.querySelector('.wbwd-hint').textContent).not.toContain('Gõ sai');
  });

  test('correctly finishing the word before the limit is hit still completes normally', async () => {
    const { input, onComplete, onFail } = mountWithLimit('cat', 3);
    typeChar(input, 'x');
    await sleep(300);
    typeChar(input, 'c'); typeChar(input, 'a'); typeChar(input, 't');
    await sleep(600);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onFail).not.toHaveBeenCalled();
  }, 10000);
});

describe('WbwDrill — mounting several drills at once on one page (WT1/WT2 multi-item exercises)', () => {
  test('every instance auto-focuses by default — the LAST one mounted wins, since each schedules its own focus() independently', async () => {
    const one = mount('first');
    const two = mount('second');
    await sleep(60);
    // Demonstrates the bug this describe block exists to guard against: with
    // no opt-out, item 2's own after-mount timer fires after item 1's and
    // steals focus — the opposite of the natural top-to-bottom order a
    // multi-item exercise needs.
    expect(document.activeElement).toBe(two.input);
    expect(document.activeElement).not.toBe(one.input);
  });

  test('autoFocus:false opts an instance out, so mounting item 2 without it leaves item 1 focused', async () => {
    const one = mount('first');
    const two = mount('second', { autoFocus: false });
    await sleep(60);
    expect(document.activeElement).toBe(one.input);
    expect(document.activeElement).not.toBe(two.input);
  });

  test('typing still works normally on an autoFocus:false instance once it is manually focused', () => {
    const { input } = mount('cat', { autoFocus: false });
    input.focus();
    typeChar(input, 'c'); typeChar(input, 'a'); typeChar(input, 't');
    expect(input.disabled).toBe(true); // single-word answer fully typed -> drill completes
  });
});

describe('WbwDrill — Vietnamese keyboard (Telex) left on while typing an English answer', () => {
  // Replays what Unikey/EVKey leave in the box after each keystroke — the
  // whole box text per step, since the IME rewrites earlier letters.
  function typeSteps(input, steps) {
    steps.forEach((v) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); });
  }
  function mountLimited(answer) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onComplete = jest.fn();
    const onFail = jest.fn();
    window.WbwDrill.mount(host, { answer, onComplete, onFail, maxErrors: 3 });
    return { host, input: host.querySelector('[data-role="input"]'), onComplete, onFail };
  }
  const imeBox = (host) => host.querySelector('[data-role="ime"]');

  test.each([
    ['draw', ['d', 'dr', 'dra', 'dră']],
    ['book', ['b', 'bo', 'bô', 'bôk']],
    ['add', ['a', 'ad', 'ađ']],
    ['best', ['b', 'be', 'bé', 'bét']],
    ['now', ['n', 'no', 'nơ']],
    ['we', ['ư', 'ưe']],
  ])('"%s" typed through Telex is accepted, no strike', async (answer, steps) => {
    const { host, input, onComplete, onFail } = mountLimited(answer);
    typeSteps(input, steps);
    expect(host.querySelector('.is-error')).toBeNull();
    await sleep(600);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onFail).not.toHaveBeenCalled();
  }, 10000);

  test('the box is left as the IME wrote it, and progress shows the English letters', () => {
    const { host, input } = mountLimited('drawing');
    typeSteps(input, ['d', 'dr', 'dra', 'dră']);
    expect(input.value).toBe('dră');
    expect(activeWordEl(host).textContent).toContain('draw');
    expect(imeBox(host).style.display).toBe('');
  });

  test('accented text that cannot be read back warns instead of counting strikes', async () => {
    const { host, input, onFail } = mountLimited('first');
    for (let i = 0; i < 5; i++) {
      typeSteps(input, ['f', 'fi', 'fỉ', 'fí', 'fít']); // tone replaced: the "r" key is lost
      await sleep(300);
      typeSteps(input, ['']);
    }
    typeSteps(input, ['fít']);
    expect(onFail).not.toHaveBeenCalled();
    expect(input.disabled).toBe(false);
    expect(input.classList.contains('is-warn')).toBe(true);
    expect(imeBox(host).textContent).toMatch(/bộ gõ tiếng Việt/);
    // Turning the IME off and retyping clears the warning and works normally.
    typeSteps(input, ['']);
    'first'.split('').forEach((ch) => typeChar(input, ch));
    expect(input.disabled).toBe(true);
    expect(imeBox(host).style.display).toBe('none');
  }, 10000);

  test('a plain wrong English letter still counts as a strike', () => {
    const { host, input } = mountLimited('draw');
    typeChar(input, 'd');
    typeChar(input, 'x');
    expect(activeWordEl(host).classList.contains('is-error')).toBe(true);
  });

  test('Vietnamese answers (per-word mode) are untouched by this', () => {
    const { host, input } = mount('vẽ tranh');
    'vẽ'.split('').forEach((ch) => typeChar(input, ch));
    pressKey(input, ' ');
    expect(host.querySelectorAll('.wbwd-word.is-done').length).toBe(1);
    expect(imeBox(host).style.display).toBe('none');
  });
});

describe('WbwDrill — maxWordErrors (Speaking Part 2 "Dịch câu": cap counted per word)', () => {
  function mountPerWord(answer, maxWordErrors) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onComplete = jest.fn();
    const onFail = jest.fn();
    window.WbwDrill.mount(host, { answer, onComplete, onFail, maxWordErrors });
    const input = host.querySelector('[data-role="input"]');
    return { host, input, onComplete, onFail };
  }

  test('wrong tries spread over different words never add up to a fail', async () => {
    const { input, onComplete, onFail } = mountPerWord('cat dog', 3);
    for (let i = 0; i < 2; i++) { typeChar(input, 'x'); await sleep(300); }
    'cat'.split('').forEach((ch) => typeChar(input, ch));
    for (let i = 0; i < 2; i++) { typeChar(input, 'x'); await sleep(300); }
    'dog'.split('').forEach((ch) => typeChar(input, ch));
    await sleep(600);
    expect(onFail).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  }, 15000);

  test('the 3rd wrong try on the same word fails the drill and reports the stuck word', async () => {
    const { host, input, onComplete, onFail } = mountPerWord('cat dog', 3);
    'cat'.split('').forEach((ch) => typeChar(input, ch));
    for (let i = 0; i < 3; i++) { typeChar(input, 'x'); await sleep(300); }
    await sleep(600);
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onFail).toHaveBeenCalledWith({ word: 'dog', sofar: 'cat' });
    expect(onComplete).not.toHaveBeenCalled();
    expect(host.querySelector('.wbwd-word.is-wrong')).not.toBeNull();
    expect(host.querySelector('.wbwd-hint').textContent).toContain('Gõ sai 1 từ 3 lần');
  }, 10000);
});

describe('WbwDrill.peek ("Hỏi Lulu" next letter)', () => {
  test('returns the next letter of the active word, then null once done', async () => {
    const { host, input } = mount("I'm fine");
    expect(window.WbwDrill.peek(host)).toEqual({ next: 'I', sofar: 'I', word: 1, full: false });
    typeChar(input, 'I');
    expect(window.WbwDrill.peek(host)).toEqual({ next: 'm', sofar: 'Im', word: 1, full: true });
    typeChar(input, 'm');
    expect(window.WbwDrill.peek(host)).toMatchObject({ next: 'f', word: 2 });
    'fine'.split('').forEach((ch) => typeChar(input, ch));
    expect(window.WbwDrill.peek(host)).toBeNull();
  });
});

describe('WbwDrill resumeWords (carry on an earlier visit)', () => {
  test('starts after the words already typed and reports progress', async () => {
    const onProgress = jest.fn();
    const { host, input, onComplete } = mount('one two six', { resumeWords: 1, onProgress });
    expect(window.WbwDrill.progress(host)).toBe(1);
    expect(host.querySelectorAll('.wbwd-word.is-done')).toHaveLength(1);
    'two'.split('').forEach((ch) => typeChar(input, ch));
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(window.WbwDrill.progress(host)).toBe(2);
    'six'.split('').forEach((ch) => typeChar(input, ch));
    await sleep(500);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  test('every word already typed: shown finished, onComplete not called again', async () => {
    const bridgeInput = document.createElement('textarea');
    const { host, input, onComplete } = mount('one two', { resumeWords: 2, bridgeInput });
    await sleep(500);
    expect(window.WbwDrill.isActive(host)).toBe(false);
    expect(input.disabled).toBe(true);
    expect(bridgeInput.value).toBe('one two');
    expect(onComplete).not.toHaveBeenCalled();
  });

  test('no progress is kept from a failed drill', async () => {
    const { host, input } = mount('cat dog', { maxWordErrors: 1, onFail: jest.fn(), resumeWords: 1 });
    typeChar(input, 'x');
    await sleep(300);
    expect(window.WbwDrill.progress(host)).toBe(0);
  });
});
