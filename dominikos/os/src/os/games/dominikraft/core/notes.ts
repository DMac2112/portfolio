/** A note block's sound travels as one number in an effect: voice * 32 + pitch (0-24 semitones). */
export const NOTE_VOICES = ['bass','drum','snare','click','soft','bell'] as const
export const noteCode = (pitch:number,sound:string) => Math.max(0,NOTE_VOICES.indexOf(sound as never))*32+Math.max(0,Math.min(24,pitch|0))
export const noteOf = (code:number) => ({ voice:NOTE_VOICES[code>>5] ?? 'bell', pitch:Math.min(24,code&31) })
