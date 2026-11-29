// UTF-8 for link datagrams (JSON text over UDP). Written out instead of
// TextEncoder / TextDecoder, which React Native does not provide everywhere.
// Invalid input decodes to U+FFFD, so the JSON parser rejects it.

export const encodeUtf8 = (text: string): Uint8Array => {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code >= 0xd800 && code <= 0xdfff) {
      // A lone surrogate: U+FFFD, as encoders write it.
      code = 0xfffd;
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return Uint8Array.from(bytes);
};

const REPLACEMENT = 0xfffd;

export const decodeUtf8 = (bytes: Uint8Array): string => {
  const codes: number[] = [];
  let i = 0;
  while (i < bytes.length) {
    const first = bytes[i];
    let length = 0;
    let code = 0;
    let min = 0;
    if (first < 0x80) {
      codes.push(first);
      i++;
      continue;
    } else if (first >= 0xc2 && first < 0xe0) {
      length = 2;
      code = first & 0x1f;
      min = 0x80;
    } else if (first >= 0xe0 && first < 0xf0) {
      length = 3;
      code = first & 0x0f;
      min = 0x800;
    } else if (first >= 0xf0 && first < 0xf5) {
      length = 4;
      code = first & 0x07;
      min = 0x10000;
    } else {
      codes.push(REPLACEMENT);
      i++;
      continue;
    }
    let valid = i + length <= bytes.length;
    for (let k = 1; valid && k < length; k++) {
      const next = bytes[i + k];
      if ((next & 0xc0) !== 0x80) {
        valid = false;
      } else {
        code = (code << 6) | (next & 0x3f);
      }
    }
    if (
      !valid ||
      code < min ||
      code > 0x10ffff ||
      (code >= 0xd800 && code <= 0xdfff)
    ) {
      codes.push(REPLACEMENT);
      i++;
      continue;
    }
    codes.push(code);
    i += length;
  }
  let text = '';
  for (let k = 0; k < codes.length; k += 4096) {
    text += String.fromCodePoint(...codes.slice(k, k + 4096));
  }
  return text;
};
