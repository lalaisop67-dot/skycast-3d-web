import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/* Sky gradients per [weather type][day|night]: [zenith, horizon] */
const SKY = {
  clear:   { day: ['#2a76db', '#a8d4ff'], night: ['#030816', '#1a2a5a'] },
  partly:  { day: ['#3b7fd0', '#b5d6f5'], night: ['#060b1c', '#1e2a4c'] },
  cloudy:  { day: ['#64788f', '#c2cbd5'], night: ['#0b1019', '#262e3d'] },
  fog:     { day: ['#97a2ae', '#d3d9df'], night: ['#151a22', '#353c47'] },
  drizzle: { day: ['#5a6a7d', '#a3afbc'], night: ['#0a0f18', '#232b38'] },
  rain:    { day: ['#46525f', '#8b97a4'], night: ['#070b12', '#1d2430'] },
  snow:    { day: ['#8fa3bb', '#e4ebf3'], night: ['#0f1626', '#3a465c'] },
  storm:   { day: ['#262d38', '#58616e'], night: ['#04060b', '#161b24'] },
};
const FOG_DENSITY = { clear: 0.006, partly: 0.008, cloudy: 0.013, fog: 0.055, drizzle: 0.018, rain: 0.022, snow: 0.02, storm: 0.026 };
const CLOUD_COLOR = { clear: '#ffffff', partly: '#ffffff', cloudy: '#d6dce3', fog: '#e2e6ea', drizzle: '#a9b2bd', rain: '#8c96a3', snow: '#eef2f7', storm: '#545d69' };
const PILLAR_BASE_Y = -1.2;
const RAIN_AMOUNT = { drizzle: 0.3, rain: 1, storm: 1 };

const rand = (a, b) => a + Math.random() * (b - a);
const damp = (current, target, lambda, dt) => THREE.MathUtils.damp(current, target, lambda, dt);

export function tempToColor(celsius) {
  const t = THREE.MathUtils.clamp((celsius + 10) / 45, 0, 1);
  return new THREE.Color().setHSL((1 - t) * 0.62, 0.8, 0.56);
}

/** Pseudo-random but deterministic offset so shared vertices on seams move together. */
function hashNoise(x, y, z) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s) - 0.5;
}

export class WeatherScene {
  constructor(canvas, { tooltip, onSelectDay, onHoverDay } = {}) {
    this.canvas = canvas;
    this.tooltip = tooltip;
    this.onSelectDay = onSelectDay;
    this.onHoverDay = onHoverDay;
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.target = { type: 'clear', isDay: true, wind: 10, windDir: 0, cloud: 10 };
    this.current = { cloudShade: new THREE.Color('#ffffff'), snow: 0, rain: 0, snowfall: 0, day: 1, fog: 0.008 };

    this.#initRenderer();
    this.#initSky();
    this.#initLights();
    this.#initIsland();
    this.#initClouds();
    this.#initPrecipitation();
    this.#initLightning();
    this.#initPillars();
    this.#initInteraction();

    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.#tick());
  }

  /* ------------------------------------------------------------------ setup */

  #initRenderer() {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#a8d4ff', 0.008);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 600);
    this.camera.position.set(0, 9, 27);

    const c = (this.controls = new OrbitControls(this.camera, this.canvas));
    c.target.set(0, -0.5, 0);
    c.enableDamping = true;
    c.dampingFactor = 0.06;
    c.enablePan = false;
    c.minDistance = 11;
    c.maxDistance = 45;
    c.maxPolarAngle = Math.PI * 0.53;
    c.autoRotate = !this.reducedMotion;
    c.autoRotateSpeed = 0.35;

    const resize = () => {
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      if (!w || !h) return;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      // Pull the camera back on narrow screens so the whole island fits
      this.camera.fov = w / h < 0.9 ? 58 : 42;
      this.camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(this.canvas);
    resize();
  }

