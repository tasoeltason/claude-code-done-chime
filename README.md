# done-chime

A Claude Code mod that plays a sound when Claude finishes, so you can switch to another window and still know when it's your turn. Works on macOS and Windows (notifications on Linux). It knocks when Claude stops to ask you something, can add a voice, and lets you use your own sounds.

Everything runs on your own computer. The mod uses **no tokens**, sends nothing over the internet, and Claude doesn't know it's there.

<p align="center"><img src="docs/demo.gif" alt="The done-chime picker: choosing a sound, a voice and the volume" width="450"></p>

## Install

**First, make sure Claude Code is up to date.** done-chime needs **Claude Code 2.1.296 or later**, and older versions fail to install it. Check your version, and update if it's older:

```bash
claude --version
```

```bash
claude update
```

Then, in Claude Code in a terminal, type:

```
/plugin install done-chime --marketplace tasoeltason/claude-code-done-chime
```

Answer `y` to add the marketplace, then press Enter to install for your user. The mod starts working straight away.

From a shell instead:

```bash
claude plugin install done-chime --marketplace tasoeltason/claude-code-done-chime
```

In the Claude desktop app, where `/plugin` doesn't run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `tasoeltason/claude-code-done-chime`, then **Add plugin**.

## What it does

- **A sound when Claude is done.** Plays when Claude finishes a reply in the main conversation. Background agents, stopped turns and errors stay quiet.
- **Knock knock when Claude needs you.** When Claude asks you a question, waits on a permission prompt or opens a form, or ends its reply by asking you something (the desktop app's question box, or a last line ending in "?").
- **Crumple when Claude deletes a file.** When a delete command (`rm`, `rmdir`, `unlink`, `trash`, `shred`, `git rm`) finishes without an error.
- **A voice after the sound** (optional). **Samantha** reads the first sentence of Claude's answer, or one of nine recorded voices says a set line that fits what happened.
- **Your own sounds.** Add any short audio file with one button and use it for any moment.
- **Always in reach.** A 🔔 in the prompt footer opens and closes the settings. On desktop, right-click turns the sounds on or off.

## Getting started

After installing, you'll see a short welcome message once. Then:

1. Click **🔔** at the bottom right of the message box (or type `/chime`).
2. Pick a **Sound** and press **▶ Test**.

That's it. Everything you choose is saved for every session.

## The settings

The picker is grouped by moment:

<p align="center"><img src="docs/picker.png" alt="The done-chime picker with every section" width="400"></p>

| Section | Setting | Choices |
|---|---|---|
| *(top)* | **🔔 Sounds are on / 🔕 off** | One click turns everything on or off. **▶ Test** plays your whole setup. |
| **When Claude is done** | **Sound** | Kalimba, Arcade, Sword, Coins, Burp, Thunder, Boom, your own (★), Random |
| | **Only if Claude worked at least** | None, 30 seconds, 1, 5, 10 or 30 minutes. Quicker replies stay silent. |
| **When Claude needs you** | **Sound** | Knock knock, your own (★), Play my chime, Nothing |
| **When Claude deletes a file** | **Sound** | Crumple, your own (★), Nothing |
| **Voice after the sound** | **Voice** | No voice, **Samantha** (reads Claude's answer aloud), **George** (British butler), **Heart**, **Michael** (American), **Emma**, **Fable** (British), **Lewis** (British, roadman slang), **Puck** (American, hip-hop slang), **Bella** and **Aoede** (American divas) |
| **Your own sounds** | | **➕ Add sound…**, **📂 Open folder**, **↻ Refresh**, **▸ Manage** |
| **Volume** | **Volume** | Quiet, Soft, Medium, Loud (every sound and every recorded voice) |

### The voices

**Samantha** is your Mac's own voice. When Claude finishes, she reads the first sentence of the answer, and she stays quiet for questions and deletes. Her volume follows your Mac's volume, not the Volume setting. She reads your conversation out loud, so mind who's around.

**The other nine are recorded voices.** They never read your conversation. After each sound, they say the set line that fits the moment, at the Volume you chose:

| What happened | George, Heart, Michael, Emma, Fable | Lewis | Puck | Bella, Aoede |
|---|---|---|---|---|
| Finished a task that used tools | "Task complete." | "Job's sorted, fam." | "Task complete. No cap." | "Task complete. Slay, queen!" |
| Finished with just an answer | "All done." | "Done, innit." | "Yo, we done." | "Done. Slay." |
| Asks you a question (or ends its reply with one) | "I need your input." | "Oi, need your input, bruv." | "Ayo, I need you." | "Bestie, I need your input." |
| Waits on a permission prompt or form | "Your attention, please." | "Yo, look here, fam." | "Yo. Eyes up." | "Um, hello? Eyes on me, queen." |
| Deleted a file | "File removed." | "Binned it, bruv." | "File's gone. Deleted." | "That file? Gone. Periodt." |

## Your own sounds

### Adding one

1. Open the picker (**🔔**) and go to **Your own sounds**.
2. Press **➕ Add sound…** and choose an audio file in the window that opens.
3. It's copied in and shows up as **★ name · yours** in all three Sound lists. Pick it wherever you like.

Want to add several at once? Press **📂 Open folder**, drag your files into the Finder window that opens, then press **↻ Refresh**.

- **Supported files:** `.wav`, `.mp3`, `.m4a`, `.aiff` / `.aif`, and `.caf`
- **Size:** up to **4 MB** each. A few seconds of sound is far below that.
- **How many:** no limit
- **Names:** cleaned up when added, so "My Coin!.mp3" becomes **★ my-coin**. That's also the name for `/chime my-coin`.
- **Yours alone:** they're kept in `~/.claude/chime-sounds/`, outside the mod, so updates never touch them and they're never shared with anyone.

### Removing one

Press **▸ Manage**, listen with **▶** if you like, then press **🗑 Move to Trash**. The file goes to your Mac's Trash, so you can put it back from there. Any moment that used it goes back to its built-in sound. A sound you delete in Finder falls back the same way, never to silence.

### Making a sound from a video or a song

A good chime is 0.5 to 3 seconds long, starts right on the sound, and fades out at the end.

**With QuickTime Player** (built into macOS):

1. Open the video in QuickTime Player.
2. **Edit → Trim** (⌘T), drag the yellow handles around the moment you want, and click **Trim**.
3. **File → Export As → Audio Only…**, and save it, for example as `coin.m4a`.
4. In the picker, press **➕ Add sound…** and choose that file.

**With ffmpeg**, cutting, fading and matching the other sounds' loudness in one step:

```bash
ffmpeg -ss 1:23.40 -to 1:25.60 -i ~/Downloads/video.mp4 -vn -ac 2 -ar 44100 -af "afade=t=in:d=0.02,areverse,afade=t=in:d=0.25,areverse,loudnorm=I=-16:TP=-1.5" ~/Downloads/coin.wav
```

`-ss` and `-to` set where to cut (minutes:seconds.hundredths), the `afade` parts add a quick fade in and a short fade out, and `loudnorm` evens out the volume. Then add `coin.wav` with **➕ Add sound…**.

Clips from videos, films or games are fine for your own computer. Only share sounds you made or that have a free license.

## Troubleshooting

**"Failed to install plugin … invalid manifest file"**, or **"Unrecognized key"**: your Claude Code is too old for this mod. Run `claude update`, restart Claude Code, and install again. If it still fails, remove the marketplace (`claude plugin marketplace remove done-chime`) and install again, so Claude Code fetches the latest version.

**No 🔔 at the bottom right after installing:** start a new session, or restart the desktop app.

**No sound on Linux or WSL:** that's expected. Claude Code can't play mod sounds there, so you get a notification instead (see **Where it works**).

**No sound on Windows:** sounds play through PowerShell. If a company policy blocks PowerShell, done-chime shows a message once; please open an issue with what it says.

## Commands

| Command | What it does |
|---|---|
| `/chime` | Opens the picker |
| `/chime <name>` | Plays a sound without choosing it: `/chime coins`, `/chime knock`, `/chime crumple`, or one of yours |
| `/chime list` | Lists every sound, yours included, and what you're using now |
| `/chime folder` | Opens your sounds folder in Finder (and creates it if needed) |
| `/chime on` · `/chime off` | Turns everything on or off |

## Where it works

- **macOS:** everything, in the Claude desktop app and in Claude Code in the terminal. The 🔔 footer button shows in both; the right-click menu is desktop only.
- **Windows** (new in 1.1): everything too. Claude Code can't play mod sounds on Windows by itself, so done-chime plays them through **PowerShell**, using Windows' own media player at your chosen volume. The voice that reads Claude's answer is **Windows' own voice** in place of Samantha. **➕ Add sound…** opens the Windows file picker, **📂 Open folder** opens File Explorer, and removing a sound sends it to the **Recycle Bin**. If something doesn't play, please open an issue on this repository.
- **Linux and WSL:** no sound player there, so you get a **notification** instead: "Claude is done" and "Claude needs you". By default it just says "It's your turn." You can choose to include the first line of Claude's answer, but notifications can show on a locked screen and on other devices. The picker then shows only the settings that apply.
- **Cloud and remote sessions:** sounds play on the computer where the session runs. A session running in the cloud or over SSH plays them there, not on your computer.
- **Claude Code 2.1.296 or later** (run `claude update` first). Windows sound needs Windows PowerShell, which comes with Windows 10 and 11. Tested on 2.1.296, 2.1.330, 2.1.332 and 2.1.334. The right-click menu needs 2.1.330 or later.

## Privacy and safety

- **No network, no tokens.** Nothing leaves your computer, and Claude isn't told the mod exists.
- **What it reads:** your sounds folder (`~/.claude/chime-sounds/`), and the first sentence of Claude's answer only when you choose Samantha or opt into notification text.
- **Commands it runs**, all without a shell:
  - **On a Mac**, only when you press the matching button: **➕ Add sound…** runs `osascript` (the Mac's file picker), then `mkdir` and `cp` to copy the file you chose into your sounds folder. **📂 Open folder** and `/chime folder` run `mkdir` and `open`. **🗑 Move to Trash** runs `mv` to move that one file to your Trash.
  - **On Windows**, `powershell.exe` plays each sound and speaks the answer. It also opens the file picker, copies the chosen file, makes the sounds folder and sends a removed sound to the Recycle Bin. `explorer.exe` opens the folder. File paths and text are passed as data (environment variables), never as part of a command.
- **What it saves:** your choices, in Claude Code's storage for the mod.

## Settings without the picker

These are only the starting values, and the picker overrides them. Set them in `/config` in the terminal, or in `~/.claude/settings.json`:

```json
{ "pluginConfigs": { "done-chime": { "options": { "sound": "kalimba", "volume": "soft", "minSeconds": "0" } } } }
```

## The sounds

- **Kalimba, Thunder, Boom, Knock knock and Crumple** were synthesized from scratch for this mod. None are samples or recordings.
- **Sword, Coins and Burp** are from the [RPG Sound Pack](https://opengameart.org/content/rpg-sound-pack) by artisticdude, released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
- **The recorded voices** (George, Heart, Michael, Emma, Fable, Lewis, Puck, Bella and Aoede) were generated for this mod with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad, an open text-to-speech model released under the Apache 2.0 license, using its voices of the same names. They're synthetic voices, not recordings of real people. Kokoro's model card says it was trained on public-domain audio, permissively licensed audio, and synthetic audio from commercial text-to-speech services, without saying which voice came from which. If you hold rights in any of these voices and want one removed, open an issue and it will be taken out.
- **Samantha** is a voice that comes with macOS. The mod doesn't include it; it asks your Mac to speak.
- **Arcade** is by [Kenney](https://kenney.nl), from the *Digital SFX* pack, released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Credit isn't required, but it's given gladly.

## License

The code is under the [MIT License](LICENSE). The sound and voice files are under the terms listed in **The sounds** above.
