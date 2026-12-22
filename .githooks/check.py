"""Check staged files or outgoing history before sharing changes."""

import argparse
import os
import re
import shutil
import subprocess
import sys


MAX_BLOB_BYTES = 50 * 1024 * 1024
OBJECT_ID = re.compile(rb"(?:[0-9a-f]{40}|[0-9a-f]{64})")


def git(*args, **kwargs):
    return subprocess.check_output(["git", *args], **kwargs)


def check_sizes(objects):
    query = b"".join(oid + b"\n" for oid in sorted(objects))
    rows = git("cat-file", "--batch-check", input=query).splitlines()
    oversized = False
    for row in rows:
        oid, kind, size = row.split()
        if kind == b"blob" and int(size) > MAX_BLOB_BYTES:
            path = os.fsdecode(objects[oid])
            print(f"File exceeds 50 MiB ({int(size):,} bytes): {path!r}", file=sys.stderr)
            oversized = True
    if oversized:
        raise SystemExit(1)


def scan(*args):
    scanner = shutil.which("gitleaks")
    if scanner is None:
        raise ValueError("Gitleaks is required. Install it and retry the check.")
    result = subprocess.run(
        [scanner, "git", "--redact=100", "--no-banner", *args, "."]
    )
    if result.returncode:
        raise SystemExit(result.returncode)


def check_staged():
    objects = {}
    for entry in git("ls-files", "--stage", "-z").split(b"\0"):
        if entry:
            metadata, path = entry.split(b"\t", 1)
            mode, oid, _ = metadata.split()
            if mode != b"160000":
                objects[oid] = path
    check_sizes(objects)
    scan("--staged")


def check_history(tip, previous=None):
    tip_commit = git("rev-parse", "--verify", f"{tip}^{{commit}}").strip().decode()
    revision = tip_commit
    if previous and any(char != "0" for char in previous):
        old_commit = subprocess.run(
            ["git", "rev-parse", "--verify", f"{previous}^{{commit}}"],
            capture_output=True,
        )
        if old_commit.returncode == 0:
            revision = f"{old_commit.stdout.strip().decode()}..{tip_commit}"

    objects = {}
    for row in git("rev-list", "--objects", revision, "--").splitlines():
        oid, _, path = row.partition(b" ")
        if OBJECT_ID.fullmatch(oid):
            objects[oid] = path or oid
    check_sizes(objects)
    scan(f"--log-opts=--full-history --root -m {revision}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("staged", "push", "preflight"))
    parser.add_argument("refs", nargs="*")
    args = parser.parse_args()

    if args.mode == "staged":
        check_staged()
    elif args.mode == "push":
        for line in sys.stdin.buffer:
            _, tip, _, previous = line.split()
            if not OBJECT_ID.fullmatch(tip) or not OBJECT_ID.fullmatch(previous):
                raise ValueError("Git supplied an invalid object ID.")
            if tip.strip(b"0"):
                check_history(tip.decode(), previous.decode())
    else:
        for ref in args.refs or ["HEAD"]:
            tip = git("rev-parse", "--verify", "--end-of-options", ref).strip()
            check_history(tip.decode())


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f"Repository check failed: {error}", file=sys.stderr)
        sys.exit(1)
