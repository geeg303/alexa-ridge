// Keyboard access for clickable cards that can't be <button>s (some hold buttons of their own, and a button inside a
// button isn't allowed): role, tab stop, Enter/Space, and the pressed state for screen readers.
export function pressable(fn: () => void, pressed?: boolean, label?: string) {
  return {
    role: "button",
    tabIndex: 0,
    onClick: fn,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      e.stopPropagation(); // Space would also pause the game
      fn();
    },
    ...(pressed === undefined ? {} : { "aria-pressed": pressed }),
    ...(label ? { "aria-label": label } : {}),
  } as const;
}
