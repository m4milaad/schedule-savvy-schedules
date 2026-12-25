"""Exercise a version-code upgrade only in the disposable AVD with the same local signer."""
import os
import subprocess
import time
from android_local import ANDROID, ROOT, adb, run


def state():
    # Compare the synthetic install ID without writing it to logs.
    return adb("shell", "run-as", "com.cukacadex.campus", "cat", "shared_prefs/local.xml", capture=True).split('name="device">')[1].split("<")[0]


if __name__ == "__main__":
    before = state()
    assert before.startswith("local-")
    assert "versionCode=1 " in adb("shell", "dumpsys", "package", "com.cukacadex.campus", capture=True)
    run(*ANDROID, "cp", "android/build/local/upgrade.apk", "emulator:/tmp/upgrade.apk")
    adb("install", "--no-streaming", "-r", "/tmp/upgrade.apk")
    assert "versionCode=2 " in adb("shell", "dumpsys", "package", "com.cukacadex.campus", capture=True)
    assert before == state()
    print("Upgrade 1 to 2 preserved device identity", flush=True)
    adb("shell", "am", "start", "-W", "-n", "com.cukacadex.campus/.Campus")
    time.sleep(6)
    subprocess.run(["node", "scripts/migration/android_smoke.cjs"], cwd=ROOT, check=True,
                   env={**os.environ, "CAMPUS_RETAIN_SESSION": "1", "CAMPUS_BACKGROUND": "1"})
