# Settlement Sandbox

**One settlement. Two pollution-control futures.**

Start from the **same paused simulation state** and compare what happens with the factory filter **off or on**. Follow residents, inspect pollution exposure and budgets, then restore a checkpoint to explore another choice. Settlement Sandbox runs in your browser under explicit simulation rules.

[中文说明](README.zh-CN.md) · [Quick start](#quick-start) · [Filter comparison](#compare-two-futures) · [Interface tour](#interface-tour) · [Walkthrough](docs/walkthrough.md) · [Model](docs/model.md)

![Five residents in the Pollution crisis scenario, with the spatial pollution overlay and settlement dashboard](docs/images/overview.png)

*Pollution crisis, Day 1 at 10:03. The overlay shows abstract pollution intensity; the dashboard separates current conditions from retained historical samples. [Full-resolution source](docs/images/originals/overview.png).*

> This is an illustrative rule-based model, not a validated predictor of real people, health or economies. The standard simulation needs no API key or backend. Optional dialogue integration is separate from resident decision-making.

## Compare two futures

Compare starts from the **current paused snapshot**, retaining all residents, map edits and parameters. Existing exposure and spending are shared starting conditions. New filter installation, if needed, is paid by the intervention branch.

![Annotated comparison showing a four-day run, fifth-resident results, and cumulative exposure trajectories](docs/images/comparison.png)

**Read the callouts:** **1** gives the duration, source minute and population; **2** highlights Mara’s accumulated-exposure curves. The upper-right rows belong to **Ivo**, the fifth resident. Orange is filter off; green is filter on. Do not read Ivo’s table rows as Mara’s curve values.

For this particular run, Mara’s final accumulated exposure is **4,013** with the filter off and **782** with it on. This difference describes the configured model. The comparison does not guarantee that every wellbeing, financial or attitude measure improves.

[Original comparison table](docs/images/originals/compare-top.png) · [Original trajectory and fifth-resident results](docs/images/originals/compare-trajectory.png)

## What you can explore

| Task | In the interface |
| --- | --- |
| Follow residents | Inspect roles, needs, actions, exposure and recorded decision reasons. |
| Inspect the environment | Toggle spatial pollution and noise overlays; select cells and objects. |
| Compare an intervention | Run paired filter-off and filter-on futures from the current paused snapshot. |
| Return to a previous state | Create named History checkpoints, restore them, or export JSON. |
| Change conditions | Configure people, select presets, edit the world, or run repeated experiments. |

## Quick start

Install **Node.js 20 or later with npm**. Use a desktop browser with WebGL and Web Worker support. Download and extract the repository, then open a terminal in the folder containing `package.json`:

```bash
npm ci
npm run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

Open **http://127.0.0.1:5174/**. Keep the terminal open; stop with **Ctrl+C**. The same commands work in Windows PowerShell and macOS Terminal.

Optional launchers: Windows `start.cmd`; macOS `zsh start.command`. Each installs dependencies if absent, then starts the same local server. Dependency installation needs network access; the standard simulation runs locally once installed. If port 5174 is occupied, stop your earlier project server or choose another port in the command.

**First visit:** the default Harbor settlement has four residents. Select **Scenarios → Pollution crisis** for the five-resident example shown here. The `crisis` text box is the seed; the preset is selected in the dropdown.

## Try the main workflow

This is a hands-on introduction to the interface, not a test checklist or a completed research experiment.

1. **Observe:** choose **Pollution crisis**, enable **Pollution**, and open **Dashboard**. Play at **30 min/s** and pause around Day 1, 10:00. Click **Mara** to inspect her state.
2. **Save:** open **History** and create a checkpoint named `Before filter installation`.
3. **Compare:** in **Compare**, choose **4** simulated days and run the filter-off versus filter-on comparison. Read the table and choose **Mara → Exposure (accumulated)** below it. The live scene remains paused and unchanged.
4. **Restore:** return to **Dashboard**, install the filter and press **Step**. Open **History** and restore your checkpoint to return to the saved time, funds and filter state.

[Step-by-step illustrated walkthrough →](docs/walkthrough.md)

## Interface tour

The comparison above and the captures below follow one five-resident run: observation at **Day 1, 10:03**, a four-day background comparison, live installation at **10:04**, and restoration to the saved **10:03** state. Crops and numbered callouts guide reading; original screenshots remain available.

### 1. Residents and the environment

Inspect the person as well as the settlement. Resident actions reflect schedules, needs and constraints; the inspector records the chosen plan and its reasons. Pollution intensity encountered now is different from exposure accumulated during the run.

![Resident inspector showing Mara’s role, activity and exposure beside current and sampled-history settlement statistics](docs/images/residents.png)

**Read the callouts:** **1** identifies Mara and her activity; **2** separates current and accumulated exposure; **3** shows settlement-wide statistics. In this snapshot, current pollution is **1.38 AQ**, while the retained sampled-history average is **0.84 AQ**. These represent different time scopes, not conflicting readings.

[View the original resident screenshot](docs/images/originals/resident.png)

### 2. Named checkpoints and recovery

Use History to save a meaningful point before changing conditions. Named entries retain the simulation state; rotating automatic/recovery entries provide an additional recovery route.

![Named checkpoints, restore/export controls and automatic recovery](docs/images/history.png)

**Read the callouts:** **1** names and creates a checkpoint; **2** restores or exports that saved state; **3** identifies automatic recovery. Export JSON when you want to keep a durable copy or share a checkpoint with another computer.

[View the original History screenshot](docs/images/originals/history.png)

### 3. Restore the time, filter and funds together

Installing the filter changes the live world. Restoring the earlier checkpoint returns the simulation to its earlier state and leaves it paused, with a backup of the session being replaced.

![Complete restored interface with the saved clock, filter control and factory balance highlighted](docs/images/restore.png)

The screenshot shows the restored scene. Compare its three highlighted fields with the state immediately before restoration:

| State | Simulation time | Filter state | Factory funds |
| --- | --- | --- | --- |
| Before restore | Day 1, 10:04 | On | 200 cr |
| After restore | Day 1, 10:03 | Not installed | 1,000 cr |

The checkpoint restores the simulation state, including the installation and its cost. The green banner confirms restoration and the recovery backup.

[Original installed state](docs/images/originals/filter-installed.png) · [Original restored state](docs/images/originals/checkpoint-restored.png)

## Saving, recovery and sharing

| Feature | What it preserves or shares |
| --- | --- |
| **Save / Load** | Downloads and restores simulation JSON, including initial setup and retained chart samples in new saves. |
| **History** | Stores up to 10 named checkpoints and 2 rotating automatic/recovery entries in this browser and site address. Restore pauses the world and first backs up the current session. |
| **Export JSON** | Makes a checkpoint portable to another computer through Load. |
| **Share** | Shares initial configuration, not live progress, edited maps or the local History list. |
| **Record** | Records the 3D canvas as video where supported; it does not record the full application interface. |

Checkpoints do **not** include Compare/Experiments result tables, videos, camera or selection state. Export important checkpoints: automatic recovery is best effort, browser data can be cleared, and changing the hostname or port uses a different storage origin. Old saves cannot reconstruct chart samples that were never stored.

## Other controls

| Control | Use |
| --- | --- |
| **Play / Pause**, **Step**, speed selector | Advance continuously, advance one simulated minute, or change playback speed. |
| **People** | Configure the roster and starting attributes; Apply & restart starts a new run. |
| **Pollution**, **Noise**, **Roofs** | Toggle display layers and roof visibility; the overlays do not control emissions. |
| **Camera**, **Follow** | Reset the view or follow a selected resident. |
| **Timeline**, **Charts** | Read recorded events and per-character series. |
| **Experiments** | Repeat futures from the same source snapshot with different reproducible future random streams. Start with a small batch. |
| **Edit** | Change the world while paused. |
| **Reset** | Restart the configured scenario; choose Default Harbor to return to the default roster. |

## Model boundaries

Pollution uses abstract AQ units, money uses simulation credits, and needs use model scales. Current pollution is a spatial mean now; sampled-history statistics summarize retained hourly samples, not a continuous-time mean or an all-time peak. A resident can accumulate exposure even while wellbeing improves under other rules. Personality fields do not all have fully implemented behavioural effects.

Large-population presets are exploratory stress tests; the first release's documented interface checks focus on the small five-person scene. No multiplayer, full event replay, shop replenishment, or real-world calibration is claimed.

## Development checks

```bash
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

The publication package was freshly installed and checked on macOS on **5 December 2026**: **55 tests across 10 files passed**, and the type-check/production build succeeded. The team also rechecked the integrated release without reporting further issues in that round. See the scope and prior evidence in [validation](docs/validation.md).

A GitHub Actions workflow is included to repeat tests and builds after pushes and pull requests. No remote CI run or GitHub Release is claimed before publication.

## Documentation

- [Walkthrough and annotated screenshots](docs/walkthrough.md)
- [Model rules, comparison semantics and limitations](docs/model.md)
- [Architecture, commands and troubleshooting](docs/development.md)
- [Example saves](repros/README.md)
- [Release changes](CHANGELOG.md)
- [Project origin and contributions](CONTRIBUTORS.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

## Project origin and licensing

Based on the initial Simulation World Tool supplied by Dr. Affan Yasin, with subsequent investigation, fixes and integration by the project team. Roles are recorded in [CONTRIBUTORS.md](CONTRIBUTORS.md). GitHub upload activity and research-paper authorship are tracked separately.

The project's own code has **not yet been assigned an open-source license**. Public availability does not imply unrestricted reuse. Dependency licenses are documented separately; contact the project owner for reuse permission until a project license is specified.
