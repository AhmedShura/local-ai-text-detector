import { readdir, readFile, writeFile, unlink } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

// Only replace the generated ONNX binary in Vite's build output.
const assets = new URL('./dist/assets/', import.meta.url)
const binaries = (await readdir(assets)).filter(
  name => name.startsWith('ort-wasm-') && name.endsWith('.wasm'),
)
if (binaries.length !== 1) throw Error('Expected one ONNX runtime binary')
const binary = new URL(binaries[0], assets)
await writeFile(new URL(binary.href + '.gz'), gzipSync(await readFile(binary)))
await unlink(binary)
