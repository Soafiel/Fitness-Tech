import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from uuid import uuid4

from private_values import ROOT, check_assets, check_bytes, fixtures
from providers import check_limits, providers


class Compose:
    url = "http://127.0.0.1:18081"

    def __init__(self, work, values):
        name = "ft-test-" + uuid4().hex
        empty = work / "empty.env"
        empty.touch()
        self.work = work
        self.values = values
        self.env = {
            "PATH": os.environ["PATH"],
            "HOME": os.environ["HOME"],
            "DB_VOLUME": name + "_pgdata",
            "WEB_PORT": "18080",
            "SMTP_TEST_PASSWORD": values["SMTP_PASSWORD"],
            "SMTP_TEST_DIR": str(work),
            "AI_DAILY_LIMIT": "10",
            "AI_USER_DAILY_LIMIT": "3",
            "MAIL_DAILY_LIMIT": "4",
            **values,
        }
        cli = ["docker", "compose"] if shutil.which("docker") else ["docker-compose"]
        self.command = [
            *cli,
            "--project-name",
            name,
            "--env-file",
            str(empty),
            "-f",
            "compose.yaml",
            "-f",
            "tests/compose.yaml",
            "-f",
            "tests/limits.yaml",
        ]

    def run(self, *args, config=False):
        result = subprocess.run(
            [*self.command, *args],
            cwd=ROOT,
            env=self.env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        check_bytes(self.values, "compose-stderr", result.stderr)
        if not config:
            check_bytes(self.values, "compose-stdout", result.stdout)
        if result.returncode:
            raise RuntimeError(f"Compose {args[0]} failed (exit {result.returncode})")
        return result.stdout

    def check_defaults(self):
        template = dict(
            line.split("=", 1)
            for line in (ROOT / ".env.example").read_text(encoding="utf-8").splitlines()
            if "=" in line and not line.startswith("#")
        )
        assert template["OPENAI_API_KEY"] == ""
        assert template["AI_ENABLED"] == "false" and template["AI_TOTAL_LIMIT"] == "0"
        config = json.loads(self.run("config", "--format", "json", config=True))
        api = config["services"]["api"]["environment"]
        assert api["AI_ENABLED"] == "false" and api["AI_TOTAL_LIMIT"] == "0"
        print("AI defaults disabled, total limit zero", flush=True)

    def validate(self):
        config = json.loads(self.run("config", "--format", "json", config=True))
        services = config["services"]
        api = services["api"]["environment"]
        assert set(services) == {"api", "db", "web", "analytics"}
        assert config["volumes"]["pgdata"]["name"] == self.env["DB_VOLUME"]
        assert api["DB_URL"] == "jdbc:postgresql://db:5432/journal"
        assert api["SMTP_HOST"] == "smtp.test" and api["SMTP_PORT"] == "1587"
        assert api["AI_TEST_ENDPOINT"] == "https://smtp.test:18443/v1/responses"
        assert api["AI_ENABLED"] == self.env["AI_ENABLED"]
        assert api["CAPTCHA_MODE"] == "local"
        assert api["AI_TOTAL_LIMIT"] == "1" and api["MAIL_DAILY_LIMIT"] == "4"
        assert all(
            binding["host_ip"] == "127.0.0.1"
            for service in services.values()
            for binding in service.get("ports", [])
        )
        assert all(api[key] == value for key, value in self.values.items())
        print("Isolated Compose configuration OK", flush=True)

    def enable(self):
        self.logs()
        self.env["AI_ENABLED"] = "true"
        self.validate()
        self.run(
            "up",
            "--wait",
            "--wait-timeout",
            "180",
            "--no-deps",
            "--force-recreate",
            "api",
        )

    def restart(self):
        self.run("restart", "api")

    def logs(self):
        return self.run("logs", "--no-color")

    def scan(self):
        self.logs()
        assets = self.work / "assets"
        assets.mkdir()
        self.run("cp", "web:/usr/share/nginx/html/.", str(assets))
        check_assets(self.values, assets)


def run(config_only):
    if not __debug__:
        raise RuntimeError("Enable Python assertions for regression tests")
    with tempfile.TemporaryDirectory(prefix="ft-test-") as directory:
        work = Path(directory)
        values = fixtures()
        stack = Compose(work, values)
        stack.check_defaults()
        stack.env.update(AI_ENABLED="false", AI_TOTAL_LIMIT="1")
        stack.validate()
        if config_only:
            stack.env["AI_ENABLED"] = "true"
            stack.validate()
            return
        if stack.run("ps", "--quiet", "--all").strip():
            raise RuntimeError("The test project must start empty")
        os.environ.update(
            SMTP_TEST_BIND="0.0.0.0",
            SMTP_TEST_DIR=directory,
            SMTP_TEST_PASSWORD=values["SMTP_PASSWORD"],
        )
        subprocess.run(
            [sys.executable, "tests/smtp_test.py"],
            cwd=ROOT,
            check=True,
            capture_output=True,
        )
        with providers(values["OPENAI_API_KEY"]) as (mail, ai):
            try:
                stack.run("up", "--wait", "--build", "--wait-timeout", "180")
                check_limits(stack, mail, ai)
                stack.scan()
            finally:
                stack.run("down", "--volumes", "--remove-orphans")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--config-only", action="store_true")
    run(parser.parse_args().config_only)
