import { adaptModernLaya } from './laya-modern.mjs'
// LayaAir 1.x unminified classic scripts. Match only the known engine helpers.
// Unsupported scripting features fail closed. The compiler still checks the entire result.
export function adaptLaya(js, transforms, warnings) {
  if (!/var\s+Laya\s*=\s*window\.Laya\s*=/.test(js) || !/Laya\.version\s*=\s*["']1\./.test(js))
    return adaptModernLaya(js, transforms, warnings)
  const counts = {}
  function patch(name, pattern, body) {
    js = js.replace(pattern, () => {
      counts[name] = (counts[name] || 0) + 1
      return body
    })
  }
  patch(
    'shader',
    /RunDriver\.createShaderCondition\s*=\s*function\s*\(conditionScript\)\s*\{\s*var fn="\(\s*function\(\) \{return "\+conditionScript\+";\}\)";\s*return Browser\.window\.eval\(fn\);\s*\}/g,
    'RunDriver.createShaderCondition=function(){throw Error("LayaAir: dynamic shader conditions are unsupported")}',
  )
  patch(
    'definition',
    /System\.changeDefinition=function\(name,classObj\)\{\s*Laya\[name\]=classObj;\s*var str=name\+"=classObj";\s*\/\*__JS__ \*\/eval\(str\);\s*\}/g,
    'System.changeDefinition=function(){throw Error("LayaAir: dynamic classes are unsupported")}',
  )
  patch(
    'handler',
    /__getset\(0,__proto,'onClick',null,function\(value\)\{\s*var fn;\s*\/\*__JS__ \*\/eval\("fn=function\(event\)\{"\+value\+";\}"\);\s*this\.on\(\/\*laya\.events\.Event\.CLICK\*\/"click",this,fn\);\s*\}\);/g,
    '__getset(0,__proto,"onClick",null,function(){throw Error("LayaAir: dynamic HTML handlers are unsupported")});',
  )
  patch(
    'canvas',
    /for \(var i=0,n=plugins\.length;i < n;i\+\+\)\{\s*if \(plugins\[i\]\.enable\)plugins\[i\]\.enable\(\);\s*\}/g,
    'for(var i=0,n=plugins.length;i<n;i++)if(plugins[i] && plugins[i]!==Laya.WebGL && plugins[i].enable)plugins[i].enable();',
  )
  patch(
    'context',
    /var ctx=_\$this\._ctx=_\$this\._source\.getContext\(contextID,other\);/g,
    'var ctx=_$this._ctx=_$this._source.getContext(contextID,other);if(ctx&&contextID==="2d"&&!ctx.drawTexture)laya.resource.Context.__init__(ctx);',
  )
  patch(
    'urls',
    /URL\.rootPath=URL\.basePath=URL\.getPath\(location\.protocol=="file:" \? pathName :location\.protocol\+"\/\/"\+location\.host\+location\.pathname\);/g,
    'URL.rootPath=URL.basePath="";',
  )
  patch(
    'namespace',
    /var\s+Laya\s*=\s*window\.Laya\s*=/,
    'var laya=window.laya=window.laya||{},trace=console.log;\nvar Laya=window.Laya=',
  )
  transforms.push({ action: 'laya-1x-canvas', counts })
  warnings.push('LayaAir 1.x 实验性 2D 渲染，仅加载包内图集。动态 HTML 事件、动态类、着色器与 3D 不支持')
  return js
}
