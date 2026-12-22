"""Device split routing from state and share links to exported AWG profiles."""
import base64
import ipaddress
import json
import os
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())
os.environ.setdefault("DRY_RUN", "1")
os.environ.setdefault("PANEL_PASSWORD", "test-password")

from app import lists, panel, qr, split, users, web  # noqa: E402
from app.api import backup, clients, routing  # noqa: E402


class Req:
    def __init__(self, **body):
        self.body = body
        self.headers = {}

    def json(self):
        return self.body


def exported(conf):
    return [ip for line in conf.splitlines() if line.startswith("AllowedIPs = ")
            for ip in line.split(" = ")[1].split(", ")]


class DeviceRoutesTest(unittest.TestCase):
    def test_default_and_boundaries(self):
        self.assertEqual(split.policy({}), {"mode": "smart"})
        gateway, endpoint = "10.8.1.1", "198.51.100.22"
        nets, routes = split.routes(split.policy({}), gateway, endpoint)
        self.assertFalse(any(r.endswith("/0") for r in routes))  # Windows kill switch
        self.assertEqual(routes[-2:], ("::/1", "8000::/1"))
        self.assertEqual(len(list(ipaddress.collapse_addresses(map(ipaddress.ip_network, routes[-2:])))), 1)
        for ip in ("223.5.5.5", "114.114.114.114", "180.101.49.11", "192.168.1.1",
                   "127.0.0.1", "172.17.0.1", "10.8.1.2", "100.64.1.1", "169.254.1.2", endpoint):
            self.assertFalse(split.contains(nets, ip), ip)
        for ip in ("1.1.1.1", "8.8.8.8", "9.9.9.9", gateway, "198.51.100.21", "198.51.100.23"):
            self.assertTrue(split.contains(nets, ip), ip)
        bypass = lists.merge([split.country(), lists.parse_nets(split.LOCAL, endpoint)])
        self.assertEqual(nets.addresses + bypass.addresses, (1 << 32) + 1)
        self.assertEqual(lists.merge([nets, bypass]).addresses, 1 << 32)
        self.assertEqual(split.routes({"mode": "full"}, gateway, endpoint)[1], split.FULL)

    def test_custom(self):
        data = ["1.0.0.0/25", "1.0.0.128/25", "8.8.8.8", "8.8.8.8/32"]
        for mode in ("include", "exclude"):
            rule = split.validate({"mode": mode, "networks": data})
            self.assertEqual(rule["networks"], ["1.0.0.0/24", "8.8.8.8/32"])
            nets, _ = split.routes(rule, "10.0.0.1", "example.org")
            for ip in ("1.0.0.0", "1.0.0.255", "8.8.8.8"):
                self.assertEqual(split.contains(nets, ip), mode == "include")
            for ip in ("0.0.0.0", "1.0.1.0", "8.8.8.7", "255.255.255.255"):
                self.assertEqual(split.contains(nets, ip), mode == "exclude")
            self.assertTrue(split.contains(nets, "10.0.0.1"))

    def test_invalid(self):
        for entries in (None, [], ["::/0"], ["1.1.1.1/8"], ["1.1.1.1\nPostUp=bad"], ["0.0.0.0/0"],
                        ["0.0.0.0/1", "128.0.0.0/1"], [42], ["8.8.8.8"] * 257, "8.8.8.8"):
            with self.assertRaises(ValueError):
                split.validate({"mode": "include", "networks": entries})
        for obj in ([], None, {}, {"mode": "inherit"}, {"mode": "unknown"}):
            with self.assertRaises(ValueError):
                split.validate(obj)

    def test_refresh_preserves_last_good_data_and_falls_back_offline(self):
        original = split.BUNDLED.read_text("ascii")
        with tempfile.TemporaryDirectory() as directory, patch.object(split, "CACHE", Path(directory) / "cn.txt"):
            self.addCleanup(split.country.cache_clear)
            split.country.cache_clear()
            with patch.object(lists, "_fetch_direct", return_value=(original, True)):
                split.refresh_country()
            valid = split.country()
            for body, framed in ((original, False), (original[:1000], True), (original + "bad\n", True),
                                 (original + "0.0.0.0/0\n", True)):
                with patch.object(lists, "_fetch_direct", return_value=(body, framed)), self.assertRaises(ValueError):
                    split.refresh_country()
                self.assertIs(split.country(), valid)
                self.assertEqual(split.CACHE.read_text("ascii"), original)
            split.CACHE.write_text("corrupt\n")
            split.country.cache_clear()
            with self.assertLogs("awgr.split", "WARNING"):
                self.assertEqual(split.country().addresses, valid.addresses)


