#!/usr/bin/env python3
"""End-to-end smoke tests for the Rust fnOS gateway.

Usage:
    python3 scripts/test_gateway_integration.py /path/to/qbittorrent-gateway

The tests start a mock qBittorrent HTTP/WebSocket backend and the real gateway
binary, then exercise the fnOS Unix Socket contract. No target package or NAS
state is modified.
"""

import base64
import hashlib
import http.server
import json
import os
import pathlib
import re
import socketserver
import subprocess
import sys
import tempfile
import threading
import time


class HttpHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/api/"):
            body = json.dumps(
                {
                    "path": self.path,
                    "host": self.headers.get("Host"),
                    "origin": self.headers.get("Origin"),
                }
            ).encode()
            content_type = "application/json"
        elif self.path == "/download.html":
            body = (
                b'<html><head></head><body>'
                b'<form id="download_frame" action="/api/v2/torrents/add"></form>'
                b'</body></html>'
            )
            content_type = "text/html"
        elif self.path == "/views/rss.html":
            body = b'<script>const markup = `<head></head><body>RSS</body>`;</script>'
            content_type = "text/html"
        else:
            body = (
                b'<html><head><title>qbt</title></head><body>'
                b'<img src="/img/a.png"><div id="app"></div></body></html>'
            )
            content_type = "text/html"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args):
        pass


