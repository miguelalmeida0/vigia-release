"""Losing the launcher's stderr must not interrupt a preview response."""
import threading
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
from serve import App

def test_detached_preview():
    with ThreadingHTTPServer(('127.0.0.1', 0), App) as server:
        thread = threading.Thread(target=server.handle_request, daemon=True)
        client = HTTPConnection(*server.server_address, timeout=4)
        with patch.object(BaseHTTPRequestHandler, 'log_message', side_effect=BrokenPipeError):
            thread.start()
            client.request('GET', '/')
            response = client.getresponse()
            assert response.status == 200
            assert b'id="cyber"' in response.read()
            client.close()
            thread.join(4)
