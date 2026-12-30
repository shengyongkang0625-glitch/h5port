// Contracts describe one call, never a workflow. "output" is rooted at outputPath
// in a successful executed response. Open provider objects may carry extra fields.
import { helpOutput } from './help-expanded.mjs'
import { selectedOutput } from './projection.mjs'
import { pokiOutput } from './poki-output.mjs'
import { createHash } from 'node:crypto'
import httpReads from './http-reads.json' with { type: 'json' }

const string = { type: 'string' },
  bool = { type: 'boolean' },
  int = { type: 'integer' },
  record = { type: 'object' }
const scalar = { type: ['string', 'number', 'boolean'] }
const array = (items) => ({ type: 'array', items })
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const open = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: true,
})
const literal = (value) => ({ type: typeof value, const: value })
const sha256 = { ...string, pattern: '^[a-f0-9]{64}$' }
const md5 = { ...string, pattern: '^[a-f0-9]{32}$' }
const fileId = { ...string, description: 'Uploaded asset ID', minLength: 1, maxLength: 256 }
const version = {
  version: string,
  status: int,
  statusText: string,
  auditStatus: int,
  auditStatusText: string,
}
const work = object({ appId: string, appName: string, ...version }, ['appId'])
const codes = array(object({ code: string }))
const pkg = { type: literal('pkg'), size: int, sha256, md5 }
const check = object({ valid: literal(true), scope: literal('parameters-only'), fields: array(string) })
const doc = open(
  {
    environment: string,
    url: string,
    content: string,
    etag: { type: ['string', 'null'] },
    revision: { type: ['string', 'null'] },
  },
  ['content'],
)
const xhs = {
  version: string,
  help: string,
  'docs urls': open({
    environment: string,
    origin: string,
    baseUrl: string,
    indexUrl: string,
    skillUrl: string,
    topicsUrl: string,
  }),
  'docs skill': doc,
  'docs index': doc,
  'docs topics': open({ environment: string, url: string, topics: record, catalog_revision: string }, [
    'topics',
  ]),
  'docs get': open(
    {
      environment: string,
      origin: string,
      catalogUrl: string,
      catalogRevision: string,
      topics: array(string),
      documents: array(record),
    },
    ['documents'],
  ),
  'agent-management status': open(
    { agentManagement: { ...string, enum: ['on', 'off'] }, agentManagementChanged: bool },
    ['agentManagement'],
  ),
  'auth status': object({
    status: literal('authenticated'),
    method: { ...string, enum: ['device', 'secret'] },
    source: literal('local_file'),
  }),
  config: object(
    {
      categories: codes,
      authorizations: codes,
      advancedAbilityOptions: codes,
      configs: object(
        {
          canSetPaid: string,
          canSetReward: string,
          minPrice: string,
          maxPrice: string,
          rewardMessageMaxLength: string,
        },
        [],
      ),
    },
    ['categories', 'authorizations', 'configs'],
  ),
  list: object({ apps: array(work), total: int, pageNum: int, pageSize: int }),
  status: work,
  history: object({ requestedAppId: string, versions: array(object(version, [])) }),
  'upload-check': object({
    ...pkg,
    type: { ...string, enum: ['pkg', 'image'] },
    valid: literal(true),
    scope: literal('file-only'),
    format: string,
  }),
  'preview-check': check,
  'edit-check': check,
  'submit-check': check,
  upload: object({ fileId, ...pkg }),
  preview: object(
    {
      previewCreated: literal(true),
      qrCodePath: { ...string, description: 'Private local PNG' },
      previewAppId: { ...string, description: 'Preview identifier only. Use list for a work ID.' },
      expiresAt: { type: ['string', 'integer'] },
    },
    ['previewCreated', 'qrCodePath'],
  ),
}
const pageFields = { offset: scalar, pageSize: scalar, total: scalar, totalCount: scalar }
const leyuan = {
  help: object({ help: string }),
  version: object({ version: string }),
  status: object(
    {
      projectType: literal('h5'),
      gameCode: { type: ['string', 'null'] },
      grantPresent: bool,
      accessUnexpired: bool,
    },
    ['projectType', 'grantPresent', 'accessUnexpired'],
  ),
  'bundle-check': object({
    bundle: literal('ok'),
    engine: literal('h5'),
    scope: literal('zip-structure-only'),
    bytes: int,
    sha256,
  }),
  'game list': object(
    {
      ...pageFields,
      dataList: array(
        object(
          {
            code: scalar,
            name: scalar,
            gameName: scalar,
            version: scalar,
            upgradeVersion: scalar,
            status: scalar,
            auditStatus: scalar,
            gameMarks: array(int),
          },
          ['code'],
        ),
      ),
    },
    ['dataList'],
  ),
  'game sdk-switches get': object({
    gameCode: string,
    switches: array(object({ type: scalar, enabled: scalar, status: scalar, switchStatus: scalar }, [])),
  }),
  'game sharing list': object(
    {
      ...pageFields,
      dataList: array(object({ materialId: scalar, auditStatus: scalar, status: scalar }, ['materialId'])),
    },
    ['dataList'],
  ),
}
const prefix = 'xiaohongshu.minitool.'
const from = (method, path, select = false) => ({
  method: prefix + method,
  path: 'data.' + path,
  ...(select ? { select: 'one' } : {}),
})
const appId = from('list', 'apps[].appId', true)
const previewInputs = { pkgFileId: from('upload', 'fileId'), md5: from('upload', 'md5') }
const externalImage = {
  external: true,
  description: 'Existing image file ID. No image upload through this executor.',
}
const inputSources = {
  upload: {
    expectedSha256: { ...from('upload-check', 'sha256'), match: { file: 'file' }, when: { type: 'pkg' } },
  },
  preview: { ...previewInputs, iconFileId: externalImage },
  'preview-check': { ...previewInputs, iconFileId: externalImage },
  status: { appId },
  history: { appId },
  'edit-check': { appId, iconFileId: externalImage, coverFileId: externalImage },
  'submit-check': {
    ...previewInputs,
    appId,
    iconFileId: externalImage,
    coverFileId: externalImage,
    categories: from('config', 'categories[].code', true),
  },
}
const archive = (field, limit) => ({ kind: 'h5-zip', field, absolutePath: true, maxBytes: limit * 1024 ** 2 })
const artifacts = {
  'taptap.cli.check-h5-package': archive('file', 300),
  'xiaohongshu.minitool.upload-check': archive('file', 10),
  'xiaohongshu.minitool.upload': archive('file', 10),
  'leyuan.cli.bundle-check': archive('zip', 240),
}