def wait_for_socket(path, process, timeout=5.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if path.exists():
            return
        if process.poll() is not None:
            raise RuntimeError("gateway exited before socket was ready")
        time.sleep(0.05)
    raise TimeoutError("gateway socket was not created")


def curl_unix(socket_path, path):
    return subprocess.check_output(
        ["curl", "-fsS", "--unix-socket", str(socket_path), f"http://localhost{path}"],
        text=True,
    )


def test_http(binary):
    server = socketserver.TCPServer(("127.0.0.1", 0), HttpHandler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root = pathlib.Path(tempfile.mkdtemp(prefix="qbt-gateway-http-"))
    socket_path = root / "qbittorrent.sock"
    config = root / "qBittorrent.conf"
    config.write_text(
        f"[WebUI]\nPort={port}\nAPIKey=test-key\nAlternativeUIEnabled=true\n"
        f"RootFolder={root}/ui\n",
        encoding="utf-8",
    )
    env = os.environ.copy()
    env["TRIM_APPVER"] = "5.3.1.0"
    process = subprocess.Popen(
        [binary, "run", str(socket_path), "127.0.0.1", str(port), str(config)],
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        wait_for_socket(socket_path, process)
        home = subprocess.check_output(
            ["curl", "-fsSi", "--unix-socket", str(socket_path), "http://localhost/app/qbittorrent/"],
            text=True,
        )
        index = curl_unix(socket_path, "/app/qbittorrent/index.html")
        dialog = curl_unix(socket_path, "/app/qbittorrent/download.html")
        rss = curl_unix(socket_path, "/app/qbittorrent/views/rss.html")
        api = json.loads(curl_unix(socket_path, "/app/qbittorrent/api/v2/torrents/info"))
        ping = json.loads(curl_unix(socket_path, "/app/qbittorrent/backend/ping"))
        assert "/app/qbittorrent/img/a.png" in home
        assert "cross-origin-opener-policy: same-origin-allow-popups" in home.lower()
        assert rss == '<script>const markup = `<head></head><body>RSS</body>`;</script>'
        assert "window.__qbtToken=" in home
        assert 'id="qb-boot"' in home
        assert 'id="qb-boot"' in index
        assert 'id="qb-boot"' not in dialog
        assert 'action="/app/qbittorrent/api/v2/torrents/add"' in dialog
        assert "window.__qbtToken=" in dialog
        assert home.index("window.__qbtToken=") < home.index("window.QBITTORRENT_APP_ARCH")
        callback_path = "/app/qbittorrent/__qb-pick-callback.html"
        callback = subprocess.check_output(
            ["curl", "-fsSi", "--unix-socket", str(socket_path), f"http://localhost{callback_path}?state=test"],
            text=True,
        )
        assert "cache-control: no-store" in callback.lower()
        assert "frame-ancestors 'none'" in callback
        assert 'type: "qb:pick"' in callback
        assert "window.__qbtToken" not in callback
        token = re.search(r'window\.__qbtToken="([^"]+)"', home)[1]
        for path, expected in (("/vol1/downloads", "200"), ("/vol1/../tmp", "400")):
            result = subprocess.check_output(
                [
                    "curl", "-sS", "--unix-socket", str(socket_path), "-w", "%{http_code}",
                    "-H", f"X-Qbt-Token: {token}", "-H", "Content-Type: application/json",
                    "--data", json.dumps({"path": path}), "http://localhost/app/qbittorrent/api/convert-path",
                ],
                text=True,
            )
            assert result.endswith(expected), result
            if expected == "200":
                assert json.loads(result[:-3])["displayPath"] == path
        read_only_dir = root / "read only"
        read_only_dir.mkdir(mode=0o555)
        for path, auth_token, status, writable in (
            (root, token, "200", True),
            (read_only_dir, token, "200", os.access(read_only_dir, os.W_OK | os.X_OK)),
            (config, token, "200", False),
            (root, "invalid-token", "403", None),
            (root / "..", token, "400", None),
        ):
            result = subprocess.check_output(
                [
                    "curl", "-sS", "--unix-socket", str(socket_path), "-w", "%{http_code}",
                    "-H", f"X-Qbt-Token: {auth_token}", "-H", "Content-Type: application/json",
                    "--data", json.dumps({"path": str(path)}),
                    "http://localhost/app/qbittorrent/api/check-directory",
                ],
                text=True,
            )
            assert result.endswith(status), result
            if writable is not None:
                assert json.loads(result[:-3])["writable"] is writable
        assert "window.__qbFnOS=" in home
        assert "data-qb-fnos-path-picker" in home
        assert api["path"] == "/api/v2/torrents/info"
        assert api["host"] == f"127.0.0.1:{port}"
        assert api["origin"] == f"http://127.0.0.1:{port}"
        assert ping == {"success": True, "version": "pong"}
    finally:
        process.terminate()
        try:
            process.communicate(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate()
        server.shutdown()
        server.server_close()


def test_websocket(binary):
    listener = __import__("socket").socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(1)
    port = listener.getsockname()[1]

    def backend():
        import socket

        connection, _ = listener.accept()
        data = b""
        while b"\r\n\r\n" not in data:
            data += connection.recv(4096)
        key = ""
        for line in data.decode("latin1").split("\r\n"):
            if line.lower().startswith("sec-websocket-key:"):
                key = line.split(":", 1)[1].strip()
        accept = base64.b64encode(
            hashlib.sha1(
                (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()
            ).digest()
        ).decode()
        connection.sendall(
            (
                "HTTP/1.1 101 Switching Protocols\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
            ).encode()
        )
        try:
            while True:
                chunk = connection.recv(4096)
                if not chunk:
                    break
                connection.sendall(chunk)
        except OSError:
            pass
        connection.close()

    threading.Thread(target=backend, daemon=True).start()
    root = pathlib.Path(tempfile.mkdtemp(prefix="qbt-gateway-ws-"))
    socket_path = root / "qbittorrent.sock"
    config = root / "qBittorrent.conf"
    config.write_text(f"[WebUI]\nPort={port}\n", encoding="utf-8")
    process = subprocess.Popen(
        [binary, "run", str(socket_path), "127.0.0.1", str(port), str(config)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        wait_for_socket(socket_path, process)
        import socket

        client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        client.settimeout(5)
        client.connect(str(socket_path))
        key = base64.b64encode(os.urandom(16)).decode()
        client.sendall(
            (
                "GET /app/qbittorrent/api/v2/sync/maindata HTTP/1.1\r\n"
                "Host: localhost\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                f"Sec-WebSocket-Key: {key}\r\n"
                "Sec-WebSocket-Version: 13\r\n\r\n"
            ).encode()
        )
        response = b""
        while b"\r\n\r\n" not in response:
            response += client.recv(4096)
        assert b"101" in response.split(b"\r\n", 1)[0]
        client.sendall(b"hello-through-tunnel")
        assert client.recv(4096) == b"hello-through-tunnel"
        client.close()
    finally:
        process.terminate()
        try:
            process.communicate(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate()
        listener.close()


def test_mcp(binary):
    import http.client
    import socket

    server = socketserver.TCPServer(("127.0.0.1", 0), HttpHandler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    probe = socket.socket()
    probe.bind(("127.0.0.1", 0))
    mcp_port = probe.getsockname()[1]
    probe.close()

    root = pathlib.Path(tempfile.mkdtemp(prefix="qbt-gateway-mcp-"))
    socket_path = root / "qbittorrent.sock"
    config = root / "qBittorrent.conf"
    config.write_text(f"[WebUI]\nPort={port}\nAPIKey=test-key\n", encoding="utf-8")
    (root / "mcp.conf").write_text(
        f"MCP_ENABLED=true\nMCP_PORT={mcp_port}\nMCP_ALLOW_DANGEROUS=false\n",
        encoding="utf-8",
    )
    process = subprocess.Popen(
        [binary, "run", str(socket_path), "127.0.0.1", str(port), str(config)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        wait_for_socket(socket_path, process)
        deadline = time.time() + 5
        while True:
            try:
                connection = http.client.HTTPConnection("127.0.0.1", mcp_port, timeout=2)
                connection.request(
                    "POST",
                    "/mcp",
                    body=json.dumps(
                        {
                            "jsonrpc": "2.0",
                            "id": 1,
                            "method": "initialize",
                            "params": {
                                "protocolVersion": "2025-06-18",
                                "capabilities": {},
                                "clientInfo": {"name": "integration-test", "version": "1"},
                            },
                        }
                    ),
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": "Bearer test-key",
                    },
                )
                response = connection.getresponse()
                payload = json.loads(response.read())
                assert response.status == 200
                assert payload["result"]["protocolVersion"] == "2025-06-18"
                connection.close()
                break
            except (ConnectionRefusedError, OSError):
                if time.time() > deadline:
                    raise
                time.sleep(0.05)
    finally:
        process.terminate()
        try:
            process.communicate(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate()
        server.shutdown()
        server.server_close()


def main():
    if len(sys.argv) != 2:
        print(f"Usage: {sys.argv[0]} /path/to/qbittorrent-gateway", file=sys.stderr)
        return 2
    binary = str(pathlib.Path(sys.argv[1]).resolve())
    test_http(binary)
    test_websocket(binary)
    test_mcp(binary)
    print("gateway integration tests passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
