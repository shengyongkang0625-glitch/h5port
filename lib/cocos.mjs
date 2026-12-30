import { hash, assert } from './core.mjs'

// Creator web exports have a native-only tail and an asynchronous local
// script chain. Only rewrite the known 2.x engine helpers, never game logic.
export function cocosScripts(js, files, entry, transforms) {
  const engine = [...files.keys()].find((k) => /(?:^|\/)cocos2d-js(?:-min)?(?:\.[\da-f]+)?\.js$/i.test(k))
  if (!engine || !js.includes('_CCSettings')) return js
  assert(!entry.some((x) => x.file === engine), 'Creator 引擎应由网页引导脚本加载')
  const seen = new Set(entry.map((x) => x.file))
  const scripts = []
  // Drop only the native JSB bootstrap used by the Creator export template.
  js = js.replace(
    /if\s*\(window\.jsb\)\s*\{\s*var\s+isRuntime\s*=\s*\(typeof\s+loadRuntime\s*===\s*'function'\);[\s\S]{0,1350}?require\('jsb-adapter\/jsb-engine\.js'\);\s*\}\s*cc\.macro\.CLEANUP_IMAGE_CACHE\s*=\s*true;\s*window\.boot\(\);\s*\}/g,
    '',
  )
  for (const [key, buf] of files) {
    if (!key.endsWith('.js') || seen.has(key)) continue
    assert(
      !/(?:^|\/)(?:weapp-adapter|swan-game-adapter|tt-game-adapter)\.js$/i.test(key),
      '不支持已适配宿主的 Creator 包',
    )
    let body = buf.toString()
    if (key === engine) {
      const v = body.match(/cc\.ENGINE_VERSION\s*=\s*["'](2\.\d+\.\d+)["']/)?.[1]
      assert(v, '仅支持可识别的 Cocos Creator 2.x 网页导出')
      body = body
        .replace('.dragonBones=', '.dragonBones=dragonBones=')
        .replace('.sp={}', '.sp=sp={}')
        .replace('window.b2={}', 'window.b2=b2={}')
        .replace(/\.CC_SUPPORT_JIT=!0/g, '.CC_SUPPORT_JIT=!1')
        .replace(
          'e?Function("it","dt",r):Function("it",r),t=Function("c","dt",t)',
          '__lightfold.cocos.batch(t,e,i),t=__lightfold.cocos.invoke(t,e,i)',
        )
        .replace(
          /function b\(t,e\)\{for\(var i=\[\],n="",r=0;r<e.length;[\s\S]{1,850}?Function\("F","return \(function\(\)\{\\n"\+n\+"\}\)"\)\(i\)\}/,
          'function b(t,e){return __lightfold.cocos.props(t,e,a)}',
        )
        .replace('return r+="}",Function(r)()', 'return __lightfold.cocos.ctor(r.includes("this._super=null"))')
        .replace('return Function("o",u)', 'return function(obj){Object.assign(obj,o)}')
        .replace('Function("s","o","d","k","t",f.join(""))', '__lightfold.cocos.deserialize(e,u,r.DELIMETER)')
        .replace(
          'this._createFunction=e.compile(this.data)',
          'this._createFunction=__lightfold.cocos.prefab(this.data)',
        )
        .replace('Function("O","F",n)(this.objs,this.funcs)', '__lightfold.cocos.unsupported()')
        .replace('Function("return "+i)()', 'void 0')
        .replace(/\bi\.eval\(t\)/, '__lightfold.cocos.unsupported()')
      transforms.push({ action: 'cocos-static-runtime', version: v })
    }
    assert(!/\b(?:Function|eval)\s*\(/.test(body), 'Creator 脚本含未识别的动态编译 ' + key)
    scripts.push('[' + JSON.stringify(key) + ',function(){\n' + body + '\n}]')
    entry.push({ file: key, sha256: hash(buf) })
  }
  assert(!/\b(?:Function|eval)\s*\(/.test(js), 'Creator 引导代码含动态编译')
  transforms.push({ action: 'cocos-script-registry', files: scripts.length })
  const aliases =
    '_CCSettings CC_BUILD CC_PHYSICS_CANNON CC_PHYSICS_BUILTIN CC_DEBUG CC_TEST CC_JSB CC_PREVIEW CC_DEV CC_EDITOR CC_RUNTIME CC_SUPPORT_JIT CC_NATIVERENDERER __extends __decorate __awaiter __generator __assign __spread __require __metadata __param __read __values __rest __importDefault __importStar CANNON b2 sp dragonBones'.split(
      ' ',
    )
  return (
    'var cc=window.cc={},_cc=window._cc={},global=window,wx,tt,' +
    aliases.join(',') +
    ';\n' +
    '__lightfold.cocos.install([' +
    scripts.join(',\n') +
    '],function(){' +
    aliases.map((k) => k + '=window.' + k).join(';') +
    '});\n' +
    js
  )
}
export function cocosData(assets, transforms) {
  const data = Object.create(null),
    binary = Object.create(null)
  let bytes = 0
  for (const [name, buf] of assets) {
    if (/\.(?:json|plist|txt|csv|atlas|xml|fnt|tmx|tsx|vsh|fsh|glsl)$/i.test(name))
      data[name] = new TextDecoder('utf-8', { fatal: true }).decode(buf)
    else if (/\.(?:bin|binary|skel|dbbin|cconb)$/i.test(name)) binary[name] = buf.toString('base64')
    else continue
    bytes += buf.length
    assets.delete(name)
  }
  transforms.push({
    action: 'cocos-local-data',
    bytes,
    files: Object.keys(data).length + Object.keys(binary).length,
  })
  return { data, binary }
}
