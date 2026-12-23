"""Logique du coach : lecture assemblée, écriture contrôlée, liste de ce qui manque."""
import datetime as dt
import json
import re

import config
import fit
import store

# Mesures que l'API ne fournit pas : les agents les relèvent sur le site Garmin Connect.
AGENT_DAILY = ["p5k", "p10k", "semi", "marathon", "charge"]
METRICS = {"sommeil", "score", "profond", "leger", "paradoxal", "eveil", "coucher", "lever", "fc_nuit",
           "respiration", "spo2", "vfc", "vfc7", "vo2", "fc_repos", "bb_max", "bb_min", "bb_nuit", "stress",
           "poids", "seuil_fc", "seuil_allure", *AGENT_DAILY}
KINDS = {"rest", "easy", "key", "long", "race"}
STATES = {"", "ok", "autre", "plus", "non"}
ZONES = [f"hrTimeInZone_{i}" for i in range(1, 6)]


class Bad(Exception):
    """Erreur à renvoyer au client, avec un code HTTP."""
    def __init__(self, message, code=400):
        super().__init__(message)
        self.code = code


def day(value):
    try:
        return dt.date.fromisoformat(str(value)).isoformat()
    except ValueError:
        raise Bad(f"date invalide : {value!r} (attendu AAAA-MM-JJ)")


def number(value, name):
    if value is None or isinstance(value, (int, float)) and not isinstance(value, bool):
        return value
    raise Bad(f"{name} : nombre attendu")


# --- lecture -----------------------------------------------------------------

def activities():
    result = []
    for r in store.rows("SELECT a.id, a.name, a.type, a.start, a.distance, a.duration, a.avg_hr, a.elevation,"
                        " a.file, a.feel, a.raw, COALESCE(n.rpe, a.rpe) AS rpe, n.kind, n.shoes, n.comment"
                        " FROM activity a LEFT JOIN annotation n ON n.activity_id = a.id ORDER BY a.start DESC"):
        raw = json.loads(r.pop("raw"))
        r["load"] = raw.get("activityTrainingLoad")
        r["pr"] = bool(raw.get("isPR") or raw.get("pr"))
        result.append(r)
    return result


def activity(activity_id):
    found = [a for a in activities() if a["id"] == activity_id]
    if not found:
        raise Bad("activité inconnue", 404)
    raw = json.loads(store.rows("SELECT raw FROM activity WHERE id=?", (activity_id,))[0]["raw"])
    a = found[0]
    keys = ["maxHR", "calories", "averageRunningCadenceInStepsPerMinute", "avgPower", "avgStrideLength",
            "avgGroundContactTime", "avgVerticalOscillation", "elevationLoss", "aerobicTrainingEffect",
            "anaerobicTrainingEffect", "vO2MaxValue", "movingDuration", "maxTemperature", "steps",
            "differenceBodyBattery", "avgGradeAdjustedSpeed", "maxSpeed"]
    a["extra"] = {k: raw.get(k) for k in keys if raw.get(k) is not None}
    a["zones"] = [raw.get(z) or 0 for z in ZONES]
    a["track"] = {"points": [], "laps": []}
    path = config.DATA_DIR / "files" / f"{activity_id}.zip"
    if a["file"] and path.is_file():
        try:
            a["track"] = fit.read(path)
        except Exception as err:  # fichier importé dans un autre format : la page reste lisible
            a["track_error"] = str(err)
    return a


def plan():
    return store.rows("SELECT * FROM plan ORDER BY date")


def todo(today=None):
    """Ce que l'API ne donne pas et qui manque encore."""
    today = today or dt.date.today()
    missing = []
    last = {r["key"]: r["d"] for r in store.rows(
        f"SELECT key, MAX(date) d FROM metric WHERE key IN ({','.join('?' * len(AGENT_DAILY))}) GROUP BY key", AGENT_DAILY)}
    for i in range(30, -1, -1):
        d = (today - dt.timedelta(i)).isoformat()
        keys = [k for k in AGENT_DAILY if last.get(k, "") < d]
        if keys:
            missing.append({"date": d, "keys": keys})
    since = (today - dt.timedelta(14)).isoformat()
    sessions = [{"id": a["id"], "start": a["start"], "name": a["name"], "km": round((a["distance"] or 0) / 1000, 2),
                 "manque": [k for k in ("comment", "shoes", "rpe") if not a[k]]}
                for a in activities() if (a["start"] or "") >= since and "running" in (a["type"] or "")
                and (a["distance"] or 0) >= 2000 and (not a["comment"] or not a["shoes"])]
    days = [p for p in plan() if p["date"] < today.isoformat() and not p["state"]]
    stale = (today - dt.timedelta(3)).isoformat()
    pains = [p for p in store.rows("SELECT * FROM pain") if "disparu" not in (p["status"] or "").lower()
             and "plus rien" not in (p["last"] or "").lower() and p["updated"] < stale]
    return {"mesures_garmin_connect": missing, "seances_a_commenter": sessions,
            "jours_du_plan_a_valider": days, "douleurs_a_relancer": pains}


