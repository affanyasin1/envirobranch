// World grid, settlement construction, and grid navigation.
// The simulation is a 2D grid; the renderer gives each cell a voxel look.
// This keeps navigation, reachability, and validation simple and testable.

import type { SeededRng } from "./rng";
import type {
  CellKind,
  StructureKind,
  Vec2,
  World,
  WorldCell,
  WorldObject,
} from "./types";

const WALKABLE_KINDS: Set<CellKind> = new Set(["grass", "path", "road"]);

function makeCell(kind: CellKind, elevation: number): WorldCell {
  return {
    kind,
    structure: null,
    structureLabel: null,
    indoor: false,
    walkable: WALKABLE_KINDS.has(kind),
    elevation,
  };
}

type Rect = { x0: number; x1: number; z0: number; z1: number };

function inRect(x: number, z: number, r: Rect): boolean {
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
}

function rectCells(r: Rect): Vec2[] {
  const out: Vec2[] = [];
  for (let x = r.x0; x <= r.x1; x++) {
    for (let z = r.z0; z <= r.z1; z++) out.push({ x, z });
  }
  return out;
}

/** Home plots in placement order. The first four keep the original settlement. */
const HOME_PLOTS: { label: string; rect: Rect; bed: Vec2; pantry: Vec2 }[] = [
  { label: "Fern House", rect: { x0: 2, x1: 4, z0: 9, z1: 11 }, bed: { x: 3, z: 9 }, pantry: { x: 2, z: 10 } },
  { label: "Worker's Lodge", rect: { x0: 9, x1: 11, z0: 2, z1: 4 }, bed: { x: 10, z: 2 }, pantry: { x: 9, z: 3 } },
  { label: "Market Flat", rect: { x0: 13, x1: 15, z0: 2, z1: 4 }, bed: { x: 14, z: 2 }, pantry: { x: 13, z: 3 } },
  { label: "Willow House", rect: { x0: 16, x1: 18, z0: 9, z1: 11 }, bed: { x: 17, z: 10 }, pantry: { x: 16, z: 10 } },
  { label: "Alder House", rect: { x0: 13, x1: 15, z0: 12, z1: 14 }, bed: { x: 14, z: 12 }, pantry: { x: 13, z: 13 } },
  { label: "Birch House", rect: { x0: 5, x1: 7, z0: 12, z1: 14 }, bed: { x: 6, z: 12 }, pantry: { x: 5, z: 13 } },
  { label: "Cedar House", rect: { x0: 6, x1: 8, z0: 2, z1: 4 }, bed: { x: 7, z: 2 }, pantry: { x: 6, z: 3 } },
  { label: "Elm House", rect: { x0: 16, x1: 18, z0: 16, z1: 18 }, bed: { x: 17, z: 16 }, pantry: { x: 16, z: 17 } },
];

