<img src="docs/assets/awg.svg" width="64" height="64" alt="AWG">

# AWG

用浏览器管理自己的 AmneziaWG 服务器。给手机和电脑分别生成连接配置，查看用量、设置限速，也能为不同网站选择出口。

**[在线使用文档](https://slobys.github.io/awg-ui/) · [连接第一台设备](https://slobys.github.io/awg-ui/quick-start.html) · [常见问题](https://slobys.github.io/awg-ui/faq.html) · [最新版本](https://github.com/slobys/awg-ui/releases/latest)**

[中文](README.zh.md) · [English](docs/reference/README.md) · [Русский](README.ru.md) · [فارسی](README.fa.md)

## 一键安装

准备一台 Ubuntu 20.04+ 或 Debian 11+ 服务器（x86_64 或 arm64）。通过 SSH 登录后，以 root 身份运行以下命令。

```bash
curl -fsSL https://raw.githubusercontent.com/slobys/awg-ui/main/install.sh | bash
```

按提示选择安装方式，保存最后显示的完整链接和密码。首次使用可选 Docker 和 HTTPS。需要帮助时查看[安装步骤](docs/guide/installation.md)。

> **防火墙：** 在服务器和云安全组放行 AWG 的 UDP 端口。使用公开 HTTPS 面板时还需要管理 TCP 端口。通过 HTTP 验证自动证书时保留 TCP 80 供签发和续期。

## 连接第一台设备

1. 登录面板，打开 **客户端 → 添加客户端**，给设备取个名字。
2. 点设备名，下载通用 `.conf`。AmneziaVPN 可粘贴短 `vpn://` 链接，长密钥请下载 `.vpn` 导入。
3. 在设备上连接，访问一个网站，再回面板查看在线状态。只用一台服务器时，保留默认出口「直连」即可。

从 v1.26.4 开始，新导出的配置默认启用[智能分流](https://slobys.github.io/awg-ui/split.html)。中国大陆和局域网 IPv4 走本地，其他公网 IPv4 走 AWG。升级后，请重新下载并导入配置。

## 日常维护

在 **系统** 中下载备份、检查更新。忘记入口时在服务器运行 `awg-router info`，查看日志用 `awg-router logs`。更多操作见[更新、备份与迁移](docs/guide/maintenance.md)。

<details>
<summary>故障排查与版本回退</summary>

### 如果出了问题

- 设备一直离线时核对 UDP 端口。AmneziaVPN 粘贴 `vpn://` 报错 900 时，点「+ → 包含连接配置的文件」，选择通用 `.conf` 或 `.vpn`。
- 客户端无法访问 `100.100.100.200`、`168.63.129.16` 等云服务专用地址。默认的容器隔离仍允许使用 AmneziaDNS。

旧安装要改用本仓库时，先备份，再运行 `AWGR_REPO=slobys/awg-ui awg-router update`。如需回退，将下面的 `vX.Y.Z` 换成实际版本标签，以 root 身份运行。

```bash
AWGR_SRC_URL=https://github.com/slobys/awg-ui/releases/download/vX.Y.Z/awg-router.tar.gz awg-router update
```

本项目发布的归档会按其旁边的 `.sha256` 检查。1.25.0 之前的安装器可能将 Compose 和 buildx 更新到未经本项目验证的版本。

</details>

---

基于 [AWG Router](https://github.com/r-slashslash/AWG-Router) 二次开发，安装与更新来自 [slobys/awg-ui](https://github.com/slobys/awg-ui)。[详细参考与致谢](docs/reference/README.zh.md) · [MIT 许可证](LICENSE)
