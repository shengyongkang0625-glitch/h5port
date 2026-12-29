// The official CI library can log progress. Keep its stdout separate from the result.
const write = process.stdout.write.bind(process.stdout)
process.stdout.write = () => true
const [, , modulePath, verb, appid, version, privateKeyPath] = process.argv
async function main() {
  const ci = require(modulePath)
  if (!ci.Project || !ci.upload) throw Error('ci')
  if (verb === 'check')
    return { ok: true, check: 'miniprogram-ci Project / upload 可用，未验证密钥及上传权限' }
  const project = new ci.Project({
    appid,
    type: 'miniGame',
    projectPath: require('node:path').resolve('game'),
    privateKeyPath,
    ignores: ['node_modules/**/*'],
  })
  await ci.upload({
    project,
    version,
    desc: 'Lightfold ' + version,
    setting: { es6: true },
    onProgressUpdate() {},
  })
  return { ok: true, uploaded: true }
}
main()
  .then((result) => write(JSON.stringify(result), () => process.exit(0)))
  .catch(() => process.exit(1))
