# Sinhala Subs

Srimal's own Premiere Pro panel for Sinhala subtitles. Built 2026-12-09 instead of paying for a commercial one.

- **Subtitles**: exports the chosen audio (whole mix or one track; selected clip, in/out or whole sequence) with Premiere's own `WAV_Mono_16bit_16kHz.epr`, sends it to Gemini through the Files API, gets timed Sinhala segments back as JSON, and edits them on a chip timeline over the waveform (drag edges to trim, drag the middle to scrub, Drag mode to move, `+` in a gap to insert, double-click for split/insert/delete, undo/redo). Output: a native caption track, or an `.srt`. Optional FM Abhaya output.
- **FM Converter**: Unicode Sinhala to FM Abhaya. The table is the MIT-licensed Pandukabhaya FM→Unicode mapping, reversed (`tools/build-fm-map.py`), and split by cheapest path (`js/fm.js`).
- **Voice**: Gemini text to speech, placed on an audio track at the playhead.

## Install

    ./install.sh          # links the extension folder to this repo (edits are live on panel reload)
    ./install.sh --copy   # copies instead

Restart Premiere, then Window → Extensions → Sinhala Subs. Add a Gemini key in Settings.

## Debug

`.debug` opens Chrome DevTools for the panel at http://localhost:8099 while it runs.

## Test

    python3 -I test/fm.test.py /path/to/pandukabhaya   # round trip through Pandukabhaya's own converter

## Not yet

Rendered animated captions (pop-in, word-by-word, typewriter) as a ProRes 4444 overlay: step two.
