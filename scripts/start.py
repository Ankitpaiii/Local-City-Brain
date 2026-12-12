import os, sys, subprocess, shutil
from pathlib import Path

root = Path(__file__).resolve().parents[1]
os.chdir(root)


def run(*args):
    subprocess.run(args, check=True)


py = sys.executable
if sys.version_info[:2] != (3, 12):
    raise SystemExit("Use Python 3.12")
if subprocess.call(
    [py, "-c", "import fastapi,websockets,pydantic,uvicorn"], stderr=subprocess.DEVNULL
):
    run(
        py,
        "-m",
        "pip",
        "install",
        "-r",
        "requirements.txt",
        *(["--no-index", "--find-links", "wheels"] if Path("wheels").exists() else []),
    )
if not Path("wheels").exists():
    run(py, "scripts/build.py")
app = root / "apps/console"
index = app / "dist/index.html"
if not index.exists() or (
    (app / "src").exists()
    and any(p.stat().st_mtime > index.stat().st_mtime for p in (app / "src").iterdir())
):
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not npm:
        raise SystemExit("Install Node.js with npm to build the console")
    if not (app / "node_modules/.bin").exists():
        run(npm, "--prefix", app, "ci", "--no-audit", "--no-fund")
    run(npm, "--prefix", app, "run", "build")
if os.name != "nt":
    os.execv(py, [py, "scripts/lab.py"])
else:
    try:
        sys.exit(subprocess.call([py, "scripts/lab.py"]))
    except KeyboardInterrupt:
        pass
