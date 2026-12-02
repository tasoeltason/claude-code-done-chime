import { expect, test } from 'claude-code/testing'
import { cleanName, endsWithQuestion, isDelete } from './register'

// The test runner has timers; the mod's own environment does not, so declare it here.
declare const setTimeout: (fn: (v?: unknown) => void, ms: number) => unknown

const turn = (over: Record<string, unknown> = {}) => ({
  reason: 'answer', answer: 'ok', durationMs: 20_000, isAborted: false, turnId: 't1', ...over,
})

const opened: string[] = []
const signals: (AbortSignal | undefined)[] = []
// process.run: every argv is recorded; `proc` answers (per test).
const runs: string[][] = []
const runEnvs: Record<string, string>[] = []
let proc: (argv: string[]) => { exitCode: number; stdout?: string } = () => ({ exitCode: 0 })
const toastsSeen: string[] = []
// A fake ~/.claude/chime-sounds for the tests: file name → base64 bytes.
const folder: Record<string, string> = {}
const written: string[] = []
const spoken: string[] = []
const clock = { at: 100_000 }
// Sounds fire without blocking the turn or the question: let them settle.
const settle = () => new Promise(r => setTimeout(r, 20))
const closed: string[] = []
let openPanes: string[] = []
const stored: Record<string, unknown> = {}
const notified: string[] = []
const toasts: string[] = []
let notifySent = true
let toolFails = false
let slowAudio = false
let firstRun = false
const setup = (on: any, saved?: unknown, platform = 'macos') => {
  notified.length = 0
  toasts.length = 0
  notifySent = true
  toolFails = false
  slowAudio = false
  on('session.info', () => ({ value: { platform } }))
  on('ui.notify', (_: unknown, e: any) => (notified.push(`${e.title}: ${e.text}`), { value: notifySent ? { isSent: true, channel: 'client' } : { isSent: false, reason: 'no-channel' } }))
  on('ui.toast', (_: unknown, e: any) => (toasts.push(String(e.text ?? e)), toastsSeen.push(String(e.text ?? e)), { value: undefined }))
  opened.length = 0
  signals.length = 0
  runs.length = 0
  runEnvs.length = 0
  toastsSeen.length = 0
  proc = () => ({ exitCode: 0 })
  on('process.run', (_: unknown, e: any) => {
    const argv = (e.argv ?? e) as string[]
    runs.push(argv)
    runEnvs.push(e.env ?? e.init?.env ?? {})
    const r = proc(argv)
    return { value: { exitCode: r.exitCode, stdout: r.stdout ?? '', stderr: '' } } as any
  })
  on('fs.stat', (_: unknown, e: any) => ({ value: { kind: 'file', size: String(e.path).includes('big') ? 9_000_000 : 50_000, mtimeMs: 0, isLink: false } }))
  for (const k of Object.keys(folder)) delete folder[k]
  written.length = 0
  on('env.get', (_: unknown, e: any) => {
    const name = e.name ?? e
    if (platform === 'windows') return { value: name === 'USERPROFILE' ? 'C:\\Users\\me' : name === 'TEMP' ? 'C:\\Temp' : undefined }
    return { value: name === 'HOME' ? '/Users/me' : undefined }
  })
  on('fs.list', (_: unknown, e: any) => {
    const where = String(e.path ?? e)
    if (where !== '/Users/me/.claude/chime-sounds' && !where.endsWith('C:\\Users\\me\\.claude\\chime-sounds')) return { value: [] }
    return { value: Object.keys(folder).map(name => ({ name, kind: 'file', size: 1000, mtimeMs: 0, isLink: false })) }
  })
  on('fs.read', (_: unknown, e: any) => {
    const name = String(e.path).split('/').pop()!
    if (!(name in folder)) throw new Error('ENOENT')
    return { value: { base64: folder[name] } }
  })
  on('fs.exists', () => ({ value: Object.keys(folder).length > 0 }))
  on('fs.write', (_: unknown, e: any) => (written.push(String(e.path)), { value: undefined }))
  spoken.length = 0
  clock.at += 1_000_000 // each test starts well past the last nudge
  closed.length = 0
  openPanes = []
  on('ui.panes', () => ({ value: openPanes.map(id => ({ id })) }))
  on('ui.close', (_: unknown, e: any) => (closed.push(e.id), (openPanes = openPanes.filter(p => p !== e.id)), { value: undefined }))
  for (const k of Object.keys(stored)) delete stored[k]
  on('store.set', (_: unknown, e: any) => ((stored[e.key] = e.value), { value: undefined }))
  on('store.get', (_: unknown, e: any) => ({ value: e.key === 'choice' ? saved : e.key === 'welcomed' ? !firstRun : undefined }))
  const played: string[] = []
  on('audio.play', (_: unknown, e: any, next: any) => {
    signals.push(next?.signal)
    const clip = e.clip ?? e
    played.push(clip.asset ? String(clip.asset) : `bytes:${clip.mime}:${clip.base64}`)
    if (slowAudio) {
      return new Promise(r => {
        const done = () => r({ value: undefined })
        setTimeout(done, 15)
        next?.signal?.addEventListener?.('abort', done)
      })
    }
    return { value: undefined }
  })
  on('turn.complete', (_: unknown, e: { answer: string }) => ({ text: e.answer }))
  on('command.register', () => ({ value: { command: 'chime' } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: clock.at }))
  on('prompt.submit', (_: unknown, e: any) => ({ text: e.text }))
  on('audio.speak', (_: unknown, e: any) => (spoken.push(`${e.voice ?? e.options?.voice ?? 'default'}: ${String(e.text ?? e)}`), { value: { synthesizer: 'say' } }))
  on('classic.Notification', () => ({}))
  on('tool.call', () => (toolFails ? { result: {}, isError: true } : { result: {} }))
  on('ui.open', (_: unknown, e: any) => (opened.push(e.id), openPanes.push(e.id), { value: { isPlaced: true } }))
  return played
}

