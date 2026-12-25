import * as THREE from 'https://esm.sh/three@0.165.0';
import { OrbitControls } from 'https://esm.sh/three@0.165.0/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'https://esm.sh/three@0.165.0/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'https://esm.sh/three@0.165.0/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'https://esm.sh/three@0.165.0/examples/jsm/loaders/DRACOLoader.js';

const DEFAULT_SOCKETS = {
  muzzle: [1.55, 0.14, 0],
  barrel: [0.95, 0.14, 0],
  optic: [0.05, 0.36, 0],
  stock: [-1.18, 0.06, 0],
  perk: [-0.35, 0.12, 0.12],
  laser: [0.92, 0.16, 0.12],
  underbarrel: [0.68, -0.10, 0],
  ammunition: [0.16, -0.34, 0],
  rear_grip: [-0.42, -0.30, 0]
};

const SLOT_CAMERA_TARGETS = {
  default: { pos: [0.65, 0.65, 4.75], target: [0.35, 0.02, 0] },
  muzzle: { pos: [2.25, 0.42, 2.45], target: [1.55, 0.14, 0] },
  barrel: { pos: [1.65, 0.48, 2.55], target: [0.95, 0.14, 0] },
  optic: { pos: [0.22, 0.96, 2.15], target: [0.05, 0.36, 0] },
  stock: { pos: [-1.85, 0.52, 2.55], target: [-1.18, 0.06, 0] },
  laser: { pos: [1.45, 0.40, 2.15], target: [0.92, 0.16, 0.12] },
  underbarrel: { pos: [1.15, -0.32, 2.40], target: [0.68, -0.10, 0] },
  ammunition: { pos: [0.45, -0.42, 2.55], target: [0.16, -0.34, 0] },
  rear_grip: { pos: [-0.75, -0.35, 2.35], target: [-0.42, -0.30, 0] },
  perk: { pos: [0.25, 0.65, 3.85], target: [-0.15, 0.10, 0] }
};

export class GunsmithViewer3D {
  constructor(container, onAnchorsProjected, onModelLoaded) {
    this.container = container;
    this.onAnchorsProjected = onAnchorsProjected || (() => {});
    this.onModelLoaded = onModelLoaded || (() => {});

    this.wireframe = false;
    this.turntable = false;
    this.weapon = null;
    this.equipped = {};
    this.attachmentManifest = {};
    this.attachmentCache = {};

    this.loadedModelUrl = null;
    this.isRealModel = false;
    this.loadSequence = 0;

    this.weaponPivot = new THREE.Group();
    this.weaponGroup = new THREE.Group();
    this.modelContainer = new THREE.Group();
    this.attachmentGroup = new THREE.Group();
    this.weaponGroup.add(this.modelContainer);
    this.weaponGroup.add(this.attachmentGroup);
    this.weaponPivot.add(this.weaponGroup);

    this.modelTransform = { rotationDeg: [0, 0, 0], scale: 1.0, offset: [0, 0, 0] };
    this.slotAnchors = {};
    this.loadedMeshes = [];
    this.manualHiddenMeshes = new Set();
    this.muzzleTipLocal = new THREE.Vector3(1.55, 0.14, 0);

    // Recoil & muzzle flash animation state
    this.recoilAmount = 0;
    this.flashTimer = 0;
    this.clock = new THREE.Clock();

    this.desiredCameraPos = new THREE.Vector3(...SLOT_CAMERA_TARGETS.default.pos);
    this.desiredTarget = new THREE.Vector3(...SLOT_CAMERA_TARGETS.default.target);
    this.isTransitioningCamera = false;

    // GLTF + DRACO Loader
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);

