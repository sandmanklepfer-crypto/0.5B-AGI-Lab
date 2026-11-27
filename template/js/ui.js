/* ============================================================================
   ui.js —— 工具栏 / 快捷键 / 存读档
   ========================================================================== */
(function () {
  'use strict';

  var UI = window.UI = {};
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  var NAMES = {
    raise: '抬高', lower: '压低', flatten: '压平', smooth: '抹平',
    paint: '上色', erase: '擦除', level: '定高'
  };

  var statusEl, tipEl;

  UI.init = function () {
    statusEl = $('#status');
    tipEl = $('#tip');

    /* 工具按钮 */
    $$('[data-tool]').forEach(function (b) {
      b.addEventListener('click', function () { UI.setTool(b.dataset.tool); });
    });

    /* 调色板 */
    var pal = $('#palette');
    Terrain.PALETTE.forEach(function (hex, i) {
      var s = document.createElement('button');
      s.className = 'sw' + (i === Brush.color ? ' on' : '');
      s.style.background = '#' + hex.toString(16).padStart(6, '0');
      s.dataset.color = i;
      s.title = '颜色 ' + i;
      s.addEventListener('click', function () {
        Brush.color = i;
        UI.setTool('paint');
        $$('#palette .sw').forEach(function (x) { x.classList.remove('on'); });
        s.classList.add('on');
      });
      pal.appendChild(s);
    });

    /* 半径 */
    var rs = $('#radius');
    rs.addEventListener('input', function () {
      Brush.radius = +rs.value;
      $('#radiusVal').textContent = rs.value;
    });

    /* 初始高度（定高用） */
    var hv = $('#height');
    hv.addEventListener('input', function () {
      Brush.height = +hv.value;
      $('#heightVal').textContent = hv.value;
    });

    /* 存 / 读 */
    $('#save').addEventListener('click', UI.download);
    $('#load').addEventListener('click', function () { $('#file').click(); });
    $('#file').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var d = JSON.parse(fr.result);
          if (Terrain.deserialize(d)) UI.say('已载入 ' + f.name);
          else UI.say('格式不对或尺寸不匹配');
        } catch (err) { UI.say('解析失败: ' + err.message); }
      };
      fr.readAsText(f);
      e.target.value = '';
    });

    /* 清空 / 铺平 */
    $('#clear').addEventListener('click', function () {
      if (confirm('清空全部地形？')) { Terrain.clear(); UI.say('已清空'); }
    });
    $('#flat').addEventListener('click', function () {
      Terrain.flat(1, Brush.color); UI.say('已铺平');
    });

    /* 快捷键 */
    window.addEventListener('keydown', function (e) {
      if (e.target && /input|textarea/i.test(e.target.tagName)) return;
      var map = { Digit1: 'raise', Digit2: 'lower', Digit3: 'flatten', Digit4: 'smooth', Digit5: 'paint', Digit6: 'erase', Digit7: 'level' };
      if (map[e.code]) { UI.setTool(map[e.code]); e.preventDefault(); return; }
      if (e.code === 'BracketLeft') { UI.setRadius(Brush.radius - 1); }
      if (e.code === 'BracketRight') { UI.setRadius(Brush.radius + 1); }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); UI.download(); }
    });

    UI.setTool('raise');

    /* 每帧：重建几何 + 刷状态栏 */
    var acc = 0;
    Engine.onFrame(function (dt, t) {
      Terrain.update();
      acc += dt;
      if (acc > 0.4) {
        acc = 0;
        if (statusEl) statusEl.textContent = '格子 ' + Terrain.W + '×' + Terrain.H + ' · 笔刷半径 ' + Brush.radius + ' · 工具 ' + NAMES[Brush.tool];
      }
    });

    UI.say('左键刷 · 右键转视角 · 中键/Shift 平移 · WASD 移动 · 滚轮缩放');
  };

  UI.setTool = function (t) {
    Brush.tool = t;
    $$('[data-tool]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tool === t);
    });
    if (tipEl) tipEl.textContent = NAMES[t] || t;
  };

  UI.setRadius = function (r) {
    Brush.radius = Math.max(0, Math.min(8, r | 0));
    var rs = $('#radius');
    rs.value = Brush.radius;
    $('#radiusVal').textContent = Brush.radius;
  };

  UI.say = function (msg) {
    var el = $('#msg');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(UI._t);
    UI._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  };

  UI.download = function () {
    var data = JSON.stringify(Terrain.serialize());
    var blob = new Blob([data], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'terrain.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    UI.say('已导出 terrain.json');
  };
})();
