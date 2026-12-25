FROM ghcr.io/cirruslabs/android-sdk:35 AS apk
WORKDIR /campus
COPY AndroidManifest.xml Campus.java ./
RUN set -eu; \
    export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"; \
    api="$ANDROID_HOME/platforms/android-35/android.jar"; \
    mkdir classes; \
    javac --release 11 -classpath "$api" -d classes Campus.java; \
    d8 --min-api 29 --lib "$api" classes/com/cukacadex/campus/*.class; \
    aapt2 link --version-code 1 --version-name 1.local -I "$api" --manifest AndroidManifest.xml -o raw.apk; \
    jar uf raw.apk classes.dex; \
    zipalign -f 4 raw.apk aligned.apk; \
    keytool -genkeypair -keystore ephemeral -storepass android -keypass android -alias debug -keyalg RSA -validity 60 -dname CN=Local; \
    apksigner sign --ks ephemeral --ks-pass pass:android --out campus.apk aligned.apk; \
    apksigner verify campus.apk; \
    aapt2 link --version-code 2 --version-name 2.local -I "$api" --manifest AndroidManifest.xml -o update.apk; \
    jar uf update.apk classes.dex; \
    zipalign -f 4 update.apk next.apk; \
    apksigner sign --ks ephemeral --ks-pass pass:android --out upgrade.apk next.apk; \
    apksigner verify upgrade.apk; \
    rm ephemeral
FROM scratch AS artifact
COPY --from=apk /campus/campus.apk /campus.apk
COPY --from=apk /campus/upgrade.apk /upgrade.apk
