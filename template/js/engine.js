/* ============================================================================
   engine.js —— 最小可用 3D 引擎骨架
   ----------------------------------------------------------------------------
   只做四件事：建场景 / 建光照 / 跑循环 / 控相机
   不含任何贴图、不含任何烘焙（烘焙是"成品游戏"的做法，模板里刻意不做）
   ========================================================================== */
(function () {
  'use strict';

  var Engine = window.Engine = {};

  var scene, camera, renderer, clock;
  var el;                       // 容器 DOM
  var listeners = [];           // 每帧回调
  var pointer = { x: 0, y: 0 };

  /* ---------------- 相机：轨道 + 平移 ---------------- */
  var cam = {
    target: new THREE.Vector3(0, 0, 0),
    yaw: -0.7,
    pitch: 0.62,
    dist: 46,
    minDist: 6,
    maxDist: 200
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

  function bindCamera() {
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    /* 约定：左键留给笔刷，右键转视角，中键 / Shift+左键 平移 */
    el.addEventListener('pointerdown', function (e) {
      var rotate = (e.button === 2) || (e.button === 0 && e.altKey);
      var pan = (e.button === 1) || (e.button === 0 && e.shiftKey);
      if (!rotate && !pan) return;
      drag.on = true;
      drag.pan = pan;
      drag.lx = e.clientX; drag.ly = e.clientY;
      el.setPointerCapture && el.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    el.addEventListener('pointerup', function (e) {
      drag.on = false;
      el.releasePointerCapture && el.releasePointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', function (e) {
      pointer.x = e.clientX; pointer.y = e.clientY;
      if (!drag.on) return;
      var dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
      drag.lx = e.clientX; drag.ly = e.clientY;

      if (drag.pan) {
        // 沿相机右方向 / 前方向平移
        var right = new THREE.Vector3().subVectors(camera.position, cam.target).cross(new THREE.Vector3(0, 1, 0)).normalize();
        var fwd = new THREE.Vector3(-right.z, 0, right.x);
        var k = cam.dist * 0.0018;
        cam.target.addScaledVector(right, -dx * k).addScaledVector(fwd, -dy * k);
      } else {
        cam.yaw -= dx * 0.006;
        cam.pitch = Math.max(0.08, Math.min(1.52, cam.pitch + dy * 0.005));
      }
      applyCamera();
    });

    el.addEventListener('wheel', function (e) {
      e.preventDefault();
      cam.dist = Math.max(cam.minDist, Math.min(cam.maxDist, cam.dist * (1 + Math.sign(e.deltaY) * 0.1)));
      applyCamera();
    }, { passive: false });

    window.addEventListener('keydown', function (e) { keys[e.code] = true; });
    window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  }

  function tickCamera(dt) {
    var sp = 26 * dt * (cam.dist / 46);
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
    scene.background = new THREE.Color(0x0e1116);
    scene.fog = new THREE.Fog(0x0e1116, 120, 340);

    camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 2000);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = false;          // 模板默认不开阴影，保持轻量
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    clock = new THREE.Clock();
    applyCamera();
    bindCamera();

    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    /* 光照：纯实时，没有任何烘焙贴图
       - HemisphereLight 给环境底色
       - DirectionalLight 给主光方向
       想要"烘焙感"就在材质上用顶点色 / 面法线，而不是烘贴图 */
    var hemi = new THREE.HemisphereLight(0xbfd4ff, 0x2a2f3a, 1.05);
    scene.add(hemi);

    var sun = new THREE.DirectionalLight(0xfff3d6, 1.15);
    sun.position.set(60, 90, 40);
    scene.add(sun);

    var fill = new THREE.DirectionalLight(0x8fb6ff, 0.35);
    fill.position.set(-50, 30, -60);
    scene.add(fill);

    Engine.hemi = hemi; Engine.sun = sun;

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
  Engine.pointer = pointer;

  Engine.focus = function (v, d) {
    if (v) cam.target.copy(v);
    if (d) cam.dist = d;
    applyCamera();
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
})();
