# 题序（tixu）- 离线题库练习 PWA

单人、本地、离线优先的题库练习应用。支持导入 `2668.xlsx` 同款模板，题干/选项图片可识别。

## MVP 功能
- 多题库管理：导入 xlsx、按题目ID合并更新/整库替换、删除题库
- 练习模式：随机练习 / 章节练习 / 错题练习 / 今日复习（到期优先）
- 抽题：按一级/二级/三级章节筛选，显示可选题量，数量可选 50/100/150/200 或自定义（最大 200）
- 题型：单选、多选（多选全对得分），匹配题（兼容 2668 特殊格式）；架构预留其他题型
- 中英文：支持题干/选项/解析英文切换（按题切换，英文仅查看不可答题）
- 错题本：自动收录错题、错因/备注、连续答对掌握、间隔复习、状态管理（新错题/复习中/已掌握/已忽略）、导出 CSV/打印清单
- 记录：按题次统计正确率，练习场次与作答明细
- 备份：导出/导入 JSON 备份（含图片与记录）
- PWA：可安装，离线使用（静态资源缓存 + 本地 IndexedDB）

## 模板
- 应用内可下载 `题序-题库导入模板-v3（含英文）.xlsx`
- 兼容 2668 模板字段；支持预留/扩展字段：`题目ID`、`三级章节`、`标签`、`状态`、英文列（`题目（英文）`/`选项A~H（英文）`/`解析（英文）`）

## 本地运行
```bash
npm install
npm run dev
```

默认 Vite 会启动本地开发服务（已配置 `--host`，同局域网设备可访问）。

## 构建
```bash
npm run build
npm run preview
```

- 构建产物输出到 `dist/`
- `npm run preview` 用于本地预览构建结果（也可用于局域网验收）

## 部署指南

### 部署前说明（重要）
- 这是**纯静态前端**（无后端），部署后数据仍保存在**用户浏览器本机 IndexedDB**，不会跨设备同步。
- 已设置 `vite.config.js` 的 `base: './'`，适合 GitHub Pages 子路径和多数静态托管。
- PWA/离线/“添加到主屏幕”在 iOS 上建议使用 **HTTPS** 部署（GitHub Pages 默认 HTTPS）。
- 首次打开需要联网加载资源；之后可离线使用（前提是浏览器未清理站点数据）。

### 方案 A：GitHub Pages 自动部署（推荐，不用 git 命令）

本项目已提供工作流：`.github/workflows/deploy.yml`（push/上传到 `main` 分支后会自动构建并发布 `dist/`）。

#### 1. 在 GitHub 网页手工创建仓库
1. 登录 GitHub，点击右上角 `+` → `New repository`
2. 填写仓库名（例如 `tixu`）
3. 选择 `Public`（若要免费使用 Pages，公开仓库最省事；私有仓库按你的 GitHub 套餐权限而定）
4. **不要**勾选创建 README / .gitignore / License（避免和本项目文件冲突；勾选了也可以，但后续上传时注意覆盖）
5. 点击 `Create repository`

#### 2. 通过网页上传项目文件（核心步骤）
> 目标：把 `tixu/` 项目里的**源代码文件**上传到仓库根目录（仓库根目录应能直接看到 `package.json`、`vite.config.js`、`index.html`、`src/`、`public/`）。

1. 在本机打开项目文件夹：`/Users/I324754/Documents/题库系统/tixu/`（或你本地的 `tixu` 文件夹）
2. 准备上传的文件/文件夹（**只上传这些**）：
   - `.github/`（里面有 `workflows/deploy.yml`，用于自动部署）
   - `public/`
   - `src/`
   - `.gitignore`
   - `index.html`
   - `package.json`
   - `package-lock.json`
   - `README.md`
   - `vite.config.js`
3. **不要上传**：
   - `node_modules/`（体积大且不需要）
   - `dist/`（由 GitHub Actions 自动构建）
   - 本地题库文件（如 `2668.xlsx`）、个人备份 JSON（避免泄露）
4. 打开刚创建的 GitHub 仓库页面，点击 `Add file` → `Upload files`
5. 将上面的文件/文件夹拖拽到上传区域（浏览器会上传文件夹内容）
6. 页面下方 `Commit changes`：
   - Commit message 可填 `init tixu pwa`
   - 选择提交到 `main` 分支
7. 点击 `Commit changes`

#### 3. 补充确认 `.github/workflows/deploy.yml`（很重要）
GitHub Pages 自动部署依赖工作流文件。由于 `.github` 是隐藏文件夹，网页拖拽上传后请检查是否存在：

1. 在仓库首页打开 `.github/workflows/deploy.yml`
2. 如果能看到该文件，说明上传成功，可跳到下一步
3. 如果没有（或文件夹没上传上来），手工创建：
   - 点击 `Add file` → `Create new file`
   - 文件名输入：`.github/workflows/deploy.yml`（GitHub 会自动创建目录）
   - 将本项目中的 `.github/workflows/deploy.yml` 内容复制粘贴进去
   - 点击 `Commit changes`（提交到 `main`）