const authChecks = {
  taptap: 'taptap.overview',
  bilibili: 'bilibili.toy.whoami',
  douyin: 'douyin.bridge.auth.status',
  'poki.cli': 'poki.cli.auth.status',
  'xiaohongshu.minitool': prefix + 'auth.status',
}
const effects = {
  'taptap.cli.check-h5-package': { effect: 'preflight', receiptFields: ['scope', 'sha256', 'bytes'] },
  [prefix + 'upload']: { effect: 'upload', receiptFields: ['fileId', 'sha256', 'md5', 'size'] },
  [prefix + 'preview']: { effect: 'preview', receiptFields: ['previewCreated', 'previewAppId', 'expiresAt'] },
  [prefix + 'upload-check']: { effect: 'preflight', receiptFields: ['scope', 'sha256', 'md5', 'size'] },
  'leyuan.cli.bundle-check': { effect: 'preflight', receiptFields: ['scope', 'sha256', 'bytes'] },
}
export function describeCall(id, method, permit) {
  const key = method.path.join(' ')
  const extra = { effect: method.risk, ...effects[method.name] }
  if (method.auth.mode === 'official-cli' && authChecks[id] && authChecks[id] !== method.name)
    extra.authCheck = authChecks[id]
  if (method.auth.agentManagement) extra.managementCheck = prefix + 'agent-management.status'
  if (id === 'xiaohongshu.minitool' && inputSources[key]) extra.inputSources = inputSources[key]
  if (artifacts[method.name]) extra.accepts = artifacts[method.name]
  const output = permit.select
    ? selectedOutput(method.output, permit.select)
    : method.output ?? resultSchema(id, key, permit)
  const outputCoverage = method.identity || permit.select
    ? 'projected'
    : method.output
      ? 'native'
      : !output
        ? 'unavailable'
        : output.additionalProperties === true
          ? 'open'
          : 'projected'
  const spec = { ...method, ...structuredClone(extra), output: structuredClone(output), outputCoverage }
  spec.contractSha256 = createHash('sha256').update(JSON.stringify(spec)).digest('hex')
  return spec
}

