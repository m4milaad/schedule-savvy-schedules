"""Build a local-only client and run it inside a private, hardware-accelerated Android device."""
from pathlib import Path
import subprocess
import time

from start_campus import ROOT, COMPOSE

ANDROID = COMPOSE + ["-f", "compose.android.yaml"]
APK = Path("android/build/local/campus.apk")


def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)


def adb(*args, capture=False):
    result = subprocess.run(ANDROID + ["exec", "-T", "emulator", "adb", "-s", "emulator-5554", *args],
                            cwd=ROOT, timeout=240, capture_output=capture, text=True, check=True)
    return result.stdout.strip() if capture else None


def main():
    run("docker", "build", "--target", "artifact", "--output", "type=local,dest=android/build/local",
        "android/local-emulator")
    run(*ANDROID, "up", "-d", "--build", "--no-deps", "--force-recreate", "emulator")
    install()


def install():
    print("Waiting for local Android boot", flush=True)
    for _ in range(120):
        try:
            if adb("shell", "getprop", "sys.boot_completed", capture=True) == "1":
                break
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            pass
        time.sleep(8)
    else:
        raise SystemExit("Emulator boot timed out")
    run(*ANDROID, "cp", str(APK), "emulator:/tmp/local.apk")
    adb("reverse", "tcp:8093", "tcp:8093")
    adb("install", "--no-streaming", "-r", "-g", "/tmp/local.apk")
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
    adb("shell", "wm", "dismiss-keyguard")
    adb("shell", "am", "start", "-W", "-n", "com.cukacadex.campus/.Campus")


if __name__ == "__main__":
    main()
