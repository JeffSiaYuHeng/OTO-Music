# OTO Music — Design System

> Adapted from Lumen's `apple-design/` playbook (Apple HIG 2026 / iOS 27 · macOS 27),
> re-scoped for a **music** application: a listening surface, not a cinema wall.
>
> This is the single source of truth for typography, colour, spacing, motion and
> component behaviour. Every UI decision in `components/` and `app/globals.css`
> must trace back to a rule here.

## Index

| Document | Covers |
| --- | --- |
| [design.md](./design.md) | Philosophy, motion physics, materials, colour, type, layout, components |
| [tokens.css](./tokens.css) | Ready-to-import CSS custom properties |
| [README.md](./README.md) | How to apply this spec to the existing components |

---

## 1. Philosophy

A music app is judged in one second of idleness. Apple's three laws, restated for audio:

1. **Spatial depth.** The cover art is the subject; the chrome floats above it.
   Nothing may compete with the artwork for attention.
2. **Vibrancy over flat translucency.** Never a grey overlay. Every frosted panel
   pulls real colour from the album art behind it (blur + saturation boost).
3. **Motion is feedback.** A play button that snaps is a broken play button.
   Transitions carry the physical weight of a finger leaving glass.

**The listening rule:** when playback starts, the interface should *recede*. Any
animation that pulls attention back to the UI during playback is a defect.

---

## 2. Motion

### 2.1 Curve set

| Role | CSS value | Used for |
| --- | --- | --- |
| Organic entrance | `cubic-bezier(0.16, 1, 0.3, 1)` | Sheets, modals, tab panels, list enter |
| Touch overshoot | `cubic-bezier(0.34, 1.56, 0.64, 1)` | Button release, play/pause morph, toggles |
| Standard transition | `cubic-bezier(0.25, 1, 0.5, 1)` | Tab switch, cross-fade, layout shifts |
| True spring | `linear(...)` (see tokens) | Drag-to-dismiss, player minimise |

```css
:root {
  --ease-enter: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-overshoot: cubic-bezier(0.34, 1.56, 0.64, 1);
  --ease-standard: cubic-bezier(0.25, 1, 0.5, 1);
}
```

### 2.2 Duration scale

| Token | Value | Applies to |
| --- | --- | --- |
| `--dur-press` | 120 ms | Finger down (`scale(0.96)`) — must feel instant |
| `--dur-exit` | 200 ms | Dismissals — **always ~2× faster than entry** |
| `--dur-fast` | 180 ms | Hover, colour shifts |
| `--dur-enter` | 380 ms | Sheet / modal entry |
| `--dur-release` | 400 ms | Finger up — slow, elastic, "has weight" |

**Press fast, release slow.** This asymmetry is the single strongest signal of
physicality and must never be inverted.

### 2.3 Fade rules (three laws)

1. **Scale co-decay** — opacity never animates alone.
   Enter: `opacity 0→1` + `scale(0.96→1)`. Exit: `opacity 1→0` + `scale(1→0.97)`.
2. **Asymmetric duration** — enter 320–420 ms, exit 180–220 ms.
3. **Staggered cascade** — grids and list rows enter with a 35–45 ms step.

```css
@keyframes oto-cascade-in {
  from { opacity: 0; transform: translateY(12px) scale(0.97); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}
.cascade > * {
  animation: oto-cascade-in 380ms var(--ease-enter) backwards;
  animation-delay: calc(var(--i, 0) * 40ms);
}
```

Use `--i` on grid children (capped at 12 — beyond that the animation is noise).

### 2.4 Player-specific motion

| Event | Motion |
| --- | --- |
| Track change | Cover cross-fades 260 ms; title swaps with 6 px slide-up |
| Play → Pause | Icon morph 180 ms with overshoot; **no** layout reflow |
| Progress seek | Fill width eases 200 ms; thumb appears on hover only |
| Player expand | Sheet-style rise 380 ms / collapse 200 ms |
| Album art idle | Optional 24 s very slow scale `1 → 1.03` (disabled under Reduce Motion) |

### 2.5 Reduced Motion

```css
@media (prefers-reduced-motion: reduce) {
  .cascade > *,
  .oto-sheet {
    animation: oto-fade-only 200ms ease both !important;
    transform: none !important;
  }
}
@keyframes oto-fade-only { from { opacity: 0 } to { opacity: 1 } }
```

Never `display: none` an animated element — that destroys its content. Degrade
translation/rotation into a plain fade.

---

## 3. Materials

### 3.1 Frosted glass — four-layer recipe

