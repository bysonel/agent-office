import importlib.machinery, importlib.util, json, os, subprocess, sys, tempfile, time, unittest
from unittest.mock import patch

HERE = os.path.dirname(os.path.abspath(__file__))
loader = importlib.machinery.SourceFileLoader("night_run", os.path.join(HERE, "..", "bin", "night-run"))
spec = importlib.util.spec_from_loader("night_run", loader)
N = importlib.util.module_from_spec(spec)
loader.exec_module(N)


def rollout(root, name, stamp, used):
    d = os.path.join(root, "2026", "12", "05")
    os.makedirs(d, exist_ok=True)
    line = {"timestamp": stamp, "type": "event_msg",
            "payload": {"type": "token_count", "rate_limits": {"primary": {"used_percent": used, "resets_at": 1}}}}
    with open(os.path.join(d, f"rollout-{name}.jsonl"), "w") as f:
        f.write(json.dumps({"timestamp": stamp, "payload": {"type": "other"}}) + "\n")
        f.write(json.dumps(line) + "\n")


class Quota(unittest.TestCase):
    def test_latest_timestamp_wins(self):
        with tempfile.TemporaryDirectory() as root:
            rollout(root, "a", "2026-12-05T10:00:00Z", 40.0)
            rollout(root, "b", "2026-12-05T09:00:00Z", 12.0)
            self.assertEqual(N.quota(root)["used"], 40.0)

    def test_none_without_records(self):
        with tempfile.TemporaryDirectory() as root:
            self.assertIsNone(N.quota(root))


class Range(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = self.tmp.name
        self.run_git("init", "-q", "-b", "main")
        self.commit("a")

    def tearDown(self):
        self.tmp.cleanup()

    def run_git(self, *args):
        subprocess.run(["git", "-C", self.repo, "-c", "user.name=t", "-c", "user.email=t@t", *args], check=True, capture_output=True)

    def commit(self, name):
        open(os.path.join(self.repo, name), "w").close()
        self.run_git("add", name)
        self.run_git("commit", "-q", "-m", name)
        return N.git(self.repo, "rev-parse", "HEAD")

    def test_no_new_commit_skips(self):
        head = N.git(self.repo, "rev-parse", "HEAD")
        self.assertIsNone(N.review_range(self.repo, "main", head, 7))

    def test_new_commits_counted(self):
        first = N.git(self.repo, "rev-parse", "HEAD")
        self.commit("b")
        new = self.commit("c")
        self.assertEqual(N.review_range(self.repo, "main", first, 7), (first, new, 2))

    def test_first_run_on_young_repo_starts_from_root(self):
        root = N.git(self.repo, "rev-parse", "HEAD")
        self.commit("b")
        new = self.commit("c")
        self.assertEqual(N.review_range(self.repo, "main", None, 7), (root, new, 2))

    def test_first_run_starts_before_cutoff(self):
        old_env = {"GIT_AUTHOR_DATE": "2020-01-01T00:00:00", "GIT_COMMITTER_DATE": "2020-01-01T00:00:00"}
        open(os.path.join(self.repo, "old"), "w").close()
        self.run_git("add", "old")
        subprocess.run(["git", "-C", self.repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "old"],
                       check=True, capture_output=True, env={**os.environ, **old_env})
        cutoff = N.git(self.repo, "rev-parse", "HEAD")
        new = self.commit("d")
        self.assertEqual(N.review_range(self.repo, "main", None, 7), (cutoff, new, 1))

    def test_scout_waits_for_period(self):
        job = {"name": "s", "kind": "scout", "everyDays": 7}
        now = time.time()
        self.assertFalse(N.due(job, {"s": {"ran_at": now - 86400}}, now)[0])
        self.assertTrue(N.due(job, {"s": {"ran_at": now - 8 * 86400}}, now)[0])
        self.assertTrue(N.due(job, {}, now)[0])


class RunCodex(unittest.TestCase):
    def test_large_stderr_does_not_block_stdout_or_report(self):
        with tempfile.TemporaryDirectory() as root:
            report = os.path.join(root, "result.md")
            real_popen = subprocess.Popen

            def fake_codex(cmd, **kwargs):
                script = (
                    "import pathlib, sys; "
                    "sys.stderr.write('x' * (1024 * 1024) + 'stderr-tail'); "
                    "sys.stderr.flush(); "
                    "pathlib.Path(sys.argv[1]).write_text('report'); "
                    "print(sys.argv[2], flush=True)"
                )
                event = json.dumps({"type": "turn.completed", "usage": {"input_tokens": 42}})
                return real_popen([sys.executable, "-c", script, report, event], **kwargs)

            with patch.object(N.subprocess, "Popen", side_effect=fake_codex), patch.object(N, "emit") as emit:
                ok, usage, err = N.run_codex(
                    {"name": "sample", "repo": root}, "prompt", report, {"jobTimeoutMinutes": 0.05}
                )

            self.assertTrue(ok)
            self.assertEqual(usage, {"input_tokens": 42})
            self.assertEqual(err, "x" * (800 - len("stderr-tail")) + "stderr-tail")
            self.assertEqual(emit.call_args.args[0]["exit"], 0)


if __name__ == "__main__":
    unittest.main()
