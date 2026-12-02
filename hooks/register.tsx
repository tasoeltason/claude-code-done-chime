// done-chime: sounds for when Claude is done, and for when Claude needs you.
//
//   turn.complete         → the main turn ended with an answer (and took long enough):
//                           play the chosen sound, then optionally speak a one-line summary
//   classic.Notification  → Claude is waiting on a permission prompt or a form: knock knock
//   tool.call AskUserQuestion → Claude asks you a question: knock knock
//   a reply that ends by asking you (the app's question box, or a final "?") → knock knock, not "done"
//   tool.call Bash (rm …) → Claude deleted a file: crumple (or the Butler's "File removed.")
//   /chime                → open the picker; /chime <name> previews; /chime list · on · off
//   prompt footer         → an always-there 🔔 that opens or closes the picker (🔕 when off)
//   right-click           → Turn chime off/on · Change chime sound… (desktop)
//
//   your own sounds       → ➕ Add sound… copies a file you pick into ~/.claude/chime-sounds, and every
//                           file there shows up as ★ in the dropdowns; Manage plays or moves them to Trash
//
//   not on macOS          → Claude Code has no sound player or voice there, so the same moments
//                           raise a notification instead ("Claude is done" / "Claude needs you")
//
// What you pick in the pane is kept in $.store, so it holds in every session.
// Until you pick, the settings (pluginConfigs → done-chime) decide.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Choice } from '../types'

const PANE = 'done-chime'
const SOUNDS = ['kalimba', 'arcade', 'sword', 'coins', 'burp', 'thunder', 'boom'] as const
// Sounds for moments other than "done": previewable with /chime <name>, not in the Sound list.
const EXTRA = ['knock', 'crumple'] as const
const LABEL: Record<string, string> = {
  kalimba: 'Kalimba · rising plucked chord',
  arcade: 'Arcade · three-tone jingle',
  sword: 'Sword · blade drawn, "shing"',
  coins: 'Coins · a handful of coins',
  burp: 'Burp · yes, really',
  thunder: 'Thunder · crack and rumble',
  boom: 'Boom · deep cinematic hit',
  random: 'Random · a different one each time',
  knock: 'Knock knock · two double knocks',
  crumple: 'Crumple · paper tossed in the bin',
}
const VOLUMES = ['quiet', 'soft', 'medium', 'loud'] as const
// Linear gain: quiet ≈ -20 dB, soft ≈ -13 dB, medium ≈ -8 dB, loud ≈ -3 dB below the sound file's own level.
const GAIN: Record<string, number> = { quiet: 0.1, soft: 0.22, medium: 0.4, loud: 0.7 }
const AFTER: { value: number; label: string }[] = [
  { value: 0, label: 'Every turn' },
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
  { value: 600, label: '10 minutes' },
  { value: 1800, label: '30 minutes' },
]
const NEEDS_YOU: { value: string; label: string }[] = [
  { value: 'knock', label: 'Knock knock' },
  { value: 'chime', label: 'Play my chime' },
  { value: 'off', label: 'Nothing' },
]
// Samantha is macOS's own voice and reads the first line of Claude's answer, live.
// The others are recorded voices (sounds/voices/<name>/): each says a set line that fits
// the moment, and follows the Volume setting like every other sound.
const LINE_VOICES = ['george', 'heart', 'michael', 'emma', 'fable', 'lewis', 'puck', 'bella', 'aoede'] as const
type Line = 'done' | 'complete' | 'input' | 'attention' | 'removed'
const VOICES: { value: string; label: string }[] = [
  { value: 'Samantha', label: "Samantha · American · reads Claude's answer aloud" },
  { value: 'george', label: 'George · British butler' },
  { value: 'heart', label: 'Heart · American' },
  { value: 'michael', label: 'Michael · American' },
  { value: 'emma', label: 'Emma · British' },
  { value: 'fable', label: 'Fable · British' },
  { value: 'lewis', label: 'Lewis · British, roadman slang' },
  { value: 'puck', label: 'Puck · American, hip-hop slang' },
  { value: 'bella', label: 'Bella · American diva' },
  { value: 'aoede', label: 'Aoede · American diva' },
]
// Claude Code's notifications that mean "waiting on you".
const WAITING = new Set(['permission_prompt', 'elicitation_dialog'])

const fileOf = (name: string) => `sounds/${name}.wav`
const isBuiltIn = (s: string) => (SOUNDS as readonly string[]).includes(s)
const isExtra = (s: string) => (EXTRA as readonly string[]).includes(s)
const isSound = (s: string) => s === 'random' || isBuiltIn(s) || s.startsWith('custom:')

// Your own sounds: a folder of yours, outside the mod, so updates never touch it.
const CUSTOM_DIR = '.claude/chime-sounds'
const MIME: Record<string, string> = {
  wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aiff: 'audio/aiff', aif: 'audio/aiff', caf: 'audio/x-caf',
}
const extOf = (file: string) => file.slice(file.lastIndexOf('.') + 1).toLowerCase()
const nameOf = (file: string) => file.slice(0, file.lastIndexOf('.'))
const labelOf = (sound: string) => (sound.startsWith('custom:') ? `★ ${nameOf(sound.slice(7))}` : sound)
const afterLabel = (s: number) => AFTER.find(a => a.value === s)?.label ?? `${s}s`

