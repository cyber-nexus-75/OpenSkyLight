/**
 * Text-to-speech helper for the wall display.
 *
 * Chromium loads speech voices asynchronously: on first call
 * `speechSynthesis.getVoices()` returns an empty array and `speak()` fails
 * silently. The `voiceschanged` event fires once the voice list is ready.
 * This helper waits for voices before speaking and picks a sensible default,
 * so both the auto-read on message arrival and the manual "Read it" button
 * actually produce sound.
 */

let voicesReady: Promise<SpeechSynthesisVoice[]> | null = null

/** Resolves with the available voices, waiting for them to load if needed. */
function getVoices(): Promise<SpeechSynthesisVoice[]> {
  if (voicesReady) return voicesReady
  voicesReady = new Promise((resolve) => {
    const synth = window.speechSynthesis
    if (!synth) {
      resolve([])
      return
    }
    const existing = synth.getVoices()
    if (existing.length > 0) {
      resolve(existing)
      return
    }
    // Voices load async — wait for the event, with a timeout fallback.
    const timeout = setTimeout(() => resolve(synth.getVoices()), 3000)
    synth.addEventListener('voiceschanged', () => {
      clearTimeout(timeout)
      resolve(synth.getVoices())
    }, { once: true })
  })
  return voicesReady
}

/** Pick the best default voice: prefer a local English voice. */
function pickVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null
  const lang = navigator.language || 'en-US'
  const langPrefix = lang.split('-')[0]
  // Prefer: exact lang match + local > lang prefix + local > any local > first
  return (
    voices.find((v) => v.lang === lang && v.localService) ??
    voices.find((v) => v.lang.startsWith(langPrefix) && v.localService) ??
    voices.find((v) => v.localService) ??
    voices[0]
  )
}

/**
 * Speak text aloud. Waits for voices to load, picks a default voice, and
 * resolves when speech starts (or immediately if TTS is unavailable).
 * Cancels any ongoing speech first so messages don't talk over each other.
 */
export async function speak(text: string, rate = 0.95): Promise<void> {
  const synth = window.speechSynthesis
  if (!synth) return

  // Cancel anything currently speaking so a new message interrupts cleanly.
  synth.cancel()

  const voices = await getVoices()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.rate = rate
  const voice = pickVoice(voices)
  if (voice) utterance.voice = voice

  return new Promise((resolve) => {
    utterance.onend = () => resolve()
    utterance.onerror = () => resolve()
    // Fallback: if neither event fires within a reasonable time, resolve anyway.
    const fallback = setTimeout(resolve, 30_000)
    utterance.onend = () => { clearTimeout(fallback); resolve() }
    utterance.onerror = () => { clearTimeout(fallback); resolve() }
    synth.speak(utterance)
  })
}

/** Stop any ongoing speech. */
export function stopSpeaking(): void {
  window.speechSynthesis?.cancel()
}