def everything(status):
    return {"status": status, "today": dt.date.today().isoformat(), "activities": activities(),
            "days": store.days(), "plan": plan(), "todo": todo(),
            "pains": store.rows("SELECT * FROM pain ORDER BY start DESC"),
            "log": store.rows("SELECT * FROM log ORDER BY date DESC, id DESC"),
            "notes": store.rows("SELECT name, archived, version, updated FROM note ORDER BY archived, name")}


def note(name):
    found = store.rows("SELECT * FROM note WHERE name=?", (name,))
    if not found:
        raise Bad("note inconnue", 404)
    return found[0]


# --- écriture ----------------------------------------------------------------

def post_metrics(body):
    values = body.get("values")
    if not isinstance(values, dict) or not values:
        raise Bad("values : objet non vide attendu")
    unknown = set(values) - METRICS
    if unknown:
        raise Bad(f"mesures inconnues : {sorted(unknown)}")
    for key, value in values.items():
        if key not in ("coucher", "lever"):
            number(value, key)
    return {"ok": True, "ignorees_car_fournies_par_l_api": store.put_metrics(day(body.get("date")), values, "agent")}


def merge(table, key, key_value, body, allowed):
    """Met à jour seulement les champs envoyés."""
    fields = {k: body[k] for k in allowed if k in body}
    if not fields:
        raise Bad(f"aucun champ à écrire parmi {allowed}")
    columns = [key, *fields, "updated"]
    updates = ", ".join(f"{c}=excluded.{c}" for c in columns[1:])
    store.write(f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join('?' * len(columns))})"
                f" ON CONFLICT({key}) DO UPDATE SET {updates}", (key_value, *fields.values(), store.now()))
    return {"ok": True}


def post_annotation(body):
    activity_id = body.get("activity_id")
    if not store.rows("SELECT 1 FROM activity WHERE id=?", (activity_id,)):
        raise Bad("activity_id inconnu", 404)
    rpe = number(body.get("rpe"), "rpe")
    if rpe is not None and not 0 <= rpe <= 10:
        raise Bad("rpe : entre 0 et 10")
    return merge("annotation", "activity_id", activity_id, body, ["kind", "shoes", "rpe", "comment"])


def post_plan(body):
    date = day(body.get("date"))
    if body.get("delete"):
        return {"ok": bool(store.write("DELETE FROM plan WHERE date=?", (date,)))}
    if body.get("kind", "easy") not in KINDS:
        raise Bad(f"kind parmi {sorted(KINDS)}")
    if (body.get("state") or "") not in STATES:
        raise Bad(f"state parmi {sorted(STATES)}")
    number(body.get("km"), "km")
    return merge("plan", "date", date, body, ["kind", "title", "detail", "km", "shoes", "state", "done"])


def post_pain(body):
    location = (body.get("location") or "").strip()
    if not location:
        raise Bad("location manquante")
    if body.get("delete"):
        return {"ok": bool(store.write("DELETE FROM pain WHERE location=?", (location,)))}
    return merge("pain", "location", location, body, ["start", "last", "status"])


def post_log(body):
    if body.get("id"):
        if body.get("delete"):
            return {"ok": bool(store.write("DELETE FROM log WHERE id=?", (body["id"],)))}
        return {"ok": bool(store.write("UPDATE log SET date=?, text=? WHERE id=?",
                                       (day(body.get("date")), str(body.get("text") or ""), body["id"])))}
    if not (body.get("text") or "").strip():
        raise Bad("text manquant")
    store.write("INSERT INTO log (date, text) VALUES (?, ?)", (day(body.get("date")), body["text"].strip()))
    return {"ok": True}


def post_note(body):
    name, text = (body.get("name") or "").strip(), body.get("text")
    if not name or "/" in name or not isinstance(text, str):
        raise Bad("name (sans /) et text attendus")
    if store.rows("SELECT 1 FROM note WHERE name=?", (name,)) and "version" not in body:
        raise Bad("version manquante : relis la note avant de la modifier", 409)
    version = store.save_note(name, text, body.get("version", 0), int(bool(body.get("archived"))))
    if version is None:
        raise Bad("la note a changé entre-temps : relis-la puis recommence", 409)
    return {"ok": True, "version": version}


POST = {"metrics": post_metrics, "annotation": post_annotation, "plan": post_plan,
        "pain": post_pain, "log": post_log, "note": post_note}


# --- sorties pour l'appli Mac « Carnet Widget » --------------------------------

def hms(s):
    s = round(s)
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def section(text, title):
    """Lignes d'une partie « ## … titre … » d'une note."""
    out, inside = [], False
    for line in text.splitlines():
        if line.startswith("## "):
            inside = title.lower() in line.lower()
        elif inside:
            out.append(line)
    return out


