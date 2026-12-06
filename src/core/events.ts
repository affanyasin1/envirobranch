// Bounded event log. Events drive the UI timeline and explain decisions.
// Event ids are derived deterministically from sim time and index so that a
// seeded run produces stable ids (ids are display data, not sim state).

import type { EventType, SimContext, SimEvent } from "./types";

const MAX_EVENTS = 2000;

export function pushEvent(
  sim: SimContext,
  type: EventType,
  text: string,
  opts: { actorId?: string | null; objectId?: string | null; data?: SimEvent["data"] } = {},
): SimEvent {
  const event: SimEvent = {
    id: `ev-${sim.clock.totalMinutes}-${sim.events.length}`,
    time: sim.clock.totalMinutes,
    type,
    actorId: opts.actorId ?? null,
    objectId: opts.objectId ?? null,
    text,
    data: opts.data,
  };
  sim.events.push(event);
  if (sim.events.length > MAX_EVENTS) sim.events.splice(0, sim.events.length - MAX_EVENTS);
  return event;
}
