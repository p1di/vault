#!/usr/bin/env python3
import sys
import os
import re
import json
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

# Ensure UTF-8 output on all platforms
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')

try:
    from curl_cffi import requests
except ImportError:
    sys.stderr.write("Error: curl_cffi is required. Run with uv run --with curl_cffi\n")
    sys.exit(1)

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36"

def build_request_headers(cookie: str = "") -> dict:
    headers = {
        "Accept": "application/json",
        "User-Agent": USER_AGENT,
    }
    if not cookie:
        return headers

    raw = cookie.strip()
    if raw.lower().startswith("cookie:"):
        raw = raw[7:].strip()

    # Normalize multiline entries (e.g. copied from DevTools or curl)
    lines = [l.strip().rstrip(";") for l in raw.splitlines() if l.strip()]
    joined = "; ".join(lines)

    # Check if this is a Bearer JWT
    if joined.startswith("Bearer "):
        headers["Authorization"] = joined
        headers["Cookie"] = joined
    elif joined.startswith("ey") and "." in joined and ";" not in joined and "=" not in joined:
        headers["Authorization"] = f"Bearer {joined}"
    else:
        headers["Cookie"] = joined
        # Extract JWT access_token if present inside cookie or json
        m_jwt = re.search(r'(?:access_token["\'\s:=]+|Bearer\s+)(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)', joined)
        if m_jwt:
            headers["Authorization"] = f"Bearer {m_jwt.group(1)}"

    return headers

def normalize_track(t, idx):
    title = t.get("title") or t.get("name") or f"Track {idx + 1}"
    raw_audio = t.get("audio_url") or t.get("audio_fallback_url") or t.get("file_url") or ""
    duration = t.get("duration") or 0.0

    ext = "mp3"
    if raw_audio:
        clean_path = raw_audio.split("?")[0]
        if "." in clean_path:
            ext = clean_path.split(".")[-1].lower()

    return {
        "index": idx,
        "title": title,
        "duration": float(duration),
        "raw_audio_url": raw_audio,
        "ext": ext
    }

def parse_project_dict(proj_obj, raw_tracks):
    p = proj_obj.get("project") if isinstance(proj_obj.get("project"), dict) else proj_obj
    if not raw_tracks:
        raw_tracks = proj_obj.get("tracks") or p.get("tracks") or []

    title = p.get("title") or p.get("name") or proj_obj.get("title") or "Untitled Project"
    artist = p.get("artist_name") or p.get("username") or proj_obj.get("artist_name")
    if not artist and isinstance(p.get("owner"), dict):
        artist = p["owner"].get("username") or p["owner"].get("name")
    artist = artist or ""

    artwork = (
        p.get("artwork_signed_url") or
        p.get("artwork_url") or
        p.get("cover_art_url") or
        proj_obj.get("artwork_signed_url") or
        proj_obj.get("artwork_url") or
        ""
    )
    description = p.get("description") or proj_obj.get("description") or ""
    tracks_out = [normalize_track(t, i) for i, t in enumerate(raw_tracks)]

    return {
        "id": p.get("id") or p.get("base_id") or proj_obj.get("id") or "",
        "title": title,
        "artist": artist,
        "description": description,
        "artwork_url": artwork,
        "tracks": tracks_out
    }

def fetch_full_project_details(raw_proj_item, headers):
    p_inner = raw_proj_item.get("project") if isinstance(raw_proj_item.get("project"), dict) else raw_proj_item
    slug = p_inner.get("slug")
    tracks = raw_proj_item.get("tracks") or p_inner.get("tracks") or []
    is_preview = p_inner.get("is_preview", False)

    # In folder listings, Untitled sets is_preview=True and provides only 1 preview track
    if slug and (is_preview or len(tracks) <= 1):
        url = f"https://untitled.stream/library/project/{slug}?_data"
        try:
            r = requests.get(url, headers=headers, impersonate="chrome", timeout=20)
            if r.status_code == 200 and r.text:
                rj = r.json()
                entry = rj.get("project") or rj
                proj_obj = entry.get("project") or entry
                full_tracks = entry.get("tracks") or proj_obj.get("tracks") or []
                if full_tracks:
                    return parse_project_dict(proj_obj, full_tracks)
        except Exception as e:
            sys.stderr.write(f"Warning: failed to fetch full tracks for {slug}: {e}\n")

    return parse_project_dict(p_inner, tracks)