class SplitApiTest(unittest.TestCase):
    def setUp(self):
        panel.engine.reconcile()
        before = panel.store.snapshot()

        def restore():
            def undo(st):
                for field in ("client_splits", "settings"):
                    if field in before:
                        st[field] = before[field]
                    else:
                        st.pop(field, None)
            panel.store.mutate(undo)
            panel.engine.reconcile()

        self.addCleanup(restore)
        self.pk = clients.add_user(Req(name="split-check"))["public_key"]
        self.addCleanup(self.remove)
        panel.engine.reconcile()
        self.token = next(k for k, v in panel.store.snapshot()["shares"].items() if v["pk"] == self.pk)
        clients.put_global_split(Req(mode="smart"))

    def remove(self):
        if self.pk in panel.store.snapshot().get("keys", {}):
            clients.delete_user(self.pk)

    def check_amnezia_import(self, cfg):
        # ImportController::extractWireGuardConfig in 5.1.1.10 uses a QMap:
        # duplicate keys overwrite earlier values, even in the same [Peer].
        fields = {}
        for line in cfg["conf"].splitlines():
            key, sep, value = line.partition("=")
            if sep:
                fields[key.strip()] = value.strip()
        imported = [ip.strip() for ip in fields["AllowedIPs"].split(",")]
        routes = exported(cfg["conf"])
        self.assertEqual(len(imported), len(routes))
        self.assertEqual(cfg["conf"].count("\nAllowedIPs = "), 1)
        self.assertTrue(imported == routes)
        payload = base64.urlsafe_b64decode(cfg["link"][6:] + "==")
        doc = json.loads(zlib.decompress(payload[4:]))
        profile = json.loads(doc["containers"][0]["awg"]["last_config"])
        self.assertTrue(profile["config"] == cfg["conf"])
        self.assertTrue(profile["allowed_ips"] == imported)
        return lists.parse_nets(*imported)

    def test_native_import_matches_device_routes(self):
        for mode, addresses in (("smart", []), ("include", ["8.8.8.8", "1.0.0.0/24"]),
                                ("exclude", ["223.5.5.5", "192.168.0.0/16"]), ("full", [])):
            with self.subTest(mode=mode):
                clients.put_client_split(Req(mode=mode, networks=addresses), self.pk)
                cfg = clients.user_config(Req(), self.pk)
                nets = self.check_amnezia_import(cfg)
                expected = panel.engine.srv.device_routes(panel.store.snapshot(), self.pk)[1]
                self.assertEqual(nets.starts, expected.starts)
                self.assertEqual(nets.ends, expected.ends)
                if mode == "smart":
                    self.assertTrue(split.contains(nets, "8.8.8.8"))
                    self.assertFalse(split.contains(nets, "223.5.5.5"))
                    self.assertFalse(split.contains(nets, "192.168.1.1"))
                elif mode == "full":
                    self.assertEqual(tuple(exported(cfg["conf"])), split.FULL)

    def test_export_and_share(self):
        cfg = clients.user_config(Req(), self.pk)
        prefixes = exported(cfg["conf"])
        self.assertGreater(len(prefixes), 4000)
        self.check_amnezia_import(cfg)
        self.assertEqual(prefixes[-2:], ["::/1", "8000::/1"])
        with self.assertRaises(qr.QRTooBig):
            qr.matrix(cfg["conf"])
        shared = clients.share_data(Req(), self.token)["config"]
        self.assertTrue(shared["conf"] == cfg["conf"])
        self.assertTrue(shared["link"] == cfg["link"])
        req = Req()
        req.headers["X-Status-Only"] = "1"
        with patch.object(panel.engine.srv, "client_config") as generate:
            self.assertIsNone(clients.share_data(req, self.token)["config"])
            generate.assert_not_called()

    def test_override_inherit_trace_and_delete(self):
        def via(ip, pk=None):
            return routing.trace(Req(client=pk, ip=ip, device=True))["via_tunnel"]

        def mode():
            return clients.user_config(Req(), self.pk)["split_mode"]

        server = panel.engine.srv
        sc, _ = server.load(server._target())
        before = sc.peer(self.pk).allowed_ips
        gateway = server._dns_live() or users.panel_dns_addr(sc)
        self.assertTrue(via(gateway, self.pk))
        self.assertIn(gateway + "/32", exported(clients.user_config(Req(), self.pk)["conf"]))
        self.assertFalse(via("223.5.5.5", self.pk))
        self.assertTrue(via("8.8.8.8", self.pk))
        self.assertNotIn("via_tunnel", routing.trace(Req(client=self.pk, ip="223.5.5.5")))
        clients.put_client_split(Req(mode="full"), self.pk)
        self.assertEqual(tuple(exported(clients.user_config(Req(), self.pk)["conf"])), split.FULL)
        self.assertTrue(via("223.5.5.5", self.pk))
        self.assertFalse(via("223.5.5.5"))
        clients.put_global_split(Req(mode="include", networks=["1.1.1.1"]))
        self.assertEqual(mode(), "full")
        self.assertFalse(via("8.8.8.8"))
        self.assertTrue(via("8.8.8.8", self.pk))
        clients.put_client_split(Req(mode="inherit"), self.pk)
        self.assertEqual(mode(), "include")
        self.assertFalse(via("8.8.8.8", self.pk))
        self.assertTrue(via("1.1.1.1", self.pk))
        clients.put_client_split(Req(mode="exclude", networks=["8.8.8.8"]), self.pk)
        self.assertEqual(mode(), "exclude")
        self.assertEqual(server.load(server._target())[0].peer(self.pk).allowed_ips, before)
        self.remove()
        self.assertNotIn(self.pk, panel.store.snapshot().get("client_splits", {}))
        with self.assertRaises(web.HTTPError) as err:
            clients.put_client_split(Req(mode="full"), self.pk)
        self.assertEqual(err.exception.code, 404)

    def test_invalid_api_and_backup(self):
        with self.assertRaises(web.HTTPError):
            clients.put_global_split(Req(mode="inherit"))
        with self.assertRaises(web.HTTPError) as err:
            clients.put_client_split(Req(mode="exclude", networks=["invalid"]), self.pk)
        self.assertEqual(err.exception.field, "networks")
        self.assertEqual(split.policy(panel.store.snapshot(), self.pk), {"mode": "smart"})
        data = {"settings": {"client_split": {"mode": "full"}},
                "client_splits": {self.pk: {"mode": "include", "networks": ["8.8.8.8"]}}}
        restored = backup.clean_backup_state(data)
        self.assertEqual(split.policy(restored), {"mode": "full"})
        self.assertEqual(split.policy(restored, self.pk), {"mode": "include", "networks": ["8.8.8.8/32"]})
        data["client_splits"][self.pk]["networks"] = ["1.1.1.1\nPostUp=bad"]
        with self.assertRaises(web.HTTPError):
            backup.clean_backup_state(data)