def table(lines):
    found = [[c.strip() for c in re.split(r"(?<!\\)\|", x.strip().strip("|"))] for x in lines if x.startswith("|")]
    return [r for r in found if not all(re.fullmatch(r":?-+:?", c) for c in r)]


def line(*cells):
    return "| " + " | ".join("" if c is None else str(c).replace("|", "/").replace("\n", " ") for c in cells) + " |"


def carnet_md(today=None):
    """Le carnet au format que lit l'appli Mac, généré depuis la base."""
    today = today or dt.date.today()
    text = (store.rows("SELECT text FROM note WHERE name='Carnet'") or [{"text": ""}])[0]["text"]
    latest = {}
    for d in store.days():
        for k, v in d.items():
            latest.setdefault(k, v)
    acts = activities()
    runs = [a for a in acts if "running" in (a["type"] or "")]

    def km(n):
        since = (today - dt.timedelta(n - 1)).isoformat()
        return f"{sum(a['distance'] or 0 for a in runs if (a['start'] or '') >= since) / 1000:.1f}"

    head = lambda *c: [line(*c), "|" + "---|" * len(c)]
    out = ["# Carnet sportif", "", "## 1. État actuel", *head("Champ", "Valeur"),
           line("Forme générale", f"VO₂ max {int(latest.get('vo2') or 0)} ; {km(28)} km sur 4 semaines ; "
                                  f"{km(7)} km sur les 7 derniers jours"),
           line("Sommeil", f"{hms(latest['sommeil'])[:-3]} h, score {latest.get('score')}" if latest.get("sommeil") else ""),
           line("Moral / motivation", ""),
           line("Mesures", f"{latest.get('poids', '')} kg ; FC de repos {int(latest.get('fc_repos') or 0)} bpm"),
           "", "## 2. Objectifs", *section(text, "Objectifs"), "", "## 3. Plan", *section(text, "Plan"),
           "", "## 4. Journal des séances",
           *head("Date", "Type", "Distance", "Durée", "Allure", "D+", "FC", "Chaussures", "Ressenti", "Remarques")]
    for a in runs[:40]:
        d, s = a["distance"] or 0, a["duration"] or 0
        out.append(line(a["start"][:10], a["kind"] or a["name"], f"{d / 1000:.2f} km", hms(s),
                        f"{hms(s / d * 1000)}/km" if d > 100 else "", f"{round(a['elevation'] or 0)} m",
                        f"{round(a['avg_hr'])} bpm" if a["avg_hr"] else "", a["shoes"],
                        f"{round(a['rpe'])}/10" if a["rpe"] else "", a["comment"]))
    out += ["", "## 5. Courses", *section(text, "Historique des courses"), "", "## 6. Records",
            *head("Distance", "Record", "Date", "Estimation montre")]
    estimates = {"5 km": "p5k", "10 km": "p10k", "Semi": "semi", "Marathon": "marathon"}
    for r in table(section(text, "Records"))[1:]:
        if len(r) == 3 and re.match(r"\d+:\d\d", r[1]):
            e = latest.get(estimates.get(r[0]))
            out.append(line(*r, hms(e) if e else ""))
    out += ["", "## 7. Matériel", *head("Modèle", "Usage", "Achat", "Km cumulés", "Seuil d'usure", "Statut")]
    for r in table(section(text, "Records")):
        if len(r) == 3 and not re.match(r"\d+:\d\d", r[1]) and r[0] not in ("Distance", "Chaussure"):
            out.append(line(r[0], r[1], "", "", "", r[2]))
    out += ["", "## 8. Santé", *head("Localisation", "Début", "Contexte", "Dernier point", "Statut", "Intensité", "Question")]
    for p in store.rows("SELECT * FROM pain"):
        hit = re.findall(r"\d+/10", f"{p['status']} {p['last']}")
        out.append(line(p["location"], p["start"], "", p["last"], p["status"], hit[-1] if hit else "", ""))
    out += ["", *head("Date", "Note"), *[line(r["date"], r["text"]) for r in store.rows("SELECT * FROM log ORDER BY date")],
            "", "## 9. Enseignements", *section(text, "Enseignements")]
    return "\n".join(out) + "\n"


def activities_csv():
    out = ["date;type;titre;distance_km;duree;allure_moy;unite_allure;denivele_pos_m;fc_moy_bpm"]
    for a in activities():
        d, s, run = a["distance"] or 0, a["duration"] or 0, "running" in (a["type"] or "")
        out.append(";".join([a["start"][:10], (a["type"] or "").upper(), (a["name"] or "").replace(";", ","),
                             f"{d / 1000:.2f}" if d else "", hms(s), hms(s / d * 1000) if run and d > 100 else "",
                             "min/km" if run else "", str(round(a["elevation"])) if a["elevation"] else "",
                             str(round(a["avg_hr"])) if a["avg_hr"] else ""]))
    return "\n".join(out) + "\n"