/** The first sentence of an answer, as plain words for the voice. */
export const summaryOf = (answer: string): string => {
  const text = answer
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#+|[-*>]|\d+\.)\s+/gm, '')
    .replace(/[*_~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return 'Claude is done.'
  const first = /^(.{1,160}?[.!?])(\s|$)/.exec(text)?.[1] ?? text.slice(0, 160)
  return first.length < text.length && !/[.!?]$/.test(first) ? `${first}…` : first
}

// The choice the pane draws and the sounds use; loaded from $.store at start.
const choice = atom({ plugin: 'done-chime', key: 'choice' } as const, null)
// Your sound files, as the last scan of the folder found them.
const custom = atom({ plugin: 'done-chime', key: 'custom' } as const, [])
// Sounds and speech play on macOS alone; elsewhere the mod notifies instead.
const canSound = atom({ plugin: 'done-chime', key: 'canSound' } as const, true)
const isManaging = atom({ plugin: 'done-chime', key: 'isManaging' } as const, false)

// Until something is picked in the pane, the settings decide.
let fromSettings: Choice = { sound: 'kalimba', volume: 'soft' }
// Two signals for one question (a notification and the tool call) nudge once.
let lastNudge = 0

async function current($: EngineInterface): Promise<Required<Choice>> {
  const c = (await read($, choice)) ?? fromSettings
  return {
    // A sound that was removed from the list (Glass, Bell, …) falls back to Kalimba.
    sound: isSound(c.sound) ? c.sound : 'kalimba',
    volume: c.volume,
    enabled: c.enabled !== false,
    after: typeof c.after === 'number' ? c.after : (fromSettings.after ?? 0),
    needsYou: c.needsYou === 'chime' || c.needsYou === 'off' || c.needsYou?.startsWith('custom:') ? c.needsYou : 'knock',
    onDelete: c.onDelete !== false,
    deleteSound: c.deleteSound?.startsWith('custom:') ? c.deleteSound : c.deleteSound === 'off' || (!c.deleteSound && c.onDelete === false) ? 'off' : 'crumple',
    speak: c.speak === true,
    // A saved voice that is no longer offered falls back to a voice of the same kind: a removed
    // recorded voice (lowercase name, like 'fenrir') to George, a removed Mac voice to Samantha.
    voice: c.voice && VOICES.some(v => v.value === c.voice) ? c.voice : c.voice && /^[a-z]/.test(c.voice) ? 'george' : 'Samantha',
    notifyText: c.notifyText === true,
  }
}

// Opening the picker always looks in your sounds folder first, so new files show up.
async function openPicker($: EngineInterface): Promise<void> {
  if (await read($, canSound)) await scanCustom($).catch(() => [])
  await $.ui.open({ id: PANE, title: 'Chime' })
}

// The footer bell: opens the picker, or closes it when it is already open.
async function togglePicker($: EngineInterface): Promise<void> {
  const isOpen = (await $.ui.panes()).some(p => p.id === PANE)
  if (isOpen) await $.ui.close({ id: PANE })
  else await openPicker($)
}

// Where sound can play: macOS through Claude Code's own player and voice; Windows through
// PowerShell (Windows' media player and voice); Linux and WSL not at all (notifications instead).
type Where = 'mac' | 'windows' | 'none'
async function detectPlatform($: EngineInterface): Promise<Where> {
  const info = await $.session.info().catch(() => undefined)
  if (info?.platform) return info.platform === 'macos' ? 'mac' : info.platform === 'windows' ? 'windows' : 'none'
  const machine = await $.session.machine().catch(() => undefined)
  if (!machine) return 'mac'
  return machine.sysname === 'Darwin' ? 'mac' : /^Windows/.test(machine.sysname) ? 'windows' : 'none'
}
// Set at session start: Windows plays and speaks through PowerShell.
let onWindows = false
const sep = () => (onWindows ? '\\' : '/')

// ---- Windows: PowerShell does the playing, the speaking and the file work. Every value
// (a path, a volume, the text) goes in through an environment variable, never into the
// command, so no file name or answer text can become a command.
const PS = ['powershell.exe', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command']
// Plays $env:CHIME_FILE at $env:CHIME_VOLUME (0-1000) with Windows' media player (winmm),
// and stops early when the file named in $env:CHIME_STOP appears.
const WIN_PLAY = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  "$sig = '[DllImport(\"winmm.dll\", CharSet = CharSet.Unicode)] public static extern int mciSendString(string command, System.Text.StringBuilder result, int length, System.IntPtr callback);'",
  '$mci = Add-Type -MemberDefinition $sig -Name Mci -Namespace DoneChime -PassThru',
  "$null = $mci::mciSendString(('open \"{0}\" type mpegvideo alias chime' -f $env:CHIME_FILE), $null, 0, [IntPtr]::Zero)",
  "$null = $mci::mciSendString(('setaudio chime volume to {0}' -f $env:CHIME_VOLUME), $null, 0, [IntPtr]::Zero)",
  "$null = $mci::mciSendString('play chime', $null, 0, [IntPtr]::Zero)",
  '$sb = New-Object System.Text.StringBuilder 64',
  '$t = [Diagnostics.Stopwatch]::StartNew()',
  'do {',
  '  Start-Sleep -Milliseconds 40',
  "  $null = $mci::mciSendString('status chime mode', $sb, 64, [IntPtr]::Zero)",
  '  if ($env:CHIME_STOP -and (Test-Path -LiteralPath $env:CHIME_STOP)) { Remove-Item -LiteralPath $env:CHIME_STOP; break }',
  "} while ($sb.ToString() -eq 'playing' -and $t.ElapsedMilliseconds -lt 30000)",
  "$null = $mci::mciSendString('close chime', $null, 0, [IntPtr]::Zero)",
].join('\n')
// Speaks $env:CHIME_TEXT with Windows' own voice at $env:CHIME_VOLUME (0-100); stops like WIN_PLAY.
const WIN_SAY = [
  'Add-Type -AssemblyName System.Speech',
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  '$s.Volume = [int]$env:CHIME_VOLUME',
  '$null = $s.SpeakAsync($env:CHIME_TEXT)',
  'do {',
  '  Start-Sleep -Milliseconds 60',
  '  if ($env:CHIME_STOP -and (Test-Path -LiteralPath $env:CHIME_STOP)) { $s.SpeakAsyncCancelAll(); Remove-Item -LiteralPath $env:CHIME_STOP; break }',
  "} while ($s.State -ne 'Ready')",
].join('\n')
const WIN_PICK = [
  'Add-Type -AssemblyName System.Windows.Forms',
  '$d = New-Object System.Windows.Forms.OpenFileDialog',
  "$d.Title = 'Choose a sound for done-chime'",
  "$d.Filter = 'Audio files|*.wav;*.mp3;*.m4a;*.aiff;*.aif;*.caf'",
  'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.FileName) } else { exit 1 }',
].join('\n')
const WIN_MKDIR = 'New-Item -ItemType Directory -Force -Path $env:CHIME_DIR | Out-Null'
const WIN_COPY = 'if (Test-Path -LiteralPath $env:CHIME_DST) { exit 1 }; Copy-Item -LiteralPath $env:CHIME_SRC -Destination $env:CHIME_DST'
const WIN_RECYCLE = [
  'Add-Type -AssemblyName Microsoft.VisualBasic',
  "[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:CHIME_FILE, 'OnlyErrorDialogs', 'SendToRecycleBin')",
].join('\n')

// Runs a PowerShell script; a stop signal makes it end early (it watches for a stop file).
async function winRun($: EngineInterface, script: string, env: Record<string, string>, signal?: AbortSignal, timeoutMs = 120_000) {
  let stop = ''
  if (signal) {
    const tmp = await $.env.get('TEMP')
    stop = tmp ? `${tmp}\\done-chime-stop-${Math.random().toString(36).slice(2)}` : ''
    signal.addEventListener('abort', () => { if (stop) void $.fs.write(stop, 'stop').catch(() => {}) }, { once: true })
    if (signal.aborted) return undefined
  }
  return $.process.run([...PS, script], { env: { ...env, CHIME_STOP: stop }, timeoutMs }).catch(() => undefined)
}

// Windows: play a file at the chosen volume.
let warnedWindows = false
async function winPlay($: EngineInterface, path: string, gain: number, signal?: AbortSignal): Promise<void> {
  const ran = await winRun($, WIN_PLAY, { CHIME_FILE: path, CHIME_VOLUME: String(Math.round(gain * 1000)) }, signal)
  // If PowerShell can't play here (blocked by a policy, say), say so once instead of staying silent.
  if (!signal?.aborted && (!ran || ran.exitCode !== 0) && !warnedWindows) {
    warnedWindows = true
    $.ui.toast("done-chime couldn't play a sound with PowerShell on this PC. Please report it on the project's GitHub page.", { timeoutMs: 10_000 })
  }
}

// Off macOS: a native notification, or an in-app toast where none can be sent.
async function notice($: EngineInterface, title: string, text: string): Promise<void> {
  const sent = await $.ui.notify(text, { title }).catch(() => ({ isSent: false }))
  if (!sent.isSent) $.ui.toast(`${title}: ${text}`)
}

async function customDir($: EngineInterface): Promise<string> {
  const home = onWindows ? ((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))) : await $.env.get('HOME')
  return `${home ?? '~'}${sep()}${CUSTOM_DIR.split('/').join(sep())}`
}
// One of the mod's own files, as a full path (Windows plays files by path).
function ownFile($: EngineInterface, parts: string[]): string {
  return [$.plugin.root, ...parts].join(sep())
}

// Looks in the folder again; the files it holds become the dropdown's ★ entries.
// Moves one of your sounds to the Mac's Trash (recoverable from there), then rescans.
// Any moment that used it goes back to its built-in sound.
async function trashCustom($: EngineInterface, file: string): Promise<boolean> {
  if (file.includes('/') || file.includes('\\') || file.startsWith('.')) return false
  if (onWindows) {
    // Windows: to the Recycle Bin, where it can be restored.
    const moved = await winRun($, WIN_RECYCLE, { CHIME_FILE: `${await customDir($)}\\${file}` })
    if (!moved || moved.exitCode !== 0) return false
  } else {
    const home = await $.env.get('HOME')
    if (!home) return false
    const dot = file.lastIndexOf('.')
    const stamp = new Date(await $.clock.now()).toISOString().replace(/[:.]/g, '-')
    // A copy with the same name already in the Trash keeps its place: this one gets a time stamp.
    const target = `${home}/.Trash/${file.slice(0, dot)} ${stamp}${file.slice(dot)}`
    const moved = await $.process.run(['mv', '-n', `${home}/${CUSTOM_DIR}/${file}`, target]).catch(() => undefined)
    if (!moved || moved.exitCode !== 0) return false
  }
  const c = await current($)
  const was = `custom:${file}`
  const reset: Partial<Choice> = {}
  if (c.sound === was) reset.sound = 'kalimba'
  if (c.needsYou === was) reset.needsYou = 'knock'
  if (c.deleteSound === was) reset.deleteSound = 'crumple'
  if (Object.keys(reset).length) await choose($, reset)
  await scanCustom($)
  return true
}

// Makes the sounds folder if it is missing.
async function ensureDir($: EngineInterface): Promise<string> {
  const dir = await customDir($)
  if (onWindows) await winRun($, WIN_MKDIR, { CHIME_DIR: dir })
  else await $.process.run(['mkdir', '-p', dir]).catch(() => undefined)
  return dir
}

// A file name that is safe and readable in the dropdowns: "My Coin!.MP3" → "my-coin.mp3".
export const cleanName = (file: string): string => {
  const dot = file.lastIndexOf('.')
  const ext = file.slice(dot + 1).toLowerCase()
  const base = file.slice(0, dot).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return `${base || 'sound'}.${ext}`
}

const MAX_BYTES = 4 * 1024 * 1024

// ➕ Add sound…: the Mac's own file picker (audio files only), then a copy into the sounds folder.
// Says what happened in a toast; the copy shows up as ★ in every dropdown.
async function addSound($: EngineInterface): Promise<void> {
  const picked = onWindows
    ? await winRun($, WIN_PICK, {}, undefined, 600_000)
    : await $.process.run(
        ['osascript', '-e', 'POSIX path of (choose file with prompt "Choose a sound for done-chime" of type {"public.audio"})'],
        { timeoutMs: 600_000 },
      ).catch(() => undefined)
  if (!picked || picked.exitCode !== 0) return // closed or cancelled: nothing to say
  const src = picked.stdout.trim()
  const file = src.split(/[\\/]/).pop() ?? ''
  if (!(extOf(file) in MIME)) {
    $.ui.toast(`That file type can't be used. Pick a .wav, .mp3, .m4a, .aiff or .caf file.`, { timeoutMs: 6000 })
    return
  }
  const size = await $.fs.stat(src).then(st => st.size).catch(() => 0)
  if (size > MAX_BYTES) {
    $.ui.toast(`That file is over 4 MB. Pick a shorter sound (a few seconds is plenty).`, { timeoutMs: 6000 })
    return
  }
  const dir = await ensureDir($)
  const existing = new Set(await read($, custom))
  let name = cleanName(file)
  for (let n = 2; existing.has(name); n++) name = cleanName(file).replace(/\.([a-z0-9]+)$/, `-${n}.$1`)
  const copied = onWindows
    ? await winRun($, WIN_COPY, { CHIME_SRC: src, CHIME_DST: `${dir}\\${name}` })
    : await $.process.run(['cp', '-n', src, `${dir}/${name}`]).catch(() => undefined)
  if (!copied || copied.exitCode !== 0) {
    $.ui.toast(`Couldn't copy that file. Try another one, or use 📂 Open folder.`, { timeoutMs: 6000 })
    return
  }
  await scanCustom($)
  $.ui.toast(`Added ★ ${nameOf(name)}. Pick it in any dropdown.`, { timeoutMs: 5000 })
}

// 📂 Open folder: the sounds folder in Finder (File Explorer on Windows), made if missing.
async function openFolder($: EngineInterface): Promise<void> {
  const dir = await ensureDir($)
  await $.process.run([onWindows ? 'explorer.exe' : 'open', dir]).catch(() => undefined)
}

async function scanCustom($: EngineInterface): Promise<string[]> {
  const dir = await customDir($)
  const entries = await $.fs.list(dir).catch(() => [])
  const files = entries
    .filter(f => f.kind === 'file' && extOf(f.name) in MIME && f.size > 0 && f.size <= MAX_BYTES)
    .map(f => f.name)
    .sort((a, b) => a.localeCompare(b))
  await update($, custom, () => files)
  return files
}

// `fallback` plays when a sound of yours was moved or deleted: kalimba for done, knock or crumple for the others.
async function play($: EngineInterface, sound: string, volume: string, fallback = 'kalimba', signal?: AbortSignal): Promise<void> {
  const gain = GAIN[volume] ?? GAIN.soft!
  let name = sound
  if (sound === 'random') {
    const pool = [...SOUNDS, ...(await read($, custom)).map(f => `custom:${f}`)]
    name = pool[Math.floor(Math.random() * pool.length)]!
  }
  if (name.startsWith('custom:')) {
    const file = name.slice(7)
    const path = `${await customDir($)}${sep()}${file}`
    if (onWindows) {
      if (await $.fs.exists(path).catch(() => false)) return winPlay($, path, gain, signal)
      name = fallback // the file was moved or deleted
    } else {
      try {
        const bytes = (await $.fs.read(path, { as: 'bytes' })) as { base64: string }
        await $.audio.play({ base64: bytes.base64, mime: MIME[extOf(file)] ?? 'audio/wav' }, { gain, signal })
        return
      } catch {
        name = fallback // the file was moved or deleted
      }
    }
  }
  if (signal?.aborted) return
  const asset = fileOf(isBuiltIn(name) || isExtra(name) ? name : 'kalimba')
  if (onWindows) return winPlay($, ownFile($, asset.split('/')), gain, signal)
  await $.audio.play({ asset }, { gain, signal })
}

// A recorded voice (George and the others) speaks set lines instead of reading the answer:
//   done after using tools → "Task complete."   done with just an answer → "All done."
//   a question → "I need your input."             a permission prompt or form → "Your attention, please."
//   a deleted file → "File removed."
const hasLines = (c: Required<Choice>) => c.speak && (LINE_VOICES as readonly string[]).includes(c.voice)
// On Windows the reading voice is Windows' own; the list says so.
const voiceList = () =>
  onWindows ? VOICES.map(v => (v.value === 'Samantha' ? { value: v.value, label: "Windows voice · reads Claude's answer aloud" } : v)) : VOICES
const voiceName = (voice: string) => voiceList().find(v => v.value === voice)?.label.split(' · ')[0] ?? voice

// One of a recorded voice's set lines, at the chosen volume.
async function line($: EngineInterface, c: Required<Choice>, which: Line, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return
  const gain = GAIN[c.volume] ?? GAIN.soft!
  if (onWindows) return winPlay($, ownFile($, ['sounds', 'voices', c.voice, `${which}.wav`]), gain, signal)
  await $.audio.play({ asset: `sounds/voices/${c.voice}/${which}.wav` }, { gain, signal })
}

// Previews (picking in a dropdown, ▶, ▶ Test, /chime <name>) never pile up: a new one stops
// the one still playing. The real moments (done, knock, crumple) don't use this.
let previewStop: AbortController | undefined
function startPreview(): AbortSignal {
  previewStop?.abort()
  previewStop = new AbortController()
  return previewStop.signal
}
// Tools the main conversation used since the prompt, to tell a task from a plain answer.
let turnTools = 0
// Whether this reply ends by asking you something (the desktop app's question box at the end).
let endsAsking = false

/** Whether an answer's last line is a question: "Should I push it?" */
export const endsWithQuestion = (answer: string): boolean => {
  const lines = answer.replace(/```[\s\S]*?```/g, ' ').split('\n').map(l => l.replace(/[*_`>#]/g, '').trim()).filter(Boolean)
  return /\?["')\]]*$/.test(lines.at(-1) ?? '')
}

// Claude is waiting on you: knock knock (or the chime), at most once in 4 seconds.
async function nudge($: EngineInterface, why: 'question' | 'waiting'): Promise<void> {
  const c = await current($)
  if (!c.enabled || c.needsYou === 'off') return
  const now = await $.clock.now()
  if (now - lastNudge < 4000) return
  lastNudge = now
  if (!(await read($, canSound))) return notice($, 'Claude needs you', 'Claude is waiting for your answer.')
  await play($, c.needsYou === 'chime' ? c.sound : c.needsYou, c.volume, 'knock')
  if (hasLines(c)) await line($, c, why === 'question' ? 'input' : 'attention')
}

// A shell command that deletes files: a step of it runs rm, rmdir, unlink, trash, shred or git rm.
// Only the command word counts, so `docker rm`, `npm rm` and `echo rm` are not deletes.
const DELETERS = new Set(['rm', 'rmdir', 'unlink', 'trash', 'shred'])
export const isDelete = (command: string) =>
  command.split(/;|&&|\|\||\||\n|`|\$\(|\(/).some(step => {
    const words = step.trim().split(/\s+/).filter(w => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w))
    while (words[0] === 'sudo' || words[0] === 'command' || words[0] === 'exec') words.shift()
    const cmd = (words[0] ?? '').split('/').pop() ?? ''
    return DELETERS.has(cmd) || (cmd === 'git' && words[1] === 'rm')
  })
let lastDelete = 0

// Claude deleted something: the crumple, at most once a second.
async function crumple($: EngineInterface): Promise<void> {
  const c = await current($)
  if (!c.enabled || c.deleteSound === 'off' || !(await read($, canSound))) return
  const now = await $.clock.now()
  if (now - lastDelete < 1000) return
  lastDelete = now
  await play($, c.deleteSound, c.volume, 'crumple')
  if (hasLines(c)) await line($, c, 'removed')
}

// Done: the chime, then (if picked) the first line of the answer, spoken.
async function done($: EngineInterface, answer: string, usedTools: boolean): Promise<void> {
  const c = await current($)
  if (!(await read($, canSound))) return notice($, 'Claude is done', c.notifyText ? summaryOf(answer) : "It's your turn.")
  await play($, c.sound, c.volume)
  if (hasLines(c)) await line($, c, usedTools ? 'complete' : 'done')
  else if (c.speak) await say($, summaryOf(answer), c.voice, undefined, c.volume)
}

async function say($: EngineInterface, text: string, voice: string, signal?: AbortSignal, volume = 'soft'): Promise<void> {
  if (signal?.aborted) return
  if (onWindows) {
    // Windows' own voice stands in for Samantha, and follows the Volume setting.
    const level = Math.min(100, Math.round((GAIN[volume] ?? GAIN.soft!) * 140))
    await winRun($, WIN_SAY, { CHIME_TEXT: text, CHIME_VOLUME: String(level) }, signal)
    return
  }
  await $.audio.speak(text, voice === 'system' ? { signal } : { voice, signal }).catch(() => {}) // a stopped preview rejects: fine
}

// ▶ Test: the whole setup at once, as if Claude had just finished a task.
async function testAll($: EngineInterface, signal?: AbortSignal): Promise<void> {
  const c = await current($)
  await play($, c.sound, c.volume, 'kalimba', signal)
  if (hasLines(c)) await line($, c, 'complete', signal)
  else if (c.speak) await say($, 'Fixed the login test.', c.voice, signal, c.volume)
}

// Saves the pick for every session, and redraws the pane.
async function choose($: EngineInterface, pick: Partial<Choice>): Promise<Required<Choice>> {
  const picked = { ...(await current($)), ...pick }
  await update($, choice, () => picked)
  await $.store.set('choice', picked)
  return picked
}

export const register: Register = (on, options) => {
  fromSettings = {
    sound: isSound(String(options.sound)) ? String(options.sound) : 'kalimba',
    volume: String(options.volume ?? 'soft') in GAIN ? String(options.volume ?? 'soft') : 'soft',
    after: Number(options.minSeconds) || 0,
  }

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'chime',
      description: 'Open the chime picker; /chime <name> previews a sound; /chime list · on · off',
    })
    // A store that can't be read leaves the settings in charge.
    const saved = (await $.store.get('choice').catch(() => undefined)) as Choice | undefined
    // Keep every saved choice; a sound that no longer exists is replaced when it's read.
    if (saved && typeof saved.sound === 'string') await update($, choice, () => ({ ...saved, volume: saved.volume in GAIN ? saved.volume : 'soft' }))
    const where = await detectPlatform($)
    onWindows = where === 'windows'
    const sound = where !== 'none'
    await update($, canSound, () => sound)
    if (sound) await scanCustom($).catch(() => [])
    // Once, after install: say where the settings are.
    if (!(await $.store.get('welcomed').catch(() => true))) {
      await $.store.set('welcomed', true).catch(() => {})
      $.ui.toast(
        sound
          ? 'done-chime is on: a sound plays when Claude finishes. Click 🔔 at the bottom right to choose sounds and voices.'
          : 'done-chime is on: you get a notification when Claude finishes. Click 🔔 at the bottom right for settings.',
        { timeoutMs: 10_000 },
      )
    }
    return next(e)
  })

  on('command.run', { command: 'chime' }, async ($, e) => {
    const arg = (e.args ?? '').trim().toLowerCase()
    const c = await current($)
    if (arg === 'list') {
      const mine = await scanCustom($)
      return { text: `Sounds: ${SOUNDS.join(', ')}, random. Other moments: knock, crumple${mine.length ? `. Yours: ${mine.map(nameOf).join(', ')}` : ''}. Now using: ${labelOf(c.sound)} (${c.volume})${c.enabled ? '' : ', chime is off'}. /chime opens the picker; /chime folder shows where your own sounds go.` }
    }
    const sound = await read($, canSound)
    if (!sound && arg && !['on', 'off', 'list', 'folder'].includes(arg)) {
      return { text: 'Sounds need macOS or Windows. On this system you get a notification when Claude is done or needs you.' }
    }
    if (!sound && (arg === 'list' || arg === 'folder')) {
      return { text: 'Sounds and your own sound files need macOS or Windows. On this system done-chime sends notifications instead.' }
    }
    if (arg === 'folder') {
      const dir = await customDir($)
      await openFolder($)
      const files = await scanCustom($)
      return { text: `Opened your sounds folder in ${onWindows ? 'File Explorer' : 'Finder'}: ${dir}\n${files.length ? `Found: ${files.map(nameOf).join(', ')}.` : 'No sounds in it yet.'} Easier: ➕ Add sound… in the picker (/chime).` }
    }
    if (arg === 'off' || arg === 'on') {
      await choose($, { enabled: arg === 'on' })
      return { text: arg === 'on' ? `Chime on (${c.sound}).` : 'Chime off. /chime on turns it back on.' }
    }
    if (arg) {
      const mine = (await read($, custom)).find(f => nameOf(f).toLowerCase() === arg)
      if (mine) {
        void play($, `custom:${mine}`, c.volume, 'kalimba', startPreview()).catch(() => {})
        return { text: `Played ${nameOf(mine)} (yours).` }
      }
      if (!isBuiltIn(arg) && !isExtra(arg)) return { text: `No sound named "${arg}". Try: ${SOUNDS.join(', ')}, ${EXTRA.join(', ')}, or one of yours (/chime list).` }
      void play($, arg, c.volume, 'kalimba', startPreview()).catch(() => {})
      return { text: `Played ${arg}.` }
    }
    await openPicker($)
    return { text: `Chime picker opened. Now using: ${labelOf(c.sound)} (${c.volume})${c.enabled ? '' : ', chime is off'}.` }
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    // Only the main conversation (not subagents), only a finished answer
    // (not a stop or an error), and only when the turn was long enough.
    if (!e.agentId && e.reason === 'answer') {
      const c = await current($)
      const asks = endsAsking || endsWithQuestion(e.answer)
      endsAsking = false
      if (c.enabled && asks && c.needsYou !== 'off') {
        // The reply ends by asking you something: that's a "needs you", whatever its length.
        void nudge($, 'question').catch(() => {})
        turnTools = 0
      } else if (c.enabled && e.durationMs >= c.after * 1000) {
        // Don't wait for the sound, and never let a sound problem break the turn.
        void done($, e.answer, turnTools > 0).catch(() => {})
        turnTools = 0
      }
    }
    return result
  })

  // A new prompt starts a new count of tools.
  on('prompt.submit', ($, e, next) => {
    turnTools = 0
    endsAsking = false
    return next(e)
  }).catch(($, e, next) => next(e))

  // Each tool the main conversation runs (not agents, not questions) marks the turn as a task.
  // The desktop app's end-of-reply question box is a tool call with an `ask`: remember it.
  on('tool.call', ($, e, next) => {
    if (!e.agentId && e.tool !== 'AskUserQuestion') turnTools += 1
    const ask = (e as { ask?: unknown }).ask
    if (!e.agentId && /(^|__)wrap_up$/.test(e.tool) && typeof ask === 'string' && ask.trim()) endsAsking = true
    return next(e)
  }).catch(($, e, next) => next(e))

  // Claude is waiting on you: a permission prompt or a form.
  on('classic.Notification', async ($, e, next) => {
    if (WAITING.has(e.notification_type)) void nudge($, 'waiting').catch(() => {})
    return next(e)
  })

  // Claude deleted a file: once the command has run without an error.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && !ran.isError && isDelete(e.command)) void crumple($).catch(() => {})
    return ran
  }).catch(($, e, next) => next(e)) // a sound problem never touches the command

  // Claude asks you a question (the question card).
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    void nudge($, 'question').catch(() => {})
    return next(e)
  }).catch(($, e, next) => next(e)) // a sound problem never blocks the question

  // The picker pane, in sections: the master switch, then each moment, then the voice, then Volume.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const c = await current($)
    const sound = await read($, canSound)
    // A surface without dropdowns (some older builds' mobile app) gets a note instead.
    if (!('Select' in ui)) {
      return (
        <Box flexDirection="column">
          <Text>Chime: {c.enabled ? `${labelOf(c.sound)}, ${c.volume}` : 'off'}.</Text>
          <Text dimColor>Change it from the desktop app or the terminal.</Text>
        </Box>
      )
    }
    const { Select } = ui
    const mine = await read($, custom)
    const managing = await read($, isManaging)
    const yours = mine.map(f => ({ value: `custom:${f}`, label: `★ ${nameOf(f)} · yours` }))
    const heading = (key: string, text: string) => (
      <Text key={key} bold>
        {text}
      </Text>
    )
    const toggle = (
      <Button
        key="enabled-toggle"
        label={c.enabled ? (sound ? '🔔 Sounds are on · turn off' : '🔔 Notifications are on · turn off') : (sound ? '🔕 Sounds are off · turn on' : '🔕 Notifications are off · turn on')}
        variant={c.enabled ? 'secondary' : 'primary'}
        onPress={() => choose($, { enabled: !c.enabled })}
      />
    )
    const afterSelect = (
      <Select
        key="after"
        label="Only if Claude worked at least"
        value={String(c.after)}
        options={AFTER.map(a => ({ value: String(a.value), label: a.value ? a.label : 'None' }))}
        onSelect={async value => {
          await choose($, { after: Number(value) })
        }}
      />
    )

    if (!sound) {
      // Off macOS: notifications only, so only the settings that still apply.
      return (
        <Box flexDirection="column" gap={1}>
          <Text dimColor>Sounds and voices need macOS or Windows, so on this system you get a notification instead.</Text>
          {toggle}
          {heading('h-done', 'When Claude is done')}
          {afterSelect}
          <Select
            key="notify-text"
            label="Notification text"
            value={c.notifyText ? 'answer' : 'plain'}
            options={[
              { value: 'plain', label: '"It\'s your turn." (private)' },
              { value: 'answer', label: "The first line of Claude's answer" },
            ]}
            onSelect={async value => {
              await choose($, { notifyText: value === 'answer' })
            }}
          />
          {c.notifyText && <Text dimColor>Notifications can show on a locked screen and on other devices, so private text may be seen.</Text>}
          {heading('h-needs', 'When Claude needs you')}
          <Select
            key="needs-you"
            label="Notify me"
            value={c.needsYou === 'off' ? 'off' : 'knock'}
            options={[{ value: 'knock', label: 'Yes' }, { value: 'off', label: 'No' }]}
            onSelect={async value => {
              await choose($, { needsYou: value === 'off' ? 'off' : 'knock' })
            }}
          />
          <Text dimColor>Saved for every session.</Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          {toggle}
          <Button key="test" label="▶ Test" plain onPress={() => { void testAll($, startPreview()).catch(() => {}) }} />
        </Box>

        {heading('h-done', 'When Claude is done')}
        <Box flexDirection="row" gap={1}>
          <Select
            key="sound"
            label="Sound"
            value={c.sound}
            options={[...SOUNDS.map(s => ({ value: s, label: LABEL[s] ?? s })), ...yours, { value: 'random', label: LABEL.random! }]}
            onSelect={async value => {
              const picked = await choose($, { sound: value })
              void play($, picked.sound, picked.volume, 'kalimba', startPreview()).catch(() => {})
            }}
          />
          <Button key="play-done" label="▶" plain onPress={() => { void play($, c.sound, c.volume, 'kalimba', startPreview()).catch(() => {}) }} />
        </Box>
        {afterSelect}

        {heading('h-needs', 'When Claude needs you')}
        <Box flexDirection="row" gap={1}>
          <Select
            key="needs-you"
            label="Sound"
            value={c.needsYou}
            options={[NEEDS_YOU[0]!, ...yours, ...NEEDS_YOU.slice(1)]}
            onSelect={async value => {
              const picked = await choose($, { needsYou: value })
              if (picked.needsYou !== 'off') {
                void play($, picked.needsYou === 'chime' ? picked.sound : picked.needsYou, picked.volume, 'knock', startPreview()).catch(() => {})
              }
            }}
          />
          {c.needsYou !== 'off' && (
            <Button key="play-needs" label="▶" plain onPress={() => { void play($, c.needsYou === 'chime' ? c.sound : c.needsYou, c.volume, 'knock', startPreview()).catch(() => {}) }} />
          )}
        </Box>

        {heading('h-delete', 'When Claude deletes a file')}
        <Box flexDirection="row" gap={1}>
          <Select
            key="on-delete"
            label="Sound"
            value={c.deleteSound}
            options={[{ value: 'crumple', label: LABEL.crumple! }, ...yours, { value: 'off', label: 'Nothing' }]}
            onSelect={async value => {
              const picked = await choose($, { deleteSound: value })
              if (picked.deleteSound !== 'off') void play($, picked.deleteSound, picked.volume, 'crumple', startPreview()).catch(() => {})
            }}
          />
          {c.deleteSound !== 'off' && (
            <Button key="play-delete" label="▶" plain onPress={() => { void play($, c.deleteSound, c.volume, 'crumple', startPreview()).catch(() => {}) }} />
          )}
        </Box>

        {heading('h-voice', 'Voice after the sound')}
        <Box flexDirection="row" gap={1}>
          <Select
            key="voice"
            label="Voice"
            value={c.speak ? c.voice : 'none'}
            options={[{ value: 'none', label: 'No voice' }, ...voiceList()]}
            onSelect={async value => {
              const picked = await choose($, value === 'none' ? { speak: false } : { speak: true, voice: value })
              if (hasLines(picked)) void line($, picked, 'complete', startPreview()).catch(() => {})
              else if (picked.speak) void say($, 'Fixed the login test.', picked.voice, startPreview(), picked.volume).catch(() => {})
            }}
          />
          {c.speak && (
            <Button
              key="play-voice"
              label="▶"
              plain
              onPress={() => { void (hasLines(c) ? line($, c, 'complete', startPreview()) : say($, 'Fixed the login test.', c.voice, startPreview(), c.volume)).catch(() => {}) }}
            />
          )}
        </Box>
        {c.speak && c.voice === 'Samantha' && (
          <Text dimColor>
            {onWindows
              ? "The Windows voice reads Claude's answer out loud, so mind who's around."
              : "Samantha reads Claude's answer out loud, so mind who's around. Her volume follows your Mac's."}
          </Text>
        )}

        {heading('h-yours', 'Your own sounds')}
        <Box flexDirection="row" gap={1}>
          <Button key="add" label="➕ Add sound…" onPress={() => addSound($).catch(() => {})} />
          <Button key="open-folder" label="📂 Open folder" plain onPress={() => openFolder($).catch(() => {})} />
          <Button key="refresh" label="↻ Refresh" plain onPress={() => scanCustom($).catch(() => [])} />
          {mine.length > 0 && (
            <Button
              key="manage"
              label={`${managing ? '▾' : '▸'} Manage (${mine.length})`}
              plain
              onPress={() => update($, isManaging, v => !v)}
            />
          )}
        </Box>
        <Text dimColor>
          {mine.length
            ? `${mine.length} of yours, in every Sound list above, marked ★.`
            : 'Add a short sound (.wav, .mp3, .m4a, .aiff, up to 4 MB) and it shows up in every Sound list above.'}
        </Text>
        {managing && mine.length > 0 && (
          <Box flexDirection="column">
            {mine.map(f => (
              <Box key={`row-${f}`} flexDirection="row" gap={1}>
                <Text>★ {nameOf(f)}</Text>
                <Button key={`play-${f}`} label="▶" plain onPress={() => { void play($, `custom:${f}`, c.volume, 'kalimba', startPreview()).catch(() => {}) }} />
                <Button key={`trash-${f}`} label={onWindows ? '🗑 Move to Recycle Bin' : '🗑 Move to Trash'} plain onPress={() => trashCustom($, f).catch(() => false)} />
              </Box>
            ))}
            <Text dimColor>{onWindows ? 'Removed sounds can be restored from the Recycle Bin.' : "Moved sounds can be put back from your Mac's Trash."}</Text>
          </Box>
        )}

        {heading('h-general', 'Volume')}
        <Select
          key="volume"
          label="Volume"
          value={c.volume}
          options={VOLUMES.map(v => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1) }))}
          onSelect={async value => {
            const picked = await choose($, { volume: value })
            void play($, picked.sound, picked.volume, 'kalimba', startPreview()).catch(() => {})
          }}
        />
        <Text dimColor>
          {c.enabled
            ? `Now: ${labelOf(c.sound)}, ${c.volume}, ${c.after ? `after ${afterLabel(c.after).toLowerCase()}` : 'every reply'}${c.speak ? (hasLines(c) ? `, then ${voiceName(c.voice)}'s set lines` : `, then ${voiceName(c.voice)} reads the answer`) : ''}.`
            : 'All sounds are off.'}{' '}
          Saved for every session.
        </Text>
      </Box>
    )
  })

  // Always in reach: a button in the prompt footer, beside the mode labels.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const { Box, Button } = $.ui.resolve(e)
    const c = await current($)
    // Just the bell: 🔔 when on, 🔕 when off. The picker shows the details.
    const label = c.enabled ? '🔔' : '🔕'
    // The footer as the engine and other mods draw it, then the bell beside it.
    return (
      <Box flexDirection="row" gap={1}>
        {await next(e)}
        <Button key="chime-footer" label={label} plain dimColor hover={{ scope: 'chime-bell', bold: true, dimColor: false }} onPress={() => togglePicker($)} />
      </Box>
    )
  })

  // Right-click anywhere in the conversation (desktop).
  on('ui.render', { component: 'ContextMenu' }, async ($, e, next) => {
    const { Box, Button } = $.ui.resolve(e)
    const c = await current($)
    // Other mods' rows first, as they drew them; then ours.
    return (
      <Box flexDirection="column">
        {await next(e)}
        <Button key="chime-toggle" label={c.enabled ? '🔕 Turn chime off' : '🔔 Turn chime on'} onPress={() => choose($, { enabled: !c.enabled })} />
        <Button key="chime-pick" label="🔔 Chime settings…" onPress={() => openPicker($)} />
      </Box>
    )
  })
}