def fetch_data(url_or_id: str, cookie: str = "") -> dict:
    cleaned = url_or_id.strip()

    # Case 1: Invite link (Folder or Project invite)
    m_invite = re.search(r'(?:invite/|api/v1/invites/)([A-Za-z0-9_-]+)', cleaned)
    if m_invite:
        code = m_invite.group(1)
        headers = build_request_headers(cookie)

        res = requests.get(
            f"https://untitled.stream/api/v1/invites/{code}",
            headers=headers,
            impersonate="chrome",
            timeout=30
        )
        if res.status_code != 200:
            raise RuntimeError(f"Failed to fetch invite from untitled.stream (HTTP {res.status_code})")

        inv_data = res.json()
        invite_type = inv_data.get("invite_type")

        if invite_type == "folder":
            folder = inv_data.get("folder") or {}
            title = folder.get("title") or "Untitled Folder"
            slug = folder.get("slug") or ""
            username = folder.get("username") or ""
            num_items = folder.get("num_items") or 0
            preview_artworks = []
            for art in folder.get("previewArtwork", []):
                u = art.get("artwork_signed_url") or art.get("artwork_url")
                if u:
                    preview_artworks.append(u)

            # If user provided a session cookie, attempt to accept and fetch full projects
            if cookie and slug:
                try:
                    requests.post(
                        f"https://untitled.stream/api/invites/{code}/accept",
                        headers={**headers, "Content-Type": "application/json"},
                        json={"password": ""},
                        impersonate="chrome",
                        timeout=30
                    )
                except Exception:
                    pass

                folder_res = requests.get(
                    f"https://untitled.stream/library/folder/{slug}?_data=routes%2Flibrary.folder.%24folderSlug",
                    headers=headers,
                    impersonate="chrome",
                    timeout=30
                )
                if folder_res.status_code == 200 and folder_res.text:
                    f_json = folder_res.json()
                    raw_projs = f_json.get("projects", [])
                    with ThreadPoolExecutor(max_workers=15) as executor:
                        projs_out = list(executor.map(lambda p: fetch_full_project_details(p, headers), raw_projs))

                    return {
                        "type": "folder",
                        "title": title,
                        "slug": slug,
                        "username": username,
                        "num_items": num_items,
                        "authenticated": True,
                        "preview_artworks": preview_artworks,
                        "projects": projs_out
                    }

            return {
                "type": "folder",
                "title": title,
                "slug": slug,
                "username": username,
                "num_items": num_items,
                "authenticated": False,
                "needs_cookie": True,
                "preview_artworks": preview_artworks,
                "message": f"Untitled folder '{title}' contains {num_items} projects. Untitled requires an account session cookie to view and export the tracks in this shared folder."
            }

        elif invite_type == "project":
            p = inv_data.get("project") or {}
            tracks = p.get("tracks") or []
            return {
                "type": "project",
                **parse_project_dict(p, tracks)
            }

    # Case 2: Library folder link
    m_folder = re.search(r'(?:library/)?folder/([A-Za-z0-9_-]+)', cleaned)
    if m_folder:
        slug = m_folder.group(1)
        headers = build_request_headers(cookie)
        if cookie:
            folder_res = requests.get(
                f"https://untitled.stream/library/folder/{slug}?_data=routes%2Flibrary.folder.%24folderSlug",
                headers=headers,
                impersonate="chrome",
                timeout=30
            )
            if folder_res.status_code == 200 and folder_res.text:
                f_json = folder_res.json()
                raw_projs = f_json.get("projects", [])
                with ThreadPoolExecutor(max_workers=15) as executor:
                    projs_out = list(executor.map(lambda p: fetch_full_project_details(p, headers), raw_projs))
                meta = f_json.get("metadata") or {}
                return {
                    "type": "folder",
                    "title": meta.get("title") or "Untitled Folder",
                    "slug": slug,
                    "authenticated": True,
                    "projects": projs_out
                }

        return {
            "type": "folder",
            "slug": slug,
            "authenticated": False,
            "needs_cookie": True,
            "message": "An Untitled session cookie is required to access this folder."
        }

    # Case 3: Project link or project ID
    m_proj = re.search(r'(?:library/)?project/([A-Za-z0-9_-]+)', cleaned)
    proj_id = m_proj.group(1) if m_proj else cleaned

    url = f"https://untitled.stream/library/project/{urllib.parse.quote(proj_id)}?_data"
    headers = build_request_headers(cookie)

    res = requests.get(url, impersonate="chrome", headers=headers, timeout=30)
    if res.status_code != 200:
        raise RuntimeError(f"Failed to fetch untitled.stream project (HTTP {res.status_code})")

    data = res.json()
    entry = data.get("project") or data
    proj_obj = entry.get("project") or entry
    raw_tracks = entry.get("tracks") or proj_obj.get("tracks") or []

    return {
        "type": "project",
        **parse_project_dict(proj_obj, raw_tracks)
    }