const chime = ($: any, args = '') => $.command.run({ command: 'chime', args })

test('chimes with the default sound when the main turn ends', async ($, on) => {
  const played = setup(on)
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav'])
})

test('plays the sound picked in settings', { options: { sound: 'coins' } }, async ($, on) => {
  const played = setup(on)
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/coins.wav'])
})

test('random picks one of the sounds', { options: { sound: 'random' } }, async ($, on) => {
  const played = setup(on)
  for (let i = 0; i < 5; i++) await $.turn.complete(turn() as any)
  await settle()
  expect(played.length).toBe(5)
  for (const p of played) expect(p).toMatch(/^sounds\/(kalimba|arcade|sword|coins|burp|thunder|boom)\.wav$/)
})

test('stays quiet for subagents, stops and errors', async ($, on) => {
  const played = setup(on)
  await $.turn.complete(turn({ agentId: 'a1' }) as any)
  await settle()
  await $.turn.complete(turn({ reason: 'aborted', isAborted: true }) as any)
  await settle()
  await $.turn.complete(turn({ reason: 'error' }) as any)
  await settle()
  expect(played.length).toBe(0)
})

test('minSeconds skips quick replies', { options: { minSeconds: '30' } }, async ($, on) => {
  const played = setup(on)
  await $.turn.complete(turn({ durationMs: 5_000 }) as any)
  await settle()
  await $.turn.complete(turn({ durationMs: 45_000 }) as any)
  await settle()
  expect(played.length).toBe(1)
})

test('/chime opens the picker; /chime <name> previews; list and unknown names', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect((await chime($)).text).toContain('Chime picker opened')
  expect(opened).toEqual(['done-chime'])
  expect((await chime($, 'burp')).text).toBe('Played burp.')
  expect(played).toEqual(['sounds/burp.wav'])
  expect((await chime($, 'list')).text).toContain('Now using: kalimba (soft)')
  expect((await chime($, 'trumpet')).text).toContain('No sound named "trumpet"')
  expect(played.length).toBe(1)
})

const PANE = {
  plugin: 'done-chime',
  component: 'Pane',
  requestId: 'done-chime',
  props: { title: 'Chime', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: picking a sound in the pane plays it and saves it for every session`, async ($, on) => {
    const played = setup(on)
    await $.session.start({ cwd: '/', surface, isInteractive: true })

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.select({ key: 'sound', value: 'coins' })
    expect(played).toEqual(['sounds/coins.wav'])
    expect(stored.choice).toMatchObject({ sound: 'coins', volume: 'soft', enabled: true })
    expect((await ui.find({ type: 'Text', text: /Now:/ }))?.text).toContain('Now: coins, soft, every reply')

    await ui.select({ key: 'volume', value: 'loud' })
    expect(stored.choice).toMatchObject({ sound: 'coins', volume: 'loud', enabled: true })

    // The pane no longer has ▶ buttons.
    expect(await ui.find({ key: 'play-thunder' })).toBeUndefined()
    await ui.unmount()

    // The turn chime now uses the pick.
    await $.turn.complete(turn() as any)
    await settle()
    expect(played.at(-1)).toBe('sounds/coins.wav')
  })
}

test('a sound picked in an earlier session is used, over the settings', { options: { sound: 'arcade' } }, async ($, on) => {
  const played = setup(on, { sound: 'sword', volume: 'quiet' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/sword.wav'])
})

test('the off switch silences the chime, and /chime on brings it back', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'enabled-toggle' })
  expect((await ui.find({ type: 'Text', text: /sounds are off/ }))?.text).toContain('All sounds are off.')
  await ui.unmount()
  await $.turn.complete(turn() as any)
  await settle()
  expect(played.length).toBe(0)
  expect((await chime($, 'on')).text).toBe('Chime on (kalimba).')
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav'])
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: the footer always shows the chime, and a click opens the picker and a second closes it`, async ($, on) => {
    setup(on)
    await $.session.start({ cwd: '/', surface, isInteractive: true })
    const ui = await $.ui.mount({ plugin: 'done-chime', surface, component: 'SessionMode', props: { modes: ['focus'] } } as any)
    expect((await ui.find({ key: 'chime-footer' }))?.props.label).toBe('🔔')
    await ui.press({ key: 'chime-footer' })
    expect(opened).toEqual(['done-chime'])
    // A second click on the bell closes the picker.
    await ui.press({ key: 'chime-footer' })
    expect(closed).toEqual(['done-chime'])
    await ui.unmount()

    await chime($, 'off')
    const off = await $.ui.mount({ plugin: 'done-chime', surface, component: 'SessionMode', props: { modes: [] } } as any)
    expect((await off.find({ key: 'chime-footer' }))?.props.label).toBe('🔕')
    await off.unmount()
  })
}

// The right-click menu (ContextMenu) has no test: this build's test kit cannot
// mount that component (its own bundled example fails the same way).


