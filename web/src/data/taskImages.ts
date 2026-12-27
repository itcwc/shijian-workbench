// Keep full PNGs out of localStorage, which is rewritten on each board edit.
const storeName = 'screenshots'
let database: Promise<IDBDatabase> | undefined

function open() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('shijian-task-images', 1)
      request.onupgradeneeded = () => request.result.createObjectStore(storeName)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); database = undefined }
        resolve(db)
      }
    }).catch(error => { database = undefined; throw error })
  }
  return database
}

export function validImageIds(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.every(id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id))
}

export function isScreenshot(data: unknown): data is string {
  return typeof data === 'string' && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(data)
}

async function transaction(mode: IDBTransactionMode, run: (store: IDBObjectStore) => void) {
  const db = await open()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    try { run(tx.objectStore(storeName)) } catch (error) { tx.abort(); reject(error) }
  })
}

export async function loadImages(ids: string[]) {
  const items: Record<string, string> = {}
  if (ids.length) {
    await transaction('readonly', store => {
      for (const id of ids) {
        const request = store.get(id)
        request.onsuccess = () => {
          if (typeof request.result === 'string') items[id] = request.result
        }
      }
    })
  }
  return items
}

export async function removeImages(ids: string[]) {
  if (!ids.length) return
  await transaction('readwrite', store => { for (const id of ids) store.delete(id) })
}

// The IDB batch is atomic. Roll it back if the board metadata cannot be stored.
export async function withImages(images: string[], commit: (ids: string[]) => void) {
  if (!images.every(isScreenshot)) throw new Error('Invalid PNG')
  const ids = images.map(() => crypto.randomUUID())
  if (ids.length) {
    await transaction('readwrite', store => images.forEach((image, i) => store.add(image, ids[i])))
  }
  try { commit(ids) } catch (error) {
    await removeImages(ids)
    throw error
  }
}