#### 4. 在 GitHub 页面启用 Pages（Actions）
1. 打开仓库 `Settings` → `Pages`
2. 在 `Build and deployment` 中找到 `Source`
3. 选择 **GitHub Actions**
4. 回到仓库 `Actions` 页面，查看 `Deploy PWA to GitHub Pages` 工作流
   - 首次上传后通常会自动触发
   - 如果没触发，可点进该 workflow，点击 `Run workflow` 手动执行一次（分支选 `main`）

#### 5. 访问部署地址
部署成功后，在 `Actions` 的部署任务或 `Settings → Pages` 页面会看到网址，通常是：
- `https://<用户名>.github.io/<仓库名>/`

用 iPhone/iPad 的 Safari 打开该 HTTPS 地址即可使用；首次打开后可按 PWA 方式添加到主屏幕。

#### 6. 后续更新（仍然不用 git 命令）
当你本地修改了代码后，可在 GitHub 网页端更新：

- **修改单个文件**：打开仓库中的对应文件 → 点击编辑（铅笔图标）→ 修改 → `Commit changes`
- **替换多个文件**：`Add file` → `Upload files` → 拖拽新文件（同名文件会作为新版本提交）→ `Commit changes`

每次提交到 `main` 后，GitHub Actions 会自动重新构建并发布。

> 注意：网页上传适合小项目/低频更新。若后续更新频繁，建议再改用 Git 客户端（非必须）。

### 方案 B：手动部署到任意静态托管（Netlify/Vercel/OSS/静态服务器）

#### 1. 本地构建
```bash
npm install
npm run build
```

#### 2. 上传 `dist/` 目录
将 `dist/` 内文件部署为静态站点根目录（或子目录）即可。

可用平台示例：
- GitHub Pages（手动）
- Netlify（拖拽 `dist` 或连接仓库）
- Vercel（静态构建输出 `dist`）
- 阿里云 OSS / 腾讯云 COS 静态网站托管
- Nginx / Caddy / 任意静态文件服务器

#### 3. Nginx 示例（参考）
```nginx
server {
  listen 80;
  server_name your-domain.com;
  root /var/www/tixu-dist;
  index index.html;

  location / {
    try_files $uri $uri/ /index.html;
  }
}
```

> 本项目是 hash 路由（`#/...`），通常不强制要求 SPA 回退规则；但保留 `try_files ... /index.html` 兼容性更好。

### 方案 C：局域网临时访问（开发/验收）
```bash
npm run dev
```
或
```bash
npm run build
npm run preview
```

然后在同一 Wi-Fi 下用 iPad/iPhone/电脑访问终端显示的局域网地址（如 `http://192.168.x.x:5173`）。

注意：局域网 HTTP 适合验收；iOS 的 PWA 安装与离线体验建议最终走 HTTPS。

## iPad / iPhone 安装（PWA）
1. 使用 Safari 打开部署后的 HTTPS 地址
2. 点击分享按钮
3. 选择“添加到主屏幕”
4. 从主屏幕图标打开（独立窗口，体验更接近 App）

## 更新与缓存说明（PWA）
- 应用使用 Service Worker 缓存静态资源，发布新版本后：
  - 先关闭已打开的应用页面/主屏幕 PWA 再重新打开
  - 如仍显示旧版本，可在浏览器中刷新，或清理该站点的网页数据后重开（会清空本地题库数据，清理前请先导出备份）
- 题库数据（IndexedDB）与代码缓存是两类数据：更新代码通常不需要清空题库数据。

## 数据与备份说明
- 数据存储在浏览器 IndexedDB，本机离线可用。
- iOS Safari/PWA 在空间紧张或长期未使用时可能清理站点数据，请定期导出备份。
- 建议在以下操作前导出 JSON 备份：
  - 清理浏览器站点数据
  - 重装系统/更换设备
  - 大批量导入或批量清理错题

## 常见问题

### 1. 打开后是空白页
- 检查是否完整上传了 `dist/`（不是只上传了 `index.html`）
- 检查静态资源路径是否 404（浏览器开发者工具 Network）
- 如果是仓库子路径部署，确认使用的是本项目默认的 `base: './'` 构建产物

### 2. iPhone 上“添加到主屏幕”后离线打不开
- 确认首次打开时网络正常，且已成功加载
- 确认使用 HTTPS 地址（非局域网 HTTP）
- iOS 可能清理站点数据，必要时重新打开一次并提前导出备份

### 3. 导入 2668 很慢/卡一下
- 2668 体积较大且包含图片，解析和写入 IndexedDB 需要时间，属于正常现象
- 建议导入时保持页面前台运行，等待导入报告完成

### 4. 更新了代码但页面没变化
- PWA 有缓存，关闭页面后重开；仍不生效再强制刷新
- 若手动部署，确认部署的是最新 `dist/` 而不是旧文件
