/* ============================================================================
   engine-main.js —— 环境引擎主循环
   ----------------------------------------------------------------------------
   这个文件只做三件事：
     1. 驱动相机（轨道 + 平移 + 缩放）
     2. 每帧调用 arena3d 的 update()，把相机位置传进去（雨、探照灯、反射探针）
     3. 渲染

   渲染管线全部来自 arena3d.js，一行没改：
     · PMREM / CubeCamera 环境反射
     · bakeGI() 离线烘焙全局光照
     · PCFSoft 软阴影
     · ACES 色调映射 + sRGB
     · 玻璃幕墙 PBR 反射
   这里没有任何游戏逻辑：没有角色、没有战斗、没有 NPC、没有联机。
   ========================================================================== */
(function () {
  'use strict';

  var A = null;              // __CITY3D
  var cam = null;            // 当前使用的相机（透视或正交）
  var renderer = null, scene = null;

  /* ---------------- 相机轨道状态 ---------------- */
  var orbit = {
    target: new THREE.Vector3(90, 2, 78),   // 营地与城市之间
    yaw: -0.62,
    pitch: 0.42,
    dist: 96,
    minDist: 8,
    maxDist: 420
  };

  var keys = Object.create(null);
  var drag = { on: false, pan: false, lx: 0, ly: 0 };

  function applyCamera() {
    var sp = Math.sin(orbit.pitch), cp = Math.cos(orbit.pitch);
    var px = orbit.target.x + orbit.dist * sp * Math.sin(orbit.yaw);
    var py = orbit.target.y + orbit.dist * cp;
    var pz = orbit.target.z + orbit.dist * sp * Math.cos(orbit.yaw);

    var persp = A.camera;
    persp.position.set(px, py, pz);
    persp.lookAt(orbit.target);

    // HD-2D 用正交相机，位置与朝向保持一致，只换投影
    if (A.orthoCam) {
      A.orthoCam.position.set(px, py, pz);
      A.orthoCam.lookAt(orbit.target);
    }
    cam = A.getCam ? A.getCam() : persp;
  }

  /* ---------------- 输入 ---------------- */
  function bindInput(cv) {
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    cv.addEventListener('pointerdown', function (e) {
      drag.on = true;
      drag.pan = (e.button === 1) || (e.button === 2) || e.shiftKey;
      drag.lx = e.clientX; drag.ly = e.clientY;
      cv.setPointerCapture && cv.setPointerCapture(e.pointerId);
    });

    cv.addEventListener('pointerup', function (e) {
      drag.on = false;
      cv.releasePointerCapture && cv.releasePointerCapture(e.pointerId);
    });

    cv.addEventListener('pointermove', function (e) {
      if (!drag.on) return;
      var dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
      drag.lx = e.clientX; drag.ly = e.clientY;

      if (drag.pan) {
        var right = new THREE.Vector3()
          .subVectors(cam.position, orbit.target)
          .cross(new THREE.Vector3(0, 1, 0)).normalize();
        var fwd = new THREE.Vector3(-right.z, 0, right.x);
        var k = orbit.dist * 0.0016;
        orbit.target.addScaledVector(right, -dx * k).addScaledVector(fwd, -dy * k);
      } else {
        orbit.yaw -= dx * 0.005;
        orbit.pitch = Math.max(0.04, Math.min(1.48, orbit.pitch - dy * 0.004));
      }
      applyCamera();
    });

    cv.addEventListener('wheel', function (e) {
      e.preventDefault();
      orbit.dist = Math.max(orbit.minDist, Math.min(orbit.maxDist,
        orbit.dist * (1 + Math.sign(e.deltaY) * 0.1)));
      applyCamera();
    }, { passive: false });

    window.addEventListener('keydown', function (e) {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      keys[e.code] = true;
    });
    window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  }

  function tickCamera(dt) {
    var sp = 42 * dt * Math.max(0.35, orbit.dist / 96);
    var right = new THREE.Vector3()
      .subVectors(cam.position, orbit.target)
      .cross(new THREE.Vector3(0, 1, 0)).normalize();
    var fwd = new THREE.Vector3(-right.z, 0, right.x);
    var moved = false;

    if (keys.KeyW || keys.ArrowUp)    { orbit.target.addScaledVector(fwd, -sp); moved = true; }
    if (keys.KeyS || keys.ArrowDown)  { orbit.target.addScaledVector(fwd, sp); moved = true; }
    if (keys.KeyA || keys.ArrowLeft)  { orbit.target.addScaledVector(right, -sp); moved = true; }
    if (keys.KeyD || keys.ArrowRight) { orbit.target.addScaledVector(right, sp); moved = true; }
    if (keys.KeyQ) { orbit.yaw += 1.1 * dt; moved = true; }
    if (keys.KeyE) { orbit.yaw -= 1.1 * dt; moved = true; }
    if (keys.KeyR) { orbit.pitch = Math.min(1.48, orbit.pitch + 0.7 * dt); moved = true; }
    if (keys.KeyF) { orbit.pitch = Math.max(0.04, orbit.pitch - 0.7 * dt); moved = true; }

    if (moved) applyCamera();
  }

  /* ---------------- 主循环 ---------------- */
  var last = 0, frames = 0, lastFps = 0, fpsEl = null;

  function loop(now) {
    requestAnimationFrame(loop);
    var t = now || performance.now();
    var dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
    last = t;

    tickCamera(dt);

    // arena3d 的每帧更新：探照灯扫射 / 雨滴 / 环境反射探针
    try { A.update(dt, cam.position); } catch (e) { window.__engUpdErr = String(e && e.message || e); }

    renderer.render(scene, cam);

    frames++;
    if (t - lastFps > 1000) {
      var fps = frames * 1000 / (t - lastFps);
      frames = 0; lastFps = t;
      if (fpsEl) fpsEl.textContent = fps.toFixed(0) + ' fps';
    }
  }

  /* ---------------- 对外接口 ---------------- */
  var Engine = window.Engine = {};

  Engine.init = function () {
    if (typeof THREE === 'undefined') {
      document.body.innerHTML = '<pre style="color:#f88;padding:30px">three.js 未加载</pre>';
      return;
    }
    if (!window.__CITY3D) {
      document.body.insertAdjacentHTML('beforeend',
        '<pre style="position:fixed;left:10px;bottom:10px;color:#f88;z-index:9">' +
        'arena3d 未初始化：' + (window.__aerr || '未知错误') + '</pre>');
      return;
    }

    A = window.__CITY3D;
    renderer = A.renderer;
    scene = A.scene;
    fpsEl = document.getElementById('fps');

    applyCamera();
    bindInput(renderer.domElement);
    requestAnimationFrame(loop);
    return Engine;
  };

  Engine.orbit = orbit;
  Engine.applyCamera = applyCamera;

  /* 预设机位 */
  Engine.view = function (name) {
    var V = {
      camp:   { target: [36, 3, 78],  yaw: -0.9,  pitch: 0.34, dist: 62 },
      city:   { target: [130, 4, 78], yaw: -0.7,  pitch: 0.40, dist: 120 },
      all:    { target: [90, 2, 78],  yaw: -0.62, pitch: 0.42, dist: 96 },
      top:    { target: [90, 0, 78],  yaw: -0.6,  pitch: 1.30, dist: 200 },
      street: { target: [110, 2, 78], yaw: -0.25, pitch: 0.10, dist: 26 }
    }[name];
    if (!V) return;
    orbit.target.fromArray(V.target);
    orbit.yaw = V.yaw; orbit.pitch = V.pitch; orbit.dist = V.dist;
    applyCamera();
  };
})();
