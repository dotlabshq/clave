# README images

The pictures in `docs/images` come from these scripts.

- `flow.py` draws the agent ↔ clave ↔ person diagram in light and dark:
  `python3 tools/readme-images/flow.py docs/images`.
- `shoot.mjs` takes the panel screenshots with headless Chrome (macOS path) at 2×, light and dark.
  1. Run a local realm (`just realm-up`) with `DEMO_MODE=1` for the api and the web.
  2. Sign in with curl into a cookie jar.
  3. Create an org with the sample plan.
  4. Run `node tools/readme-images/shoot.mjs <jar> tools/readme-images/shots.json <out>`.
  5. Resize to 1920 px and convert to WebP (`cwebp -q 86`).
