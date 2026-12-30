// Thin wrapper around Hanzi Writer (vendor/hanzi-writer.min.js, loaded as a
// classic script, so it's the global HanziWriter).
import { strokeData } from "./chardata.js";
import { leniency, secondLook } from "./settings.js";

// A CSS colour variable as #rrggbb: Hanzi Writer doesn't understand oklch().
const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
export function css(name, el = document.documentElement) {
  const value = getComputedStyle(el).getPropertyValue(name).trim();
  if (value.startsWith("#")) return value;
  pixel.fillStyle = "#000";
  pixel.fillStyle = value;
  pixel.fillRect(0, 0, 1, 1);
  return `#${[...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

export function boxSize() {
  return Math.min(320, Math.floor(window.innerWidth - 48), Math.floor(window.innerHeight * 0.42));
}

// "#ddd5ca" -> "rgba(221,213,202,0.5)": a fainter outline for the copy-3-times practice.
function fade(hex, alpha) {
  const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})` : hex;
}

// Draws a 田字格 (practice grid) box into `el` and puts a writer in it.
// faint: a lighter outline (needs outline: true). data: stroke data, if not a glossary character (radicals).
export function createWriter(el, char, { outline = true, show = true, faint = false, data = null } = {}) {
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
    drawingColor: css("--solid", el),
    highlightColor: css("--hint"),
    radicalColor: null,
    drawingWidth: Math.max(14, Math.round(size / 14)),
    strokeAnimationSpeed: 1,
    delayBetweenStrokes: 250,
    strokeHighlightSpeed: 1.5,
    charDataLoader: (c, done) => done(data ?? strokeData(c)),
  });
}

// A second look at strokes that bend sharply (乛 in 了 and 子, 𠃍 in 口…).
// Hanzi Writer compares the shape of the whole stroke and only forgives a slight
// tilt, so a 乛 written as ">" is refused even when it's clearly right. This
// accepts a refused bending stroke if it starts, turns and ends in the right
// places and each half runs roughly the right way. Points: the 1024 grid, y up.
const vec = (a, b) => [b[0] - a[0], b[1] - a[1]];
const len = (v) => Math.hypot(v[0], v[1]);
const angle = (u, v) => (Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (len(u) * len(v) || 1)))) * 180) / Math.PI;

// Index of the sharpest turn, if it turns by more than `min` degrees.
function cornerOf(pts, min = 50) {
  let best = -1, most = min;
  for (let i = 1; i < pts.length - 1; i++) {
    const back = pts[Math.max(0, i - 2)], ahead = pts[Math.min(pts.length - 1, i + 2)];
    const a = angle(vec(back, pts[i]), vec(pts[i], ahead));
    if (a > most && len(vec(back, pts[i])) > 40 && len(vec(pts[i], ahead)) > 40) { most = a; best = i; }
  }
  return best;
}

// Where a drawn line turns: the point farthest from the straight line start-end.
function farthest(pts) {
  const [a, b] = [pts[0], pts.at(-1)], d = vec(a, b), l = len(d) || 1;
  let best = 1, far = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const off = Math.abs(d[0] * (pts[i][1] - a[1]) - d[1] * (pts[i][0] - a[0])) / l;
    if (off > far) { far = off; best = i; }
  }
  return best;
}

// Start: how far from the model's start, as a share of the top part (a ">" starts higher up).
export const SECOND_LOOK = { start: 0.95, end: 190, corner: 190, top: 60, bottom: 40, turn: 45, length: [0.4, 2] };

export function strokeCheck(charData, enabled = secondLook()) {
  return (mistake) => {
    if (!enabled) return false;
    const model = charData.medians[mistake.strokeNum];
    const drawn = mistake.drawnPath?.points?.map((p) => [p.x, p.y]) ?? [];
    const k = cornerOf(model);
    if (k < 0 || drawn.length < 3) return false;
    const j = farthest(drawn);
    const L = SECOND_LOOK;
    const near = (a, b, d) => len(vec(a, b)) <= d;
    const ratio = (u, v) => len(u) / (len(v) || 1);
    const [mt, mb] = [vec(model[0], model[k]), vec(model[k], model.at(-1))];
    const [dt, db] = [vec(drawn[0], drawn[j]), vec(drawn[j], drawn.at(-1))];
    if (!near(drawn[0], model[0], Math.max(170, L.start * len(mt))) || !near(drawn.at(-1), model.at(-1), L.end) || !near(drawn[j], model[k], L.corner)) return false;
    if (angle(dt, db) < L.turn) return false; // it has to turn, like the model
    const okLength = (r) => r >= L.length[0] && r <= L.length[1];
    return angle(dt, mt) <= L.top && angle(db, mb) <= L.bottom && okLength(ratio(dt, mt)) && okLength(ratio(db, mb));
  };
}

// Draw-it-yourself test. Resolves with { mistakes, hinted } when done.
// hintAfter: misses on one stroke before the correct stroke is flashed.
// A bending stroke refused by Hanzi Writer but passed by strokeCheck counts as
// right: the quiz carries on from the next stroke.
export function quiz(writer, { hintAfter = 3, onStroke, charData } = {}) {
  const check = charData ? strokeCheck(charData) : () => false;
  return new Promise((resolve) => {
    let hinted = false;
    let earlier = 0; // mistakes before a restart
    const start = (from) => writer.quiz({
      quizStartStrokeNum: from,
      showHintAfterMisses: hintAfter,
      leniency: leniency(),
      highlightOnComplete: true,
      onMistake(s) {
        if (check(s)) {
          writer.cancelQuiz();
          onStroke?.({ ...s, mistakesOnStroke: 0 }, true);
          earlier += s.totalMistakes - s.mistakesOnStroke;
          if (s.strokesRemaining === 0) { writer.showCharacter({ duration: 200 }); resolve({ mistakes: earlier, hinted }); return; }
          start(s.strokeNum + 1);
          return;
        }
        if (hintAfter !== false && s.mistakesOnStroke >= hintAfter) hinted = true;
        onStroke?.(s, false);
      },
      onCorrectStroke(s) { onStroke?.(s, true); },
      onComplete(summary) { resolve({ mistakes: earlier + summary.totalMistakes, hinted }); },
    });
    start(0);
  });
}

export const strokeCount = (char) => strokeData(char)?.strokes.length ?? 0;