export function buildSettlementWorld(rng: SeededRng, size = 20, homeCount = 4): World {
  const width = size;
  const height = size;
  const homes = HOME_PLOTS.slice(0, Math.max(1, Math.min(8, homeCount)));

  const cells: WorldCell[][] = [];
  for (let x = 0; x < width; x++) {
    cells[x] = [];
    for (let z = 0; z < height; z++) {
      cells[x][z] = makeCell("grass", rng.range(0, 0.4));
    }
  }

  const structures: World["structures"] = [];
  const objects: WorldObject[] = [];
  let objId = 0;

  const nextId = () => `obj-${objId++}`;

  function addObject(
    kind: WorldObject["kind"],
    label: string,
    cell: Vec2,
    extra: Partial<WorldObject> = {},
  ): WorldObject {
    const obj: WorldObject = {
      id: nextId(),
      kind,
      label,
      cell,
      ownerId: null,
      capacity: 1,
      occupants: [],
      amount: 0,
      costPerUse: 0,
      benefit: "",
      ...extra,
    };
    objects.push(obj);
    return obj;
  }

  function placeStructure(kind: StructureKind, label: string, r: Rect): void {
    const footprint: Vec2[] = [];
    for (let x = r.x0; x <= r.x1; x++) {
      for (let z = r.z0; z <= r.z1; z++) {
        cells[x][z].structure = kind;
        cells[x][z].structureLabel = label;
        cells[x][z].indoor = true;
        cells[x][z].walkable = true;
        cells[x][z].elevation = 0;
        footprint.push({ x, z });
      }
    }
    structures.push({ kind, label, cells: footprint });
  }

  function carvePath(cellsToMark: Vec2[], kind: CellKind): void {
    for (const c of cellsToMark) {
      if (c.x < 0 || c.x >= width || c.z < 0 || c.z >= height) continue;
      cells[c.x][c.z].kind = kind;
      cells[c.x][c.z].walkable = WALKABLE_KINDS.has(kind);
      cells[c.x][c.z].elevation = 0;
    }
  }

  // --- Buildings ---------------------------------------------------------
  const factory: Rect = { x0: 2, x1: 5, z0: 2, z1: 5 };
  const shop: Rect = { x0: 13, x1: 15, z0: 8, z1: 10 };
  const plaza: Rect = { x0: 9, x1: 12, z0: 12, z1: 15 };
  const clinic: Rect = { x0: 2, x1: 4, z0: 14, z1: 16 };

  placeStructure("factory", "Harbor Works", factory);
  for (const h of homes) placeStructure("home", h.label, h.rect);
  placeStructure("shop", "Corner Shop", shop);
  placeStructure("social", "Green Plaza", plaza);
  placeStructure("clinic", "Clover Clinic", clinic);

  // --- Paths and road ----------------------------------------------------
  const pathCells: Vec2[] = [];
  for (let x = 1; x <= 18; x++) pathCells.push({ x, z: 7 }); // main cross street
  for (let z = 1; z <= 17; z++) pathCells.push({ x: 3, z }); // fern/clinic lane
  for (let z = 1; z <= 16; z++) pathCells.push({ x: 10, z }); // lodge/plaza lane
  for (let z = 1; z <= 10; z++) pathCells.push({ x: 14, z }); // flat/shop lane
  carvePath(pathCells, "path");
  carvePath(rectCells(plaza), "path"); // plaza is paved
  const roadCells: Vec2[] = [];
  for (let x = 1; x <= 18; x++) roadCells.push({ x, z: 1 });
  carvePath(roadCells, "road");

  // --- Small pond (non-walkable visual variety) -------------------------
  for (let x = 16; x <= 18; x++) {
    for (let z = 14; z <= 16; z++) {
      cells[x][z].kind = "water";
      cells[x][z].walkable = false;
      cells[x][z].elevation = 0;
      cells[x][z].structure = null;
      cells[x][z].indoor = false;
    }
  }

  // --- Objects -----------------------------------------------------------
  // Factory: four workstations and the pollution source (smokestack).
  addObject("workstation", "Assembly bench A", { x: 3, z: 3 }, { capacity: 1 });
  addObject("workstation", "Assembly bench B", { x: 4, z: 3 }, { capacity: 1 });
  addObject("workstation", "Assembly bench C", { x: 3, z: 4 }, { capacity: 1 });
  addObject("workstation", "Assembly bench D", { x: 4, z: 4 }, { capacity: 1 });
  addObject(
    "pollution-source",
    "Factory smokestack",
    { x: 5, z: 5 },
    {
      emission: { perMinute: 8, filterInstalled: false },
      benefit: "Emits air pollution while the factory operates.",
    },
  );

  // Homes: bed + stored food each (bed ownership assigned by character setup).
  for (const h of homes) {
    addObject("bed", `${h.label} bed`, h.bed, { capacity: 1 });
    addObject("food", `${h.label} pantry`, h.pantry, { amount: 4 });
  }

  // Shop: purchasable meals and a seat.
  addObject("food", "Grocer's stall", { x: 14, z: 8 }, {
    amount: 40,
    costPerUse: 6,
    benefit: "A meal (reduces hunger).",
  });
  addObject("food", "Market stall", { x: 13, z: 8 }, {
    amount: 40,
    costPerUse: 6,
    benefit: "A meal (reduces hunger).",
  });
  addObject("seat", "Shop stool", { x: 13, z: 9 }, { capacity: 1 });

  // Plaza: public seating.
  addObject("seat", "Plaza bench N", { x: 10, z: 12 }, { capacity: 2 });
  addObject("seat", "Plaza bench S", { x: 11, z: 14 }, { capacity: 2 });

  // Clinic: healthcare services and a care bed.
  addObject("service", "Clinic desk A", { x: 3, z: 15 }, {
    capacity: 1,
    costPerUse: 25,
    benefit: "A care visit (boosts physical wellbeing, reduces stress).",
  });
  addObject("service", "Clinic desk B", { x: 2, z: 15 }, {
    capacity: 1,
    costPerUse: 25,
    benefit: "A care visit (boosts physical wellbeing, reduces stress).",
  });
  addObject("bed", "Care bed", { x: 2, z: 14 }, { capacity: 1 });

  return { width, height, cells, objects, structures };
}

