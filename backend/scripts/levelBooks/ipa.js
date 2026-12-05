'use strict';
// British-style IPA from the CMU Pronouncing Dictionary (US ARPAbet), for the
// level books' words that came without one (enrichLevelBooks.js).
//
//   toIpa('aspiration', ['AE2','S','P','ER0','EY1','SH','AH0','N']) → 'ˌæspəˈreɪʃən'
//
// Rules: non-rhotic (car → kɑː, near → nɪə, bird → bɜːd; r kept before a
// vowel), OW → əʊ, "lot/cloth" vowels spelled with o → ɒ (hot, dog, cost),
// common BATH words → ɑː (ask, class, dance), stress mark before the
// syllable's onset (longest legal English onset), none on one-syllable words.

const VOWELS = new Set(['AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW']);
const CONS = {
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'ɡ', HH: 'h', JH: 'dʒ', K: 'k', L: 'l', M: 'm', N: 'n', NG: 'ŋ',
  P: 'p', R: 'r', S: 's', SH: 'ʃ', T: 't', TH: 'θ', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʒ',
};
// legal syllable onsets (consonant clusters a syllable may start with)
const ONSETS = new Set([
  'P R', 'B R', 'T R', 'D R', 'K R', 'G R', 'F R', 'TH R', 'SH R',
  'P L', 'B L', 'K L', 'G L', 'F L', 'S L',
  'S P', 'S T', 'S K', 'S M', 'S N', 'S W', 'S F',
  'T W', 'D W', 'K W', 'G W', 'TH W',
  'P Y', 'B Y', 'K Y', 'G Y', 'M Y', 'N Y', 'F Y', 'V Y', 'HH Y', 'L Y', 'T Y', 'D Y', 'S Y',
  'S P R', 'S T R', 'S K R', 'S P L', 'S K W', 'S K Y', 'S P Y',
]);
const BATH = /\b(after|answer|ask|aunt|bath|branch|can't|castle|chance|class|dance|demand|example|fast|glass|grass|half|last|laugh|master|pass|past|path|plant|rather|staff|task|vast|advance|advantage|command|disaster|grant|graph|draft|craft|calf|nasty|basket|blast|cast|mask|plaster|sample|shan't|slant|banana|drama|pasta|fasten|ghastly|aghast|enhance|contrast|forecast|broadcast|photograph|paragraph|autograph)/;

const base = (p) => p.replace(/\d$/, '');
const stressOf = (p) => (/\d$/.test(p) ? Number(p.slice(-1)) : null);

function legalOnset(cons) {
  if (cons.length === 0) return true;
  if (cons.length === 1) return cons[0] !== 'NG' && cons[0] !== 'ZH';
  return ONSETS.has(cons.join(' '));
}

