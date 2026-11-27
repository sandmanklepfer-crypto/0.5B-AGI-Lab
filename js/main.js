/* ============================================================================
   main.js —— 启动
   ----------------------------------------------------------------------------
   想接自己的玩法，就在下面 startGame() 里加：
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

    // 初始给一小块平台，方便一进来就有东西可刷（不想要就删掉这三行）
    for (var j = 18; j < 30; j++) {
      for (var i = 18; i < 30; i++) Terrain.setH(i, j, 1);
    }
    Terrain.update();

    Engine.focus(new THREE.Vector3(0, 0, 0), 46);

    startGame();
  }

  /* ---- 你的游戏从这儿开始写 ---- */
  function startGame() {
    // 例：放一个方块当玩家
    // var p = new THREE.Mesh(new THREE.BoxGeometry(2,3,2),
    //   new THREE.MeshLambertMaterial({ color: 0x62d0ff }));
    // p.position.set(0, 3, 0);
    // Engine.scene().add(p);
    // Engine.onFrame(function (dt) { p.rotation.y += dt; });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
