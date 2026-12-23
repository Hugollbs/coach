"""Configuration lue depuis l'environnement ou le fichier .env."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def load_env():
    env_file = ROOT / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            name, value = line.split("=", 1)
            os.environ.setdefault(name.strip(), value.strip())


load_env()


def api_key():
    """Relit .env à chaque appel : la clé peut être ajoutée appli lancée."""
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            name, _, value = line.strip().partition("=")
            if name == "GARMIN_API_KEY" and value.strip():
                return value.strip()
    return os.environ.get("GARMIN_API_KEY", "")


BASE_URL = os.environ.get("GARMIN_BASE_URL", "https://personal.connectapi.garmin.com")
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8420"))
INTERVAL = max(5, int(os.environ.get("SYNC_MINUTES", "15"))) * 60
DATA_DIR = Path(os.environ.get("DATA_DIR", ROOT / "data"))

# Noms acceptés dans l'en-tête Host : bloque le « DNS rebinding ».
# Pour un accès à distance, ajouter son nom de machine : ALLOWED_HOSTS=serveur.example.net
HOSTS = {"127.0.0.1", "localhost",
         *filter(None, (name.strip() for name in os.environ.get("ALLOWED_HOSTS", "").split(",")))}