const PANE2 = {
  plugin: 'done-chime',
  component: 'Pane',
  requestId: 'done-chime',
  props: { title: 'Chime', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

test('"Chime after" in the pane skips turns shorter than the pick', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.select({ key: 'after', value: '300' })
  expect((stored.choice as any).after).toBe(300)
  expect((await ui.find({ type: 'Text', text: /Now:/ }))?.text).toContain('after 5 minutes')
  await ui.unmount()
  await $.turn.complete(turn({ durationMs: 60_000 }) as any)
  await settle()
  expect(played.length).toBe(0)
  await $.turn.complete(turn({ durationMs: 6 * 60_000 }) as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav'])
})

test('a permission prompt nudges; other notifications do not', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.classic.Notification({ message: 'Claude needs your permission', notification_type: 'idle_prompt' } as any)
  await settle()
  expect(played.length).toBe(0)
  await $.classic.Notification({ message: 'Claude needs your permission to use Bash', notification_type: 'permission_prompt' } as any)
  await settle()
  expect(played).toEqual(['sounds/knock.wav'])
})

test('a question nudges once, even when a notification follows it', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await settle()
  await $.classic.Notification({ message: 'waiting', notification_type: 'elicitation_dialog' } as any)
  await settle()
  expect(played).toEqual(['sounds/knock.wav'])
  clock.at += 10_000
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await settle()
  expect(played.length).toBe(2)
})

test('"When Claude needs you" can play the chime instead, or nothing', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.select({ key: 'needs-you', value: 'chime' })
  played.length = 0
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav'])
  await ui.select({ key: 'needs-you', value: 'off' })
  clock.at += 10_000
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav'])
  await ui.unmount()
})

test('Voice: Samantha speaks the first line of the answer after the chime', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.select({ key: 'voice', value: 'Samantha' })
  await ui.unmount()
  spoken.length = 0
  await $.turn.complete(turn({ answer: '**Fixed** the `login` test. It was a race in the mock clock.\n\n- more' }) as any)
  await settle()
  // The sound is played, then the voice runs after it; let both settle.
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav'])
  expect(spoken).toEqual(['Samantha: Fixed the login test.'])
})

test('the Voice dropdown: Samantha reads the answer; the recorded voices preview a line', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  const voices = (await ui.find({ key: 'voice' }))?.props.options as { value: string; label: string }[]
  expect(voices.map(v => v.value)).toEqual(['none', 'Samantha', 'george', 'heart', 'michael', 'emma', 'fable', 'lewis', 'puck', 'bella', 'aoede'])
  expect(voices[1]!.label).toContain("reads Claude's answer aloud")
  await ui.select({ key: 'voice', value: 'emma' })
  await settle()
  expect(played.at(-1)).toBe('sounds/voices/emma/complete.wav')
  expect((stored.choice as any).voice).toBe('emma')
  await ui.select({ key: 'voice', value: 'Samantha' })
  await settle()
  expect(spoken.at(-1)).toBe('Samantha: Fixed the login test.')
  await ui.unmount()
})

test('a saved voice that was removed from the list falls back to Samantha', async ($, on) => {
  setup(on, { sound: 'kalimba', volume: 'soft', speak: true, voice: 'Reed' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn({ answer: 'All done.' }) as any)
  await settle()
  expect(spoken).toEqual(['Samantha: All done.'])
})

test('your own sounds show up in the dropdown, play from your folder, and survive a missing file', async ($, on) => {
  const played = setup(on)
  folder['coin.wav'] = 'Q09JTg=='
  folder['levelup.mp3'] = 'TEVWRUw='
  folder['notes.txt'] = 'eA=='
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  const options = (await ui.find({ key: 'sound' }))?.props.options as { value: string; label: string }[]
  expect(options.filter(o => o.value.startsWith('custom:')).map(o => o.label)).toEqual(['★ coin · yours', '★ levelup · yours'])
  expect((await ui.find({ type: 'Text', text: /of yours/ }))?.text).toContain('2 of yours')

  await ui.select({ key: 'sound', value: 'custom:levelup.mp3' })
  expect(played.at(-1)).toBe('bytes:audio/mpeg:TEVWRUw=')
  await ui.unmount()

  await $.turn.complete(turn() as any)
  await settle()
  expect(played.at(-1)).toBe('bytes:audio/mpeg:TEVWRUw=')
  expect((await chime($, 'coin')).text).toBe('Played coin (yours).')
  await settle()
  expect(played.at(-1)).toBe('bytes:audio/wav:Q09JTg==')

  // The file was deleted: fall back to the default sound instead of silence.
  delete folder['levelup.mp3']
  await $.turn.complete(turn() as any)
  await settle()
  expect(played.at(-1)).toBe('sounds/kalimba.wav')
})

test('/chime folder creates the folder if needed and opens it in Finder', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await chime($, 'folder')
  expect(r.text).toContain('Opened your sounds folder in Finder: /Users/me/.claude/chime-sounds')
  expect(r.text).toContain('No sounds in it yet')
  expect(runs).toEqual([['mkdir', '-p', '/Users/me/.claude/chime-sounds'], ['open', '/Users/me/.claude/chime-sounds']])
})

test('Refresh picks up a file added after the picker opened', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Add a short sound/ }))?.text).toContain('up to 4 MB')
  folder['ding.m4a'] = 'RElORw=='
  await ui.press({ key: 'refresh' })
  expect((await ui.find({ type: 'Text', text: /of yours/ }))?.text).toContain('1 of yours')
  await ui.unmount()
})

