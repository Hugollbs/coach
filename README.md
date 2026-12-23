# Coach

> **In English:** personal running dashboard. It syncs a Garmin watch into SQLite and shows training plan, recovery and fitness trends in a web UI. Python standard library and vanilla JavaScript only. *The screenshot below uses made-up data.*

![Coach home page](docs/home.jpg)

Tableau de bord personnel d'entraînement à la course à pied : il synchronise les données d'une montre Garmin dans une base SQLite, et les affiche dans une interface web (séance du jour, plan, récupération, évolution des temps estimés).

Python (bibliothèque standard seulement), HTML, CSS et JavaScript sans dépendance ni étape de compilation.

## Fonctionnalités

- Accueil : séance du jour, semaine en cours, compte à rebours, indicateurs de récupération comparés à leur moyenne
- Plan d'entraînement jour par jour, prévu et réalisé
- Courbes de forme : VO₂ max, temps estimés, sommeil, VFC, fréquence cardiaque de repos
- Détail d'une séance : tracé GPS, allure, fréquence cardiaque, zones, tours
- Carnet : ressentis, douleurs, notes
- API JSON pour qu'un assistant complète le plan et les commentaires (voir `guide.md`)
- Mode sombre et version téléphone

## Lancer

Python 3.11 ou plus récent.

```bash
cp .env.example .env   # puis y mettre sa clé Garmin Personal API
python3 app.py         # http://127.0.0.1:8420
```

Sans clé, l'interface démarre avec une base vide.

| Variable | Rôle | Défaut |
|---|---|---|
| `GARMIN_API_KEY` | clé de l'API personnelle Garmin | aucune |
| `HOST`, `PORT` | adresse d'écoute | `127.0.0.1`, `8420` |
| `DATA_DIR` | dossier de la base et des fichiers | `./data` |
| `SYNC_MINUTES` | intervalle de synchronisation | `15` |
| `ALLOWED_HOSTS` | noms de machine acceptés en plus de `localhost` | aucun |

## Tests

```bash
python3 -m unittest
```

## Sécurité

Il n'y a **pas d'authentification** : garder le serveur sur `127.0.0.1`, ou le publier uniquement sur un réseau privé (VPN). Il contient des données de santé, ne pas l'exposer sur Internet.
