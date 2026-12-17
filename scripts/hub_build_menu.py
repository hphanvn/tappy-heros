#!/usr/bin/env python3
"""Tappy Heroes — graphic Hub firmware build menu.

Opens a local browser UI to pick DEV / RELEASE / FACTORY-* modes and run
PlatformIO build / upload / monitor. Stdlib only (no tkinter required).

  python3 scripts/hub_build_menu.py
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
PORT = int(os.environ.get("TH_BUILD_MENU_PORT", "8765"))

MODES = [
    {
        "id": "dev",
        "env": "wt32-sc01-plus",
        "title": "DEV",
        "badge": "daily",
        "summary": "Verbose Serial + USB CLI. Normal day-to-day flashing.",
        "details": "Keeps NVS. Use for debugging pairing, SoftAP, and quests.",
        "factory": False,
        "color": "#0d9488",
    },
    {
        "id": "release",
        "env": "wt32-sc01-plus-release",
        "title": "RELEASE",
        "badge": "ship",
        "summary": "Debug Serial and USB CLI compiled out.",
        "details": "Keeps NVS. Field / retail image after Wi-Fi already works.",
        "factory": False,
        "color": "#334155",
    },
    {
        "id": "factory-dev",
        "env": "wt32-sc01-plus-factory-dev",
        "title": "FACTORY-DEV",
        "badge": "wipe SSID",
        "summary": "Each Build+Upload wipes NVS (Wi-Fi SSID + pair), bakes MQTT, keeps Serial CLI.",
        "details": "Recover / provision. Same binary reboot keeps Wi-Fi; Build+Upload or FACTORYRESET clears SSID.",
        "factory": True,
        "color": "#d97706",
    },
    {
        "id": "factory-release",
        "env": "wt32-sc01-plus-factory-release",
        "title": "FACTORY-RELEASE",
        "badge": "wipe SSID",
        "summary": "Each Build+Upload wipes NVS (Wi-Fi SSID + pair), bakes MQTT, no debug CLI.",
        "details": "Clean retail flash. SoftAP → home Wi-Fi → Pair after online.",
        "factory": True,
        "color": "#b45309",
    },
    {
        "id": "hw-test",
        "env": "hw-test",
        "title": "HW-TEST",
        "badge": "lab",
        "summary": "Peripheral bring-up demo (display / NFC / audio).",
        "details": "Not a product image — hardware checklist only.",
        "factory": False,
        "color": "#6366f1",
    },
]

ACTIONS = [
    {"id": "build", "label": "Build", "targets": []},
    {"id": "upload", "label": "Build + Upload", "targets": ["upload"]},
    {"id": "monitor", "label": "Serial Monitor", "targets": ["monitor"]},
    {"id": "upload-monitor", "label": "Upload + Monitor", "targets": ["upload", "monitor"]},
]

_state_lock = threading.Lock()
_state = {
    "running": False,
    "command": [],
    "env": None,
    "action": None,
    "started_at": None,
    "finished_at": None,
    "exit_code": None,
    "log": "",
}


def secrets_status() -> dict:
    path = ROOT / "secrets" / "mqtt.env"
    if not path.is_file():
        return {"ok": False, "path": str(path.relative_to(ROOT)), "message": "Missing secrets/mqtt.env"}
    text = path.read_text(encoding="utf-8", errors="ignore")
    has_user = "HUB_MQTT_USERNAME=" in text and not any(
        line.strip().startswith("HUB_MQTT_USERNAME=") and line.split("=", 1)[1].strip() in ("", "replace-me")
        for line in text.splitlines()
        if line.strip().startswith("HUB_MQTT_USERNAME=")
    )
    has_pass = any(
        line.strip().startswith("HUB_MQTT_PASSWORD=") and line.split("=", 1)[1].strip() not in ("", "replace-me")
        for line in text.splitlines()
    )
    ok = has_user and has_pass
    return {
        "ok": ok,
        "path": str(path.relative_to(ROOT)),
        "message": "HUB_MQTT_* ready" if ok else "Fill HUB_MQTT_USERNAME / HUB_MQTT_PASSWORD in secrets/mqtt.env",
    }


def find_pio() -> str | None:
    return shutil.which("pio") or shutil.which("platformio")


def append_log(chunk: str) -> None:
    with _state_lock:
        _state["log"] += chunk
        # Keep UI snappy — last ~200 KB
        if len(_state["log"]) > 200_000:
            _state["log"] = _state["log"][-160_000:]


def run_pio(env_name: str, targets: list[str]) -> None:
    pio = find_pio()
    if not pio:
        with _state_lock:
            _state["running"] = False
            _state["exit_code"] = 127
            _state["finished_at"] = time.time()
            _state["log"] += "\n[error] platformio (`pio`) not found on PATH\n"
        return

    cmd = [pio, "run", "-d", str(ROOT), "-e", env_name]
    for t in targets:
        cmd.extend(["-t", t])

    with _state_lock:
        _state["running"] = True
        _state["command"] = cmd
        _state["env"] = env_name
        _state["started_at"] = time.time()
        _state["finished_at"] = None
        _state["exit_code"] = None
        _state["log"] = f"$ {' '.join(cmd)}\n\n"

    try:
        proc = subprocess.Popen(
            cmd,
            cwd=str(ROOT),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        assert proc.stdout is not None
        for line in proc.stdout:
            append_log(line)
        code = proc.wait()
    except Exception as exc:  # noqa: BLE001 — surface any launch failure in the UI log
        append_log(f"\n[error] {exc}\n")
        code = 1

    with _state_lock:
        _state["running"] = False
        _state["exit_code"] = code
        _state["finished_at"] = time.time()
        _state["log"] += f"\n[exit] {code}\n"


HTML = r"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Tappy Heroes — Hub Build Menu</title>
  <style>
    :root {
      --ink: #0f172a;
      --muted: #64748b;
      --paper: #f8fafc;
      --card: #ffffff;
      --line: #e2e8f0;
      --ok: #059669;
      --bad: #dc2626;
      --accent: #0f766e;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: "Segoe UI", "Helvetica Neue", sans-serif;
      color: var(--ink);
      background:
        radial-gradient(900px 420px at 10% -10%, #ccfbf1 0%, transparent 55%),
        radial-gradient(700px 380px at 100% 0%, #e2e8f0 0%, transparent 50%),
        var(--paper);
    }
    main {
      max-width: 1080px;
      margin: 0 auto;
      padding: 36px 20px 48px;
    }
    header h1 {
      margin: 0 0 6px;
      font-size: 1.85rem;
      letter-spacing: -0.03em;
    }
    header p {
      margin: 0;
      color: var(--muted);
      max-width: 42rem;
      line-height: 1.45;
    }
    .status {
      margin-top: 18px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: 999px;
      background: var(--card);
      border: 1px solid var(--line);
      font-size: 0.85rem;
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
    .dot.ok { background: var(--ok); }
    .dot.bad { background: var(--bad); }
    .grid {
      margin-top: 28px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 14px;
    }
    .card {
      text-align: left;
      border: 1px solid var(--line);
      background: var(--card);
      border-radius: 18px;
      padding: 16px 16px 14px;
      cursor: pointer;
      transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease;
      box-shadow: 0 1px 0 rgba(15, 23, 42, 0.03);
    }
    .card:hover { transform: translateY(-2px); box-shadow: 0 10px 24px rgba(15,23,42,.08); }
    .card.selected {
      border-color: var(--accent);
      box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.15);
    }
    .card .badge {
      display: inline-block;
      font-size: 0.7rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: white;
      background: var(--mode);
      padding: 3px 8px;
      border-radius: 999px;
      margin-bottom: 10px;
    }
    .card h2 {
      margin: 0 0 6px;
      font-size: 1.15rem;
      letter-spacing: -0.02em;
    }
    .card .summary { margin: 0 0 8px; font-size: 0.92rem; line-height: 1.35; }
    .card .details { margin: 0; font-size: 0.8rem; color: var(--muted); line-height: 1.4; }
    .card .env {
      margin-top: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.72rem;
      color: var(--muted);
    }
    .actions {
      margin-top: 22px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    button.action {
      border: 0;
      border-radius: 12px;
      padding: 12px 16px;
      font-weight: 700;
      font-size: 0.95rem;
      cursor: pointer;
      background: var(--ink);
      color: white;
    }
    button.action.secondary { background: #e2e8f0; color: var(--ink); }
    button.action:disabled { opacity: 0.45; cursor: not-allowed; }
    .log-wrap {
      margin-top: 22px;
      border: 1px solid var(--line);
      border-radius: 16px;
      overflow: hidden;
      background: #0b1220;
    }
    .log-head {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 14px;
      color: #94a3b8;
      font-size: 0.8rem;
      border-bottom: 1px solid #1e293b;
      background: #111827;
    }
    pre#log {
      margin: 0;
      padding: 14px;
      min-height: 220px;
      max-height: 420px;
      overflow: auto;
      color: #e2e8f0;
      font-size: 0.78rem;
      line-height: 1.45;
      white-space: pre-wrap;
      word-break: break-word;
    }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>Hub firmware build menu</h1>
      <p>Pick a mode, then build or flash. Factory Build+Upload wipes NVS (new wipe token each run) and bakes MQTT from <code>secrets/mqtt.env</code>.</p>
    </header>

    <div class="status">
      <div class="pill"><span class="dot" id="pioDot"></span><span id="pioLabel">Checking PlatformIO…</span></div>
      <div class="pill"><span class="dot" id="secretsDot"></span><span id="secretsLabel">Checking secrets…</span></div>
      <div class="pill"><span id="selectedLabel">No mode selected</span></div>
    </div>

    <div class="grid" id="modes"></div>

    <div class="actions">
      <button class="action" data-action="upload" disabled>Build + Upload</button>
      <button class="action secondary" data-action="build" disabled>Build only</button>
      <button class="action secondary" data-action="monitor" disabled>Serial Monitor</button>
      <button class="action secondary" data-action="upload-monitor" disabled>Upload + Monitor</button>
    </div>

    <div class="log-wrap">
      <div class="log-head">
        <span id="runLabel">Idle</span>
        <span id="exitLabel"></span>
      </div>
      <pre id="log">Select a mode, then choose an action.</pre>
    </div>
  </main>

  <script>
    let selected = null;
    let modes = [];

    const modesEl = document.getElementById('modes');
    const logEl = document.getElementById('log');
    const runLabel = document.getElementById('runLabel');
    const exitLabel = document.getElementById('exitLabel');
    const selectedLabel = document.getElementById('selectedLabel');
    const actionButtons = [...document.querySelectorAll('button.action')];

    function setSelected(id) {
      selected = id;
      [...modesEl.children].forEach((el) => {
        el.classList.toggle('selected', el.dataset.id === id);
      });
      const mode = modes.find((m) => m.id === id);
      selectedLabel.textContent = mode ? `${mode.title} → ${mode.env}` : 'No mode selected';
      refreshActions();
    }

    function refreshActions(running = false) {
      actionButtons.forEach((btn) => {
        btn.disabled = !selected || running;
      });
    }

    function renderModes(list) {
      modes = list;
      modesEl.innerHTML = '';
      list.forEach((mode) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'card';
        btn.dataset.id = mode.id;
        btn.style.setProperty('--mode', mode.color);
        btn.innerHTML = `
          <div class="badge">${mode.badge}</div>
          <h2>${mode.title}</h2>
          <p class="summary">${mode.summary}</p>
          <p class="details">${mode.details}</p>
          <div class="env">${mode.env}</div>
        `;
        btn.addEventListener('click', () => setSelected(mode.id));
        modesEl.appendChild(btn);
      });
    }

    async function loadMeta() {
      const res = await fetch('/api/meta');
      const data = await res.json();
      renderModes(data.modes);
      document.getElementById('pioDot').className = 'dot ' + (data.pio ? 'ok' : 'bad');
      document.getElementById('pioLabel').textContent = data.pio
        ? `PlatformIO: ${data.pio}`
        : 'PlatformIO not found on PATH';
      document.getElementById('secretsDot').className = 'dot ' + (data.secrets.ok ? 'ok' : 'bad');
      document.getElementById('secretsLabel').textContent = data.secrets.message;
    }

    async function pollStatus() {
      const res = await fetch('/api/status');
      const data = await res.json();
      logEl.textContent = data.log || 'Select a mode, then choose an action.';
      logEl.scrollTop = logEl.scrollHeight;
      refreshActions(data.running);
      if (data.running) {
        runLabel.textContent = `Running: ${(data.command || []).join(' ')}`;
        exitLabel.textContent = '';
      } else if (data.exit_code === null || data.exit_code === undefined) {
        runLabel.textContent = 'Idle';
        exitLabel.textContent = '';
      } else {
        runLabel.textContent = 'Finished';
        exitLabel.textContent = `exit ${data.exit_code}`;
        exitLabel.style.color = data.exit_code === 0 ? '#34d399' : '#f87171';
      }
    }

    actionButtons.forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!selected) return;
        const action = btn.dataset.action;
        runLabel.textContent = 'Starting…';
        refreshActions(true);
        await fetch('/api/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: selected, action }),
        });
      });
    });

    loadMeta();
    setInterval(pollStatus, 700);
    pollStatus();
  </script>
</body>
</html>
"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:  # quieter console
        sys.stderr.write("[build-menu] " + (fmt % args) + "\n")

    def _json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _html(self) -> None:
        body = HTML.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            self._html()
            return
        if path == "/api/meta":
            self._json(
                200,
                {
                    "modes": MODES,
                    "actions": ACTIONS,
                    "pio": find_pio(),
                    "secrets": secrets_status(),
                    "root": str(ROOT),
                },
            )
            return
        if path == "/api/status":
            with _state_lock:
                self._json(200, dict(_state))
            return
        self.send_error(404)

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path != "/api/run":
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError:
            self._json(400, {"ok": False, "error": "invalid JSON"})
            return

        mode_id = payload.get("mode")
        action_id = payload.get("action")
        mode = next((m for m in MODES if m["id"] == mode_id), None)
        action = next((a for a in ACTIONS if a["id"] == action_id), None)
        if not mode or not action:
            self._json(400, {"ok": False, "error": "unknown mode or action"})
            return

        with _state_lock:
            if _state["running"]:
                self._json(409, {"ok": False, "error": "a build is already running"})
                return
            _state["action"] = action_id

        if mode["factory"] and not secrets_status()["ok"]:
            with _state_lock:
                _state["log"] = (
                    "[warn] secrets/mqtt.env is incomplete — factory images will boot "
                    "without baked MQTT auth until you fill HUB_MQTT_USERNAME/PASSWORD.\n\n"
                )

        thread = threading.Thread(
            target=run_pio,
            args=(mode["env"], list(action["targets"])),
            daemon=True,
        )
        thread.start()
        self._json(200, {"ok": True, "env": mode["env"], "action": action_id})


def main() -> int:
    os.chdir(ROOT)
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://127.0.0.1:{PORT}/"
    print(f"Tappy Heroes Hub Build Menu → {url}")
    print("Press Ctrl+C to stop.")
    threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
