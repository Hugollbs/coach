"""Synchronisation Garmin -> base. L'ordre compte : l'utile d'abord, les gros téléchargements ensuite."""
import datetime as dt
import json
import time

import config
import garmin
import store

PAGE = 50


def sync_activities(client, pause=1.0):
    added = start = 0
    first_run = not (config.DATA_DIR / ".complete").exists()
    while True:
        page = client.activities(start, PAGE)
        new_here = sum(store.upsert(a) for a in page)
        added += new_here
        # Premier passage : tout l'historique. Ensuite on s'arrête à la première page sans nouveauté.
        if len(page) < PAGE or (not first_run and new_here == 0):
            break
        start += PAGE
        time.sleep(pause)
    (config.DATA_DIR / ".complete").touch()
    return added


def sync_details(client, pause=1.0, today=None):
    """RPE et ressenti saisis sur la montre. Relus pendant 3 jours, car modifiables après coup."""
    recent = ((today or dt.date.today()) - dt.timedelta(3)).isoformat()
    for r in store.rows("SELECT id FROM activity WHERE detail_at IS NULL OR start >= ? ORDER BY start DESC", (recent,)):
        try:
            s = json.loads(client._get(f"/activity-service/activity/{r['id']}")).get("summaryDTO") or {}
        except garmin.RateLimited:
            raise
        except garmin.GarminError as err:
            print(f"  détail {r['id']} : {err}", flush=True)
            continue
        rpe = s.get("directWorkoutRpe")
        store.write("UPDATE activity SET rpe=?, feel=?, detail_at=? WHERE id=?",
                    (rpe / 10 if rpe else None, s.get("directWorkoutFeel"), store.now(), r["id"]))
        time.sleep(pause)


def sync_files(client, pause=1.0):
    folder = config.DATA_DIR / "files"
    folder.mkdir(exist_ok=True)
    failed = 0
    for r in store.rows("SELECT id FROM activity WHERE file IS NULL ORDER BY start DESC"):
        try:
            content = client.download(r["id"])
        except garmin.RateLimited:
            raise
        except garmin.GarminError as err:  # une saisie manuelle peut ne pas avoir de fichier
            print(f"  activité {r['id']} : {err}", flush=True)
            failed += 1
            continue
        name = f"{r['id']}.zip"
        temp = folder / (name + ".part")
        temp.write_bytes(content)
        temp.replace(folder / name)
        store.write("UPDATE activity SET file=? WHERE id=?", (name, r["id"]))
        time.sleep(pause)
    return failed
