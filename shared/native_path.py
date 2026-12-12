"""Resolve the policy executable without replacing a running Windows image."""

import hashlib
import os
from pathlib import Path


def native_path(root: Path, *, build=False, velxio=False):
    name = "node-velxio" if velxio else "node-core"
    legacy = root / ".tools" / (name + (".exe" if os.name == "nt" else ""))
    if os.name != "nt" or (root / "wheels").exists():
        return legacy
    core = root / "firmware/core"
    digest = hashlib.sha256()
    for source in ("main.cpp", "policy.hpp"):
        digest.update((core / source).read_bytes())
    versioned = legacy.with_name(f"{name}-{digest.hexdigest()[:16]}.exe")
    return versioned if build or versioned.exists() else legacy