```
┌──────────────────────────────────────────────┐
│ 4. Noise grain  (anti-banding, 3.5% overlay) │
│ 3. 1px specular hairline (top light edge)    │
│ 2. blur(24px) saturate(190%)                 │
│ 1. Dark translucent tint                     │
└──────────────────────────────────────────────┘
```

```css
.oto-glass {
  position: relative;
  background: var(--fill-glass);
  backdrop-filter: blur(24px) saturate(190%);
  -webkit-backdrop-filter: blur(24px) saturate(190%);
  border: 1px solid var(--sep-glass);
  box-shadow:
    0 16px 36px rgb(0 0 0 / 0.50),
    inset 0 1px 0 0 rgb(255 255 255 / 0.18),
    inset 0 -1px 0 0 rgb(0 0 0 / 0.25);
}
```

The saturation boost is what separates Apple glass from a grey blur. Without it
the panel reads as dirty, not translucent.

### 3.2 When glass is allowed

| Allowed | Forbidden |
| --- | --- |
| Mini player bar | Album art tiles |
| Sheets / modals | Body text background |
| Tab bar | Any surface covering < 30% of the viewport |
| Toolbar / header | Nested glass inside glass |

**Liquid Glass colour rule:** glass carries no inherent colour. It absorbs the
artwork behind it. Tint only the primary action, never a group of controls.

### 3.3 Fallbacks

```css
@media (prefers-reduced-transparency: reduce) {
  .oto-glass { backdrop-filter: none; background: var(--bg-elevated); }
}
@supports not (backdrop-filter: blur(1px)) {
  .oto-glass { background: var(--bg-elevated); }
}
```

---

## 4. Colour

### 4.1 Semantics before values

A token describes a **role**, never a hue. `--label-secondary` is "supporting
text", not "grey 60%". Values change between light/dark/contrast; call sites do
not.

### 4.2 Surfaces

| Token | Dark | Light | Role |
| --- | --- | --- | --- |
| `--bg-void` | `#000000` | `#FFFFFF` | App canvas (OLED true black) |
| `--bg-base` | `#0A0A0C` | `#F7F7FA` | Page background |
| `--bg-elevated` | `#1C1C1E` | `#FFFFFF` | Cards, list rows |
| `--bg-elevated-2` | `#2C2C2E` | `#F2F2F7` | Inputs, inset wells |

In dark mode **elevation means brighter**; in light mode **elevation means
whiter but shadowed**. Do not invert this.

### 4.3 Labels — alpha, never pre-multiplied

```css
--label:             #FFFFFF;                    /* light: #000000 */
--label-secondary:   rgb(235 235 245 / 0.60);
--label-tertiary:    rgb(235 235 245 / 0.30);
--label-quaternary:  rgb(235 235 245 / 0.16);
```

Alpha is mandatory: layered over glass it produces vibrancy automatically.
Pre-multiplying to a solid grey destroys the material.

### 4.4 Accent split into three tokens (critical)

A single accent cannot serve as both fill and text — it fails contrast.

| Purpose | Token | Dark | Light |
| --- | --- | --- | --- |
| Icons, borders, focus ring | `--tint` | `#0091FF` | `#0088FF` |
| Filled buttons (with text) | `--tint-solid` | `#0091FF` | `#006DCC` |
| Body text / links | `--tint-text` | `#5CB8FF` | `#1B63DC` |
| Text on a filled button | `--on-tint` | `#001428` | `#FFFFFF` |

In dark mode `--tint` is a **light** blue; white text on it is only ~3.2:1.
Filled buttons must use the dark `--on-tint` ink.

### 4.5 Status colours

| Token | Dark | Meaning |
| --- | --- | --- |
| `--success` | `#30D158` | Download complete, saved |
| `--warning` | `#FF9230` | Duplicate found, missing binary |
| `--danger` | `#FF4245` | Delete, failure |
| `--info` | `#5CB8FF` | Queued, neutral notice |

Status must never be signalled by colour alone — pair with an icon or word
(`✓ Saved`, `✕ Failed`).

### 4.6 Music-specific: artwork-derived accent

Optional enhancement — sample the dominant hue from the current cover and feed
it into `--tint`/`--tint-solid` for the player bar only. Constraints:

- Clamp saturation 45–70% and lightness 45–60% so the result stays legible.
- Never apply the derived hue to text; only to the progress fill and the play
  button background.
- Fall back to the static accent when no cover exists.

### 4.7 Contrast floors

| Content | Minimum |
| --- | --- |
| Body text | 4.5:1 |
| Large text (≥ 20 px semibold) | 3:1 |
| Icons / borders | 3:1 |
| Our target for custom pairs | 7:1 |

