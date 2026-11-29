import http.server
import socketserver
import socket
import json
import os
import shutil
import secrets
import webbrowser
from datetime import datetime
from urllib.parse import urlparse, parse_qs

PORT = 8090
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.path.join(BASE_DIR, "kira_verileri.json")
BACKUP_DIR = os.path.join(BASE_DIR, "yedekler")
VERSION_FILE = os.path.join(BASE_DIR, "VERSION")
TOKEN_FILE = os.path.join(BASE_DIR, ".server_auth_token")
MAX_ROLLING_BACKUPS = 50

# Forbidden internal files that must never be served over HTTP
BLOCKED_FILENAMES = {
    "kira_verileri.json",
    ".server_auth_token",
    "server.py",
    ".gitignore",
    "rentora_lisans_uretici.html",
    "lisans_uretici_ac.bat",
}


def get_or_create_api_token():
    if os.path.exists(TOKEN_FILE):
        try:
            with open(TOKEN_FILE, "r", encoding="utf-8") as f:
                tok = f.read().strip()
                if len(tok) >= 24:
                    return tok
        except Exception:
            pass
    tok = secrets.token_urlsafe(24)
    try:
        with open(TOKEN_FILE, "w", encoding="utf-8") as f:
            f.write(tok)
    except Exception:
        pass
    return tok


API_AUTH_TOKEN = get_or_create_api_token()


def get_app_version():
    if os.path.exists(VERSION_FILE):
        try:
            with open(VERSION_FILE, "r", encoding="utf-8") as f:
                return f.read().strip() or "1.0.0"
        except Exception:
            pass
    return "1.0.0"


