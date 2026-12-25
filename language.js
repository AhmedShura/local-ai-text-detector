import { francAll } from 'franc-min'

// franc ranks languages by relative distance, not calibrated confidence.
// Compare short samples so a language switch later in the text is visible.
function classify(text) {
  const ranked = francAll(text)
  const best = ranked[0][0]
  if (best === 'und') return 'uncertain'
  if (best === 'eng') return 'english'
  const english = ranked.find(([code]) => code === 'eng')
  if (english && (english[1] > 0.94 || ranked[1]?.[1] > 0.97))
    return 'uncertain'
  return 'other'
}

export function checkLanguage(text) {
  const clean = text.trim().replace(/\s+/gu, ' ')
  if ((clean.match(/\p{L}/gu)?.length ?? 0) < 40) return 'short'

  // Bound work on long documents, including the beginning and end.
  const width = 360
  const size = Math.min(6, Math.ceil(clean.length / width))
  const samples = new Set()
  for (let i = 0; i < size; i++) {
    const start =
      size === 1 ? 0 : Math.round((i * (clean.length - width)) / (size - 1))
    samples.add(clean.slice(start, start + width))
  }
  if (size === 1) {
    for (const { segment } of new Intl.Segmenter('en', {
      granularity: 'sentence',
    }).segment(clean)) {
      if (segment.trim().length >= 40) samples.add(segment.trim())
    }
  }
  const results = Array.from(samples, classify)
  if (results.every((result) => result === 'other')) return 'other'
  if (results[0] === 'english' && !results.includes('other')) return 'english'
  return 'uncertain'
}
