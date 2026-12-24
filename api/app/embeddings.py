"""Optional multilingual embeddings from Cloudflare Workers AI (bge-m3, 1024 numbers each)."""

import httpx
from psycopg import Connection

from .config import Settings


class CloudflareEmbedder:
    def __init__(self, settings: Settings):
        self.url = (f"https://api.cloudflare.com/client/v4/accounts/{settings.cf_account_id}"
                    "/ai/run/@cf/baai/bge-m3")
        self.client = httpx.Client(
            timeout=10, headers={"Authorization": f"Bearer {settings.cf_ai_token}"})

    def __call__(self, texts: list[str]) -> list[list[float]]:
        response = self.client.post(self.url, json={"text": texts})
        response.raise_for_status()
        return response.json()["result"]["data"]


def make_embedder(settings: Settings) -> CloudflareEmbedder | None:
    ready = settings.cf_account_id and settings.cf_ai_token
    return CloudflareEmbedder(settings) if ready else None


def fill_missing(conn: Connection, embed) -> int:
    names = [r["alias"] for r in conn.execute(
        "SELECT DISTINCT alias FROM part_aliases WHERE embedding IS NULL ORDER BY alias")]
    for start in range(0, len(names), 50):
        batch = names[start : start + 50]
        for name, vector in zip(batch, embed(batch), strict=True):
            conn.execute("UPDATE part_aliases SET embedding = %s::vector WHERE alias = %s",
                         (str(vector), name))
    return len(names)
