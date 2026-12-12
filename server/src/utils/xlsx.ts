import zlib from 'zlib'

// Minimal .xlsx reader: first worksheet only, values as strings.
// An .xlsx file is a zip; we read the central directory and inflate the two parts we need.

export function readZipEntry(buf: Buffer, wanted: string): Buffer | null {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('Not a zip file')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt zip directory')
    const method = buf.readUInt16LE(p + 10)
    const compSize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOff = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    if (name === wanted) {
      const lNameLen = buf.readUInt16LE(localOff + 26)
      const lExtraLen = buf.readUInt16LE(localOff + 28)
      const start = localOff + 30 + lNameLen + lExtraLen
      const data = buf.subarray(start, start + compSize)
      if (method === 0) return Buffer.from(data)
      if (method === 8) return zlib.inflateRawSync(data)
      throw new Error(`Unsupported zip compression ${method}`)
    }
    p += 46 + nameLen + extraLen + commentLen
  }
  return null
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
}

function textOf(xml: string): string {
  let out = ''
  for (const m of xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) out += m[1]
  return unescapeXml(out)
}

function colIndex(ref: string): number {
  const letters = ref.replace(/\d/g, '')
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export function readXlsxRows(buf: Buffer): string[][] {
  const sheet = readZipEntry(buf, 'xl/worksheets/sheet1.xml')
  if (!sheet) throw new Error('No worksheet found')
  const sharedRaw = readZipEntry(buf, 'xl/sharedStrings.xml')
  const shared: string[] = sharedRaw
    ? Array.from(sharedRaw.toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)).map((m) => textOf(m[1]))
    : []
  const rows: string[][] = []
  for (const rm of sheet.toString('utf8').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = []
    for (const cm of rm[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1]
      if (!ref) continue
      const type = /t="(\w+)"/.exec(attrs)?.[1]
      const body = cm[2] ?? ''
      let value = ''
      if (type === 'inlineStr') value = textOf(body)
      else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
        if (v !== undefined) value = type === 's' ? (shared[Number(v)] ?? '') : unescapeXml(v)
      }
      row[colIndex(ref)] = value
    }
    rows.push(Array.from(row, (c) => c ?? ''))
  }
  return rows
}
