set -eu
socat TCP-LISTEN:8093,bind=127.0.0.1,reuseaddr,fork TCP:portal:80 &
exec "$ANDROID_HOME/emulator/emulator" -avd campus -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -gpu swiftshader_indirect -accel on -cores 2 -memory 2048
