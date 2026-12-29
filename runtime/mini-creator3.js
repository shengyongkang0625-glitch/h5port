module.exports = function creator3(scope) {
  const win = scope.window
  const container = win.document.getElementById('Cocos3dGameContainer')
  if (container)
    Object.assign(container.style, { width: win.innerWidth + 'px', height: win.innerHeight + 'px' })

  function resolve(id, parent, imports) {
    if (imports.has(id)) return imports.get(id)
    const virtual = /^(?:chunks|virtual):\/\/\//
    if (virtual.test(id)) return id
    if (!/^\.\.?\//.test(id) || /[%:\\?#\x00-\x1f]/.test(id)) throw Error('Creator 3 仅支持包内模块 ' + id)
    const base = parent.match(virtual)?.[0] || ''
    const parts = parent.slice(base.length).split('/')
    parts.pop()
    for (const segment of id.split('/')) {
      if (!segment || segment === '.') continue
      if (segment !== '..') parts.push(segment)
      else if (!parts.pop()) throw Error('Creator 3 模块越界')
    }
    return base + parts.join('/')
  }

  function install(entries, mapping, refresh) {
    const modules = new Map(),
      files = new Map(entries),
      imports = new Map(mapping),
      loaded = new Set(),
      failed = new Map()
    const system = (file) => ({
      register(name, deps, declare) {
        if (Array.isArray(name)) {
          declare = deps
          deps = name
          name = file
        }
        if (modules.has(name)) throw Error('重复的 Creator 3 模块 ' + name)
        modules.set(name, { name, deps, declare, ns: Object.create(null), listeners: [] })
      },
      import: (id) => load(id, file),
      script,
    })
    function script(file) {
      if (failed.has(file)) throw failed.get(file)
      if (loaded.has(file)) return
      const run = files.get(file)
      if (!run) throw Error('缺少 Creator 3 包内脚本 ' + file)
      loaded.add(file)
      try {
        run.call(win, system(file))
      } catch (err) {
        failed.set(file, err)
        throw err
      }
    }
    // Declare export namespaces before descending into dependencies. Imported
    // bindings must see later exports even in circular game-script graphs.
    function link(name) {
      if (failed.has(name)) throw failed.get(name)
      try {
        return declareModule(name)
      } catch (err) {
        failed.set(name, err)
        throw err
      }
    }
    function declareModule(name) {
      if (!modules.has(name)) script(name)
      const record = modules.get(name)
      if (!record) throw Error('Creator 3 脚本未注册模块 ' + name)
      if (record.links) return record
      record.links = []
      function publish(key, value) {
        let dirty = false
        const fields = typeof key === 'string' ? { [key]: value } : key
        for (const field of Object.keys(fields)) {
          if (Object.hasOwn(record.ns, field) && Object.is(record.ns[field], fields[field])) continue
          record.ns[field] = fields[field]
          dirty = true
        }
        if (dirty) for (const notify of record.listeners) notify(record.ns)
        return typeof key === 'string' ? value : key
      }
      const { setters = [], execute } = record.declare(publish, {
        id: name,
        meta: { url: 'game://local/' + name },
        import: (id) => load(id, name),
      })
      record.execute = execute
      record.deps.forEach((id, i) => {
        const dep = link(resolve(id, name, imports))
        record.links.push(dep)
        if (setters[i]) {
          dep.listeners.push(setters[i])
          if (Object.keys(dep.ns).length) setters[i](dep.ns)
        }
      })
      return record
    }
    function execute(record, ancestors) {
      if (ancestors.has(record)) return
      if (record.pending) return record.pending
      const path = new Set(ancestors).add(record)
      // Visit the graph synchronously before returning a promise, so two
      // concurrent imports of the same cycle cannot wait on each other.
      const dependencies = record.links.map((dep) => execute(dep, path))
      record.pending = Promise.all(dependencies).then(async () => {
        await record.execute?.()
        refresh?.()
        return record.ns
      })
      return record.pending
    }
    async function load(id, from) {
      return execute(link(resolve(id, from, imports)), new Set())
    }
    scope.cocos.install(
      entries.map(([file]) => [file, () => script(file)]),
      () => {},
    )
    return system('index.html')
  }
  return {
    install,
    unsupported() {
      throw Error('Creator 3 不支持 WebView、WASM 或动态编译')
    },
    prefab(data, clone) {
      return (target) => {
        if (target) data._iN$t = target
        try {
          return clone(data, data)
        } finally {
          if (target) data._iN$t = null
        }
      }
    },
    deserialize(type, attrs, sep, CCClass) {
      const cc = win.cc
      const fields = (type.__values__ || []).map((key) => [
        key,
        attrs[key + sep + 'formerlySerializedAs'] || key,
        CCClass.getDefault(attrs[key + sep + 'default']),
      ])
      return (reader, obj, data) => {
        for (const [key, source, def] of fields) {
          const value = data[source]
          if (value === undefined) continue
          if (value === null || typeof value !== 'object') obj[key] = value
          else if (def instanceof cc.ValueType)
            reader._deserializeFastDefinedObject(obj[key], value, def.constructor)
          else reader._deserializeAndAssignField(obj, value, key)
        }
        if (data._id && (obj instanceof cc.Node || obj instanceof cc.Component)) obj._id = data._id
        if (fields[fields.length - 1]?.[0] === '_$erialized') {
          obj._$erialized = JSON.parse(JSON.stringify(data))
          reader._fillPlainObject(obj._$erialized, data)
        }
      }
    },
  }
}
