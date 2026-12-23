# Frank 的博客

基于 [Hexo](https://hexo.io/) 8.1.2 + [Fluid](https://hexo.fluid-dev.com/) 1.9.9 的静态博客，部署在 GitHub Pages：https://ffrankwang.github.io/

## 快速开始

```bash
npm ci               # 安装依赖
npx hexo server      # 启动本地预览，默认端口 4001（若端口被占用可用 -p 指定）
npx hexo generate    # 生成静态文件到 public/
```

本地修改内容、配置或主题后，用 `npx hexo clean` 清理缓存再生成即可。

### 本地服务（systemd）

本地预览已配置为用户级 systemd 服务 `hexo-blog.service`（配置文件位于 `~/.config/systemd/user/hexo-blog.service`），随 WSL 启动自动运行，监听 `0.0.0.0:4001`（必须显式绑定 IPv4，否则仅监听 IPv6，Windows 侧无法通过 `localhost` 访问）：

```bash
systemctl --user status hexo-blog.service     # 查看状态
systemctl --user restart hexo-blog.service    # 重启
journalctl --user -u hexo-blog.service -f     # 查看日志
```

## 管理端

启动 Hexo 服务后访问：

- 文章管理：`http://localhost:4001/pro/`（Hexo Pro）
- 相册管理：`http://localhost:4001/pro/studio/gallery`
- 片刻管理：`http://localhost:4001/pro/studio/moments`

管理端只在本地 `hexo server` 运行时可用，不会发布到 GitHub Pages。首次使用 Hexo Pro 时需要设置管理账号，或者选择「稍后再设置」。Studio 页面与 Hexo Pro 共用同一登录状态。

管理端二次开发代码位于 `lib/studio/`、`admin/studio/` 和 `scripts/studio-*.js`，**不要直接改 `node_modules/hexo-pro`**。Hexo Pro 在 `package.json` 中固定为精确版本 `2.1.0-beta.3`，由 `package-lock.json` 锁定安装内容。

### 相册

- 在「相册管理」上传 JPEG / PNG / WebP（单张 ≤ 30MB），上传时会自动生成本地缩略图和 1920px 显示图。
- 支持多分类、分类重命名/删除、同月内拖拽排序、回收站恢复与永久删除。
- 网页实际使用的图片在 `source/img/gallery/thumb/` 和 `display/`，由 Git 跟踪；因此重新 clone 后本地预览也能直接看到图片。
- 原图只保存在本机 `gallery-photos/`（Git 忽略，不上传 GitHub）。
- 相册数据源是 `source/_data/gallery.yml`；相册页 `source/gallery/index.md` 只保留 `{% gallery_timeline %}`。
- 本地预览会读取实时的 `source/_data/gallery.yml`；构建时会生成 `studio/data/gallery.json` 和静态相册页。

### 片刻

- 在「片刻管理」新建、编辑、删除短记，可附最多 9 张配图。
- 前台地址是 `/moments/`，导航中显示「片刻」。短记只出现在这个独立页面，不进入首页、归档、搜索。
- 数据在 `source/_data/moments.yml`，配图在 `source/img/moments/`；配图原图在本地 `moments-photos/`（被忽略）。
- 页面使用 `{% moments_timeline %}` 标签；本地保存后刷新前台即可看到最新内容。

### 发布

管理端顶部「发布到 GitHub」按钮会：

1. 将当前本地改动 `git add -A` 并提交；
2. 把当前分支推送到 `origin`（源码仓库 `ffrankwang/blog`）；
3. 运行 `npx hexo deploy --generate`，生成并发布到 `ffrankwang.github.io`。

发布前需要 WSL 的 Git 凭据能访问 GitHub。发布不会强制推送；如果远端有新提交，先手动同步后再发布。源码仓库和 Pages 站点仓库分开，不要把源码同步与生成站点的部署设为同一分支。

## 已移除的旧功能

- 「标签」已从导航和前台移除，Fluid 的标签页已关闭，`hexo-generator-tag` 已移除；旧文章的 tags frontmatter 仍保留但不再展示。
- 旧的 `npm run gallery` 自动相册脚本已移除，统一改用管理端上传。旧的 `scripts/generate-gallery.js` 已删除。

## 目录

- `source/_posts/`：文章 Markdown
- `source/_data/gallery.yml`、`moments.yml`：相册与片刻数据
- `source/gallery/`、`source/moments/`：对应页面入口
- `source/img/gallery/`：网页用相册图（Git 跟踪）
- `source/css/gallery.css`、`moments.css`，`source/js/gallery.js`、`moments.js`：前台展示
- `admin/studio/`：管理端扩展界面
- `lib/studio/`：相册/片刻数据层、渲染与服务端 API
- `scripts/studio-admin.js`、`studio-content.js`、`studio-data.js`：Hexo 接入点
- `docs/requirements/`、`docs/design/`：需求确认稿与设计稿
