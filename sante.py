"""Mesures quotidiennes fournies par l'API : sommeil, VFC, VO2 max, FC de repos, Body Battery, stress."""
import datetime as dt
import json
import time

import config
import store

WINDOW = 28  # l'API refuse les périodes trop longues


def clock(ms):
    # Horodatage « local » de Garmin : déjà décalé, à lire comme de l'UTC.
    return dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).strftime("%H:%M") if ms else None


def sync_health(client, today=None, pause=1.0):
    """365 jours la première fois, ensuite la dernière semaine."""
    today = today or dt.date.today()
    marker = config.DATA_DIR / ".health2"
    remaining = 7 if marker.exists() else 365
    end = today
    while remaining > 0:
        size = min(remaining, WINDOW)
        a, b = (end - dt.timedelta(size - 1)).isoformat(), end.isoformat()

        def get(path):
            raw = client._get(path)
            time.sleep(pause)
            return json.loads(raw) if raw else None  # 204 : pas de données

        def put(date, **values):
            if date:
                store.put_metrics(date, {k: v for k, v in values.items() if v is not None}, "api")

        nights = set()
        for n in get(f"/sleep-service/sleep/dailySleepSummariesByDate?startDate={a}&endDate={b}") or []:
            if n.get("sleepTimeSeconds"):
                nights.add(n.get("calendarDate"))
                put(n.get("calendarDate"), sommeil=n["sleepTimeSeconds"],
                    score=((n.get("sleepScores") or {}).get("overall") or {}).get("value"),
                    profond=n.get("deepSleepSeconds"), leger=n.get("lightSleepSeconds"),
                    paradoxal=n.get("remSleepSeconds"), eveil=n.get("awakeSleepSeconds"),
                    coucher=clock(n.get("sleepStartTimestampLocal")),
                    lever=clock(n.get("sleepEndTimestampLocal")), fc_nuit=n.get("avgHeartRate"),
                    respiration=n.get("averageRespirationValue"), spo2=n.get("averageSpO2Value"))
        for n in (get(f"/hrv-service/hrv/daily/{a}/{b}") or {}).get("hrvSummaries") or []:
            put(n.get("calendarDate"), vfc=n.get("lastNightAvg"), vfc7=n.get("weeklyAvg"))
        for n in get(f"/metrics-service/metrics/maxmet/daily/{a}/{b}") or []:
            g = n.get("generic") or {}
            put(g.get("calendarDate"), vo2=g.get("vo2MaxPreciseValue") or g.get("vo2MaxValue"))
        for n in (get(f"/usersummary-service/v2/dailysummaries?startDate={a}&endDate={b}") or {}).get("data") or []:
            battery, stress = n.get("bodyBattery") or {}, n.get("stress") or {}
            level = stress.get("avgLevel")
            if n.get("calendarDate") not in nights:
                continue  # montre pas portée la nuit : FC de repos et stress n'ont pas de sens
            put(n.get("calendarDate"), fc_repos=(n.get("heartRate") or {}).get("restingValue"),
                bb_max=battery.get("maxValue"), bb_min=battery.get("minValue"),
                stress=level if level and level > 0 else None)
        end -= dt.timedelta(size)
        remaining -= size
    marker.touch()
