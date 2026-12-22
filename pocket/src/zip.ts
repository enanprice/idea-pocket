// A plain .zip with nothing squeezed: recordings are already compressed, so packing them again would only cost time.
// shortcut: no more than 65,535 files or 4 GB, which is far past what a phone would hold; bigger needs the "zip64" layout.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n });
const crc32 = (b: Uint8Array) => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0 };

export class Zip {
  private parts: Blob[] = []; private index: Uint8Array<ArrayBuffer>[] = []; private at = 0;
  add(name: string, bytes: Uint8Array<ArrayBuffer>, when: number) {
    const title = new TextEncoder().encode(name), t = new Date(when), year = Math.max(1980, t.getFullYear());
    const facts = new DataView(new ArrayBuffer(26)); // the part the file's own header and the index share
    [20, 0x800 /* names are UTF-8 */, 0, (t.getHours() << 11) | (t.getMinutes() << 5) | (t.getSeconds() >> 1), ((year - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate()].forEach((v, i) => facts.setUint16(i * 2, v, true));
    facts.setUint32(10, crc32(bytes), true); facts.setUint32(14, bytes.length, true); facts.setUint32(18, bytes.length, true); facts.setUint16(22, title.length, true);
    const shared = new Uint8Array(facts.buffer), entry = new Uint8Array(46 + title.length);
    entry.set([0x50, 0x4b, 1, 2, 20, 0]); entry.set(shared, 6); new DataView(entry.buffer).setUint32(42, this.at, true); entry.set(title, 46);
    this.index.push(entry);
    this.parts.push(new Blob([new Uint8Array([0x50, 0x4b, 3, 4]), shared, title, bytes])); // handed to the browser now, so it needn't all sit in memory
    this.at += 30 + title.length + bytes.length;
  }
  done(): Blob {
    const end = new DataView(new ArrayBuffer(22)), n = this.index.length;
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, n, true); end.setUint16(10, n, true);
    end.setUint32(12, this.index.reduce((s, e) => s + e.length, 0), true); end.setUint32(16, this.at, true);
    return new Blob([...this.parts, ...this.index, end.buffer], { type: "application/zip" });
  }
}
