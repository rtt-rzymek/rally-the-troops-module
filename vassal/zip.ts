// A minimal zip reader (stored and deflated entries): enough for VASSAL's modules and saved games, which are zips.
import {inflateRawSync} from "node:zlib"

export interface Zip {
  /** The files in it, directories left out. */
  names: string[]
  read(name: string): Buffer
}

export function openZip(data: Buffer): Zip {
  // The end of central directory record is last, before a comment of unknown length.
  let end = data.length - 22
  while (end >= 0 && data.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error("not a zip file")
  let at = data.readUInt32LE(end + 16)
  const entries = new Map<string, {method: number, size: number, offset: number}>()
  for (let i = data.readUInt16LE(end + 10); i > 0; i--) {
    if (data.readUInt32LE(at) !== 0x02014b50) throw new Error("damaged zip file")
    const nameEnd = at + 46 + data.readUInt16LE(at + 28)
    const name = data.toString("utf8", at + 46, nameEnd)
    if (!name.endsWith("/"))
      entries.set(name, {method: data.readUInt16LE(at + 10), size: data.readUInt32LE(at + 20), offset: data.readUInt32LE(at + 42)})
    at = nameEnd + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
  }
  return {
    names: [...entries.keys()],
    read(name) {
      const entry = entries.get(name)
      if (!entry) throw new Error(`no ${name} in the zip`)
      const {method, size, offset} = entry
      const start = offset + 30 + data.readUInt16LE(offset + 26) + data.readUInt16LE(offset + 28)
      const raw = data.subarray(start, start + size)
      if (method === 0) return Buffer.from(raw)
      if (method === 8) return inflateRawSync(raw)
      throw new Error(`${name}: unsupported compression ${method}`)
    },
  }
}
