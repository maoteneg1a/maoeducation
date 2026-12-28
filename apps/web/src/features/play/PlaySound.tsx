import { useEffect, useRef, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'

// Efectos breves: retardo, frecuencia inicial, frecuencia final y duración en segundos.
const effects = {
  start: [[0, 330, 740, 0.18]],
  box: [
    [0, 180, 580, 0.11],
    [0.09, 390, 1050, 0.14],
  ],
  reveal: [
    [0, 820, 770, 0.22],
    [0, 1230, 1155, 0.18],
  ],
  finish: [
    [0, 420, 840, 0.21],
    [0.14, 630, 1260, 0.32],
    [0.16, 840, 1680, 0.35],
  ],
}

export function usePlaySound(account?: { sound: boolean; save: (value: boolean) => Promise<void> }) {
  const key = 'auleka.play.sound'
  const context = useRef<AudioContext>()
  const [saving, setSaving] = useState(false)
  const [enabled, setEnabled] = useState(() => {
    if (account) return account.sound
    try {
      return localStorage.getItem(key) !== 'off'
    } catch {
      return true
    }
  })

  function close() {
    void context.current?.close().catch(() => {})
    context.current = undefined
  }
  useEffect(() => close, [])

  function play(effect: keyof typeof effects, active = enabled) {
    if (!active || !window.AudioContext) return
    try {
      const audio = (context.current ??= new AudioContext())
      if (audio.state !== 'running') void audio.resume().catch(() => {})
      for (const [delay, from, to, duration] of effects[effect]) {
        const start = audio.currentTime + delay
        const tone = audio.createOscillator()
        const gain = audio.createGain()
        tone.frequency.setValueAtTime(from, start)
        tone.frequency.exponentialRampToValueAtTime(to, start + duration)
        gain.gain.setValueAtTime(0, start)
        gain.gain.linearRampToValueAtTime(0.055, start + 0.008)
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
        tone.connect(gain).connect(audio.destination)
        tone.start(start)
        tone.stop(start + duration)
      }
    } catch {
      // La partida continúa incluso si el dispositivo bloquea el audio.
    }
  }

  async function toggle() {
    setEnabled(!enabled)
    if (enabled) close()
    else play('start', true)
    if (account) {
      setSaving(true)
      try {
        await account.save(!enabled)
      } finally {
        setSaving(false)
      }
      return
    }
    try {
      localStorage.setItem(key, enabled ? 'off' : 'on')
    } catch {
      // La preferencia sigue vigente durante esta sesión.
    }
  }

  const control = (
    <button type="button" disabled={saving} aria-label="Sonido" aria-pressed={enabled} onClick={toggle}>
      {enabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
      {enabled ? 'Sonido activo' : 'Sin sonido'}
    </button>
  )
  return { play, control }
}
