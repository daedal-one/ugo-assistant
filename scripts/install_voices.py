"""Install the bundled voice references without overwriting local files."""

import shutil

from ugo.voice.settings import BUNDLED, ROOT


def install_profiles(bundled, root):
    voices = root / "voices"
    for source in bundled.rglob("*"):
        relative = source.relative_to(bundled)
        if not source.is_file() or ".prepared" in relative.parts:
            continue
        target = voices / relative
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)


if __name__ == "__main__":
    install_profiles(BUNDLED, ROOT)
    print(f"Profili voce in {ROOT / 'voices'}")