def download_cover(artwork_url: str, dest_path: str):
    if not artwork_url:
        raise ValueError("Artwork URL is empty")
    res = requests.get(artwork_url, impersonate="chrome", timeout=30)
    if res.status_code != 200:
        raise RuntimeError(f"Failed to download cover art (HTTP {res.status_code})")

    os.makedirs(os.path.dirname(os.path.abspath(dest_path)), exist_ok=True)
    with open(dest_path, "wb") as f:
        f.write(res.content)

def resolve_signed_audio_url(raw_audio_url: str, cookie: str = "") -> str:
    m = re.search(r'/object/(.+?)(?:\?|$)', raw_audio_url)
    if not m:
        return raw_audio_url

    obj_full = m.group(1)
    slash_idx = obj_full.find('/')
    if slash_idx == -1:
        bucket = "private-audio"
        obj_path = obj_full
    else:
        bucket = obj_full[:slash_idx]
        obj_path = obj_full[slash_idx + 1:]

    encoded_obj = urllib.parse.quote(obj_path, safe='')
    signed_api = (
        f"https://untitled.stream/api/storage/buckets/{bucket}/objects/{encoded_obj}/signedUrl"
        f"?durationInSeconds=10800&cacheBufferInSeconds=600"
    )

    headers = build_request_headers(cookie)

    res = requests.get(
        signed_api,
        impersonate="chrome",
        headers=headers,
        timeout=30
    )
    if res.status_code != 200:
        raise RuntimeError(f"Failed to get signed URL for track (HTTP {res.status_code})")

    data = res.json()
    dl_url = data.get("signedURL") or data.get("signedUrl") or data.get("url")
    if not dl_url:
        raise RuntimeError(f"No signed download URL in response: {res.text}")
    return dl_url

def download_track(raw_audio_url: str, dest_path: str, cookie: str = ""):
    dl_url = resolve_signed_audio_url(raw_audio_url, cookie)
    res = requests.get(dl_url, impersonate="chrome", stream=True, timeout=60)
    if res.status_code != 200:
        raise RuntimeError(f"Failed to download audio from signed URL (HTTP {res.status_code})")

    os.makedirs(os.path.dirname(os.path.abspath(dest_path)), exist_ok=True)
    with open(dest_path, "wb") as f:
        for chunk in res.iter_content(chunk_size=64 * 1024):
            if chunk:
                f.write(chunk)

def main():
    if len(sys.argv) < 3:
        print("Usage: untitled_importer.py <command> <args...>")
        print("Commands:")
        print("  info <url_or_id> [cookie]")
        print("  download-cover <artwork_url> <dest_path>")
        print("  download-track <raw_audio_url> <dest_path> [cookie]")
        sys.exit(1)

    cmd = sys.argv[1]

    if cmd == "info":
        cookie = sys.argv[3] if len(sys.argv) > 3 else ""
        info = fetch_data(sys.argv[2], cookie)
        print(json.dumps(info, ensure_ascii=False, indent=2))
    elif cmd == "download-cover":
        download_cover(sys.argv[2], sys.argv[3])
        print("OK")
    elif cmd == "download-track":
        cookie = sys.argv[4] if len(sys.argv) > 4 else ""
        download_track(sys.argv[2], sys.argv[3], cookie)
        print("OK")
    else:
        sys.stderr.write(f"Unknown command: {cmd}\n")
        sys.exit(1)

if __name__ == "__main__":
    main()
