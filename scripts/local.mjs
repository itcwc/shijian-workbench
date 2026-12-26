import { projectPath } from './project-paths.mjs'
import transfer from '../desktop/transfer-server.cjs'

const server = await transfer.createTransferServer({ root: projectPath('dist'), port: 5190 })
console.log('Shijian · 事间  ' + server.url)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => { await server.close() })
}
