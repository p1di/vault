import json
import sqlite3
import os
import shutil
import urllib.request

db_path = r"C:\Users\pd\.gemini\antigravity\scratch\bungleware-vault\data\vault.db"
backup_path = r"C:\Users\pd\.gemini\antigravity\scratch\bungleware-vault\data\vault.db.bak_kanye"
meta_path = r"c:\Users\pd\.gemini\antigravity\brain\410b5bed-bde6-44e2-8f87-ba27b2436d66\kanye_west_metadata.json"
artists_dir = r"C:\Users\pd\.gemini\antigravity\scratch\bungleware-vault\data\artists\Kanye West"

# 1. Backup DB
print(f"Creating backup of vault.db at {backup_path}...")
shutil.copy2(db_path, backup_path)
print("Backup created.")

# 2. Load JSON
with open(meta_path, "r", encoding="utf-8") as f:
    meta = json.load(f)

releases = meta['releases']
artist_info = meta['artist']

EXACT_MAPPING = {
    'Jesus Is King: The Dr. Dre Version': 'Jesus Is King II: The Dr. Dre Version',
    'Thank God For Drugs': 'Thank God For Drugs',
    'Yandhi': 'Yandhi (Deluxe)',
    'Love Everyone': 'Love Everyone',
    'Donda: With Child': 'DONDA: WTH CHLD (Deluxe)',
    'So Help Me God': 'So Help Me God',
    'Good Ass Job': 'Good Ass Job',
    'Donda: Spirits Over The Horizon': 'DONDA: Spirits Over The Horizons (Pio Pico Sessions)',
    'Yeezus II': 'Yeezus II (Deluxe)',
    'Cruel Winter': 'Cruel Winter',
    'TurboGrafx16': 'TurboGrafx16 (DLC Edition)',
    'VULTURES 3': 'VULTURES VOLUME 3 (DELUXE)',
    'Soul Children': 'SOUL CHILDREN',
    'WAR': 'WAR',
    "God's Country": "God's Country",
    'Soul Children (Copy)': 'SOUL CHILDREN',
}

conn = sqlite3.connect(db_path)
cur = conn.cursor()

# 3. Update Projects
pato_projects = cur.execute("SELECT id, name, author_override, description FROM projects WHERE author_override LIKE '%Pato%'").fetchall()
print(f"\nFound {len(pato_projects)} projects with PatoElegant:")

updated_projects_count = 0
for pid, name, author, old_desc in pato_projects:
    target_title = EXACT_MAPPING.get(name)
    release_obj = next((r for r in releases if r['title'] == target_title), None)
    
    if not release_obj:
        raise Exception(f"Missing mapping for project {name}")
    
    new_desc = release_obj['description']
    cur.execute(
        "UPDATE projects SET author_override = 'Kanye West', description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (new_desc, pid)
    )
    updated_projects_count += 1
    print(f"  [UPDATED] Project {pid} ('{name}'): author_override -> 'Kanye West', description set ({len(new_desc)} chars)")

# Also check Project 5 ('Good Ass Job')
p5 = cur.execute("SELECT id, name, author_override, description FROM projects WHERE id = 5").fetchone()
if p5 and (p5[2] != 'Kanye West' or not p5[3]):
    gaj_release = next((r for r in releases if r['title'] == 'Good Ass Job'), None)
    if gaj_release:
        cur.execute("UPDATE projects SET author_override = 'Kanye West', description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 5", (gaj_release['description'],))
        print("  [UPDATED] Project 5 ('Good Ass Job') verified/updated.")

# 4. Update Tracks
tracks_updated = cur.execute("UPDATE tracks SET artist = 'Kanye West', updated_at = CURRENT_TIMESTAMP WHERE artist LIKE '%Pato%'").rowcount
print(f"\n[UPDATED] {tracks_updated} tracks updated to artist = 'Kanye West'")

# 5. Upsert Kanye West in artists table
os.makedirs(artists_dir, exist_ok=True)
avatar_path = os.path.join(artists_dir, "avatar.jpg")
try:
    if not os.path.exists(avatar_path) or os.path.getsize(avatar_path) == 0:
        print(f"Downloading Kanye West avatar from {artist_info['image_url']}...")
        urllib.request.urlretrieve(artist_info['image_url'], avatar_path)
        print("Avatar downloaded.")
    has_avatar = True
except Exception as e:
    print(f"Warning: could not download avatar: {e}")
    has_avatar = os.path.exists(avatar_path)

kanye_desc = artist_info.get('description', '')
# Path formatted for sqlite
db_photo_path = avatar_path.replace("\\", "/")

cur.execute("""
    INSERT INTO artists (name, description, photo_path, photo_mime, photo_updated_at, created_at, updated_at)
    VALUES ('Kanye West', ?, ?, 'image/jpeg', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT(LOWER(name)) DO UPDATE SET
        description = excluded.description,
        photo_path = excluded.photo_path,
        photo_mime = excluded.photo_mime,
        photo_updated_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
""", (kanye_desc, db_photo_path if has_avatar else None))

print(f"\n[UPDATED] Artist 'Kanye West' upserted with bio: {kanye_desc}")

conn.commit()
conn.close()

print("\nSUCCESS: All changes committed to database!")
