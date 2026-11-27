/* ============================================================================
   terrain.js —— 纯色地形（无贴图 / 无烘焙）
   ----------------------------------------------------------------------------
   一个格子 = 一根柱子。渲染时把"看得见的面"拼成一个几何体：
     · 顶面：格子颜色
     · 侧面：同色压暗（用顶点色模拟假 AO，不是烘焙贴图）
   全部 flatShading + 顶点色 → 就是"引擎原生"的纯色平台观感。
   ========================================================================== */
(function () {
  'use strict';

  var W = 48, H = 48;          // 格子数
  var CELL = 4;                // 每格世界尺寸
  var STEP = 1.5;              // 每层高度
  var MAXH = 16;

  var heights, colors, mesh, mat, group;
  var dirty = true;

  /* 调色板：纯色，随便改 */
  var PALETTE = [
    0x39424e, // 0 石灰
    0x4d6b52, // 1 苔绿
    0x6b5a4d, // 2 土棕
    0x4a5a72, // 3 岩蓝
    0x7a6b52, // 4 沙
    0x5c4a63, // 5 紫岩
    0x8a4b4b, // 6 砖红
    0x2f4858   // 7 深水
  ];

  var Terrain = window.Terrain = {
    W: W, H: H, CELL: CELL, STEP: STEP, MAXH: MAXH, PALETTE: PALETTE
  };

  function idx(i, j) { return j * W + i; }

  Terrain.init = function (scene, opt) {
    opt = opt || {};
    if (opt.W) { W = opt.W; Terrain.W = W; }
    if (opt.H) { H = opt.H; Terrain.H = H; }

    heights = new Uint8Array(W * H);
    colors = new Uint8Array(W * H);

    group = new THREE.Group();
    group.name = 'terrain';
    scene.add(group);

    // 底板（给个"世界底面"，方便看清边界）
    var plane = new THREE.Mesh(
      new THREE.PlaneGeometry(W * CELL, H * CELL),
      new THREE.MeshLambertMaterial({ color: 0x161b22 })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = -0.02;
    group.add(plane);

    // 网格线
    var grid = new THREE.GridHelper(W * CELL, W, 0x2b3440, 0x1e2530);
    grid.position.y = 0.01;
    group.add(grid);

    mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true
    });

    mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.name = 'terrain-mesh';
    mesh.frustumCulled = false;
    group.add(mesh);

    return Terrain;
  };

  /* ---------------- 坐标换算 ---------------- */
  Terrain.cellCenter = function (i, j) {
    return {
      x: (i + 0.5 - W / 2) * CELL,
      z: (j + 0.5 - H / 2) * CELL
    };
  };

  Terrain.inBounds = function (i, j) {
    return i >= 0 && j >= 0 && i < W && j < H;
  };

  Terrain.getH = function (i, j) {
    return Terrain.inBounds(i, j) ? heights[idx(i, j)] : 0;
  };

  Terrain.getColor = function (i, j) {
    return Terrain.inBounds(i, j) ? colors[idx(i, j)] : 0;
  };

  /* ---------------- 编辑 ---------------- */
  Terrain.setH = function (i, j, h) {
    if (!Terrain.inBounds(i, j)) return;
    h = Math.max(0, Math.min(MAXH, h | 0));
    var k = idx(i, j);
    if (heights[k] === h) return;
    heights[k] = h;
    dirty = true;
  };

  Terrain.addH = function (i, j, d) {
    Terrain.setH(i, j, Terrain.getH(i, j) + d);
  };

  Terrain.setColor = function (i, j, c) {
    if (!Terrain.inBounds(i, j)) return;
    var k = idx(i, j);
    c = c & 7;
    if (colors[k] === c) return;
    colors[k] = c;
    dirty = true;
  };

  /* 圆刷：对范围内每个格子做一次操作 */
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

  /* 平坦化：把范围内拉到目标高度 */
  Terrain.flatten = function (ci, cj, radius, h) {
    Terrain.brush(ci, cj, radius, function (i, j) { Terrain.setH(i, j, h); });
  };

  /* ---------------- 几何生成 ---------------- */
  function build() {
    var pos = [], nrm = [], col = [];
    var c = new THREE.Color();

    function pushQuad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, hex, shade) {
      c.setHex(hex).multiplyScalar(shade);
      var v = [[ax, ay, az], [bx, by, bz], [cx, cy, cz], [ax, ay, az], [cx, cy, cz], [dx, dy, dz]];
      for (var k = 0; k < 6; k++) {
        pos.push(v[k][0], v[k][1], v[k][2]);
        nrm.push(nx, ny, nz);
        col.push(c.r, c.g, c.b);
      }
    }

    for (var j = 0; j < H; j++) {
      for (var i = 0; i < W; i++) {
        var h = heights[idx(i, j)];
        if (h <= 0) continue;
        var hex = PALETTE[colors[idx(i, j)]];
        var x0 = (i - W / 2) * CELL, x1 = x0 + CELL;
        var z0 = (j - H / 2) * CELL, z1 = z0 + CELL;
        var y1 = h * STEP;

        // 顶面
        pushQuad(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, 0, 1, 0, hex, 1.0);

        // 侧面：-X
        var nh = Terrain.getH(i - 1, j);
        if (h > nh) pushQuad(x0, nh * STEP, z0, x0, nh * STEP, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, hex, 0.62);
        // +X
        nh = Terrain.getH(i + 1, j);
        if (h > nh) pushQuad(x1, nh * STEP, z1, x1, nh * STEP, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, hex, 0.72);
        // -Z
        nh = Terrain.getH(i, j - 1);
        if (h > nh) pushQuad(x1, nh * STEP, z0, x0, nh * STEP, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, hex, 0.55);
        // +Z
        nh = Terrain.getH(i, j + 1);
        if (h > nh) pushQuad(x0, nh * STEP, z1, x1, nh * STEP, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, hex, 0.68);
      }
    }

    // 旧几何要手动释放，否则反复编辑会漏显存
    if (mesh.geometry) mesh.geometry.dispose();

    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    mesh.geometry = g;
    dirty = false;
  }

  Terrain.update = function () {
    if (dirty) build();
  };

  Terrain.mesh = function () { return mesh; };
  Terrain.group = function () { return group; };

  /* ---------------- 存档 ---------------- */
  Terrain.serialize = function () {
    return {
      version: 1,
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

  /* 清空 / 填平 */
  Terrain.clear = function () { heights.fill(0); colors.fill(0); dirty = true; };
  Terrain.flat = function (h, c) { heights.fill(h || 1); if (c != null) colors.fill(c); dirty = true; };
})();
