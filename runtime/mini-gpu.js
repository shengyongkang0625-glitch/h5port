// Generic shader uniform transfer, without executing engine-generated source.
function sync(slots, values, renderer, state) {
  const gl = renderer.gl,
    shader = renderer.shader,
    meta = shader.shader.program.uniformData
  for (const name in values) {
    let value = values[name]
    if (value?.group) {
      if (value.ubo) unsupportedUBO()
      else shader.syncUniformGroup(value, state)
      continue
    }
    const def = meta[name],
      slot = slots[name]
    if (!def || !slot || slot.location == null) continue
    const type = def.type,
      loc = slot.location
    if (/^mat[234]$/.test(type)) {
      if (value?.toArray) value = value.toArray(true)
      gl['uniformMatrix' + type[3] + 'fv'](loc, false, value)
    } else if (/sampler/i.test(type)) {
      if (def.size > 1 || def.isArray) gl.uniform1iv(loc, value)
      else if (typeof value === 'number') gl.uniform1i(loc, value)
      else {
        const unit = state.textureCount++
        renderer.texture.bind(value, unit)
        gl.uniform1i(loc, unit)
      }
    } else {
      const width = Number(type.match(/vec([234])/)?.[1] || 1)
      const family = /^(uint|uvec)/.test(type) ? 'ui' : /^(int|bool|ivec|bvec)/.test(type) ? 'i' : 'f'
      if (value?.x != null)
        value = [value.x, value.y, value.z ?? value.width, value.w ?? value.height].slice(0, width)
      const array =
        width !== 1 || def.isArray || def.size > 1 || ArrayBuffer.isView(value) || Array.isArray(value)
      gl['uniform' + width + family + (array ? 'v' : '')](loc, value)
    }
  }
}
function unsupportedUBO() {
  throw Error('当前静态渲染桥未支持 WebGL UBO')
}
module.exports = { sync, unsupportedUBO }
