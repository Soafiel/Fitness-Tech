import os
import re
import ssl
import subprocess
from email import policy
from email.parser import BytesParser
from pathlib import Path
from queue import Queue

from aiosmtpd.controller import Controller


class TestSender:
    def __init__(self):
        self.messages = Queue()
        directory = Path(os.environ["SMTP_TEST_DIR"])
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(directory / "cert.pem", directory / "key.pem")
        self.controller = Controller(
            self,
            hostname=os.getenv("SMTP_TEST_BIND", "127.0.0.1"),
            port=1587,
            tls_context=context,
            require_starttls=True,
            auth_required=True,
            auth_callback=self.authenticate,
        )

    def authenticate(self, mechanism, login, password):
        return (
            login == b"sender@example.invalid"
            and password == os.environ["SMTP_TEST_PASSWORD"].encode()
        )

    async def handle_DATA(self, server, session, envelope):
        if not session.ssl or envelope.mail_from != "sender@example.invalid":
            return "550 Invalid test session"
        self.messages.put(
            BytesParser(policy=policy.default).parsebytes(envelope.content)
        )
        return "250 OK"

    def read(self, email, digits=6):
        message = self.messages.get(timeout=5)
        assert message["To"] == email
        assert message["Subject"].startswith("Fitness-Tech")
        text = message.get_content()
        assert "Fitness-Tech" in text
        return re.search(rf"\b[0-9]{{{digits}}}\b", text).group()


if __name__ == "__main__":
    directory = Path(os.environ["SMTP_TEST_DIR"])
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-nodes",
            "-newkey",
            "rsa:2048",
            "-days",
            "1",
            "-subj",
            "/CN=smtp.test",
            "-addext",
            "subjectAltName=DNS:smtp.test,IP:127.0.0.1",
            "-keyout",
            "key.pem",
            "-out",
            "cert.pem",
        ],
        cwd=directory,
        check=True,
    )
    subprocess.run(
        [
            "keytool",
            "-importcert",
            "-noprompt",
            "-keystore",
            "trust.p12",
            "-storepass",
            "changeit",
            "-file",
            "cert.pem",
            "-alias",
            "smtp-test",
        ],
        cwd=directory,
        check=True,
    )
    (directory / "trust.p12").chmod(0o644)
