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
| `components/shell/Sidebar.tsx` | §6.3 three-pane, §7.3 row states |
| `components/shell/TrackList.tsx` | §6.5 row geometry, §7.3 states, §6.3 sort/search |
| `components/shell/NowPlaying.tsx` | §2.4 player motion, §5.4 type usage |
| `components/shell/PlayBar.tsx` | §6.5 play bar geometry, §8 keyboard |
| `components/shell/AddMusicSheet.tsx` | §7.6 sheets, §7.4 in-place loading |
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

- **No 3D parallax** on artwork, and no focus engine; pointer hover is a colour
  shift, not a tilt.
- **Dense track rows instead of a poster grid.** Apple Music on macOS is a
  three-pane document UI: 232 px sidebar, a 44 px-per-row table, and a 340 px
  now-playing rail. A grid is used only for album artwork inside the rail.
- The play bar is the one permanently glass surface; the three panes use opaque
  elevated surfaces so the artwork stays the only vivid element.
- **No lyrics pane.** Lumen has no lyrics source and neither do we, so the right
  pane carries artwork plus metadata rather than promising lyrics and failing.
- Playback never animates layout. Track changes cross-fade the title only.
