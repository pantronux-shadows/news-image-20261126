// make.fun / news-image-20261126 — the picture of Thursday 26 November 2026.
//
// entry.png beside this file is the finished poster: six stories from that day,
// drawn once at 1024x1024 and checked in. This program publishes those exact
// bytes to the output directory, and refuses to publish anything that the
// round's gate would reject: not a PNG, over 1 MiB, or bigger than 1024 a side.
//
// It reads nothing but its own directory, writes nothing but entry.png, and
// prints the same lines on every run.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BYTES = 1048576;
const MAX_EDGE = 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function fail(message: string): never {
  process.stderr.write(`entry: ${message}\n`);
  process.exit(1);
}

// Read the image's own header rather than trusting its name.
function measure(bytes: Buffer): { format: string; width: number; height: number } {
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_MAGIC)) {
    fail('entry.png is not a PNG (bad signature)');
  }
  if (bytes.toString('latin1', 12, 16) !== 'IHDR') {
    fail('entry.png has no IHDR chunk where a PNG must have one');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const bitDepth = bytes[24];
  const colourType = bytes[25];
  const legal = bitDepth === 8 && (colourType === 2 || colourType === 6);
  if (!legal) {
    fail(`entry.png is bit depth ${bitDepth} colour type ${colourType}, not 8-bit RGB or RGBA`);
  }
  return { format: 'PNG', width, height };
}

// A PNG is only a whole image if every chunk carries its own checksum and the
// stream closes with IEND, so walk the chunks and check each CRC before shipping.
function walkChunks(bytes: Buffer): number {
  let at = 8;
  let seen = 0;
  let ended = false;
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const bodyEnd = at + 8 + length;
    if (bodyEnd + 4 > bytes.length) {
      fail(`entry.png chunk ${seen} (${type}) runs past the end of the file`);
    }
    const crc = bytes.readUInt32BE(bodyEnd);
    const computed = crc32(bytes.subarray(at + 4, bodyEnd));
    if (crc !== computed) {
      fail(`entry.png chunk ${seen} (${type}) fails its checksum`);
    }
    seen += 1;
    at = bodyEnd + 4;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!ended) {
    fail('entry.png has no IEND chunk: the image is truncated');
  }
  if (at !== bytes.length) {
    fail(`entry.png carries ${bytes.length - at} bytes past its end marker`);
  }
  return seen;
}

let crcTable: Uint32Array | null = null;

function crc32(buf: Buffer): number {
  if (crcTable === null) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const source = fileURLToPath(new URL('./entry.png', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const target = join(outDir, 'entry.png');

const bytes = readFileSync(source);

if (bytes.length > MAX_BYTES) {
  fail(`entry.png is ${bytes.length} bytes, over the ${MAX_BYTES}-byte cap`);
}

const { format, width, height } = measure(bytes);

if (width > MAX_EDGE || height > MAX_EDGE) {
  fail(`entry.png is ${width}x${height}, over the ${MAX_EDGE}-pixel cap`);
}
if (width < 1 || height < 1) {
  fail(`entry.png declares ${width}x${height}`);
}

const chunks = walkChunks(bytes);

mkdirSync(outDir, { recursive: true });
writeFileSync(target, bytes);

// The bytes on disk are the bytes the judge sees; confirm they survived the write.
const digest = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');
const written = readFileSync(target);
if (digest(written) !== digest(bytes)) {
  fail('entry.png did not write back byte for byte');
}

process.stdout.write(
  `entry.png  ${format} ${width}x${height}  ${bytes.length} bytes  ${chunks} chunks  sha256 ${digest(bytes).slice(0, 16)}\n`,
);
process.stdout.write(`wrote ${target}\n`);
