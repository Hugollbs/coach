# Guide des agents du coach

La base de ce serveur est la seule source de vérité. Adresse par défaut : http://127.0.0.1:8420

## À chaque interaction
1. `GET /api/todo` : ce qui manque.
2. Relever sur Garmin Connect (session déjà ouverte par l'utilisateur) les mesures de `mesures_garmin_connect` :
   prédictions 5 km, 10 km, semi, marathon (en **secondes**) et charge aiguë. N'inventer aucune valeur.
   Ne jamais utiliser de mot de passe : si la session est fermée, l'utilisateur se connecte lui-même.
3. Demander à l'utilisateur ce que lui seul sait (ressenti, douleurs, chaussures), puis l'écrire.
4. Valider les jours passés du plan (`state`).

Les valeurs fournies par l'API Garmin (séances, sommeil, VFC, VO₂ max…) ne peuvent pas être écrasées.

## Lire
- `/api/data` : tout (séances, mesures, plan, douleurs, journal, liste des notes)
- `/api/activity/<id>` : une séance avec courbes, tours et zones · `/api/plan` · `/api/days` · `/api/note/<nom>`

## Écrire
`POST` en JSON avec l'en-tête `X-Coach: 1`. Seuls les champs envoyés changent.

| Route | Champs |
|---|---|
| `/api/metrics` | `date`, `values` {p5k, p10k, semi, marathon, charge, poids, seuil_fc, seuil_allure…} ; `null` efface |
| `/api/annotation` | `activity_id`, `kind`, `shoes`, `rpe` (0-10), `comment` |
| `/api/plan` | `date`, `kind` (rest, easy, key, long, race), `title`, `detail`, `km`, `shoes`, `state` (ok, autre, plus, non), `done` ; `delete: true` |
| `/api/pain` | `location`, `start`, `last`, `status` ; `delete: true` |
| `/api/log` | `date`, `text` ; `id` pour modifier, `delete: true` |
| `/api/note` | `name`, `text`, `version` (celle lue ; 0 pour créer). Erreur 409 : relire puis recommencer |

```bash
curl -s -X POST http://127.0.0.1:8420/api/metrics -H 'X-Coach: 1' \
  -d '{"date":"2027-01-01","values":{"p10k":2700}}'
```
