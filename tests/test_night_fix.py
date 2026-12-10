"""night-run 의 reverify, fix, 전달을 가짜 codex 와 가짜 gh 로 끝까지 실행해 확인한다. 실제 모델은 호출하지 않는다."""
import importlib.machinery, importlib.util, json, os, subprocess, sys, tempfile, textwrap, time, unittest
import unittest.mock

HERE = os.path.dirname(os.path.abspath(__file__))
NIGHT = os.path.join(HERE, "..", "bin", "night-run")
loader = importlib.machinery.SourceFileLoader("night_run_fix", NIGHT)
spec = importlib.util.spec_from_loader("night_run_fix", loader)
N = importlib.util.module_from_spec(spec)
loader.exec_module(N)

FAKE_CODEX = textwrap.dedent("""\
    #!/usr/bin/env python3
    import json, os, subprocess, sys
    args = sys.argv[1:]
    if args and args[0] == "sandbox":
        cmd = args[args.index("--") + 1:]
        sys.exit(subprocess.run(cmd).returncode)
    scenario = json.load(open(os.environ["FAKE_SCENARIO"]))
    cwd = args[args.index("-C") + 1]
    out = args[args.index("-o") + 1]
    with open(os.environ["FAKE_CALLS"], "a") as f:
        f.write(json.dumps(args[:-1]) + "\\n")
    if "--output-schema" in args:
        for path, body in scenario["fix_files"].items():
            full = os.path.join(cwd, path)
            os.makedirs(os.path.dirname(full) or ".", exist_ok=True)
            open(full, "w").write(body)
        json.dump({"summary": "고침", "blockers": "없음"}, open(out, "w"), ensure_ascii=False)
    else:
        open(out, "w").write(scenario["review_report"])
    print(json.dumps({"type": "turn.completed", "usage": {"input_tokens": 10, "output_tokens": 2}}))
    """)

FAKE_GH = textwrap.dedent("""\
    #!/usr/bin/env python3
    import json, os, sys
    with open(os.environ["FAKE_GH_LOG"], "a") as f:
        f.write(json.dumps(sys.argv[1:]) + "\\n")
    print("https://github.com/example/repo/pull/7")
    """)

REVIEW_REPORT = """## 요약
덧셈 결함 하나.
## 결함
### 1. add 가 빼기를 한다 (심각도 높음)
- 위치: calc.py:1
- 재현: add(2, 3) 이 -1
"""

BUGGY = "def add(a, b):\n    return a - b\n"
FIXED = "def add(a, b):\n    return a + b\n"
EXISTING_TEST = "import unittest\nfrom calc import add\n\n\nclass T(unittest.TestCase):\n    def test_zero(self):\n        self.assertEqual(add(0, 0), 0)\n"
NEW_TEST = "import unittest\nfrom calc import add\n\n\nclass Add(unittest.TestCase):\n    def test_add(self):\n        self.assertEqual(add(2, 3), 5)\n"
PASSING_ON_BASE = NEW_TEST.replace("add(2, 3), 5", "add(4, 0), 4")


