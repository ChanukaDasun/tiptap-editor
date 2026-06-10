import os
import json
import time
from urllib.parse import quote
from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

app = FastAPI(title="Tiptap Editor Backend")

# Setup CORS to allow requests from the Next.js frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Establish directories inside the backend working directory
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_DIR = os.path.join(BASE_DIR, "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Mount the static directory so files are served via HTTP
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

DRAFT_FILE_PATH = os.path.join(UPLOAD_DIR, "draft.json")


@app.post("/api/upload")
async def upload_file(file: UploadFile = File(...)):
    """
    Saves an uploaded file to the local uploads directory.
    If a file with the same name already exists, prepends a timestamp to prevent collision.
    """
    if not file.filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    
    # Sanitize the filename to prevent path traversal
    safe_filename = os.path.basename(file.filename)
    
    # Handle filename collisions by prepending timestamp
    dest_path = os.path.join(UPLOAD_DIR, safe_filename)
    if os.path.exists(dest_path):
        name, ext = os.path.splitext(safe_filename)
        safe_filename = f"{name}_{int(time.time())}{ext}"
        dest_path = os.path.join(UPLOAD_DIR, safe_filename)

    try:
        with open(dest_path, "wb") as f:
            content = await file.read()
            f.write(content)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save file: {str(e)}")

    url = f"http://localhost:8000/uploads/{quote(safe_filename)}"
    return {
        "url": url,
        "filename": safe_filename,
        "size": len(content)
    }


@app.post("/api/draft")
async def save_draft(draft: dict):
    """
    Saves the editor content (markdown, updatedAt) locally to draft.json.
    """
    try:
        with open(DRAFT_FILE_PATH, "w", encoding="utf-8") as f:
            json.dump(draft, f, ensure_ascii=False, indent=2)
        return {"status": "success", "message": "Draft saved successfully."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save draft: {str(e)}")


@app.get("/api/draft")
async def get_draft():
    """
    Retrieves the stored draft content. If none exists, returns default empty state.
    """
    if os.path.exists(DRAFT_FILE_PATH):
        try:
            with open(DRAFT_FILE_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Failed to read draft: {str(e)}")
    return {
        "markdown": "",
        "updatedAt": ""
    }


if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