def get_local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def read_existing_data():
    if not os.path.exists(DATA_FILE):
        return {}
    try:
        with open(DATA_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def create_safe_backup():
    """Her kayıttan önce milisaniye/saniye damgalı bağımsız yedek alır (Üzerine yazmaz, son 50 yedeği saklar)."""
    if not os.path.exists(DATA_FILE):
        return
    try:
        existing = read_existing_data()
        # Boş veya sıfırlanmış dosya ile mevcut dolu yedekleri ezme
        if not existing or (not existing.get("properties") and not existing.get("tenants") and not existing.get("payments")):
            return
        os.makedirs(BACKUP_DIR, exist_ok=True)
        ts_stamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S_%f")[:-3]
        backup_path = os.path.join(BACKUP_DIR, f"kira_verileri_YEDEK_{ts_stamp}.json")
        shutil.copy2(DATA_FILE, backup_path)

        # Eski yedekleri temizle (Son MAX_ROLLING_BACKUPS adet tam yedeği koru)
        backups = sorted(
            [
                os.path.join(BACKUP_DIR, fn)
                for fn in os.listdir(BACKUP_DIR)
                if fn.startswith("kira_verileri_YEDEK_") and fn.endswith(".json")
            ]
        )
        while len(backups) > MAX_ROLLING_BACKUPS:
            oldest = backups.pop(0)
            try:
                os.remove(oldest)
            except Exception:
                pass
    except Exception:
        pass


class KiraHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def is_loopback_client(self):
        client_ip = self.client_address[0] if self.client_address else ""
        return client_ip in ("127.0.0.1", "::1", "localhost")

    def is_authorized_request(self):
        # 1. Check X-Rentora-Token header
        hdr_tok = self.headers.get("X-Rentora-Token", "").strip()
        if hdr_tok and secrets.compare_digest(hdr_tok, API_AUTH_TOKEN):
            return True
        # 2. Check Authorization: Bearer <token>
        auth_hdr = self.headers.get("Authorization", "").strip()
        if auth_hdr.lower().startswith("bearer "):
            cand = auth_hdr[7:].strip()
            if cand and secrets.compare_digest(cand, API_AUTH_TOKEN):
                return True
        # 3. Check ?token= query parameter
        parsed_url = urlparse(self.path)
        qs = parse_qs(parsed_url.query)
        q_tok = (qs.get("token") or [""])[0].strip()
        if q_tok and secrets.compare_digest(q_tok, API_AUTH_TOKEN):
            return True
        return False

    def do_GET(self):
        parsed_url = urlparse(self.path)
        clean_path = parsed_url.path

        # Block direct file download of sensitive internal files or backup folder
        rel_lower = clean_path.lstrip("/").lower()
        base_name = os.path.basename(rel_lower)
        if base_name in BLOCKED_FILENAMES or rel_lower.startswith("yedekler/") or rel_lower == "yedekler":
            self.send_json({"ok": False, "error": "Bu dosyaya doğrudan ağ erişimi güvenlik nedeniyle engellenmiştir."}, status=403)
            return

        if clean_path.startswith("/api/info"):
            ip = get_local_ip()
            is_local = self.is_loopback_client()
            is_auth = is_local or self.is_authorized_request()
            payload = {
                "lanUrl": f"http://{ip}:{PORT}/?token={API_AUTH_TOKEN}" if is_auth else f"http://{ip}:{PORT}",
                "port": PORT,
                "version": get_app_version(),
                "requiresToken": True,
                "authorized": is_auth,
            }
            if is_auth:
                payload["apiToken"] = API_AUTH_TOKEN
            self.send_json(payload)
            return

        if clean_path.startswith("/api/data"):
            if not self.is_authorized_request():
                self.send_json(
                    {
                        "ok": False,
                        "error": "Yetkisiz yerel ağ (Wi-Fi) erişimi engellendi. Lütfen geçerli cihaz erişim anahtarı (X-Rentora-Token) ile bağlanın.",
                    },
                    status=401,
                )
                return
            data = read_existing_data()
            self.send_json(data)
            return

        super().do_GET()

    def do_POST(self):
        parsed_url = urlparse(self.path)
        clean_path = parsed_url.path

        if clean_path.startswith("/api/data"):
            if not self.is_authorized_request():
                self.send_json(
                    {
                        "ok": False,
                        "error": "Yetkisiz yazma isteği reddedildi (X-Rentora-Token eksik veya geçersiz).",
                    },
                    status=401,
                )
                return

            length = int(self.headers.get("Content-Length", 0))
            if length <= 0 or length > 50 * 1024 * 1024:
                self.send_json({"ok": False, "error": "Geçersiz veri boyutu."}, status=400)
                return

            raw = self.rfile.read(length).decode("utf-8")
            try:
                parsed = json.loads(raw)
                if not isinstance(parsed, dict) or "properties" not in parsed or not isinstance(parsed.get("properties"), list):
                    self.send_json(
                        {"ok": False, "error": "Geçersiz veri şeması: 'properties' listesi zorunludur."},
                        status=400,
                    )
                    return

                existing = read_existing_data()
                existing_props = existing.get("properties") if isinstance(existing.get("properties"), list) else []
                incoming_props = parsed.get("properties") or []

                # Kaza veya saldırı ile boş veri göndererek sıfırlama koruması:
                # Mevcut kayıtlarda mülk varken gelen pakette 0 mülk varsa, açık onay bayrağı yoksa reddet!
                if len(existing_props) > 0 and len(incoming_props) == 0 and not parsed.get("allowEmptyOverwrite"):
                    self.send_json(
                        {
                            "ok": False,
                            "error": "Sıfırlama Koruması: Mevcut portföyde kayıtlı mülkler varken boş veri paketiyle üzerine yazılması engellendi.",
                        },
                        status=422,
                    )
                    return

                # Mevcut dolu veriyi zaman damgalı yedekle (günün yedeğini ezmez)
                create_safe_backup()

                tmp_file = DATA_FILE + ".tmp"
                with open(tmp_file, "w", encoding="utf-8") as f:
                    json.dump(parsed, f, ensure_ascii=False, indent=2)
                os.replace(tmp_file, DATA_FILE)
                self.send_json({"ok": True, "version": get_app_version()})
            except Exception as e:
                self.send_json({"ok": False, "error": str(e)}, status=400)
            return

        self.send_error(404)

    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    ip = get_local_ip()
    ver = get_app_version()
    local_Auth_url = f"http://localhost:{PORT}/?token={API_AUTH_TOKEN}"
    lan_auth_url = f"http://{ip}:{PORT}/?token={API_AUTH_TOKEN}"
    print("=" * 68)
    print(f"  RENTORA v{ver} — GAYRIMENKUL & KIRA YONETIM MERKEZI (GUVENLI MOD)")
    print("=" * 68)
    print(f"  Bilgisayardan erisim       : {local_Auth_url}")
    print(f"  iPhone / Android Wi-Fi (QR): {lan_auth_url}")
    print(f"  Wi-Fi Erisim Anahtari      : {API_AUTH_TOKEN}")
    print("  Guvenlik                   : Sifresiz Wi-Fi erisimi ve bos veriyle sifirlama KAPALI")
    print("  Yedekleme                  : Saat/saniye damgali coklu yedek (Son 50 yedek korunur)")
    print("=" * 68)
    webbrowser.open(local_Auth_url)
    with socketserver.ThreadingTCPServer(("0.0.0.0", PORT), KiraHandler) as httpd:
        httpd.allow_reuse_address = True
        httpd.serve_forever()
