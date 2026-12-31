// HSK levels: official Chinese exam levels, from src/vendor/hsk.tsv via src/build_hsk.py.
// Two versions (Settings): classic 1–6, which the HSK Standard Course follows, and
// new (2021), where 7 stands for the 7–9 band. A word in neither has no level: 0.
import { setting } from "./settings.js";
import { EDITION } from "./edition.js";

export const levels = () => EDITION.levels ?? (setting("hsk") === "new" ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6]);
export const levelOf = (e) => e.hsk?.[setting("hsk")] ?? 0;
export const levelName = (n) => (n === 0 ? "Not in HSK" : `HSK ${n === 7 ? "7–9" : n}`);
