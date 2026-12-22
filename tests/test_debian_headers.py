"""Offline coverage for the Debian host helper shipped with install.sh."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tools import debian_headers as headers

RELEASE = "6.12.121+deb13-cloud-amd64"
PACKAGE = "linux-headers-" + RELEASE
VERSION = "6.12.121-1"


class DebianHeaderTests(unittest.TestCase):
    def test_uses_installed_image_version_and_architecture(self):
        missing = subprocess.CompletedProcess([], 1, "")
        installed = subprocess.CompletedProcess([], 0, f"installed {VERSION} amd64")
        with patch.object(subprocess, "run", side_effect=[missing, installed]) as query:
            self.assertEqual(headers.kernel_package(RELEASE), (VERSION, "amd64"))
            self.assertEqual(query.call_args.args[0][-1], "linux-image-" + RELEASE + "-unsigned")
        with patch.object(subprocess, "run", return_value=missing), self.assertRaises(ValueError):
            headers.kernel_package("6.1-custom")

    def test_only_matching_architecture_and_debian_archives(self):
        binaries = [{"architecture": arch, "hash": digit * 40} for arch, digit in (("arm64", "a"), ("amd64", "b"))]
        files = [{"archive_name": name, "first_seen": "20261207T121001Z"} for name in ("unknown", "debian-security")]
        with patch.object(headers, "lookup", side_effect=[binaries, files]) as lookup:
            first, retry = headers.snapshots(PACKAGE, VERSION, "amd64", "trixie")
        self.assertIn("121%2Bdeb13", lookup.call_args_list[0].args[0])
        self.assertIn("b" * 40, lookup.call_args.args[0])
        self.assertEqual(first, "https://snapshot.debian.org/archive/debian-security/20261207T121001Z/ trixie-security main")
        self.assertIn("20261208T121001Z", retry)

    def test_signed_snapshot_only_supplies_matching_kernel_packages(self):
        common = "linux-headers-6.12.121+deb13-common"
        kbuild = "linux-kbuild-6.12.121+deb13"
        record = f"Depends: {common} (= {VERSION}), linux-image-{RELEASE}, {kbuild}, gcc-14\n"
        with tempfile.TemporaryDirectory() as tmp, patch.object(subprocess, "run") as run, \
                patch.object(subprocess, "check_output", return_value=record):
            run.return_value.returncode = 100  # no current kbuild for this ABI
            work = Path(tmp)
            for pkg in [PACKAGE, common, kbuild]:
                (work / (pkg + ".deb")).touch()
            files = headers.download(work, "https://snapshot.debian.org/archive/debian/20261207T121001Z/ trixie main",
                                     PACKAGE, VERSION)
            self.assertEqual(len(files), 3)
            source = (work / "snapshot.list").read_text()
            self.assertIn("signed-by=/usr/share/keyrings/debian-archive-keyring.gpg check-valid-until=no", source)
            self.assertNotIn("trusted=yes", source)
            cmd = run.call_args.args[0]
            self.assertIn("Dir::Etc::sourceparts=-", cmd)
            self.assertIn(f"Dir::State::lists={work}/lists", cmd)
            self.assertEqual(cmd[cmd.index("download") + 1:], [p + "=" + VERSION for p in [PACKAGE, common, kbuild]])

    def test_blocks_unsafe_plans_before_install(self):
        for action in ("Remv libfoo", "Purg package", "Inst linux-image-cloud-amd64",
                       "The following packages will be DOWNGRADED:"):
            with self.subTest(action=action), patch.object(subprocess, "run") as install, \
                    patch.object(subprocess, "check_output", return_value="Reading package lists...\n" + action):
                with self.assertRaises(ValueError):
                    headers.install(["/tmp/header.deb"])
                install.assert_not_called()

    def test_simulates_the_same_transaction_with_regular_sources(self):
        with patch.object(subprocess, "check_output", return_value="Inst linux-headers-test") as simulate, \
                patch.object(subprocess, "run") as install:
            headers.install(["/tmp/header.deb"])
        plan, actual = simulate.call_args.args[0], install.call_args.args[0]
        self.assertEqual(plan[:2], ["apt-get", "-s"])
        self.assertEqual(actual, ["apt-get", "-y", *plan[2:]])
        self.assertIn("--no-remove", actual)
        self.assertIn("dkms", actual)
        self.assertFalse(any("snapshot" in arg for arg in actual))

    def test_retries_failed_download_but_never_a_failed_install(self):
        error = subprocess.CalledProcessError(100, ["apt-get"])
        with patch.dict(os.environ), patch.object(headers.platform, "freedesktop_os_release",
                return_value={"ID": "debian", "VERSION_CODENAME": "trixie"}), \
                patch.object(Path, "is_file", return_value=True), \
                patch.object(headers, "kernel_package", return_value=(VERSION, "amd64")), \
                patch.object(headers, "snapshots", return_value=["first", "second", "third"]), \
                patch.object(headers, "download", side_effect=[error, ["file.deb"]]) as download, \
                patch.object(headers, "install", side_effect=error) as install:
            with self.assertRaises(subprocess.CalledProcessError):
                headers.main()
            self.assertEqual(download.call_count, 2)
            install.assert_called_once_with(["file.deb"])
            for call in download.call_args_list:
                self.assertFalse(call.args[0].exists())
