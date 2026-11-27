/* ============================================================================
   brush.js —— 地形笔刷
   ----------------------------------------------------------------------------
   鼠标左键 = 刷，右键 = 转视角，中键/Shift+左键 = 平移（跟引擎约定一致）
   支持：抬高 / 压低 / 压平 / 抹平 / 上色 / 擦除 / 定高
   ========================================================================== */
(function () {
  'use strict';

  var Brush = window.Brush = {};

  var TOOLS = ['raise', 'lower', 'flatten', 'smooth', 'paint', 'erase', 'level'];

  Brush.tool = 'raise';
  Brush.radius = 1;
  Brush.color = 1;
  Brush.height = 2;
  Brush.enabled = true;
  Brush.TOOLS = TOOLS;

  var raycaster, ndc, dom, hover, pressAnchor = null, painting = false, lastKey = '';

  Brush.init = function (canvas) {
    dom = canvas;
    raycaster = new THREE.Raycaster();
    ndc = new THREE.Vector2();

    // 悬停指示：一个贴地的方框
    var g = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 0, -1),
      new THREE.Vector3(1, 0, -1), new THREE.Vector3(1, 0, 1),
      new THREE.Vector3(1, 0, 1), new THREE.Vector3(-1, 0, 1),
      new THREE.Vector3(-1, 0, 1), new THREE.Vector3(-1, 0, -1)
    ]);
    hover = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x62d0ff, transparent: true, opacity: 0.95 }));
    hover.visible = false;
    hover.renderOrder = 10;
    Engine.scene().add(hover);

    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onUp);
    return Brush;
  };

  /* ---------------- 拾取：射线打到哪一格 ---------------- */
  function pick(clientX, clientY) {
    var r = dom.getBoundingClientRect();
    ndc.x = ((clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -((clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(ndc, Engine.camera());

    var mesh = Terrain.mesh();
    var hits = raycaster.intersectObject(mesh, false);
    var hit = null;

    if (hits.length) {
      hit = hits[0];
      var p = hit.point.clone();
      var n = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
      // 侧面命中时沿法线推一点，保证落到正确格子
      p.addScaledVector(n, 0.05);
      return {
        i: Math.floor(p.x / Terrain.CELL + Terrain.W / 2),
        j: Math.floor(p.z / Terrain.CELL + Terrain.H / 2),
        point: hit.point.clone()
      };
    }

    // 没打到实体 → 打到 y=0 的地平面（这样才能从空地开始拉起来）
    var plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    var out = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(plane, out)) return null;
    var i = Math.floor(out.x / Terrain.CELL + Terrain.W / 2);
    var j = Math.floor(out.z / Terrain.CELL + Terrain.H / 2);
    if (!Terrain.inBounds(i, j)) return null;
    return { i: i, j: j, point: out.clone() };
  }

  /* ---------------- 笔刷动作 ---------------- */
  function apply(t) {
    if (!t) return;
    var R = Brush.radius;

    if (Brush.tool === 'raise') {
      Terrain.brush(t.i, t.j, R, function (i, j) { Terrain.addH(i, j, 1); });

    } else if (Brush.tool === 'lower') {
      Terrain.brush(t.i, t.j, R, function (i, j) { Terrain.addH(i, j, -1); });

    } else if (Brush.tool === 'erase') {
      Terrain.brush(t.i, t.j, R, function (i, j) { Terrain.setH(i, j, 0); });

    } else if (Brush.tool === 'paint') {
      Terrain.brush(t.i, t.j, R, function (i, j) {
        if (Terrain.getH(i, j) > 0) Terrain.setColor(i, j, Brush.color);
      });

    } else if (Brush.tool === 'level') {
      Terrain.brush(t.i, t.j, R, function (i, j) { Terrain.setH(i, j, Brush.height); });

    } else if (Brush.tool === 'flatten') {
      var target = pressAnchor == null ? Terrain.getH(t.i, t.j) : pressAnchor;
      Terrain.brush(t.i, t.j, R, function (i, j) { Terrain.setH(i, j, target); });

    } else if (Brush.tool === 'smooth') {
      // 先算再写，避免同一轮里互相污染
      var plan = [];
      Terrain.brush(t.i, t.j, R, function (i, j) {
        var sum = 0, n = 0;
        for (var dj = -1; dj <= 1; dj++) {
          for (var di = -1; di <= 1; di++) {
            if (!Terrain.inBounds(i + di, j + dj)) continue;
            sum += Terrain.getH(i + di, j + dj); n++;
          }
        }
        plan.push([i, j, Math.round(sum / Math.max(1, n))]);
      });
      for (var k = 0; k < plan.length; k++) Terrain.setH(plan[k][0], plan[k][1], plan[k][2]);
    }
  }

  /* ---------------- 事件 ---------------- */
  function onDown(e) {
    if (!Brush.enabled) return;
    if (e.button !== 0 || e.altKey) return;   // 右键/中键留给相机
    painting = true;
    lastKey = '';
    var t = pick(e.clientX, e.clientY);
    pressAnchor = t ? Terrain.getH(t.i, t.j) : null;
    if (t) { apply(t); lastKey = t.i + ',' + t.j; }
    e.stopPropagation();
  }

  function onMove(e) {
    if (!Brush.enabled) { hover.visible = false; return; }
    var t = pick(e.clientX, e.clientY);
    if (!t) { hover.visible = false; return; }

    // 更新悬停框
    var c = Terrain.cellCenter(t.i, t.j);
    var s = (Brush.radius * 2 + 1) * Terrain.CELL * 0.5;
    hover.position.set(c.x, Terrain.getH(t.i, t.j) * Terrain.STEP + 0.06, c.z);
    hover.scale.set(s, 1, s);
    hover.visible = true;

    if (!painting) return;
    var key = t.i + ',' + t.j;
    if (key === lastKey) return;              // 同一格不重复刷，避免一拖就到顶
    lastKey = key;
    apply(t);
  }

  function onUp() { painting = false; pressAnchor = null; lastKey = ''; }
  function onLeave() { hover.visible = false; painting = false; }

  Brush.hover = function () { return hover; };
})();