export function cellOf(pos: Vec2): Vec2 {
  return { x: Math.floor(pos.x), z: Math.floor(pos.z) };
}

export function inBounds(world: World, x: number, z: number): boolean {
  return x >= 0 && x < world.width && z >= 0 && z < world.height;
}

export function isWalkable(world: World, x: number, z: number): boolean {
  return inBounds(world, x, z) && world.cells[x][z].walkable;
}

export function structureAt(world: World, x: number, z: number): WorldCell["structure"] {
  return inBounds(world, x, z) ? world.cells[x][z].structure : null;
}

export function objectAt(world: World, x: number, z: number): WorldObject | null {
  return world.objects.find((o) => o.cell.x === x && o.cell.z === z) ?? null;
}

export function objectsAt(world: World, x: number, z: number): WorldObject[] {
  return world.objects.filter((o) => o.cell.x === x && o.cell.z === z);
}

export function findObject(world: World, id: string): WorldObject | null {
  return world.objects.find((o) => o.id === id) ?? null;
}

/** A* shortest path over walkable cells (4-directional, Manhattan heuristic). */
export function findPath(world: World, from: Vec2, to: Vec2): Vec2[] | null {
  const start = cellOf(from);
  const goal = cellOf(to);
  if (!isWalkable(world, start.x, start.z) || !isWalkable(world, goal.x, goal.z)) return null;
  if (start.x === goal.x && start.z === goal.z) return [goal];

  const key = (x: number, z: number) => `${x},${z}`;
  const startKey = key(start.x, start.z);
  const goalKey = key(goal.x, goal.z);
  const gScore = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, string>();
  const settled = new Set<string>();
  const heap = new MinHeap();
  heap.push(0, startKey);

  const heuristic = (x: number, z: number) => Math.abs(x - goal.x) + Math.abs(z - goal.z);

  while (heap.size > 0) {
    const cur = heap.pop()!;
    if (settled.has(cur.key)) continue;
    settled.add(cur.key);
    const [cx, cz] = cur.key.split(",").map(Number);
    if (cur.key === goalKey) {
      const path: Vec2[] = [];
      let k: string | undefined = goalKey;
      while (k) {
        const [px, pz] = k.split(",").map(Number);
        path.push({ x: px, z: pz });
        k = cameFrom.get(k);
      }
      path.reverse();
      return path;
    }
    const neighbors: Vec2[] = [
      { x: cx + 1, z: cz },
      { x: cx - 1, z: cz },
      { x: cx, z: cz + 1 },
      { x: cx, z: cz - 1 },
    ];
    for (const n of neighbors) {
      if (!isWalkable(world, n.x, n.z)) continue;
      const nk = key(n.x, n.z);
      if (settled.has(nk)) continue;
      const tentative = (gScore.get(cur.key) ?? Infinity) + 1;
      if (tentative < (gScore.get(nk) ?? Infinity)) {
        cameFrom.set(nk, cur.key);
        gScore.set(nk, tentative);
        heap.push(tentative + heuristic(n.x, n.z), nk);
      }
    }
  }
  return null;
}

