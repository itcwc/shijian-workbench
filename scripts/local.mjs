import { projectPath } from './project-paths.mjs'
import transfer from '../desktop/transfer-server.cjs'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

const opener = { win32: 'explorer.exe', darwin: 'open', linux: 'xdg-open' }[process.platform]
const server = await transfer.createTransferServer({
  root: projectPath('dist'), port: 5190,
  inboxDir: join(homedir(), 'Downloads', 'Shijian'),
  historyDir: join(homedir(), '.shijian'),
  openFolder: opener && (path => new Promise((resolve, reject) => {
    const child = spawn(opener, [path], { stdio: 'ignore', shell: false })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })),
})
console.log('Shijian · 事间  ' + server.url)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => { await server.close() })
}
