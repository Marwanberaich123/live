import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  CameraPreset,
  PaperSize,
  PrinterEvent,
  RgbPreset,
  SoundProfile,
} from '../types/events';
import { printerAudio } from '../audio/printerAudio';
import {
  createChassisPanelTexture,
  createContinuousRollTexture,
  createEventPaperTexture,
} from './paperTexture';

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();

interface ActivePrintJob {
  event: PrinterEvent;
  serial: number;
  mesh: THREE.Mesh;
  texture: THREE.CanvasTexture;
  progress: number; // 0 -> 1
  lastSweepIndex: number;
  width: number;
  height: number;
}

interface CompletedCard {
  mesh: THREE.Mesh;
  texture: THREE.CanvasTexture;
  slotIndex: number;
  targetZ: number;
  targetY: number;
  targetRotX: number;
  opacity: number;
}

export interface PrinterSceneOptions {
  container: HTMLElement;
  transparentBg?: boolean;
  onJobComplete?: (event: PrinterEvent) => void;
  onQueueStateChange?: (isPrinting: boolean) => void;
}

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  studio: { pos: [3.2, 2.75, 4.9], target: [0, 1.35, 0.55] },
  vertical: { pos: [0.05, 2.45, 5.65], target: [0, 1.25, 0.65] },
  macro: { pos: [1.35, 1.85, 2.75], target: [0, 1.42, 0.9] },
};

const PAPER_SIZE_SCALE: Record<PaperSize, { w: number; h: number }> = {
  compact: { w: 1.42, h: 1.75 },
  standard: { w: 1.74, h: 2.15 },
  large: { w: 2.05, h: 2.55 },
};

