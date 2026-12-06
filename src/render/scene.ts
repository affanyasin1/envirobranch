// Three.js rendering layer for the settlement.
// This is the only place that touches three.js; the simulation core remains
// fully headless. Rendering is intentionally simple (individual meshes) which
// is appropriate for a small world with a handful of agents.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Simulation } from "../core/simulation";
import type { Character, CellKind, StructureKind, Vec2, WorldObject } from "../core/types";

export type Selection =
  | { kind: "character"; id: string }
  | { kind: "object"; id: string }
  | { kind: "cell"; cell: Vec2 }
  | null;

const GROUND_COLORS: Record<CellKind, number> = {
  grass: 0x6f9e4f,
  path: 0xcbb27c,
  road: 0x7d7d7d,
  water: 0x4f86a8,
};

const STRUCTURE_COLORS: Record<StructureKind, number> = {
  home: 0xc98a5b,
  factory: 0x7f8c9a,
  shop: 0xd4a848,
  social: 0x7fb069,
  clinic: 0x6fa3c8,
};

const OBJECT_COLORS: Record<string, number> = {
  bed: 0xf2efe9,
  food: 0x5fae4f,
  seat: 0x8a6b4b,
  workstation: 0x6b6f78,
  service: 0xffffff,
  "pollution-source": 0x3a3f46,
  decor: 0x9a8fbf,
};

const SKIN = 0xe8c39e;

function jitterColor(c: number, f: number): number {
  return new THREE.Color(c).multiplyScalar(0.9 + f * 0.2).getHex();
}

function darker(hex: string, factor = 0.55): number {
  return new THREE.Color(hex).multiplyScalar(factor).getHex();
}

export class WorldScene {
  readonly scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  private cellMeshes: THREE.Mesh[] = [];
  private wallMeshes: THREE.Mesh[] = [];
  private roofMeshes: THREE.Mesh[] = [];
  private decorMeshes: THREE.Object3D[] = [];
  private objectMeshes = new Map<string, THREE.Object3D>();
  private charMeshes = new Map<string, THREE.Group>();
  private renderPos = new Map<string, THREE.Vector3>();
  private overlayMeshes: THREE.Mesh[][] = [];
  private noiseOverlayMeshes: THREE.Mesh[][] = [];
  private highlight: THREE.Mesh;
  private sky: THREE.Mesh;
  private selection: Selection = null;

  // Large-mode (instanced) render state, for populations beyond a few dozen.
  private largeMode = false;
  private charOrder: Character[] = [];
  private groundInst: THREE.InstancedMesh | null = null;
  private structInst: THREE.InstancedMesh | null = null;
  private bodiesInst: THREE.InstancedMesh | null = null;
  private headsInst: THREE.InstancedMesh | null = null;
  private matrixDummy = new THREE.Object3D();
  private largeWidth = 0;
  private largeHeight = 0;
  private worldCenter: Vec2 = { x: 9.5, z: 9.5 };
  private worldSpan = 20;
  private groundBase: THREE.Color[] = [];
  private structBase: THREE.Color[] = [];
  private structCells: { x: number; z: number }[] = [];
  private lastEnvRefresh = 0;

  private roofsVisible = true;
  private overlayPollution = false;
  private overlayNoise = false;
  private paused = false;
  private autoRotateTimer: number | null = null;
  private followId: string | null = null;
  private disposed = false;
  private clock = new THREE.Clock();
  private dirLight: THREE.DirectionalLight;

  onSelect: ((sel: Selection) => void) | null = null;