class Env:
    """임시 HOME, 원격(bare), 작업 클론, 가짜 codex, gh 를 준비한다."""

    def __init__(self, tmp):
        self.tmp = tmp
        self.home = os.path.join(tmp, "home")
        self.bin = os.path.join(tmp, "bin")
        self.origin = os.path.join(tmp, "origin.git")
        self.repo = os.path.join(tmp, "repo")
        self.reports = os.path.join(tmp, "reports")
        for d in (self.home, self.bin):
            os.makedirs(d)
        for name, body in (("codex", FAKE_CODEX), ("gh", FAKE_GH)):
            path = os.path.join(self.bin, name)
            with open(path, "w") as f:
                f.write(body)
            os.chmod(path, 0o755)
        self.env = {**os.environ, "HOME": self.home, "PATH": self.bin + os.pathsep + os.environ["PATH"],
                    "FAKE_SCENARIO": os.path.join(tmp, "scenario.json"), "FAKE_CALLS": os.path.join(tmp, "calls.jsonl"),
                    "FAKE_GH_LOG": os.path.join(tmp, "gh.jsonl"), "OFFICE_EVENTS": os.path.join(tmp, "events.jsonl"),
                    "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
        self.sh("git", "init", "-q", "--bare", "-b", "main", self.origin)
        self.sh("git", "clone", "-q", self.origin, self.repo)
        self.write("README", "calc\n")
        self.sh("git", "-C", self.repo, "add", "-A")
        self.sh("git", "-C", self.repo, "commit", "-q", "-m", "readme")
        self.write("calc.py", BUGGY)
        self.write("tests/test_calc.py", EXISTING_TEST)
        self.sh("git", "-C", self.repo, "add", "-A")
        self.sh("git", "-C", self.repo, "commit", "-q", "-m", "init")
        self.sh("git", "-C", self.repo, "push", "-q", "origin", "HEAD:main")
        self.sh("git", "-C", self.repo, "fetch", "-q", "origin")

    def sh(self, *cmd, cwd=None):
        return subprocess.run(cmd, cwd=cwd, env=self.env, check=True, capture_output=True, text=True).stdout

    def write(self, path, body):
        full = os.path.join(self.repo, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w") as f:
            f.write(body)

    def run(self, fix_files, deliver="report", extra_jobs=(), only=None, dry=False):
        with open(self.env["FAKE_SCENARIO"], "w") as f:
            json.dump({"review_report": REVIEW_REPORT, "fix_files": fix_files}, f)
        cfg = {"reportDir": self.reports, "jobs": [
            {"name": "app-review", "kind": "review", "repo": self.repo, "base": "origin/main", "firstDays": 3650},
            {"name": "app-fix", "kind": "fix", "repo": self.repo, "base": "origin/main", "from": "app-review",
             "test": f"{sys.executable} -m unittest discover -s tests -q", "deliver": deliver},
            *extra_jobs]}
        path = os.path.join(self.tmp, "night.json")
        with open(path, "w") as f:
            json.dump(cfg, f)
        cmd = [sys.executable, NIGHT, "--config", path] + (["--only", only] if only else []) + (["--dry-run"] if dry else [])
        r = subprocess.run(cmd, env=self.env, capture_output=True, text=True)
        return r

    def fix_report(self):
        import glob
        found = glob.glob(os.path.join(self.reports, "*", "app-fix.md"))
        if not found:
            return ""
        with open(found[0], encoding="utf-8") as f:
            return f.read()

    def branches(self, where=None):
        return self.sh("git", "-C", where or self.repo, "for-each-ref", "--format=%(refname:short)", "refs/heads").split()


class FixEndToEnd(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.e = Env(self.tmpdir.name)

    def tearDown(self):
        self.tmpdir.cleanup()

    def fix_branches(self, where=None):
        return [b for b in self.e.branches(where) if b.startswith("fix/night-")]

    def test_valid_fix_stays_local_by_default(self):
        r = self.e.run({"calc.py": FIXED, "tests/test_add.py": NEW_TEST})
        self.assertEqual(r.returncode, 0, r.stderr)
        report = self.e.fix_report()
        self.assertIn("- 결과: 로컬 브랜치 fix/night-app-fix-", report)
        self.assertIn("수정 코드만 되돌린 테스트 출력", report)
        self.assertEqual(len(self.fix_branches()), 1)
        self.assertEqual(self.fix_branches(self.e.origin), [])
        self.assertFalse(os.path.exists(os.path.join(self.e.env["FAKE_GH_LOG"])))
        # 수정용, 확인용 워크트리는 남기지 않는다.
        self.assertEqual(len(self.e.sh("git", "-C", self.e.repo, "worktree", "list").splitlines()), 1)
        self.assertEqual(os.listdir(os.path.join(self.e.reports, "worktrees")), [])
        # 같은 결함은 다음 실행에서 다시 시도하지 않는다.
        r2 = self.e.run({"calc.py": FIXED, "tests/test_add.py": NEW_TEST}, only="app-fix")
        self.assertIn("app-fix: 건너뜀(새 결함 없음)", r2.stdout)

    def test_test_passing_on_base_is_rejected(self):
        self.e.run({"calc.py": FIXED, "tests/test_add.py": PASSING_ON_BASE})
        self.assertIn("재현 안 됨", self.e.fix_report())
        self.assertEqual(self.fix_branches(), [])

    def test_test_still_failing_after_fix_is_rejected(self):
        self.e.run({"calc.py": BUGGY + "# touched\n", "tests/test_add.py": NEW_TEST})
        self.assertIn("고친 뒤에도 테스트 실패", self.e.fix_report())
        self.assertEqual(self.fix_branches(), [])

    def test_editing_existing_test_is_rejected(self):
        weakened = EXISTING_TEST.replace("self.assertEqual(add(0, 0), 0)", "pass")
        self.e.run({"calc.py": FIXED, "tests/test_calc.py": weakened + NEW_TEST.split("\n\n\n", 1)[1]})
        self.assertIn("기존 테스트 줄 삭제 또는 변경", self.e.fix_report())

    def test_new_module_only_is_rejected(self):
        # 결함은 그대로 두고 새 모듈과 그 모듈을 부르는 테스트만 추가한 경우
        self.e.run({"calc2.py": FIXED, "tests/test_add.py": NEW_TEST.replace("from calc import", "from calc2 import")})
        self.assertIn("기존 코드 변경 없음", self.e.fix_report())
        self.assertEqual(self.fix_branches(), [])

    def test_missing_prompt_file_fails_one_job_only(self):
        scout = {"name": "app-scout", "kind": "scout", "repo": self.e.repo, "promptFile": "night/missing.txt"}
        r = self.e.run({}, extra_jobs=[scout], only="app-scout")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("app-scout: 실패. 프롬프트 파일을 읽지 못했습니다", r.stdout)

    def test_fix_without_test_is_rejected(self):
        self.e.run({"calc.py": FIXED})
        self.assertIn("회귀 테스트 없음", self.e.fix_report())

    def test_push_delivers_branch_to_remote_only(self):
        self.e.run({"calc.py": FIXED, "tests/test_add.py": NEW_TEST}, deliver="push")
        self.assertIn("- 결과: 원격 브랜치 origin/fix/night-app-fix-", self.e.fix_report())
        self.assertEqual(len(self.fix_branches(self.e.origin)), 1)
        self.assertNotIn("main", self.fix_branches(self.e.origin))
        self.assertFalse(os.path.exists(self.e.env["FAKE_GH_LOG"]))

    def test_pr_opens_pr_and_approval_request(self):
        self.e.run({"calc.py": FIXED, "tests/test_add.py": NEW_TEST}, deliver="pr")
        self.assertIn("- 결과: PR https://github.com/example/repo/pull/7", self.e.fix_report())
        with open(self.e.env["FAKE_GH_LOG"]) as f:
            gh = [json.loads(l) for l in f]
        self.assertEqual(gh[0][:4], ["pr", "create", "--base", "main"])
        approvals = os.path.join(self.e.home, ".claude", "office", "approvals.jsonl")
        with open(approvals) as f:
            record = json.loads(f.read().splitlines()[-1])
        self.assertEqual(record["pr"], "https://github.com/example/repo/pull/7")
        self.assertEqual(record["status"], "pending")

    def test_review_sees_commits_pushed_by_others(self):
        self.e.run({"calc.py": FIXED, "tests/test_add.py": NEW_TEST}, only="app-review")
        other = os.path.join(self.e.tmp, "other")
        self.e.sh("git", "clone", "-q", self.e.origin, other)
        open(os.path.join(other, "note.txt"), "w").close()
        self.e.sh("git", "-C", other, "add", "note.txt")
        self.e.sh("git", "-C", other, "commit", "-q", "-m", "note")
        self.e.sh("git", "-C", other, "push", "-q", "origin", "HEAD:main")
        r = self.e.run({}, only="app-review", dry=True)
        self.assertIn("app-review: 실행 예정(커밋 1개)", r.stdout)


class Units(unittest.TestCase):
    def test_protected_names_are_refused(self):
        cfg = {}
        for name in ("main", "master", "release/1.2", "develop", "feature/x"):
            self.assertFalse(N.safe_branch(name, cfg), name)
        self.assertTrue(N.safe_branch("fix/night-app-20261210-1", cfg))
        self.assertFalse(N.safe_branch("fix/night-x", {"protectedBranches": r"^fix/night-x$"}))

    def test_deliver_refuses_unsafe_branch_before_push(self):
        with unittest.mock.patch.object(N, "git_ok") as git_ok:
            msg, url = N.deliver("/nonexistent", "main", {"deliver": "push", "base": "origin/main"}, {}, "t", "b")
        self.assertIn("전달 거부", msg)
        git_ok.assert_not_called()

    def test_defects_parsing(self):
        with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False) as f:
            f.write(REVIEW_REPORT + "### 2. 두 번째 (심각도 낮음)\n- 위치: a\n## 기타\n### 무시\n")
        try:
            titles = [t for t, _ in N.defects(f.name)]
        finally:
            os.unlink(f.name)
        self.assertEqual(titles, ["1. add 가 빼기를 한다 (심각도 높음)", "2. 두 번째 (심각도 낮음)"])

    def test_no_defects(self):
        with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False) as f:
            f.write("## 요약\n없음\n## 결함\n결함 없음\n")
        try:
            self.assertEqual(N.defects(f.name), [])
        finally:
            os.unlink(f.name)

    def test_recent_branches_skip_merged_old_and_seen(self):
        with tempfile.TemporaryDirectory() as repo:
            env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}

            def g(*args, date=None):
                e = {**env, **({"GIT_AUTHOR_DATE": date, "GIT_COMMITTER_DATE": date} if date else {})}
                subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, env=e)

            g("init", "-q", "-b", "main")
            g("commit", "-q", "--allow-empty", "-m", "init")
            g("branch", "merged")
            g("checkout", "-q", "-b", "old")
            g("commit", "-q", "--allow-empty", "-m", "old", date="2020-01-01T00:00:00")
            g("checkout", "-q", "-b", "fresh", "main")
            g("commit", "-q", "--allow-empty", "-m", "fresh")
            g("checkout", "-q", "-b", "fix/night-a-1", "main")
            g("commit", "-q", "--allow-empty", "-m", "night")
            g("checkout", "-q", "main")
            now = time.time()
            picked = N.recent_branches(repo, "main", 24, set(), now)
            self.assertEqual([n for n, _ in picked], ["fresh"])
            self.assertEqual(N.recent_branches(repo, "main", 24, {picked[0][1]}, now), [])


if __name__ == "__main__":
    unittest.main()
