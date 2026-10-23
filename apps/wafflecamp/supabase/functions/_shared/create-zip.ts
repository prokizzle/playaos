export interface ZipFile {
  path: string;
  data: Uint8Array;
}

const textEncoder = new TextEncoder();

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()): { date: number; time: number } {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) |
    Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) |
    date.getDate();
  return { date: dosDate, time: dosTime };
}

function writeUint16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true);
}

function writeUint32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value >>> 0, true);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const MAX_ZIP32_VALUE = 0xffffffff;
const MAX_ZIP32_ENTRIES = 0xffff;

function normalizeZipPath(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  if (!normalized.trim()) {
    throw new Error("ZIP entry path cannot be empty");
  }
  if (
    normalized.startsWith("/") ||
    /^[A-Za-z]:\//.test(normalized) ||
    normalized.split("/").some((segment) =>
      !segment || segment === "." || segment === ".."
    )
  ) {
    throw new Error(`Unsafe ZIP entry path: ${path}`);
  }
  return normalized;
}

// Deliberately limited to ZIP32 "stored" entries: no compression and no ZIP64.
// Switch to a ZIP library if exports need compression or broader archive support.
export function createStoredZip(files: ZipFile[]): Uint8Array {
  if (files.length > MAX_ZIP32_ENTRIES) {
    throw new Error("ZIP32 archives support at most 65,535 files");
  }

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  const { date, time } = dosDateTime();
  let offset = 0;

  for (const file of files) {
    const zipPath = normalizeZipPath(file.path);

    if (file.data.length > MAX_ZIP32_VALUE) {
      throw new Error(
        `ZIP32 archives do not support files larger than 4GB: ${zipPath}`,
      );
    }

    const name = textEncoder.encode(zipPath);
    if (name.length > 0xffff) {
      throw new Error(`ZIP32 filename is too long: ${zipPath}`);
    }

    const checksum = crc32(file.data);
    const localHeader = new Uint8Array(30 + name.length);
    const localView = new DataView(localHeader.buffer);

    writeUint32(localView, 0, 0x04034b50);
    writeUint16(localView, 4, 20);
    writeUint16(localView, 6, 0x0800);
    writeUint16(localView, 8, 0);
    writeUint16(localView, 10, time);
    writeUint16(localView, 12, date);
    writeUint32(localView, 14, checksum);
    writeUint32(localView, 18, file.data.length);
    writeUint32(localView, 22, file.data.length);
    writeUint16(localView, 26, name.length);
    writeUint16(localView, 28, 0);
    localHeader.set(name, 30);

    localParts.push(localHeader, file.data);

    const centralHeader = new Uint8Array(46 + name.length);
    const centralView = new DataView(centralHeader.buffer);
    writeUint32(centralView, 0, 0x02014b50);
    writeUint16(centralView, 4, 20);
    writeUint16(centralView, 6, 20);
    writeUint16(centralView, 8, 0x0800);
    writeUint16(centralView, 10, 0);
    writeUint16(centralView, 12, time);
    writeUint16(centralView, 14, date);
    writeUint32(centralView, 16, checksum);
    writeUint32(centralView, 20, file.data.length);
    writeUint32(centralView, 24, file.data.length);
    writeUint16(centralView, 28, name.length);
    writeUint16(centralView, 30, 0);
    writeUint16(centralView, 32, 0);
    writeUint16(centralView, 34, 0);
    writeUint16(centralView, 36, 0);
    writeUint32(centralView, 38, 0);
    writeUint32(centralView, 42, offset);
    centralHeader.set(name, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + file.data.length;
    if (offset > MAX_ZIP32_VALUE) {
      throw new Error("ZIP32 archive exceeds 4GB");
    }
  }

  const centralDirectory = concat(centralParts);
  if (centralDirectory.length > MAX_ZIP32_VALUE) {
    throw new Error("ZIP32 central directory exceeds 4GB");
  }

  const endOfCentralDirectory = new Uint8Array(22);
  const eocd = new DataView(endOfCentralDirectory.buffer);
  writeUint32(eocd, 0, 0x06054b50);
  writeUint16(eocd, 4, 0);
  writeUint16(eocd, 6, 0);
  writeUint16(eocd, 8, files.length);
  writeUint16(eocd, 10, files.length);
  writeUint32(eocd, 12, centralDirectory.length);
  writeUint32(eocd, 16, offset);
  writeUint16(eocd, 20, 0);

  return concat([...localParts, centralDirectory, endOfCentralDirectory]);
}
