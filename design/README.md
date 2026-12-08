# Design README

How this spec maps onto the code in this repository.

## Source of truth

- **[design.md](./design.md)** — the rules: motion, materials, colour, type,
  layout, components, accessibility, anti-patterns.
- **[tokens.css](./tokens.css)** — the values as CSS custom properties.

Read `design.md` before changing any visual behaviour. If an implementation and
this spec disagree, the spec wins and the code changes.

## Where tokens enter the build

`app/globals.css` imports `tokens.css` first, then maps the tokens into Tailwind v4
theme variables so utility classes resolve to the same values:

```css
@import 'tailwindcss';
@import '../design/tokens.css';

@theme {
  --color-surface: var(--bg-base);
  --color-surface-2: var(--bg-elevated-2);
  --color-accent: var(--tint-solid);
  --font-sans: var(--font-sans);
}
```

**Never** write a raw hex value or arbitrary pixel gap in a component. Use the
token, or a Tailwind class that resolves to one.

## Component → design section map

| Component | Governing section |
| --- | --- |
| `components/Player.tsx` | §2.4 player motion, §6.5 player geometry, §7.8 mini player |
| `components/SongGrid.tsx` | §2.3 cascade, §6.5 grid geometry, §7.5 skeletons |
| `components/DownloadPanel.tsx` | §7.3 states, §7.4 in-place loading, §4.5 status colour |
| `components/UploadPanel.tsx` | §7.8 upload panel, §7.3 states |
| `components/Modals.tsx` | §7.6 sheets, §7.2 button roles |
| `components/Toast.tsx` | §7.7 toasts |
| `app/layout.tsx` | §6.4 safe areas |

## Checklist for any UI change

1. Does every spacing value come from the 8-pt grid?
2. Does every radius come from the ladder, and do nested corners subtract padding?
3. Is motion asymmetric (press 120 ms / release 400 ms, enter 380 ms / exit 200 ms)?
4. Does every entry animation pair opacity with scale?
5. Are all labels alpha-based, and are accents split into tint/tint-solid/tint-text?
6. Is every hit target ≥ 44 × 44 px?
7. Does it survive `prefers-reduced-motion`, `prefers-reduced-transparency` and
   `prefers-contrast: more`?
8. Is status conveyed by more than colour?
9. Does playback continue uninterrupted — no layout animation while audio plays?
10. Are durations and sizes using `tabular-nums`?

## Deliberate divergences from Lumen

Lumen is a cinema wall: large 3D poster parallax and a focus engine dominate.
OTO Music is a listening surface, so:

- **No 3D parallax** on covers. Idle motion is at most a 24 s 1→1.03 scale, off
  under Reduce Motion.
- **No focus engine**; pointer hover is a +6% brightness lift, not a tilt.
- **Grids are 2/3/4–5 columns** (music libraries are scanned, not browsed like
  films), not Lumen's 3/4/5/6 tvOS poster wall.
- The player bar is the one permanently glass surface; everything else uses
  elevated opaque surfaces so artwork stays the only vivid element.
