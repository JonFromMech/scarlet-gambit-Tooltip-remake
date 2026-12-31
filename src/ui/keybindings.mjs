export const DEFAULT_KEYMAP = {
  play: "KeyF",
  throw: "KeyD",
  sort: "KeyS",
  c1: "Digit1",
  c2: "Digit2",
  c3: "Digit3",
  c4: "Digit4",
  c5: "Digit5",
  c6: "Digit6",
  c7: "Digit7",
  c8: "Digit8",
};

export const ALT_KEYMAP = {
  Enter: "play",
  NumpadEnter: "play",
  Backspace: "throw",
  Delete: "throw",
  Digit9: "c9",
  Numpad1: "c1",
  Numpad2: "c2",
  Numpad3: "c3",
  Numpad4: "c4",
  Numpad5: "c5",
  Numpad6: "c6",
  Numpad7: "c7",
  Numpad8: "c8",
  Numpad9: "c9",
};

export function resolveKeyAction(code) {
  for (const [action, keyCode] of Object.entries(DEFAULT_KEYMAP)) {
    if (keyCode === code) return action;
  }
  return ALT_KEYMAP[code] ?? null;
}