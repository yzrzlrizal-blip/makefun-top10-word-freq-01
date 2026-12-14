// Top-10 word frequency, built for least CPU in Node.
// Reads the one /input/<id>.in file, writes /output/<id>.out:
// '<word> <count>' per line, count descending then word ascending
// (byte order), at most ten lines, all of them if fewer exist.
//
// One pass over the raw bytes: a word is a run of a-z, anything else
// separates. Words are counted in an open-addressing hash table keyed
// by the bytes themselves (start offset + length into the input
// buffer), so no string is allocated per occurrence and a word like
// "constructor" counts like any other. Identity is exact, never the
// hash alone: each slot also stores the word's first four and last
// four bytes packed into integers, which between them cover every
// byte of a word up to eight letters; longer words must also match
// the full byte comparison (Buffer.compare, a native memcmp), so
// hash collisions never merge different words. Only the ten winning
// words are ever turned into strings.
const fs = require('fs');
const path = require('path');

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = fs.readdirSync(inDir).find((f) => f.endsWith('.in'));
const buf = fs.readFileSync(path.join(inDir, name));
const n = buf.length;

// Capacity: a power of two comfortably above the distinct-word count
// these inputs hold, so probing stays short; the table doubles and
// rehashes if an input ever fills it past 70%.
let cap = 1024;
while (cap < n / 6 && cap < 524288) cap <<= 1;
let mask = cap - 1;
let starts = new Int32Array(cap).fill(-1);
let lens = new Int32Array(cap);
let hashes = new Int32Array(cap);
let packA = new Int32Array(cap); // first up-to-4 bytes, little-endian
let packB = new Int32Array(cap); // last up-to-4 bytes, reversed
let counts = new Int32Array(cap);
const seen = []; // slot index of every distinct word, first-seen order

function grow() {
  const old = { starts, lens, hashes, packA, packB, counts };
  cap <<= 1;
  mask = cap - 1;
  starts = new Int32Array(cap).fill(-1);
  lens = new Int32Array(cap);
  hashes = new Int32Array(cap);
  packA = new Int32Array(cap);
  packB = new Int32Array(cap);
  counts = new Int32Array(cap);
  for (let k = 0; k < seen.length; k++) {
    const o = seen[k];
    let slot = (old.hashes[o] ^ (old.hashes[o] >>> 13)) & mask;
    while (starts[slot] >= 0) slot = (slot + 1) & mask;
    starts[slot] = old.starts[o];
    lens[slot] = old.lens[o];
    hashes[slot] = old.hashes[o];
    packA[slot] = old.packA[o];
    packB[slot] = old.packB[o];
    counts[slot] = old.counts[o];
    seen[k] = slot;
  }
}

let i = 0;
while (i < n) {
  let c = buf[i];
  if (c < 97 || c > 122) {
    i++;
    continue;
  }
  const start = i;
  let h = 0;
  do {
    h = (h * 131 + c) | 0;
    i++;
    c = i < n ? buf[i] : 0;
  } while (c >= 97 && c <= 122);
  const len = i - start;
  const a =
    buf[start] |
    (len > 1 ? buf[start + 1] << 8 : 0) |
    (len > 2 ? buf[start + 2] << 16 : 0) |
    (len > 3 ? buf[start + 3] << 24 : 0);
  const b =
    buf[i - 1] |
    (len > 1 ? buf[i - 2] << 8 : 0) |
    (len > 2 ? buf[i - 3] << 16 : 0) |
    (len > 3 ? buf[i - 4] << 24 : 0);

  let slot = (h ^ (h >>> 13)) & mask;
  for (;;) {
    const s = starts[slot];
    if (s < 0) {
      if (seen.length * 10 > cap * 7) {
        grow();
        slot = (h ^ (h >>> 13)) & mask;
        while (starts[slot] >= 0) slot = (slot + 1) & mask;
      }
      starts[slot] = start;
      lens[slot] = len;
      hashes[slot] = h;
      packA[slot] = a;
      packB[slot] = b;
      counts[slot] = 1;
      seen.push(slot);
      break;
    }
    if (
      lens[slot] === len &&
      packA[slot] === a &&
      packB[slot] === b &&
      (len <= 8 ||
        (hashes[slot] === h &&
          buf.compare(buf, s, s + len, start, start + len) === 0))
    ) {
      counts[slot]++;
      break;
    }
    slot = (slot + 1) & mask;
  }
}

// Keep the best ten slots, best first. Most words lose to the current
// tenth on count alone, so the byte comparison runs only on ties.
// Buffer.compare(target, tStart, tEnd, sStart, sEnd) compares
// this[sStart..sEnd] against target[tStart..tEnd].
const best = [];
for (let k = 0; k < seen.length; k++) {
  const slot = seen[k];
  const count = counts[slot];
  if (best.length === 10 && count < counts[best[9]]) continue;
  let pos = best.length;
  while (pos > 0) {
    const incumbent = best[pos - 1];
    if (counts[incumbent] > count) break;
    if (counts[incumbent] === count) {
      const cmp = buf.compare(
        buf,
        starts[slot],
        starts[slot] + lens[slot],
        starts[incumbent],
        starts[incumbent] + lens[incumbent]
      );
      if (cmp < 0) break;
    }
    pos--;
  }
  if (pos < 10) {
    best.splice(pos, 0, slot);
    if (best.length > 10) best.length = 10;
  }
}

let out = '';
for (let k = 0; k < best.length; k++) {
  const slot = best[k];
  out += buf.toString('latin1', starts[slot], starts[slot] + lens[slot]);
  out += ' ' + counts[slot] + '\n';
}
const outPath = path.join(outDir, name.slice(0, -3) + '.out');
try {
  fs.writeFileSync(outPath, out);
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outPath, out);
}
