from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from foundation.metrics import QueryTimes, Timings, containers


class ExporterTests(TestCase):
    def test_histogram_counts_and_rejects_invalid_samples(self):
        timings = Timings()
        for sample in (b"api: 200 0.100", b"api: 403 0.750", b"api: 503 120.0",
                       b"api: 600 0", b"api: 200 nan", b"api: 200 -1", b"invalid"):
            timings.record(sample)
        lines = timings.samples()
        self.assertIn('acadex_api_requests_total{code="4xx"} 1', lines)
        self.assertIn('acadex_api_duration_seconds_bucket{le="0.1"} 1', lines)
        self.assertIn('acadex_api_duration_seconds_bucket{le="1"} 2', lines)
        self.assertIn('acadex_api_duration_seconds_bucket{le="+Inf"} 3', lines)
        self.assertIn("acadex_api_duration_seconds_count 3", lines)

    def test_missing_core_service_is_down_and_optional_jobs_are_omitted(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            group = root / "test.slice" / "test-project_backend.slice"
            group.mkdir(parents=True)
            (group / "cgroup.events").write_text("populated 1\n")
            (group / "cpu.stat").write_text("usage_usec 1250000\n")
            (group / "memory.current").write_text("1024\n")
            samples = list(containers("test-project", root))
            self.assertIn('acadex_running{service="backend"} 1', samples)
            self.assertIn('acadex_cpu_seconds_total{service="backend"} 1.25', samples)
            self.assertIn('acadex_memory_bytes{service="backend"} 1024', samples)
            self.assertIn('acadex_running{service="worker"} 0', samples)
            self.assertFalse(any('migrate' in sample for sample in samples))


    def test_query_peaks_baseline_average_and_reset(self):
        times = QueryTimes()
        baseline = times.samples([(77, 2, 1.0, .8)])
        self.assertIn("acadex_pg_slow_patterns 1", baseline)
        self.assertIn("acadex_pg_recent_duration_seconds 0.0", baseline)
        self.assertIn('acadex_pg_statement_mean_seconds{fingerprint="77"} 0.5', baseline)
        self.assertIn("acadex_pg_recent_duration_seconds 0.75", times.samples([(77, 3, 1.75, .8)]))
        self.assertIn("acadex_pg_recent_duration_seconds 1.5", times.samples([(77, 5, 3.5, 1.5)]))
        self.assertIn("acadex_pg_recent_duration_seconds 0.0", times.samples([(77, 1, .1, .1)]))
        self.assertIn("acadex_pg_recent_duration_seconds 0.5", times.samples([(88, 1, .5, .5)]))

    def test_only_top_fingerprints_exported(self):
        samples = QueryTimes().samples([(i, 1, i, i) for i in range(1, 101)])
        self.assertIn("acadex_pg_tracked_patterns 100", samples)
        self.assertEqual(sum('statement_peak_seconds' in line for line in samples), 10)
