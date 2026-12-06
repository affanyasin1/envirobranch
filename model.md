# Model and interpretation

[Home](../README.md)

## Rules, not real-world prediction

The model updates residents, pollution and accounts under explicit programmed rules. Resident decisions use utility scores and constraints such as need levels, reachability, schedules, occupancy, affordability and cooldowns. The inspector records reasons for the chosen plan; it is not evidence of human reasoning or an LLM controlling each resident.

A seeded pseudo-random generator supports repeatable runs. Playback changes how quickly simulated minutes are advanced; it does not represent a different policy. Charts sample crossed simulated-hour boundaries so fast-forward does not simply skip those samples.

## Variables and clocks

| Quantity | Interpretation |
| --- | --- |
| AQ | Abstract pollution unit; no regulatory or physical calibration claimed. |
| cr | Integer simulation credits, separate resident and factory accounts. |
| Satiety | How well fed the resident is; a higher value means more satiated. |
| Current exposure | Intensity encountered by a resident now, affected by local conditions. |
| Accumulated exposure | Exposure integrated by the model over its simulated steps. |
| Wellbeing, mood, stress | Bounded illustrative state variables, affected by multiple rules. |
| Support for controls | Modelled attitude, not a survey response or real probability. |

Simulation steps advance one minute. Decisions and need changes occur on their configured cadence; wellbeing/attitudes have hourly updates and budgets have daily events. Different schedules mean a one-minute change need not move every displayed metric.

Current pollution is calculated from the present spatial grid. Historical means and peaks summarize up to 2,000 retained hourly samples, not every intermediate grid state. The historical peak is therefore not necessarily the all-time continuous peak. The first sample may occur at the initial or loaded time.

## Paired comparison

Compare clones the current paused simulation into two futures. Both retain the same residents, world edits, clock, parameters and random state. One has the filter off, one on; the intervention pays installation if it has not already been purchased. Past exposure and past spending remain shared. The comparison does not advance the live scene.

Filter upkeep is paid by the factory. Insufficient funds for installation leave accounts unchanged. Insufficient funds for a full daily upkeep charge disable operation rather than taking a partial payment. Results depend on the model and initial conditions; they are not estimates of real health or economic effects.

## Batch experiments

Experiments also clones the source state, then varies future deterministic random streams between runs. It reports per-resident aggregates over the chosen duration. This is neither observational data collection nor empirical statistical validation.

## Persistence

New JSON saves and checkpoints include simulation state, random state, original setup and retained chart samples. Legacy saves can be loaded, but cannot recreate missing historical samples or exact original setup. Reset starts the configured scenario again; to return to the default four residents, select Default Harbor.

History is bounded local browser storage, not Git, cloud synchronization or complete event replay. Automatic saving is best effort and can fail due to storage limits or termination before the next save.

## Known limitations

- No validation against real populations, pollution measurements or clinical outcomes.
- Not every personality field has a fully implemented behavioural mechanism.
- No automatic shop replenishment, real-time multiplayer or full event replay.
- Large population presets are stress-test options; broader performance/storage limits are not established by the small-scene checks.
- Optional dialogue/model integration is an example extension and is not required for the core model.