// one word: spelling (lowercase) + ARPAbet phones
function toIpa(spelling, phones) {
  const w = String(spelling || '').toLowerCase();
  const ph = phones.slice();
  const vIdx = ph.map((p, i) => (VOWELS.has(base(p)) ? i : -1)).filter((i) => i >= 0);
  const isVowelAt = (i) => i < ph.length && VOWELS.has(base(ph[i]));
  const spelledO = /o/.test(w) && !/ough|au|aw|oa|ou/.test(w);
  const bath = BATH.test(w);
  let bathDone = false;

  // vowel symbol (+ swallow a following non-prevocalic R)
  const out = []; // { sym, vowel: bool, stress }
  for (let i = 0; i < ph.length; i++) {
    const b = base(ph[i]);
    const st = stressOf(ph[i]);
    if (!VOWELS.has(b)) {
      out.push({ sym: CONS[b] || '', vowel: false });
      continue;
    }
    const rNext = ph[i + 1] === 'R';
    const rDrop = rNext && !isVowelAt(i + 2); // car, near — not very, story
    let sym;
    switch (b) {
      case 'AA': sym = rDrop ? 'ɑː' : (spelledO || (i > 0 && ph[i - 1] === 'W') ? 'ɒ' : 'ɑː'); break;
      case 'AE':
        if (bath && !bathDone && st === 1) { sym = 'ɑː'; bathDone = true; } else sym = 'æ';
        if (rDrop) sym = 'eə';
        break;
      // un- keeps its full vowel in British dictionaries (unprecedented → ʌn…)
      case 'AH': sym = st === 0 && !(i === 0 && /^un/.test(w)) ? 'ə' : 'ʌ'; break;
      case 'AO': sym = rDrop ? 'ɔː' : (spelledO && !/or/.test(w) && st !== 0 ? 'ɒ' : 'ɔː'); break;
      case 'AW': sym = rDrop ? 'aʊə' : 'aʊ'; break;
      case 'AY': sym = rDrop ? 'aɪə' : 'aɪ'; break;
      case 'EH': sym = rDrop ? 'eə' : st === 0 ? 'ɪ' : 'e'; break;
      case 'ER': sym = st === 0 ? 'ə' : 'ɜː'; break;
      case 'EY': sym = 'eɪ'; break;
      case 'IH': sym = rDrop ? 'ɪə' : 'ɪ'; break;
      case 'IY': sym = rDrop ? 'ɪə' : st === 0 ? 'i' : 'iː'; break;
      case 'OW': sym = 'əʊ'; break;
      case 'OY': sym = 'ɔɪ'; break;
      case 'UH': sym = rDrop ? 'ʊə' : 'ʊ'; break;
      case 'UW':
        sym = st === 0 ? 'u' : 'uː';
        // British yod after t/d/n where the spelling has u / ew: new, student, produce (not do, to, noodle)
        if (i > 0 && ['T', 'D', 'N'].includes(ph[i - 1]) && /(^|[^o])u|ew/.test(w)) sym = 'j' + sym;
        break;
      default: sym = '';
    }
    out.push({ sym, vowel: true, stress: st });
    if (rDrop) { out.push({ sym: '', vowel: false, dropped: true }); i++; }
    // ER before a vowel keeps its r, as the next syllable's onset (aspiration → ˌæspəˈreɪʃən)
    else if (b === 'ER' && isVowelAt(i + 1)) out.push({ sym: 'r', vowel: false });
  }

  // stress marks before each stressed syllable's onset
  // Secondary stress as British dictionaries show it: only before the
  // primary and not on the syllable right before it (imˈprove, ˌʌndəˈstænd)
  const vk = out.map((o, k) => (o.vowel ? k : -1)).filter((k) => k >= 0);
  // compounds with two primaries in CMU (long-term): the last one leads
  const prim = vk.filter((k) => out[k].stress === 1);
  prim.slice(0, -1).forEach((k) => { out[k].stress = 2; });
  const primary = vk.findIndex((k) => out[k].stress === 1);
  vk.forEach((k, n) => { if (out[k].stress === 2 && (primary < 0 || n >= primary - 1)) out[k].stress = 0; });
  const marks = new Map(); // out index → mark
  if (vIdx.length > 1) {
    let prevV = -1;
    for (let k = 0; k < out.length; k++) {
      if (!out[k].vowel) continue;
      const st = out[k].stress;
      if (st === 1 || st === 2) {
        let start = k;
        if (prevV >= 0) {
          // consonants between the previous vowel and this one
          const between = [];
          for (let j = prevV + 1; j < k; j++) if (!out[j].dropped) between.push(j);
          const names = between.map((j) => Object.keys(CONS).find((c) => CONS[c] === out[j].sym));
          let take = 0;
          for (let n = Math.min(3, names.length); n >= 0; n--) {
            if (legalOnset(names.slice(names.length - n))) { take = n; break; }
          }
          start = take ? between[between.length - take] : k;
        } else {
          start = 0;
        }
        marks.set(start, st === 1 ? 'ˈ' : 'ˌ');
      }
      prevV = k;
    }
  }
  let s = '';
  out.forEach((o, k) => { if (marks.has(k)) s += marks.get(k); s += o.sym; });
  return s;
}

// CMU dict text → Map(word → phones[]) (first pronunciation of each word)
function parseCmu(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith(';;;')) continue;
    const m = line.match(/^(\S+)\s+(.+?)(\s+#.*)?$/);
    if (!m) continue;
    const word = m[1].toLowerCase();
    if (/\(\d+\)$/.test(word)) continue;
    if (!map.has(word)) map.set(word, m[2].trim().split(/\s+/));
  }
  return map;
}

module.exports = { toIpa, parseCmu };
