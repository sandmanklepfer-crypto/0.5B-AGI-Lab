/* ============================================================================
   engine.js —— 3D 引擎骨架（高画质版）
   ----------------------------------------------------------------------------
   画质四件套，全部是「运行时」技术，不含任何贴图文件、不含任何烘焙贴图：
     1. ACES 电影级色调映射 + sRGB 输出   → 亮部不过曝、暗部有层次
     2. PMREM 环境光（IBL）              → 材质有真实的环境反射与柔和补光
     3. PCFSoft 软阴影                   → 接地感，物体不"飘"
     4. 程序化天空（shader 渐变 + 太阳）  → 不是图片，是算出来的
   烘焙（lightmap / GI 贴图）一个都没有，改配色/改时间立刻生效。
   ========================================================================== */
(function () {
  'use strict';

  var Engine = window.Engine = {};

  var scene, camera, renderer, clock, pmrem;
  var el;
  var listeners = [];

  /* ---------------- 天空配色（从原版雨夜霓虹调，改成清透白天） ---------------- */
  var SKY = {
    zenith:  new THREE.Color(0x1a2f52),   // 天顶
    horizon: new THREE.Color(0x8fb3d9),   // 地平线
    ground:  new THREE.Color(0x11161f),   // 下半球
    sunDir:  new THREE.Vector3(0.45, 0.62, 0.35).normalize(),
    sunColor: new THREE.Color(0xfff0cf)
  };

  /* ---------------- 相机 ---------------- */
  var cam = {
    target: new THREE.Vector3(0, 0, 0),
    yaw: -0.72, pitch: 0.58, dist: 78,
    minDist: 8, maxDist: 300
  };

  var keys = Object.create(null);
  var drag = { on: false, pan: false, lx: 0, ly: 0 };

  function applyCamera() {
    var sp = Math.sin(cam.pitch), cp = Math.cos(cam.pitch);
    camera.position.set(
      cam.target.x + cam.dist * sp * Math.sin(cam.yaw),
      cam.target.y + cam.dist * cp,
      cam.target.z + cam.dist * sp * Math.cos(cam.yaw)
    );
    camera.lookAt(cam.target);
  }

  /* ---------------- 天空：shader 渐变球，零贴图 ---------------- */
  function buildSky() {
    var geo = new THREE.SphereGeometry(1400, 32, 20);
    var mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith:  { value: SKY.zenith },
        uHorizon: { value: SKY.horizon },
        uGround:  { value: SKY.ground },
        uSunDir:  { value: SKY.sunDir },
        uSunCol:  { value: SKY.sunColor }
      },
      vertexShader: [
        'varying vec3 vDir;',
        'void main(){',
        '  vDir = normalize(position);',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vDir;',
        'uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSunCol;',
        'void main(){',
        '  vec3 d = normalize(vDir);',
        '  float h = d.y;',
        // 地平线附近做一条很窄的过渡带，天空才有"厚度"
        '  float t = smoothstep(-0.06, 0.55, h);',
        '  vec3 col = mix(uHorizon, uZenith, t);',
        '  col = mix(uGround, col, smoothstep(-0.35, -0.02, h));',
        // 太阳：核心 + 两层光晕
        '  float sd = max(dot(d, normalize(uSunDir)), 0.0);',
        '  col += uSunCol * pow(sd, 900.0) * 6.0;',
        '  col += uSunCol * pow(sd, 24.0) * 0.28;',
        '  col += uSunCol * pow(sd, 4.0) * 0.06;',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    });
    var sky = new THREE.Mesh(geo, mat);
    sky.name = 'sky';
    sky.frustumCulled = false;
    return sky;
  }

  /* ---------------- 环境光照：从天空烘 PMREM（运行时算，不是图片） ---------------- */
  function buildEnv() {
    var skyScene = new THREE.Scene();
    skyScene.add(buildSky());
    // 一个很淡的地面反弹，避免下半球纯黑
    var bounce = new THREE.Mesh(
      new THREE.PlaneGeometry(3000, 3000),
      new THREE.MeshBasicMaterial({ color: 0x2a3342 })
    );
    bounce.rotation.x = -Math.PI / 2;
    bounce.position.y = -260;
    skyScene.add(bounce);

    pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileCubemapShader && pmrem.compileCubemapShader();
    var rt = pmrem.fromScene(skyScene, 0.02);
    scene.environment = rt.texture;
    return rt;
  }

  /* ---------------- 相机交互 ---------------- */
  function bindCamera() {
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    /* 左键留给笔刷；右键转视角；中键 / Shift+左键 平移 */
    el.addEventListener('pointerdown', function (e) {
      var rotate = (e.button === 2) || (e.button === 0 && e.altKey);
      var pan = (e.button === 1) || (e.button === 0 && e.shiftKey);
      if (!rotate && !pan) return;
      drag.on = true; drag.pan = pan;
      drag.lx = e.clientX; drag.ly = e.clientY;
      el.setPointerCapture && el.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    el.addEventListener('pointerup', function (e) {
      drag.on = false;
      el.releasePointerCapture && el.releasePointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', function (e) {
      if (!drag.on) return;
      var dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
      drag.lx = e.clientX; drag.ly = e.clientY;

      if (drag.pan) {
        var right = new THREE.Vector3().subVectors(camera.position, cam.target).cross(new THREE.Vector3(0, 1, 0)).normalize();
        var fwd = new THREE.Vector3(-right.z, 0, right.x);
        var k = cam.dist * 0.0018;
        cam.target.addScaledVector(right, -dx * k).addScaledVector(fwd, -dy * k);
      } else {
        cam.yaw -= dx * 0.006;
        cam.pitch = Math.max(0.06, Math.min(1.54, cam.pitch + dy * 0.005));
      }
      applyCamera();
    });

    el.addEventListener('wheel', function (e) {
      e.preventDefault();
      cam.dist = Math.max(cam.minDist, Math.min(cam.maxDist,
        cam.dist * (1 + Math.sign(e.deltaY) * 0.09)));
      applyCamera();
    }, { passive: false });

    window.addEventListener('keydown', function (e) { keys[e.code] = true; });
    window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  }

  function tickCamera(dt) {
    var sp = 30 * dt * (cam.dist / 78);
    var right = new THREE.Vector3().subVectors(camera.position, cam.target).cross(new THREE.Vector3(0, 1, 0)).normalize();
    var fwd = new THREE.Vector3(-right.z, 0, right.x);
    var moved = false;
    if (keys.KeyW || keys.ArrowUp)    { cam.target.addScaledVector(fwd, -sp); moved = true; }
    if (keys.KeyS || keys.ArrowDown)  { cam.target.addScaledVector(fwd, sp); moved = true; }
    if (keys.KeyA || keys.ArrowLeft)  { cam.target.addScaledVector(right, -sp); moved = true; }
    if (keys.KeyD || keys.ArrowRight) { cam.target.addScaledVector(right, sp); moved = true; }
    if (keys.KeyQ) { cam.yaw += 1.2 * dt; moved = true; }
    if (keys.KeyE) { cam.yaw -= 1.2 * dt; moved = true; }
    if (moved) applyCamera();
  }

  /* ---------------- 初始化 ---------------- */
  Engine.init = function (container) {
    el = container || document.body;

    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x9db8d4, 260, 760);

    camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 3000);

    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);

    /* ★ 画质关键 1：色调映射 */
    if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
    }

    /* ★ 画质关键 2：软阴影 */
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = true;

    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    scene.add(buildSky());

    /* ★ 画质关键 3：IBL 环境光 */
    buildEnv();

    /* ★ 画质关键 4：三点布光 + 主光投影 */
    var hemi = new THREE.HemisphereLight(0xcfe3ff, 0x2c3442, 0.55);
    scene.add(hemi);

    var sun = new THREE.DirectionalLight(0xfff2d8, 2.15);
    sun.position.copy(SKY.sunDir).multiplyScalar(220);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 40;
    sun.shadow.camera.far = 520;
    var S = 170;
    sun.shadow.camera.left = -S;
    sun.shadow.camera.right = S;
    sun.shadow.camera.top = S;
    sun.shadow.camera.bottom = -S;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.6;
    sun.shadow.radius = 3;
    scene.add(sun);
    scene.add(sun.target);

    // 背光：把轮廓从暗背景里"托"出来
    var rim = new THREE.DirectionalLight(0x9fc4ff, 0.55);
    rim.position.set(-120, 70, -150);
    scene.add(rim);

    // 补光：暗面不死黑
    var fill = new THREE.DirectionalLight(0xffd9b0, 0.22);
    fill.position.set(90, 24, 130);
    scene.add(fill);

    Engine.hemi = hemi;
    Engine.sun = sun;
    Engine.rim = rim;

    clock = new THREE.Clock();
    applyCamera();
    bindCamera();

    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    animate();
    return Engine;
  };

  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.1);
    tickCamera(dt);
    for (var i = 0; i < listeners.length; i++) listeners[i](dt, clock.elapsedTime);
    renderer.render(scene, camera);
  }

  /* ---------------- 对外接口 ---------------- */
  Engine.scene = function () { return scene; };
  Engine.camera = function () { return camera; };
  Engine.renderer = function () { return renderer; };
  Engine.onFrame = function (fn) { listeners.push(fn); };
  Engine.SKY = SKY;

  Engine.focus = function (v, d) {
    if (v) cam.target.copy(v);
    if (d) cam.dist = d;
    applyCamera();
    if (Engine.sun) Engine.sun.target.position.copy(cam.target);
  };

  Engine.cameraState = function () {
    return { yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, target: cam.target.toArray() };
  };

  Engine.setCameraState = function (s) {
    if (!s) return;
    cam.yaw = s.yaw; cam.pitch = s.pitch; cam.dist = s.dist;
    if (s.target) cam.target.fromArray(s.target);
    applyCamera();
  };

  /* 改太阳角度（做昼夜用） */
  Engine.setSunDir = function (x, y, z) {
    SKY.sunDir.set(x, y, z).normalize();
    if (Engine.sun) Engine.sun.position.copy(SKY.sunDir).multiplyScalar(220);
  };
})();