Test `prefers-contrast: more` **together with** `prefers-reduced-transparency: reduce`.

---

## 5. Typography

### 5.1 Families

```css
--font-sans: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', 'PingFang SC',
  'Hiragino Sans GB', sans-serif;
--font-numeric: ui-monospace, 'SF Mono', 'Menlo', monospace; /* durations, sizes */
```

Use `font-variant-numeric: tabular-nums` for **every** runtime value (elapsed
time, duration, file size, progress %) so digits stop jittering.

### 5.2 Scale (iOS Large, rem-based for Dynamic Type)

| Style | Weight | Size | Line height | Tracking |
| --- | --- | --- | --- | --- |
| Large Title | Regular | 34 px `clamp(28→34)` | 41 | `+0.012em` |
| Title 1 | Regular | 28 px `clamp(24→28)` | 34 | `+0.012em` |
| Title 2 | Regular | 22 px | 28 | `-0.012em` |
| Title 3 | Regular | 20 px | 25 | `-0.023em` |
| Headline | **Semibold** | 17 px | 22 | `-0.026em` |
| Body | Regular | 17 px | 22 | `-0.026em` |
| Callout | Regular | 16 px | 21 | `-0.02em` |
| Subheadline | Regular | 15 px | 20 | `-0.016em` |
| Footnote | Regular | 13 px | 18 | `-0.003em` |
| Caption 1 | Regular | 12 px | 16 | `0` |
| Caption 2 | Regular | 11 px | 13 | `+0.01em` |

**Headline and Body share a size; only weight differs.** Hierarchy comes from
weight, not size. Do not invent intermediate sizes.

### 5.3 Rules

- Never `font-size` in `px` for body copy — use `rem` so browser text settings work.
- Never set `html { font-size: 16px }`; that disables user scaling.
- **Banned weights:** Ultralight / Thin / Light. Use Regular, Medium, Semibold, Bold.
- Tracking is non-monotonic: tightest around 17–20 px, looser above 24 px.
- Minimum sizes: 11 px (iOS), 10 px (macOS), 13 px (tvOS).

### 5.4 Music-specific type usage

| Element | Style |
| --- | --- |
| Now-playing title (player bar) | Headline 17 / 600, single line, ellipsis |
| Now-playing artist | Subheadline 15 / 400, `--label-secondary` |
| Elapsed / duration | Footnote 13, tabular-nums, `--label-tertiary` |
| Track title (grid card) | Subheadline 15 / 600, 1-line clamp |
| Card artist + album | Caption 1 12, `--label-tertiary` |
| Section headers | Title 3 20 / 600 |
| Task status pill | Caption 2 11 / 600, uppercase, `+0.01em` |

---

## 6. Layout

### 6.1 8-pt grid — allowed values only

```css
--space-1: 4px;  --space-2: 8px;   --space-3: 12px; --space-4: 16px;
--space-5: 20px; --space-6: 24px;  --space-8: 32px; --space-10: 40px;
--space-12: 48px; --space-16: 64px;
```

No `13px`, no `18px`, no arbitrary gaps.

### 6.2 Radius ladder

```css
--r-xs: 6px;  --r-sm: 8px;   --r-md: 12px;  --r-lg: 16px;
--r-xl: 20px; --r-2xl: 28px; --r-pill: 999px;
```

**Nested radius formula:** inner = outer − padding. A 20 px card with 8 px
padding needs 12 px children, otherwise corners visibly misalign.

Squircle: `corner-shape: squircle` where supported (Chrome 139+); otherwise plain
`border-radius` degrades gracefully. Never simulate a squircle with clip-path.

### 6.3 Breakpoints (size classes, not devices)

The shell is a three-pane music app, matching Apple Music on macOS:

| Width | Layout |
| --- | --- |
| `< 768` | Single pane; sidebar collapses, now-playing pane hidden |
| `768–1279` | Sidebar (232 px) + track list |
| `≥ 1280` | Sidebar (232 px) + track list + now-playing (340 px) |

Panes are fixed-width rails; the track list absorbs all remaining space. The
play bar is always present and spans the full width below the panes.

Decisions follow **available space**, never device model or orientation.

### 6.4 Safe areas

```css
.app-shell {
  padding-top: max(var(--space-4), env(safe-area-inset-top));
  padding-bottom: calc(var(--player-h) + env(safe-area-inset-bottom));
  padding-inline: max(var(--space-4), env(safe-area-inset-left));
}
```

The mini player must sit above the home indicator: `--player-h` is 64 px plus
the bottom safe inset.

### 6.5 Player geometry

