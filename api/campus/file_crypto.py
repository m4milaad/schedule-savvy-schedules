"""Versioned envelopes for private campus attachments. Decrypt only after authorizing the reader."""
import base64
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.conf import settings

VERSION = b"ACX1"


def _cipher():
    value = settings.UPLOAD_KEY
    if not value:
        raise ValueError("Missing attachment key")
    key = base64.b64decode(value + "=", altchars=b"-_", validate=True)
    if len(key) != 32:
        raise ValueError("Invalid attachment key")
    return AESGCM(key)


def _context(upload):
    return VERSION + upload.pk.bytes + upload.owner_id.bytes + upload.name.encode("utf-8")


def seal(upload, content):
    nonce = os.urandom(12)
    return VERSION + nonce + _cipher().encrypt(nonce, content, _context(upload))


def unseal(upload):
    if upload.content is None:
        from .object_store import app_client, download
        data = download(app_client(), upload.pk)
    else:
        data = bytes(upload.content)
    if not data.startswith(VERSION):
        raise ValueError("Unknown attachment envelope")
    return _cipher().decrypt(data[4:16], data[16:], _context(upload))
