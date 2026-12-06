# Working with this repository

Use a dedicated branch for changes. Describe the concrete issue, affected behaviour and checks in each pull request. For a bug, include scenario/seed, population, source clock, browser/OS, filter state and minimal steps; attach a non-sensitive JSON reproduction when useful.

Run `npm test` and `npm run build` for changes to simulation behaviour. Keep core logic independent of React and three.js. Preserve deterministic stepping and current-snapshot comparison semantics. Record user-visible changes in CHANGELOG.md.

Do not commit credentials, installed dependencies, browser data, private correspondence or generated build files. Keep screenshot labels separate from model data and retain their provenance. Code-license permissions remain as described in README.md; this document does not grant an additional license.