    this._initScene();
    this._initMaterials();
    this._initArmoryFloor();
    this._initMuzzleFlash();
    this._initEvents();
    this._animate();
  }

  _initScene() {
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(220, this.container.clientHeight || window.innerHeight);
    const isMobile = window.matchMedia('(pointer: coarse)').matches || window.innerHeight <= 560;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(35, width / height, 0.05, 100);
    if (window.innerHeight <= 560) {
      this.camera.position.set(0.0, 0.55, 4.45);
    } else {
      this.camera.position.set(...SLOT_CAMERA_TARGETS.default.pos);
    }

    this.renderer = new THREE.WebGLRenderer({
      antialias: !isMobile || (window.devicePixelRatio || 1) < 2,
      alpha: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
    this.renderer.shadowMap.enabled = !isMobile;
    if (!isMobile) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.28;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.touchAction = 'none';

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    // Procedural PBR Studio IBL via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    pmrem.dispose();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 1.4;
    this.controls.maxDistance = 8.5;
    this.controls.maxPolarAngle = Math.PI * 0.78;
    this.controls.minPolarAngle = Math.PI * 0.10;
    if (window.innerHeight <= 560) {
      this.controls.target.set(0.0, 0.02, 0);
    } else {
      this.controls.target.set(...SLOT_CAMERA_TARGETS.default.target);
    }

    this.controls.addEventListener('start', () => {
      this.isTransitioningCamera = false;
    });

    // 3-Point Armory Lighting Rig tuned for dark PBR gunmetal
    const hemi = new THREE.HemisphereLight(0xe2eeff, 0x1e2636, 0.85);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 2.7);
    keyLight.position.set(2.8, 5.2, 4.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    // Crisp cyan-white back rim light to pop gunmetal edges off the backdrop
    const rimLight = new THREE.DirectionalLight(0x88d8ff, 2.5);
    rimLight.position.set(-3.0, 2.8, -4.2);
    this.scene.add(rimLight);

    // Warm low fill light to lift dark undersides
    const warmFill = new THREE.DirectionalLight(0xfbbf24, 1.05);
    warmFill.position.set(-1.6, -2.4, 3.4);
    this.scene.add(warmFill);

    this.scene.add(this.weaponPivot);
  }

  _initMaterials() {
    this.mats = {
      gunmetal: new THREE.MeshStandardMaterial({ color: 0x3a424d, metalness: 0.85, roughness: 0.32, envMapIntensity: 1.35 }),
      darkAlloy: new THREE.MeshStandardMaterial({ color: 0x252c36, metalness: 0.78, roughness: 0.38, envMapIntensity: 1.35 }),
      polymer: new THREE.MeshStandardMaterial({ color: 0x242930, metalness: 0.1, roughness: 0.78, envMapIntensity: 1.15 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x6c7682, metalness: 0.92, roughness: 0.25, envMapIntensity: 1.4 }),
      fdeBronze: new THREE.MeshStandardMaterial({ color: 0x9c7e4e, metalness: 0.62, roughness: 0.34, envMapIntensity: 1.35 }),
      laserGreen: new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      laserRed: new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      laserCyan: new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    };
  }

  _initArmoryFloor() {
    const floorGroup = new THREE.Group();
    floorGroup.position.y = -1.18;

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(3.8, 64),
      new THREE.MeshStandardMaterial({
        color: 0x101620,
        metalness: 0.75,
        roughness: 0.32,
        transparent: true,
        opacity: 0.72
      })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.receiveShadow = true;
    floorGroup.add(disc);

    const ringSpecs = [
      { r1: 1.45, r2: 1.48, color: 0xf5b93b, op: 0.22 },
      { r1: 2.35, r2: 2.37, color: 0x38bdf8, op: 0.16 },
      { r1: 3.3, r2: 3.32, color: 0x94a3b8, op: 0.1 }
    ];
    for (const rs of ringSpecs) {
      const rMesh = new THREE.Mesh(
        new THREE.RingGeometry(rs.r1, rs.r2, 72),
        new THREE.MeshBasicMaterial({ color: rs.color, side: THREE.DoubleSide, transparent: true, opacity: rs.op })
      );
      rMesh.rotation.x = -Math.PI / 2;
      rMesh.position.y = 0.005;
      floorGroup.add(rMesh);
    }

    const grid = new THREE.GridHelper(7.2, 16, 0x263244, 0x141b26);
    grid.position.y = 0.002;
    grid.material.transparent = true;
    grid.material.opacity = 0.35;
    floorGroup.add(grid);

    this.scene.add(floorGroup);
  }

  _initMuzzleFlash() {
    this.flashGroup = new THREE.Group();
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd27d,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.52, 8), flashMat);
    cone.rotation.z = -Math.PI / 2;
    cone.position.x = 0.24;
    this.flashGroup.add(cone);

    const star1 = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.16), coreMat);
    star1.position.x = 0.14;
    const star2 = star1.clone();
    star2.rotation.x = Math.PI / 2;
    this.flashGroup.add(star1, star2);

    this.flashLight = new THREE.PointLight(0xffb44c, 0, 5.5);
    this.flashLight.position.set(0.18, 0, 0);
    this.flashGroup.add(this.flashLight);

    this.flashGroup.visible = false;
    this.weaponGroup.add(this.flashGroup);
  }

  _initEvents() {
    this.resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(() => this.resize());
    });
    this.resizeObserver.observe(this.container);
  }

  resize() {
    if (!this.container || !this.renderer) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  setAttachmentManifest(manifest) {
    this.attachmentManifest = manifest?.attachments || {};
  }

  setWireframe(enabled) {
    this.wireframe = Boolean(enabled);
    Object.values(this.mats).forEach((m) => {
      if ('wireframe' in m) m.wireframe = this.wireframe;
    });
    this.modelContainer.traverse((obj) => {
      if (obj.isMesh && obj.material) {
        const arr = Array.isArray(obj.material) ? obj.material : [obj.material];
        arr.forEach((m) => {
          if ('wireframe' in m) m.wireframe = this.wireframe;
        });
      }
    });
    this.attachmentGroup.traverse((obj) => {
      if (obj.isMesh && obj.material) {
        const arr = Array.isArray(obj.material) ? obj.material : [obj.material];
        arr.forEach((m) => {
          if ('wireframe' in m) m.wireframe = this.wireframe;
        });
      }
    });
  }

  setTurntable(enabled) {
    this.turntable = Boolean(enabled);
  }

  triggerTestFire() {
    const isSniper = this.weapon?.archetype === 'SNIPER';
    this.recoilAmount = isSniper ? 1.35 : 0.72;
    this.flashTimer = 0.085;
    this.flashGroup.visible = true;
    this.flashGroup.rotation.x = Math.random() * Math.PI;
    this.flashLight.intensity = 6.0;
  }

  resetCamera() {
    this.focusSlot('default');
  }

  focusSlot(slot) {
    if (slot === 'default' || !this.slotAnchors[slot]) {
      if (window.innerHeight <= 560) {
        this.desiredCameraPos.set(0.0, 0.55, 4.45);
        this.desiredTarget.set(0.0, 0.02, 0);
      } else {
        const preset = SLOT_CAMERA_TARGETS.default;
        this.desiredCameraPos.set(...preset.pos);
        this.desiredTarget.set(...preset.target);
      }
    } else {
      const a = this.slotAnchors[slot];
      this.desiredTarget.set(a.x, a.y, a.z);
      const offsetX = slot === 'stock' ? -0.65 : slot === 'muzzle' ? 0.65 : 0.25;
      const offsetY = slot === 'optic' ? 0.55 : slot === 'underbarrel' || slot === 'ammunition' ? -0.25 : 0.28;
      this.desiredCameraPos.set(a.x + offsetX, a.y + offsetY, 2.35);
    }
    this.isTransitioningCamera = true;
  }

  /* Calibration API */
  setModelTransform(transform) {
    if (!transform) return;
    this.modelTransform = {
      rotationDeg: [...(transform.rotationDeg || [0, 0, 0])],
      scale: typeof transform.scale === 'number' ? transform.scale : 1.0,
      offset: [...(transform.offset || [0, 0, 0])]
    };
    this._applyModelTransform();
  }

  _applyModelTransform() {
    const [rx, ry, rz] = this.modelTransform.rotationDeg;
    const [ox, oy, oz] = this.modelTransform.offset;
    const s = this.modelTransform.scale || 1.0;

    this.modelContainer.rotation.set(
      THREE.MathUtils.degToRad(rx),
      THREE.MathUtils.degToRad(ry),
      THREE.MathUtils.degToRad(rz)
    );
    this.modelContainer.scale.setScalar(s);
    this.modelContainer.position.set(ox, oy, oz);
  }

  setSlotSocket(slot, coords) {
    if (!Array.isArray(coords) || coords.length < 3) return;
    this.slotAnchors[slot] = new THREE.Vector3(coords[0], coords[1], coords[2]);
    if (slot === 'muzzle') {
      this.muzzleTipLocal.copy(this.slotAnchors.muzzle);
      this.flashGroup.position.copy(this.muzzleTipLocal);
    }
    if (this.isRealModel) {
      this._syncRealAttachments();
    }
  }

  getMeshList() {
    return this.loadedMeshes.map((item, idx) => ({
      index: idx,
      name: item.name,
      visible: item.mesh.visible
    }));
  }

  setMeshVisible(name, visible) {
    if (visible) this.manualHiddenMeshes.delete(name);
    else this.manualHiddenMeshes.add(name);
    this._applyMeshVisibility();
  }

  getCalibrationConfig() {
    const sockets = {};
    for (const [k, v] of Object.entries(this.slotAnchors)) {
      sockets[k] = [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
    }
    return {
      modelTransform: {
        rotationDeg: [...this.modelTransform.rotationDeg],
        scale: +this.modelTransform.scale.toFixed(2),
        offset: this.modelTransform.offset.map((n) => +n.toFixed(2))
      },
      modelSockets: sockets,
      hiddenMeshes: Array.from(this.manualHiddenMeshes)
    };
  }

  updateWeapon(weapon, equipped = {}) {
    const weaponChanged = !this.weapon || this.weapon.id !== weapon.id || this.loadedModelUrl !== (weapon.modelUrl || null);
    this.weapon = weapon;
    this.equipped = { ...equipped };

    if (!weaponChanged && this.isRealModel) {
      this._applyMeshVisibility();
      this._syncRealAttachments();
      return;
    }

    this.manualHiddenMeshes.clear();
    this._initSocketsFromWeapon(weapon);

    if (weapon?.modelUrl) {
      this._loadRealModel(weapon);
    } else {
      this.loadedModelUrl = null;
      this.isRealModel = false;
      this._rebuildProceduralFallback();
    }
  }

  _initSocketsFromWeapon(weapon) {
    const src = weapon?.modelSockets || DEFAULT_SOCKETS;
    this.slotAnchors = {};
    for (const [slot, def] of Object.entries(DEFAULT_SOCKETS)) {
      const c = src[slot] || def;
      this.slotAnchors[slot] = new THREE.Vector3(c[0], c[1], c[2]);
    }
    this.muzzleTipLocal.copy(this.slotAnchors.muzzle);
    this.flashGroup.position.copy(this.muzzleTipLocal);
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
    }
  }

  _enhanceLoadedMaterials(root) {
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (!m) return;
        if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
        if (m.emissiveMap) m.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        if ('envMapIntensity' in m) m.envMapIntensity = 1.35;
        if ('wireframe' in m) m.wireframe = this.wireframe;
        m.needsUpdate = true;
      });
    });
  }

  _loadRealModel(weapon) {
    const seq = ++this.loadSequence;
    this.loadedModelUrl = weapon.modelUrl;

    this.gltfLoader.load(
      weapon.modelUrl,
      (gltf) => {
        if (seq !== this.loadSequence) return;

        this._clearGroup(this.modelContainer);
        this._clearGroup(this.attachmentGroup);
        this.loadedMeshes = [];

        const root = gltf.scene;
        this._enhanceLoadedMaterials(root);

        // Auto-normalize: compute Box3, center on (0,0,0), scale longest dimension to 3.2 units
        const box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const normScale = 3.2 / maxDim;

        const normWrapper = new THREE.Group();
        root.position.set(-center.x, -center.y, -center.z);
        normWrapper.add(root);
        normWrapper.scale.setScalar(normScale);
        this.modelContainer.add(normWrapper);

        // Collect sub-meshes for calibration inspection and hideMeshes support
        let unnamedIdx = 1;
        root.traverse((obj) => {
          if (obj.isMesh) {
            const mName = obj.name || `mesh_${unnamedIdx++}`;
            this.loadedMeshes.push({ name: mName, mesh: obj });
          }
        });

        this.isRealModel = true;
        this.setModelTransform(weapon.modelTransform || { rotationDeg: [0, 0, 0], scale: 1.0, offset: [0, 0, 0] });
        this._applyMeshVisibility();
        this._syncRealAttachments();
        this.onModelLoaded({ isRealModel: true, meshes: this.getMeshList(), weapon });
      },
      undefined,
      (err) => {
        if (seq !== this.loadSequence) return;
        console.warn(`[viewer3d] Failed to load ${weapon.modelUrl}, falling back to procedural:`, err);
        this.isRealModel = false;
        this._rebuildProceduralFallback();
        this.onModelLoaded({ isRealModel: false, meshes: [], weapon });
      }
    );
  }

  _applyMeshVisibility() {
    if (!this.isRealModel) return;
    const attHidden = new Set();
    for (const [slot, attId] of Object.entries(this.equipped)) {
      if (!attId) continue;
      const att = this.weapon?.attachments?.[slot]?.find((a) => a.id === attId);
      if (Array.isArray(att?.hideMeshes)) {
        att.hideMeshes.forEach((n) => attHidden.add(n));
      }
    }
    for (const item of this.loadedMeshes) {
      item.mesh.visible = !this.manualHiddenMeshes.has(item.name) && !attHidden.has(item.name);
    }
  }

  _loadAttachmentModel(url) {
    if (this.attachmentCache[url]) {
      return Promise.resolve(this.attachmentCache[url].clone(true));
    }
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          const root = gltf.scene;
          this._enhanceLoadedMaterials(root);
          const box = new THREE.Box3().setFromObject(root);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z, 0.001);

          const wrap = new THREE.Group();
          root.position.set(-center.x, -center.y, -center.z);
          wrap.add(root);
          wrap.scale.setScalar(1.0 / maxDim);

          this.attachmentCache[url] = wrap;
          resolve(wrap.clone(true));
        },
        undefined,
        reject
      );
    });
  }

  _syncRealAttachments() {
    this._clearGroup(this.attachmentGroup);
    if (!this.weapon) return;

    const currentWeaponId = this.weapon.id;

    for (const [slot, attId] of Object.entries(this.equipped)) {
      if (!attId) continue;
      const att = this.weapon.attachments?.[slot]?.find((a) => a.id === attId);
      if (!att || !att.visualType) continue;

      const anchor = this.slotAnchors[slot];
      if (!anchor) continue;

      // Laser beam visual for laser attachments
      if (slot === 'laser') {
        const beamMat =
          att.visualType === 'laser_green'
            ? this.mats.laserGreen
            : att.visualType === 'laser_red'
            ? this.mats.laserRed
            : this.mats.laserCyan;
        const beamLen = 2.6;
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.011, beamLen, 8), beamMat);
        beam.rotation.z = Math.PI / 2;
        beam.position.set(anchor.x + beamLen / 2, anchor.y, anchor.z);
        this.attachmentGroup.add(beam);
        continue;
      }

      // Mount real GLB/glTF attachment model if available in manifest
      const entry = this.attachmentManifest[att.visualType];
      if (entry?.modelUrl) {
        this._loadAttachmentModel(entry.modelUrl)
          .then((clone) => {
            if (!this.weapon || this.weapon.id !== currentWeaponId || this.equipped[slot] !== attId) return;
            const holder = new THREE.Group();
            holder.position.copy(anchor);
            const [rx, ry, rz] = entry.rotationDeg || [0, 0, 0];
            holder.rotation.set(
              THREE.MathUtils.degToRad(rx),
              THREE.MathUtils.degToRad(ry),
              THREE.MathUtils.degToRad(rz)
            );
            const scale = entry.scale || 0.35;
            holder.scale.setScalar(scale);
            holder.add(clone);
            this.attachmentGroup.add(holder);
          })
          .catch(() => {
            // Silently ignore if an optional attachment model fails
          });
      }
    }
  }

  _rebuildProceduralFallback() {
    this._clearGroup(this.modelContainer);
    this._clearGroup(this.attachmentGroup);
    this.loadedMeshes = [];

    const fallback = new THREE.Group();
    const rec = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.28, 0.16), this.mats.gunmetal);
    rec.position.set(0, 0.1, 0);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.2, 16), this.mats.steel);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0.95, 0.14, 0);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.22, 0.12), this.mats.polymer);
    stock.position.set(-0.92, 0.08, 0);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.48, 0.09), this.mats.polymer);
    mag.position.set(0.18, -0.26, 0);
    mag.rotation.z = 0.15;
    fallback.add(rec, bar, stock, mag);

    this.modelContainer.add(fallback);
    this.setModelTransform({ rotationDeg: [0, 0, 0], scale: 1.0, offset: [0, 0, 0] });
    this._initSocketsFromWeapon(this.weapon);
  }

  _projectAnchors() {
    if (!this.onAnchorsProjected || !this.renderer) return;
    // Skip expensive 2D callout DOM projection on compact mobile landscape (uses docked Bottom Slot Strip)
    if (window.innerHeight <= 560) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width <= 0 || height <= 0) return;

    this.weaponGroup.updateMatrixWorld(true);
    const projected = {};
    const tempV = new THREE.Vector3();

    for (const [slot, localPos] of Object.entries(this.slotAnchors)) {
      tempV.copy(localPos).applyMatrix4(this.weaponGroup.matrixWorld);
      tempV.project(this.camera);
      const visible = tempV.z >= -1 && tempV.z <= 1;
      projected[slot] = {
        x: (tempV.x * 0.5 + 0.5) * width,
        y: (-tempV.y * 0.5 + 0.5) * height,
        visible
      };
    }

    this.onAnchorsProjected(projected, width, height);
  }

  _animate() {
    requestAnimationFrame(() => this._animate());

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    const hoverY = Math.sin(elapsed * 1.45) * 0.015;
    if (this.turntable) {
      this.weaponPivot.rotation.y += dt * 0.42;
    }

    if (this.recoilAmount > 0.001) {
      this.recoilAmount = THREE.MathUtils.lerp(this.recoilAmount, 0, Math.min(1, dt * 12));
    } else {
      this.recoilAmount = 0;
    }

    this.weaponPivot.position.set(-this.recoilAmount * 0.18, hoverY + this.recoilAmount * 0.03, 0);
    this.weaponPivot.rotation.z = this.recoilAmount * 0.14;

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.flashGroup.visible = false;
        this.flashLight.intensity = 0;
      }
    }

    if (this.isTransitioningCamera) {
      this.camera.position.lerp(this.desiredCameraPos, 0.085);
      this.controls.target.lerp(this.desiredTarget, 0.085);
      if (
        this.camera.position.distanceTo(this.desiredCameraPos) < 0.025 &&
        this.controls.target.distanceTo(this.desiredTarget) < 0.025
      ) {
        this.isTransitioningCamera = false;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._projectAnchors();
  }
}
