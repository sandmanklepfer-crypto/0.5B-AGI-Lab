/* ============================================================================
   main.js —— 启动
   ----------------------------------------------------------------------------
   想接自己的玩法，就在 startGame() 里加：
     自定义材质 / 角色 / 相机逻辑 / 网络同步
   引擎本身（engine.js）不含任何游戏内容。
   ========================================================================== */
(function () {
  'use strict';

  function boot() {
    Engine.init(document.getElementById('app'));
    Terrain.init(Engine.scene(), { W: 48, H: 48 });
    Brush.init(Engine.renderer().domElement);
    UI.init();

    seed();
    Terrain.update();
    Engine.focus(new THREE.Vector3(0, 0, 0), 82);

    var veil = document.getElementById('loader');
    if (veil) { veil.classList.add('off'); setTimeout(function () { veil.remove(); }, 600); }

    startGame();
  }

  /* 初始地形：一块中间高、四周低的高台，方便一进来就有立体感 */
  function seed() {
    var W = Terrain.W, H = Terrain.H, cx = W / 2, cz = H / 2;
    for (var j = 0; j < H; j++) {
      for (var i = 0; i < W; i++) {
        var dx = (i - cx) / (W * 0.5), dz = (j - cz) / (H * 0.5);
        var d = Math.sqrt(dx * dx + dz * dz);
        // 中央平坦高台 + 外圈沉降
        var h = 0;
        if (d < 0.30) h = 4;
        else if (d < 0.42) h = 3;
        else if (d < 0.56) h = 2;
        else if (d < 0.74) h = 1;
        // 边缘两圈做点随机起伏，别是一条直线
        if (h > 0 && d > 0.30) {
          var n = Math.sin(i * 1.7) * Math.cos(j * 1.3) * 0.5 + Math.sin(i * 0.6 + j * 0.9) * 0.5;
          h = Math.max(1, Math.round(h + n));
        }
        Terrain.setH(i, j, h);
        // 分层配色：高处岩白、中段草绿/砂、低处青灰
        var c;
        if (h >= 4) c = 0;
        else if (h === 3) c = 1;
        else if (h === 2) c = 2;
        else c = 3;
        Terrain.setColor(i, j, c);
      }
    }
  }

  /* ---- 你的游戏从这儿开始写 ---- */
  function startGame() {
    // 例：放一个方块当玩家
    // var p = new THREE.Mesh(new THREE.BoxGeometry(2,3,2),
    //   new THREE.MeshStandardMaterial({ color: 0x62d0ff, roughness: 0.4, metalness: 0.2 }));
    // p.position.set(0, 8, 0);
    // p.castShadow = true;
    // Engine.scene().add(p);
    // Engine.onFrame(function (dt) { p.rotation.y += dt; });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
