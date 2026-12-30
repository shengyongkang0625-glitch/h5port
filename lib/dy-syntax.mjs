import { transformSync } from 'esbuild'
import { parse } from './vendor/acorn.mjs'

// douyinide 4.5.7's upload parser rejects optional chaining even when
// the IDE simulator and preview engine handle it. Lower generated code
// before hashing, so the checked, previewed and uploaded trees stay identical.
export function lowerDouyin(files) {
  const changed = []
  for (const [file, bytes] of files) {
    if (!/^(?:game|lightfold-[a-z0-9-]+)\.js$/.test(file)) continue
    const source = bytes.toString()
    const options = { ecmaVersion: 2016, allowReturnOutsideFunction: true }
    try {
      parse(source, options)
      continue
    } catch {}
    try {
      const { code } = transformSync(source, {
        sourcefile: file,
        target: 'es2016',
        charset: 'utf8',
        legalComments: 'inline',
        logLevel: 'silent',
      })
      parse(code, options)
      files.set(file, code)
      changed.push(file)
    } catch {
      throw Error('抖音上传编译兼容处理失败，请检查 ' + file + ' 中的 JavaScript 语法')
    }
  }
  return changed
}
