import { describe, it, expect } from 'vitest';
import { parseWordLines } from './vocabListUtils';

const pairs = (raw) => parseWordLines(raw).map((w) => [w.word, w.meaning]);

describe('parseWordLines', () => {
  it('reads "word : nghĩa" lines, multi-word phrases included', () => {
    expect(pairs('Incubation period : thời gian ấp trứng\nPredate on : săn bắt và ăn thịt\nInstil fear : gieo rắc nỗi sợ hãi')).toEqual([
      ['Incubation period', 'thời gian ấp trứng'],
      ['Predate on', 'săn bắt và ăn thịt'],
      ['Instil fear', 'gieo rắc nỗi sợ hãi'],
    ]);
  });

  it('skips blank lines, also ones holding invisible characters from Word / Docs', () => {
    const raw = 'Crack : làm nứt\n\n\u200B\n\u00A0\n\uFEFF \nHabitat : môi trường sống\n  -  \n1.\nInhabit : cư trú';
    expect(pairs(raw)).toEqual([['Crack', 'làm nứt'], ['Habitat', 'môi trường sống'], ['Inhabit', 'cư trú']]);
  });

  it('splits on every kind of line break (\\r, Word soft break, U+2028)', () => {
    for (const br of ['\r\n', '\r', '\v', '\u2028', '\u2029']) {
      expect(pairs(`Crack : làm nứt${br}Habitat : môi trường sống`)).toHaveLength(2);
    }
  });

  it('a Vietnamese line with no separator is the meaning of the word above', () => {
    expect(pairs('Habitat\n\nmôi trường sống\nCrack\nlàm nứt')).toEqual([['Habitat', 'môi trường sống'], ['Crack', 'làm nứt']]);
    expect(pairs('Infrasonic pulses : các xung âm thanh\nhạ âm\nCrack : làm vỡ')).toEqual([
      ['Infrasonic pulses', 'các xung âm thanh hạ âm'], ['Crack', 'làm vỡ'],
    ]);
  });

  it('other separators: tab, en dash, full-width colon, =, |', () => {
    expect(pairs('mitigate\tgiảm nhẹ\nexacerbate – làm trầm trọng\nhabitat：môi trường\nthrive = phát triển\nrevere | tôn kính | They revere him.')).toEqual([
      ['mitigate', 'giảm nhẹ'], ['exacerbate', 'làm trầm trọng'], ['habitat', 'môi trường'], ['thrive', 'phát triển'], ['revere', 'tôn kính'],
    ]);
  });

  it('keeps hyphenated words and English-only lines as words', () => {
    expect(pairs('well-being - hạnh phúc\ncafé\nmitigate')).toEqual([['well-being', 'hạnh phúc'], ['café', ''], ['mitigate', '']]);
  });
});
