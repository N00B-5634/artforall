/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure TypeScript PNG metadata chunk writer & reader (zero external dependencies).
 *
 * Writes spec-compliant PNG `iTXt` (UTF-8 international text) and `tEXt` (Latin-1)
 * chunks right before the `IEND` chunk, complete with standard IEEE 802.3 CRC-32
 * checksums so exiftool, Pillow, Photoshop, macOS Preview, and image viewers all
 * display artist credit cleanly—while original camera/GPS/EXIF metadata stays stripped.
 */

export interface ArtistCreditMetadata {
  author: string;          // Artist display name or handle (e.g. "Maya Lin (@mayalin)")
  handle?: string;         // e.g. "@mayalin"
  copyright?: string;      // e.g. "© 2026 Maya Lin (@mayalin)"
  title?: string;          // Optional artwork title
  description?: string;    // Optional short credit note
  source?: string;         // e.g. origin URL or "ArtForAll"
  software?: string;       // Default: "ArtForAll"
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// Precomputed standard CRC-32 lookup table (ISO/IEC 15948 / PNG specification)
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeUint32BE(out: Uint8Array, offset: number, val: number): void {
  out[offset] = (val >>> 24) & 0xff;
  out[offset + 1] = (val >>> 16) & 0xff;
  out[offset + 2] = (val >>> 8) & 0xff;
  out[offset + 3] = val & 0xff;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: false });

/** Strip null bytes / control characters and enforce safe max length. */
function sanitizeText(value: string | undefined, maxLen = 512): string {
  if (!value) return "";
  return value
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
    .trim()
    .slice(0, maxLen);
}

/**
 * Builds a PNG `iTXt` chunk (UTF-8, uncompressed):
 *   Keyword\0 + compressionFlag(0) + compressionMethod(0) + languageTag\0 + translatedKeyword\0 + utf8Text
 */
function buildITXtChunk(keyword: string, text: string): Uint8Array {
  const safeKey = keyword.replace(/[^A-Za-z0-9 _-]/g, "").slice(0, 79);
  const keyBytes = textEncoder.encode(safeKey);
  const valBytes = textEncoder.encode(text);

  // Keyword + \0 + compFlag + compMethod + lang(\0) + transKey(\0) + text
  const dataLen = keyBytes.length + 5 + valBytes.length;
  const chunk = new Uint8Array(12 + dataLen);

  writeUint32BE(chunk, 0, dataLen);
  chunk[4] = 0x69; // 'i'
  chunk[5] = 0x54; // 'T'
  chunk[6] = 0x58; // 'X'
  chunk[7] = 0x74; // 't'

  let pos = 8;
  chunk.set(keyBytes, pos);
  pos += keyBytes.length;
  chunk[pos++] = 0; // null terminator after keyword
  chunk[pos++] = 0; // compression flag: uncompressed
  chunk[pos++] = 0; // compression method: deflate
  chunk[pos++] = 0; // empty language tag + null terminator
  chunk[pos++] = 0; // empty translated keyword + null terminator
  chunk.set(valBytes, pos);

  const crc = crc32(chunk, 4, 8 + dataLen);
  writeUint32BE(chunk, 8 + dataLen, crc);
  return chunk;
}

/**
 * Builds a PNG `tEXt` chunk (Latin-1 ASCII compatibility for older readers).
 */
function buildTEXtChunk(keyword: string, text: string): Uint8Array {
  const safeKey = keyword.replace(/[^A-Za-z0-9 _-]/g, "").slice(0, 79);
  const asciiVal = text.replace(/[^\x20-\x7e]/g, "");
  const keyBytes = textEncoder.encode(safeKey);
  const valBytes = textEncoder.encode(asciiVal);

  const dataLen = keyBytes.length + 1 + valBytes.length;
  const chunk = new Uint8Array(12 + dataLen);

  writeUint32BE(chunk, 0, dataLen);
  chunk[4] = 0x74; // 't'
  chunk[5] = 0x45; // 'E'
  chunk[6] = 0x58; // 'X'
  chunk[7] = 0x74; // 't'

  let pos = 8;
  chunk.set(keyBytes, pos);
  pos += keyBytes.length;
  chunk[pos++] = 0;
  chunk.set(valBytes, pos);

  const crc = crc32(chunk, 4, 8 + dataLen);
  writeUint32BE(chunk, 8 + dataLen, crc);
  return chunk;
}

function hasValidPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 24) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

/**
 * Returns the list of sanitized keyword/value metadata pairs we write into the PNG.
 */
