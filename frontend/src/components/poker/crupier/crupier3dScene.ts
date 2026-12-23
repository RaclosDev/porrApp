/* eslint-disable @typescript-eslint/ban-ts-comment -- escena generada desde el visor de Blender; three.js sin tipar a mano */
// @ts-nocheck
// Generado con audit/crupier-3d/to_app.py a partir de viewer.js: escena three.js con trazo por deteccion de bordes.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Monta el crupier 3D dentro de `host` y devuelve como animarlo y como desmontarlo. */
export async function mountCrupier3D(host, opts) {
  // El lienzo puede cambiar de caja (attach/detach) para reutilizar la escena entre pantallas.
  let dead = false;
  opts.signal?.addEventListener('abort', () => {
    dead = true;
  });

  const scene = new THREE.Scene();
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
  host.appendChild(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(25, 1, 0.1, 100);
  const SOLO = !opts.scene;
  const ZOOM = {
    head: [0.15, 2.75, 0, 7.6],
    tie: [0, 1.5, 0, 5.6],
    hands: [0, 0.6, 0.8, 5.5],
    body: [0, 1.1, 0, 7.5],
  }[opts.zoom];
  const TARGET = opts.target
    ? new THREE.Vector3(...opts.target)
    : ZOOM
      ? new THREE.Vector3(ZOOM[0], ZOOM[1], ZOOM[2])
      : SOLO
        ? new THREE.Vector3(0, 2.1, 0)
        : new THREE.Vector3(-0.75, 1.85, 0.4);
  let DIST = opts.dist ?? (ZOOM ? ZOOM[3] : SOLO ? 13 : 13.6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(TARGET);
  controls.enablePan = false;
  controls.enabled = !!opts.orbit;
  controls.enableZoom = false;
  controls.enableDamping = true;
  function setCam(az, pol) {
    camera.position.set(
      TARGET.x + DIST * Math.sin(pol) * Math.sin(az),
      TARGET.y + DIST * Math.cos(pol),
      TARGET.z + DIST * Math.sin(pol) * Math.cos(az),
    );
    controls.update();
  }
  const AZ0 = 0.0,
    POL0 = 1.36;
  setCam(AZ0, POL0);
  controls.minAzimuthAngle = -0.4;
  controls.maxAzimuthAngle = 0.4;
  controls.minPolarAngle = 1.15;
  controls.maxPolarAngle = 1.5;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xffe4c8, 1.25));
  const sun = new THREE.DirectionalLight(0xffffff, 1.9);
  sun.position.set(3.5, 7, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 1.5;
  sun.shadow.intensity = 0.4;
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -5, near: 1, far: 40 });
  scene.add(sun);

  const ramp = new Uint8Array([220, 255]);
  const gradient = new THREE.DataTexture(ramp, 2, 1, THREE.RedFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  const res = { value: new THREE.Vector2(1000, 800) };
  // Trazo por deteccion de bordes en pantalla: pase de color + pase de identificadores + filtro.
  const inkK = { value: 90 }; // radio de la cabeza en pantalla (px): el trazo va en proporcion
  const rtC = new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType });
  // Dónde hay algún borde, a la octava parte: el filtro del trazo, que es lo caro, solo busca cerca de ellos.
  const TILE = 8;
  const rtE = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
  const rtI = new THREE.WebGLRenderTarget(4, 4, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const edges = new THREE.ShaderMaterial({
    uniforms: { tI: { value: rtI.texture }, res },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
uniform sampler2D tI; uniform vec2 res;
void main(){
  ivec2 o = ivec2(gl_FragCoord.xy) * ${TILE}, top = ivec2(res) - 1; vec3 a = texelFetch(tI, min(o, top), 0).rgb; float e = 0.0;
  for (int y = 0; y <= ${TILE}; y++) for (int x = 0; x <= ${TILE}; x++)
    if (distance(texelFetch(tI, min(o + ivec2(x, y), top), 0).rgb, a) > 0.002) e = 1.0;
  gl_FragColor = vec4(e);
}`,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
  const post = new THREE.ShaderMaterial({
    uniforms: {
      tC: { value: rtC.texture },
      tI: { value: rtI.texture },
      tE: { value: rtE.texture },
      res,
      k: inkK,
      halo: { value: 1 },
      ink: { value: new THREE.Color(0x2a160b) },
    },
    vertexShader:
      'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
uniform sampler2D tC, tI, tE; uniform vec2 res; uniform float k, halo; uniform vec3 ink; varying vec2 vUv;
void main(){
  vec4 col = texture2D(tC, vUv); vec3 id = texture2D(tI, vUv).rgb; bool bg = dot(id, id) < 1e-6;
  float r = max(0.066 * k, 1.5), ri = max(0.039 * k, 1.0), rh = r + 0.085 * k, dOut = 1e3, dIn = 1e3;
  vec2 reach = 0.5 * vec2((halo > 0.0 ? rh : r) + ${TILE}.0) / res; float near = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) near += texture2D(tE, vUv + vec2(x, y) * reach).r;
  if (near == 0.0) {
    gl_FragColor = bg ? col : vec4(col.rgb / max(col.a, 1e-4), 1.0);
    #include <colorspace_fragment>
    return;
  }
  for (int j = 1; j <= 8; j++) { float rr = r * float(j) / 8.0;
    for (int i = 0; i < 16; i++) { float a = 6.2831853 * (float(i) + 0.5 * float(j)) / 16.0;
      vec3 q = texture2D(tI, vUv + vec2(cos(a), sin(a)) * rr / res).rgb; if (distance(q, id) > 0.002) { if (bg || dot(q, q) < 1e-6) dOut = min(dOut, rr); else dIn = min(dIn, rr); } } }
  float ai = max(1.0 - smoothstep(r * 0.8, r, dOut), 1.0 - smoothstep(ri * 0.7, ri, dIn));
  float ah = 0.0;
  if (bg && halo > 0.0) { float hmin = 1e3;
    for (int j = 1; j <= 6; j++) { float rr = r + (rh - r) * float(j) / 6.0;
      for (int i = 0; i < 20; i++) { float a = 6.2831853 * (float(i) + 0.5 * float(j)) / 20.0;
        vec3 q = texture2D(tI, vUv + vec2(cos(a), sin(a)) * rr / res).rgb; if (dot(q, q) > 1e-6) hmin = min(hmin, rr); } }
    ah = 1.0 - smoothstep(rh - (rh - r) / 3.0, rh, hmin); }
  ah *= halo;
  vec4 o = bg ? col + (1.0 - col.a) * vec4(ah) : vec4(col.rgb / max(col.a, 1e-4), 1.0);   // premultiplicado
  gl_FragColor = mix(o, vec4(ink, 1.0), ai);
  #include <colorspace_fragment>
}`,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
  const postScene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post);
  postScene.add(quad);
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // Piel de la cabeza: plana con media luna de sombra abajo a la izquierda EN PANTALLA (no se rompe al girar).
  const skinMat = (col) =>
    new THREE.ShaderMaterial({
      uniforms: {
        c: { value: col.clone().multiplyScalar(1.0) },
        s1: { value: new THREE.Color(0xfec682) },
        s2: { value: new THREE.Color(0xfdb675) },
      },
      vertexShader:
        'varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'uniform vec3 c, s1, s2; varying vec3 vN; void main(){ float d = dot(normalize(vN), normalize(vec3(-0.66, -0.70, 0.28))); vec3 o = mix(c, s1, smoothstep(0.80, 0.815, d)); o = mix(o, s2, smoothstep(0.875, 0.89, d)); gl_FragColor = vec4(o, 1.0); }',
    });
  // Confeti: papelitos sin trazo que caen al celebrar.
  const confetti = { n: 90, t: 9, life: 3.2, p: [], mesh: null };
  {
    const g = new THREE.PlaneGeometry(0.11, 0.17);
    confetti.mesh = new THREE.InstancedMesh(
      g,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      confetti.n,
    );
    const cols = [0xe03b27, 0xf5b83d, 0x3d8fd9, 0x4e9a51, 0xf28ab2, 0xffffff];
    const c = new THREE.Color();
    for (let i = 0; i < confetti.n; i++) {
      confetti.mesh.setColorAt(i, c.set(cols[i % cols.length]));
      confetti.p.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, w: 0, ph: 0 });
    }
    confetti.mesh.visible = false;
    confetti.mesh.frustumCulled = false;
    scene.add(confetti.mesh);
  }
  function burst() {
    confetti.t = 0;
    let sd = 7;
    const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (const q of confetti.p) {
      const a = rnd() * Math.PI * 2,
        v = 1.2 + rnd() * 2.6;
      q.x = (rnd() - 0.5) * 0.8;
      q.y = 3.6 + rnd() * 0.4;
      q.z = 0.6;
      q.vx = Math.cos(a) * v;
      q.vz = Math.sin(a) * v * 0.5;
      q.vy = 3.5 + rnd() * 4.5;
      q.r = rnd() * 6;
      q.w = (rnd() - 0.5) * 14;
      q.ph = rnd() * 6;
    }
  }
  const cM = new THREE.Matrix4(),
    cQ = new THREE.Quaternion(),
    cE = new THREE.Euler(),
    cS = new THREE.Vector3(),
    cP = new THREE.Vector3();
  function stepConfetti(dt) {
    if (confetti.t >= confetti.life) return;
    confetti.t += dt;
    const fade = Math.min(1, (confetti.life - confetti.t) / 0.5);
    confetti.p.forEach((q, i) => {
      q.vy -= 9.0 * dt;
      q.vx *= 1 - 1.2 * dt;
      q.vz *= 1 - 1.2 * dt;
      if (q.vy < -2.2) q.vy = -2.2;
      q.x += (q.vx + Math.sin(confetti.t * 5 + q.ph) * 0.6) * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      q.r += q.w * dt;
      cE.set(q.r, q.r * 0.7, q.ph);
      cQ.setFromEuler(cE);
      cS.setScalar(Math.max(fade, 0.001));
      cM.compose(cP.set(q.x, q.y, q.z), cQ, cS);
      confetti.mesh.setMatrixAt(i, cM);
    });
    confetti.mesh.instanceMatrix.needsUpdate = true;
  }
  const meshes = [];
  const idMats = new Map();
  function idMat(key) {
    if (!idMats.has(key)) {
      const i = idMats.size + 1;
      idMats.set(
        key,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color().setRGB(
            (((i * 67) % 251) + 3) / 255,
            (((i * 29) % 241) + 3) / 255,
            (((i * 113) % 239) + 3) / 255,
            THREE.LinearSRGBColorSpace,
          ),
          side: THREE.DoubleSide,
        }),
      );
    }
    return idMats.get(key);
  }
  const NOID = /^(ink|eye|mouth|tongue|cheek|skinshade|headshade2?|vestshade)_nol$/,
    HIDE = /^(vline|sisa|collar|headshade)/;
  function idKey(n) {
    let m;
    if (/^(torso|shirt|shcap|sleeve|collar)/.test(n)) return 'white';
    if (/^tie_wing/.test(n)) return 'tie';
    if ((m = n.match(/^(palm|knuckle\d*|thumb|finger\d*|fpalm|ffinger\d*|fthumb|fgrip)_(L|R)/)))
      return 'hand_' + m[2];
    return n.replace(/_back$/, '');
  }
  function render() {
    // Lo que esta encogido a nada (objetos guardados, la mano que no toca) no se pinta: si no, el trazo le dibuja un punto.
    for (const m of meshes) {
      const e = m.matrixWorld.elements;
      m.visible = Math.hypot(e[0], e[1], e[2]) > 0.02;
    }
    renderer.setRenderTarget(rtC);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    for (const m of meshes) {
      m.userData.v = m.visible;
      if (m.userData.noId) m.visible = false;
      else m.material = m.userData.idMat;
    }
    confetti.mesh.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(rtI);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.shadowMap.autoUpdate = true;
    for (const m of meshes) {
      m.visible = m.userData.v;
      m.material = m.userData.colMat;
    }
    confetti.mesh.visible = confetti.t < confetti.life;
    quad.material = edges;
    renderer.setRenderTarget(rtE);
    renderer.render(postScene, postCam);
    quad.material = post;
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
  }
  const state = {
    mixer: null,
    clips: {},
    current: null,
    idle: null,
    hats: [],
    hatIndex: 0,
    force: false,
    look: new THREE.Vector2(),
    lookNow: new THREE.Vector2(),
    headBone: null,
    busyUntil: 0,
  };
  const gltf = opts.data
    ? await new GLTFLoader().parseAsync(await opts.data(), '')
    : await new GLTFLoader().loadAsync(opts.url);
  if (dead) return null;
  const root = gltf.scene;
  scene.add(root);
  if (opts.hide) {
    const rm = [];
    root.traverse((o) => {
      if (opts.hide.test(o.name)) rm.push(o);
    });
    rm.forEach((o) => o.removeFromParent());
  }
  if (opts.halo === false) post.uniforms.halo.value = 0;
  // Mesa recta de lado a lado: tapete plano hasta la camara y canto de madera delante del crupier.
  if (opts.flatTable) {
    const rm = [];
    root.traverse((o) => {
      if (/^table/.test(o.name)) rm.push(o);
    });
    rm.forEach((o) => o.removeFromParent());
    const mk = (geo, col, name, mat, y, z) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col }));
      m.material.name = mat;
      m.name = name;
      m.position.set(0, y, z);
      root.add(m);
      return m;
    };
    mk(new THREE.PlaneGeometry(400, 60), 0x2f8a4c, 'tablefelt', 'felt', 0.2, 31.2).rotation.x =
      -Math.PI / 2;
    mk(new THREE.BoxGeometry(400, 0.22, 0.34), 0x9a6230, 'tablerim', 'wood', 0.15, 1.07);
  }
  if (SOLO) {
    const rm = [];
    root.traverse((o) => {
      if (/^(table|chips|card|chair|sign|pin)/.test(o.name)) rm.push(o);
    });
    rm.forEach((o) => o.removeFromParent());
  }
  root.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material.name,
      col = o.material.color.clone(),
      flat = /_nol$/.test(name) || name === 'felt'; // tapete plano: casa con el verde de la tarjeta
    o.material = flat
      ? new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })
      : new THREE.MeshToonMaterial({ color: col, gradientMap: gradient, side: THREE.DoubleSide });
    if (o.name === 'head' || (o.parent && o.parent.name === 'head' && name === 'skin'))
      o.material = skinMat(col);
    o.material.name = name;
    o.castShadow = !flat;
    o.receiveShadow =
      !flat && /^(felt|wood|woodD|red|cream)$/.test(name) && /^(table|chair|sign)/.test(o.name);
    o.frustumCulled = false;
    const pm =
        o.parent.isGroup &&
        !o.parent.isBone &&
        o.parent.children.length > 1 &&
        o.parent.children.every((c) => c.isMesh),
      base = pm ? o.parent.name : o.name;
    if (HIDE.test(base)) {
      o.visible = false;
      return;
    }
    o.userData.colMat = o.material;
    o.userData.noId = NOID.test(name);
    o.userData.idMat = idMat(idKey(base));
    meshes.push(o);
  });
  state.hats.push(null);
  ['Hat_Visor', 'Hat_Top', 'Hat_Crown'].forEach((n) => {
    const h = root.getObjectByName(n);
    if (h) {
      h.visible = false;
      state.hats.push(h);
    }
  });
  state.headBone = root.getObjectByName('head');

  if (gltf.animations.length) {
    state.mixer = new THREE.AnimationMixer(root);
    for (const c of gltf.animations) state.clips[c.name] = c;
    if (state.clips.Idle) {
      state.idle = state.mixer.clipAction(state.clips.Idle);
      state.idle.play();
    }
    state.mixer.addEventListener('finished', (e) => {
      if (state.idle) {
        state.idle.reset().play();
        e.action.crossFadeTo(state.idle, 0.25, false);
      }
      state.current = null;
    });
  }
  function play(name) {
    const clip = state.clips[name];
    if (!clip || !state.mixer) return;
    const a = state.mixer.clipAction(clip);
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    if (state.current && state.current !== a) state.current.stop();
    if (state.idle) state.idle.crossFadeTo(a, 0.12, false);
    a.play();
    state.current = a;
  }
  function setBase(name, now) {
    const c = state.clips[name];
    if (!c || !state.mixer) return;
    const a = state.mixer.clipAction(c);
    if (state.idle === a) return;
    a.reset().play();
    if (now) state.idle?.stop();
    else if (state.idle) {
      state.idle.crossFadeTo(a, 0.5, false);
      state.busyUntil = performance.now() + 600;
    }
    state.idle = a;
  }
  // Encaja al crupier en una caja del lienzo (fracciones, y desde arriba): la cabeza arriba y el borde de la mesa al 73 % de su alto.
  function applyFit() {
    const b = state.fitBox;
    if (!b) return;
    const th = 2 * Math.tan((camera.fov * Math.PI) / 360);
    DIST = 3.55 / (th * 0.66 * b.h);
    const f = b.y + b.h * 0.73; // deja sitio abajo para fichas y cartas
    TARGET.set(-(b.x + b.w / 2 - 0.5) * th * DIST * camera.aspect, 0.35 - (0.5 - f) * th * DIST, 0);
    controls.target.copy(TARGET);
    setCam(AZ0, POL0);
  }
  const clock = new THREE.Clock();
  const qLook = new THREE.Quaternion(),
    eLook = new THREE.Euler();
  let raf = 0;
  let paused = false;
  let drawnAt = 0;
  /** En reposo basta con 30 fotogramas por segundo; los gestos, los cambios de postura y la mirada, a 60. */
  const step = () => {
    const moving =
      state.current ||
      state.confettiAt != null ||
      confetti.t < confetti.life ||
      performance.now() < state.busyUntil ||
      state.look.distanceTo(state.lookNow) > 0.02;
    return 1000 / (moving ? 60 : 30);
  };
  function frame(now = performance.now()) {
    if (dead || paused) return;
    // Un poco antes de su hora: la pantalla no cae justo en el múltiplo y si no se saltaría uno de más.
    if (now - drawnAt < step() - 4) {
      raf = requestAnimationFrame(frame);
      return;
    }
    drawnAt = now;
    const dt = Math.min(clock.getDelta(), 0.05);
    if (state.mixer && !state.force) state.mixer.update(dt);
    if (state.confettiAt != null && (state.confettiAt -= dt) <= 0) {
      state.confettiAt = null;
      burst();
    }
    stepConfetti(dt);
    if (state.headBone && !state.force) {
      state.lookNow.lerp(state.look, 1 - 0.92 ** (dt * 60));
      eLook.set(-state.lookNow.y * 0.18, state.lookNow.x * 0.35, 0);
      qLook.setFromEuler(eLook);
      state.headBone.quaternion.premultiply(qLook);
    }
    controls.update();
    if (!document.hidden) render();
    raf = requestAnimationFrame(frame);
  }
  const resize = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(res.value);
    rtC.setSize(res.value.x, res.value.y);
    rtI.setSize(res.value.x, res.value.y);
    rtE.setSize(Math.ceil(res.value.x / TILE), Math.ceil(res.value.y / TILE));
    camera.aspect = w / h;
    camera.fov = 25 * Math.max(1, 1.15 / camera.aspect);
    camera.updateProjectionMatrix();
    applyFit();
    drawnAt = 0; // cambiar de tamaño borra el lienzo: el siguiente fotograma se pinta sin esperar
    inkK.value = res.value.y / 2 / Math.tan((camera.fov * Math.PI) / 360) / DIST;
  };
  const ro = new ResizeObserver(resize);
  resize();
  ro.observe(host);
  frame();

  const setHat = (i) => {
    state.hats.forEach((h, k) => {
      if (h) h.visible = k === i;
    });
    state.hatIndex = i;
  };
  const onMove = (e) => {
    const r = host.getBoundingClientRect();
    state.look.set(
      ((e.clientX - r.left) / r.width - 0.5) * 2,
      -((e.clientY - r.top) / r.height - 0.5) * 2,
    );
  };
  const onLeave = () => state.look.set(0, 0);
  const listen = (on) => {
    host[on ? 'addEventListener' : 'removeEventListener']('pointermove', onMove);
    host[on ? 'addEventListener' : 'removeEventListener']('pointerleave', onLeave);
  };
  listen(true);

  return {
    play(name) {
      play(name);
      if (name === 'Cheer') state.confettiAt = 0.45;
    },
    mode: setBase,
    fit(b) {
      state.fitBox = b;
      resize();
    },
    hat: setHat,
    /** Fuera de pantalla no se pinta; al volver, la animación sigue por donde iría de no haber parado. */
    pause(on) {
      if (paused === on || dead) return;
      paused = on;
      cancelAnimationFrame(raf);
      if (on) return;
      const gap = clock.getDelta();
      if (state.mixer && !state.force) state.mixer.update(gap);
      frame();
    },
    /** Saca el lienzo de su caja y para el dibujo, sin soltar el modelo ni los sombreadores. */
    detach() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      listen(false);
      renderer.domElement.remove();
    },
    /** Lo vuelve a poner en otra caja y sigue dibujando. */
    attach(next) {
      cancelAnimationFrame(raf);
      ro.disconnect();
      listen(false);
      host = next;
      paused = false;
      host.appendChild(renderer.domElement);
      listen(true);
      state.look.set(0, 0);
      clock.getDelta();
      resize();
      ro.observe(host);
      frame();
    },
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      listen(false);
      rtC.dispose();
      rtI.dispose();
      rtE.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
