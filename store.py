"""Base SQLite : la seule source de vérité du coach."""
import json
import sqlite3
import time
from contextlib import closing

import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY, name TEXT, type TEXT, start TEXT, distance REAL, duration REAL,
    avg_hr REAL, elevation REAL, raw TEXT NOT NULL, file TEXT);
CREATE TABLE IF NOT EXISTS annotation (          -- ce que l'utilisateur ou un agent ajoute à une séance
    activity_id INTEGER PRIMARY KEY, kind TEXT, shoes TEXT, rpe REAL, comment TEXT, updated TEXT);
CREATE TABLE IF NOT EXISTS metric (              -- une valeur par jour et par mesure
    date TEXT, key TEXT, value, source TEXT, updated TEXT, PRIMARY KEY (date, key));
CREATE TABLE IF NOT EXISTS plan (
    date TEXT PRIMARY KEY, kind TEXT, title TEXT, detail TEXT, km REAL, shoes TEXT,
    state TEXT, done TEXT, updated TEXT);
CREATE TABLE IF NOT EXISTS pain (
    location TEXT PRIMARY KEY, start TEXT, last TEXT, status TEXT, updated TEXT);
CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY, date TEXT, text TEXT);
CREATE TABLE IF NOT EXISTS note (
    name TEXT PRIMARY KEY, text TEXT, archived INTEGER DEFAULT 0, version INTEGER, updated TEXT);
CREATE TABLE IF NOT EXISTS note_version (
    name TEXT, version INTEGER, text TEXT, updated TEXT, PRIMARY KEY (name, version));
"""
# Une source ne peut écraser qu'une source de rang inférieur ou égal.
RANK = {"import": 1, "agent": 2, "api": 3}


def now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def connect():
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(config.DATA_DIR / "activities.db", timeout=30)
    db.row_factory = sqlite3.Row
    return db


def init():
    with closing(connect()) as db, db:
        db.executescript(SCHEMA)
        columns = {r["name"] for r in db.execute("PRAGMA table_info(activity)")}
        for column in ("rpe REAL", "feel REAL", "detail_at TEXT"):
            if column.split()[0] not in columns:
                db.execute(f"ALTER TABLE activity ADD COLUMN {column}")
        db.execute("DROP TABLE IF EXISTS day")  # remplacée par metric


def rows(sql, args=()):
    with closing(connect()) as db:
        return [dict(r) for r in db.execute(sql, args)]


def write(sql, args=()):
    with closing(connect()) as db, db:
        return db.execute(sql, args).rowcount


def upsert(activity):
    """Ajoute ou met à jour une activité. Renvoie True si elle est nouvelle."""
    values = (activity.get("activityName"), (activity.get("activityType") or {}).get("typeKey"),
              activity.get("startTimeLocal"), activity.get("distance"), activity.get("duration"),
              activity.get("averageHR"), activity.get("elevationGain"), json.dumps(activity),
              activity["activityId"])
    with closing(connect()) as db, db:
        new = db.execute("SELECT 1 FROM activity WHERE id=?", values[-1:]).fetchone() is None
        if new:
            db.execute("INSERT INTO activity (name, type, start, distance, duration, avg_hr,"
                       " elevation, raw, id) VALUES (?,?,?,?,?,?,?,?,?)", values)
        else:
            db.execute("UPDATE activity SET name=?, type=?, start=?, distance=?, duration=?,"
                       " avg_hr=?, elevation=?, raw=? WHERE id=?", values)
    return new


def put_metrics(date, values, source):
    """Écrit des mesures. Une valeur None efface (sauf ce qui vient de l'API). Renvoie les clés refusées."""
    refused = []
    with closing(connect()) as db, db:
        for key, value in values.items():
            old = db.execute("SELECT source FROM metric WHERE date=? AND key=?", (date, key)).fetchone()
            if old and RANK[old["source"]] > RANK[source]:
                refused.append(key)
            elif value is None:
                if source != "api":
                    db.execute("DELETE FROM metric WHERE date=? AND key=?", (date, key))
            else:
                db.execute("INSERT OR REPLACE INTO metric VALUES (?,?,?,?,?)",
                           (date, key, value, source, now()))
    return refused


def days():
    result = {}
    for r in rows("SELECT date, key, value FROM metric ORDER BY date DESC"):
        result.setdefault(r["date"], {"date": r["date"]})[r["key"]] = r["value"]
    return list(result.values())


def save_note(name, text, version=None, archived=0):
    """Enregistre une note en gardant l'ancienne version. Renvoie None si `version` est périmée."""
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        old = db.execute("SELECT version FROM note WHERE name=?", (name,)).fetchone()
        current = old["version"] if old else 0
        if version is not None and version != current:
            return None
        db.execute("INSERT OR REPLACE INTO note VALUES (?,?,?,?,?)",
                   (name, text, archived, current + 1, now()))
        db.execute("INSERT INTO note_version VALUES (?,?,?,?)", (name, current + 1, text, now()))
        return current + 1


def backup():
    """Copie cohérente de la base (reprise ensuite par restic)."""
    with closing(connect()) as db, closing(sqlite3.connect(config.DATA_DIR / "backup.db")) as copy:
        db.backup(copy)
