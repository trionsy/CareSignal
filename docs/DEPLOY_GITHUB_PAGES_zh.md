# GitHub Pages 部署（10 分钟）

CareSignal 是纯静态站点，不需要服务器、构建步骤或 API Key。GitHub Pages 可以直接托管，评审点开链接就能看。

## 一、先推代码

在 `ForgeHacks-CareSignal` 目录：

```bash
git init
git add .
git commit -m "CareSignal: non-contact health monitoring prototype for ForgeHacks December 2026"
git branch -M main
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

推送前确认：

- 仓库里没有 API Key、真实老人数据、访谈原文。
- `README.md` 的截图路径是 `screenshots/xxx.png`，大小写一致。
- 仓库设为 **Public**（Private 仓库的 Pages 需要 Pro，且评审未必能访问）。

## 二、开启 Pages

1. 打开仓库 → **Settings** → 左侧 **Pages**。
2. **Build and deployment** → Source 选 **Deploy from a branch**。
3. Branch 选 **main**，目录选 **/(root)**，点 **Save**。
4. 等 1–2 分钟。页面顶部会出现：

   `https://<用户名>.github.io/<仓库名>/`

## 三、为什么根目录能直接打开

仓库根目录有一个 `index.html`，它会把访问者带到 `prototype/`，并保留查询参数。所以下面这些链接都能用：

- `https://<用户名>.github.io/<仓库名>/`
- `https://<用户名>.github.io/<仓库名>/?scenario=fall&t=141&view=live`
- `https://<用户名>.github.io/<仓库名>/?view=model`
- `https://<用户名>.github.io/<仓库名>/?lang=zh`

`.nojekyll` 让 Pages 跳过 Jekyll 处理，静态文件按原样发布。

## 四、部署后自检

- [ ] 首页自动进入 Live 视图，没有白屏。
- [ ] `?scenario=fall&t=141&view=live` 直接显示 02:20 的跌倒警报。
- [ ] Day timeline 有 24 小时曲线和真值标注带。
- [ ] Model & data 显示 94.7% / 93.1% / 0.939 / 0.995。
- [ ] 手机打开无横向滚动条。
- [ ] 浏览器控制台无 404（尤其是 `data/scenarios.json`、`assets/*`）。
- [ ] README 里的 7 张截图在 GitHub 页面上能显示。

## 五、常见问题

**404 / 页面还是旧版**
Pages 第一次发布要 1–2 分钟；之后每次 push 再等约 1 分钟。用无痕窗口打开，避免缓存。

**CSS/JS 404**
GitHub 区分大小写。检查 `assets/styles.css`、`assets/app.js`、`data/scenarios.json` 的路径拼写。

**图片不显示**
确认 `screenshots/` 已提交，文件名与 README 完全一致。

**想用自定义域名**
Settings → Pages → Custom domain，填域名并按提示加 CNAME 记录。比赛评审用默认 `github.io` 链接就够。

## 六、把链接填回材料

部署成功后，把链接加到：

1. `README.md` 的 “Run the demo” 段。
2. Devpost 的 “Try it out” 字段（`docs/DEVPOST_FIELDS_EN.md`）。
3. 视频简介第一行。

建议格式：

```text
Live demo: https://<用户名>.github.io/<仓库名>/
```
