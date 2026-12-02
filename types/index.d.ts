// The type contract: the values this mod keeps in $.state.
export type Choice = {
  /** A built-in sound's name, 'random', or 'custom:<file name>' for one of yours. */
  sound: string
  volume: string
  enabled?: boolean
  /** Play only after turns of at least this many seconds (0: every turn). */
  after?: number
  /** When Claude stops for you: 'knock', 'chime', 'off', or 'custom:<file name>'.
   *  ('nudge' and 'butler-*' are older choices, read as 'knock'.) */
  needsYou?: string
  /** When Claude deletes a file: 'crumple', 'off', or 'custom:<file name>'. */
  deleteSound?: string
  /** An older on/off for the delete sound, read when deleteSound is unset. */
  onDelete?: boolean
  /** Whether a voice speaks after the sound. */
  speak?: boolean
  /** Which voice: 'Samantha' (reads the answer) or a recorded voice's name. */
  voice?: string
  /** Off macOS: whether notifications include the first line of Claude's answer. */
  notifyText?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'done-chime': {
      choice: Choice | null
      /** Your own sound files found in ~/.claude/chime-sounds, by file name. */
      custom: string[]
      /** False off macOS, where Claude Code has no sound player or voice: notifications instead. */
      canSound: boolean
      /** Whether the picker's list of your sounds is open. */
      isManaging: boolean
    }
  }
}
