// In-app navigation. Internal links push history entries with a depth, so
// "Back" / "×" knows whether there is an in-app page to return to (vs. a
// link opened directly, or the home-screen app, which has no back button).

let router = () => {};
let back = false; // Back was tapped in the app (a swipe already has its own animation)
export const tappedBack = () => { const b = back; back = false; return b; };
export const setRouter = (fn) => { router = fn; };

export function navigate(href, { replace = false } = {}) {
  if (href === location.hash) return;
  const depth = history.state?.depth ?? 0;
  if (replace) history.replaceState({ depth }, "", href);
  else history.pushState({ depth: depth + 1 }, "", href);
  router();
}

export function goBack(fallback = "#/") {
  back = true;
  if ((history.state?.depth ?? 0) > 0) history.back();
  else { history.replaceState({ depth: 0 }, "", fallback); router(); }
}
