/* ============================================================================
   plain-toggle.js —— 材质开关：PBR 贴图 ⇄ 纯色
   ----------------------------------------------------------------------------
   目的
     原版 tianlei3d 的渲染管线（PMREM 环境光 / bakeGI 烘焙 / PCSS 软阴影 /
     ACES 色调映射 / 玻璃幕墙反射）**一行不动**，只是给所有材质的贴图
     加一个"换成纯色"的开关。

   为什么这么设计
     · PBR 管线不能丢 —— 以后你把新的 albedo/normal/roughness 图丢进
       assets/tex/，切回 PBR 模式就是新的渲染效果，不用改代码。
     · 纯色不是随便填的颜色，而是**从原贴图算出的平均色**：
       把图片缩到 1×1 画在 canvas 上取像素，得到这张贴图的代表色。
       所以"纯色模式"看起来仍然是这套材质体系，只是去掉了细节纹理。

   用法
     PLAIN.setEnabled(true)    // 纯色
     PLAIN.setEnabled(false)   // PBR 贴图
     PLAIN.toggle()
     PLAIN.isEnabled()
   ========================================================================== */
(function () {
  'use strict';
  if (!window.THREE) return;

  var enabled = false;
  var reg = (typeof WeakMap === 'function') ? new WeakMap() : null;
  var flatCache = {};

  /* ---------------- 1×1 纯色 DataTexture 工厂 ---------------- */
  function flatFrom(hex, srgb) {
    var k = hex + '|' + (srgb ? 1 : 0);
    if (flatCache[k]) return flatCache[k];

    var c = new THREE.Color(hex);
    var d = new Uint8Array([
      Math.round(c.r * 255),
      Math.round(c.g * 255),
      Math.round(c.b * 255), 255
    ]);
    var t = new THREE.DataTexture(d, 1, 1, THREE.RGBAFormat);
    t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    if (srgb && THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
    flatCache[k] = t;
    return t;
  }

  /* ---------------- 从真实贴图取平均色 ----------------
     把图片缩到 1×1 画到 canvas，读那一个像素 = 整张图的平均色。
     这样纯色模式和原材质是同一套色调，只是没有细节。 */
  var avgCache = {};
  function averageColor(texObj) {
    try {
      var img = texObj && texObj.image;
      if (!img) return null;
      var key = (texObj.uuid || '') + '|' + (img.src || img.width || '');
      if (avgCache[key]) return avgCache[key];

      if (!img.complete && img.complete !== undefined) return null;
      var w = img.width || img.videoWidth || 1;
      var h = img.height || img.videoHeight || 1;
      if (!w || !h) return null;

      var cv = document.createElement('canvas');
      cv.width = 1; cv.height = 1;
      var g = cv.getContext('2d');
      g.drawImage(img, 0, 0, 1, 1);
      var px = g.getImageData(0, 0, 1, 1).data;
      var hex = (px[0] << 16) | (px[1] << 8) | px[2];
      avgCache[key] = hex;
      return hex;
    } catch (e) {
      return null;   // 跨域 / 未解码完 —— 退回调色板
    }
  }

  /* ---------------- 兜底调色板 ----------------
     贴图还没加载完、或 canvas 取色失败时用。键名匹配 assets/tex 的文件名。 */
  var PALETTE = {
    concrete: 0x9aa0a8, stone: 0x9a958c, marble: 0xd8d4ca, brick: 0x9c6b52,
    plaster: 0xc9c2b4, metal: 0xaab4c0, rustmetal: 0x8a5a3c, corrugated: 0x8e97a3,
    roof: 0x8a4a3a, wood: 0x9a7248, planks: 0xb08b5a, bark: 0x6b4f38,
    foliage: 0x4a6b3a, grass: 0x5f7d4a, dirt: 0x8a7154, sand: 0xc2ab84,
    gravel: 0x8f8b82, snow: 0xe8eef5, rock: 0x7d7a74, road: 0x3f4247,
    fabric: 0x8a7f9a, water: 0x3f6b8a, city: 0x4a4e55
  };

  function paletteFor(texObj) {
    var src = (texObj && texObj.image && texObj.image.src) || '';
    var name = String(src).replace(/^.*\//, '').replace(/\.(jpg|jpeg|png|webp)$/i, '');
    name = name.replace(/_(n|r)$/, '');
    return PALETTE[name] != null ? PALETTE[name] : 0x9a9a9a;
  }

  /* 把某个材质槽（map / normalMap / roughnessMap …）换成等价的纯色 */
  var SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap',
               'emissiveMap', 'aoMap', 'bumpMap', 'alphaMap'];

  function flatFor(slot, origTex) {
    if (slot === 'normalMap') return flatFrom(0x808080, false);      // 中性灰 = 平坦
    if (slot === 'roughnessMap' || slot === 'metalnessMap' || slot === 'aoMap') {
      return flatFrom(0xffffff, false);                              // 纯白 = 不调制
    }
    if (slot === 'alphaMap') return flatFrom(0xffffff, false);       // 保持不透明
    var hex = averageColor(origTex);
    if (hex == null) hex = paletteFor(origTex);
    return flatFrom(hex, true);
  }

  /* ---------------- 材质登记 ----------------
     第一次遇到某个材质时，把它当前的贴图存成"原版"，
     同时生成对应的纯色版本。之后来回切都在两套之间换指针。 */
  function ensure(mat) {
    var e = reg ? reg.get(mat) : mat.__plainEntry;
    if (e) return e;

    e = { orig: {}, flat: {} };
    for (var i = 0; i < SLOTS.length; i++) {
      var k = SLOTS[i];
      var t = mat[k];
      if (!t) continue;
      e.orig[k] = t;
      e.flat[k] = flatFor(k, t);
    }
    // 记录原始颜色，纯色模式下不额外改 color
    e.baseColor = mat.color ? mat.color.getHex() : null;

    if (reg) reg.set(mat, e); else mat.__plainEntry = e;
    return e;
  }

  function applyTo(mat, on) {
    if (!mat || mat.__isPlainUI) return;
    var e = ensure(mat);
    var changed = false;
    for (var k in e.orig) {
      var want = on ? e.flat[k] : e.orig[k];
      if (mat[k] !== want) { mat[k] = want; changed = true; }
    }
    if (changed) mat.needsUpdate = true;
  }

  /* ---------------- 遍历场景应用 ---------------- */
  function sceneRoots() {
    var roots = [];
    if (window.ARENA && ARENA.scene) roots.push(ARENA.scene);
    if (window.__OCTO && __OCTO.scene) roots.push(__OCTO.scene);
    if (window.__CITY3D && __CITY3D.scene) roots.push(__CITY3D.scene);
    if (window.A && A.scene) roots.push(A.scene);
    if (!roots.length) return roots;
    // 去重
    var out = [];
    for (var i = 0; i < roots.length; i++) if (out.indexOf(roots[i]) < 0) out.push(roots[i]);
    return out;
  }

  function applyAll(on) {
    var roots = sceneRoots();
    var n = 0;
    roots.forEach(function (root) {
      if (!root || !root.traverse) return;
      root.traverse(function (o) {
        var m = o.material;
        if (!m) return;
        if (Array.isArray(m)) { m.forEach(function (x) { applyTo(x, on); n++; }); }
        else { applyTo(m, on); n++; }
      });
    });
    return n;
  }

  /* ---------------- 对外接口 ---------------- */
  var PLAIN = window.PLAIN = {
    isEnabled: function () { return enabled; },

    setEnabled: function (on) {
      enabled = !!on;
      var n = applyAll(enabled);
      if (window.__PLAIN_UI) __PLAIN_UI.sync();
      console.log('[PLAIN] mode =', enabled ? '纯色' : 'PBR', '材质数:', n);
      return n;
    },

    toggle: function () { return PLAIN.setEnabled(!enabled); },

    /* 场景还在长（玩家建房子等）时，重跑一次 */
    refresh: function () { if (enabled) applyAll(true); },

    /* 给"以后再丢新贴图"留的口子 */
    registerPalette: function (obj) {
      for (var k in obj) if (PALETTE[k] == null) PALETTE[k] = obj[k];
    }
  };

  /* 每隔一会儿补扫一次，覆盖运行中新建的物体（比如多人建筑同步下来的） */
  var acc = 0;
  function tick(dt) {
    if (!enabled) return;
    acc += dt;
    if (acc < 1.5) return;
    acc = 0;
    applyAll(true);
  }
  if (window.Engine && Engine.onFrame) Engine.onFrame(tick);
  else {
    var last = performance.now();
    (function loop(t) {
      var now = t || performance.now();
      tick(Math.min(0.1, (now - last) / 1000));
      last = now;
      requestAnimationFrame(loop);
    })();
  }
})();
