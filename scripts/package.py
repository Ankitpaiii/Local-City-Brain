"""Build an offline runtime archive for the same OS, Python and CPU."""

from pathlib import Path
import shutil, sys, os, subprocess

root = Path(__file__).resolve().parents[1]
os.chdir(root)
sys.path.insert(0, str(root))
from shared.native_path import native_path
dest = root / "bundle" / "civic"
dest.mkdir(parents=True, exist_ok=True)
if any(
    (dest / name).exists()
    for name in (".run", ".venv", "credentials.json", "keys.json")
):
    raise SystemExit(
        "Choose a clean staging directory. Runtime data must remain private."
    )
for name in [
    "services",
    "profiles",
    "shared",
    "scenarios",
    "firmware",
    "apps/console/dist",
    "scripts",
    "docs",
    "tests",
    "virtual-hardware",
    "assets",
]:
    shutil.copytree(
        name,
        dest / name,
        dirs_exist_ok=True,
        ignore=shutil.ignore_patterns("__pycache__", "*.log"),
    )
for glob in ["*.md", "*.sh", "*.ps1", "requirements.*"]:
    for path in root.glob(glob):
        shutil.copy2(path, dest)
(dest / ".tools").mkdir(exist_ok=True)
exe = "node-core.exe" if os.name == "nt" else "node-core"
shutil.copy2(native_path(root), dest / ".tools" / exe)
pip = os.getenv("CIVIC_PIP_PYTHON", sys.executable)
subprocess.run(
    [
        pip,
        "-m",
        "pip",
        "download",
        "--python-version",
        "3.12",
        "--only-binary=:all:",
        "-r",
        "requirements.txt",
        "-d",
        dest / "wheels",
    ],
    check=True,
)
shutil.make_archive("bundle/civic-runtime", "zip", dest)
