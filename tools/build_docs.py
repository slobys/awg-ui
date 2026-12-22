"""Сборка справки из docs/guide. Пакет markdown-it-py нужен только для сборки."""

import json
import re
from html import escape
from pathlib import Path
from string import Template

from markdown_it import MarkdownIt

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
SECTIONS = {
    "开始使用": [
        ("index", "使用文档"),
        ("installation", "安装与登录"),
        ("quick-start", "连接第一台设备"),
    ],
    "日常管理": [
        ("overview", "概览与日志"),
        ("clients", "客户端与限额"),
        ("split", "智能分流"),
        ("exits", "出口与负载均衡"),
        ("routing", "全局与客户端规则"),
    ],
    "服务器与系统": [
        ("server", "服务器与内核模块"),
        ("dns", "DNS 与域名解析"),
        ("system", "面板与登录安全"),
        ("telegram", "Telegram 通知与管理"),
    ],
    "维护与排查": [
        ("maintenance", "更新、备份与迁移"),
        ("faq", "常见问题"),
    ],
}
PAGES = {slug: title for pages in SECTIONS.values() for slug, title in pages}
MD = MarkdownIt("commonmark", {"html": False}).enable("table")


def nav(current):
    result = []
    for group, pages in SECTIONS.items():
        result.append(f"<h2>{group}</h2>")
        for slug, title in pages:
            active = ' aria-current="page"' if current == slug else ""
            result.append(f'<a href="{slug}.html"{active}>{title}</a>')
    return "\n".join(result)


def pager(current):
    slugs = list(PAGES)
    links = []
    for delta, rel, label in [(-1, "prev", "← 上一页"), (1, "next", "下一页 →")]:
        i = slugs.index(current) + delta
        if 0 <= i < len(slugs):
            slug = slugs[i]
            links.append(f'<a rel="{rel}" href="{slug}.html"><small>{label}</small>{PAGES[slug]}</a>')
    return "\n".join(links)


def chapter(slug, title, search):
    source = (DOCS / "guide" / f"{slug}.md").read_text(encoding="utf-8")
    if slug != "index" and not source.startswith(f"# {title}\n"):
        raise ValueError(f"Unexpected title in {slug}")
    tokens = MD.parse(source)
    toc = {}
    entry = [f"{slug}.html", title, "", ""]
    search.append(entry)
    for i, tok in enumerate(tokens):
        if tok.type == "heading_open" and tok.tag == "h2":
            name = tokens[i + 1].content
            anchor = re.sub(r"[^\w -]", "", name).strip().replace(" ", "-").lower()
            if not anchor or anchor in toc:
                raise ValueError(f"Invalid heading in {slug}: {name}")
            tok.attrSet("id", anchor)
            toc[anchor] = name
            entry = [f"{slug}.html#{anchor}", title, name, ""]
            search.append(entry)
        if tok.type == "inline" and tokens[i - 1].type == "heading_open":
            continue
        if tok.type == "fence":
            entry[3] += " " + tok.content.strip()
        for child in tok.children or ():
            if child.type == "link_open":
                href = child.attrGet("href")
                if href.endswith(".md") and href[:-3] in PAGES:
                    child.attrSet("href", href[:-3] + ".html")
            if child.type == "image":
                src = child.attrGet("src")
                child.attrSet("src", src.removeprefix("../"))
            if child.type in ("text", "code_inline"):
                entry[3] += " " + child.content
    body = MD.renderer.render(tokens, MD.options, {})
    toc_html = "\n".join(f'<a href="#{a}">{escape(label)}</a>' for a, label in toc.items())
    return body, toc_html


def build():
    template = Template((ROOT / "tools" / "docs.html").read_text(encoding="utf-8"))
    search = []
    for category, pages in SECTIONS.items():
        for slug, title in pages:
            body, toc = chapter(slug, title, search)
            heading = "" if slug == "index" else f'<p class="group">{category}</p>'
            page = template.substitute(
                title=title, nav=nav(slug), heading=heading, slug=slug,
                content=body, toc=toc, pager=pager(slug),
            )
            (DOCS / f"{slug}.html").write_bytes(page.encode("utf-8"))
    index = "window.awgDocs = " + json.dumps(search, ensure_ascii=False, indent=2) + ";\n"
    (DOCS / "assets" / "search-index.js").write_bytes(index.encode("utf-8"))
    print(f"Built {len(PAGES)} pages and {len(search)} search entries.")


if __name__ == "__main__":
    build()
