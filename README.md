# 题序（tixu）- 离线题库练习 PWA


## MVP 功能
- 多题库管理：导入 xlsx、按题目ID合并更新/整库替换、删除题库
- 练习模式：随机练习 / 章节练习 / 错题练习 / 今日复习（到期优先）
- 抽题：按一级/二级/三级章节筛选，显示可选题量，数量可选 50/100/150/200 或自定义（最大 200）
- 题型：单选、多选（多选全对得分），匹配题；架构预留其他题型
- 中英文：支持题干/选项/解析英文切换（按题切换，英文仅查看不可答题）
- 错题本：自动收录错题、错因/备注、连续答对掌握、间隔复习、状态管理（新错题/复习中/已掌握/已忽略）、导出 CSV/打印清单
- 记录：按题次统计正确率，练习场次与作答明细
- 备份：导出/导入 JSON 备份（含图片与记录）
- PWA：可安装，离线使用（静态资源缓存 + 本地 IndexedDB）

## 模板
- 应用内可下载 `题序-题库导入模板-v3（含英文）.xlsx`
- 支持预留/扩展字段：`题目ID`、`三级章节`、`标签`、`状态`、英文列（`题目（英文）`/`选项A~H（英文）`/`解析（英文）`）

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

## 常见问题

### 1. 打开后是空白页
- 检查是否完整上传了 `dist/`（不是只上传了 `index.html`）
- 检查静态资源路径是否 404（浏览器开发者工具 Network）
- 如果是仓库子路径部署，确认使用的是本项目默认的 `base: './'` 构建产物


