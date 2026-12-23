"""Serveur web du coach et boucle de synchronisation."""
import json
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import coach
import config
import garmin
import store
from sante import sync_health
from sync import sync_activities, sync_details, sync_files

status = {"last_sync": None, "error": None}
STATIC = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
          "/style.css": ("style.css", "text/css")}
MAX_BODY = 4_000_000


def sync_loop():
    client = None
    backup_day = None
    while True:
        key = config.api_key()
        if not key:
            status["error"] = "clé Garmin absente"
            time.sleep(5)
            continue
        if client is None or client.api_key != key:
            client = garmin.Client(key, config.BASE_URL)
        try:
            added = sync_activities(client)
            sync_health(client)
            status.update(last_sync=time.strftime("%d/%m à %H:%M"), error=None)
            sync_details(client)
            failed = sync_files(client)
            print(f"synchro : {added} nouvelle(s), {failed} fichier(s) en échec", flush=True)
        except Exception as err:  # la boucle ne doit jamais mourir
            status["error"] = str(err)
            print(f"synchro impossible : {err}", file=sys.stderr, flush=True)
        if backup_day != time.strftime("%F"):
            try:
                store.backup()
                backup_day = time.strftime("%F")
            except Exception as err:
                print(f"sauvegarde impossible : {err}", file=sys.stderr, flush=True)
        deadline = time.time() + config.INTERVAL
        while time.time() < deadline and config.api_key() == key:
            time.sleep(5)


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, kind="application/json", code=200, filename=None):
        if not isinstance(body, bytes):
            body = (body if isinstance(body, str) else json.dumps(body, ensure_ascii=False)).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind if kind == "application/zip" else kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(body)

    def handle_request(self, action):
        try:
            host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
            if host not in config.HOSTS:
                raise coach.Bad("hôte refusé", 403)
            action(urllib.parse.unquote(self.path.split("?")[0]))
        except coach.Bad as err:
            self.reply({"error": str(err)}, code=err.code)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as err:
            print(f"{self.command} {self.path} : {err!r}", file=sys.stderr, flush=True)
            self.reply({"error": "erreur interne"}, code=500)

    def do_GET(self):
        self.handle_request(self.get)

    def do_POST(self):
        self.handle_request(self.post)

    def get(self, path):
        if path in STATIC:
            name, kind = STATIC[path]
            return self.reply((config.ROOT / "static" / name).read_bytes(), kind)
        head, _, tail = path.removeprefix("/api/").partition("/")
        if path.startswith("/files/") and path[7:].isdigit():
            file = config.DATA_DIR / "files" / f"{path[7:]}.zip"
            if file.is_file():
                return self.reply(file.read_bytes(), "application/zip", filename=file.name)
        elif not path.startswith("/api/"):
            pass
        elif head == "activity" and tail.isdigit():
            return self.reply(coach.activity(int(tail)))
        elif head == "note" and tail:
            return self.reply(coach.note(tail))
        elif not tail:
            simple = {"data": lambda: coach.everything(status), "todo": coach.todo, "plan": coach.plan,
                      "activities": lambda: {"status": status, "activities": coach.activities()}, "days": store.days}
            if head in simple:
                return self.reply(simple[head]())
            if head == "guide":
                rules = store.rows("SELECT text FROM note WHERE name='Protocole coach'")
                text = (config.ROOT / "guide.md").read_text(encoding="utf-8")
                return self.reply(text + "\n" + (rules[0]["text"] if rules else ""), "text/markdown")
            if head == "carnet.md":
                return self.reply(coach.carnet_md(), "text/markdown")
            if head == "activites.csv":
                return self.reply(coach.activities_csv(), "text/csv")
        raise coach.Bad("introuvable", 404)

    def post(self, path):
        # En-tête maison : un autre site ouvert dans le navigateur ne peut pas l'envoyer (CORS).
        if self.headers.get("X-Coach") != "1":
            raise coach.Bad("en-tête X-Coach: 1 manquant", 403)
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= MAX_BODY:
            raise coach.Bad("corps vide ou trop gros", 413)
        action = coach.POST.get(path.removeprefix("/api/"))
        if not action:
            raise coach.Bad("introuvable", 404)
        try:
            body = json.loads(self.rfile.read(length))
        except ValueError:
            raise coach.Bad("JSON invalide")
        if not isinstance(body, dict):
            raise coach.Bad("objet JSON attendu")
        self.reply(action(body))

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    store.init()
    threading.Thread(target=sync_loop, daemon=True).start()
    print(f"interface : http://{config.HOST}:{config.PORT}", flush=True)
    ThreadingHTTPServer((config.HOST, config.PORT), Handler).serve_forever()
