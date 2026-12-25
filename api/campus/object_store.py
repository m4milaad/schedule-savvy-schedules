"""Private, immutable per-upload ciphertext. No filenames or student identifiers in object keys."""
from functools import lru_cache
from io import BytesIO
from uuid import UUID

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from rest_framework.exceptions import APIException


class StorageUnavailable(APIException):
    status_code = 503
    default_detail = "Attachment storage unavailable. Try again later."


BUCKET = "acadex-assignments"
MAX_BYTES = 20 * 1024 * 1024 + 32  # version, nonce, authentication tag


@lru_cache(maxsize=2)
def client(account, secret):
    return boto3.client("s3", region_name="us-east-1", endpoint_url="http://seaweedfs:9000",
        aws_access_key_id=account, aws_secret_access_key=secret,
        config=Config(signature_version="s3v4", s3={"addressing_style":"path"},
                      retries={"total_max_attempts":3,"mode":"standard"},
                      connect_timeout=3, read_timeout=45, tcp_keepalive=True, max_pool_connections=10))


def object_name(pk):
    return "objects/" + UUID(str(pk)).hex


def download(conn, pk):
    try:
        result = conn.get_object(Bucket=BUCKET, Key=object_name(pk))
        body = result["Body"]
        try:
            if not 32 < result["ContentLength"] <= MAX_BYTES:
                raise StorageUnavailable()
            data = body.read()
            if len(data) != result["ContentLength"] or not data.startswith(b"ACX1"):
                raise StorageUnavailable()
            return data
        finally:
            body.close()
    except (BotoCoreError, ClientError, OSError):
        raise StorageUnavailable() from None


def store(conn, pk, data):
    if not data.startswith(b"ACX1") or not 32 < len(data) <= MAX_BYTES:
        raise StorageUnavailable()
    try:
        conn.put_object(Bucket=BUCKET, Key=object_name(pk), Body=BytesIO(data),
                        ContentType="application/octet-stream", IfNoneMatch="*")
    except ClientError as error:
        # A prior upload might have committed before a connection or database failure.
        if error.response["ResponseMetadata"]["HTTPStatusCode"] != 412 or download(conn, pk) != data:
            raise StorageUnavailable() from None
    except (BotoCoreError, OSError):
        raise StorageUnavailable() from None


def app_client():
    from django.conf import settings
    if not settings.OBJECT_SECRET:
        raise StorageUnavailable()
    return client("acadex-app", settings.OBJECT_SECRET)


def move_to_objects(upload):
    """Caller owns the database transaction. Keep the original until verified."""
    from .file_crypto import unseal
    if upload.content is None:
        return
    unseal(upload)  # authenticate the existing envelope before migration
    data = bytes(upload.content)
    conn = app_client()
    store(conn, upload.pk, data)
    if download(conn, upload.pk) != data:
        raise StorageUnavailable()
    upload.content = None
    upload.save(update_fields=["content"])


def remove(conn, pk):
    """Deleting a missing object succeeds, so a repeated run is safe."""
    try:
        conn.delete_object(Bucket=BUCKET, Key=object_name(pk))
    except (BotoCoreError, ClientError, OSError):
        raise StorageUnavailable() from None
