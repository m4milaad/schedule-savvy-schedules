#!/bin/sh
set -eu
umask 077
case "$OBJECT_SECRET$ARCHIVE_SECRET$CLEANER_SECRET" in *[!a-zA-Z0-9_-]*) exit 1;; esac
test "${#OBJECT_SECRET}" -ge 32 && test "${#ARCHIVE_SECRET}" -ge 32 && test "${#CLEANER_SECRET}" -ge 32 || exit 1
cat > /tmp/acadex-s3.json <<EOF
{"identities":[
  {"name":"acadex-app","credentials":[{"accessKey":"acadex-app","secretKey":"$OBJECT_SECRET"}],"actions":["Read:acadex-assignments","Write:acadex-assignments"]},
  {"name":"acadex-archive","credentials":[{"accessKey":"acadex-archive","secretKey":"$ARCHIVE_SECRET"}],"actions":["Read:acadex-assignments"]},
  {"name":"acadex-cleaner","credentials":[{"accessKey":"acadex-cleaner","secretKey":"$CLEANER_SECRET"}],"actions":["Write:acadex-assignments"]}
]}
EOF
unset OBJECT_SECRET ARCHIVE_SECRET CLEANER_SECRET
exec /usr/bin/weed "$@"