export class PrinterScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private clock = new THREE.Clock();
  private isSoftwareGl: boolean;
  private transparentBg: boolean;

  private frameId = 0;
  private disposed = false;

  // Printer animated sub-assemblies
  private printerRoot = new THREE.Group();
  private carriageGroup = new THREE.Group();
  private fanBlades = new THREE.Group();
  private paperSpoolGroup = new THREE.Group();
  private rollerTop!: THREE.Mesh;
  private rollerBottom!: THREE.Mesh;
  private continuousRibbonMat!: THREE.MeshStandardMaterial;
  private continuousRibbonTex!: THREE.CanvasTexture;
  private nozzleBeam!: THREE.Mesh;
  private nozzleBeamMat!: THREE.MeshBasicMaterial;

  // RGB materials & lights
  private rgbStrips: THREE.MeshStandardMaterial[] = [];
  private chamberRgbLight!: THREE.PointLight;
  private slotGlowLight!: THREE.PointLight;
  private floorGrid!: THREE.GridHelper;
  private shadowPlane!: THREE.Mesh;

  // Rare gift particles
  private burstPoints!: THREE.Points;
  private burstVelocities!: Float32Array;
  private burstLife = 0;

  // Settings
  private printSpeed = 1.0;
  private paperSize: PaperSize = 'standard';
  private rgbPreset: RgbPreset = 'tiktok';
  private soundProfile: SoundProfile = 'thermal';
  private soundVolume = 0.65;

  // Camera transition
  private cameraTransitionActive = false;
  private targetCamPos = new THREE.Vector3(...CAMERA_PRESETS.studio.pos);
  private targetControlsPos = new THREE.Vector3(...CAMERA_PRESETS.studio.target);

  // Print state
  private serialCounter = 0;
  private activeJob: ActivePrintJob | null = null;
  private completedCards: CompletedCard[] = [];
  private rareSurgeTimer = 0;
  private eventAccentColor = new THREE.Color('#25f4ee');
  private eventAccentTimer = 0;

  private onJobComplete?: (event: PrinterEvent) => void;
  private onQueueStateChange?: (isPrinting: boolean) => void;
  private resizeObserver: ResizeObserver;

  constructor(options: PrinterSceneOptions) {
    this.container = options.container;
    this.transparentBg = Boolean(options.transparentBg);
    this.onJobComplete = options.onJobComplete;
    this.onQueueStateChange = options.onQueueStateChange;

    // Software WebGL probe
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height);
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.applyBackgroundMode(this.transparentBg);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
    this.camera.position.set(...CAMERA_PRESETS.studio.pos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...CAMERA_PRESETS.studio.target);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 2.1;
    this.controls.maxDistance = 9.5;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minPolarAngle = 0.2;
    this.controls.addEventListener('start', () => {
      this.cameraTransitionActive = false;
    });

    this.setupLighting();
    this.setupEnvironmentFloor();
    this.build3DPrinter();
    this.buildRareBurstParticles();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    window.addEventListener('resize', this.handleResize);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    this.tick();
  }

  public setTransparentBackground(transparent: boolean): void {
    this.transparentBg = transparent;
    this.applyBackgroundMode(transparent);
  }

  private applyBackgroundMode(transparent: boolean): void {
    if (transparent) {
      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.setClearColor(0x000000, 0);
      if (this.floorGrid) this.floorGrid.visible = false;
    } else {
      const bg = new THREE.Color('#07090e');
      this.scene.background = bg;
      this.scene.fog = new THREE.FogExp2('#07090e', 0.065);
      this.renderer.setClearColor(bg, 1);
      if (this.floorGrid) this.floorGrid.visible = true;
    }
  }

  private setupLighting(): void {
    // Cool hemisphere ambient fill
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.75);
    this.scene.add(hemi);

    // Warm studio key light
    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.2);
    keyLight.position.set(4.5, 7.5, 5.2);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    const d = 4.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    // Cool cyan rim light from behind
    const rimLight = new THREE.DirectionalLight(0x25f4ee, 1.35);
    rimLight.position.set(-4.2, 4.5, -4.5);
    this.scene.add(rimLight);

    // TikTok coral accent rim from right
    const coralRim = new THREE.DirectionalLight(0xfe2c55, 0.9);
    coralRim.position.set(4.5, 2.8, -3.2);
    this.scene.add(coralRim);
  }

  private setupEnvironmentFloor(): void {
    // Radial contact shadow directly under printer
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256;
    shadowCanvas.height = 256;
    const sCtx = shadowCanvas.getContext('2d')!;
    const grad = sCtx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(0,0,0,0.72)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.32)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 256, 256);

    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    this.shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 5.6),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.78,
      })
    );
    this.shadowPlane.rotation.x = -Math.PI / 2;
    this.shadowPlane.position.set(0, 0.01, 0.55);
    this.scene.add(this.shadowPlane);

    // Subtle futuristic workbench grid
    this.floorGrid = new THREE.GridHelper(22, 36, 0x1e293b, 0x0f172a);
    this.floorGrid.position.y = 0;
    this.floorGrid.visible = !this.transparentBg;
    this.scene.add(this.floorGrid);
  }

  private build3DPrinter(): void {
    const brushedDarkMetal = new THREE.MeshPhysicalMaterial({
      color: 0x131822,
      metalness: 0.88,
      roughness: 0.28,
      anisotropy: 0.75,
      clearcoat: 0.2,
    });

    const anodizedSilver = new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      metalness: 0.92,
      roughness: 0.2,
      anisotropy: 0.8,
    });

    const chromeRailMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.98,
      roughness: 0.08,
    });

    const matteCharcoal = new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      metalness: 0.35,
      roughness: 0.75,
    });

    const rubberMat = new THREE.MeshStandardMaterial({
      color: 0x090b10,
      metalness: 0.05,
      roughness: 0.92,
    });

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      metalness: 0.0,
      roughness: 0.06,
      transmission: this.isSoftwareGl ? 0 : 0.88,
      transparent: true,
      opacity: this.isSoftwareGl ? 0.24 : 0.92,
      ior: 1.5,
      thickness: 0.12,
      clearcoat: 1.0,
      depthWrite: false,
    });

    // 1. Isolation feet (bottom-center grounded at y = 0)
    const footGeo = new THREE.CylinderGeometry(0.16, 0.19, 0.1, 20);
    const footOffsets: [number, number][] = [
      [-1.45, -0.85],
      [1.45, -0.85],
      [-1.45, 0.85],
      [1.45, 0.85],
    ];
    for (const [fx, fz] of footOffsets) {
      const foot = new THREE.Mesh(footGeo, rubberMat);
      foot.position.set(fx, 0.05, fz);
      foot.castShadow = true;
      this.printerRoot.add(foot);
    }

    // 2. Heavy Base Plinth + Lower Housing
    const basePlinth = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.36, 2.2),
      brushedDarkMetal
    );
    basePlinth.position.set(0, 0.28, 0);
    basePlinth.castShadow = true;
    basePlinth.receiveShadow = true;
    this.printerRoot.add(basePlinth);

    const lowerDeckTrim = new THREE.Mesh(
      new THREE.BoxGeometry(3.48, 0.06, 2.28),
      anodizedSilver
    );
    lowerDeckTrim.position.set(0, 0.47, 0);
    this.printerRoot.add(lowerDeckTrim);

    // Inner bed platform
    const printBed = new THREE.Mesh(
      new THREE.BoxGeometry(2.7, 0.14, 1.65),
      matteCharcoal
    );
    printBed.position.set(0, 0.56, 0);
    printBed.receiveShadow = true;
    this.printerRoot.add(printBed);

    // 3. Sloped Front Output Tray (for extruded long paper & stacked cards)
    const trayGroup = new THREE.Group();
    trayGroup.position.set(0, 0.52, 1.05);
    trayGroup.rotation.x = 0.28; // angled forward downward
    const trayPlate = new THREE.Mesh(
      new THREE.BoxGeometry(2.38, 0.05, 2.15),
      brushedDarkMetal
    );
    trayPlate.position.set(0, -0.25, 0.92);
    trayPlate.receiveShadow = true;
    trayGroup.add(trayPlate);

    // Tray raised side guide lips
    for (const side of [-1, 1]) {
      const lip = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.11, 2.15),
        anodizedSilver
      );
      lip.position.set(side * 1.18, -0.2, 0.92);
      trayGroup.add(lip);
    }
    // Front paper stopper lip
    const frontStop = new THREE.Mesh(
      new THREE.BoxGeometry(2.38, 0.1, 0.06),
      anodizedSilver
    );
    frontStop.position.set(0, -0.2, 1.98);
    trayGroup.add(frontStop);
    this.printerRoot.add(trayGroup);

    // 4. Vertical Metallic Gantry Pillars & Rear Chassis Wall
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 2.35, 0.34),
        brushedDarkMetal
      );
      pillar.position.set(side * 1.56, 1.66, 0.0);
      pillar.castShadow = true;
      this.printerRoot.add(pillar);

      const chamferTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 2.32, 0.38),
        anodizedSilver
      );
      chamferTrim.position.set(side * 1.68, 1.66, 0.0);
      this.printerRoot.add(chamferTrim);

      // Side cooling vent louvers
      for (let v = 0; v < 5; v++) {
        const louver = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 0.06, 0.24),
          matteCharcoal
        );
        louver.position.set(side * 1.71, 0.85 + v * 0.14, 0);
        this.printerRoot.add(louver);
      }
    }

    // Rear structural housing backplate
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 2.3, 0.16),
      matteCharcoal
    );
    backWall.position.set(0, 1.65, -0.96);
    backWall.castShadow = true;
    this.printerRoot.add(backWall);

    // Top Bridge Header
    const topBridge = new THREE.Mesh(
      new THREE.BoxGeometry(3.42, 0.3, 1.38),
      brushedDarkMetal
    );
    topBridge.position.set(0, 2.9, -0.28);
    topBridge.castShadow = true;
    this.printerRoot.add(topBridge);

    // Front Digital Nameplate on Top Bridge
    const plateTex = createChassisPanelTexture();
    const plateMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 0.44),
      new THREE.MeshBasicMaterial({ map: plateTex, transparent: true })
    );
    plateMesh.position.set(0, 2.9, 0.42);
    this.printerRoot.add(plateMesh);

    // 5. Internal RGB LED Strips + Dynamic Point Lights
    const createRgbStrip = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x25f4ee,
        emissive: 0x25f4ee,
        emissiveIntensity: 2.2,
        roughness: 0.2,
      });
      this.rgbStrips.push(mat);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      strip.position.set(x, y, z);
      this.printerRoot.add(strip);
    };

    createRgbStrip(0.045, 2.15, 0.045, -1.42, 1.66, 0.18);
    createRgbStrip(0.045, 2.15, 0.045, 1.42, 1.66, 0.18);
    createRgbStrip(2.8, 0.045, 0.045, 0, 2.72, 0.34);
    createRgbStrip(2.3, 0.035, 0.04, 0, 1.4, 0.88); // Exit slot neon edge

    this.chamberRgbLight = new THREE.PointLight(0x25f4ee, 3.2, 6, 1.8);
    this.chamberRgbLight.position.set(0, 2.3, 0.2);
    this.printerRoot.add(this.chamberRgbLight);

    this.slotGlowLight = new THREE.PointLight(0xfe2c55, 1.8, 4, 2);
    this.slotGlowLight.position.set(0, 1.35, 1.15);
    this.printerRoot.add(this.slotGlowLight);

    // 6. Paper Spool & Continuous Thermal Feed Roll (inside upper-rear chamber)
    this.paperSpoolGroup.position.set(0, 2.15, -0.45);
    const spoolCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 2.05, 24),
      anodizedSilver
    );
    spoolCore.rotation.z = Math.PI / 2;
    this.paperSpoolGroup.add(spoolCore);

    this.continuousRibbonTex = createContinuousRollTexture();
    this.continuousRibbonMat = new THREE.MeshStandardMaterial({
      map: this.continuousRibbonTex,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    const paperRollBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 1.72, 28),
      this.continuousRibbonMat
    );
    paperRollBody.rotation.z = Math.PI / 2;
    this.paperSpoolGroup.add(paperRollBody);
    this.printerRoot.add(this.paperSpoolGroup);

    // Paper guide rollers
    const rollerGeo = new THREE.CylinderGeometry(0.065, 0.065, 2.1, 20);
    this.rollerTop = new THREE.Mesh(rollerGeo, chromeRailMat);
    this.rollerTop.rotation.z = Math.PI / 2;
    this.rollerTop.position.set(0, 1.62, 0.25);
    this.printerRoot.add(this.rollerTop);

    this.rollerBottom = new THREE.Mesh(rollerGeo, chromeRailMat);
    this.rollerBottom.rotation.z = Math.PI / 2;
    this.rollerBottom.position.set(0, 1.38, 0.55);
    this.printerRoot.add(this.rollerBottom);

    // Continuous feed ribbon connecting spool -> rollers -> exit slot
    const ribbonCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 2.15, -0.1),
      new THREE.Vector3(0, 1.69, 0.24),
      new THREE.Vector3(0, 1.45, 0.54),
      new THREE.Vector3(0, 1.38, 0.88),
    ]);
    const ribbonPoints = ribbonCurve.getPoints(20);
    const ribbonGeo = new THREE.PlaneGeometry(1.72, 1.6, 1, 19);
    const posAttr = ribbonGeo.attributes.position;
    for (let row = 0; row < 20; row++) {
      const pt = ribbonPoints[row];
      for (let col = 0; col < 2; col++) {
        const idx = row * 2 + col;
        const x = (col === 0 ? -0.86 : 0.86);
        posAttr.setXYZ(idx, x, pt.y, pt.z);
      }
    }
    ribbonGeo.computeVertexNormals();
    const continuousRibbonMesh = new THREE.Mesh(ribbonGeo, this.continuousRibbonMat);
    this.printerRoot.add(continuousRibbonMesh);

    // 7. Linear X-Axis Dual Chrome Guide Rails & Stepper Belt
    const railGeo = new THREE.CylinderGeometry(0.042, 0.042, 2.88, 16);
    for (const ry of [1.85, 2.08]) {
      const rail = new THREE.Mesh(railGeo, chromeRailMat);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(0, ry, 0.48);
      this.printerRoot.add(rail);
    }

    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(2.86, 0.03, 0.025),
      rubberMat
    );
    belt.position.set(0, 1.97, 0.44);
    this.printerRoot.add(belt);

    // 8. Moving Print Head Carriage (moves left & right along X-axis)
    this.carriageGroup.position.set(0, 1.96, 0.49);

    const carriageHousing = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.42, 0.36),
      brushedDarkMetal
    );
    carriageHousing.castShadow = true;
    this.carriageGroup.add(carriageHousing);

    const carriageTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.06, 0.38),
      anodizedSilver
    );
    carriageTrim.position.y = 0.16;
    this.carriageGroup.add(carriageTrim);

    // Hot-end thermal print head nozzle pointing down toward paper slot
    const nozzleBlock = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.035, 0.24, 16),
      anodizedSilver
    );
    nozzleBlock.position.set(0, -0.26, 0.06);
    this.carriageGroup.add(nozzleBlock);

    // Glowing laser / thermal deposition beam
    this.nozzleBeamMat = new THREE.MeshBasicMaterial({
      color: 0x25f4ee,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.nozzleBeam = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.28, 12),
      this.nozzleBeamMat
    );
    this.nozzleBeam.position.set(0, -0.45, 0.08);
    this.nozzleBeam.rotation.x = Math.PI;
    this.carriageGroup.add(this.nozzleBeam);

    // Cooling fan on front of print head
    const fanShroud = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.05, 20),
      matteCharcoal
    );
    fanShroud.rotation.x = Math.PI / 2;
    fanShroud.position.set(0, 0, 0.18);
    this.carriageGroup.add(fanShroud);

    const bladeGeo = new THREE.BoxGeometry(0.22, 0.035, 0.015);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(bladeGeo, anodizedSilver);
      blade.rotation.z = (b * Math.PI) / 3;
      this.fanBlades.add(blade);
    }
    this.fanBlades.position.set(0, 0, 0.21);
    this.carriageGroup.add(this.fanBlades);

    this.printerRoot.add(this.carriageGroup);

    // 9. Transparent Smoked Glass Enclosure Panels (Front & Angled Roof)
    const frontGlass = new THREE.Mesh(
      new THREE.BoxGeometry(2.88, 1.18, 0.03),
      glassMat
    );
    frontGlass.position.set(0, 2.1, 0.92);
    frontGlass.renderOrder = 10;
    this.printerRoot.add(frontGlass);

    const leftGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 2.15, 1.72),
      glassMat
    );
    leftGlass.position.set(-1.42, 1.65, -0.02);
    leftGlass.renderOrder = 10;
    this.printerRoot.add(leftGlass);

    const rightGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 2.15, 1.72),
      glassMat
    );
    rightGlass.position.set(1.42, 1.65, -0.02);
    rightGlass.renderOrder = 10;
    this.printerRoot.add(rightGlass);

    // Front paper exit slot bezel
    const slotBezel = new THREE.Mesh(
      new THREE.BoxGeometry(2.38, 0.12, 0.14),
      brushedDarkMetal
    );
    slotBezel.position.set(0, 1.48, 0.9);
    this.printerRoot.add(slotBezel);

    this.scene.add(this.printerRoot);
  }

  private buildRareBurstParticles(): void {
    const count = 160;
    const positions = new Float32Array(count * 3);
    this.burstVelocities = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = 0;
      positions[i * 3 + 1] = -10;
      positions[i * 3 + 2] = 0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      color: 0xfbbf24,
      size: 0.085,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.burstPoints = new THREE.Points(geo, mat);
    this.burstPoints.frustumCulled = false;
    this.scene.add(this.burstPoints);
  }

  private triggerRareBurst(): void {
    this.rareSurgeTimer = 3.0;
    this.burstLife = 1.0;
    const pos = this.burstPoints.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.4 + Math.random() * 2.8;
      pos.setXYZ(
        i,
        (Math.random() - 0.5) * 1.4,
        1.45 + Math.random() * 0.4,
        0.95 + Math.random() * 0.4
      );
      this.burstVelocities[i * 3] = Math.cos(angle) * speed * 0.7;
      this.burstVelocities[i * 3 + 1] = 1.6 + Math.random() * 2.5;
      this.burstVelocities[i * 3 + 2] = Math.sin(angle) * speed * 0.7 + 0.8;
    }
    pos.needsUpdate = true;
  }

  public updateSettings(settings: {
    printSpeed: number;
    paperSize: PaperSize;
    rgbPreset: RgbPreset;
    soundProfile: SoundProfile;
    soundVolume: number;
  }): void {
    this.printSpeed = settings.printSpeed;
    this.paperSize = settings.paperSize;
    this.rgbPreset = settings.rgbPreset;
    this.soundProfile = settings.soundProfile;
    this.soundVolume = settings.soundVolume;
  }

  public setCameraPreset(preset: CameraPreset): void {
    const cfg = CAMERA_PRESETS[preset];
    this.targetCamPos.set(...cfg.pos);
    this.targetControlsPos.set(...cfg.target);
    this.cameraTransitionActive = true;
  }

  public async startPrintJob(event: PrinterEvent): Promise<void> {
    if (this.disposed) return;

    this.serialCounter += 1;
    const serial = this.serialCounter;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const texture = await createEventPaperTexture(event, serial, maxAniso);
    if (this.disposed) {
      texture.dispose();
      return;
    }

    const size = PAPER_SIZE_SCALE[this.paperSize];
    const segY = 18;
    const geo = new THREE.PlaneGeometry(size.w, size.h, 1, segY);
    const mat = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.75,
      metalness: event.gift?.isRare ? 0.32 : 0.02,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !this.isSoftwareGl;
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    // Set event accent glow
    if (event.type === 'GIFT' && event.gift?.isRare) {
      this.eventAccentColor.set('#fbbf24');
      this.eventAccentTimer = 3.2;
      this.triggerRareBurst();
    } else if (event.type === 'GIFT') {
      this.eventAccentColor.set('#fe2c55');
      this.eventAccentTimer = 1.8;
    } else if (event.type === 'FOLLOW') {
      this.eventAccentColor.set('#10b981');
      this.eventAccentTimer = 1.5;
    } else if (event.type === 'SHARE') {
      this.eventAccentColor.set('#3b82f6');
      this.eventAccentTimer = 1.5;
    } else {
      this.eventAccentColor.set('#25f4ee');
      this.eventAccentTimer = 1.2;
    }

    this.activeJob = {
      event,
      serial,
      mesh,
      texture,
      progress: 0,
      lastSweepIndex: -1,
      width: size.w,
      height: size.h,
    };

    this.updateExtrudingCardGeometry(this.activeJob);
    this.onQueueStateChange?.(true);
    printerAudio.playPrintStart(this.soundProfile, this.soundVolume);
  }

  /**
   * Deforms the active paper card along a realistic curved thermal-printer exit path:
   * Top portion starts inside the print slot (y=1.46, z=0.88) and curves smoothly outward
   * down the sloped front output tray as progress goes 0 -> 1.
   */
  private updateExtrudingCardGeometry(job: ActivePrintJob): void {
    const pos = job.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const rows = 19; // segY + 1
    const cols = 2;
    const extrudedLen = job.height * job.progress;

    for (let r = 0; r < rows; r++) {
      // PlaneGeometry rows go from top (+h/2) at r=0 to bottom (-h/2) at r=rows-1
      // We want bottom edge (r=rows-1) to emerge FIRST out of the slot!
      const distFromLeadingEdge = ((rows - 1 - r) / (rows - 1)) * extrudedLen;
      // Only show the portion that has emerged past the print head slot; hide unprinted top inside slot
      const s = Math.max(0, extrudedLen - distFromLeadingEdge);

      // Path parameterized by distance s along exit curve from slot (s=0) outward
      let y: number;
      let z: number;

      if (s < 0.35) {
        // Gentle arc coming out of slot
        const u = s / 0.35;
        y = THREE.MathUtils.lerp(1.44, 1.24, u * u);
        z = THREE.MathUtils.lerp(0.86, 1.18, u);
      } else {
        // Sliding straight down the sloped output tray (angle ~ 0.28 rad)
        const d = s - 0.35;
        y = 1.24 - Math.sin(0.28) * d;
        z = 1.18 + Math.cos(0.28) * d;
      }

      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const x = c === 0 ? -job.width / 2 : job.width / 2;
        pos.setXYZ(idx, x, y, z);
      }
    }
    pos.needsUpdate = true;
    job.mesh.geometry.computeVertexNormals();
  }

  private finalizeActiveJob(): void {
    if (!this.activeJob) return;
    const job = this.activeJob;
    this.activeJob = null;

    printerAudio.playPrintComplete(
      job.event.type,
      Boolean(job.event.gift?.isRare),
      this.soundProfile,
      this.soundVolume
    );

    // Replace deformed geometry with flat rigid card resting on the output tray
    job.mesh.geometry.dispose();
    job.mesh.geometry = new THREE.PlaneGeometry(job.width, job.height);

    // Shift existing cards down the stack
    for (const card of this.completedCards) {
      card.slotIndex += 1;
    }

    const newCard: CompletedCard = {
      mesh: job.mesh,
      texture: job.texture,
      slotIndex: 0,
      targetZ: 1.98,
      targetY: 0.72,
      targetRotX: -Math.PI / 2 + 0.28,
      opacity: 1,
    };
    job.mesh.position.set(0, 0.85, 1.72);
    job.mesh.rotation.set(-Math.PI / 2 + 0.28, 0, 0);
    this.completedCards.unshift(newCard);

    // Keep max 5 visible cards in the output tray for crispness & low draw calls
    while (this.completedCards.length > 5) {
      const removed = this.completedCards.pop()!;
      this.scene.remove(removed.mesh);
      removed.mesh.geometry.dispose();
      (removed.mesh.material as THREE.Material).dispose();
      removed.texture.dispose();
    }

    this.onJobComplete?.(job.event);
    this.onQueueStateChange?.(false);
  }

  private updateRgbLights(elapsed: number, dt: number): void {
    if (this.rareSurgeTimer > 0) {
      this.rareSurgeTimer = Math.max(0, this.rareSurgeTimer - dt);
      const flash = (Math.sin(elapsed * 18) + 1) * 0.5;
      _colorA.set('#f59e0b').lerp(_colorB.set('#fef08a'), flash);
      this.chamberRgbLight.intensity = 4.5 + flash * 2.5;
    } else if (this.eventAccentTimer > 0) {
      this.eventAccentTimer = Math.max(0, this.eventAccentTimer - dt);
      _colorA.copy(this.eventAccentColor);
      this.chamberRgbLight.intensity = 3.6;
    } else {
      this.chamberRgbLight.intensity = 2.8;
      switch (this.rgbPreset) {
        case 'tiktok': {
          const blend = (Math.sin(elapsed * 1.4) + 1) * 0.5;
          _colorA.set('#25f4ee').lerp(_colorB.set('#fe2c55'), blend);
          break;
        }
        case 'cyber': {
          const blend = (Math.sin(elapsed * 1.8) + 1) * 0.5;
          _colorA.set('#06b6d4').lerp(_colorB.set('#3b82f6'), blend);
          break;
        }
        case 'gold':
          _colorA.set('#f59e0b');
          break;
        case 'emerald':
          _colorA.set('#10b981');
          break;
        case 'rainbow':
          _colorA.setHSL((elapsed * 0.16) % 1, 0.9, 0.55);
          break;
      }
    }

    for (const mat of this.rgbStrips) {
      mat.color.copy(_colorA);
      mat.emissive.copy(_colorA);
      mat.emissiveIntensity = this.rareSurgeTimer > 0 ? 3.4 : 2.1;
    }
    this.chamberRgbLight.color.copy(_colorA);
    this.slotGlowLight.color.copy(_colorA);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.getElapsedTime();

    // Smooth camera preset transitions
    if (this.cameraTransitionActive) {
      const k = 1 - Math.exp(-5.5 * dt);
      this.camera.position.lerp(this.targetCamPos, k);
      this.controls.target.lerp(this.targetControlsPos, k);
      if (this.camera.position.distanceTo(this.targetCamPos) < 0.02) {
        this.cameraTransitionActive = false;
      }
    }
    this.controls.update();

    // Update RGB lighting
    this.updateRgbLights(elapsed, dt);

    // Active Print Job animation
    if (this.activeJob) {
      const duration = 2.4 / Math.max(0.5, this.printSpeed);
      this.activeJob.progress = Math.min(1, this.activeJob.progress + dt / duration);

      // Left-right sweeping print head carriage
      const sweeps = 6;
      const sweepPhase = this.activeJob.progress * sweeps * Math.PI;
      const targetCarriageX = Math.sin(sweepPhase) * 1.05;
      this.carriageGroup.position.x = THREE.MathUtils.damp(
        this.carriageGroup.position.x,
        targetCarriageX,
        24,
        dt
      );

      // Trigger sweep audio at each direction reversal
      const sweepIndex = Math.floor(this.activeJob.progress * sweeps);
      if (sweepIndex !== this.activeJob.lastSweepIndex) {
        this.activeJob.lastSweepIndex = sweepIndex;
        printerAudio.playHeadSweep(this.soundProfile, this.soundVolume);
      }

      // Nozzle beam flicker & fan spin
      this.nozzleBeamMat.color.copy(_colorA);
      this.nozzleBeamMat.opacity = 0.55 + Math.sin(elapsed * 32) * 0.25;
      this.fanBlades.rotation.z += dt * 18;

      // Rotate spool & guide rollers + advance continuous thermal paper ribbon
      this.paperSpoolGroup.rotation.x += dt * 1.6 * this.printSpeed;
      this.rollerTop.rotation.x += dt * 3.5 * this.printSpeed;
      this.rollerBottom.rotation.x += dt * 3.5 * this.printSpeed;
      this.continuousRibbonTex.offset.y -= dt * 0.35 * this.printSpeed;

      this.updateExtrudingCardGeometry(this.activeJob);

      if (this.activeJob.progress >= 1) {
        this.finalizeActiveJob();
      }
    } else {
      // Idle carriage return to park position
      this.carriageGroup.position.x = THREE.MathUtils.damp(
        this.carriageGroup.position.x,
        -0.95,
        5,
        dt
      );
      this.nozzleBeamMat.opacity = THREE.MathUtils.damp(
        this.nozzleBeamMat.opacity,
        0,
        12,
        dt
      );
      this.fanBlades.rotation.z += dt * 2.5;
    }

    // Completed cards smooth stacking on the sloped tray
    for (const card of this.completedCards) {
      const idx = card.slotIndex;
      const tz = 1.98 + idx * 0.14;
      const ty = 0.72 - idx * 0.032 + idx * 0.008;
      _vec3A.set(0, ty, tz);
      card.mesh.position.lerp(_vec3A, 1 - Math.exp(-8 * dt));
      card.mesh.rotation.x = THREE.MathUtils.damp(
        card.mesh.rotation.x,
        -Math.PI / 2 + 0.28,
        8,
        dt
      );
      const mat = card.mesh.material as THREE.MeshStandardMaterial;
      const targetOp = idx >= 4 ? 0.45 : 1;
      mat.opacity = THREE.MathUtils.damp(mat.opacity, targetOp, 6, dt);
    }

    // Rare gift particle burst update
    if (this.burstLife > 0) {
      this.burstLife = Math.max(0, this.burstLife - dt * 0.52);
      const pos = this.burstPoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i) + this.burstVelocities[i * 3] * dt;
        const py = pos.getY(i) + this.burstVelocities[i * 3 + 1] * dt;
        const pz = pos.getZ(i) + this.burstVelocities[i * 3 + 2] * dt;
        this.burstVelocities[i * 3 + 1] -= 3.4 * dt; // gravity
        pos.setXYZ(i, px, py, pz);
      }
      pos.needsUpdate = true;
      (this.burstPoints.material as THREE.PointsMaterial).opacity = this.burstLife;
    }

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver.disconnect();
    this.controls.dispose();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });

    this.continuousRibbonTex?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
