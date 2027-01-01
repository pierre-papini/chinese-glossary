// What makes this edition of the app different from the other one. Two editions share
// all the code: this one, built around your own flashcards, and a general one
// built around the HSK words, with its own version of this file.
//
// The editions also swap two whole files: sync.js (accounts) and door.js (what opens
// before the app: a login here, "Where do you want to start?" there).
export const EDITION = {
  name: "Chinese Glossary",
  keys: "glossary-", // start of every name in this device's storage
  app: "chinese-glossary", // written into backup files: the other edition refuses them
  own: true, // the words are your own flashcards, in the order you added them
  levels: null, // or the HSK levels it has, e.g. [1, 2, 3]
  flags: true, // "Something's wrong with this rating"
  hue: null, // the app's own colour, or null = the colour of today's first new character
  defaults: {}, // settings that start differently
  pages: {}, // extra pages: { "#/about": () => import("./about.js") }
  settingsFooter: '<footer class="credit">Made by Pierre and Claude</footer>',
  text: {
    count: (n) => `<b>${n}</b> words and phrases. Which one?`,
    missing: "Either it's not in your flashcards yet, or it's hiding under another spelling.",
    newChars: "Most used in your flashcards first.",
    allLearned: "You've learned every character in your glossary. Add more flashcards!",
    allChars: "most used first",
    newWords: "the latest you added first",
    backup: "It contains no password.",
  },
};
