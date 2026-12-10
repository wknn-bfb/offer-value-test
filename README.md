# Offer 价值偏好测试 H5｜V1.2

面向求职者的轻量价值偏好测试：8 道场景题，生成财富、自由、成长、稳定、生活五维偏好排序与占比。移动端优先的纯静态 H5，不推荐 Offer，不做心理诊断。

## 目录

```text
├── AGENTS.md             轻量虚拟产品通用开发与运营规约（可复用）
├── index.html            单文件 H5：样式、8 道题、评分映射、结果文案、交互
├── README.md
├── docs/
│   ├── 产品定位与商业模式.md
│   ├── 规则文档_V1.2.md    题库、评分、结果规则（题目/评分/文案以它为准）
│   ├── 开发记录.md
│   └── 运营与发帖记录.md   小红书发帖主题与数据台账
└── tests/
    ├── 测试记录.md
    ├── e2e.mjs             端到端测试脚本
    ├── e2e-output.txt      最近一次测试输出
    └── screenshots/        关键截图
```

## 本地运行

无需安装依赖，直接用浏览器打开 `index.html`。

## 运行测试

需要 Node 22+ 与本机 Chrome 或 Edge：

```bash
node tests/e2e.mjs
```

对线上地址测试：`TEST_URL=https://你的地址 node tests/e2e.mjs`（PowerShell：`$env:TEST_URL="https://..."; node tests/e2e.mjs`）。结果见 `tests/测试记录.md`。

## 评分

每题 A–E 分别对应五个维度之一，选中则该维度计数 +1。完成 8 题后 `占比 = 次数 / 8 × 100%`，步长 12.5 个百分点。同分如实并列，不人为打破；整数百分比独立四舍五入，合计可能为 99% 或 101%。

## 部署（GitHub Pages）

纯静态、无构建步骤，已部署到 GitHub Pages（HTTPS）：

- 仓库：`https://github.com/wknn-bfb/offer-value-test`
- 线上地址：`https://wknn-bfb.github.io/offer-value-test/`

如迁移到其他账号/仓库，只需在仓库 Settings → Pages 中选择 `main` 分支、根目录 `/`，保存后即可获得 `https://<用户名>.github.io/<仓库名>/` 的 HTTPS 地址。

## 当前不包含

支付/订单状态校验、卡密防转发控制、用户账号、云端答案存储。小红书已上架并通过自动私信发送链接试单（见 `docs/运营与发帖记录.md`），页面已接入百度统计（仅看访问趋势与设备分布）。

## 上线前验收

桌面 Chrome 的手机视口测试与线上 HTTPS 端到端测试已通过（见 `tests/测试记录.md`）。**真机尚未由开发侧完整实测**：如后续新增交互修改，请在 iOS Safari、安卓 Chrome、微信内置浏览器、小红书内置浏览器各走一遍，重点看长按保存图片、分享/复制和返回。
