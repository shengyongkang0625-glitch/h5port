import { adaptLaya } from './laya.mjs'
// Only transform audited engine helper signatures. Residual dynamic code is blocked.
export function engines(js, transforms, warnings) {
  const pixi7 = /pixi\.js\s*-\s*v7\.\d+\.\d+/i.test(js)
  const pixi = pixi7 || /@pixi\/(?:core|unsafe-eval)|pixijs\.com|PIXI\.VERSION|PixiJS v/i.test(js)
  const three = /WebGLRenderer|threejs\.org|THREE\.(?:Scene|REVISION)/.test(js) && !pixi
  const cocos = /cc\.game\.|_CCSettings|cocos2d|Cocos Creator/i.test(js)
  const laya = /Laya\.(?:init|stage|WebGL)|LayaAir/.test(js)
  const kind = pixi ? 'pixi' : laya ? 'laya' : cocos ? 'cocos' : three ? 'three' : null
  if (!kind) return { js }
  if (kind === 'laya') js = adaptLaya(js, transforms, warnings)
  const counts = {}
  function patch(re, body, action) {
    js = js.replace(re, (...m) => {
      counts[action] = (counts[action] || 0) + 1
      return typeof body === 'function' ? body(...m) : body
    })
  }
  patch(/\bnew\s+Function\s*\(\s*['"]return this;?['"]\s*\)/g, '(function(){return window})', 'global')
  if (kind === 'three') {
    // A host can supply WebGL2 without a browser context constructor. In that
    // case the WebGL1 shader path requests extensions already in WebGL2 core.
    patch(
      /["']undefined["']\s*!==?\s*typeof\s+WebGL2RenderingContext\s*&&\s*([\w$]+)\s+instanceof\s+WebGL2RenderingContext\b/g,
      (_, gl) =>
        '(!!' + gl + '&&typeof ' + gl + '.texImage3D==="function"&&typeof ' + gl + '.createVertexArray==="function")',
      'webgl2-capabilities',
    )
  }
  if (pixi) {
    // Mini-game canvases have a logical parent but no browser Node.isConnected.
    if (pixi7)
      patch(
        /this\.domElement\.isConnected\?this\.domElement\.getBoundingClientRect\(\):/,
        '(this.domElement.isConnected||this.domElement.parentElement)?this.domElement.getBoundingClientRect():',
        'canvas-bounds',
      )
    patch(
      /(\.setImmediate\s*=\s*function\s*\(\s*([\w$]+)\s*\)\s*\{\s*["']function["']\s*!=\s*typeof\s*\2\s*&&\s*\(\s*\2\s*=\s*)new\s+Function\s*\(\s*["']{2}\s*\+\s*\2\s*\)/g,
      (_, prefix) => prefix + '(function(){throw Error("setImmediate requires a callback")})',
      'callback-only',
    )
    patch(
      /\bnew\s+Function\s*\(\s*["']ud["']\s*,\s*["']uv["']\s*,\s*["']renderer["']\s*,\s*["']syncData["']\s*,\s*[\w$]+\s*\)/g,
      '__lightfold.gpu.sync',
      'uniforms',
    )
    patch(
      /\bnew\s+Function\s*\(\s*['"]param1['"]\s*,\s*['"]param2['"]\s*,\s*['"]param3['"]\s*,\s*['"]return param1\[param2\] === param3;['"]\s*\)/g,
      '(function(a,b,c){return a[b]===c})',
      'capability',
    )
    patch(
      /\bnew\s+Function\s*\(\s*['"]ud['"]\s*,\s*['"]uv['"]\s*,\s*['"]renderer['"]\s*,\s*['"]syncData['"]\s*,\s*(['"]buffer['"]\s*,\s*)?[\w$]+\.join\(\s*(?:["']\\n["']|`(?:\\n|\r?\n)`)\s*\)\s*\)/g,
      (_, ubo) => (ubo ? '__lightfold.gpu.unsupportedUBO' : '__lightfold.gpu.sync'),
      'uniforms',
    )
    // Pixi 7 probes ImageBitmap decoding in a Blob worker and optionally runs
    // a worker pool. Select its built-in Image branch. Only touch the two
    // exact constructor sites so unrelated workers still fail conversion.
    if (pixi7 && js.includes('id:"checkImageBitmap"') && js.includes('id:"loadImageBitmap"')) {
      patch(
        /config:\{preferWorkers:!0,preferCreateImageBitmap:!0,crossOrigin:"anonymous"\}/,
        'config:{preferWorkers:false,preferCreateImageBitmap:false,crossOrigin:"anonymous"}',
        'image-loader',
      )
      if (counts['image-loader']) {
        patch(
          /isImageBitmapSupported\(\)\{return this\._isImageBitmapSupported!==void 0\?this\._isImageBitmapSupported:\(this\._isImageBitmapSupported=new Promise\(([\w$]+)=>\{const ([\w$]+)=URL\.createObjectURL\(new Blob\(\[[\w$]+\.code\],\{type:"application\/javascript"\}\)\),([\w$]+)=new Worker\(\2\);\3\.addEventListener\("message",([\w$]+)=>\{\3\.terminate\(\),URL\.revokeObjectURL\(\2\),\1\(\4\.data\)\}\)\}\),this\._isImageBitmapSupported\)\}/,
          'isImageBitmapSupported(){return Promise.resolve(false)}',
          'bitmap-probe',
        )
        patch(
          /([\w$]+)\|\|\(\1=URL\.createObjectURL\(new Blob\(\[[\w$]+\.code\],\{type:"application\/javascript"\}\)\)\),this\._createdWorkers\+\+,([\w$]+)=new Worker\(\1\)/,
          '(()=>{throw Error("PixiJS ImageBitmap Worker unavailable")})()',
          'bitmap-worker',
        )
        warnings.push('PixiJS 7 使用宿主 Image 解码，未启用 ImageBitmap Worker')
      }
    }
    if (counts.uniforms) warnings.push('PixiJS 已改用静态 WebGL 参数同步。自定义 UBO 未支持，触发时中止')
  }
  for (const [action, n] of Object.entries(counts)) transforms.push({ action: kind + '-' + action, count: n })
  return { js, kind }
}
