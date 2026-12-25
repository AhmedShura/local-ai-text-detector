import { checkLanguage } from './language.js'
import { nextSample } from './samples.js'

const $ = (selector) => document.querySelector(selector)
const maxWords = 5000
const input = $('textarea'),
  run = $('#run'),
  marked = $('#marked'),
  dialog = $('dialog')
const bar = $('progress'),
  info = $('#status')
const activity = $('#activity')
const scores = $('#scores')
const list = $('#sentences')
const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's')

function clearActivity() {
  activity.hidden = true
  scores.hidden = true
  scores.open = false
  list.replaceChildren()
}

// Reserve the first fifth for model startup only when a worker needs it.
let startupShare = 0,
  downloading = false
function updateActivity({ passages = 1, sentences = 0, completed = 0 } = {}) {
  const checking = completed >= passages
  const current = completed - passages + 1
  const single = sentences === 1
  $('#phases').hidden = false
  info.hidden = !checking
  $('#sentenceLabel').textContent = checking
    ? 'Checking sentences'
    : 'Sentences'
  $('#documentProgress').textContent = checking
    ? '✓ Complete'
    : completed
      ? Math.floor((100 * completed) / passages) + '%'
      : 'Analyzing…'
  $('#sentenceProgress').textContent = checking
    ? current + ' of ' + sentences
    : sentences
      ? String(sentences)
      : '—'
  bar.setAttribute('aria-label', 'Analysis progress')
  // A single sentence reuses the document score.
  const percent = checking
    ? 50 + (50 * (current - 1)) / sentences
    : ((single ? 100 : 50) * completed) / passages
  bar.value = startupShare + ((100 - startupShare) * percent) / 100
}

function addSentence(text, score) {
  const item = document.createElement('li')
  const sentence = document.createElement('span')
  sentence.textContent = text.trim()
  const value = document.createElement('strong')
  value.textContent = formatScore(score)
  value.style.setProperty('--intensity', score * 100 + '%')
  item.append(sentence, value)
  list.append(item)
  activity.hidden = scores.hidden = false
  $('#counts').textContent =
    count(list.childElementCount, 'sentence') + ' analyzed'
}

let worker,
  words,
  generation = 0
function showOverall({ overall, sentences }) {
  $('.meter').hidden = false
  $('#result').textContent = formatScore(overall)
  $('.meter').style.setProperty('--score', overall * 100)
  $('.meter').toggleAttribute('data-scored', true)
  const match = overall < 0.35 ? 'Few' : overall > 0.65 ? 'Many' : 'Some'
  info.hidden = false
  info.textContent = match + ' signs of AI writing'
  marked.replaceChildren()
  for (const text of sentences) {
    if (!text.trim()) {
      marked.append(text)
      continue
    }
    const span = document.createElement('span')
    span.textContent = text
    span.dataset.index = marked.childElementCount
    marked.append(span)
  }
  marked.hidden = false
  syncHighlights()
}

// Keep the native textarea in charge of typing, selection, undo and scrolling.
// The layer underneath paints only sentence backgrounds.
function syncHighlights() {
  if (marked.hidden) return
  marked.style.width = input.clientWidth + 'px'
  marked.scrollTop = input.scrollTop
  marked.scrollLeft = input.scrollLeft
}
input.addEventListener('scroll', syncHighlights)
new ResizeObserver(syncHighlights).observe(input)

function showSentence(index, score) {
  const span = marked.children[index]
  span.style.setProperty('--intensity', score * 100 + '%')
  addSentence(span.textContent, score)
}

