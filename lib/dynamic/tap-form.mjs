const nonempty = (s) => typeof s === 'string' && /^[^\p{Cc}]{1,16384}$/u.test(s)
const future = (n) => /^[1-9]\d{9,10}$/.test(String(n)) && Number(n) * 1000 > Date.now()
const url = (s) => typeof s === 'string' && /^https:\/\/[a-z0-9.-]+\/?[a-z0-9_./-]*$/i.test(s) &&
  s.length <= 2048 && URL.canParse(s) && !s.includes('..')
const key = (s) => typeof s === 'string' && /^[a-z0-9_.-]{1,100}$/i.test(s)
const codeFields = ['access_id','expire_at','file_field','key_prefix','policy','provider','signature','upload_url']

function ticket(body, args) {
  const prefix = body.key_prefix
  if (body.provider !== 'oss_post' || !codeFields.every(k => k === 'expire_at' || nonempty(body[k])) ||
      !future(body.expire_at) || !key(body.file_field) || !url(body.upload_url)) return false
  const target = args.card_id ? 'card-' + args.card_id : 'award-' + args.award_id
  const match = /^activity\/redeem_code\/\d{8}\/cli\/(\d+)\/(\d+)\/[1-9]\d*\/(\d+)\/([^/]+)\/$/.exec(prefix)
  return !!match && match[1] === String(args.developer_id) && match[2] === String(args.app_id) &&
    match[3] === String(args.review_id) && match[4] === target
}
function form(upload) {
  return upload?.mode === 'form' && key(upload.provider) && url(upload.url) && key(upload.file_field) &&
    Array.isArray(upload.fields) && upload.fields.length > 0 && upload.fields.length <= 64 &&
    upload.fields.every((f) => key(f?.name) && nonempty(f.value)) &&
    new Set(upload.fields.map(f => f.name.toLowerCase())).size === upload.fields.length
}

// The native Windows operation issues short-lived OSS credentials. Only
// these fields may reach the caller's private file, never the public receipt.
function multipart({ expires_at, upload }) {
  const { mode, provider, endpoint, region, bucket, object_key, credentials, callback } = upload ?? {}
  if (!future(expires_at) || mode !== 'multipart' || provider !== 'oss' ||
      !key(region) || typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
      endpoint !== 'https://oss-' + region + '.aliyuncs.com' ||
      !nonempty(object_key) || /[\\?#]|(^|\/)\.{0,2}(\/|$)/.test(object_key) ||
      (callback != null && !nonempty(callback))) return
  const { access_key_id, access_key_secret, security_token } = credentials ?? {}
  if (![access_key_id, access_key_secret, security_token].every(nonempty)) return
  return { expires_at, upload: { mode, provider, endpoint, region, bucket, object_key, callback,
    credentials: { access_key_id, access_key_secret, security_token } } }
}

export function tapForm(operation, input) {
  if (operation === 'uploadWindowsPackage') {
    input.properties.file_name.pattern = '^[^./\\\\:*?"<>|\\x00-\\x20](?:[^/\\\\:*?"<>|\\x00-\\x1f]*[^./\\\\:*?"<>|\\x00-\\x20])?$'
    input.properties.idempotency_key.description = '可省略，官方 CLI 自动生成。此操作不去重，每次申请会签发新的凭据。'
    return {
      added: '0.41', requiredResult: true, sensitive: true,
      outputFields: ['expires_at'], privateFields: { expires_at: 'expires_at', upload: 'upload' },
      details: '只向官方申请短期 OSS 分片上传许可，不传文件。每次申请签发新凭据。保存在本人独占的 0700 目录内的新 JSON（0600），用毕删除，禁止分享。',
      verify: body => !!multipart(body), privateResult: multipart,
    }
  }
  const code = operation === 'prepareGameSignCodeUpload'
  const handle = { uploadH5Package: 'artifact_id', uploadMiniAppPackage: 'task_id', uploadApk: 'expires_at' }[operation]
  if (code) {
    input.oneOf = [{ required: ['award_id'] }, { required: ['card_id'] }]
    for (const field of ['award_id', 'card_id', 'review_id']) input.properties[field].minimum = 1
  } else if (operation === 'uploadApk') {
    input.properties.file_name.pattern = '^[^./\\\\:\\x00-\\x1f][^/\\\\:\\x00-\\x1f]*\\.[aA][pP][kK]$'
  } else if (!handle) throw Error('Unknown upload form')
  const fields = code ? codeFields : [handle, 'upload']
  return {
    added: '0.40', steps: [{ operation, effect: 'write' }], outputFields: code ? ['expire_at'] : [handle],
    requiredResult: true, sensitive: true, privateFields: Object.fromEntries(fields.map(k => [k, k])),
    details: '仅申请短期表单许可，不传文件。敏感结果只写入当前用户独占目录（0700）下的新 JSON（0600）。用毕删除，禁止分享或提交。' +
      (operation === 'uploadH5Package' ? '首次申请可能初始化小游戏主体、开放平台 Client 和 TapDB。' : ''),
    verify(body, args) {
      if (code) return ticket(body, args)
      if (!form(body.upload)) return false
      if (handle === 'expires_at') return future(body.expires_at)
      if (handle === 'task_id') return key(body.task_id)
      return /^[1-9]\d{0,18}$/.test(String(body.artifact_id))
    },
    privateResult(body) {
      if (code) return Object.fromEntries(fields.map(k => [k, body[k]]))
      const { mode, provider, url, file_field, fields: parts } = body.upload
      return { [handle]: body[handle], upload: {
        mode, provider, url, file_field, fields: parts.map(({ name, value }) => ({ name, value })),
      } }
    },
  }
}
