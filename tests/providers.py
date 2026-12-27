import json
import os
import ssl
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from http.cookiejar import CookieJar
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
from uuid import uuid4

from playwright.sync_api import sync_playwright

from smtp_test import TestSender


class Mail(TestSender):
    def __init__(self):
        super().__init__()
        self.sent = 0
        self.attempts = 0

    def authenticate(self, mechanism, login, password):
        self.attempts += 1
        return super().authenticate(mechanism, login, password)

    async def handle_DATA(self, server, session, envelope):
        self.sent += 1
        return await super().handle_DATA(server, session, envelope)


class Vision(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_POST(self):
        with self.server.lock:
            self.server.calls += 1
        if (
            self.path != "/v1/responses"
            or self.headers.get("Authorization") != "Bearer " + self.server.token
        ):
            self.send_error(403)
            return
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert payload["store"] is False
        image = payload["input"][0]["content"][1]["image_url"]
        assert image.startswith("data:image/jpeg;base64,")
        meal = {
            "food": True,
            "name": "Test",
            "grams": 100,
            "calories": 120,
            "protein": 3,
            "fat": 4,
            "carbs": 18,
            "sugars": 2,
            "fiber": 1,
            "saturatedFat": 1,
        }
        part = {"type": "output_text", "text": json.dumps(meal)}
        response = json.dumps({"output": [{"content": [part]}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)


@contextmanager
def providers(token):
    assert token.startswith("test-only-")
    directory = Path(os.environ["SMTP_TEST_DIR"])
    address = os.environ.get("SMTP_TEST_BIND", "127.0.0.1")
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(directory / "cert.pem", directory / "key.pem")
    mail = Mail()
    with ThreadingHTTPServer((address, 18443), Vision) as ai:
        ai.socket = context.wrap_socket(ai.socket, server_side=True)
        ai.lock = threading.Lock()
        ai.token = token
        ai.calls = 0
        mail.controller.start()
        thread = threading.Thread(target=ai.serve_forever, daemon=True)
        thread.start()
        try:
            yield mail, ai
        finally:
            ai.shutdown()
            thread.join()
            mail.controller.stop()


class Client:
    def __init__(self, base):
        assert base in ("http://127.0.0.1:18081", "http://127.0.0.1:8081")
        self.base = base
        self.http = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()))

    def request(self, path, body=None, headers=None, status=200):
        request = Request(
            self.base + "/api/" + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers={
                "X-Journal": "1",
                "Content-Type": "application/json",
                **(headers or {}),
            },
        )
        try:
            response = self.http.open(request, timeout=20)
        except HTTPError as error:
            response = error
        with response:
            if status is None:
                return response.status
            if response.status != status:
                raise AssertionError(f"{path} expected {status}, got {response.status}")
            data = response.read()
            return json.loads(data) if data and status == 200 else None

    def prepare(self, path, body, valid=True):
        action = path.split("/")[-1]
        ticket = self.request("privacy/captcha", {"action": action})
        assert ticket["question"] and not ticket.get("siteKey")
        result = sum(map(int, ticket["question"].split(" + ")))
        headers = {
            "X-Captcha-Id": ticket["id"],
            "X-Captcha-Response": str(result if valid else -1),
        }
        return lambda status=200: self.request(path, body, headers, status)


def wait_for(check, seconds=100):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            if check():
                return
        except (URLError, ConnectionError, TimeoutError):
            pass
        time.sleep(0.5)
    raise AssertionError("Timed out waiting for test service")


def race(requests, expected):
    barrier = threading.Barrier(len(requests), timeout=10)

    def run(send):
        barrier.wait()
        return send(None)

    with ThreadPoolExecutor(max_workers=len(requests)) as pool:
        actual = sorted(pool.map(run, requests))
    if actual != expected:
        raise AssertionError(f"Expected {expected}, got {actual}")


def credentials(version):
    nickname = "Test" + uuid4().hex[:12]
    return {
        "email": nickname.lower() + "@example.invalid",
        "nickname": nickname,
        "password": uuid4().hex + "Aa1!",
        "termsVersion": version,
    }


def image():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        try:
            return browser.new_page().evaluate("""() => {
                    const canvas = document.createElement('canvas');
                    canvas.width = canvas.height = 8;
                    return canvas.toDataURL('image/jpeg').split(',')[1];
                }""")
        finally:
            browser.close()


def check_limits(stack, mail, ai):
    def client():
        return Client(stack.url)

    def ready():
        wait_for(lambda: client().request("auth/me", status=None) == 200)

    def counts(sent, calls):
        if (mail.sent, mail.attempts, ai.calls) != (sent, sent, calls):
            raise AssertionError(
                f"SMTP DATA={mail.sent}, AUTH={mail.attempts}, AI={ai.calls}"
            )

    def login(user):
        account = client()
        body = {"login": user["email"], "password": user["password"]}
        who = account.prepare("auth/login", body)()
        assert who["nickname"] == user["nickname"]
        return account

    ready()
    version = client().request("privacy/info")["version"]
    photo = {"image": image(), "consent": True}
    pending = credentials(version)
    challenge = client().prepare("auth/register", pending)()
    mail.read(pending["email"])
    resend_at = time.monotonic() + 61
    users = [credentials(version) for _ in range(2)]
    for user in users:
        account = client()
        ticket = account.prepare("auth/register", user)()
        account.request("auth/verify", {**ticket, "code": mail.read(user["email"])})
        account.request("privacy/accept", {"version": version, "health": True})

    counts(3, 0)
    assert account.request("photo") == {"enabled": False}
    account.prepare("photo", photo)(503)
    counts(3, 0)
    print("AI disabled: 0 calls", flush=True)

    nickname = {"nickname": "New" + uuid4().hex[:10]}
    forgot = {"email": users[0]["email"]}
    for session, path, body in (
        (client(), "auth/register", credentials(version)),
        (client(), "auth/resend", challenge),
        (account, "auth/nickname", nickname),
        (client(), "auth/forgot", forgot),
    ):
        session.prepare(path, body, valid=False)(412)
        counts(3, 0)
    print("Rejected CAPTCHA: 4 forms, 0 extra SMTP calls", flush=True)

    stack.enable()
    ready()
    accounts = [login(user) for user in users]
    assert accounts[0].request("photo") == {"enabled": True}
    accounts[0].prepare("photo", photo, valid=False)(412)
    counts(3, 0)
    race([user.prepare("photo", photo) for user in accounts], [200, 429])
    for user in accounts:
        user.prepare("photo", photo)(429)
    counts(3, 1)
    print("AI race: 1/2 accepted, 0 extra calls after exhaustion", flush=True)
    race(
        [client().prepare("auth/register", credentials(version)) for _ in range(3)],
        [200, 429, 429],
    )
    counts(4, 1)
    print("SMTP race: 1/3 accepted, 4/4 total", flush=True)

    def exhausted(owner):
        client().prepare("auth/register", credentials(version))(429)
        owner.prepare("auth/nickname", nickname)(429)
        time.sleep(max(0, resend_at - time.monotonic()))
        client().prepare("auth/resend", challenge)(429)
        before = stack.logs().count(b"Password reset email delivery failed")
        client().prepare("auth/forgot", forgot)()
        wait_for(
            lambda: stack.logs().count(b"Password reset email delivery failed")
            > before,
            15,
        )
        counts(4, 1)

    exhausted(accounts[0])
    stack.restart()
    ready()
    owner = login(users[0])
    assert owner.request("photo") == {"enabled": True}
    owner.prepare("photo", photo)(429)
    exhausted(owner)
    print(
        "Exhausted limits before and after restart: 0 extra AI or SMTP calls",
        flush=True,
    )
