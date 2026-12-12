from pathlib import Path
import os, subprocess, shutil, sys

root = Path(__file__).resolve().parents[1]
os.chdir(root)
sys.path.insert(0, str(root))
from shared.native_path import native_path

out = root / ".tools"
out.mkdir(exist_ok=True)
for src, name in [
    ("firmware/core/main.cpp", "node-velxio" if os.getenv("CIVIC_VELXIO")=="1" else "node-core"),
    ("tests/native.cpp", "native-test"),
]:
    if name == "native-test" and "--test" not in sys.argv:
        continue
    exe = out / (name + (".exe" if os.name == "nt" else ""))
    if name != "native-test":
        exe = native_path(root, build=True, velxio=name == "node-velxio")
        if exe.exists() and exe.stem != name:
            continue
        name = exe.stem
    if exe.exists() and exe.stat().st_mtime > max(
        Path(src).stat().st_mtime, Path("firmware/core/policy.hpp").stat().st_mtime
    ):
        if name == "native-test":
            subprocess.run([exe], check=True)
        continue
    if os.name == "nt" and not shutil.which("cl"):
        vs = (
            Path(os.environ["ProgramFiles(x86)"])
            / "Microsoft Visual Studio/Installer/vswhere.exe"
        )
        dev = (
            subprocess.check_output(
                [
                    vs,
                    "-latest",
                    "-products",
                    "*",
                    "-requires",
                    "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
                    "-property",
                    "installationPath",
                ],
                text=True,
            ).strip()
            if vs.exists()
            else ""
        )
    else:
        dev = ""
    if dev or shutil.which("cl"):
        bat = out / "compile.cmd"
        bat.write_text(
            (f'@call "{dev}\\VC\\Auxiliary\\Build\\vcvars64.bat"\n' if dev else "")
            + f"cl /nologo /EHsc /std:c++17 /O2 /Fo.tools/{name}.obj /Fe.tools/{name}.exe {src}\n"
        )
        subprocess.run([str(bat)], check=True)
    else:
        subprocess.run(
            [os.getenv("CXX", "g++"), "-std=c++17", "-O2", src, "-o", exe], check=True
        )
    if name == "native-test":
        subprocess.run([exe], check=True)
