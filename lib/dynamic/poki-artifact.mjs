import fs from 'node:fs'
import path from 'node:path'
import { fail } from './primitives.mjs'

const images = ['.png', '.jpg', '.jpeg']
const media = {
  video_gameplay: ['.mp4', '.mov'],
  image_screenshot: images,
  image_logo_icon: ['.png'],
  image_logo_lockup: ['.png'],
  image_character: ['.png'],
  image_background: images,
  extra_asset: [...images, '.gif', '.mp4'],
}

const file = (extensions, limit, fileName) => ({
  field: 'file',
  extensions,
  maxBytes: limit * 1024 ** 2,
  ...(fileName ? { fileName } : {}),
})

export const uploads = {
  'thumbnail-ab-tests create': {
    artifact: file(images, 10),
    flag: 'thumbnailFile',
    description: '上传一张 PNG 或 JPEG 图片作为 B 组，创建缩略图实验草稿。',
    details: '不会启动实验。图片最多 10 MiB。',
    type: 'game_thumbnail_ab_tests',
  },
  'media-kit upload': {
    artifact: file([...new Set(Object.values(media).flat())], 100),
    flag: 'file',
    description: '向已获批游戏上传一份媒体素材。',
    details: '单个文件最多 100 MiB。按素材类型校验扩展名。只确认接收，不等待处理完成。',
    type: 'marketing_assets',
  },
  'versions upload': {
    artifact: { ...file(['.html'], 100, 'index.html'), singlePage: true },
    flag: 'buildDir',
    description: '把单文件 index.html 构建上传为新版本。',
    details: '仅打包隔离目录中的 index.html，需自含全部本地资源。不等待处理完成，不激活版本。',
    type: 'game_versions',
  },
}

// Replace native directory/repeatable inputs with exactly one staged file.
export function uploadInput(upload, input, binding) {
  const { flag, artifact } = upload
  const index = input.required.indexOf(flag)
  if (index >= 0) input.required.splice(index, 1)
  delete input.properties[flag]
  input.required.push('file')
  input.properties.file = {
    type: 'string',
    minLength: 1,
    maxLength: 4096,
    description: '单个文件的绝对路径，' + (artifact.fileName ?? artifact.extensions.join('、')),
  }
  const native = binding.flags[flag]
  delete binding.flags[flag]
  binding.flags.file = native
}

export function uploadValue(upload, args, preparing) {
  const { artifact, flag } = upload
  const name = args.file
  const extensions = args.type ? media[args.type] : artifact.extensions
  const invalid = () => fail('INVALID_ARGUMENT', '请核对上传文件、类型和绝对路径', ['file'])
  if (
    !path.isAbsolute(name) ||
    /[\x00-\x1f\x7f]/.test(name) ||
    name.split(path.sep).includes('..') ||
    !extensions?.includes(path.extname(name).toLowerCase())
  )
    invalid()
  if (flag !== 'buildDir') return name
  if (path.basename(name) !== artifact.fileName) invalid()
  const directory = path.dirname(name)
  // Never let a recursive ZIP operation include a sibling file.
  if (preparing) {
    const entries = fs.readdirSync(directory, { withFileTypes: true })
    if (entries.length !== 1 || entries[0].name !== artifact.fileName || !entries[0].isFile()) invalid()
  }
  return directory
}
