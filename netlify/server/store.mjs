// Where the school's records are kept between one run of the server and the next.
//
// On Netlify the server's instances come and go (they stop when nobody is playing), so the records
// are written to Netlify Blobs, which outlives them. Run on your own computer (dev-server.mjs)
// there is no Blobs, and a small JSON file under .data/ is used instead.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const STORE_NAME = 'records';
const KEY = 'standings';

// Besides the one record of everyone's standing (load/save), the store keeps small records of its
// own under a key (get/set): a student's whole saved game, and the pass that leads to it.
const keyFile = (dir, key) => join(dir, ...key.split('/').map(part => part.replace(/[^A-Za-z0-9-]/g, '_'))) + '.json';
async function writeWhole(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, JSON.stringify(data));
  await rename(`${path}.tmp`, path);                           // never leave half a file behind
}

function fileStore(path) {
  return {
    kind: 'file',
    async get(key) {
      try { return JSON.parse(await readFile(keyFile(dirname(path), key), 'utf8')); }
      catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    set: (key, data) => writeWhole(keyFile(dirname(path), key), data),
    async load() {
      try { return JSON.parse(await readFile(path, 'utf8')); }
      catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    save: data => writeWhole(path, data),
  };
}

function blobStore(store) {
  return {
    kind: 'blobs',
    load: () => store.get(KEY, { type: 'json' }),              // null when nothing has been saved yet
    save: data => store.setJSON(KEY, data),
    get: key => store.get(key, { type: 'json' }),
    set: (key, data) => store.setJSON(key, data),
  };
}

// Picks the place to keep the records. EMBERWYCK_STORE=file forces the JSON file (dev-server.mjs
// sets it); otherwise Blobs is used, and the file is only the fallback when this is plainly not
// running on Netlify.
export async function openStore() {
  const file = process.env.EMBERWYCK_DATA || join(import.meta.dirname, '..', '..', '.data', 'records.json');
  if (process.env.EMBERWYCK_STORE === 'file') return fileStore(file);
  try {
    const { getStore } = await import('@netlify/blobs');
    // strong consistency: a new instance must read exactly what the last one wrote
    return blobStore(getStore({ name: STORE_NAME, consistency: 'strong' }));
  } catch (e) {
    if (e && e.name === 'MissingBlobsEnvironmentError') {
      console.warn('Netlify Blobs is not available here; keeping the records in', file);
      return fileStore(file);
    }
    throw e;
  }
}
