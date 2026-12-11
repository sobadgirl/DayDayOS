# DayDayOS 官网

官网 https://daydayos.ai 的源码。推送到 main 后由 `.github/workflows/pages.yml` 自动生成并发布到 GitHub Pages。

纯静态网站，中文在根目录，英文在 `/en/`。不依赖任何框架，生成脚本只用 Python 3 标准库。

## 目录

```
src/
  build.py              生成脚本，全部中英文文案都在里面的 T 字典
  static/assets/        样式、脚本、图片（截图、徽标、微信二维码、分享图）
dist/                   正式站点（生成产物，不提交）
preview/                预览版（链接带 index.html，可直接双击打开，不提交）
```

## 生成

```
cd website
python3 src/build.py            # 生成 dist/
python3 src/build.py --preview  # 生成 preview/
```

改文案：编辑 `src/build.py` 里的 `T["zh"]` 和 `T["en"]`，再运行上面的命令。
改样式：编辑 `src/static/assets/css/site.css`。

## 页面

| 页面 | 中文 | 英文 | 收录 |
| --- | --- | --- | --- |
| 首页 | `/` | `/en/` | 是 |
| 功能 | `/features/` | `/en/features/` | 是 |
| 下载与安装步骤 | `/download/` | `/en/download/` | 是 |
| 安装后欢迎页 | `/welcome/` | `/en/welcome/` | 否（noindex） |
| 404 | `/404.html` | 同一页 | 否 |

客户端安装后可以打开 `https://daydayos.ai/welcome/`（英文 `/en/welcome/`）。

## GitHub 入口

导航栏右侧有 GitHub 按钮，首页和下载页的下载区下方有「在 GitHub 上 Star」按钮，页脚“社区”栏和底栏都有仓库链接，欢迎页也有入口。Star 数由 `site.js` 在浏览器里请求 GitHub API 获取，并在 localStorage 缓存 1 小时；请求失败或被限流时只显示 GitHub 图标，不显示数字。仓库地址在 `build.py` 顶部的 `GITHUB`。

## SEO

每页有独立的 title、description、canonical、hreflang、Open Graph 和 Twitter 卡片；首页有 SoftwareApplication 与 FAQPage 结构化数据；`sitemap.xml` 和 `robots.txt` 已生成。主域名为 `https://daydayos.ai`（在 `build.py` 顶部的 `SITE` 修改），`daydayos.com` 在 GoDaddy 用 301 转发到 `daydayos.ai`。

## 待确认的占位

- “免费使用”：全站多处使用，按推荐先写成长期免费。
- 桌面版系统要求：“Apple 芯片与 Intel 芯片”“Windows 10 与 11”是按 Electron 默认支持范围写的。
- “使用说明”链接指向 GitHub 上的 `docs/USER-GUIDE.md`，需要仓库公开才能打开。
- 截图直接取自应用 README，里面能看到个人名称和本机路径，之后建议换成演示数据重新截图。