function resultSchema(id, key, permit) {
  const expanded = helpOutput(id, key)
  if (expanded) return expanded
  switch (id) {
    case 'taptap':
      if (key === 'cli check-h5-package')
        return object({
          scope: literal('zip-structure-only'), bytes: int, sha256, entrypoint: string, entryCount: int,
          violations: { ...array(string), maxItems: 0 }, warnings: codes, networkRequests: literal(0), toolVersion: string,
        })
      return
    case 'xiaohongshu.minitool':
      return xhs[key]
    case 'leyuan.cli':
      return leyuan[key]
    case 'bilibili':
      return toy[key]
    case 'douyin':
      return key === 'status'
        ? open({
            task: open({ stage_text: string, publish_status_text: string, fail_reason: string }),
            publish_status_text: string,
          })
        : open({ tasks: array(record), ok: bool })
    case 'wechat.api':
    case 'toutiao.api':
      return httpSchema(httpReads[id.split('.')[0]][key])
    case 'toutiao.dymg':
      return open({ error: literal(0), data: record }, ['error', 'data'])
    case 'wechat.helper':
      return object(Object.fromEntries(permit.booleans.map((key) => [key, bool])))
    case 'wechat.ci':
      return object({
        sdk: string,
        version: string,
        compiled: literal(true),
        level: literal('offline-compile'),
        compiledFiles: int,
        compiledBytes: int,
        excludedFiles: int,
        excludedExtensions: { type: 'object', additionalProperties: { type: 'integer', minimum: 1 } },
        check: string,
      })
    case 'toutiao.ide':
      return key === 'check-ide-status'
        ? object({ ideOnline: bool, loginExpired: bool, skillVersion: string }, ['ideOnline'])
        : object({ appids: array(object({ appid: string, projectType: string, isSandbox: bool })) })
    case 'alipay.minidev':
      return key === 'build'
        ? object({ compiled: literal(true), compileType: string, enableSubPack: bool }, ['compiled'])
        : string
    case 'quickgame.qg':
      return key === 'build'
        ? object({
            compiled: literal(true),
            buildType: literal('dev'),
            subpackages: int,
            packageName: string,
            versionCode: int,
            bytes: int,
            sha256,
          })
        : object({ [key]: string })
    case 'bilibili.sgame':
    case 'xiaohongshu.xmc':
      return string
    case 'poki.cli':
      return poki(key)
    default:
      return null
  }
}

const card = open({ id: scalar, title: string, category: string, play_count: int })
const toys = open({ pn: int, ps: int, total: int, list: array(card) }, ['list'])
const toy = {
  'plaza categories': open({ list: array(open({ code: string, label: string })) }, ['list']),
  'plaza list': toys,
  'plaza weekly': open({
    edition_no: int,
    status: string,
    published_at: int,
    items: array(card),
    item_count: int,
  }),
  'plaza official-videos': open({
    pn: int,
    ps: int,
    has_more: bool,
    list: array(open({ aid: scalar, bvid: string, title: string })),
  }),
  mylist: toys,
  stats: open({ id: scalar, items: array(open({ date: string, pv: int, uv: int })) }),
  'video list': open({ list: array(record) }),
}
function httpSchema(rule) {
  const keys = rule.shape.split('|')
  const fields = Object.fromEntries(
    keys.map((k) => [
      k,
      ['data', 'quota'].includes(k) || rule.path.endsWith('/balance/query') ? record : array({}),
    ]),
  )
  if (rule.pagedIncome) return open({ ...fields, Page: record, page: record, BaseResp: record })
  if (keys.length === 1) return open(fields, keys)
  return { ...open(fields), anyOf: keys.map((k) => ({ required: [k] })) }
}
const validation = open(
  {
    local_structure_valid: literal(true),
    local_semantics_valid: literal(true),
    api_validated: literal(false),
    executable: literal('unknown'),
    meta: open({ contacted_api: literal(false) }, ['contacted_api']),
  },
  ['local_structure_valid', 'local_semantics_valid', 'api_validated', 'executable', 'meta'],
)
function poki(key) {
  const selected = pokiOutput(key)
  if (selected) return selected
  if (key === 'version') return string
  if (key === 'auth status')
    return open(
      { authenticated: bool, credentials_present: bool, source: string, expired: bool, refreshable: bool },
      ['authenticated'],
    )
  if (key.startsWith('help ')) return open({ topic: string }, ['topic'])
  if (key === 'data describe')
    return open({
      description: string,
      topics: array({}),
      timezone: record,
      joins: record,
      minimal_example: record,
      provenance: record,
    })
  if (key === 'data query') return validation
  if (key === 'data run' || key === 'data freshness')
    return {
      anyOf: [
        validation,
        open(
          { total: int, header: array({}), rows: array(record), meta: open({ evidence: {} }, ['evidence']) },
          ['total', 'header', 'rows', 'meta'],
        ),
      ],
      additionalProperties: true,
    }
  // The official resource envelope can also represent empty responses.
  const data = { type: ['array', 'object', 'null'], items: record }
  return open({ data, meta: record }, ['data'])
}