export function buildCreditFields(credit: ArtistCreditMetadata): Array<{ key: string; value: string }> {
  const author = sanitizeText(credit.author, 160);
  const handle = sanitizeText(credit.handle, 80);
  const year = new Date().getUTCFullYear();
  const defaultCopy = author ? `© ${year} ${author}` : "";
  const copyright = sanitizeText(credit.copyright || defaultCopy, 200);
  const title = sanitizeText(credit.title, 160);
  const source = sanitizeText(credit.source || "ArtForAll", 200);
  const software = sanitizeText(credit.software || "ArtForAll", 80);
  const desc = sanitizeText(
    credit.description || (author ? `Protected artwork credited to ${author}.` : ""),
    400
  );

  const pairs: Array<{ key: string; value: string }> = [];
  if (title) pairs.push({ key: "Title", value: title });
  if (author) pairs.push({ key: "Author", value: author });
  if (handle) pairs.push({ key: "Artist", value: handle });
  if (copyright) pairs.push({ key: "Copyright", value: copyright });
  if (desc) pairs.push({ key: "Description", value: desc });
  if (source) pairs.push({ key: "Source", value: source });
  if (software) pairs.push({ key: "Software", value: software });
  return pairs;
}

/**
 * Embeds UTF-8 `iTXt` (+ ASCII `tEXt` when purely ASCII) artist credit metadata chunks
 * into a PNG binary buffer immediately before its `IEND` chunk.
 * Strips any pre-existing `tEXt`/`iTXt`/`zTXt`/`eXIf` metadata chunks so only clean
 * artist credit remains.
 */
export function embedPngCreditMetadata(
  pngBytes: Uint8Array,
  credit: ArtistCreditMetadata
): { bytes: Uint8Array; fields: Record<string, string> } {
  if (!hasValidPngSignature(pngBytes)) {
    throw new Error("Input buffer is not a valid PNG file.");
  }

  const pairs = buildCreditFields(credit);
  const fieldsMap: Record<string, string> = {};
  const injectedChunks: Uint8Array[] = [];

  for (const { key, value } of pairs) {
    fieldsMap[key] = value;
    const isAscii = /^[\x20-\x7e]*$/.test(value);
    // Use tEXt for pure ASCII (universal compatibility) and iTXt for UTF-8 names/© symbols
    injectedChunks.push(isAscii ? buildTEXtChunk(key, value) : buildITXtChunk(key, value));
  }

  const keptChunks: Uint8Array[] = [PNG_SIGNATURE];
  let offset = 8;
  let iendChunk: Uint8Array | null = null;

  while (offset + 12 <= pngBytes.length) {
    const length = readUint32BE(pngBytes, offset);
    const totalChunkLen = 12 + length;
    if (offset + totalChunkLen > pngBytes.length) break;

    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );
    const slice = pngBytes.slice(offset, offset + totalChunkLen);
    offset += totalChunkLen;

    if (type === "IEND") {
      iendChunk = slice;
      break;
    }

    // Strip any old camera/EXIF/text metadata chunks before writing clean credit
    if (type === "eXIf" || type === "tEXt" || type === "iTXt" || type === "zTXt") {
      continue;
    }
    keptChunks.push(slice);
  }

  if (!iendChunk) {
    throw new Error("Malformed PNG: missing IEND chunk.");
  }

  const allParts = [...keptChunks, ...injectedChunks, iendChunk];
  const totalLen = allParts.reduce((sum, p) => sum + p.length, 0);
  const output = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of allParts) {
    output.set(part, cursor);
    cursor += part.length;
  }

  return { bytes: output, fields: fieldsMap };
}

/**
 * Reads back `tEXt` and uncompressed `iTXt` metadata chunks from a PNG buffer
 * so the UI and tests can verify the exact embedded artist credit.
 */
export function readPngCreditMetadata(pngBytes: Uint8Array): Record<string, string> {
  const result: Record<string, string> = {};
  if (!hasValidPngSignature(pngBytes)) return result;

  let offset = 8;
  while (offset + 12 <= pngBytes.length) {
    const length = readUint32BE(pngBytes, offset);
    const totalChunkLen = 12 + length;
    if (offset + totalChunkLen > pngBytes.length) break;

    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    offset += totalChunkLen;

    if (type === "tEXt") {
      const nul = pngBytes.indexOf(0, dataStart);
      if (nul > dataStart && nul < dataEnd) {
        const key = textDecoder.decode(pngBytes.slice(dataStart, nul));
        const val = textDecoder.decode(pngBytes.slice(nul + 1, dataEnd));
        result[key] = val;
      }
    } else if (type === "iTXt") {
      const nul1 = pngBytes.indexOf(0, dataStart);
      if (nul1 > dataStart && nul1 + 3 <= dataEnd) {
        const key = textDecoder.decode(pngBytes.slice(dataStart, nul1));
        const compFlag = pngBytes[nul1 + 1];
        if (compFlag === 0) {
          const nul2 = pngBytes.indexOf(0, nul1 + 3); // end of language tag
          if (nul2 >= 0 && nul2 < dataEnd) {
            const nul3 = pngBytes.indexOf(0, nul2 + 1); // end of translated keyword
            if (nul3 >= 0 && nul3 < dataEnd) {
              const val = textDecoder.decode(pngBytes.slice(nul3 + 1, dataEnd));
              result[key] = val;
            }
          }
        }
      }
    } else if (type === "IEND") {
      break;
    }
  }

  return result;
}

/**
 * Converts a Uint8Array PNG buffer into a base64 `data:image/png;base64,...` data URL.
 */
export function uint8ToPngDataUrl(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}
