"""Private Prometheus exporter. Only fixed labels and numeric PostgreSQL fingerprints."""
import math
import os
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.request import Request, urlopen

import psycopg

CORE = "signin streams security-mail seaweedfs object-gateway object-backup ai alertmanager backend backup broker cache edge grafana mailpit metrics planner postgres19 prometheus worker".split()
OPTIONAL = "portal emulator generator migrate tests".split()
BUCKETS = (.005, .01, .025, .05, .1, .2, .3, .5, .75, 1, 2, 3, 5, 10, 30, 90)
ALERTS = ("repeated_failures", "unrecognized_browser", "reset", "mfa_change_or_recovery", "password_changed")


class Timings:
    def __init__(self):
        self.lock = threading.Lock()
        self.codes = dict.fromkeys("12345", 0)
        self.counts = dict.fromkeys(BUCKETS, 0)
        self.seconds = 0.0

    def record(self, message):
        # NGINX syslog header followed by numeric status and request_time.
        try:
            _, status, duration = message.rsplit(maxsplit=2)
            code = str(int(status) // 100)
            seconds = float(duration)
        except ValueError:
            return
        if code not in self.codes or seconds < 0 or not math.isfinite(seconds):
            return
        with self.lock:
            self.codes[code] += 1
            self.seconds += seconds
            for bound in BUCKETS:
                if seconds <= bound:
                    self.counts[bound] += 1

    def listen(self, path):
        path.unlink(missing_ok=True)
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        sock.bind(str(path))
        path.chmod(0o666)  # Only NGINX and this exporter mount the socket volume.
        def receive():
            with sock:
                while True:
                    self.record(sock.recv(256))
        thread = threading.Thread(target=receive, daemon=True)
        thread.start()
        return thread

    def samples(self):
        name = "acadex_api_duration_seconds"
        with self.lock:
            count = sum(self.codes.values())
            return [f'acadex_api_requests_total{{code="{code}xx"}} {n}' for code, n in self.codes.items()] + [
                f'{name}_bucket{{le="{limit}"}} {n}' for limit, n in self.counts.items()
            ] + [f'{name}_bucket{{le="+Inf"}} {count}', f"{name}_count {count}", f"{name}_sum {self.seconds}"]


def containers(project, root=Path("/sys/fs/cgroup")):
    # cgroupfs uses a flat path. systemd nests slices at each hyphen.
    nested = root
    for index, char in enumerate(project):
        if char == "-":
            nested /= project[:index] + ".slice"
    for service in CORE + OPTIONAL:
        name = f"{project}_{service}.slice"
        group = root / name
        if not group.exists():
            group = nested / name
        label = f'{{service="{service}"}}'
        try:
            running = "populated 1" in (group / "cgroup.events").read_text().splitlines()
            if running:
                cpu = dict(line.split() for line in (group / "cpu.stat").read_text().splitlines())
                ram = int((group / "memory.current").read_text())
                yield f'acadex_cpu_seconds_total{label} {int(cpu["usage_usec"]) / 1e6}'
                yield f"acadex_memory_bytes{label} {ram}"
        except (OSError, ValueError, KeyError):
            running = False
        if service in CORE or running:
            yield f"acadex_running{label} {int(running)}"


class QueryTimes:
    """Bound label cardinality to the ten highest peaks and ten highest means per scrape."""
    def __init__(self):
        self.previous = None

    def samples(self, rows):
        current = {key: (calls, total, peak) for key, calls, total, peak in rows}
        recent = 0.0
        if self.previous is not None:
            for key, (calls, total, peak) in current.items():
                n, elapsed, high = self.previous.get(key, (0, 0, 0))
                if calls > n and total >= elapsed:
                    # A new peak is exact. Otherwise only the interval mean is known.
                    recent = max(recent, peak if peak > high else (total - elapsed) / (calls - n))
        self.previous = current
        def mean(key):
            return current[key][1] / current[key][0]

        def maximum(key):
            return current[key][2]

        labels = set(sorted(current, key=mean, reverse=True)[:10])
        labels.update(sorted(current, key=maximum, reverse=True)[:10])
        result = [f"acadex_pg_recent_duration_seconds {recent}",
                  f"acadex_pg_slow_patterns {sum(peak >= .5 for _, _, peak in current.values())}",
                  f"acadex_pg_tracked_patterns {len(current)}"]
        for key in sorted(labels):
            label = f'{{fingerprint="{key}"}}'
            result.extend([f"acadex_pg_statement_mean_seconds{label} {mean(key)}",
                           f"acadex_pg_statement_peak_seconds{label} {maximum(key)}",
                           f"acadex_pg_statement_calls{label} {current[key][0]}"])
        return result


query_times = QueryTimes()


def query_samples(conn):
    slow, longest = conn.execute("SELECT * FROM monitoring.active_times()").fetchone()
    rows = conn.execute("SELECT * FROM monitoring.statement_times()").fetchall()
    return query_times.samples(rows) + [f"acadex_pg_active_slow {slow}",
                                        f"acadex_pg_longest_active_seconds {max(0, longest)}"]


def database():
    with psycopg.connect(connect_timeout=2, options="-c statement_timeout=2000") as conn:
        start = time.monotonic()
        conn.execute("SELECT 1").fetchone()
        latency = time.monotonic() - start
        stats = conn.execute("""
            SELECT numbackends, current_setting('max_connections')::int AS connection_limit,
                   xact_commit AS commits_total, xact_rollback AS rollbacks_total,
                   blks_hit AS hits_total, blks_read AS reads_total, deadlocks AS deadlocks_total,
                   temp_bytes AS temp_bytes_total, pg_database_size(datname) AS size_bytes,
                   (SELECT count(*) FROM pg_locks WHERE NOT granted AND database = datid) AS waiting_locks
            FROM pg_stat_database WHERE datname=current_database()
        """)
        samples = [f"acadex_pg_{col.name} {value}" for col, value in zip(stats.description, stats.fetchone())]
        failures, pending, *counts, oldest = conn.execute("SELECT * FROM acadex_status").fetchone()
        try:
            with conn.transaction():
                samples.extend(query_samples(conn))
                samples.append("acadex_pg_statements_up 1")
        except psycopg.Error as exc:
            print("Statement metrics unavailable", exc.sqlstate)
            samples.append("acadex_pg_statements_up 0")
    return samples + [f"acadex_pg_probe_seconds {latency}", f"acadex_login_denied_10m {failures}",
                      f"acadex_pending_security_alerts {pending}", f"acadex_oldest_security_alert_seconds {oldest}"] + [
        f'acadex_security_events_total{{event="{key}"}} {value}' for key, value in zip(ALERTS, counts)
    ]


class Metrics(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path != "/metrics":
            self.send_error(404)
            return
        samples = list(containers(os.environ["PROJECT"])) + timings.samples()
        samples.append(f"acadex_listener_up {int(listener.is_alive())}")
        try:
            req = Request("http://backend:8000/api/v1/health/", headers={"Host": "localhost"})
            with urlopen(req, timeout=2) as response:
                healthy = int(response.status == 200)
        except OSError:
            healthy = 0
        samples.append(f"acadex_backend_up {healthy}")
        try:
            samples.extend(database())
            samples.append("acadex_pg_up 1")
        except psycopg.Error as exc:
            print("Database metrics unavailable", exc.sqlstate)
            samples.append("acadex_pg_up 0")
        body = ("\n".join(samples) + "\n").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; version=0.0.4")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    timings = Timings()
    listener = timings.listen(Path("/timings/api.sock"))
    HTTPServer(("0.0.0.0", 9101), Metrics).serve_forever()

