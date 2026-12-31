// Movement: pages slide in and out, and the thumb of a switch glides to the
// new choice. Only decoration: the app has already changed underneath, so
// nothing waits for an animation. Off with the device's "Reduce Motion".

const still = matchMedia("(prefers-reduced-motion: reduce)");
const GLIDE = "cubic-bezier(.32, .72, 0, 1)";
const calm = () => still.matches || document.hidden || !document.body.animate;

// push: from the right, like opening a page. rise: from the bottom, like a sheet.
const FROM = { push: "translateX(100%)", rise: "translateY(100%)" };

// A picture of the page as it is now, to move while the real one changes.
function picture(el, z) {
  const copy = el.cloneNode(true);
  copy.removeAttribute("id");
  copy.classList.add("leaving");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  copy.style.zIndex = z;
  document.body.append(copy);
  copy.scrollTop = el.scrollTop;
  setTimeout(() => copy.remove(), 600); // even if the animation never ends
  return copy;
}

// Call before the page changes; then call the function it returns.
export function entering(el, how) {
  if (calm()) return () => {};
  const under = el.hidden ? null : picture(el, getComputedStyle(el).zIndex - 1);
  return () => {
    const a = el.animate([{ transform: FROM[how] }, { transform: "none" }], { duration: 420, easing: GLIDE });
    a.onfinish = a.oncancel = () => under?.remove();
  };
}

// Call just before the page closes.
export function leaving(el, how) {
  if (calm() || el.hidden) return;
  const copy = picture(el, 20);
  copy.animate([{ transform: "none" }, { transform: FROM[how] }], { duration: 340, easing: GLIDE, fill: "forwards" }).onfinish = () => copy.remove();
}

// ---------- the thumb of a switch, the tab bar ----------

const CHOSEN = '[aria-checked="true"], [aria-selected="true"], [aria-current="page"]';

// The page is often redrawn after a tap, so: remember where the thumb was,
// then find the same group again and let its thumb arrive from there.
document.addEventListener("click", (ev) => {
  const group = ev.target.closest?.(".seg, .tabbar, .switch");
  if (!group || calm()) return;
  const name = group.getAttribute("aria-label");
  const isSwitch = group.matches(".switch");
  const thumb = (g) => (isSwitch ? g?.querySelector("i") : g?.querySelector(CHOSEN));
  const before = thumb(group)?.getBoundingClientRect();
  if (!before) return;
  requestAnimationFrame(() => {
    const now = [...document.querySelectorAll(".seg, .tabbar, .switch")].find((g) => g.getAttribute("aria-label") === name && g.getClientRects().length);
    const el = thumb(now);
    const after = el?.getBoundingClientRect();
    if (!after || Math.abs(after.left - before.left) < 1 || Math.abs(after.top - before.top) > 1) return;
    el.animate([{ transform: `translateX(${before.left - after.left}px)`, width: `${before.width}px` }, { transform: "none", width: `${after.width}px` }],
      { duration: 380, easing: GLIDE, ...(isSwitch ? {} : { pseudoElement: "::before" }) });
  });
}, true);

// iPhone Safari only shows the pressed state of buttons if someone listens for touches.
document.addEventListener("touchstart", () => {}, { passive: true });
