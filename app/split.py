"""Device-side IPv4 routing. Never apply these prefixes to a server peer."""
from __future__ import annotations

import bisect
import functools
import hashlib
import ipaddress
import logging
import re
import threading
from pathlib import Path

from . import config, domains, lists

# Bundled ipverse/country-ip-blocks country/cn/ipv4-aggregated.txt (CC0-1.0).
SOURCE = "https://raw.githubusercontent.com/ipverse/country-ip-blocks/master/country/cn/ipv4-aggregated.txt"
BUNDLED = Path(__file__).with_name("cn-ipv4.txt")
CACHE = Path(config.DATA_DIR) / "split-cn-ipv4.txt"
LOCAL = "0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/3"
FULL = ("0.0.0.0/0", "::/0")
log = logging.getLogger("awgr.split")


def policy(state: dict, pk: str | None = None) -> dict:
    return ((state.get("client_splits") or {}).get(pk)
            or (state.get("settings") or {}).get("client_split") or {"mode": "smart"})


def validate(value: dict) -> dict:
    """Validate again on backup import. Only canonical network strings reach a profile."""
    if not isinstance(value, dict):
        raise ValueError
    mode = value.get("mode")
    if mode in ("smart", "full"):
        return {"mode": mode}
    entries = value.get("networks")
    if mode not in ("include", "exclude") or not isinstance(entries, list) or not 1 <= len(entries) <= 256:
        raise ValueError
    nets = []
    for entry in entries:
        if not isinstance(entry, str) or not re.fullmatch(r"[0-9.]{7,15}(/[0-9]{1,2})?", entry):
            raise ValueError
        nets.append(ipaddress.IPv4Network(entry))
    collapsed = list(ipaddress.collapse_addresses(nets))
    if collapsed[0].prefixlen == 0:
        raise ValueError
    return {"mode": mode, "networks": [str(n) for n in collapsed]}


def _parse_cn(text: str) -> lists.Nets:
    entries = [s.strip() for s in text.splitlines() if s.strip() and not s.startswith("#")]
    if not 4000 <= len(entries) <= 20000:
        raise ValueError("incomplete country list")
    # Do not reparse validated entries with the permissive free-form list parser.
    prefixes = []
    for item in entries:
        net = ipaddress.IPv4Network(item)
        if str(net) != item or net.prefixlen < 8 or not net.is_global:
            raise ValueError("unexpected country prefix")
        prefixes.append(net)
    nets = lists.merge([prefixes])
    if len(nets) < 4000 or not 300_000_000 < nets.addresses < 400_000_000:
        raise ValueError("unexpected country coverage")
    return nets


@functools.lru_cache(maxsize=1)
def country() -> lists.Nets:
    try:
        return _parse_cn(CACHE.read_text(encoding="ascii"))
    except FileNotFoundError:
        pass
    except (OSError, ValueError) as exc:
        log.warning("Using bundled CN prefixes: %s", exc)
    return _parse_cn(BUNDLED.read_text(encoding="ascii"))


@functools.lru_cache(maxsize=1)
def country_tag(cn: lists.Nets) -> str:
    """Identify the effective prefixes, independent of cache file timestamps."""
    digest = hashlib.sha256(cn.starts)
    digest.update(cn.ends)
    return digest.hexdigest()


def refresh_country() -> None:
    # Download only the fixed source. Refuse truncated bodies and retain the last good file.
    text, framed = lists._fetch_direct(SOURCE, limit=512 * 1024)
    if not framed or not text.endswith("\n"):
        raise ValueError("incomplete country download")
    current = country()
    new = _parse_cn(text)
    # Count both removed and added addresses. Equal-size replacements must
    # not hide a large routing change behind an unchanged total.
    changed = 2 * lists.merge([current, new]).addresses - current.addresses - new.addresses
    if changed > current.addresses // 20 or len(new) < len(current) * 0.9:
        raise ValueError("unexpected change in country coverage")
    domains.write_atomic(str(CACHE), text)
    country.cache_clear()


def refresh_loop(stop: threading.Event) -> None:
    delay = 90
    while not stop.wait(delay):
        delay = 86400
        try:
            refresh_country()
        except Exception as exc:  # background updates must never prevent offline export
            log.warning("Keeping previous CN prefixes: %s", exc)
            delay = 3600


def _without(nets: lists.Nets) -> lists.Nets:
    """Complement of sorted, merged closed intervals, emitted as minimal CIDRs."""
    start = 0
    gaps = []
    for a, b in zip(nets.starts, nets.ends):
        if start < a:
            gaps.append((start << 32) | (a - 1))
        start = b + 1
    if start < 1 << 32:
        gaps.append((start << 32) | 0xffffffff)
    return lists.Nets(gaps)


def contains(nets: lists.Nets, addr: str) -> bool:
    ip = int(ipaddress.IPv4Address(addr))
    i = bisect.bisect_right(nets.starts, ip) - 1
    return i >= 0 and ip <= nets.ends[i]


@functools.lru_cache(maxsize=8)
def _routes(mode: str, entries: tuple[str, ...], cn: lists.Nets | None,
            gateway: str | None, endpoint: str) -> tuple[lists.Nets, tuple[str, ...]]:
    if mode == "full":
        return lists.parse_cidrs(FULL[0]), FULL
    nets = lists.parse_cidrs("\n".join(entries))
    if mode != "include":
        if cn is not None:
            nets = lists.merge([cn, lists.parse_nets(LOCAL)])
        nets = _without(nets)
    # Keep the tunnel's internal server (including panel DNS) reachable even
    # when the LAN bypass includes its address. Never tunnel our own endpoint.
    if gateway:
        nets = lists.merge([nets, lists.parse_cidrs(gateway)])
    if endpoint and endpoint != gateway:
        nets = _without(lists.merge([_without(nets), lists.parse_cidrs(endpoint)]))
    if not nets:
        raise ValueError("empty IPv4 routes")
    # A single /0 of either family enables AmneziaWG for Windows' kill switch
    # and blocks local IPv4 as well. Cover IPv6 without that side effect.
    v4 = nets.cidrs() if nets.addresses < 1 << 32 else ("0.0.0.0/1", "128.0.0.0/1")
    return nets, (*v4, "::/1", "8000::/1")


def routes(rule: dict, gateway: str | None, host: str):
    try:
        endpoint = str(ipaddress.IPv4Address(host))
    except ValueError:   # DNS name or IPv6 endpoint
        endpoint = ""
    mode = rule["mode"]
    return _routes(mode, tuple(rule.get("networks", ())), country() if mode == "smart" else None, gateway, endpoint)
