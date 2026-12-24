"""Part photos. Every upload is decoded and saved again, so only a clean picture is ever served."""

import hashlib
import io

from PIL import Image, ImageOps
from psycopg import Connection

from .shop import PartError, log_change

MAX_BYTES = 4 * 1024 * 1024
MAX_PIXELS = 25_000_000


def _webp(picture: Image.Image, size: int) -> bytes:
    copy = picture.copy()
    copy.thumbnail((size, size))
    out = io.BytesIO()
    copy.save(out, "WEBP", quality=80)
    return out.getvalue()


def _open(data: bytes) -> Image.Image:
    """The picture alone, without camera details such as where it was taken."""
    try:
        picture = Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP"])
        if picture.width * picture.height > MAX_PIXELS:
            raise PartError("That photo is too large. Use one under 25 megapixels.")
        picture = ImageOps.exif_transpose(picture).convert("RGBA")
    except PartError:
        raise
    except Exception as error:
        raise PartError("That file can't be read as a photo. Use a JPG, PNG or WebP.") from error
    flat = Image.new("RGB", picture.size, "white")
    flat.paste(picture, mask=picture.getchannel("A"))
    return flat


def clean(data: bytes) -> tuple[bytes, bytes]:
    """A photo and a thumbnail."""
    flat = _open(data)
    return _webp(flat, 1000), _webp(flat, 160)


def from_customer(data: bytes) -> bytes:
    """Large enough to read handwriting."""
    return _webp(_open(data), 1600)


def save(conn: Connection, part_id, staff_id, photo: bytes, thumb: bytes) -> None:
    conn.execute("""
        INSERT INTO part_images (part_id, photo, thumb) VALUES (%s, %s, %s)
        ON CONFLICT (part_id) DO UPDATE SET photo = excluded.photo, thumb = excluded.thumb""",
        (part_id, photo, thumb))
    conn.execute("UPDATE parts SET image = %s WHERE id = %s",
                 (hashlib.sha256(photo).hexdigest()[:12], part_id))
    log_change(conn, part_id, staff_id, "details", note="photo")


def remove(conn: Connection, part_id, staff_id) -> None:
    conn.execute("DELETE FROM part_images WHERE part_id = %s", (part_id,))
    conn.execute("UPDATE parts SET image = NULL WHERE id = %s", (part_id,))
    log_change(conn, part_id, staff_id, "details", note="photo removed")


def read(conn: Connection, part_id, small: bool) -> bytes | None:
    row = conn.execute("SELECT CASE WHEN %s THEN thumb ELSE photo END AS data "
                       "FROM part_images WHERE part_id = %s", (small, part_id)).fetchone()
    return bytes(row["data"]) if row else None
