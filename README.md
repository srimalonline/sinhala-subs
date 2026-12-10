<p align="center">
  <img src="docs/banner.png" alt="Sinhala Subs: caption styles rendered by the panel" width="100%">
</p>

<h1 align="center">Sinhala Subs</h1>

<p align="center">
  <b>Free Sinhala subtitles for Adobe Premiere Pro.</b><br>
  Transcribe with your own Gemini key, fix the timing on a chip timeline, style the captions, and put them on your sequence.
</p>

<p align="center">
  <img alt="Premiere Pro 2023+" src="https://img.shields.io/badge/Premiere%20Pro-2023%2B-9999ff">
  <img alt="macOS" src="https://img.shields.io/badge/macOS-supported-black">
  <img alt="Windows" src="https://img.shields.io/badge/Windows-supported-0078d4">
  <img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-green">
  <img alt="Free" src="https://img.shields.io/badge/price-free-brightgreen">
</p>

---

## Why this exists

Sinhala captions shouldn't cost a subscription when the speech-to-text already runs on your own API key. Sinhala Subs is a plain CEP panel: no account, no licence server, no tracking. Your key stays on your computer and goes only to Google's Gemini API.

## What it does

### 🎙️ Transcribe
- Pick the audio: the whole mix or one track.
- Pick the range: the selected clip, in to out, or the whole sequence.
- Premiere exports a small 16 kHz WAV. Gemini sends back timed Sinhala lines.
- Long lines are split at sentence and comma breaks, so no line runs past the limit you set.
- Already have subtitles? **Open .srt** loads an existing file for editing.

### 🎞️ Edit on a chip timeline
- Every line is a chip on top of the waveform.
- Drag a chip's edge to trim it. Drag its middle to scrub.
- **Drag mode** moves whole chips. **+** in a gap adds a line.
- Double-click a chip to split it, insert a line, play it or delete it.
- Zoom with the scroll wheel, pan with ⌘ + scroll (Ctrl + scroll on Windows). Undo with ⌘Z or Ctrl+Z, redo with ⇧⌘Z or Ctrl+Shift+Z.

### 👁️ Live preview inside the panel
- The panel exports a light proxy of the part you transcribed, so it shows your real edit.
- The proxy plays in the panel with the captions drawn on top in your chosen style.
- You see the exact line before anything goes on the timeline.
- Scrubbing in the panel moves Premiere's playhead, and scrubbing in Premiere moves the panel.

### 🎨 Style
- **Fonts:** Unicode Sinhala fonts (the UN- family) are listed first. FM fonts are detected and converted for you.
- **Eight presets:** Clean white, Yellow karaoke, Word pop, Sweep fill, Box highlight, Black bar, Reels centre and Typewriter. You can also save your own.
- **Karaoke:** colour, pop, sweep or box highlight on the word being spoken.
- **Animation:** fade, pop, slide, word by word or typewriter.
- **Placement:** drag the caption on the preview. Snapping helps you centre it, and any single line can have its own position.
- **Render** draws the styled captions as a transparent ProRes 4444 overlay and places it on a new top video track.

### ✍️ FM Abhaya converter
- Converts Unicode Sinhala to FM Abhaya for older templates and fonts.
- **Captions in FM Abhaya** converts on output, so the caption track already uses FM.

### 🔊 Voice
- Gemini text to speech in Sinhala, with a choice of voices and a style prompt.
- **Place at playhead** puts the audio on a track, or you can save it as a WAV.

### 📤 Output
- **Add captions to timeline** creates a native Premiere caption track.
- **Save .srt** writes a standard subtitle file.
- Or render the styled overlay, described under Style.

## Requirements

| | macOS | Windows |
|---|---|---|
| Premiere Pro | 2023 (v23) or newer | 2023 (v23) or newer |
| Gemini API key | Free from [Google AI Studio](https://aistudio.google.com/apikey) | same |
| ffmpeg (styled render and fast preview only) | `brew install ffmpeg` | `winget install ffmpeg` |

## Install

Download the zip for your system from [**Releases**](../../releases/latest):

| System | Download |
|---|---|
| 🍎 macOS | `sinhala-subs-<version>-macos.zip` |
| 🪟 Windows | `sinhala-subs-<version>-windows.zip` |

### 🍎 macOS
1. Unzip the download.
2. Open Terminal in the unzipped folder and run:
   ```bash
   ./install.sh --copy
   ```
3. Restart Premiere Pro and open **Window → Extensions → Sinhala Subs**.
4. In **Settings**, paste your Gemini key and press **Test**.

### 🪟 Windows
1. Unzip the download. Right-click, choose **Extract All**, then open the folder.
2. Double-click **`install.cmd`**. It needs no administrator rights.
3. Restart Premiere Pro and open **Window → Extensions → Sinhala Subs**.
4. In **Settings**, paste your Gemini key and press **Test**.

> Windows support is new in v0.2.0. If something does not work, please [open an issue](../../issues) with your Premiere version.

**What the installer does:** it turns on Adobe's `PlayerDebugMode`, which Premiere needs to load an unsigned panel. It then copies the panel into your user's CEP extensions folder:
- macOS: `~/Library/Application Support/Adobe/CEP/extensions/`
- Windows: `%APPDATA%\Adobe\CEP\extensions\`

> **Developing on a Mac?** Clone the repo and run `./install.sh` without `--copy`. It links the folder instead of copying it, so your edits show up the next time you reload the panel.

## Quick start

1. Select a clip on your timeline.
2. **Subtitles → Transcribe.**
3. Play the preview. Drag the chips until the timing feels right, and fix any words in the list.
4. **Style:** pick a preset, a font and a position.
5. Choose **Add captions to timeline** for editable captions, or **Render styled captions** for the animated overlay.

## Cost

The panel is free. Gemini usage is billed to your own key at Google's rates, and Google offers a free tier. Transcription uses `gemini-3.5-flash` by default; you can change the model in Settings.

## Privacy

- Your key is kept in the panel's local storage on your computer and sent only to `generativelanguage.googleapis.com`.
- Audio goes to Gemini only when you press **Transcribe**.
- Renders and proxies stay on your computer: renders go to `Movies/Sinhala Subs` on macOS or `Videos\Sinhala Subs` on Windows, and proxies go to the system temp folder.

## For developers

```
CSXS/manifest.xml     panel manifest (CEP, Premiere 23+)
index.html            panel UI
jsx/host.jsx          ExtendScript: export, captions, placing media, playhead
js/main.js            Subtitles tab: state, chip timeline, playback
js/live.js            timeline proxy and live caption preview
js/style.js           caption renderer (layout, karaoke, animation)
js/styletab.js        Style tab and ProRes 4444 overlay render
js/gemini.js          Gemini transcription and text to speech
js/fm.js              Unicode → FM Abhaya (cheapest-path split)
js/platform.js        macOS / Windows differences (paths, ffmpeg, fonts, encoder)
tools/build-fm-map.py builds js/fm-map.js from the Pandukabhaya table
test/fm.test.py       FM round-trip test
install.sh            macOS installer
install.cmd           Windows installer
```

- `.debug` opens Chrome DevTools for the panel at `http://localhost:8099`.
- Test the FM table with `python3 -I test/fm.test.py /path/to/pandukabhaya`.

## Credits

- FM mapping: [Pandukabhaya](https://github.com/akuruAI/pandukabhaya) by akuruAI (MIT), reversed for Unicode → FM.
- `CSInterface.js` by Adobe, under its own licence.

## Licence

[MIT](LICENSE). Free for anyone to use, change and share.
