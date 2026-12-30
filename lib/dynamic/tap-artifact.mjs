import path from 'node:path'
import { fail, validDay } from './primitives.mjs'

const MiB = 1024 ** 2
const raster = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']
const images = ['.png', '.jpg', '.jpeg']
const files = {
  uploadImage: [raster, 10 * MiB, ['asset_id']],
  uploadReviewComplaintImage: [images, 5 * MiB],
  uploadCommunityMomentImage: [raster, 10 * MiB],
  uploadGameSignImage: [['.png'], 10 * MiB],
  uploadImageGalleryImage: [images, 10 * MiB],
  uploadNewVersionImage: [images, 10 * MiB],
  uploadReserveMilestoneRewardImage: [['.png'], 100 * 1024],
  importImageGalleryCodes: [['.csv', '.xlsx'], 10 * MiB, ['activity_id', 'prize_id', 'import_id', 'status']],
  uploadNewVersionGiftCodes: [['.csv', '.txt'], MiB, ['id', 'action']],
  importNewVersionGiftCodes: [['.csv', '.txt'], MiB, ['id', 'action']],
  uploadActivationCode: [['.csv'], 10 * MiB],
  uploadTrialPackage: [['.zip'], 1999999],
}
const privateFields = {
  uploadImage: { image_url: 'image_url' },
  uploadCommunityMomentImage: { image_url: 'image_url' },
  uploadReviewComplaintImage: { image_url: 'image_url' },
  uploadGameSignImage: { url: 'url' },
  uploadNewVersionImage: { url: 'url' },
  uploadImageGalleryImage: { image_url: 'image.url' },
  uploadReserveMilestoneRewardImage: { bonus_icon: 'bonus_icon', bonus_grayscale_url: 'bonus_grayscale_url' },
  uploadActivationCode: { activation_code_oss_key: 'oss_key' },
}
const activationKey = /^app_files\/([1-9]\d*)\/(\d{4}-\d\d-\d\d)\/[A-Za-z0-9]{8}\/([A-Za-z0-9_-]{1,200}\.[cC][sS][vV])$/
const rewardKey = /^activity\/redeem_code\/(\d{4})(\d\d)(\d\d)\/cli\/([1-9]\d*)\/([1-9]\d*)\/[1-9]\d{0,18}\/([1-9]\d*)\/((?:award|card)-[1-9]\d*)\/[A-Za-z0-9_-]{1,200}\.csv$/

function activation(value, args) {
  const match = typeof value === 'string' && activationKey.exec(value)
  return match && match[1] === String(args.app_id) && validDay(match[2]) && match[3]
}

function invalid(field) {
  fail('INVALID_ARGUMENT', '文件格式或对象路径与指定目标不符', [field])
}

// Multipart values are absolute paths inside the isolated working directory.
// Only the CLI translates these paths to file parts. Never accept a second
// file parameter, a storage URL or a caller-defined multipart field.
export function tapArtifact(operation, input) {
  const p = input.properties
  const [extensions, maxBytes, outputFields = []] = files[operation] ?? []
  const image = p.image?.format === 'binary'
  if (extensions) {
    delete p.image
    p.file = {
      type: 'string', minLength: 1, maxLength: 4096,
      description: '本地文件绝对路径，支持 ' + extensions.join('、') + '，最多 ' + maxBytes + ' 字节。',
    }
    input.required = [...new Set([...input.required.filter((k) => k !== 'image'), 'file'])]
  } else if (operation === 'importGameSignCodes') {
    input.oneOf = [{ required: ['award_id'] }, { required: ['card_id'] }]
    p.oss_key.pattern = rewardKey.source
    p.oss_key.description = '已上传文件的对象键。日期后依次为 cli、开发者 ID、应用 ID、活动 ID、审核单 ID、award-奖励 ID 或 card-卡片 ID、文件名。'
    outputFields.push('review_id', 'award_id', 'card_id')
  } else if (operation === 'importActivationCode') {
    p.activation_code_oss_key.pattern = activationKey.source
    p.platforms.uniqueItems = true
  } else throw Error('Unknown TapTap artifact operation')
  const extra = {
    uploadTrialPackage: { maxUnpackedBytes: maxBytes },
    uploadReserveMilestoneRewardImage: { width: 200, height: 200 },
    uploadNewVersionGiftCodes: { codeList: true },
    importNewVersionGiftCodes: { codeList: true },
  }
  const description = {
    uploadNewVersionGiftCodes: '传入活动编号 id（正整数），把单列 CSV 或 TXT 交给草稿。每行一个码，最多 100 个英文字母、数字、下划线或连字符。',
    uploadCommunityMomentImage: '上传单张帖子图片。支持 PNG、JPEG、GIF、BMP、WebP。可指定 resultFile 私密保存 image_url。',
    uploadActivationCode: '上传激活码 CSV。用 resultFile 保存 activation_code_oss_key，供单独授权的 import-activation-code 使用。',
    uploadImageGalleryImage: '上传活动或奖品图片。用 resultFile 可保存 image_url，控制台不会返回原始图片对象。',
    uploadNewVersionImage: '上传一张 JPG 或 PNG，礼包图仅 PNG。可用 resultFile 私密保存 url，不修改草稿。',
  }[operation]
  return {
    ...(description && { description }),
    added: '0.39', outputFields,
    ...(privateFields[operation] && { privateFields: privateFields[operation] }),
    steps: [{ effect: 'write', operation }],
    details: '仅返回可核对的编号或状态，省略上传地址、对象路径和凭据。异步导入受理后需回查。',
    ...(extensions && { artifact: { field: 'file', extensions: [...extensions], maxBytes, ...extra[operation] } }),
    data(args) {
      if (extensions) {
        const ext = path.extname(args.file).toLowerCase()
        if (!path.isAbsolute(args.file) || !extensions.includes(ext) ||
            (args.purpose === 'gift' && ext !== '.png')) invalid('file')
        if (image) {
          const { file, ...rest } = args
          return { ...rest, image: file }
        }
      } else if (operation === 'importGameSignCodes') {
        const [, year, month, day, dev, app, review, target] = rewardKey.exec(args.oss_key)
        if (!validDay([year, month, day].join('-')) || dev !== String(args.developer_id) ||
            app !== String(args.app_id) || review !== String(args.review_id) ||
            target !== (args.card_id ? 'card-' + args.card_id : 'award-' + args.award_id)) invalid('oss_key')
      } else if (!activation(args.activation_code_oss_key, args)) invalid('activation_code_oss_key')
      return args
    },
  }
}

