# Interface walkthrough

[Home](../README.md) · [中文首页](../README.zh-CN.md)

Follow the main controls below to observe, compare and restore a simulation. This is a user tutorial, not an acceptance checklist.

These interface captures were made on 5 December 2026. Numbers are from one five-resident Pollution crisis run. Screenshots are cropped or annotated for reading; model values have not been retouched. Comparison figures combine labelled portions of one result table. Original captures are linked below and listed in [provenance](screenshot-provenance.json).

## 1. Inspect a resident and their environment

Choose **Scenarios → Pollution crisis**, enable **Pollution**, play at **30 min/s**, then pause around 10:00. Click **Mara**. Scroll the left panel to the inspector heading if needed.

![Annotated resident inspector and dashboard](images/residents.png)

1. Read the resident's identity and current activity; the goal and intention describe the recorded plan.
2. Distinguish **Exposure now** from **Accum. exposure**. One is current exposure intensity; the other accumulates over simulated time.
3. Read settlement statistics separately. **Current pollution** and **Sampled-history avg** have different time scopes.

The pollution overlay is a display toggle; it does not turn pollution generation on or off. **Roofs** toggles roof visibility. **Camera** resets the view. The map's orientation does not identify a fixed “left-hand” pollution source: rotate the view and the source will appear elsewhere.

[Original resident screenshot](images/originals/resident.png)

## 2. Save before changing anything

Open **History**, enter a descriptive name such as `Before filter installation — Day 1 10:03`, then click **Create checkpoint**. Name and clock together distinguish it from earlier runs.

![Annotated named checkpoint and recovery controls](images/history.png)

1. Create a named checkpoint.
2. **Restore** returns to its saved state; **Export JSON** makes a portable file for Load.
3. **Automatic recovery** is a separate, rotating entry. It does not replace your named checkpoint.

History is stored in this browser under this site address. The app does not automatically restore an old run when the page opens: open History and choose it. Ten named entries and two automatic/recovery slots are retained. Important states should also be exported as JSON.

[Original history screenshot](images/originals/history.png)

## 3. Compare filter off and filter on

Close History. With the scene paused, open **Compare**, select **4** simulated days and run the comparison. Do not install a filter in the live scene just to run Compare: its two branches apply the filter states separately.

![Annotated paired comparison and exposure trajectory](images/comparison.png)

1. Check the source minute, population and duration. In this example, minute 603 is Day 1, 10:03. The live scene stays at that time.
2. The upper-right results are **Ivo**, the fifth resident. The lower-right trajectory is **Mara → Exposure (accumulated)**. Orange is filter off, green is filter on. Both start with the exposure already accumulated before the experiment.

The table's delta is **filter on minus filter off**. For example, Mara's accumulated exposure is 4,013 versus 782 in this particular run. A negative exposure delta is a reduction; a negative attitude delta is simply a change in the modelled attitude, not automatically a worse outcome. Do not assume every metric must improve when pollution falls.

New installation is charged to the on-branch when necessary. Past costs and past exposure are shared starting conditions; an already paid installation is not refunded to the off-branch. Insufficient installation funds produce an error without changing the live world. Experiments uses repeated future random streams from the same source state; it is a different task from this paired comparison.

[Original comparison header](images/originals/compare-top.png) · [Original fifth-resident results and trajectory](images/originals/compare-trajectory.png)

## 4. Change the live world, then restore

Return to **Dashboard**, click **Install filter (800 cr)** and press **Step** once. Next, open History and restore the named checkpoint.

![Complete restored interface with the clock, filter state and factory funds highlighted](images/restore.png)

The screenshot shows the restored scene, with the clock, installation control and factory funds highlighted in context.

| State | Simulation time | Filter state | Factory funds |
| --- | --- | --- | --- |
| Before restore | Day 1, 10:04 | On | 200 cr |
| After restore | Day 1, 10:03 | Not installed | 1,000 cr |

Restoration resumes paused and backs up the state you were leaving. Compare results are not part of that checkpoint. The two original full captures linked below provide evidence for both rows.

[Original installed state](images/originals/filter-installed.png) · [Original restored state](images/originals/checkpoint-restored.png)

## 5. Useful next steps

- **People** changes the roster and starting attributes; Apply & restart starts a new run.
- **Edit** exposes world-editing tools while paused.
- **Timeline** lists recorded events; **Charts** shows per-character series.
- **Experiments** repeats runs from the current state with reproducible future random streams. Start small, such as two runs over one day.
- **Capture** exports the 3D view only. For full interface evidence, use an operating-system screenshot.
- **Record** captures the 3D canvas where supported, not the side panels.

A video replay and a restorable simulation checkpoint are different objects. Keep JSON when you need to resume an experiment; keep screenshots or video when you need to explain it.