  #initSky() {
    this.skyTop = new THREE.Color(SKY.clear.day[0]);
    this.skyBottom = new THREE.Color(SKY.clear.day[1]);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { top: { value: this.skyTop }, bottom: { value: this.skyBottom } },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 bottom; varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
          gl_FragColor = vec4(mix(bottom, top, smoothstep(0.42, 0.95, h)), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), mat);
    this.scene.add(this.sky);

    // Stars
    const n = 1500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection();
      v.y = Math.abs(v.y) * 0.9 + 0.1;
      v.normalize().multiplyScalar(rand(180, 260));
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.1, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.scene.add(this.stars);
  }

  #initLights() {
    this.hemi = new THREE.HemisphereLight('#cfe6ff', '#3a4a2a', 0.9);
    this.scene.add(this.hemi);

    const sun = (this.sunLight = new THREE.DirectionalLight('#fff3dc', 2.4));
    sun.position.set(12, 16, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 60 });
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    // Visible sun & moon discs in the sky
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(2.4, 32, 16), new THREE.MeshBasicMaterial({ color: '#ffe08a', fog: false }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(4.2, 32, 16), new THREE.MeshBasicMaterial({ color: '#ffd36b', transparent: true, opacity: 0.18, fog: false, depthWrite: false }));
    this.sunMesh.add(halo);
    this.moonMesh = new THREE.Mesh(new THREE.SphereGeometry(1.8, 32, 16), new THREE.MeshStandardMaterial({ color: '#e8ecf5', emissive: '#b8c4e0', emissiveIntensity: 0.7, roughness: 1, fog: false }));
    this.sunMesh.position.set(-40, 34, -90);
    this.moonMesh.position.set(40, 30, -90);
    this.scene.add(this.sunMesh, this.moonMesh);

    this.flash = new THREE.PointLight('#cfe0ff', 0, 80, 1.2);
    this.flash.position.set(0, 12, 0);
    this.scene.add(this.flash);
  }

  #initIsland() {
    const island = (this.island = new THREE.Group());
    this.scene.add(island);

    this.grassMat = new THREE.MeshStandardMaterial({ color: '#5fa34a', roughness: 0.95, flatShading: true });
    this.grassBase = new THREE.Color('#5fa34a');
    const rockMat = new THREE.MeshStandardMaterial({ color: '#7a6552', roughness: 1, flatShading: true });
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#8c8f96', roughness: 0.9, flatShading: true });

    // Grass cap with gentle hills
    const capGeo = new THREE.CylinderGeometry(6, 5.6, 1, 48, 3);
    const p = capGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y > 0.49) p.setY(i, y + Math.max(0, Math.sin(x * 0.6) * Math.cos(z * 0.5)) * 0.35 + hashNoise(x, 1, z) * 0.12);
    }
    capGeo.computeVertexNormals();
    const cap = new THREE.Mesh(capGeo, this.grassMat);
    cap.receiveShadow = true;
    island.add(cap);

    // Rocky underside (inverted cone with jittered vertices)
    const coneGeo = new THREE.ConeGeometry(5.7, 7, 12, 5);
    const cp = coneGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i);
      // Leave the base ring (y = -3.5, becomes the top after flipping) intact so it meets the grass cap
      if (y > -3.49) {
        const n = hashNoise(Math.round(x * 100), Math.round(y * 100), Math.round(z * 100));
        cp.setXYZ(i, x * (1 + n * 0.35), y + n * 0.4, z * (1 + n * 0.35));
      }
    }
    coneGeo.computeVertexNormals();
    const cone = new THREE.Mesh(coneGeo, rockMat);
    cone.rotation.x = Math.PI;
    cone.position.y = -3.95;
    cone.castShadow = true;
    island.add(cone);

    // Pond
    this.pond = new THREE.Mesh(new THREE.CircleGeometry(1.3, 24), new THREE.MeshStandardMaterial({ color: '#3d8fd1', roughness: 0.15, metalness: 0.2 }));
    this.pond.rotation.x = -Math.PI / 2;
    this.pond.position.set(-2.4, 0.52, 1.6);
    this.pond.scale.set(1.4, 1, 1);
    island.add(this.pond);

    // Trees
    this.trees = [];
    this.foliageMat = new THREE.MeshStandardMaterial({ color: '#2f7d43', roughness: 0.9, flatShading: true });
    this.foliageBase = new THREE.Color('#2f7d43');
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4a2f', roughness: 1 });
    const spots = [[3.6, -1.5], [4.2, 1], [2.8, 3.4], [-0.6, -4.2], [-3.4, -2.8], [-4.4, -0.6], [1.2, -3.2], [-1.2, 4.3], [4.6, -3], [0.4, 4.8], [-4.8, 2.4], [2.2, -4.6]];
    for (const [x, z] of spots) {
      const tree = new THREE.Group();
      const s = rand(0.75, 1.15);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.8, 6), trunkMat);
      trunk.position.y = 0.4;
      tree.add(trunk);
      for (let k = 0; k < 3; k++) {
        const f = new THREE.Mesh(new THREE.ConeGeometry(0.75 - k * 0.18, 1.1, 7), this.foliageMat);
        f.position.y = 1.05 + k * 0.55;
        f.castShadow = true;
        tree.add(f);
      }
      tree.position.set(x, 0.5, z);
      tree.scale.setScalar(s);
      tree.userData.phase = Math.random() * Math.PI * 2;
      island.add(tree);
      this.trees.push(tree);
    }

    // Rocks
    for (let i = 0; i < 7; i++) {
      const r = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.18, 0.38), 0), stoneMat);
      const a = rand(0, Math.PI * 2), d = rand(2, 5.2);
      r.position.set(Math.cos(a) * d, 0.6, Math.sin(a) * d);
      r.rotation.set(rand(0, 3), rand(0, 3), 0);
      r.castShadow = true;
      island.add(r);
    }

    // Cabin with glowing window at night
    const cabin = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: '#d9c4a0', roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#a2463a', roughness: 0.8, flatShading: true });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.2, 1.5), wallMat);
    body.position.y = 0.6;
    body.castShadow = body.receiveShadow = true;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.55, 0.9, 4), roofMat);
    roof.position.y = 1.65;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1, 1, 0.85);
    roof.castShadow = true;
    this.roofMat = roofMat;
    this.roofBase = new THREE.Color('#a2463a');
    this.windowMat = new THREE.MeshStandardMaterial({ color: '#33281a', emissive: '#ffb347', emissiveIntensity: 0 });
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.38), this.windowMat);
    win.position.set(0.35, 0.7, 0.76);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.7), new THREE.MeshStandardMaterial({ color: '#5a3a22' }));
    door.position.set(-0.4, 0.35, 0.76);
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.6, 0.22), stoneMat);
    chimney.position.set(0.5, 1.9, -0.2);
    cabin.add(body, roof, win, door, chimney);
    cabin.position.set(0.6, 0.5, 0.4);
    cabin.rotation.y = -0.35;
    this.windowLight = new THREE.PointLight('#ffb347', 0, 6, 1.5);
    this.windowLight.position.set(0.9, 1.2, 1.6);
    island.add(cabin, this.windowLight);

    // Windsock showing wind direction & strength
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), stoneMat);
    pole.position.set(-3.2, 1.6, 2.9);
    this.sockPivot = new THREE.Group();
    this.sockPivot.position.set(-3.2, 2.6, 2.9);
    const sockGeo = new THREE.CylinderGeometry(0.08, 0.17, 0.9, 10, 1, true);
    sockGeo.rotateZ(Math.PI / 2);
    sockGeo.translate(0.45, 0, 0);
    this.sock = new THREE.Mesh(sockGeo, new THREE.MeshStandardMaterial({ color: '#ff6b3d', side: THREE.DoubleSide }));
    this.sockPivot.add(this.sock);
    island.add(pole, this.sockPivot);

    // Small floating rocks orbiting the island
    this.satellites = [];
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group();
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.4, 0.25, 8), this.grassMat);
      const bottom = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 7), rockMat);
      bottom.rotation.x = Math.PI;
      bottom.position.y = -0.55;
      g.add(top, bottom);
      g.scale.setScalar(rand(0.5, 1));
      g.userData = { a: (i / 5) * Math.PI * 2, r: rand(7.5, 9), y: rand(-2.5, 1.5), speed: rand(0.03, 0.07) };
      this.scene.add(g);
      this.satellites.push(g);
    }
  }

  #initClouds() {
    this.cloudRoot = new THREE.Group();
    this.scene.add(this.cloudRoot);
    this.cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.94 });
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    this.clouds = [];
    for (let i = 0; i < 18; i++) {
      const cloud = new THREE.Group();
      const puffs = 4 + Math.floor(Math.random() * 4);
      for (let k = 0; k < puffs; k++) {
        const m = new THREE.Mesh(puffGeo, this.cloudMat);
        m.position.set((k - puffs / 2) * rand(0.7, 1), rand(-0.2, 0.5), rand(-0.6, 0.6));
        m.scale.setScalar(rand(0.8, 1.5) * (1 - Math.abs(k - puffs / 2) / puffs * 0.6));
        m.castShadow = true;
        cloud.add(m);
      }
      const a = (i / 18) * Math.PI * 2 + rand(-0.2, 0.2);
      const r = i % 3 === 0 ? rand(2, 5) : rand(5.5, 11);
      cloud.position.set(Math.cos(a) * r, rand(8.5, 11.5), Math.sin(a) * r);
      cloud.rotation.y = rand(0, Math.PI);
      cloud.scale.setScalar(0.001);
      cloud.userData = { order: Math.random(), bob: Math.random() * 10, size: rand(0.8, 1.3) };
      this.cloudRoot.add(cloud);
      this.clouds.push(cloud);
    }
    // Clouds appear in a fixed random order as cover increases
    this.clouds.sort((a, b) => a.userData.order - b.userData.order);
  }

  #initPrecipitation() {
    // Rain: line-segment streaks
    this.RAIN_N = 5000;
    const rp = new Float32Array(this.RAIN_N * 6);
    for (let i = 0; i < this.RAIN_N; i++) this.#resetDrop(rp, i, true);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3).setUsage(THREE.DynamicDrawUsage));
    rg.setDrawRange(0, 0);
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#b8d2ee', transparent: true, opacity: 0.55, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);

    // Snow: soft round sprites
    this.SNOW_N = 3500;
    const sp = new Float32Array(this.SNOW_N * 3);
    this.snowPhase = new Float32Array(this.SNOW_N);
    for (let i = 0; i < this.SNOW_N; i++) {
      sp.set([rand(-16, 16), rand(-6, 14), rand(-16, 16)], i * 3);
      this.snowPhase[i] = Math.random() * Math.PI * 2;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setDrawRange(0, 0);
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.4, 'rgba(255,255,255,0.8)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.22, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, color: '#ffffff' }));
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
  }

  #resetDrop(arr, i, randomY = false) {
    const x = rand(-16, 16), z = rand(-16, 16), y = randomY ? rand(-6, 16) : rand(14, 18);
    arr.set([x, y, z, x, y - 0.45, z], i * 6);
  }

  #initLightning() {
    this.bolt = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#f4f7ff', transparent: true, fog: false }));
    this.bolt.visible = false;
    this.scene.add(this.bolt);
    this.nextStrike = 2;
    this.strikeTime = 0;
  }

  #initPillars() {
    this.pillarRoot = new THREE.Group();
    this.scene.add(this.pillarRoot);
    this.pillarGeo = new THREE.CylinderGeometry(0.42, 0.42, 1, 6);
    this.pillarGeo.translate(0, 0.5, 0);
    this.pillars = [];
    this.selectedDay = 0;
    this.hoveredDay = -1;
  }

  #initInteraction() {
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(9, 9);
    let down = null;
    const toNdc = (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    this.canvas.addEventListener('pointermove', (e) => { toNdc(e); this.pointerActive = true; });
    this.canvas.addEventListener('pointerleave', () => { this.pointerActive = false; this.#setHover(-1); });
    this.canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      toNdc(e);
      const hit = this.#pick();
      if (hit >= 0) this.onSelectDay?.(hit);
      down = null;
    });
  }

  #pick() {
    if (!this.pillars.length) return -1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pillars.map((p) => p.mesh), false);
    return hits.length ? hits[0].object.userData.index : -1;
  }

  #setHover(i) {
    if (i === this.hoveredDay) return;
    this.hoveredDay = i;
    this.canvas.style.cursor = i >= 0 ? 'pointer' : '';
    this.onHoverDay?.(i);
    if (i < 0 && this.tooltip) this.tooltip.hidden = true;
  }

  /* ------------------------------------------------------------------ public API */

  setWeather({ type, isDay, windSpeed = 10, windDirection = 0, cloudCover = 30 }) {
    this.target = { type, isDay, wind: windSpeed, windDir: windDirection, cloud: cloudCover };
  }

  setAutoRotate(on) { this.controls.autoRotate = on; }

  /**
   * @param {Array} days  daily forecast rows
   * @param {(n:number)=>number} toCelsius  for color mapping regardless of unit system
   * @param {(d:object)=>string} tooltipHtml
   */
  setForecast(days, toCelsius, tooltipHtml) {
    for (const p of this.pillars) {
      this.pillarRoot.remove(p.group);
      p.mesh.material.dispose();
      p.label.material.map.dispose();
      p.label.material.dispose();
    }
    this.tooltipHtml = tooltipHtml;
    this.days = days;
    const maxes = days.map((d) => d.max);
    const lo = Math.min(...days.map((d) => d.min)), hi = Math.max(...maxes);
    const span = hi - lo || 1;
    const R = 10.5;
    this.pillars = days.map((d, i) => {
      // Skyline arc behind the island, ordered left-to-right from the default camera view
      const angle = THREE.MathUtils.degToRad(-62 + (i * 124) / (days.length - 1 || 1));
      const group = new THREE.Group();
      group.position.set(Math.sin(angle) * R, PILLAR_BASE_Y, -Math.cos(angle) * R);
      const color = tempToColor(toCelsius(d.max));
      const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.15, roughness: 0.35, metalness: 0.1, transparent: true, opacity: 0.92 });
      const mesh = new THREE.Mesh(this.pillarGeo, mat);
      mesh.userData.index = i;
      mesh.castShadow = true;
      mesh.scale.y = 0.01;
      const height = 1.2 + ((d.max - lo) / span) * 4.2;
      // Base marker showing the min temperature
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.18, 6), new THREE.MeshStandardMaterial({ color: tempToColor(toCelsius(d.min)), roughness: 0.6 }));
      base.position.y = -0.09;
      const label = this.#makeLabel(d.labelTop, d.labelBottom);
      label.position.y = height + 0.9;
      group.add(mesh, base, label);
      this.pillarRoot.add(group);
      return { group, mesh, label, height, angle, delay: i * 0.08, t: 0 };
    });
  }

  setSelectedDay(i) { this.selectedDay = i; }

  #makeLabel(top, bottom) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 44px system-ui, sans-serif';
    ctx.fillText(top, 128, 52);
    ctx.font = '500 38px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(235,242,255,0.9)';
    ctx.fillText(bottom, 128, 104);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    s.scale.set(2.2, 1.1, 1);
    return s;
  }

  /* ------------------------------------------------------------------ frame loop */

  #tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    const tg = this.target;
    const cur = this.current;
    const motion = this.reducedMotion ? 0.25 : 1;

    // --- sky, fog & light transitions
    const pal = SKY[tg.type] || SKY.clear;
    const [top, bottom] = tg.isDay ? pal.day : pal.night;
    this.skyTop.lerp(new THREE.Color(top), 1 - Math.exp(-2 * dt));
    this.skyBottom.lerp(new THREE.Color(bottom), 1 - Math.exp(-2 * dt));
    this.scene.fog.color.copy(this.skyBottom);
    cur.fog = damp(cur.fog, FOG_DENSITY[tg.type] ?? 0.01, 1.5, dt);
    this.scene.fog.density = cur.fog;

    cur.day = damp(cur.day, tg.isDay ? 1 : 0, 1.5, dt);
    const overcast = ['cloudy', 'fog', 'rain', 'drizzle', 'storm', 'snow'].includes(tg.type) ? 0.55 : tg.cloud / 250;
    this.sunLight.intensity = THREE.MathUtils.lerp(0.35, 2.6 * (1 - overcast), cur.day);
    this.sunLight.color.setStyle(cur.day > 0.5 ? '#fff3dc' : '#9fb4ff');
    this.sunLight.position.set(cur.day > 0.5 ? 12 : -10, 16, 8);
    this.hemi.intensity = THREE.MathUtils.lerp(0.28, 0.95, cur.day);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(0.85, 1.05, cur.day);
    const celestialVisible = !['cloudy', 'fog', 'rain', 'storm', 'snow', 'drizzle'].includes(tg.type);
    this.sunMesh.visible = celestialVisible && cur.day > 0.5;
    this.moonMesh.visible = celestialVisible && cur.day <= 0.5;
    this.stars.material.opacity = damp(this.stars.material.opacity, cur.day < 0.5 && tg.cloud < 85 ? 0.9 : 0, 1.5, dt);
    this.windowMat.emissiveIntensity = (1 - cur.day) * 2.2;
    this.windowLight.intensity = (1 - cur.day) * 4;

    // --- island float & ground cover
    this.island.position.y = Math.sin(t * 0.6) * 0.18 * motion;
    this.island.rotation.z = Math.sin(t * 0.4) * 0.012 * motion;
    cur.snow = damp(cur.snow, tg.type === 'snow' ? 1 : 0, 0.6, dt);
    const white = new THREE.Color('#f2f6fb');
    this.grassMat.color.copy(this.grassBase).lerp(white, cur.snow * 0.92);
    this.foliageMat.color.copy(this.foliageBase).lerp(white, cur.snow * 0.55);
    this.roofMat.color.copy(this.roofBase).lerp(white, cur.snow * 0.8);
    this.pond.material.color.setStyle(cur.snow > 0.5 ? '#cfe4f3' : '#3d8fd1');

    // --- wind
    const windStrength = THREE.MathUtils.clamp(tg.wind / 50, 0.05, 1);
    for (const tree of this.trees) {
      tree.rotation.z = Math.sin(t * (1.2 + windStrength * 2) + tree.userData.phase) * 0.05 * windStrength * motion;
    }
    // Wind direction is where wind comes FROM (meteorological), sock points downwind
    const sockYaw = -THREE.MathUtils.degToRad(tg.windDir + 90) + Math.PI;
    this.sockPivot.rotation.y = damp(this.sockPivot.rotation.y, sockYaw, 2, dt);
    this.sock.rotation.z = THREE.MathUtils.lerp(-1.2, -0.05, windStrength) + Math.sin(t * 6) * 0.06 * windStrength * motion;

    for (const s of this.satellites) {
      const u = s.userData;
      u.a += u.speed * dt * motion;
      s.position.set(Math.cos(u.a) * u.r, u.y + Math.sin(t * 0.8 + u.r) * 0.3, Math.sin(u.a) * u.r);
    }

    // --- clouds
    const heavy = ['cloudy', 'rain', 'storm', 'snow', 'drizzle'].includes(tg.type);
    let want = heavy ? this.clouds.length : tg.type === 'fog' ? 10 : Math.round((tg.cloud / 100) * this.clouds.length);
    if (tg.type === 'partly') want = Math.max(want, 6);
    if (tg.type === 'clear') want = Math.min(want, 3);
    this.cloudRoot.rotation.y += dt * (0.01 + windStrength * 0.05) * motion;
    this.cloudMat.color.lerp(new THREE.Color(CLOUD_COLOR[tg.type] || '#fff'), 1 - Math.exp(-1.5 * dt));
    this.clouds.forEach((c, i) => {
      const s = i < want ? c.userData.size * (heavy ? 1.25 : 1) : 0.001;
      c.scale.setScalar(damp(c.scale.x, s, 1.8, dt));
      c.visible = c.scale.x > 0.01;
      c.position.y += Math.sin(t * 0.5 + c.userData.bob) * 0.002 * motion;
    });

    // --- rain
    cur.rain = damp(cur.rain, RAIN_AMOUNT[tg.type] || 0, 1.2, dt);
    if (cur.rain < 0.02 && !RAIN_AMOUNT[tg.type]) cur.rain = 0;
    const activeDrops = Math.floor(this.RAIN_N * cur.rain);
    this.rain.geometry.setDrawRange(0, activeDrops * 2);
    if (activeDrops > 0) {
      const arr = this.rain.geometry.attributes.position.array;
      const fall = (tg.type === 'drizzle' ? 14 : 24) * dt;
      const slant = windStrength * 0.25;
      for (let i = 0; i < activeDrops; i++) {
        const o = i * 6;
        arr[o + 1] -= fall; arr[o + 4] -= fall;
        arr[o] += slant * fall * 0.3; arr[o + 3] = arr[o] - slant * 0.45;
        // splash out when below island top inside its radius, or far below
        const inside = arr[o] * arr[o] + arr[o + 2] * arr[o + 2] < 30 && arr[o + 4] < 0.6;
        if (arr[o + 4] < -7 || inside || arr[o] > 16) this.#resetDrop(arr, i);
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }

    // --- snow
    cur.snowfall = damp(cur.snowfall, tg.type === 'snow' ? 1 : 0, 1, dt);
    if (cur.snowfall < 0.02 && tg.type !== 'snow') cur.snowfall = 0;
    const flakes = Math.floor(this.SNOW_N * cur.snowfall);
    this.snow.geometry.setDrawRange(0, flakes);
    if (flakes > 0) {
      const arr = this.snow.geometry.attributes.position.array;
      for (let i = 0; i < flakes; i++) {
        const o = i * 3, ph = this.snowPhase[i];
        arr[o + 1] -= (1.2 + (ph % 1)) * dt;
        arr[o] += (Math.sin(t + ph) * 0.4 + windStrength * 0.8) * dt;
        arr[o + 2] += Math.cos(t * 0.8 + ph) * 0.3 * dt;
        const inside = arr[o] * arr[o] + arr[o + 2] * arr[o + 2] < 32 && arr[o + 1] < 0.7 && arr[o + 1] > 0;
        if (arr[o + 1] < -7 || inside || arr[o] > 16) {
          arr[o] = rand(-16, 16); arr[o + 1] = rand(12, 15); arr[o + 2] = rand(-16, 16);
        }
      }
      this.snow.geometry.attributes.position.needsUpdate = true;
    }

    // --- lightning
    if (tg.type === 'storm') {
      this.nextStrike -= dt;
      if (this.nextStrike <= 0) {
        this.#strike();
        this.nextStrike = rand(1.5, 5);
      }
    }
    if (this.strikeTime > 0) {
      this.strikeTime -= dt;
      const flicker = this.strikeTime > 0.12 || (this.strikeTime > 0.04 && this.strikeTime < 0.08);
      this.flash.intensity = flicker ? 220 : 0;
      this.bolt.visible = flicker;
      if (this.strikeTime <= 0) { this.flash.intensity = 0; this.bolt.visible = false; }
    }

    // --- forecast pillars (grow-in animation, hover/selection)
    const hover = this.pointerActive ? this.#pick() : -1;
    this.#setHover(hover);
    this.pillars.forEach((p, i) => {
      p.t = Math.min(1, p.t + dt * 1.4);
      const grow = THREE.MathUtils.smootherstep(Math.max(0, p.t - p.delay) / (1 - p.delay), 0, 1);
      const sel = i === this.selectedDay, hov = i === hover;
      p.mesh.scale.y = Math.max(0.01, p.height * grow);
      const targetScale = sel ? 1.25 : hov ? 1.12 : 1;
      p.mesh.scale.x = p.mesh.scale.z = damp(p.mesh.scale.x, targetScale, 8, dt);
      p.mesh.material.emissiveIntensity = damp(p.mesh.material.emissiveIntensity, sel ? 0.75 : hov ? 0.45 : 0.12, 8, dt);
      p.group.position.y = PILLAR_BASE_Y + Math.sin(t * 0.9 + i) * 0.12 * motion + (sel ? 0.35 : 0);
      p.label.position.y = p.mesh.scale.y + 0.9;
      p.label.material.opacity = grow;
    });

    if (hover >= 0 && this.tooltip && this.days) {
      const p = this.pillars[hover];
      const v = new THREE.Vector3(0, p.mesh.scale.y + 1.6, 0);
      p.group.localToWorld(v);
      v.project(this.camera);
      const r = this.canvas.getBoundingClientRect();
      this.tooltip.hidden = false;
      this.tooltip.innerHTML = this.tooltipHtml(this.days[hover]);
      this.tooltip.style.left = `${r.left + ((v.x + 1) / 2) * r.width}px`;
      this.tooltip.style.top = `${r.top + ((1 - v.y) / 2) * r.height}px`;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  #strike() {
    const a = rand(0, Math.PI * 2), d = rand(4, 12);
    let x = Math.cos(a) * d, z = Math.sin(a) * d, y = 10.5;
    const pts = [new THREE.Vector3(x, y, z)];
    while (y > -3) {
      y -= rand(0.6, 1.4);
      x += rand(-0.7, 0.7);
      z += rand(-0.7, 0.7);
      pts.push(new THREE.Vector3(x, y, z));
    }
    this.bolt.geometry.dispose();
    this.bolt.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.flash.position.set(x, 8, z);
    this.strikeTime = 0.2;
  }
}
