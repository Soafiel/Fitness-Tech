import base64
import os
import secrets
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def fixtures():
    return {
        name: "test-only-" + secrets.token_hex(24)
        for name in (
            "OPENAI_API_KEY",
            "SMTP_PASSWORD",
            "DB_PASSWORD",
            "GOOGLE_CLIENT_SECRET",
            "TURNSTILE_SECRET_KEY",
        )
    }


def check_bytes(values, source, data):
    for name, value in values.items():
        raw = value.encode()
        patterns = [raw, base64.b64encode(raw).rstrip(b"=")]
        if name == "SMTP_PASSWORD":
            patterns.append(base64.b64encode(b"\0sender@example.invalid\0" + raw))
        for pattern in patterns:
            start = data.find(pattern)
            if start >= 0:
                line = data.count(b"\n", 0, start) + 1
                raise AssertionError(f"{source}:{line} {name}")


def check_assets(values, directory):
    paths = [path for path in directory.rglob("*") if path.is_file()]
    if not (directory / "index.html").is_file() or not (directory / "sw.js").is_file():
        raise AssertionError("Missing application build")
    for path in paths:
        check_bytes(values, path.relative_to(directory), path.read_bytes())
    print(f"Checked {len(paths)} web files for {len(values)} synthetic private values")


def build():
    values = fixtures()
    for name, value in values.items():
        try:
            check_bytes(values, "positive-control", value.encode())
        except AssertionError as error:
            assert name in str(error)
        else:
            raise AssertionError("Private value detection failed")
    with tempfile.TemporaryDirectory() as work:
        directory = Path(work) / "web"
        shutil.copytree(
            ROOT / "web",
            directory,
            ignore=shutil.ignore_patterns(
                ".env*",
                "*.pem",
                "*.key",
                "*.p12",
                "*.log",
                ".git",
                "dist",
                "node_modules",
            ),
        )
        (directory / "node_modules").symlink_to(
            ROOT / "web" / "node_modules", target_is_directory=True
        )
        environment = {"PATH": os.environ["PATH"], "HOME": work, **values}
        result = subprocess.run(
            ["npm", "run", "build"],
            cwd=directory,
            env=environment,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        check_bytes(values, "npm-build.log", result.stdout)
        result.check_returncode()
        check_assets(values, directory / "dist")


if __name__ == "__main__":
    build()
