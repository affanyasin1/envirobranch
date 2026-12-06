# Development and troubleshooting

[Home](../README.md)

## Architecture

| Location | Responsibility |
| --- | --- |
| `src/core/` | Deterministic simulation rules, state, pollution, economy, decisions, persistence and experiments. No React or three.js dependency. |
| `src/render/` | three.js rendering and camera/selection projection. |
| `src/ui/` | React controls, inspectors, charts, History and experiment worker client. |
| `src/ui/experiment.worker.ts` | Background comparison and batch calculations. |
| `src/style.css` | Application styles. |
| `server/dialogue.example.mjs` | Optional server-side model adapter example. Not required by the standard simulation. |
| `repros/` | Reproduction and demonstration JSON saves. |

Authoritative state lives in the simulation, not the rendered map. UI-driven experiments clone that state instead of rebuilding a default population.

## Commands

```bash
npm ci
npm test
npm run build
npm run dev -- --host 127.0.0.1 --port 5174 --strictPort
npm run preview -- --host 127.0.0.1
```

`npm run build` type-checks and bundles the application, including its worker. Preview serves the built `dist/` directory; use the URL it prints. The package lock pins exact dependencies; published tarball URLs use the official npm registry. Do not commit installed dependencies, build output, personal saves or environment secrets.

The included GitHub Actions workflow uses Node 24 on Ubuntu, Windows and macOS, runs `npm ci`, tests, then builds. Its first remote result is only available after upload. Avoid badges claiming success before a real workflow run.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Connection refused | Start the server in the project folder and open its printed address. Keep its terminal open. |
| `node` / `npm` not found | Install Node.js 20+ with npm, then open a fresh terminal. |
| Installation fails | Check access to the npm registry and rerun `npm ci`. Do not copy dependencies from another computer. |
| Port 5174 already in use | Stop the old project server or use a different explicit port. A different port has a separate History store. |
| Blank 3D view | Use a WebGL-capable desktop browser; check hardware acceleration and console errors. |
| History appears empty | Check the same browser, hostname and port. `localhost` and `127.0.0.1` are different origins. Import exported JSON if needed. |
| Large experiment is slow | Use fewer runs/shorter duration; use Cancel. The worker has cancellation and timeout feedback. |
| Screenshot or recording lacks sidebars | Capture/Record export the 3D canvas. Use the operating system to capture the full interface. |

## Optional dialogue adapter

The shipped `server/dialogue.example.mjs` demonstrates a server-side API integration. It is not a production deployment recipe and has not been included in the standard screenshot workflow. Keep credentials server-side and review authentication, request limits, CORS and HTTPS before any external deployment. Never embed an API key in frontend code or commit a populated environment file. The local rule-based simulation runs without this adapter.
