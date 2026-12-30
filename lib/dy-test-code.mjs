import QRCode from 'qrcode-terminal/vendor/QRCode/index.js'
import { PNG } from 'pngjs'

// Encode the official IDE receipt locally. Never resolve the short link over HTTP.
export function testCode(link) {
  if (!/^https:\/\/t\.zijieimg\.com\/[!-~]+$/i.test(link) || link.length > 1024)
    throw Error('未识别的开发版链接')
  return qrImage(link)
}

// Each adapter validates its own provider's URL before encoding.
export function qrImage(link) {
  const qr = new QRCode(-1, 1)
  qr.addData(link)
  qr.make()
  const count = qr.getModuleCount(), scale = 10, size = (count + 8) * scale
  const img = new PNG({ width: size, height: size })
  img.data.fill(255)
  for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) {
    if (!qr.isDark(y, x)) continue
    for (let i = 0; i < scale; i++) for (let j = 0; j < scale; j++) {
      const base = 4 * (((y + 4) * scale + i) * size + (x + 4) * scale + j)
      img.data.fill(0, base, base + 3)
    }
  }
  return PNG.sync.write(img)
}
