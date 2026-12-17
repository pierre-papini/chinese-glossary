// Thin wrapper around Hanzi Writer (vendor/hanzi-writer.min.js, loaded as a
// classic script, so it's the global HanziWriter).
import { strokeData } from "./chardata.js";

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function boxSize() {
  return Math.min(320, Math.floor(window.innerWidth - 48), Math.floor(window.innerHeight * 0.42));
}

// "#ddd5ca" -> "rgba(221,213,202,0.5)": a fainter outline for the copy-3-times practice.
function fade(hex, alpha) {
  const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})` : hex;
}

// Draws a 田字格 (practice grid) box into `el` and puts a writer in it.
// faint: a lighter outline (needs outline: true).
export function createWriter(el, char, { outline = true, show = true, faint = false } = {}) {
  const size = boxSize();
  el.innerHTML = "";
  el.classList.add("grid-box");
  el.style.width = el.style.height = `${size}px`;
  return HanziWriter.create(el, char, {
    width: size,
    height: size,
    padding: Math.round(size * 0.06),
    showOutline: outline,
    showCharacter: show,
    strokeColor: css("--text"),
    outlineColor: faint ? fade(css("--outline"), 0.5) : css("--outline"),
    drawingColor: css("--accent"),
    highlightColor: css("--hint"),
    radicalColor: null,
    drawingWidth: Math.max(14, Math.round(size / 14)),
    strokeAnimationSpeed: 1,
    delayBetweenStrokes: 250,
    strokeHighlightSpeed: 1.5,
    charDataLoader: (c, done) => done(strokeData(c)),
  });
}

// Draw-it-yourself test. Resolves with { mistakes, hinted } when done.
// hintAfter: misses on one stroke before the correct stroke is flashed.
export function quiz(writer, { hintAfter = 3, onStroke } = {}) {
  return new Promise((resolve) => {
    let hinted = false;
    writer.quiz({
      showHintAfterMisses: hintAfter,
      leniency: 1.1,
      highlightOnComplete: true,
      onMistake(s) {
        if (hintAfter !== false && s.mistakesOnStroke >= hintAfter) hinted = true;
        onStroke?.(s, false);
      },
      onCorrectStroke(s) { onStroke?.(s, true); },
      onComplete(summary) { resolve({ mistakes: summary.totalMistakes, hinted }); },
    });
  });
}

export const strokeCount = (char) => strokeData(char)?.strokes.length ?? 0;
