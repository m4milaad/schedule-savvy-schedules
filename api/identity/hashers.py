from django.contrib.auth.hashers import Argon2PasswordHasher


class CampusArgon2(Argon2PasswordHasher):
    """OWASP minimum for Argon2id. Django's default uses 100 MiB and six times the CPU per sign-in."""
    time_cost = 2
    memory_cost = 19456
    parallelism = 1
