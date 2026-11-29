import {decodeUtf8, encodeUtf8} from '../utf8';

describe('UTF-8', () => {
  it('round-trips text with Finnish letters, symbols and emoji', () => {
    for (const text of [
      '',
      'lever-link',
      'Pääradan Punainen – Ähtäri',
      '€ ≤ 1200 B',
      'Juna 🚂 olten',
    ]) {
      const bytes = encodeUtf8(text);
      expect(Buffer.from(bytes).equals(Buffer.from(text, 'utf8'))).toBe(true);
      expect(decodeUtf8(bytes)).toBe(text);
    }
  });

  it('replaces invalid bytes', () => {
    expect(decodeUtf8(Uint8Array.from([0x61, 0xff, 0x62]))).toBe('a�b');
    // A truncated 3-byte sequence and an overlong encoding of "/".
    expect(decodeUtf8(Uint8Array.from([0xe2, 0x82]))).toBe('��');
    expect(decodeUtf8(Uint8Array.from([0xc0, 0xaf]))).toBe('��');
  });

  it('writes a lone surrogate as U+FFFD', () => {
    expect(decodeUtf8(encodeUtf8('a\ud800b'))).toBe('a�b');
  });
});