| Property | Value |
| --- | --- |
| Play bar height | 72 px + bottom safe inset |
| Play bar cover | 44 × 44 px, radius 8 px |
| Progress track | 4 px, radius pill, no hover expansion |
| Sidebar width | 232 px |
| Now-playing width | 340 px |
| Now-playing cover | Square, max 292 px, radius 16 px, `0 18px 44px` shadow |
| Track row height | 44 px (28 px padding block + 40 px artwork) |
| Track list padding | 24 px inline |

---

## 7. Components

### 7.1 44 × 44 hit targets — hard floor

Every interactive element must expose ≥ 44 × 44 px of tappable area even if its
visual is 20 × 20.

```css
.icon-btn { position: relative; }
.icon-btn::after {
  content: ''; position: absolute; inset: 50% auto auto 50%;
  width: 44px; height: 44px; transform: translate(-50%, -50%);
}
```

### 7.2 Button roles

| Role | Look | Constraint |
| --- | --- | --- |
| Primary | accent **background** | Max 1–2 per view; responds to Enter |
| Cancel | standard outline | Dismisses the current action |
| Destructive | `--danger` **text** | Never styled primary |
| Normal | standard | No special semantics |

Emphasise with **style**, not size. Buttons in one row share a height.

### 7.3 Ten states

| State | Visual | Timing |
| --- | --- | --- |
| Rest | base | — |
| Hover | brightness +6% | 180 ms |
| Focus | 3 px `--tint` ring, 2 px offset | instant |
| Active | `scale(0.96)` | **120 ms** |
| Release | `scale(1)` with overshoot | **400 ms** |
| Selected | accent fill | 200 ms |
| Disabled | opacity 0.35, `pointer-events: none` | — |
| Loading | inline spinner **+ label change** | spin 800 ms |
| Error | `--danger` border + 300 ms shake | 300 ms |
| Dragging | lifted shadow + `scale(1.02)` | spring |

### 7.4 Loading is always in-place

```
Download  →  ⟳ Checking…  →  ✓ Queued
```

Never a bare spinner: the label must state what is happening.

### 7.5 Skeletons match final size

Grid skeleton tiles use the exact card dimensions, so no layout shift occurs on
load. Cover placeholders show a `♪` glyph on `--bg-elevated-2`.

### 7.6 Sheets

Rise 380 ms / dismiss 200 ms. Top radius 28 px. Grab handle 36 × 4 px,
`--label-quaternary`. Dismiss on drag-down past 25% of height or 0.4 px/ms
velocity. Trailing content never scrolls behind the grab handle.

### 7.7 Toasts

Pill shape, bottom-centred (above the player bar), drop in with a 450 ms
three-stage spring, auto-dismiss 4 s, `aria-live="polite"` (or `assertive` for
errors). Max one visible per kind; identical messages de-duplicate.

### 7.8 Component checklist for OTO Music

| Component | Must expose |
| --- | --- |
| Mini player | Play/pause 44×44, prev/next 44×44, seek by drag, elapsed+duration, shuffle toggle with `aria-pressed` |
| Library card | Cover, title, artist, duration, Edit / Enrich / Delete affordances revealed on hover **and** always present for touch |
| Download row | Query text, status pill, progress bar, speed, ETA, error line |
| Duplicate dialog | Reason badge, track identity, "Download anyway" (warning), Cancel |
| Edit sheet | Labelled fields, live validation, Save disabled until valid |
| Upload panel | File pickers with accepted types, optional metadata, upload progress |

---

## 8. Accessibility

- Every control has an accessible name; icon-only buttons use `aria-label`.
- `aria-pressed` on shuffle, `aria-current="page"` on the active tab.
- Progress elements expose `role="slider"` with `aria-valuemin/max/now`.
- Do not encode state in colour alone.
- Respect `prefers-reduced-motion`, `prefers-reduced-transparency`,
  `prefers-contrast`.
- Focus order follows visual order; the player bar comes after main content.
- Keyboard: Space toggles play when the player has focus, arrows seek ±5 s.

---

## 9. Anti-patterns

| Don't | Do |
| --- | --- |
| Grey `rgba(255,255,255,0.08)` overlay instead of blur | blur + saturate material |
| One accent for fill and text | `--tint` / `--tint-solid` / `--tint-text` |
| Pre-multiplied label greys | alpha labels |
| Enter faster than exit | exit ≈ 2× faster |
| `scale` without opacity on entry | opacity + scale co-decay |
| Arbitrary gaps and radii | 8-pt grid and radius ladder |
| `px` body font sizes | `rem` |
| Bare spinner with no label change | in-place indicator + text change |
| Colour-only status | icon + word + colour |
| Animating layout during playback | fade only, or nothing |
