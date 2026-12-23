"""Client minimal de la Garmin Connect Personal API (lecture seule)."""
import json
import time
import urllib.error
import urllib.parse
import urllib.request

TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token"
SEARCH_PATH = "/activitylist-service/activities/search/activities"
FILE_PATH = "/download-service/files/activity/{}"


class GarminError(Exception):
    pass


class RateLimited(GarminError):
    pass


class Client:
    def __init__(self, api_key, base_url):
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.token = None
        self.token_until = 0

    def _send(self, request):
        request.add_header("User-Agent", "fenix-app/1.0")
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.read()
        except urllib.error.HTTPError as err:
            if err.code == 429:
                raise RateLimited("limite de requêtes atteinte, reprise au prochain cycle")
            if err.code == 401:
                self.token = None
                raise GarminError("accès refusé (401) : clé expirée ou invalide ?")
            raise GarminError(f"erreur HTTP {err.code} sur {request.selector.split('?')[0]}")
        except urllib.error.URLError as err:
            raise GarminError(f"réseau indisponible : {err.reason}")

    def _authenticate(self):
        request = urllib.request.Request(self.base_url + TOKEN_PATH, data=b"", method="POST")
        request.add_header("Authorization", f"ApiKey {self.api_key}")
        # Garmin renvoie le jeton en texte brut (text/plain), pas en JSON.
        token = self._send(request).decode("ascii", errors="replace").strip()
        if token.count(".") != 2 or any(c.isspace() for c in token):
            raise GarminError("réponse du jeton inattendue")
        self.token = token
        # Un jeton dure 24 h au plus : on le renouvelle un peu avant.
        self.token_until = time.time() + 23 * 3600

    def _get(self, path):
        if not self.token or time.time() > self.token_until:
            self._authenticate()
        request = urllib.request.Request(self.base_url + path)
        request.add_header("Authorization", f"Bearer {self.token}")
        return self._send(request)

    def activities(self, start, limit):
        query = urllib.parse.urlencode({"start": start, "limit": limit, "excludeChildren": "false"})
        return json.loads(self._get(f"{SEARCH_PATH}?{query}"))

    def download(self, activity_id):
        return self._get(FILE_PATH.format(int(activity_id)))
