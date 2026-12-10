"""Register FlowCell's native history plugin in an isolated Krita source tree.

Requires the matching Krita 5.3.3 source; the existing Krita installation is not
changed. Creates a plugin directory and adds one CMake entry. Refuses to overwrite
different existing plugin files; it does not remove files or run a build.
"""
import argparse
from pathlib import Path
import shutil


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    source = args.source.resolve()
    extensions = source / "plugins" / "extensions"
    cmake = extensions / "CMakeLists.txt"
    if not cmake.is_file() or not (source / "libs" / "ui" / "KisDocument.h").is_file():
        raise SystemExit("Expected a prepared Krita source tree.")
    dest = extensions / "flowcell-history"
    files = ("CMakeLists.txt", "flowcell_history.cpp", "kritaflowcellhistory.json")
    here = Path(__file__).resolve().parent
    for name in files:
        target = dest / name
        if target.exists() and target.read_bytes() != (here / name).read_bytes():
            raise SystemExit(f"Existing file differs; preserve and inspect it first: {target}")
    dest.mkdir(exist_ok=True)
    for name in files:
        if not (dest / name).exists():
            shutil.copyfile(here / name, dest / name)
    entry = "add_subdirectory(flowcell-history)"
    content = cmake.read_text(encoding="utf-8")
    if entry not in content:
        with cmake.open("a", encoding="utf-8", newline="\n") as output:
            output.write("\n" + entry + "\n")
    print("Registered FlowCell History in", source)


if __name__ == "__main__":
    main()