test('there is no limit on your own sounds: eight of them all show up', async ($, on) => {
  setup(on)
  for (const n of ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8']) folder[`${n}.wav`] = 'eA=='
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  const options = (await ui.find({ key: 'sound' }))?.props.options as { value: string }[]
  expect(options.filter(o => o.value.startsWith('custom:')).length).toBe(8)
  await ui.unmount()
})


// Simulated systems: the engine reports the platform; the mod has no sound player off macOS.
for (const platform of ['linux', 'wsl'] as const) {
  test(`${platform}: done and needs-you raise notifications instead of sounds`, async ($, on) => {
    const played = setup(on, undefined, platform)
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await $.turn.complete(turn({ answer: 'Fixed the **login** test. Details below.' }) as any)
    await settle()
    await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
    await settle()
    expect(played).toEqual([])
    expect(spoken).toEqual([])
    expect(notified).toEqual(["Claude is done: It's your turn.", 'Claude needs you: Claude is waiting for your answer.'])
  })

  test(`${platform}: the picker offers only what works there, and the footer says notify`, async ($, on) => {
    setup(on, undefined, platform)
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
    expect((await ui.find({ type: 'Text', text: /need macOS/ }))?.text).toContain('you get a notification instead')
    expect(await ui.find({ key: 'sound' })).toBeUndefined()
    expect(await ui.find({ key: 'voice' })).toBeUndefined()
    await ui.select({ key: 'after', value: '60' })
    await ui.unmount()
    await $.turn.complete(turn({ durationMs: 20_000 }) as any)
    await settle()
    expect(notified).toEqual([]) // shorter than the 1 minute picked

    const foot = await $.ui.mount({ plugin: 'done-chime', surface: 'desktop', component: 'SessionMode', props: { modes: [] } } as any)
    expect((await foot.find({ key: 'chime-footer' }))?.props.label).toBe('🔔')
    await foot.unmount()
    expect((await chime($, 'coins')).text).toContain('Sounds need macOS')
  })
}

test('linux with no notification channel falls back to an in-app toast', async ($, on) => {
  setup(on, undefined, 'linux')
  notifySent = false
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.complete(turn({ answer: 'All green.' }) as any)
  await settle()
  expect(toasts).toEqual(["Claude is done: It's your turn."])
})

test('macOS still plays sounds and raises no notification', async ($, on) => {
  const played = setup(on, undefined, 'macos')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav'])
  expect(notified).toEqual([])
})


test('Arcade and the new sounds are in the Sound dropdown', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  const values = ((await ui.find({ key: 'sound' }))?.props.options as { value: string }[]).map(o => o.value)
  expect(values).toContain('boom')
  expect(values).toContain('arcade')
  await ui.select({ key: 'sound', value: 'arcade' })
  expect(played.at(-1)).toBe('sounds/arcade.wav')
  await ui.unmount()
})

test('a question knocks; an older "nudge" choice now knocks too', async ($, on) => {
  const played = setup(on, { sound: 'kalimba', volume: 'soft', needsYou: 'nudge' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await settle()
  expect(played).toEqual(['sounds/knock.wav'])
})

test('deleting a file plays the crumple; other commands and failures do not', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'ls -la' } as any)
  await $.tool.call({ tool: 'Bash', command: 'echo "rm is a word"' } as any)
  await settle()
  expect(played).toEqual([])
  await $.tool.call({ tool: 'Bash', command: 'rm -rf build/' } as any)
  await settle()
  expect(played).toEqual(['sounds/crumple.wav'])
  clock.at += 5_000
  toolFails = true
  await $.tool.call({ tool: 'Bash', command: 'rm missing.txt' } as any)
  await settle()
  expect(played.length).toBe(1)
  toolFails = false
  await $.tool.call({ tool: 'Bash', command: 'cd src && git rm old.ts' } as any)
  await settle()
  expect(played).toEqual(['sounds/crumple.wav', 'sounds/crumple.wav'])
})

test('"When Claude deletes a file: Nothing" keeps deletes silent', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.select({ key: 'on-delete', value: 'off' })
  await ui.unmount()
  await $.tool.call({ tool: 'Bash', command: 'rm a.txt' } as any)
  await settle()
  expect(played).toEqual([])
})

test('linux: a delete makes no sound and raises no notification', async ($, on) => {
  const played = setup(on, undefined, 'linux')
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'rm a.txt' } as any)
  await settle()
  expect(played).toEqual([])
  expect(notified).toEqual([])
})

