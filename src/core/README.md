# core

Cross-cutting infrastructure shared by every layer.

| File | Responsibility |
| --- | --- |
| `config.ts` | Absolute paths, env parsing, extension allow-lists |
| `settings.ts` | `.settings.json` persistence + access-token generation |
| `auth.ts` | Token extraction/validation, per-route auth policy |
| `path-guard.ts` | Path traversal defence (`path.relative`, never `startsWith`) |
| `binaries.ts` | Resolve `yt-dlp` / `ffmpeg` / `ffprobe` from env or `PATH` |
| `text.ts` | Filename sanitising, match normalisation, YouTube title cleaning |
| `api.ts` | `withAuth` route wrapper + uniform JSON envelopes |
| `types.ts` | Shared domain types |
