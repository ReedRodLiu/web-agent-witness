/**
 * bundle-zip.ts — 确定性 store-only ZIP 写出器（票 18 外发包装配）
 *
 * 设计约束（spec §4 / 工单 21「一键体验」）：
 *  - **不依赖外部 zip 工具**（Windows 双击路径下 `zip`/`tar` 不一定在 PATH），
 *    也不依赖任何 npm 依赖——纯 Node 内置 Buffer 实现。
 *  - **字节级确定性**：同一份 analysis 反复出包，得到的 `.zip` 字节完全一致；
 *    这复用 organize 的确定性（analysis/ 已由 `rawCompletedAt` 推导，不进墙上时钟），
 *    并补上 archive 层的确定性（固定 DOS 时间戳 + 条目按字典序 + CRC32）。
 *
 * 采用 STORE 方法（compression method = 0，不压缩）：外发包本就是已结构化的 JSON/NDJSON
 * 与截图副本，压缩收益有限，而确定性与可审计性优先。CRC32 自行实现（表驱动），
 * 不依赖 Node 版本是否提供 `zlib.crc32`。
 *
 * 仅支持「写出」；解压交给操作系统/外部工具（出包场景不需要本模块解压）。
 */
import fs from 'node:fs';
import path from 'node:path';

const CRC_TABLE: number[] = (() => {
  const t = new Array<number>(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

/** 表驱动 CRC32（IEEE 802.3，与 zip 规范一致）。 */
export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** 把本地路径归一为 zip 内部条目名（正斜杠、去前导分隔符）。 */
export function toZipEntryName(rel: string): string {
  return rel.split(/[\\/]+/).filter(Boolean).join('/');
}

/**
 * zip 内部 DOS 时间戳：固定为 1980-01-01 00:00:00（确定性，不进墙上时钟）。
 * 这是票 18「墙上时钟只进 manifest 过程段」在 archive 层的落地——zip 元数据不携带出包时刻。
 */
const FIXED_DOS_TIME = 0; // 秒/分/时 = 0
const FIXED_DOS_DATE = ((1980 - 1980) << 9) | (1 << 5) | 1; // 1980-01-01

interface ZipEntry {
  name: string;
  data: Buffer;
  crc: number;
  offset: number; // 本地头起点（中央目录回指用）
}

function localFileHeader(entry: ZipEntry): Buffer {
  const nameBuf = Buffer.from(entry.name, 'utf8');
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0); // 本地文件头签名
  header.writeUInt16LE(20, 4); // version needed to extract
  header.writeUInt16LE(0, 6); // general purpose bit flag
  header.writeUInt16LE(0, 8); // compression method = store
  header.writeUInt16LE(FIXED_DOS_TIME, 10);
  header.writeUInt16LE(FIXED_DOS_DATE, 12);
  header.writeUInt32LE(entry.crc, 14);
  header.writeUInt32LE(entry.data.length, 18); // compressed size
  header.writeUInt32LE(entry.data.length, 22); // uncompressed size
  header.writeUInt16LE(nameBuf.length, 26);
  header.writeUInt16LE(0, 28); // extra field length
  return Buffer.concat([header, nameBuf]);
}

function centralDirectoryHeader(entry: ZipEntry): Buffer {
  const nameBuf = Buffer.from(entry.name, 'utf8');
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0); // 中央目录头签名
  header.writeUInt16LE(20, 4); // version made by
  header.writeUInt16LE(20, 6); // version needed
  header.writeUInt16LE(0, 8); // flags
  header.writeUInt16LE(0, 10); // method = store
  header.writeUInt16LE(FIXED_DOS_TIME, 12);
  header.writeUInt16LE(FIXED_DOS_DATE, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.data.length, 20);
  header.writeUInt32LE(entry.data.length, 24);
  header.writeUInt16LE(nameBuf.length, 28);
  header.writeUInt16LE(0, 30); // extra
  header.writeUInt16LE(0, 32); // comment
  header.writeUInt16LE(0, 34); // disk number
  header.writeUInt16LE(0, 36); // internal attrs
  header.writeUInt32LE(0, 38); // external attrs
  header.writeUInt32LE(entry.offset, 42); // 本地头偏移
  return Buffer.concat([header, nameBuf]);
}

function endOfCentralDirectory(entryCount: number, centralDirSize: number, centralDirOffset: number): Buffer {
  const rec = Buffer.alloc(22);
  rec.writeUInt32LE(0x06054b50, 0); // EOCD 签名
  rec.writeUInt16LE(0, 4); // 当前磁盘号
  rec.writeUInt16LE(0, 6); // 起始磁盘号
  rec.writeUInt16LE(entryCount, 8); // 本盘中央目录条数
  rec.writeUInt16LE(entryCount, 10); // 总中央目录条数
  rec.writeUInt32LE(centralDirSize, 12);
  rec.writeUInt32LE(centralDirOffset, 16);
  rec.writeUInt16LE(0, 20); // 注释长度
  return rec;
}

/**
 * 把一组（条目名 → Buffer）确定性写出为 ZIP 字节。
 * 条目按字典序排序以保证字节级确定性；返回完整 zip 的 Buffer。
 */
export function buildZip(files: Map<string, Buffer>): Buffer {
  const entries: ZipEntry[] = [];
  const dedup = new Set<string>();
  // 按原始 key 排序（归一后的条目名字典序决定字节顺序），但**按原始 key 取数据**——
  // on Windows 原 key 含反斜杠，toZipEntryName 后才变正斜杠，lookup 必须用原始 key。
  const keys = [...files.keys()].sort((a, b) => toZipEntryName(a).localeCompare(toZipEntryName(b)));
  for (const key of keys) {
    const name = toZipEntryName(key);
    if (dedup.has(name)) continue; // 同名去重（目录遍历可能同时给文件与目录）
    dedup.add(name);
    const data = files.get(key)!;
    entries.push({ name, data, crc: crc32(data), offset: 0 });
  }

  const localParts: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const header = localFileHeader(e);
    e.offset = offset;
    localParts.push(header, e.data);
    offset += header.length + e.data.length;
  }
  const local = Buffer.concat(localParts);

  const centralParts: Buffer[] = [];
  for (const e of entries) centralParts.push(centralDirectoryHeader(e));
  const central = Buffer.concat(centralParts);

  const eocd = endOfCentralDirectory(entries.length, central.length, local.length);
  return Buffer.concat([local, central, eocd]);
}

/**
 * 把某个目录递归收集为（条目名 → Buffer）映射（仅文件，条目名 = 相对目录的归一路径）。
 * 用于把已生成的 `bundle/` 目录打包成确定性 zip。
 */
export function collectDirFiles(dir: string, base: string = dir): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const walk = (d: string): void => {
    for (const name of fs.readdirSync(d)) {
      const abs = path.join(d, name);
      const st = fs.statSync(abs);
      if (st.isDirectory()) walk(abs);
      else if (st.isFile()) out.set(path.relative(base, abs), fs.readFileSync(abs));
    }
  };
  walk(dir);
  return out;
}

/**
 * 把已生成的 `bundle/` 目录写成确定性 `.zip`（同步落盘；出包为低频一次性操作）。
 */
export function writeBundleZip(bundleDir: string, zipPath: string): { bytes: number; entryCount: number } {
  const files = collectDirFiles(bundleDir);
  const zip = buildZip(files);
  const fd = fs.openSync(zipPath, 'w');
  try {
    fs.writeSync(fd, zip, 0, zip.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  return { bytes: zip.length, entryCount: files.size };
}