  constructor(private container: HTMLElement) {
    const w = container.clientWidth || 800;
    const h = container.clientHeight || 600;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x87b5d8, 1);
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 500);
    this.camera.position.set(15, 19, 16);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(9.5, 0, 9.5);
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 70;
    // Cinematic idle orbit: only while playing and no user camera interaction.
    this.controls.autoRotate = false;
    this.controls.autoRotateSpeed = 0.4;
    this.controls.addEventListener("start", this.onControlsStart);
    this.controls.addEventListener("end", this.onControlsEnd);

    const hemi = new THREE.HemisphereLight(0xeaf3ff, 0x5a6b4a, 1.0);
    this.scene.add(hemi);
    const amb = new THREE.AmbientLight(0xffffff, 0.28);
    this.scene.add(amb);
    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.6);
    this.dirLight.position.set(18, 30, 12);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.left = -26;
    this.dirLight.shadow.camera.right = 26;
    this.dirLight.shadow.camera.top = 26;
    this.dirLight.shadow.camera.bottom = -26;
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 90;
    this.dirLight.shadow.bias = -0.0004;
    this.scene.add(this.dirLight);

    this.scene.fog = new THREE.Fog(0x87b5d8, 45, 130);

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(160, 24, 12),
      new THREE.MeshBasicMaterial({ map: makeSkyTexture(), side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    this.scene.add(this.sky);

    const grid = new THREE.GridHelper(20, 20, 0x2a3a4a, 0x22303e);
    grid.position.set(9.5, 0.02, 9.5);
    this.scene.add(grid);

    this.highlight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 0.6, 0.04, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
    );
    this.highlight.rotation.x = Math.PI / 2;
    this.highlight.visible = false;
    this.scene.add(this.highlight);

    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.animate();
  }

  build(sim: Simulation): void {
    this.clearDynamic();
    this.largeMode = sim.world.width > 24 || sim.characters.length > 20;
    if (this.largeMode) {
      this.buildLarge(sim);
    } else {
      this.buildGround(sim);
      this.buildBuildings(sim);
      this.buildObjects(sim);
      this.buildDecor(sim);
      this.buildCharacters(sim);
    }
    this.buildOverlay(sim);
    this.worldCenter = { x: sim.world.width / 2, z: sim.world.height / 2 };
    this.worldSpan = Math.max(sim.world.width, sim.world.height);
    this.resetCamera();
  }

  private clearDynamic(): void {
    const dispose = (m: THREE.Object3D) => {
      this.scene.remove(m);
      if ((m as THREE.Mesh).isMesh) {
        ((m as THREE.Mesh).geometry as THREE.BufferGeometry | undefined)?.dispose();
        const mat = (m as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      }
      m.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          ((c as THREE.Mesh).geometry as THREE.BufferGeometry | undefined)?.dispose();
          const mm = (c as THREE.Mesh).material;
          if (Array.isArray(mm)) mm.forEach((x) => x.dispose());
          else mm?.dispose();
        }
      });
    };
    [...this.cellMeshes, ...this.wallMeshes, ...this.roofMeshes, ...this.decorMeshes].forEach(dispose);
    this.objectMeshes.forEach(dispose);
    this.charMeshes.forEach(dispose);
    for (const row of this.overlayMeshes) for (const m of row) dispose(m);
    for (const row of this.noiseOverlayMeshes) for (const m of row) dispose(m);
    [this.groundInst, this.structInst, this.bodiesInst, this.headsInst].forEach((m) => m && dispose(m));
    this.groundInst = this.structInst = this.bodiesInst = this.headsInst = null;
    this.charOrder = [];
    this.largeWidth = 0;
    this.largeHeight = 0;
    this.groundBase = [];
    this.structBase = [];
    this.structCells = [];
    this.lastEnvRefresh = 0;
    this.cellMeshes = [];
    this.wallMeshes = [];
    this.roofMeshes = [];
    this.decorMeshes = [];
    this.objectMeshes.clear();
    this.charMeshes.clear();
    this.overlayMeshes = [];
    this.noiseOverlayMeshes = [];
    this.selection = null;
    this.followId = null;
    this.highlight.visible = false;
  }

  private buildGround(sim: Simulation): void {
    const geo = new THREE.BoxGeometry(1, 0.3, 1);
    const j = this.jitter(sim);
    for (let x = 0; x < sim.world.width; x++) {
      for (let z = 0; z < sim.world.height; z++) {
        const cell = sim.world.cells[x][z];
        const mat = new THREE.MeshStandardMaterial({
          color: jitterColor(GROUND_COLORS[cell.kind], j()),
          roughness: 0.95,
          transparent: cell.kind === "water",
          opacity: cell.kind === "water" ? 0.85 : 1,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, 0.15, z);
        mesh.receiveShadow = true;
        mesh.userData = { kind: "cell", x, z, baseColor: new THREE.Color(mat.color) };
        this.scene.add(mesh);
        this.cellMeshes.push(mesh);
      }
    }
  }

  private buildBuildings(sim: Simulation): void {
    const wallGeo = new THREE.BoxGeometry(1, 2.3, 1);
    const roofGeo = new THREE.BoxGeometry(1, 0.24, 1);
    const j = this.jitter(sim);
    for (let x = 0; x < sim.world.width; x++) {
      for (let z = 0; z < sim.world.height; z++) {
        const cell = sim.world.cells[x][z];
        if (!cell.structure) continue;
        const color = STRUCTURE_COLORS[cell.structure];
        const wall = new THREE.Mesh(
          wallGeo,
          new THREE.MeshStandardMaterial({ color: jitterColor(color, j()), roughness: 0.75, transparent: true, opacity: 0.55 }),
        );
        wall.position.set(x, 1.15, z);
        wall.castShadow = true;
        wall.receiveShadow = true;
        wall.userData = { kind: "structure", x, z, baseColor: new THREE.Color((wall.material as THREE.MeshStandardMaterial).color) };
        this.scene.add(wall);
        this.wallMeshes.push(wall);

        const roof = new THREE.Mesh(roofGeo, new THREE.MeshStandardMaterial({ color: darkerColor(color, 0.6), roughness: 0.7 }));
        roof.position.set(x, 2.36, z);
        roof.castShadow = true;
        roof.receiveShadow = true;
        roof.visible = this.roofsVisible;
        this.scene.add(roof);
        this.roofMeshes.push(roof);
      }
    }
  }

  private buildObjects(sim: Simulation): void {
    for (const obj of sim.world.objects) {
      const mesh = this.objectMesh(obj);
      mesh.userData = { kind: "object", id: obj.id };
      mesh.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          (c as THREE.Mesh).castShadow = true;
          (c as THREE.Mesh).receiveShadow = true;
        }
      });
      this.scene.add(mesh);
      this.objectMeshes.set(obj.id, mesh);
    }
  }

  private objectMesh(obj: WorldObject): THREE.Object3D {
    const color = OBJECT_COLORS[obj.kind] ?? 0xaaaaaa;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
    let mesh: THREE.Mesh;
    switch (obj.kind) {
      case "pollution-source": {
        const group = new THREE.Group();
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 2.0, 10), new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.7 }));
        stack.position.y = 1.0;
        group.add(stack);
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x555b63 }));
        top.position.y = 2.2;
        group.add(top);
        group.position.set(obj.cell.x, 0, obj.cell.z);
        return group;
      }
      case "bed": {
        const g = new THREE.Group();
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 1.8), mat);
        base.position.y = 0.15;
        const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }));
        pillow.position.set(0, 0.36, -0.6);
        g.add(base, pillow);
        g.position.set(obj.cell.x, 0, obj.cell.z);
        return g;
      }
      case "seat": {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), mat);
        mesh.position.set(obj.cell.x, 0.27, obj.cell.z);
        break;
      }
      case "food": {
        mesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), new THREE.MeshStandardMaterial({ color: obj.costPerUse > 0 ? 0xd9822b : 0x5fae4f, roughness: 0.6 }));
        mesh.position.set(obj.cell.x, 0.3, obj.cell.z);
        break;
      }
      case "workstation": {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.5), mat);
        mesh.position.set(obj.cell.x, 0.45, obj.cell.z);
        break;
      }
      case "service": {
        const g = new THREE.Group();
        const desk = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.5), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
        desk.position.y = 0.45;
        const cross = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.4, 0.12), new THREE.MeshStandardMaterial({ color: 0xd16a4f }));
        cross.position.y = 1.1;
        g.add(desk, cross);
        g.position.set(obj.cell.x, 0, obj.cell.z);
        return g;
      }
      default: {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mat);
        mesh.position.set(obj.cell.x, 0.25, obj.cell.z);
      }
    }
    return mesh;
  }

  private buildDecor(sim: Simulation): void {
    const j = this.jitter(sim);
    const occupied = new Set<string>();
    for (const o of sim.world.objects) occupied.add(`${o.cell.x},${o.cell.z}`);
    const treeGeo = new THREE.CylinderGeometry(0.12, 0.16, 1.0, 6);
    const foliageGeo = new THREE.ConeGeometry(0.55, 1.1, 7);
    const bushGeo = new THREE.SphereGeometry(0.3, 7, 6);
    const flowerGeo = new THREE.SphereGeometry(0.07, 6, 5);
    const lampGeo = new THREE.CylinderGeometry(0.07, 0.09, 1.3, 6);

    for (let x = 0; x < sim.world.width; x++) {
      for (let z = 0; z < sim.world.height; z++) {
        const cell = sim.world.cells[x][z];
        if (cell.kind !== "grass" || cell.structure || occupied.has(`${x},${z}`)) continue;
        const r = j();
        if (r < 0.05) {
          const tree = new THREE.Group();
          const trunk = new THREE.Mesh(treeGeo, new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9 }));
          trunk.position.y = 0.5;
          const foliage = new THREE.Mesh(foliageGeo, new THREE.MeshStandardMaterial({ color: jitterColor(0x3e7a3a, j()), roughness: 0.9 }));
          foliage.position.y = 1.35;
          trunk.castShadow = foliage.castShadow = true;
          tree.add(trunk, foliage);
          tree.position.set(x, 0, z);
          this.scene.add(tree);
          this.decorMeshes.push(tree);
        } else if (r < 0.1) {
          const bush = new THREE.Mesh(bushGeo, new THREE.MeshStandardMaterial({ color: jitterColor(0x4e8a44, j()), roughness: 0.9 }));
          bush.position.set(x, 0.28, z);
          bush.castShadow = true;
          this.scene.add(bush);
          this.decorMeshes.push(bush);
        } else if (r < 0.16) {
          const flower = new THREE.Mesh(flowerGeo, new THREE.MeshStandardMaterial({ color: 0xe8c39e, roughness: 0.6 }));
          flower.position.set(x + (j() - 0.5) * 0.5, 0.1, z + (j() - 0.5) * 0.5);
          this.scene.add(flower);
          this.decorMeshes.push(flower);
        }
      }
    }
    // Lamps along the main cross street and plaza edge.
    for (let x = 2; x <= 17; x += 4) {
      const lamp = new THREE.Mesh(lampGeo, new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.7 }));
      lamp.position.set(x, 0.65, 7.3);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xffd166, emissiveIntensity: 0.7 }));
      glow.position.y = 0.7;
      lamp.add(glow);
      lamp.castShadow = true;
      this.scene.add(lamp);
      this.decorMeshes.push(lamp);
    }
  }

  private buildCharacters(sim: Simulation): void {
    for (const c of sim.characters) {
      const group = this.humanoid(c.color, c.accessory);
      group.position.set(c.pos.x, 0, c.pos.z);
      this.renderPos.set(c.id, new THREE.Vector3(c.pos.x, 0, c.pos.z));
      group.userData = { kind: "character", id: c.id };
      group.traverse((m) => {
        if ((m as THREE.Mesh).isMesh) {
          (m as THREE.Mesh).castShadow = true;
          (m as THREE.Mesh).userData = { kind: "character", id: c.id };
        }
      });
      this.scene.add(group);
      this.charMeshes.set(c.id, group);
    }
  }

  private humanoid(color: string, accessory: string): THREE.Group {
    const g = new THREE.Group();
    const body = darker(color, 1.0);
    const limb = darker(color, 0.6);

    const legGeo = new THREE.BoxGeometry(0.13, 0.5, 0.15);
    const legL = new THREE.Mesh(legGeo, new THREE.MeshStandardMaterial({ color: limb, roughness: 0.8 }));
    legL.position.y = -0.25;
    const legRpivot = new THREE.Group();
    legRpivot.position.set(0.11, 0.5, 0);
    const legR = new THREE.Mesh(legGeo, new THREE.MeshStandardMaterial({ color: limb, roughness: 0.8 }));
    legR.position.y = -0.25;
    legRpivot.add(legR);
    const legLpivot = new THREE.Group();
    legLpivot.position.set(-0.11, 0.5, 0);
    legLpivot.add(legL);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.24), new THREE.MeshStandardMaterial({ color: body, roughness: 0.7 }));
    torso.position.y = 0.78;
    torso.name = "torso";

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.6 }));
    head.position.y = 1.22;
    head.name = "head";

    const armGeo = new THREE.BoxGeometry(0.11, 0.44, 0.13);
    const armLpivot = new THREE.Group();
    armLpivot.position.set(-0.28, 1.0, 0);
    const armL = new THREE.Mesh(armGeo, new THREE.MeshStandardMaterial({ color: limb, roughness: 0.8 }));
    armL.position.y = -0.22;
    armLpivot.add(armL);
    const armRpivot = new THREE.Group();
    armRpivot.position.set(0.28, 1.0, 0);
    const armR = new THREE.Mesh(armGeo, new THREE.MeshStandardMaterial({ color: limb, roughness: 0.8 }));
    armR.position.y = -0.22;
    armRpivot.add(armR);

    g.add(legLpivot, legRpivot, torso, head, armLpivot, armRpivot);
    g.userData.parts = { legLpivot, legRpivot, armLpivot, armRpivot, torso, head };

    // A small speech bubble, shown while socializing so "talking" is visible.
    const bubble = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }),
    );
    bubble.position.y = 1.62;
    bubble.visible = false;
    g.add(bubble);
    (g.userData.parts as any).bubble = bubble;

    // Accessories (original, hand-made — no external assets).
    if (accessory === "hat") {
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.34, 10), new THREE.MeshStandardMaterial({ color: 0x33507a, roughness: 0.7 }));
      hat.position.y = 1.45;
      g.add(hat);
    } else if (accessory === "goggles") {
      const gog = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.04, 8, 14), new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.4 }));
      gog.position.set(0, 1.24, 0.17);
      g.add(gog);
    } else if (accessory === "apron") {
      const apron = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.06), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }));
      apron.position.set(0, 0.72, 0.14);
      g.add(apron);
    } else if (accessory === "scarf") {
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 14), new THREE.MeshStandardMaterial({ color: 0xc0564a, roughness: 0.8 }));
      scarf.position.set(0, 1.02, 0);
      scarf.rotation.x = Math.PI / 2;
      g.add(scarf);
    }
    return g;
  }

  private buildOverlay(sim: Simulation): void {
    const geoP = new THREE.PlaneGeometry(1, 1);
    geoP.rotateX(-Math.PI / 2);
    const geoN = new THREE.PlaneGeometry(1, 1);
    geoN.rotateX(-Math.PI / 2);
    for (let x = 0; x < sim.world.width; x++) {
      this.overlayMeshes[x] = [];
      this.noiseOverlayMeshes[x] = [];
      for (let z = 0; z < sim.world.height; z++) {
        const pollution = new THREE.Mesh(geoP, new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0, depthWrite: false }));
        pollution.position.set(x, 0.32, z);
        pollution.visible = false;
        this.scene.add(pollution);
        this.overlayMeshes[x][z] = pollution;

        const noise = new THREE.Mesh(geoN, new THREE.MeshBasicMaterial({ color: 0x0000ff, transparent: true, opacity: 0, depthWrite: false }));
        noise.position.set(x, 0.34, z);
        noise.visible = false;
        this.scene.add(noise);
        this.noiseOverlayMeshes[x][z] = noise;
      }
    }
  }

  private buildLarge(sim: Simulation): void {
    const w = sim.world.width;
    const h = sim.world.height;
    this.largeWidth = w;
    this.largeHeight = h;
    const j = this.jitter(sim);

    // Ground as one instanced mesh.
    const groundGeo = new THREE.BoxGeometry(1, 0.3, 1);
    const groundMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    this.groundInst = new THREE.InstancedMesh(groundGeo, groundMat, w * h);
    this.groundInst.receiveShadow = true;
    this.groundBase = new Array(w * h);
    for (let x = 0; x < w; x++) {
      for (let z = 0; z < h; z++) {
        const cell = sim.world.cells[x][z];
        const i = z * w + x;
        this.matrixDummy.position.set(x, 0.15, z);
        this.matrixDummy.rotation.set(0, 0, 0);
        this.matrixDummy.scale.setScalar(1);
        this.matrixDummy.updateMatrix();
        this.groundInst.setMatrixAt(i, this.matrixDummy.matrix);
        const base = new THREE.Color(jitterColor(GROUND_COLORS[cell.kind], j()));
        this.groundBase[i] = base.clone();
        this.groundInst.setColorAt(i, base);
      }
    }
    this.groundInst.instanceMatrix.needsUpdate = true;
    if (this.groundInst.instanceColor) this.groundInst.instanceColor.needsUpdate = true;
    this.scene.add(this.groundInst);

    // Structure cells as translucent instanced markers.
    const structCells: { x: number; z: number; color: number }[] = [];
    for (let x = 0; x < w; x++) {
      for (let z = 0; z < h; z++) {
        const cell = sim.world.cells[x][z];
        if (cell.structure) structCells.push({ x, z, color: STRUCTURE_COLORS[cell.structure] });
      }
    }
    if (structCells.length > 0) {
      const geo = new THREE.BoxGeometry(1, 1.4, 1);
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, transparent: true, opacity: 0.6 });
      this.structInst = new THREE.InstancedMesh(geo, mat, structCells.length);
      structCells.forEach((c, i) => {
        this.matrixDummy.position.set(c.x, 0.7, c.z);
        this.matrixDummy.rotation.set(0, 0, 0);
        this.matrixDummy.scale.setScalar(1);
        this.matrixDummy.updateMatrix();
        this.structInst!.setMatrixAt(i, this.matrixDummy.matrix);
        this.structInst!.setColorAt(i, new THREE.Color(c.color));
      });
      this.structInst.instanceMatrix.needsUpdate = true;
      if (this.structInst.instanceColor) this.structInst.instanceColor.needsUpdate = true;
      this.scene.add(this.structInst);
      this.structCells = structCells.map((c) => ({ x: c.x, z: c.z }));
      this.structBase = structCells.map((c) => new THREE.Color(c.color));
    }

    // Characters: instanced bodies + heads with per-instance color.
    this.charOrder = sim.characters.slice();
    const n = this.charOrder.length;
    const bodyGeo = new THREE.BoxGeometry(0.36, 0.7, 0.22);
    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    this.bodiesInst = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
    this.bodiesInst.castShadow = true;
    const headGeo = new THREE.SphereGeometry(0.17, 10, 8);
    const headMat = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.6 });
    this.headsInst = new THREE.InstancedMesh(headGeo, headMat, n);
    this.headsInst.castShadow = true;
    this.charOrder.forEach((c, i) => {
      this.bodiesInst!.setColorAt(i, new THREE.Color(c.color));
      this.renderPos.set(c.id, new THREE.Vector3(c.pos.x, 0, c.pos.z));
      this.matrixDummy.position.set(c.pos.x, 0.35, c.pos.z);
      this.matrixDummy.rotation.set(0, 0, 0);
      this.matrixDummy.scale.setScalar(1);
      this.matrixDummy.updateMatrix();
      this.bodiesInst!.setMatrixAt(i, this.matrixDummy.matrix);
      this.matrixDummy.position.set(c.pos.x, 0.9, c.pos.z);
      this.matrixDummy.updateMatrix();
      this.headsInst!.setMatrixAt(i, this.matrixDummy.matrix);
    });
    this.bodiesInst.instanceMatrix.needsUpdate = true;
    if (this.bodiesInst.instanceColor) this.bodiesInst.instanceColor.needsUpdate = true;
    this.headsInst.instanceMatrix.needsUpdate = true;
    this.scene.add(this.bodiesInst, this.headsInst);
  }

  private updateLargeCharacters(sim: Simulation): void {
    const t = this.clock.getElapsedTime();
    const order = this.charOrder;
    if (!this.bodiesInst || !this.headsInst) return;
    for (let i = 0; i < order.length; i++) {
      const c = order[i];
      let rp = this.renderPos.get(c.id);
      if (!rp) {
        rp = new THREE.Vector3(c.pos.x, 0, c.pos.z);
        this.renderPos.set(c.id, rp);
      }
      rp.lerp(new THREE.Vector3(c.pos.x, 0, c.pos.z), 0.22);
      const moving = !this.paused && c.path.length > 0;
      const bob = this.paused ? 0 : Math.sin(t * 3 + c.id.length) * 0.02 + (moving ? Math.abs(Math.sin(t * 9 + c.id.length)) * 0.05 : 0);
      let rotY = 0;
      if (moving) {
        const dx = c.path[0].x - c.pos.x;
        const dz = c.path[0].z - c.pos.z;
        if (dx !== 0 || dz !== 0) rotY = Math.atan2(dx, dz);
      }
      this.matrixDummy.position.set(rp.x, 0.35 + bob, rp.z);
      this.matrixDummy.rotation.set(0, rotY, 0);
      this.matrixDummy.scale.setScalar(1);
      this.matrixDummy.updateMatrix();
      this.bodiesInst.setMatrixAt(i, this.matrixDummy.matrix);
      this.matrixDummy.position.set(rp.x, 0.9 + bob, rp.z);
      this.matrixDummy.rotation.set(0, 0, 0);
      this.matrixDummy.updateMatrix();
      this.headsInst.setMatrixAt(i, this.matrixDummy.matrix);
    }
    this.bodiesInst.instanceMatrix.needsUpdate = true;
    this.headsInst.instanceMatrix.needsUpdate = true;
  }

  private refreshEnvironment(sim: Simulation): void {
    if (this.largeMode) {
      for (let x = 0; x < sim.world.width; x++) {
        for (let z = 0; z < sim.world.height; z++) {
          const i = z * sim.world.width + x;
          const base = this.groundBase[i];
          if (!base || !this.groundInst) continue;
          const cell = sim.world.cells[x][z];
          const conc = sim.pollution.grid[x][z] + sim.noise.grid[x][z] * 0.3;
          this.groundInst.setColorAt(i, envColor(base, conc, cell.kind));
        }
      }
      if (this.groundInst?.instanceColor) this.groundInst.instanceColor.needsUpdate = true;
      if (this.structInst) {
        this.structCells.forEach((c, i) => {
          const base = this.structBase[i];
          if (!base) return;
          const conc = sim.pollution.grid[c.x][c.z];
          this.structInst!.setColorAt(i, base.clone().lerp(new THREE.Color(0x4a4a44), Math.min(1, conc / 12)));
        });
        if (this.structInst.instanceColor) this.structInst.instanceColor.needsUpdate = true;
      }
    } else {
      for (const m of this.cellMeshes) {
        const base = m.userData.baseColor as THREE.Color | undefined;
        if (!base) continue;
        const cell = sim.world.cells[m.userData.x][m.userData.z];
        const conc = sim.pollution.grid[m.userData.x][m.userData.z] + sim.noise.grid[m.userData.x][m.userData.z] * 0.3;
        (m.material as THREE.MeshStandardMaterial).color.copy(envColor(base, conc, cell.kind));
      }
      for (const m of this.wallMeshes) {
        const base = m.userData.baseColor as THREE.Color | undefined;
        if (!base) continue;
        const conc = sim.pollution.grid[m.userData.x][m.userData.z];
        (m.material as THREE.MeshStandardMaterial).color.copy(base.clone().lerp(new THREE.Color(0x4a4a44), Math.min(1, conc / 12)));
      }
    }
    this.updateFog(sim);
  }

  private updateFog(sim: Simulation): void {
    let total = 0;
    for (let x = 0; x < sim.world.width; x++) for (let z = 0; z < sim.world.height; z++) total += sim.pollution.grid[x][z];
    const avg = total / (sim.world.width * sim.world.height);
    const t = Math.min(1, avg / 8);
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) fog.color.copy(new THREE.Color(0x87b5d8).lerp(new THREE.Color(0x8a8578), t));
  }

  update(sim: Simulation): void {
    const t = this.clock.getElapsedTime();
    if (this.largeMode) {
      this.updateLargeCharacters(sim);
    } else {
      for (const c of sim.characters) {
        const g = this.charMeshes.get(c.id);
        if (!g) continue;
        let rp = this.renderPos.get(c.id);
        if (!rp) {
          rp = new THREE.Vector3(c.pos.x, 0, c.pos.z);
          this.renderPos.set(c.id, rp);
        }
        // Smooth glide toward the sim position so movement reads as walking.
        rp.lerp(new THREE.Vector3(c.pos.x, 0, c.pos.z), 0.22);
        g.position.copy(rp);

        const parts = (g.userData.parts ?? {}) as any;
        const moving = !this.paused && c.path.length > 0;
        const socializing = c.currentAction.type === "socialize";
        const swing = moving ? Math.sin(t * 9 + c.id.length) * 0.55 : 0;
        if (parts.legLpivot) parts.legLpivot.rotation.x = swing;
        if (parts.legRpivot) parts.legRpivot.rotation.x = -swing;
        if (parts.armLpivot) parts.armLpivot.rotation.x = -swing * 0.7;
        if (parts.armRpivot) parts.armRpivot.rotation.x = swing * 0.7;

        // Face the movement direction, or the partner while talking.
        if (moving) {
          const dx = c.path[0].x - c.pos.x;
          const dz = c.path[0].z - c.pos.z;
          if (dx !== 0 || dz !== 0) g.rotation.y = Math.atan2(dx, dz);
        } else if (socializing && c.currentAction.partnerId) {
          const partner = sim.characters.find((x) => x.id === c.currentAction.partnerId);
          if (partner) g.rotation.y = Math.atan2(partner.pos.x - c.pos.x, partner.pos.z - c.pos.z);
        }

        // Posture: tired/unwell slump, happy stands a touch taller.
        const slump = c.emotion === "tired" || c.emotion === "unwell" ? 0.9 : c.emotion === "happy" ? 1.04 : 1;
        if (parts.torso) parts.torso.scale.y = slump;
        if (parts.head) parts.head.position.y = 1.22 * slump;
        // Gentle breathing bob keeps standing characters from looking frozen.
        const bob = this.paused ? 0 : Math.sin(t * 3 + c.id.length) * 0.02 + (moving ? Math.abs(Math.sin(t * 9 + c.id.length)) * 0.04 : 0);
        if (parts.torso) parts.torso.position.y = 0.78 + bob;

        if (parts.bubble) {
          parts.bubble.visible = socializing;
          if (socializing) parts.bubble.scale.setScalar(1 + Math.sin(t * 5) * 0.15);
        }
      }
    }

    if (t - this.lastEnvRefresh > 0.5) {
      this.lastEnvRefresh = t;
      this.refreshEnvironment(sim);
    }

    if (this.followId) {
      const target = sim.characters.find((c) => c.id === this.followId);
      if (target) {
        this.controls.target.lerp(new THREE.Vector3(target.pos.x, 0.4, target.pos.z), 0.08);
      }
    }

    if (this.overlayPollution || this.overlayNoise) this.updateOverlay(sim);
    this.updateHighlight();
  }

  private updateOverlay(sim: Simulation): void {
    if (this.overlayPollution) {
      const max = Math.max(1, sim.factory.currentEmissionPerMinute * 2.5);
      for (let x = 0; x < sim.world.width; x++) {
        for (let z = 0; z < sim.world.height; z++) {
          const mesh = this.overlayMeshes[x][z];
          const conc = sim.pollution.grid[x][z];
          mesh.visible = true;
          (mesh.material as THREE.MeshBasicMaterial).color.set(this.concentrationColor(conc / max));
          (mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.72, (conc / max) * 0.85 + (conc > 0 ? 0.15 : 0));
        }
      }
    }
    if (this.overlayNoise) {
      const max = 6;
      for (let x = 0; x < sim.world.width; x++) {
        for (let z = 0; z < sim.world.height; z++) {
          const mesh = this.noiseOverlayMeshes[x][z];
          const conc = sim.noise.grid[x][z];
          mesh.visible = true;
          (mesh.material as THREE.MeshBasicMaterial).color.set(this.noiseColor(conc / max));
          (mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.6, (conc / max) * 0.7 + (conc > 0 ? 0.12 : 0));
        }
      }
    }
  }

  private noiseColor(t: number): number {
    const c = new THREE.Color();
    if (t <= 0.5) c.lerpColors(new THREE.Color(0x3aa0d1), new THREE.Color(0x7d5ba6), t / 0.5);
    else c.lerpColors(new THREE.Color(0x7d5ba6), new THREE.Color(0xd16a8f), (t - 0.5) / 0.5);
    return c.getHex();
  }

  private concentrationColor(t: number): number {
    const c = new THREE.Color();
    if (t <= 0.25) c.lerpColors(new THREE.Color(0x2ecc71), new THREE.Color(0xf1c40f), t / 0.25);
    else if (t <= 0.5) c.lerpColors(new THREE.Color(0xf1c40f), new THREE.Color(0xe67e22), (t - 0.25) / 0.25);
    else if (t <= 0.75) c.lerpColors(new THREE.Color(0xe67e22), new THREE.Color(0xe74c3c), (t - 0.5) / 0.25);
    else c.lerpColors(new THREE.Color(0xe74c3c), new THREE.Color(0x8e44ad), Math.min(1, (t - 0.75) / 0.25));
    return c.getHex();
  }

  setOverlays(pollution: boolean, noise: boolean): void {
    this.overlayPollution = pollution;
    this.overlayNoise = noise;
    if (!pollution) for (const row of this.overlayMeshes) for (const m of row) m.visible = false;
    if (!noise) for (const row of this.noiseOverlayMeshes) for (const m of row) m.visible = false;
  }

  /** Freeze/unfreeze character animation (used while the sim is paused). */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.stopAutoRotate();
    else this.scheduleAutoRotate();
  }

  setRoofsVisible(on: boolean): void {
    this.roofsVisible = on;
    for (const r of this.roofMeshes) r.visible = on;
  }

  setFollow(id: string | null): void {
    this.followId = id;
    if (id) this.stopAutoRotate();
    else this.scheduleAutoRotate();
  }

  private onControlsStart = (): void => {
    this.stopAutoRotate();
  };

  private onControlsEnd = (): void => {
    this.scheduleAutoRotate();
  };

  private stopAutoRotate(): void {
    this.controls.autoRotate = false;
    if (this.autoRotateTimer !== null) {
      clearTimeout(this.autoRotateTimer);
      this.autoRotateTimer = null;
    }
  }

  /** Begin a gentle orbit after a short idle delay (only while playing, not following). */
  private scheduleAutoRotate(): void {
    this.stopAutoRotate();
    this.autoRotateTimer = window.setTimeout(() => {
      if (!this.paused && this.followId === null) this.controls.autoRotate = true;
    }, 4000);
  }

  focusOn(pos: Vec2): void {
    this.controls.target.set(pos.x, 0.4, pos.z);
  }

  resetCamera(): void {
    const cx = this.worldCenter.x;
    const cz = this.worldCenter.z;
    const s = this.worldSpan;
    const dist = s * 0.75;
    const height = s * 0.55 + 5;
    this.camera.position.set(cx + dist * 0.4, height, cz + dist * 0.4);
    this.controls.target.set(cx, 0, cz);
    this.controls.minDistance = 4;
    this.controls.maxDistance = Math.max(70, s * 1.7);
    this.controls.update();
  }

  setSelection(sel: Selection): void {
    this.selection = sel;
    this.updateHighlight();
  }

  private updateHighlight(): void {
    if (!this.selection) {
      this.highlight.visible = false;
      return;
    }
    let target: THREE.Object3D | null = null;
    let scale = 1;
    if (this.selection.kind === "character") {
      if (this.largeMode) {
        const rp = this.renderPos.get(this.selection.id);
        if (rp) {
          this.highlight.visible = true;
          this.highlight.position.set(rp.x, 0.32, rp.z);
          this.highlight.scale.setScalar(1.3);
          return;
        }
      }
      target = this.charMeshes.get(this.selection.id) ?? null;
      scale = 1.3;
    } else if (this.selection.kind === "object") {
      target = this.objectMeshes.get(this.selection.id) ?? null;
    } else if (this.selection.kind === "cell") {
      const cell = this.selection.cell;
      this.highlight.visible = true;
      this.highlight.position.set(cell.x, 0.32, cell.z);
      this.highlight.scale.setScalar(1.15);
      return;
    }
    if (target) {
      this.highlight.visible = true;
      this.highlight.position.copy(target.position);
      this.highlight.position.y = 0.32;
      this.highlight.scale.setScalar(scale);
    } else {
      this.highlight.visible = false;
    }
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    if (this.largeMode) {
      const meshes: THREE.Object3D[] = [];
      if (this.bodiesInst) meshes.push(this.bodiesInst);
      if (this.headsInst) meshes.push(this.headsInst);
      if (this.groundInst) meshes.push(this.groundInst);
      const hits = this.raycaster.intersectObjects(meshes, false);
      if (hits.length === 0) { this.onSelect?.(null); return; }
      const hit = hits[0];
      if (hit.object === this.bodiesInst || hit.object === this.headsInst) {
        const c = this.charOrder[hit.instanceId ?? -1];
        if (c) this.onSelect?.({ kind: "character", id: c.id });
        else this.onSelect?.(null);
        return;
      }
      if (hit.object === this.groundInst) {
        const i = hit.instanceId ?? -1;
        if (i >= 0) {
          const x = i % this.largeWidth;
          const z = Math.floor(i / this.largeWidth);
          this.onSelect?.({ kind: "cell", cell: { x, z } });
        }
        return;
      }
      this.onSelect?.(null);
      return;
    }

    const charTargets: THREE.Object3D[] = [];
    this.charMeshes.forEach((g) => g.traverse((m) => (m as THREE.Mesh).isMesh && charTargets.push(m as THREE.Mesh)));
    const targets = [...charTargets, ...this.objectMeshes.values(), ...this.cellMeshes];
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) {
      this.onSelect?.(null);
      return;
    }
    const hit = hits[0].object;
    if (hit.userData.kind === "character") {
      this.onSelect?.({ kind: "character", id: hit.userData.id });
    } else if (hit.userData.kind === "object") {
      this.onSelect?.({ kind: "object", id: hit.userData.id });
    } else if (hit.userData.kind === "cell") {
      this.onSelect?.({ kind: "cell", cell: { x: hit.userData.x, z: hit.userData.z } });
    }
  };

  private jitter(sim: Simulation): () => number {
    let seed = 7;
    for (const c of sim.seed) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  private animate = (): void => {
    if (this.disposed) return;
    requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  resize(w: number, h: number): void {
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  /** Capture the current 3D view as a PNG data URL (for screenshot export). */
  capture(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  /** The underlying canvas, for video capture via MediaRecorder. */
  getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.controls.removeEventListener("start", this.onControlsStart);
    this.controls.removeEventListener("end", this.onControlsEnd);
    if (this.autoRotateTimer !== null) clearTimeout(this.autoRotateTimer);
    this.controls.dispose();
    this.clearDynamic();
    this.sky.geometry.dispose();
    (this.sky.material as THREE.Material).dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

function darkerColor(hex: number, factor: number): number {
  return new THREE.Color(hex).multiplyScalar(factor).getHex();
}

/** Shift a base terrain color toward "polluted" based on local concentration. */
function envColor(base: THREE.Color, conc: number, kind: CellKind): THREE.Color {
  const t = Math.min(1, conc / 8);
  if (kind === "water") return base.clone().lerp(new THREE.Color(0x6a6a48), t); // murky
  return base.clone().lerp(new THREE.Color(0x8a7a5c), t); // dead vegetation / grime
}

function makeSkyTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#3f7fbf");
  grad.addColorStop(0.55, "#87b5d8");
  grad.addColorStop(1, "#e8d9b8");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
