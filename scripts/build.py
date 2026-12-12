from pathlib import Path
import os, subprocess, shutil, sys

root = Path(__file__).resolve().parents[1]
os.chdir(root)
out = root / ".tools"
out.mkdir(exist_ok=True)
for src, name in [
    ("firmware/core/main.cpp", "node-velxio" if os.getenv("CIVIC_VELXIO")=="1" else "node-core"),
    ("tests/native.cpp", "native-test"),
]:
    if name == "native-test" and "--test" not in sys.argv:
        continue
    exe = out / (name + (".exe" if os.name == "nt" else ""))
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