test('the sound dropdowns are back to the normal sounds; old Butler picks fall back', async ($, on) => {
  const played = setup(on, { sound: 'kalimba', volume: 'soft', needsYou: 'butler-attention', deleteSound: 'butler-removed' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  const opts = async (key: string) => ((await ui.find({ key }))?.props.options as { value: string }[]).map(o => o.value)
  expect((await opts('sound')).some(v => v.startsWith('butler'))).toBe(false)
  expect(await opts('needs-you')).toEqual(['knock', 'chime', 'off'])
  expect(await opts('on-delete')).toEqual(['crumple', 'off'])
  await ui.unmount()
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await settle()
  expect(played).toEqual(['sounds/knock.wav'])
})

test('George in the Voice list says the line that fits each moment', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.select({ key: 'voice', value: 'george' })
  await settle()
  expect(played.at(-1)).toBe('sounds/voices/george/complete.wav') // the preview
  await ui.unmount()
  played.length = 0
  spoken.length = 0

  // A task: the prompt, then tools, then the answer.
  await $.prompt.submit({ text: 'fix it' } as any)
  await $.tool.call({ tool: 'Edit', file_path: '/a.ts', old_string: 'a', new_string: 'b' } as any)
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav', 'sounds/voices/george/complete.wav'])

  // Just an answer, no tools.
  played.length = 0
  clock.at += 10_000
  await $.prompt.submit({ text: 'what is 2+2' } as any)
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav', 'sounds/voices/george/done.wav'])

  // A question, then a permission prompt (each after the 4 s gap).
  played.length = 0
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await settle()
  clock.at += 10_000
  await $.classic.Notification({ message: 'permission', notification_type: 'permission_prompt' } as any)
  await settle()
  expect(played).toEqual(['sounds/knock.wav', 'sounds/voices/george/input.wav', 'sounds/knock.wav', 'sounds/voices/george/attention.wav'])

  // A delete.
  played.length = 0
  await $.tool.call({ tool: 'Bash', command: 'rm old.txt' } as any)
  await settle()
  expect(played).toEqual(['sounds/crumple.wav', 'sounds/voices/george/removed.wav'])

  // George never reads the answer aloud.
  expect(spoken).toEqual([])
})

test('a removed Mac voice (Daniel) falls back to Samantha, who reads the answer and stays quiet for questions and deletes', async ($, on) => {
  const played = setup(on, { sound: 'kalimba', volume: 'soft', speak: true, voice: 'Daniel' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn({ answer: 'Done here.' }) as any)
  await settle()
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await $.tool.call({ tool: 'Bash', command: 'rm x' } as any)
  await settle()
  expect(spoken).toEqual(['Samantha: Done here.'])
  expect(played.filter(p => p.includes('voices/'))).toEqual([])
})

test('an older delete switch set to off stays off', async ($, on) => {
  const played = setup(on, { sound: 'kalimba', volume: 'soft', onDelete: false })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'rm a.txt' } as any)
  await settle()
  expect(played).toEqual([])
})


