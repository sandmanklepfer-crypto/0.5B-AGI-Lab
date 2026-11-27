# 地形引擎模板 · Engine Template

一个**从零开始**的 3D 地形编辑模板。没有任何成品游戏内容，没有任何贴图，
没有任何光照烘焙 —— 只有纯色平台 + 笔刷 + 实时光照。

原版《天泪纪元》的链接和代码**完全没动**，这是另外一套独立的空白骨架，
用来给别人二改：想做什么游戏，就在这块空地上自己搭。

- 在线地址：`https://sandmanklepfer-crypto.github.io/0.5B-AGI-Lab/template/`
- 源码分支：`engine-template`（独立孤儿分支，只含模板本身）

---

## 一、为什么是"纯色 + 无烘焙"

成品游戏里地面看起来有质感，靠的是两样东西：

| 做法 | 说明 | 模板里 |
|---|---|---|
| 贴图（`assets/tex/*.jpg`） | 沥青、砖、草地照片，贴到网格上 | ❌ 全部去掉 |
| 光照烘焙（`bakeCampGI()`） | 预计算一张 GI 贴图，注入 shader 当"假全局光" | ❌ 全部去掉 |

模板改用：

- **顶点色**：每个格子一个纯色，顶面原色、侧面自动压暗（模拟 AO，但不算烘焙）
- **实时光照**：`HemisphereLight` + 两盏 `DirectionalLight`，改一个参数就能看到变化
- **flatShading**：按面法线着色，柱子棱角分明，方便看清地形结构

好处是：改配色不用重新烘图，加一盏灯立刻生效，别人接手不用先学一套烘焙工具链。

---

## 二、操作

| 操作 | 键位 |
|---|---|
| 刷地形 | **鼠标左键** 按住拖动 |
| 转视角 | **右键** 拖动（或 `Alt` + 左键）|
| 平移 | **中键** 拖动（或 `Shift` + 左键）|
| 缩放 | 滚轮 |
| 前后左右移动 | `W` `A` `S` `D` / 方向键 |
| 左右旋转 | `Q` `E` |
| 切换工具 | `1`~`7` |
| 笔刷半径 | `[` `]` |
| 导出地形 | `Ctrl` + `S` |

工具：抬高 / 压低 / 压平 / 抹平 / 上色 / 擦除 / 定高。

---

## 三、文件结构

```
template/
├── index.html          界面（工具栏 + 调色板 + 参数面板）
├── js/
│   ├── engine.js       引擎骨架：场景 / 光照 / 主循环 / 相机
│   ├── terrain.js      地形数据 + 纯色几何生成（核心）
│   ├── brush.js        笔刷：射线拾取 + 编辑动作
│   ├── ui.js           工具栏 / 快捷键 / 存读档
│   └── main.js         启动入口 ← 你的游戏从这里开始写
└── vendor/three.min.js three.js 运行时（r128）
```

分层原则：**引擎（engine）不认地形，地形（terrain）不认笔刷，笔刷不认 UI**。
想换渲染方式只动 `terrain.js`，想换交互只动 `brush.js`。

---

## 四、怎么改成你自己的游戏

### 1. 改地形尺寸 / 配色

`js/terrain.js` 顶部：

```js
var W = 48, H = 48;   // 格子数
var CELL = 4;         // 每格多大
var STEP = 1.5;       // 每层多高
var MAXH = 16;        // 最高几层

var PALETTE = [ 0x39424e, 0x4d6b52, ... ];  // 你的配色
```

### 2. 加自己的东西

`js/main.js` 的 `startGame()` 里，直接往 `Engine.scene()` 里塞就行：

```js
function startGame() {
  var player = new THREE.Mesh(
    new THREE.BoxGeometry(2, 3, 2),
    new THREE.MeshLambertMaterial({ color: 0x62d0ff })
  );
  player.position.set(0, 3, 0);
  Engine.scene().add(player);

  Engine.onFrame(function (dt) {
    player.rotation.y += dt;      // 每帧回调
  });
}
```

### 3. 读地形高度（做碰撞 / 寻路 / 出生点）

```js
// 世界坐标 → 格子
var i = Math.floor(x / Terrain.CELL + Terrain.W / 2);
var j = Math.floor(z / Terrain.CELL + Terrain.H / 2);
var y = Terrain.getH(i, j) * Terrain.STEP;   // 这一格的地面高度
```

### 4. 换成别的材质

想加回贴图也完全可以，改 `terrain.js` 里的 `mat`：

```js
mat = new THREE.MeshStandardMaterial({
  map: yourTexture,
  vertexColors: true,
  flatShading: true
});
```

模板只是**默认不给**贴图，不是不能加。

### 5. 存档格式

导出的 `terrain.json` 长这样，可以拿去当关卡文件：

```json
{
  "version": 1,
  "W": 48, "H": 48, "CELL": 4, "STEP": 1.5,
  "heights": [0,0,0,1,1,...],
  "colors":  [0,0,0,1,1,...],
  "camera":  { "yaw": -0.7, "pitch": 0.62, "dist": 46, "target": [0,0,0] }
}
```

`heights` / `colors` 是长度 `W*H` 的数组，下标 `j*W + i`。

---

## 五、这份模板**没有**的东西

刻意留白，因为"成品"和"引擎"是两件事：

- ❌ 角色、技能、战斗、剧情
- ❌ 联机（原版走公共 MQTT，需要的话自己接，见 `tianlei3d/js/mqtt.js`）
- ❌ 模型加载（想要 GLTF 就把 `GLTFLoader.js` 放进来）
- ❌ 存档服务器 / 账号系统
- ❌ 音效

需要哪一个，就从原版对应文件里拿思路，但别把原版整套搬过来 ——
那又变成另一个成品了。

---

## 六、部署

已经托管在 GitHub Pages（`gh-pages` 分支的 `template/` 目录）。

自己改完推送：

```bash
git clone -b engine-template git@github.com:sandmanklepfer-crypto/0.5B-AGI-Lab.git
cd 0.5B-AGI-Lab
# 改文件...
git add -A && git commit -m "改了什么" && git push
```

想让线上生效，把改动同步到 `gh-pages` 的 `template/` 目录即可。

---

License：跟主仓库一致，见仓库根目录 `LICENSE`。
