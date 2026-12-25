FROM ghcr.io/cirruslabs/android-sdk:35
RUN apt-get update && apt-get install -y --no-install-recommends socat libx11-6 libpulse0 libgl1 libnss3 libxcomposite1 libxcursor1 libxi6 libxtst6 libxrandr2 libasound2t64 && rm -rf /var/lib/apt/lists/*
RUN sdkmanager "emulator" "system-images;android-35;default;x86_64" && \
    echo no | avdmanager create avd -n campus -k "system-images;android-35;default;x86_64"
COPY boot.sh /boot.sh
RUN sed -i 's/\r$//' /boot.sh
CMD ["bash","/boot.sh"]
