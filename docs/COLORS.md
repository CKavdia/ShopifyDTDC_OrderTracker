# UI Color Scheme — Dark Theme

Standard classes for every new panel/dialog in this app. Source commit:
`d47b0c1 feat(ui): improve color readability across dark theme`.

Base surfaces and text sit on `zinc-950` (page) / `zinc-900` (panels).
Rule of thumb: dim text is `zinc-400`, never `zinc-500`/`zinc-600`.

## Surfaces & borders

| Element | Classes |
|---|---|
| Sidebar / chrome | `bg-zinc-950 border-zinc-600/60` |
| Panel, card, dialog | `bg-zinc-900 border-zinc-700/60` |
| Table container | `bg-zinc-900 border-zinc-700/60` |
| Table row divider | `border-zinc-700/60`, row hover `hover:bg-zinc-900/50` |
| Input / select | `bg-zinc-800/60 border-zinc-600/60` |
| Hover surface | `hover:bg-zinc-800/60`, hover border `hover:border-zinc-600/80` |

## Text

| Role | Class |
|---|---|
| Primary text | `text-zinc-200` |
| Secondary text | `text-zinc-300` |
| Muted text (labels, table headers, icons at rest, placeholders) | `text-zinc-400` |
| Placeholder | `placeholder:text-zinc-400` |
| Table header | `text-zinc-400 text-xs uppercase tracking-wider` |

Never use `text-zinc-500`/`text-zinc-600` — fails WCAG contrast on `zinc-950`.

## Accents & status

| Use | Classes |
|---|---|
| Primary action button | `bg-blue-600 hover:bg-blue-700 text-white` |
| Active nav item | `bg-blue-600/15 text-blue-400`, indicator bar `bg-blue-500` |
| Links / tracking links | `text-blue-400` (hover `text-blue-300`) |
| Success (paid, delivered icons) | `text-emerald-400`, chips `bg-emerald-500/10 border-emerald-500/20` |
| Danger text | `text-red-400/80` minimum (no `red-400/50`); selected filter `text-red-300 bg-red-500/20` |
| Status badges | `bg-{color}-500/15 text-{color}-300 border-{color}-500/40` — see StatusBadge.tsx |
| Air mode | `text-sky-300 bg-sky-500/15 border-sky-500/40` |
| Road mode | `text-amber-300 bg-amber-500/15 border-amber-500/40` |

Rule: translucent tint = `bg-*-500/15`, text `*-300`, border `*-500/40`.
Never light-mode pairs (`bg-*-100 text-*-800`).

## shadcn tokens (globals.css, dark mode)

```
--muted-foreground: oklch(0.708 0 0);
--border: oklch(1 0 0 / 16%);
--input: oklch(1 0 0 / 22%);
--ring: oklch(0.708 0 0);
```
