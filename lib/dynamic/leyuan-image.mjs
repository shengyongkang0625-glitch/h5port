// Inspect the dimensions in the first chunk already read for the plan digest.
// PNG IHDR and common JPEG SOF markers only. A missing frame fails closed.
export function validShareImage(ext, bytes, valid = (w, h) => w >= 250 && h >= 200 && w * 4 === h * 5) {
  if (ext === '.png') return bytes.length >= 33 && bytes.readUInt32BE(8) === 13 &&
    bytes.toString('latin1', 12, 16) === 'IHDR' && valid(bytes.readUInt32BE(16), bytes.readUInt32BE(20))
  if (ext !== '.jpg' && ext !== '.jpeg') return false
  let offset = 2
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (offset + 2 > bytes.length || marker === 0xda || marker === 0xd9) return false
    const length = bytes.readUInt16BE(offset)
    if (length < 2 || offset + length > bytes.length) return false
    if ([0xc0, 0xc1, 0xc2].includes(marker))
      return length >= 11 && valid(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3))
    offset += length
  }
  return false
}
