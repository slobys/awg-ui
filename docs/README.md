# AWG 使用文档

**[打开在线文档](https://slobys.github.io/awg-ui/)**

第一次使用，先读 [安装与登录](guide/installation.md)，再按 [连接第一台设备](guide/quick-start.md) 导入配置。已有面板可以直接查下面的功能。

下载项目后，双击 [index.html](index.html) 即可离线阅读网页版，支持全文搜索、截图放大和深浅色切换。在 GitHub 内可直接阅读下方 Markdown 各章。

| 你想做什么 | 使用说明 |
| --- | --- |
| 弄懂设备、服务器和出口的关系 | [使用文档首页](guide/index.md) |
| 部署面板、登录、配置端口 | [安装与登录](guide/installation.md) |
| 导入手机或电脑并检查连接 | [连接第一台设备](guide/quick-start.md) |
| 查看运行状态、流量和故障记录 | [概览与日志](guide/overview.md) |
| 添加设备、设置有效期、限速、分享链接 | [客户端与限额](guide/clients.md) |
| 中国大陆与局域网走本地，其他公网 IPv4 经 AWG | [智能分流](guide/split.md) |
| 使用第二台服务器、SOCKS5 或多条线路 | [出口与负载均衡](guide/exits.md) |
| 按网站、网段或设备选出口 | [全局与客户端规则](guide/routing.md) |
| 调整连接参数、切换引擎 | [服务器与内核模块](guide/server.md) |
| 设置加密查询、处理域名解析失败 | [DNS 与域名解析](guide/dns.md) |
| 证书、密码与验证器 | [面板与登录安全](guide/system.md) |
| 接收告警、邀请设备和发送备份 | [Telegram 通知与管理](guide/telegram.md) |
| 升级版本、迁移到新服务器、回退或卸载 | [更新、备份与迁移](guide/maintenance.md) |
| 面板打不开、设备离线、安装模块失败 | [常见问题](guide/faq.md) |

## 详细参考

原版长文保留了高级参数、部署限制、开发说明和致谢。智能分流适用于 v1.26.4 及以上版本。

[中文](reference/README.zh.md) · [English](reference/README.md) · [Русский](reference/README.ru.md) · [فارسی](reference/README.fa.md) · [架构说明](ARCHITECTURE.md)

## 维护文档页面

编辑 `docs/guide/` 里的 Markdown、`tools/docs.html` 模板和 `docs/assets/site.css`、`site.js`。新增章节时同步调整 `tools/build_docs.py` 中的目录和本页链接。

在项目根目录生成静态网页和搜索索引。仅生成时需要 Python 3.9+ 与 markdown-it-py 4.0.0，面板和阅读器不需要该依赖。

```bash
python -m pip install markdown-it-py==4.0.0
python tools/build_docs.py
python -m http.server 18766 --bind 127.0.0.1 --directory docs
```

本机已有 Playwright 和 Chromium 时，运行 `node tests/docs_ui.cjs` 检查离线文档。预览服务启动后，运行 `node tests/docs_ui.cjs http://127.0.0.1:18766/` 检查 HTTP 下的搜索、主题和复制功能。

打开 [本地预览](http://127.0.0.1:18766/)。生成的 HTML、资源和搜索索引一起保存。GitHub Pages 从 `main` 分支的 `docs/` 目录发布，站内链接使用相对路径。
