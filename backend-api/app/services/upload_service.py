import io
import os
import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile
from PIL import Image

UPLOAD_ROOT = Path(os.getenv("UPLOAD_DIR", "/app/uploads"))
MAX_FILE_BYTES = 8 * 1024 * 1024  # 8 MB
MAX_DIMENSION = 1280


async def save_image_as_webp(tenant_slug: str, file: UploadFile, subfolder: str = "media") -> str:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Archivo vacio")
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="La imagen supera el limite de 8 MB")

    try:
        img = Image.open(io.BytesIO(content))
        img = img.convert("RGB")
        img.thumbnail((MAX_DIMENSION, MAX_DIMENSION))
    except Exception:
        raise HTTPException(status_code=400, detail="Formato de imagen no valido (usa JPG, PNG o WebP)")

    safe_slug = "".join(c for c in tenant_slug if c.isalnum() or c in ("-", "_")) or "shop"
    safe_sub = "".join(c for c in subfolder if c.isalnum() or c in ("-", "_")) or "media"
    target_dir = UPLOAD_ROOT / safe_slug / safe_sub
    target_dir.mkdir(parents=True, exist_ok=True)

    filename = f"{uuid.uuid4().hex[:16]}.webp"
    target_path = target_dir / filename
    img.save(target_path, format="WEBP", quality=82, method=4)

    return f"/uploads/{safe_slug}/{safe_sub}/{filename}"
