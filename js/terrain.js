/* ============================================================================
   terrain.js —— 纯色地形（高画质版）
   ----------------------------------------------------------------------------
   和初版的区别，全在"看起来贵"的细节上，依旧零贴图、零烘焙：
     · 倒角（chamfer）：每根柱子的顶边切一个 45° 小斜面 → 边缘吃光，像打磨过的石材
     · 顶点 AO：柱脚压暗、被高邻居围住的顶面压暗 → 接触阴影，不靠烘焙贴图
     · 逐格色差：同一颜色也有 ±4% 明度抖动 → 避免大片死板的纯色块
     · MeshStandardMaterial + 环境光（IBL） → 有粗糙度、有反射，不是塑料
   ========================================================================== */
(function () {
  'use strict';

  var W = 48, H = 48;
  var CELL = 4;
  var STEP = 1.5;
  var MAXH = 16;

  var BEV = 0.26;            // 倒角高度（世界单位）
  var INSET = 0.26;          // 顶面向内缩进

  var heights, colors, mesh, mat, group, jitter;
  var dirty = true;

  /* 调色板：偏石材/岩土，饱和度克制，任何角度都不刺眼 */
  var PALETTE = [
    0x8a9099, // 0 浅灰岩
    0x6f8a72, // 1 苔绿石
    0xa08262, // 2 砂岩
    0x6b7f9c, // 3 青灰岩
    0xc2ab84, // 4 暖砂
    0x8a7396, // 5 紫岩
    0xa9685f, // 6 赤陶
    0x4e6f80   // 7 深青
  ];

  var Terrain = window.Terrain = {
    W: W, H: H, CELL: CELL, STEP: STEP, MAXH: MAXH, PALETTE: PALETTE
  };

  function idx(i, j) { return j * W + i; }

  /* 确定性伪随机：同一格每次生成的色差一致，存档后视觉不变 */
  function hash(i, j) {
    var x = i * 374761393 + j * 668265263;
    x = (x ^ (x >> 13)) * 1274126177;
    return ((x ^ (x >> 16)) >>> 0) / 4294967296;
  }

  Terrain.init = function (scene, opt) {
    opt = opt || {};
    if (opt.W) { W = opt.W; Terrain.W = W; }
    if (opt.H) { H = opt.H; Terrain.H = H; }

    heights = new Uint8Array(W * H);
    colors = new Uint8Array(W * H);
    jitter = new Float32Array(W * H);
    for (var k = 0; k < jitter.length; k++) {
      jitter[k] = 0.96 + hash(k % W, (k / W) | 0) * 0.08;   // 0.96 ~ 1.04
    }

    group = new THREE.Group();
    group.name = 'terrain';
    scene.add(group);

    mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.06,
      flatShading: true,
      envMapIntensity: 0.85
    });

    mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.name = 'terrain-mesh';
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    return Terrain;
  };

  /* ---------------- 查询 ---------------- */
  Terrain.cellCenter = function (i, j) {
    return { x: (i + 0.5 - W / 2) * CELL, z: (j + 0.5 - H / 2) * CELL };
  };
  Terrain.inBounds = function (i, j) { return i >= 0 && j >= 0 && i < W && j < H; };
  Terrain.getH = function (i, j) { return Terrain.inBounds(i, j) ? heights[idx(i, j)] : 0; };
  Terrain.getColor = function (i, j) { return Terrain.inBounds(i, j) ? colors[idx(i, j)] : 0; };

  /* ---------------- 编辑 ---------------- */
  Terrain.setH = function (i, j, h) {
    if (!Terrain.inBounds(i, j)) return;
    h = Math.max(0, Math.min(MAXH, h | 0));
    var k = idx(i, j);
    if (heights[k] === h) return;
    heights[k] = h; dirty = true;
  };

  Terrain.addH = function (i, j, d) { Terrain.setH(i, j, Terrain.getH(i, j) + d); };

  Terrain.setColor = function (i, j, c) {
    if (!Terrain.inBounds(i, j)) return;
    var k = idx(i, j);
    c = c & 7;
    if (colors[k] === c) return;
    colors[k] = c; dirty = true;
  };

  Terrain.brush = function (ci, cj, radius, fn) {
    var r = Math.max(0, radius | 0);
    for (var j = cj - r; j <= cj + r; j++) {
      for (var i = ci - r; i <= ci + r; i++) {
        if (!Terrain.inBounds(i, j)) continue;
        var dx = i - ci, dz = j - cj;
        if (r > 0 && dx * dx + dz * dz > r * r + 0.01) continue;
        fn(i, j);
      }
    }
  };

  Terrain.flatten = function (ci, cj, radius, h) {
    Terrain.brush(ci, cj, radius, function (i, j) { Terrain.setH(i, j, h); });
  };

  /* ---------------- 几何生成 ---------------- */
  function build() {
    var pos = [], nrm = [], col = [];
    var tmp = new THREE.Color();

    function vtx(x, y, z, nx, ny, nz, c, shade) {
      pos.push(x, y, z);
      nrm.push(nx, ny, nz);
      col.push(c.r * shade, c.g * shade, c.b * shade);
    }

    /* 四边形（两三角），按法线给每个顶点同一个法线 */
    function quad(a, b, c2, d, nx, ny, nz, color, sA, sB, sC, sD) {
      vtx(a[0], a[1], a[2], nx, ny, nz, color, sA);
      vtx(b[0], b[1], b[2], nx, ny, nz, color, sB);
      vtx(c2[0], c2[1], c2[2], nx, ny, nz, color, sC);
      vtx(a[0], a[1], a[2], nx, ny, nz, color, sA);
      vtx(c2[0], c2[1], c2[2], nx, ny, nz, color, sC);
      vtx(d[0], d[1], d[2], nx, ny, nz, color, sD);
    }

    for (var j = 0; j < H; j++) {
      for (var i = 0; i < W; i++) {
        var h = heights[idx(i, j)];
        if (h <= 0) continue;

        tmp.setHex(PALETTE[colors[idx(i, j)]]);
        var jt = jitter[idx(i, j)];
        // 转线性空间，交给 ACES 才是正确亮度
        if (tmp.convertSRGBToLinear) tmp.convertSRGBToLinear();
        tmp.multiplyScalar(jt);

        var x0 = (i - W / 2) * CELL, x1 = x0 + CELL;
        var z0 = (j - H / 2) * CELL, z1 = z0 + CELL;
        var y1 = h * STEP;

        /* 顶面被高邻居遮挡的程度 → 接触 AO */
        var occ = 0;
        var nb = [Terrain.getH(i - 1, j), Terrain.getH(i + 1, j), Terrain.getH(i, j - 1), Terrain.getH(i, j + 1)];
        for (var n = 0; n < 4; n++) if (nb[n] > h) occ += Math.min(1, (nb[n] - h) / 3);
        var topShade = 1 - Math.min(0.34, occ * 0.11);

        /* 倒角内缩量：格子太小时按比例缩 */
        var bev = Math.min(BEV, y1 * 0.5);
        var ins = Math.min(INSET, CELL * 0.12);
        var yb = y1 - bev;

        /* ---- 顶面（内缩） ---- */
        quad(
          [x0 + ins, y1, z0 + ins], [x0 + ins, y1, z1 - ins],
          [x1 - ins, y1, z1 - ins], [x1 - ins, y1, z0 + ins],
          0, 1, 0, tmp, topShade, topShade, topShade, topShade
        );

        /* ---- 四个方向：墙 + 倒角 ---- */
        // -X
        var nh = Terrain.getH(i - 1, j);
        if (h > nh) {
          var yA = nh * STEP;
          if (yb > yA) {
            quad([x0, yA, z0], [x0, yA, z1], [x0, yb, z1], [x0, yb, z0],
              -1, 0, 0, tmp, 0.52, 0.52, 0.86, 0.86);
            quad([x0, yb, z0], [x0, yb, z1], [x0 + ins, y1, z1 - ins], [x0 + ins, y1, z0 + ins],
              -0.7071, 0.7071, 0, tmp, 1.02, 1.02, 1.02, 1.02);
          } else {
            quad([x0, yA, z0], [x0, yA, z1], [x0, y1, z1], [x0, y1, z0],
              -1, 0, 0, tmp, 0.52, 0.52, 0.9, 0.9);
          }
        }
        // +X
        nh = Terrain.getH(i + 1, j);
        if (h > nh) {
          var yA2 = nh * STEP;
          if (yb > yA2) {
            quad([x1, yA2, z1], [x1, yA2, z0], [x1, yb, z0], [x1, yb, z1],
              1, 0, 0, tmp, 0.52, 0.52, 0.86, 0.86);
            quad([x1, yb, z1], [x1, yb, z0], [x1 - ins, y1, z0 + ins], [x1 - ins, y1, z1 - ins],
              0.7071, 0.7071, 0, tmp, 1.02, 1.02, 1.02, 1.02);
          } else {
            quad([x1, yA2, z1], [x1, yA2, z0], [x1, y1, z0], [x1, y1, z1],
              1, 0, 0, tmp, 0.52, 0.52, 0.9, 0.9);
          }
        }
        // -Z
        nh = Terrain.getH(i, j - 1);
        if (h > nh) {
          var yA3 = nh * STEP;
          if (yb > yA3) {
            quad([x1, yA3, z0], [x0, yA3, z0], [x0, yb, z0], [x1, yb, z0],
              0, 0, -1, tmp, 0.45, 0.45, 0.8, 0.8);
            quad([x1, yb, z0], [x0, yb, z0], [x0 + ins, y1, z0 + ins], [x1 - ins, y1, z0 + ins],
              0, 0.7071, -0.7071, tmp, 0.98, 0.98, 0.98, 0.98);
          } else {
            quad([x1, yA3, z0], [x0, yA3, z0], [x0, y1, z0], [x1, y1, z0],
              0, 0, -1, tmp, 0.45, 0.45, 0.85, 0.85);
          }
        }
        // +Z
        nh = Terrain.getH(i, j + 1);
        if (h > nh) {
          var yA4 = nh * STEP;
          if (yb > yA4) {
            quad([x0, yA4, z1], [x1, yA4, z1], [x1, yb, z1], [x0, yb, z1],
              0, 0, 1, tmp, 0.45, 0.45, 0.8, 0.8);
            quad([x0, yb, z1], [x1, yb, z1], [x1 - ins, y1, z1 - ins], [x0 + ins, y1, z1 - ins],
              0, 0.7071, 0.7071, tmp, 0.98, 0.98, 0.98, 0.98);
          } else {
            quad([x0, yA4, z1], [x1, yA4, z1], [x1, y1, z1], [x0, y1, z1],
              0, 0, 1, tmp, 0.45, 0.45, 0.85, 0.85);
          }
        }
      }
    }

    if (mesh.geometry) mesh.geometry.dispose();

    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    mesh.geometry = g;
    dirty = false;
  }

  Terrain.update = function () { if (dirty) build(); };
  Terrain.mesh = function () { return mesh; };
  Terrain.group = function () { return group; };

  /* ---------------- 存档 ---------------- */
  Terrain.serialize = function () {
    return {
      version: 2,
      W: W, H: H, CELL: CELL, STEP: STEP,
      heights: Array.prototype.slice.call(heights),
      colors: Array.prototype.slice.call(colors),
      camera: window.Engine ? Engine.cameraState() : null
    };
  };

  Terrain.deserialize = function (d) {
    if (!d || !d.heights || d.W !== W || d.H !== H) return false;
    heights.set(d.heights);
    colors.set(d.colors || []);
    dirty = true;
    if (d.camera && window.Engine) Engine.setCameraState(d.camera);
    return true;
  };

  Terrain.clear = function () { heights.fill(0); colors.fill(0); dirty = true; };
  Terrain.flat = function (h, c) {
    heights.fill(h || 1);
    if (c != null) colors.fill(c);
    dirty = true;
  };
})();