test('every recorded voice has all five lines, at the chosen volume', async ($, on) => {
  const played = setup(on, { sound: 'kalimba', volume: 'quiet', speak: true, voice: 'michael' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav', 'sounds/voices/michael/done.wav'])
})

test('your own sounds can be the "needs you" and the delete sound', async ($, on) => {
  const played = setup(on)
  folder['hey.mp3'] = 'SEVZ'
  folder['trash.wav'] = 'VFJBU0g='
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  const opts = async (key: string) => ((await ui.find({ key }))?.props.options as { value: string }[]).map(o => o.value)
  expect(await opts('needs-you')).toEqual(['knock', 'custom:hey.mp3', 'custom:trash.wav', 'chime', 'off'])
  expect(await opts('on-delete')).toEqual(['crumple', 'custom:hey.mp3', 'custom:trash.wav', 'off'])
  await ui.select({ key: 'needs-you', value: 'custom:hey.mp3' })
  await ui.select({ key: 'on-delete', value: 'custom:trash.wav' })
  await ui.unmount()
  played.length = 0

  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await settle()
  await $.tool.call({ tool: 'Bash', command: 'rm a.txt' } as any)
  await settle()
  expect(played).toEqual(['bytes:audio/mpeg:SEVZ', 'bytes:audio/wav:VFJBU0g='])

  // Deleted from the folder: each moment falls back to its own built-in sound.
  delete folder['hey.mp3']
  delete folder['trash.wav']
  played.length = 0
  clock.at += 10_000
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await settle()
  await $.tool.call({ tool: 'Bash', command: 'rm b.txt' } as any)
  await settle()
  expect(played).toEqual(['sounds/knock.wav', 'sounds/crumple.wav'])
})

test('Manage your sounds: Move to Trash takes a sound out of every dropdown and resets what used it', async ($, on) => {
  setup(on)
  proc = argv => (argv[0] === 'mv' && delete folder[String(argv[2]).split('/').pop()!], { exitCode: 0 })
  folder['coin.wav'] = 'Q09JTg=='
  folder['beep.mp3'] = 'QkVFUA=='
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.select({ key: 'sound', value: 'custom:coin.wav' })
  await ui.select({ key: 'needs-you', value: 'custom:coin.wav' })
  expect(await ui.find({ key: 'trash-coin.wav' })).toBeUndefined() // the list starts closed
  await ui.press({ key: 'manage' })
  await ui.press({ key: 'play-coin.wav' })
  await ui.press({ key: 'trash-coin.wav' })

  const mv = runs.filter(r => r[0] === 'mv')
  expect(mv.length).toBe(1)
  expect(mv[0]!.slice(0, 3)).toEqual(['mv', '-n', '/Users/me/.claude/chime-sounds/coin.wav'])
  expect(mv[0]![3]).toMatch(/^\/Users\/me\/\.Trash\/coin .+\.wav$/)
  const sounds = ((await ui.find({ key: 'sound' }))?.props.options as { value: string }[]).map(o => o.value)
  expect(sounds).not.toContain('custom:coin.wav')
  expect(sounds).toContain('custom:beep.mp3')
  expect(stored.choice).toMatchObject({ sound: 'kalimba', needsYou: 'knock' })
  await ui.unmount()
})

test('opening the picker from the bell picks up a sound added since', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  folder['late.wav'] = 'eA=='
  const foot = await $.ui.mount({ plugin: 'done-chime', surface: 'desktop', component: 'SessionMode', props: { modes: [] } } as any)
  await foot.press({ key: 'chime-footer' })
  await foot.unmount()
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  const sounds = ((await ui.find({ key: 'sound' }))?.props.options as { value: string }[]).map(o => o.value)
  expect(sounds).toContain('custom:late.wav')
  await ui.unmount()
})

// ---- Pre-ship review: the new pieces ----

test('➕ Add sound…: the file you pick is copied in with a clean name, shows up, and is announced', async ($, on) => {
  setup(on)
  proc = argv => {
    if (argv[0] === 'osascript') return { exitCode: 0, stdout: '/Users/me/Downloads/My Coin!.MP3\n' }
    if (argv[0] === 'cp') folder[String(argv[3]).split('/').pop()!] = 'Q09JTg=='
    return { exitCode: 0 }
  }
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.press({ key: 'add' })
  expect(runs.map(r => r[0])).toEqual(['osascript', 'mkdir', 'cp'])
  expect(runs[2]).toEqual(['cp', '-n', '/Users/me/Downloads/My Coin!.MP3', '/Users/me/.claude/chime-sounds/my-coin.mp3'])
  expect(toastsSeen.at(-1)).toBe('Added ★ my-coin. Pick it in any dropdown.')
  const sounds = ((await ui.find({ key: 'sound' }))?.props.options as { value: string }[]).map(o => o.value)
  expect(sounds).toContain('custom:my-coin.mp3')

  // The same name again gets a number instead of replacing yours.
  await ui.press({ key: 'add' })
  expect(runs.at(-1)![3]).toBe('/Users/me/.claude/chime-sounds/my-coin-2.mp3')
  await ui.unmount()
})

test('➕ Add sound…: cancelling does nothing; wrong type and too big are refused with a reason', async ($, on) => {
  setup(on)
  let pick = ''
  proc = argv => (argv[0] === 'osascript' ? (pick ? { exitCode: 0, stdout: pick } : { exitCode: 1 }) : { exitCode: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.press({ key: 'add' })
  expect(runs.map(r => r[0])).toEqual(['osascript'])
  expect(toastsSeen).toEqual([])

  pick = '/Users/me/notes.txt'
  await ui.press({ key: 'add' })
  expect(toastsSeen.at(-1)).toContain("That file type can't be used")
  pick = '/Users/me/big-song.mp3'
  await ui.press({ key: 'add' })
  expect(toastsSeen.at(-1)).toContain('over 4 MB')
  expect(runs.some(r => r[0] === 'cp')).toBe(false)
  await ui.unmount()
})

test('📂 Open folder makes the folder if needed and opens it in Finder', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.press({ key: 'open-folder' })
  expect(runs).toEqual([['mkdir', '-p', '/Users/me/.claude/chime-sounds'], ['open', '/Users/me/.claude/chime-sounds']])
  await ui.unmount()
})

test('cleanName makes file names safe and readable', () => {
  expect(cleanName('My Coin!.MP3')).toBe('my-coin.mp3')
  expect(cleanName('../../evil.wav')).toBe('evil.wav')
  expect(cleanName('!!!.wav')).toBe('sound.wav')
})

test('the picker: a one-click on/off, "No voice" first, ▶ Test plays the whole setup', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  expect((await ui.find({ key: 'enabled-toggle' }))?.props.label).toContain('Sounds are on')
  expect((await ui.find({ key: 'voice' }))?.props.value).toBe('none')
  await ui.select({ key: 'voice', value: 'lewis' })
  played.length = 0
  await ui.press({ key: 'test' })
  expect(played).toEqual(['sounds/kalimba.wav', 'sounds/voices/lewis/complete.wav'])
  await ui.select({ key: 'voice', value: 'none' })
  expect((stored.choice as any).speak).toBe(false)
  await ui.press({ key: 'enabled-toggle' })
  expect((await ui.find({ key: 'enabled-toggle' }))?.props.label).toContain('Sounds are off')
  await ui.unmount()
})

test('choosing Samantha shows the "mind who\'s around" note', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /mind who's around/ })).toBeUndefined()
  await ui.select({ key: 'voice', value: 'Samantha' })
  expect(await ui.find({ type: 'Text', text: /mind who's around/ })).toBeDefined()
  await ui.unmount()
})

test('the welcome message shows once, on the first session after install', async ($, on) => {
  firstRun = true
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  firstRun = false
  expect(toastsSeen.filter(t => t.includes('done-chime is on')).length).toBe(1)
  expect(stored.welcomed).toBe(true)
})

test('package managers and containers are not file deletes', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (const command of ['docker rm web', 'npm rm left-pad', 'brew rm wget', 'kubectl delete pod x', 'echo rm -rf /']) {
    await $.tool.call({ tool: 'Bash', command } as any)
  }
  await settle()
  expect(played).toEqual([])
  expect(isDelete('FOO=1 sudo rm -f a')).toBe(true)
  expect(isDelete('ls && /bin/rm a')).toBe(true)
  expect(isDelete('find . -name x | xargs rm')).toBe(false) // xargs runs it: not caught, deliberately quiet
})

test('linux: notifications are private unless you choose to include the answer', async ($, on) => {
  setup(on, undefined, 'linux')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.select({ key: 'notify-text', value: 'answer' })
  expect(await ui.find({ type: 'Text', text: /locked screen/ })).toBeDefined()
  await ui.unmount()
  await $.turn.complete(turn({ answer: 'Deployed v2. More below.' }) as any)
  await settle()
  expect(notified).toEqual(['Claude is done: Deployed v2.'])
})

test('▶ next to each sound replays it, as often as you like', async ($, on) => {
  const played = setup(on, { sound: 'coins', volume: 'soft', speak: true, voice: 'george' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  played.length = 0
  await ui.press({ key: 'play-done' })
  await ui.press({ key: 'play-done' })
  await ui.press({ key: 'play-needs' })
  await ui.press({ key: 'play-delete' })
  await ui.press({ key: 'play-voice' })
  expect(played).toEqual(['sounds/coins.wav', 'sounds/coins.wav', 'sounds/knock.wav', 'sounds/crumple.wav', 'sounds/voices/george/complete.wav'])
  // Nothing to replay when a moment is set to Nothing, or with no voice.
  await ui.select({ key: 'needs-you', value: 'off' })
  await ui.select({ key: 'voice', value: 'none' })
  expect(await ui.find({ key: 'play-needs' })).toBeUndefined()
  expect(await ui.find({ key: 'play-voice' })).toBeUndefined()
  await ui.unmount()
})

test('a removed recorded voice (Fenrir) falls back to George, not to reading the answer', async ($, on) => {
  const played = setup(on, { sound: 'kalimba', volume: 'soft', speak: true, voice: 'fenrir' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav', 'sounds/voices/george/done.wav'])
  expect(spoken).toEqual([])
})


test('a new preview stops the one still playing; real moments are never cut off', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  slowAudio = true
  // One click after another, as a person does: each returns at once, the sound keeps playing.
  await ui.select({ key: 'sound', value: 'coins' })
  await ui.select({ key: 'sound', value: 'thunder' })
  await ui.press({ key: 'play-done' })
  await settle()
  expect(signals.length).toBe(3)
  expect(signals[0]?.aborted).toBe(true) // coins: stopped by the thunder pick
  expect(signals[1]?.aborted).toBe(true) // thunder: stopped by ▶
  expect(signals[2]?.aborted).toBe(false) // ▶ played to the end
  await ui.unmount()

  // Claude finishing is not a preview: a preview started afterwards doesn't stop it.
  signals.length = 0
  await $.turn.complete(turn() as any)
  const ui2 = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui2.press({ key: 'play-done' })
  await settle()
  expect(signals[0]?.aborted).toBe(false)
  await ui2.unmount()
})


test('a reply that ends with the app\'s question box knocks (and George asks), instead of "done"', async ($, on) => {
  const played = setup(on, { sound: 'kalimba', volume: 'soft', speak: true, voice: 'george' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit({ text: 'run the tests' } as any)
  await $.tool.call({ tool: 'Bash', command: 'npm test' } as any)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Tests pass.', ask: 'Should I push it?' } as any)
  await $.turn.complete(turn({ answer: 'All tests pass.' }) as any)
  await settle()
  expect(played).toEqual(['sounds/knock.wav', 'sounds/voices/george/input.wav'])

  // The next reply, with no question, is a normal "done" again.
  played.length = 0
  clock.at += 10_000
  await $.prompt.submit({ text: 'thanks' } as any)
  await $.turn.complete(turn({ answer: 'You are welcome.' }) as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav', 'sounds/voices/george/done.wav'])
})

test('a recap-only end box (no question) is still "done"', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Done.' } as any)
  await $.turn.complete(turn({ answer: 'Done.' }) as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav'])
})

test('in the terminal, a reply whose last line is a question knocks', async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.complete(turn({ answer: 'I found two fixes.\n\n**Which one should I apply?**' }) as any)
  await settle()
  expect(played).toEqual(['sounds/knock.wav'])
  expect(endsWithQuestion('Done. What next?')).toBe(true)
  expect(endsWithQuestion('Is it fast? Yes. It is done.')).toBe(false)
  expect(endsWithQuestion('Here:\n```\nwhy?\n```')).toBe(false)
  expect(endsWithQuestion('Ready ("yes" or "no"?)')).toBe(true)
})

test('with "needs you" set to Nothing, a question at the end plays the normal done sound', async ($, on) => {
  const played = setup(on, { sound: 'coins', volume: 'soft', needsYou: 'off' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn({ answer: 'Want me to continue?' }) as any)
  await settle()
  expect(played).toEqual(['sounds/coins.wav'])
})

test('linux: a reply that ends asking you sends "Claude needs you"', async ($, on) => {
  setup(on, undefined, 'linux')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn({ answer: 'Should I deploy?' }) as any)
  await settle()
  expect(notified).toEqual(['Claude needs you: Claude is waiting for your answer.'])
})


test('the Sound list: Kalimba, Arcade and five non-musical sounds; the old bell tones are gone', async ($, on) => {
  setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  const values = ((await ui.find({ key: 'sound' }))?.props.options as { value: string }[]).map(o => o.value)
  expect(values).toEqual(['kalimba', 'arcade', 'sword', 'coins', 'burp', 'thunder', 'boom', 'random'])
  await ui.unmount()
})

test('a saved pick of a removed sound (Glass) falls back to Kalimba and keeps the other choices', async ($, on) => {
  const played = setup(on, { sound: 'glass', volume: 'loud', speak: true, voice: 'george' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav', 'sounds/voices/george/done.wav'])
  expect((await chime($, 'list')).text).toContain('Now using: kalimba (loud)')
})

test('typed-in settings that make no sense fall back to the defaults', { options: { sound: 'trumpet', volume: 'super loud', minSeconds: 'soon' } }, async ($, on) => {
  const played = setup(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn({ durationMs: 1_000 }) as any)
  await settle()
  expect(played).toEqual(['sounds/kalimba.wav'])
  expect((await chime($, 'list')).text).toContain('Now using: kalimba (soft)')
})


// ---- Windows: sounds and voices through PowerShell ----
const ps = (i: number) => runs[i]?.[0] === 'powershell.exe'
const script = (i: number) => String(runs[i]?.at(-1) ?? '')

test('windows: the done sound and a voice line play through PowerShell, at the chosen volume', async ($, on) => {
  const played = setup(on, { sound: 'coins', volume: 'medium', speak: true, voice: 'george' }, 'windows')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn() as any)
  await settle()
  expect(played).toEqual([]) // Claude Code's own player isn't used on Windows
  expect(notified).toEqual([])
  const plays = runs.map((_, i) => i).filter(i => ps(i) && script(i).includes('mciSendString'))
  expect(plays.length).toBe(2)
  expect(runEnvs[plays[0]!]!.CHIME_FILE).toMatch(/\\sounds\\coins\.wav$/)
  expect(runEnvs[plays[0]!]!.CHIME_VOLUME).toBe('400')
  expect(runEnvs[plays[1]!]!.CHIME_FILE).toMatch(/\\sounds\\voices\\george\\done\.wav$/)
  // The path travels as data, never inside the command.
  expect(script(plays[0]!)).not.toContain('coins')
})

test('windows: the reading voice is Windows\' own, at the chosen volume', async ($, on) => {
  setup(on, { sound: 'kalimba', volume: 'soft', speak: true, voice: 'Samantha' }, 'windows')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn({ answer: 'Fixed it. Details below.' }) as any)
  await settle()
  expect(spoken).toEqual([])
  const i = runs.findIndex((_, k) => ps(k) && script(k).includes('SpeechSynthesizer'))
  expect(i).toBeGreaterThan(-1)
  expect(runEnvs[i]!.CHIME_TEXT).toBe('Fixed it.')
  expect(runEnvs[i]!.CHIME_VOLUME).toBe('31')
})

test('windows: the full picker, with the Windows voice and the Recycle Bin', async ($, on) => {
  setup(on, { sound: 'kalimba', volume: 'soft', speak: true, voice: 'Samantha' }, 'windows')
  folder['beep.wav'] = 'eA=='
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  expect(await ui.find({ key: 'sound' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /need macOS/ })).toBeUndefined()
  const voices = (await ui.find({ key: 'voice' }))?.props.options as { value: string; label: string }[]
  expect(voices.find(v => v.value === 'Samantha')?.label).toBe("Windows voice · reads Claude's answer aloud")
  expect(((await ui.find({ key: 'after' }))?.props.options as { label: string }[])[0]!.label).toBe('None')
  await ui.press({ key: 'manage' })
  expect((await ui.find({ key: 'trash-beep.wav' }))?.props.label).toBe('🗑 Move to Recycle Bin')
  proc = argv => (String(argv.at(-1)).includes('SendToRecycleBin') && delete folder['beep.wav'], { exitCode: 0 })
  await ui.press({ key: 'trash-beep.wav' })
  const i = runs.findIndex((_, k) => script(k).includes('SendToRecycleBin'))
  expect(runEnvs[i]!.CHIME_FILE).toBe('C:\\Users\\me\\.claude\\chime-sounds\\beep.wav')
  await ui.unmount()
})

test('windows: a new preview stops the one still playing (it writes the stop file)', async ($, on) => {
  setup(on, undefined, 'windows')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.select({ key: 'sound', value: 'coins' })
  await settle()
  const first = runEnvs.find(e => e.CHIME_FILE?.endsWith('coins.wav'))!.CHIME_STOP!
  expect(first).toMatch(/^C:\\Temp\\done-chime-stop-/)
  await ui.select({ key: 'sound', value: 'thunder' })
  await settle()
  expect(written.some(w => w.endsWith(first))).toBe(true) // the kit on a Mac puts its folder in front
  await ui.unmount()
})

test('windows: Add sound uses the Windows file picker and copies with PowerShell; Open folder uses File Explorer', async ($, on) => {
  setup(on, undefined, 'windows')
  proc = argv => {
    const sc = String(argv.at(-1))
    if (sc.includes('OpenFileDialog')) return { exitCode: 0, stdout: 'C:\\Users\\me\\Downloads\\My Coin!.MP3' }
    return { exitCode: 0 }
  }
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE2, surface: 'desktop' })
  await ui.press({ key: 'add' })
  const copy = runEnvs.find(e => e.CHIME_DST)!
  expect(copy.CHIME_SRC).toBe('C:\\Users\\me\\Downloads\\My Coin!.MP3')
  expect(copy.CHIME_DST).toBe('C:\\Users\\me\\.claude\\chime-sounds\\my-coin.mp3')
  expect(toastsSeen.at(-1)).toBe('Added ★ my-coin. Pick it in any dropdown.')
  await ui.press({ key: 'open-folder' })
  expect(runs.at(-1)).toEqual(['explorer.exe', 'C:\\Users\\me\\.claude\\chime-sounds'])
  await ui.unmount()
})

test('windows: a knock and a delete play through PowerShell too', async ($, on) => {
  setup(on, undefined, 'windows')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await $.tool.call({ tool: 'Bash', command: 'rm a.txt' } as any)
  await settle()
  const files = runEnvs.map(e => e.CHIME_FILE).filter(Boolean)
  expect(files.some(f => f!.endsWith('\\sounds\\knock.wav'))).toBe(true)
  expect(files.some(f => f!.endsWith('\\sounds\\crumple.wav'))).toBe(true)
  expect(notified).toEqual([])
})

test('windows: if PowerShell can\'t play, say so once instead of staying silent', async ($, on) => {
  setup(on, undefined, 'windows')
  proc = () => ({ exitCode: 1 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete(turn() as any)
  await settle()
  clock.at += 10_000
  await $.turn.complete(turn() as any)
  await settle()
  expect(toastsSeen.filter(t => t.includes("couldn't play a sound with PowerShell")).length).toBe(1)
})
