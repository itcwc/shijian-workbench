import { Zip, ZipPassThrough } from 'fflate'

const CHUNK_SIZE = 1024 * 1024

export function archiveName(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join('')
  return 'Shijian-' + day + '-' + time + '.zip'
}

function entryName(raw: string, used: Set<string>): string {
  // 所有文件置于 ZIP 根目录，同时兼容 Windows 的保留字符和设备名。
  let name = (raw.split(/[\\/]/).pop() || '').normalize()
    .replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[ .]+$/, '') || 'file'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)) name = '_' + name

  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const extension = name.slice(stem.length)
  let candidate = name
  for (let i = 2; used.has(candidate.toLowerCase()); i++) {
    candidate = stem + ' (' + i + ')' + extension
  }
  used.add(candidate.toLowerCase())
  return candidate
}

export async function createTransferArchive(
  files: readonly File[],
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
): Promise<File> {
  signal?.throwIfAborted()
  if (!files.length) throw new RangeError('No files selected')

  const parts: BlobPart[] = []
  const sources = new WeakMap<Uint8Array, Blob>()
  const used = new Set<string>()
  const total = files.reduce((sum, file) => sum + file.size, 0)
  let processed = 0
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    // ZipPassThrough 原样回传数据块。复用文件切片，只为 ZIP 头和目录保留新字节。
    if (chunk.length) parts.push(sources.get(chunk) ?? chunk)
  })

  onProgress?.(0)
  for (const file of files) {
    // 照片和视频多已压缩，使用 ZIP 存储模式，避免手机重复编码。
    const entry = new ZipPassThrough(entryName(file.name, used))
    const year = new Date(file.lastModified).getFullYear()
    if (year >= 1980 && year <= 2099) entry.mtime = file.lastModified
    zip.add(entry)
    for (let start = 0; start < file.size; start += CHUNK_SIZE) {
      signal?.throwIfAborted()
      const slice = file.slice(start, start + CHUNK_SIZE)
      const data = new Uint8Array(await slice.arrayBuffer())
      signal?.throwIfAborted()
      sources.set(data, slice)
      entry.push(data)
      processed += data.byteLength
      if (processed < total) onProgress?.(processed / total)
    }
    entry.push(new Uint8Array(), true)
  }
  signal?.throwIfAborted()
  zip.end()
  const archive = new File(parts, archiveName(), { type: 'application/zip' })
  onProgress?.(1)
  return archive
}