function positive(v) {
  return (Number.isSafeInteger(v) && v > 0) ||
    (typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v) && BigInt(v) <= 9223372036854775807n)
}
const same = (v, id) => positive(v) && String(v) === String(id)
const url = (v) => typeof v === 'string' && /^https:\/\/[a-z0-9.-]+\/[a-z0-9_./-]+$/i.test(v) &&
  !v.includes('..') && v.length <= 2048 && URL.canParse(v)

// These checks supplement the required native fields and completed envelope.
// An asynchronous import is only an acknowledgement of dispatch.
export function verifyArtifact(op, body, args, file) {
  switch (op) {
    case 'uploadImage':
      return positive(body.asset_id) && url(body.image_url)
    case 'uploadReviewComplaintImage':
      return url(body.image_url) &&
        /^https:\/\/tap-private-img(-tc)?\.tapimg\.com\/complaint\/etag\/[A-Za-z0-9_-]+(\.[A-Za-z0-9]+)?$/.test(body.image_url)
    case 'uploadCommunityMomentImage':
      return url(body.image_url) && positive(body.width) && positive(body.height)
    case 'uploadGameSignImage':
    case 'uploadNewVersionImage':
      return url(body.url) && positive(body.width) && positive(body.height) && positive(body.size) &&
        ['png', 'jpg', 'jpeg'].includes(body.format?.toLowerCase())
    case 'uploadImageGalleryImage':
      return body.purpose === args.purpose && url(body.image?.url)
    case 'uploadReserveMilestoneRewardImage':
      return url(body.bonus_icon) && url(body.bonus_grayscale_url) &&
        same(body.width, 200) && same(body.height, 200) && positive(body.size_bytes)
    case 'importImageGalleryCodes':
      return same(body.activity_id, args.activity_id) && same(body.prize_id, args.prize_id) &&
        ['accepted', 'processing', 'completed'].includes(body.status) &&
        typeof file?.sha256 === 'string' && body.import_id === file.sha256
    case 'importNewVersionGiftCodes':
      return same(body.id, args.id) && body.source === 'event' && body.action === 'import_accepted' &&
        Array.isArray(body.gifts) && body.gifts.some((g) => same(g?.gift_id, args.gift_id) && g.language === 'zh_CN')
    case 'uploadNewVersionGiftCodes':
      return same(body.id, args.id) && body.source === 'draft' && body.action === 'file_prepared_for_review'
    case 'uploadTrialPackage':
      return typeof file?.sha256 === 'string' && body.draft?.sha256 === file.sha256 &&
        same(body.draft.packed_bytes, file.bytes)
    case 'uploadActivationCode':
      return typeof body.file_name === 'string' && activation(body.oss_key, args) === body.file_name &&
        same(body.size, file?.bytes)
    case 'importActivationCode':
      return Object.keys(body).length === 0
    case 'importGameSignCodes':
      return same(body.review_id, args.review_id) && positive(body.applied_at) &&
        ['award_id', 'card_id'].every((k) => args[k] === undefined ? body[k] === null : same(body[k], args[k]))
    default:
      return false
  }
}
