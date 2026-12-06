// Public barrel for the headless simulation core.
// Everything imported from here works without React, Three.js, or the DOM.

export * from "./types";
export * from "./constants";
export * from "./rng";
export * from "./world";
export * from "./characters";
export * from "./decisions";
export * from "./economy";
export * from "./events";
export * from "./pollution";
export * from "./wellbeing";
export * from "./attitudes";
export * from "./ai";
export * from "./cognition";
export * from "./coordination";
export * from "./metrics";
export * from "./scenario";
export * from "./share";
export { Simulation } from "./simulation";
export { serialize, deserialize, SAVE_FORMAT_VERSION } from "./persistence";

export * from "./session";
