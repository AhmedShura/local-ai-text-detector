import { env, pipeline, Tensor } from '@huggingface/transformers'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'

const model = 'hbhanushali/fakespot-ai-detector-onnx'
env.allowLocalModels = false
Object.assign(env.backends.onnx.wasm, {
  numThreads: 1,
  wasmPaths: { wasm, mjs },
})
let detector
const request = env.fetch

// Check every required asset against the actual Transformers.js Cache API keys.
async function cached() {
  if (!env.useBrowserCache) return false
  try {
    const cache = await caches.open(env.cacheKey)
    const files = [
      'config.json',
      'tokenizer.json',
      'tokenizer_config.json',
      'onnx/model_quantized.onnx',
    ]
    const base = env.remoteHost + model + '/resolve/main/'
    return (
      await Promise.all(files.map((file) => cache.match(base + file)))
    ).every(Boolean)
  } catch {
    return false
  }
}

async function load(consent) {
  if (!consent && !(await cached())) return false
  // Also guard against eviction between the check and the actual load.
  env.fetch = (url, options) => {
    if (!consent && new URL(url, location.href).origin !== location.origin)
      throw Error('Cached files unavailable. Please retry.')
    return request(url, options)
  }
  postMessage({ modelProgress: 0 })
  // Production ships the same runtime compressed to fit the static asset limit.
  if (import.meta.env.PROD) {
    const response = await fetch(wasm + '.gz')
    if (!response.ok) throw Error('Unable to load the local runtime.')
    const bytes = response.body.pipeThrough(new DecompressionStream('gzip'))
    env.backends.onnx.wasm.wasmBinary = await new Response(bytes).arrayBuffer()
  }
  let last = -1
  detector = await pipeline('text-classification', model, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback(event) {
      if (!event.file?.endsWith('.onnx')) return
      if (event.status === 'done') return postMessage({ modelProgress: 100 })
      if (event.status !== 'progress') return
      const percent = Math.min(
        100,
        Math.floor((100 * event.loaded) / (event.total || 125000000)),
      )
      if (percent > last) {
        last = percent
        postMessage({ modelProgress: percent })
      }
    },
  })
  if (detector.model.config.id2label[1] !== 'AI')
    throw Error('Unexpected model labels.')
  return true
}

// Reserve two of RoBERTa's 512 positions for the start and end tokens.
const limit = 510
const encode = (text) =>
  detector.tokenizer.encode(text, { add_special_tokens: false })
function splitLong(ids) {
  const parts = []
  for (let i = 0; i < ids.length; i += limit)
    parts.push(ids.slice(i, i + limit))
  return parts
}

function groupSentences(sentences) {
  const passages = []
  let pending = '',
    ids = []

  for (const sentence of sentences) {
    // Token boundaries can change with adjacent whitespace. Measure the exact input.
    const combined = encode(pending + sentence)
    if (combined.length <= limit) {
      pending += sentence
      ids = combined
      continue
    }
    if (ids.length) passages.push(ids)
    pending = sentence
    ids = ids.length ? encode(sentence) : combined
    if (ids.length > limit) {
      for (const part of splitLong(ids)) passages.push(part)
      pending = ''
      ids = []
    }
  }
  if (ids.length) passages.push(ids)
  return passages
}

async function score(parts, onPassage) {
  let sum = 0,
    tokens = 0
  for (const part of parts) {
    const input = BigInt64Array.from([0, ...part, 2], BigInt)
    const tensor = (data) => new Tensor('int64', data, [1, data.length])
    const { logits } = await detector.model({
      input_ids: tensor(input),
      attention_mask: tensor(new BigInt64Array(input.length).fill(1n)),
    })
    const [human, ai] = logits.data
    logits.dispose()
    const probability = 1 / (1 + Math.exp(human - ai))
    sum += part.length * probability
    tokens += part.length
    onPassage?.()
  }
  if (!tokens) throw Error('Enter some English text.')
  return sum / tokens
}

self.onmessage = async ({ data: { text, consent } }) => {
  try {
    if (!detector && !(await load(consent))) return postMessage({ ask: true })
    const sentences = Array.from(
      new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text),
      (s) => s.segment,
    )
    const total = sentences.filter((s) => s.trim()).length
    const passages = groupSentences(sentences)
    let completed = 0
    const report = () =>
      postMessage({
        activity: {
          passages: passages.length,
          sentences: total,
          completed,
        },
      })
    report()
    const overall = await score(passages, () => {
      completed++
      if (total > 1 || completed < passages.length) report()
    })
    postMessage({ overall, sentences })
    let index = 0
    for (const sentence of sentences) {
      if (!sentence.trim()) continue
      const scoreValue =
        total === 1 ? overall : await score(splitLong(encode(sentence.trim())))
      postMessage({ index, score: scoreValue })
      index++
      completed++
      if (index < total) report()
    }
    postMessage({ done: true })
  } catch (error) {
    console.error(error)
    postMessage(
      detector
        ? { error: 'Analysis failed. Please retry.' }
        : { loadFailed: true },
    )
  }
}