class MinHeap {
  private items: { f: number; key: string }[] = [];

  get size(): number {
    return this.items.length;
  }

  push(f: number, key: string): void {
    this.items.push({ f, key });
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].f <= this.items[i].f) break;
      [this.items[p], this.items[i]] = [this.items[i], this.items[p]];
      i = p;
    }
  }

  pop(): { f: number; key: string } | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length && last) {
      this.items[0] = last;
      let i = 0;
      while (true) {
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        let m = i;
        if (l < this.items.length && this.items[l].f < this.items[m].f) m = l;
        if (r < this.items.length && this.items[r].f < this.items[m].f) m = r;
        if (m === i) break;
        [this.items[i], this.items[m]] = [this.items[m], this.items[i]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * A large procedural grid-city for high population counts. Homes are 2-cell
 * (bed + pantry) structures; workplaces are spread across the grid. This keeps
 * the same World shape so the headless core runs unchanged at scale.
 */
export function buildLargeWorld(rng: SeededRng, size = 64, homeCount = 200): World {
  const width = size;
  const height = size;
  const cells: WorldCell[][] = [];
  for (let x = 0; x < width; x++) {
    cells[x] = [];
    for (let z = 0; z < height; z++) {
      const isRoad = x % 8 === 0 || z % 8 === 0;
      cells[x][z] = makeCell(isRoad ? "road" : "grass", isRoad ? 0 : rng.range(0, 0.3));
    }
  }

  const structures: World["structures"] = [];
  const objects: WorldObject[] = [];
  let objId = 0;
  const nextId = () => `obj-${objId++}`;
  const addObject = (kind: WorldObject["kind"], label: string, cell: Vec2, extra: Partial<WorldObject> = {}) => {
    const obj: WorldObject = { id: nextId(), kind, label, cell, ownerId: null, capacity: 1, occupants: [], amount: 0, costPerUse: 0, benefit: "", ...extra };
    objects.push(obj);
    return obj;
  };

  const free: Vec2[] = [];
  for (let x = 1; x < width - 1; x++) {
    for (let z = 1; z < height - 1; z++) {
      if (cells[x][z].kind !== "road") free.push({ x, z });
    }
  }
  for (let i = free.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [free[i], free[j]] = [free[j], free[i]];
  }
  let cursor = 0;
  const take = (): Vec2 => free[cursor++ % free.length];

  for (let i = 0; i < homeCount; i++) {
    const bedCell = take();
    const pantryCell = take();
    for (const c of [bedCell, pantryCell]) {
      cells[c.x][c.z].structure = "home";
      cells[c.x][c.z].structureLabel = `Home ${i + 1}`;
      cells[c.x][c.z].indoor = true;
      cells[c.x][c.z].walkable = true;
    }
    structures.push({ kind: "home", label: `Home ${i + 1}`, cells: [bedCell, pantryCell] });
    addObject("bed", `Bed ${i + 1}`, bedCell, { capacity: 1 });
    addObject("food", `Pantry ${i + 1}`, pantryCell, { amount: 4 });
  }

  const workCount = Math.max(8, Math.ceil(homeCount * 0.2));
  for (let i = 0; i < workCount; i++) addObject("workstation", `Bench ${i + 1}`, take(), { capacity: 1 });
  for (let i = 0; i < workCount; i++) addObject("food", `Stall ${i + 1}`, take(), { amount: 40, costPerUse: 6, benefit: "A meal." });
  for (let i = 0; i < workCount; i++) addObject("service", `Clinic desk ${i + 1}`, take(), { capacity: 1, costPerUse: 25, benefit: "A care visit." });
  for (let i = 0; i < workCount; i++) addObject("seat", `Bench seat ${i + 1}`, take(), { capacity: 2 });

  const smokeCell = take();
  addObject("pollution-source", "Factory smokestack", smokeCell, {
    emission: { perMinute: 8, filterInstalled: false },
    benefit: "Emits air pollution.",
  });

  return { width, height, cells, objects, structures };
}
