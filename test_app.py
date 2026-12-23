"""Tests avec un faux serveur Garmin et une base temporaire."""
import datetime as dt
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import app
import coach
import config
import garmin
import store
from sante import sync_health
from sync import sync_activities, sync_details, sync_files

ACTIVITIES = [{"activityId": i, "activityName": f"Sortie {i}", "startTimeLocal": f"2026-12-20 10:{i % 60:02d}:00",
               "activityType": {"typeKey": "running"}, "distance": 10000.0, "duration": 2700.0, "averageHR": 140}
              for i in range(120, 0, -1)]
TODAY = dt.date(2026, 12, 23)


class Fake(BaseHTTPRequestHandler):
    def reply(self, body, code=200):
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        ok = self.headers["Authorization"] == "ApiKey bonne-cle"
        self.reply(b"je.to.n" if ok else b"", 200 if ok else 401)

    def do_GET(self):
        path = self.path
        if self.headers["Authorization"] != "Bearer je.to.n":
            return self.reply(b"", 401)
        if "dailySleepSummaries" in path:
            return self.reply(b'[{"calendarDate": "2026-12-23", "sleepTimeSeconds": 28800, "sleepStartTimestampLocal": 1797897774000}]')
        if "/hrv/" in path:
            return self.reply(b"", 204)
        if "maxmet" in path:
            return self.reply(b'[{"generic": {"calendarDate": "2026-12-23", "vo2MaxValue": 60}}]')
        if "dailysummaries" in path:
            return self.reply(b'{"data": [{"calendarDate": "2026-12-23", "heartRate": {"restingValue": 40}}]}')
        if "/search/" in path:
            q = dict(p.split("=") for p in path.split("?")[1].split("&"))
            return self.reply(json.dumps(ACTIVITIES[int(q["start"]):int(q["start"]) + int(q["limit"])]).encode())
        if "/activity-service/" in path:
            return self.reply(b'{"summaryDTO": {"directWorkoutRpe": 60, "directWorkoutFeel": 50}}')
        self.reply(b"", 404) if path.endswith("/7") else self.reply(b"faux")

    def log_message(self, *args):
        pass


def serve(handler):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_port}"


class TestCoach(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        config.DATA_DIR = Path(self.folder.name)
        store.init()
        self.fake, url = serve(Fake)
        self.client = garmin.Client("bonne-cle", url)
        self.web, self.url = serve(app.Handler)

    def tearDown(self):
        for s in (self.fake, self.web):
            s.shutdown()
            s.server_close()
        self.folder.cleanup()

    def call(self, path, body=None, headers=None):
        request = urllib.request.Request(self.url + path, headers=headers or {"X-Coach": "1"},
                                         data=None if body is None else json.dumps(body).encode())
        try:
            with urllib.request.urlopen(request) as r:
                raw = r.read()
                return r.status, json.loads(raw) if "json" in r.headers["Content-Type"] else raw.decode()
        except urllib.error.HTTPError as err:
            with err:
                return err.code, json.loads(err.read())

    def test_sync(self):
        self.assertEqual(sync_activities(self.client, 0), 120)
        self.assertEqual(sync_activities(self.client, 0), 0)
        sync_health(self.client, TODAY, 0)
        sync_details(self.client, 0, TODAY)
        self.assertEqual(sync_files(self.client, 0), 1)
        self.assertEqual(store.days(), [{"date": "2026-12-23", "sommeil": 28800, "coucher": "00:02", "vo2": 60, "fc_repos": 40}])
        code, data = self.call("/api/data")
        self.assertEqual((code, len(data["activities"]), data["activities"][0]["rpe"]), (200, 120, 6))
        code, one = self.call("/api/activity/1")
        self.assertEqual((code, one["track"]["points"]), (200, []))
        self.assertIn("## 4. Journal", self.call("/api/carnet.md")[1])

    def test_bad_key(self):
        self.client.api_key = "mauvaise"
        with self.assertRaises(garmin.GarminError):
            sync_activities(self.client, 0)

    def test_agent_cannot_overwrite_api(self):
        store.put_metrics("2026-12-23", {"vo2": 60}, "api")
        code, r = self.call("/api/metrics", {"date": "2026-12-23", "values": {"vo2": 50, "p10k": 2387}})
        self.assertEqual((code, r["ignorees_car_fournies_par_l_api"]), (200, ["vo2"]))
        self.assertEqual(store.days()[0], {"date": "2026-12-23", "vo2": 60, "p10k": 2387})
        self.assertEqual(self.call("/api/metrics", {"date": "x", "values": {"p10k": 1}})[0], 400)
        self.assertEqual(self.call("/api/metrics", {"date": "2026-12-23", "values": {"nimporte": 1}})[0], 400)

    def test_annotation_merge_and_todo(self):
        sync_activities(self.client, 0)
        self.call("/api/annotation", {"activity_id": 5, "shoes": "Ride 18"})
        self.call("/api/annotation", {"activity_id": 5, "comment": "bien"})
        a = next(a for a in coach.activities() if a["id"] == 5)
        self.assertEqual((a["shoes"], a["comment"]), ("Ride 18", "bien"))
        self.call("/api/plan", {"date": "2026-12-22", "kind": "key", "title": "8 x 400"})
        store.put_metrics("2026-12-21", {k: 1 for k in coach.AGENT_DAILY}, "agent")
        t = coach.todo(TODAY)
        self.assertEqual([m["date"] for m in t["mesures_garmin_connect"]], ["2026-12-22", "2026-12-23"])
        self.assertEqual(len(t["seances_a_commenter"]), 119)
        self.assertEqual(len(t["jours_du_plan_a_valider"]), 1)

    def test_notes_versions(self):
        self.assertEqual(self.call("/api/note", {"name": "N", "text": "a", "version": 0})[1]["version"], 1)
        self.assertEqual(self.call("/api/note", {"name": "N", "text": "b"})[0], 409)
        self.assertEqual(self.call("/api/note", {"name": "N", "text": "b", "version": 0})[0], 409)
        self.assertEqual(self.call("/api/note", {"name": "N", "text": "b", "version": 1})[1]["version"], 2)
        self.assertEqual(len(store.rows("SELECT * FROM note_version")), 2)

    def test_security(self):
        self.assertEqual(self.call("/api/log", {"date": "2026-12-23", "text": "x"}, {"Content-Type": "text/plain"})[0], 403)
        self.assertEqual(self.call("/api/data", headers={"Host": "pirate.example"})[0], 403)
        self.assertEqual(self.call("/files/../activities.db")[0], 404)
        self.assertEqual(self.call("/static/../app.py")[0], 404)


if __name__ == "__main__":
    unittest.main()
