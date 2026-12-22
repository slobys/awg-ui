"""Host-side fallback for install.sh when Debian has retired the running ABI."""
import json
import os
import platform
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta
from itertools import islice
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

SNAPSHOT = "https://snapshot.debian.org"
KEYRING = Path("/usr/share/keyrings/debian-archive-keyring.gpg")


def kernel_package(release):
    if not re.fullmatch(r"[0-9][a-z0-9.+~-]*", release):
        raise ValueError("Invalid kernel release")
    for suffix in ("", "-unsigned"):
        p = subprocess.run(["dpkg-query", "-W", "-f=${db:Status-Status} ${Version} ${Architecture}",
                            "linux-image-" + release + suffix], capture_output=True, text=True, timeout=15)
        fields = p.stdout.split()
        if p.returncode == 0 and len(fields) == 3 and fields[0] == "installed":
            return fields[1], fields[2]
    raise ValueError("The running kernel is not an installed Debian linux-image package")


def lookup(path):
    with urlopen(SNAPSHOT + "/mr/" + path, timeout=20) as response:
        if not response.geturl().startswith("https://"):
            raise ValueError("Insecure Debian snapshot redirect")
        return json.load(response)["result"]


def snapshots(package, version, arch, codename):
    # The API only locates a date. Neither its hashes nor its URLs authenticate packages.
    if not re.fullmatch(r"[a-z][a-z0-9-]+", codename):
        raise ValueError("Invalid Debian codename")
    binaries = lookup(f"binary/{quote(package, safe='')}/{quote(version, safe='')}/binfiles")
    for binary in binaries:
        digest = binary["hash"]
        if binary["architecture"] != arch or not re.fullmatch(r"[a-f0-9]{40}", digest):
            continue
        for item in lookup(f"file/{digest}/info"):
            archive = item["archive_name"]
            if archive not in ("debian", "debian-security"):
                continue
            suite = codename
            if archive == "debian-security":
                suite += "-security"
            elif "~bpo" in version:
                suite += "-backports"
            first = datetime.strptime(item["first_seen"], "%Y%m%dT%H%M%SZ")
            # The pool can get the file one index publication ahead of Packages.
            for date in (first, first + timedelta(days=1)):
                yield f"{SNAPSHOT}/archive/{archive}/{date:%Y%m%dT%H%M%SZ}/ {suite} main"


def download(work, source, package, version):
    # Only this historical index may be expired. Keep both APT's normal sources
    # and the installed package database out of the snapshot download.
    work.chmod(0o755)
    (work / "lists").mkdir()
    (work / "lists").chmod(0o755)
    index = work / "snapshot.list"
    index.write_text(f"deb [signed-by={KEYRING} check-valid-until=no] {source}\n", encoding="ascii")
    index.chmod(0o644)
    opts = ["-o", f"Dir::Etc::sourcelist={index}", "-o", "Dir::Etc::sourceparts=-",
            "-o", f"Dir::State::lists={work}/lists", "-o", "Dir::State::status=/dev/null",
            "-o", "Dir::Cache::pkgcache=", "-o", "Dir::Cache::srcpkgcache=",
            "-o", "Acquire::Languages=none", "-o", "Acquire::Retries=1",
            "-o", "APT::Update::Error-Mode=any", "-o", "APT::Get::AllowUnauthenticated=false"]
    subprocess.run(["apt-get", *opts, "update", "-qq"], check=True, timeout=180)
    wanted = f"{package}={version}"
    record = subprocess.check_output(["apt-cache", *opts, "show", wanted], text=True, timeout=30)
    depends = next((line for line in record.splitlines() if line.startswith("Depends:")), "")
    packages = [wanted]
    for name in re.findall(r"\blinux-(?:headers|kbuild)-[a-z0-9.+-]+", depends):
        # Debian 12 shares linux-kbuild-6.1 across kernel releases. Prefer a
        # current copy in that case instead of requesting an older version.
        if name.startswith("linux-kbuild-") and subprocess.run(
                ["apt-cache", "show", name], capture_output=True, timeout=30).returncode == 0:
            continue
        packages.append(f"{name}={version}")
    subprocess.run(["apt-get", *opts, "download", *packages], cwd=work, check=True, timeout=240)
    files = sorted(work.glob("*.deb"))
    if len(files) != len(packages):
        raise ValueError("Incomplete Debian header download")
    return files


def install(files):
    # Resolve everything else (including the compiler) against the regular
    # sources. Never retry a package transaction once it has started.
    args = ["--no-remove", "--no-install-recommends", "-o", "DPkg::Lock::Timeout=300",
            "install", *map(str, files), "dkms", "build-essential", "gnupg", "curl"]
    plan = subprocess.check_output(["apt-get", "-s", *args], text=True, timeout=90)
    if re.search(r"^(?:Remv |Purg |Inst linux-image|The following packages will be DOWNGRADED)", plan, re.M):
        raise ValueError("Refusing a kernel change, package removal or downgrade")
    subprocess.run(["apt-get", "-y", *args], check=True)


def main():
    os.environ.update(LC_ALL="C", DEBIAN_FRONTEND="noninteractive")
    system = platform.freedesktop_os_release()
    if system["ID"] != "debian" or not KEYRING.is_file():
        raise ValueError("Debian and its archive keyring are required")
    release = os.uname().release
    version, arch = kernel_package(release)
    package = "linux-headers-" + release
    print(f"  Looking up {package} {version} ({arch})", flush=True)
    candidates = snapshots(package, version, arch, system["VERSION_CODENAME"])
    for source in islice(candidates, 4):
        print(f"  Checking {source}", flush=True)
        with tempfile.TemporaryDirectory(dir="/var/tmp", prefix="awg-headers-") as directory:
            try:
                files = download(Path(directory), source, package, version)
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
                print(f"  Snapshot download failed ({type(exc).__name__}).", flush=True)
                continue
            install(files)
            if not Path(f"/lib/modules/{release}/build/Makefile").is_file():
                raise ValueError("Installed headers did not provide the kernel build directory")
            return
    raise ValueError(f"No signed Debian snapshot provided {package}={version}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        sys.exit(f"Debian header recovery failed: {exc}")