input.onclick = (event) => {
  if (
    marked.hidden ||
    event.detail !== 1 ||
    input.selectionStart !== input.selectionEnd
  )
    return
  let offset = input.selectionStart
  for (const node of marked.childNodes) {
    if (offset >= node.textContent.length) {
      offset -= node.textContent.length
      continue
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const row = list.children[node.dataset.index]
    if (!row) return
    marked.querySelector('.selected')?.classList.remove('selected')
    list.querySelector('[aria-current]')?.removeAttribute('aria-current')
    node.classList.add('selected')
    row.setAttribute('aria-current', 'true')
    scores.open = true
    // Scroll only the score list so the caret stays in view.
    const inset = Math.max(0, (list.clientHeight - row.offsetHeight) / 2)
    list.scrollTop +=
      row.getBoundingClientRect().top - list.getBoundingClientRect().top - inset
    return
  }
}

function stopWorker() {
  worker?.terminate()
  worker = null
  generation++
}

function cancelAnalysis() {
  stopWorker()
  reset()
  info.textContent = 'Analysis canceled. Your text is ready to edit.'
  input.focus()
}

function formatScore(score) {
  const percent = Math.round(score * 100)
  const prefix = percent === 0 || percent === 100 ? '~' : ''
  return prefix + percent + '%'
}
let running = false
let languageTimer
let languageBlocked = false

function validateLanguage() {
  clearTimeout(languageTimer)
  const language = checkLanguage(input.value)
  languageBlocked = language === 'other'
  $('#languageNotice').textContent = languageBlocked
    ? 'This detector currently supports English only.'
    : language === 'uncertain'
      ? 'The language is unclear or mixed. Only English text is supported.'
      : ''
  input.setAttribute('aria-invalid', String(languageBlocked))
  run.disabled = languageBlocked
}

function busy(value) {
  running = value
  if (simulate) {
    cached.disabled = value
    interrupt.disabled = value || cached.checked
  }
  run.disabled = !value && (!words || words > maxWords)
  run.textContent = value ? 'Cancel' : 'Analyze'
  info.hidden = false
  $('#tracking').hidden = !value
  $('.meter').hidden = value
  $('#phases').hidden = true
  if (value) bar.value = 0
}
function reset() {
  clearActivity()
  clearTimeout(languageTimer)
  languageBlocked = false
  $('#languageNotice').textContent = ''
  words = input.value.match(/\S+/g)?.length ?? 0
  $('#count').textContent =
    words.toLocaleString('en-US') +
    ' / ' +
    maxWords.toLocaleString('en-US') +
    ' words'
  const excess = words - maxWords
  input.setAttribute('aria-invalid', String(excess > 0))
  $('#count').classList.toggle('over-limit', excess > 0)
  $('#limitNotice').textContent =
    excess > 0
      ? 'Remove ' +
        excess.toLocaleString('en-US') +
        (excess === 1 ? ' word' : ' words') +
        ' to analyze.'
      : ''
  marked.replaceChildren()
  $('#guidance').hidden = words >= 100
  marked.hidden = true
  $('#result').textContent = '—'
  $('.meter').removeAttribute('data-scored')
  info.textContent = 'Your score will appear here'
  busy(false)
  if (words && excess <= 0) languageTimer = setTimeout(validateLanguage, 220)
}
function draftChanged() {
  if (running) stopWorker()
  reset()
}
input.oninput = draftChanged
$('#clear').onclick = () => {
  input.value = ''
  draftChanged()
  input.focus()
}
$('#sample').onclick = () => {
  input.value = nextSample()
  input.scrollTop = 0
  draftChanged()
}
function fail(message) {
  stopWorker()
  reset()
  info.textContent = message
}
const simulate =
  import.meta.env.DEV &&
  new URLSearchParams(location.search).get('simulate') === 'download'
const cached = $('#cached')
const interrupt = $('#interrupt')
if (simulate) {
  $('#simulation').hidden = false
  cached.onchange = () => {
    // Start the next run with an empty worker, leaving the browser cache intact.
    stopWorker()
    $('#simulationHint').hidden = true
    if (cached.checked) interrupt.checked = false
    interrupt.disabled = cached.checked
  }
}

const loadError = 'Couldn’t load the model. Check your connection and retry.'

function askToDownload() {
  dialog.returnValue = ''
  dialog.showModal()
}

function showDownload(percent) {
  startupShare = 20
  bar.value = Math.max(bar.value, (startupShare * percent) / 100)
  if (downloading) info.textContent = 'Downloading model · ' + percent + '%'
}

async function simulateDownload(id) {
  const failOnce = interrupt.checked
  for (let percent = 0; percent <= 100; percent += 1) {
    showDownload(percent)
    await new Promise((resolve) => setTimeout(resolve, 80))
    if (id !== generation) return false
    if (failOnce && percent === 45) {
      interrupt.checked = false
      fail(loadError)
      return false
    }
  }
  downloading = false
  return true
}

async function analyze(consent) {
  if (!words || words > maxWords) return
  reset()
  // Also validate immediately if Analyze is clicked during the typing delay.
  validateLanguage()
  if (languageBlocked) return
  busy(true)
  startupShare = 0
  downloading = consent
  updateActivity()
  if (simulate && !cached.checked && !consent) return askToDownload()
  if (consent) {
    $('#phases').hidden = true
    info.hidden = false
    info.textContent = 'Preparing download…'
    if (simulate && !(await simulateDownload(generation))) return
  }
  if (!worker) {
    worker = new Worker(new URL('./detector.js', import.meta.url), {
      type: 'module',
    })
    const current = worker
    worker.onerror = () => {
      if (current === worker) fail('Couldn’t start the detector. Please retry.')
    }
    worker.onmessage = ({ data }) => {
      if (current !== worker) return
      if (data.loadFailed) return fail(loadError)
      if (data.error) return fail(data.error)
      if (data.ask) {
        if (simulate) {
          $('#simulationHint').hidden = false
          return fail(loadError)
        }
        return askToDownload()
      }
      if (data.activity) return updateActivity(data.activity)
      if (data.modelProgress != null) return showDownload(data.modelProgress)
      if (data.overall != null) return showOverall(data)
      if (data.score != null) return showSentence(data.index, data.score)
      if (!data.done) return
      bar.value = 100
      busy(false)
    }
  }
  // Simulated consent must never authorize a real model download.
  worker.postMessage({ text: input.value, consent: consent && !simulate })
}
run.onclick = () => (running ? cancelAnalysis() : analyze(false))
dialog.onclose = () => (dialog.returnValue === 'yes' ? analyze(true) : reset())
reset()
