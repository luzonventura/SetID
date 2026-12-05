// Solo suena una cosa a la vez: el set o una preescucha. Quien empieza a sonar reclama el
// audio y los demás se pausan.

export type AudioOwner = 'set' | 'preview'

const pausers = new Map<AudioOwner, () => void>()

export function registerPauser(owner: AudioOwner, pause: () => void): void {
  pausers.set(owner, pause)
}

export function claimAudio(owner: AudioOwner): void {
  for (const [other, pause] of pausers) if (other !== owner) pause()
}
