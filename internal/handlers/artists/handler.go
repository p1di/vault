package artists

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"bungleware/vault/internal/apperr"
	"bungleware/vault/internal/db"
	sqlc "bungleware/vault/internal/db/sqlc"
	"bungleware/vault/internal/handlers/shared"
	"bungleware/vault/internal/httputil"
	"bungleware/vault/internal/storage"
)

type ArtistsHandler struct {
	db      *db.DB
	storage storage.Storage
	dataDir string
}

func NewArtistsHandler(database *db.DB, storageAdapter storage.Storage, dataDir string) *ArtistsHandler {
	return &ArtistsHandler{
		db:      database,
		storage: storageAdapter,
		dataDir: dataDir,
	}
}

type ArtistResponse struct {
	ID             int64   `json:"id"`
	Name           string  `json:"name"`
	Description    *string `json:"description,omitempty"`
	PhotoURL       *string `json:"photo_url,omitempty"`
	StreamingLinks *string `json:"streaming_links,omitempty"`
	CreatedAt      string  `json:"created_at"`
	UpdatedAt      string  `json:"updated_at"`
}

type ArtistDetailsResponse struct {
	Artist   ArtistResponse             `json:"artist"`
	Projects []shared.ProjectResponse   `json:"projects"`
	Tracks   []shared.TrackListResponse `json:"tracks"`
}

type UpdateArtistRequest struct {
	Description    *string `json:"description,omitempty"`
	StreamingLinks *string `json:"streaming_links,omitempty"`
}

func (h *ArtistsHandler) GetArtist(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	rawName := r.PathValue("name")
	name, err := url.PathUnescape(rawName)
	if err != nil || strings.TrimSpace(name) == "" {
		name = rawName
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return apperr.NewBadRequest("artist name is required")
	}

	userID, _ := httputil.RequireUserID(r)

	// 1. Fetch or initialize Artist record
	var (
		id                                   int64
		artistName                           string
		description, photoPath, photoMime    sql.NullString
		photoUpdatedAt, createdAt, updatedAt sql.NullTime
		streamingLinks                       sql.NullString
	)

	err = h.db.QueryRowContext(ctx, `
		SELECT id, name, description, photo_path, photo_mime, photo_updated_at, streaming_links, created_at, updated_at
		FROM artists
		WHERE LOWER(name) = LOWER(?)
		LIMIT 1`, name).Scan(&id, &artistName, &description, &photoPath, &photoMime, &photoUpdatedAt, &streamingLinks, &createdAt, &updatedAt)

	if errors.Is(err, sql.ErrNoRows) {
		artistName = name
	} else if err != nil {
		return apperr.NewInternal("failed to query artist", err)
	}

	var photoURL *string
	if photoPath.Valid && photoPath.String != "" {
		var ts int64
		if photoUpdatedAt.Valid {
			ts = photoUpdatedAt.Time.Unix()
		}
		u := fmt.Sprintf("/api/artists/%s/photo?t=%d", url.PathEscape(artistName), ts)
		photoURL = &u
	}

	artistResp := ArtistResponse{
		ID:             id,
		Name:           artistName,
		Description:    httputil.NullStringToPtr(description),
		PhotoURL:       photoURL,
		StreamingLinks: httputil.NullStringToPtr(streamingLinks),
		CreatedAt:      httputil.FormatNullTimeString(createdAt),
		UpdatedAt:      httputil.FormatNullTimeString(updatedAt),
	}

	// 2. Query Projects matching this artist (either by author_override or by any track artist)
	nameLike := "%" + strings.ToLower(strings.TrimSpace(name)) + "%"
	const projectQuery = `
	SELECT DISTINCT
	    p.id, p.user_id, p.name, p.description, p.quality_override, p.created_at, p.updated_at, p.public_id,
	    p.cover_art_path, p.cover_art_mime, p.cover_art_updated_at, p.author_override, p.folder_id, p.folder_added_at,
	    p.notes, p.notes_author_name, p.notes_updated_at, p.visibility_status, p.allow_editing, p.allow_downloads,
	    p.password_hash, p.origin_instance_url, p.shared_with_instance_users, p.custom_order, p.cover_processed,
	    CASE WHEN EXISTS (
	        SELECT 1 FROM user_project_shares ups WHERE ups.project_id = p.id
	    ) THEN 1 ELSE 0 END as is_shared,
	    p.streaming_links,
	    p.release_date
	FROM projects p
	LEFT JOIN tracks t ON t.project_id = p.id
	WHERE (LOWER(COALESCE(p.author_override, '')) LIKE ? OR LOWER(COALESCE(t.artist, '')) LIKE ?)
	  AND (
	    p.visibility_status != 'private'
	    OR (? > 0 AND p.user_id = ?)
	    OR (? > 0 AND EXISTS (SELECT 1 FROM user_project_shares ups WHERE ups.project_id = p.id AND ups.shared_to = ?))
	  )
	ORDER BY p.created_at DESC
	`

	pRows, err := h.db.QueryContext(ctx, projectQuery, nameLike, nameLike, userID, userID, userID, userID)
	if err != nil {
		return apperr.NewInternal("failed to query artist projects", err)
	}
	defer pRows.Close()

	candidateProjects := make([]shared.ProjectResponse, 0)
	projectMatchesAuthor := make(map[int64]bool)
	for pRows.Next() {
		var (
			p                                                       sqlc.Project
			isShared                                                int64
			streamingLinksVal, releaseDateVal                       sql.NullString
			coverArtPath, coverArtMime, notes, notesAuthor          sql.NullString
			qualityOverride, authorOverride                         sql.NullString
			passwordHash, originInstanceUrl                         sql.NullString
			sharedWithInstanceUsers, coverProcessed                 sql.NullBool
			folderIDVal                                             sql.NullInt64
			createdAtVal, updatedAtVal, coverUpdated, folderAddedAt sql.NullTime
			notesUpdated                                            sql.NullTime
		)

		if err := pRows.Scan(
			&p.ID, &p.UserID, &p.Name, &p.Description, &qualityOverride, &createdAtVal, &updatedAtVal, &p.PublicID,
			&coverArtPath, &coverArtMime, &coverUpdated, &authorOverride, &folderIDVal, &folderAddedAt,
			&notes, &notesAuthor, &notesUpdated, &p.VisibilityStatus, &p.AllowEditing, &p.AllowDownloads,
			&passwordHash, &originInstanceUrl, &sharedWithInstanceUsers, &p.CustomOrder, &coverProcessed,
			&isShared, &streamingLinksVal, &releaseDateVal,
		); err != nil {
			return apperr.NewInternal("failed to scan artist project", err)
		}

		p.QualityOverride = qualityOverride
		p.CreatedAt = createdAtVal
		p.UpdatedAt = updatedAtVal
		p.CoverArtPath = coverArtPath
		p.CoverArtMime = coverArtMime
		p.CoverArtUpdatedAt = coverUpdated
		p.AuthorOverride = authorOverride
		p.FolderID = folderIDVal
		p.FolderAddedAt = folderAddedAt
		p.Notes = notes
		p.NotesAuthorName = notesAuthor
		p.NotesUpdatedAt = notesUpdated
		p.PasswordHash = passwordHash
		p.OriginInstanceUrl = originInstanceUrl
		p.SharedWithInstanceUsers = sharedWithInstanceUsers
		p.CoverProcessed = coverProcessed
		p.StreamingLinks = streamingLinksVal
		p.ReleaseDate = releaseDateVal

		if artistListContains(authorOverride, name) {
			projectMatchesAuthor[p.ID] = true
		}

		projResp := shared.ConvertProjectWithIsShared(p, isShared == 1)
		candidateProjects = append(candidateProjects, projResp)
	}

	// 3. Query Tracks matching this artist
	const tracksQuery = `
	SELECT
	    t.id, t.user_id, t.project_id, t.title, t.artist, t.album, t.active_version_id, t.created_at, t.updated_at,
	    t.track_order, t."key", t.bpm, t.public_id, t.notes, t.notes_author_name, t.notes_updated_at,
	    t.visibility_status, t.allow_editing, t.allow_downloads, t.password_hash, t.origin_instance_url,
	    t.shared_with_instance_users,
	    COALESCE(tv.version_name, '') as active_version_name,
	    tv.duration_seconds as active_version_duration_seconds,
	    p.name as project_name,
	    tf.waveform as waveform,
	    tf.transcoding_status as lossy_transcoding_status,
	    0 as is_shared,
	    t.lyrics as lyrics,
	    p.author_override as project_author
	FROM tracks t
	JOIN projects p ON t.project_id = p.id
	LEFT JOIN track_versions tv ON t.active_version_id = tv.id
	LEFT JOIN track_files tf ON tv.id = tf.version_id AND tf.quality = 'lossy'
	WHERE (LOWER(COALESCE(t.artist, '')) LIKE ? OR ((t.artist IS NULL OR TRIM(t.artist) = '') AND LOWER(COALESCE(p.author_override, '')) LIKE ?))
	  AND (
	    p.visibility_status != 'private'
	    OR (? > 0 AND p.user_id = ?)
	    OR (? > 0 AND EXISTS (SELECT 1 FROM user_project_shares ups WHERE ups.project_id = p.id AND ups.shared_to = ?))
	  )
	ORDER BY p.name ASC, t.track_order ASC
	`

	tRows, err := h.db.QueryContext(ctx, tracksQuery, nameLike, nameLike, userID, userID, userID, userID)
	if err != nil {
		return apperr.NewInternal("failed to query artist tracks", err)
	}
	defer tRows.Close()

	tracks := make([]shared.TrackListResponse, 0)
	projectMatchesTrack := make(map[int64]bool)
	for tRows.Next() {
		var row sqlc.ListTracksWithDetailsByProjectIDRow
		var projAuthor sql.NullString
		if err := tRows.Scan(
			&row.ID, &row.UserID, &row.ProjectID, &row.Title, &row.Artist, &row.Album,
			&row.ActiveVersionID, &row.CreatedAt, &row.UpdatedAt, &row.TrackOrder,
			&row.Key, &row.Bpm, &row.PublicID, &row.Notes, &row.NotesAuthorName,
			&row.NotesUpdatedAt, &row.VisibilityStatus, &row.AllowEditing,
			&row.AllowDownloads, &row.PasswordHash, &row.OriginInstanceUrl,
			&row.SharedWithInstanceUsers, &row.ActiveVersionName,
			&row.ActiveVersionDurationSeconds, &row.ProjectName,
			&row.Waveform, &row.LossyTranscodingStatus, &row.IsShared,
			&row.Lyrics, &projAuthor,
		); err != nil {
			return apperr.NewInternal("failed to scan artist track", err)
		}

		hasTrackArtist := row.Artist.Valid && strings.TrimSpace(row.Artist.String) != ""
		if hasTrackArtist {
			if !artistListContains(row.Artist, name) {
				continue
			}
		} else if !artistListContains(projAuthor, name) {
			continue
		}

		projectMatchesTrack[row.ProjectID] = true

		artistVal := httputil.NullStringToPtr(row.Artist)
		if artistVal == nil || *artistVal == "" {
			artistVal = httputil.NullStringToPtr(projAuthor)
		}
		if artistVal == nil || *artistVal == "" {
			artistVal = &artistName
		}

		canEdit := userID > 0 && row.UserID == int64(userID)
		canDownload := true

		tracks = append(tracks, shared.TrackListResponse{
			TrackResponse: shared.TrackResponse{
				ID:                           row.ID,
				UserID:                       row.UserID,
				ProjectID:                    row.ProjectID,
				PublicID:                     row.PublicID,
				Title:                        row.Title,
				Artist:                       artistVal,
				Album:                        httputil.NullStringToPtr(row.Album),
				Key:                          httputil.NullStringToPtr(row.Key),
				Bpm:                          httputil.NullInt64ToPtr(row.Bpm),
				Notes:                        httputil.NullStringToPtr(row.Notes),
				NotesAuthorName:              httputil.NullStringToPtr(row.NotesAuthorName),
				NotesUpdatedAt:               httputil.FormatNullTime(row.NotesUpdatedAt),
				ActiveVersionID:              httputil.NullInt64ToPtr(row.ActiveVersionID),
				ActiveVersionDurationSeconds: httputil.NullFloat64ToPtr(row.ActiveVersionDurationSeconds),
				TrackOrder:                   row.TrackOrder,
				VisibilityStatus:             row.VisibilityStatus,
				CreatedAt:                    httputil.FormatNullTimeString(row.CreatedAt),
				UpdatedAt:                    httputil.FormatNullTimeString(row.UpdatedAt),
				Waveform:                     httputil.NullStringToPtr(row.Waveform),
				LossyTranscodingStatus:       httputil.NullStringToPtr(row.LossyTranscodingStatus),
				Lyrics:                       httputil.NullStringToPtr(row.Lyrics),
			},
			ActiveVersionName: &row.ActiveVersionName,
			ProjectName:       &row.ProjectName,
			IsShared:          row.IsShared == 1,
			CanEdit:           &canEdit,
			CanDownload:       &canDownload,
		})
	}

	projects := make([]shared.ProjectResponse, 0, len(candidateProjects))
	for _, cp := range candidateProjects {
		if projectMatchesAuthor[cp.ID] || projectMatchesTrack[cp.ID] {
			projects = append(projects, cp)
		}
	}

	return httputil.OKResult(w, ArtistDetailsResponse{
		Artist:   artistResp,
		Projects: projects,
		Tracks:   tracks,
	})
}

// artistListContains reports whether target matches the entire credit string or
// any comma-separated artist token inside raw (case-insensitive, trimmed).
func artistListContains(raw sql.NullString, target string) bool {
	if !raw.Valid {
		return false
	}
	t := strings.TrimSpace(target)
	if t == "" {
		return false
	}
	full := strings.TrimSpace(raw.String)
	if strings.EqualFold(full, t) {
		return true
	}
	for _, part := range strings.Split(full, ",") {
		if strings.EqualFold(strings.TrimSpace(part), t) {
			return true
		}
	}
	return false
}

func (h *ArtistsHandler) UpdateArtist(w http.ResponseWriter, r *http.Request) error {
	userID, err := httputil.RequireUserID(r)
	if err != nil || userID == 0 {
		return apperr.NewUnauthorized("user not authenticated")
	}

	rawName := r.PathValue("name")
	name, err := url.PathUnescape(rawName)
	if err != nil || strings.TrimSpace(name) == "" {
		name = rawName
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return apperr.NewBadRequest("artist name is required")
	}

	req, err := httputil.DecodeJSON[UpdateArtistRequest](r)
	if err != nil {
		return apperr.NewBadRequest("invalid request body")
	}

	// Upsert into artists table
	var descVal, streamVal interface{}
	if req.Description != nil {
		trimmed := strings.TrimSpace(*req.Description)
		descVal = trimmed
	}
	if req.StreamingLinks != nil {
		trimmed := strings.TrimSpace(*req.StreamingLinks)
		streamVal = trimmed
	}

	_, err = h.db.ExecContext(r.Context(), `
		INSERT INTO artists (name, description, streaming_links, created_at, updated_at)
		VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
		ON CONFLICT(LOWER(name)) DO UPDATE SET
			description = CASE WHEN ? THEN excluded.description ELSE artists.description END,
			streaming_links = CASE WHEN ? THEN excluded.streaming_links ELSE artists.streaming_links END,
			updated_at = CURRENT_TIMESTAMP
	`, name, descVal, streamVal, req.Description != nil, req.StreamingLinks != nil)
	if err != nil {
		return apperr.NewInternal("failed to update artist", err)
	}

	return h.GetArtist(w, r)
}

func (h *ArtistsHandler) UploadPhoto(w http.ResponseWriter, r *http.Request) error {
	userID, err := httputil.RequireUserID(r)
	if err != nil || userID == 0 {
		return apperr.NewUnauthorized("user not authenticated")
	}

	rawName := r.PathValue("name")
	name, err := url.PathUnescape(rawName)
	if err != nil || strings.TrimSpace(name) == "" {
		name = rawName
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return apperr.NewBadRequest("artist name is required")
	}

	if err := r.ParseMultipartForm(10 * 1024 * 1024); err != nil {
		return apperr.NewBadRequest("failed to parse form")
	}

	file, header, err := r.FormFile("photo")
	if err != nil {
		file, header, err = r.FormFile("file")
	}
	if err != nil {
		return apperr.NewBadRequest("photo file is required")
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	var mimeType string
	switch ext {
	case ".jpg", ".jpeg":
		mimeType = "image/jpeg"
	case ".png":
		mimeType = "image/png"
	case ".webp":
		mimeType = "image/webp"
	default:
		return apperr.NewBadRequest("unsupported photo format: only jpeg, png, webp allowed")
	}

	safeName := strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			return r
		}
		return '_'
	}, name)

	artistDir := filepath.Join(h.dataDir, "artists", safeName)
	if err := os.MkdirAll(artistDir, 0755); err != nil {
		return apperr.NewInternal("failed to create artist directory", err)
	}

	photoFileName := fmt.Sprintf("avatar%s", ext)
	photoFilePath := filepath.Join(artistDir, photoFileName)

	out, err := os.Create(photoFilePath)
	if err != nil {
		return apperr.NewInternal("failed to save photo", err)
	}
	defer out.Close()

	if _, err := io.Copy(out, file); err != nil {
		return apperr.NewInternal("failed to write photo file", err)
	}

	_, err = h.db.ExecContext(r.Context(), `
		INSERT INTO artists (name, photo_path, photo_mime, photo_updated_at, created_at, updated_at)
		VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
		ON CONFLICT(LOWER(name)) DO UPDATE SET
			photo_path = excluded.photo_path,
			photo_mime = excluded.photo_mime,
			photo_updated_at = CURRENT_TIMESTAMP,
			updated_at = CURRENT_TIMESTAMP
	`, name, photoFilePath, mimeType)
	if err != nil {
		return apperr.NewInternal("failed to update artist photo in database", err)
	}

	return h.GetArtist(w, r)
}

func (h *ArtistsHandler) GetPhoto(w http.ResponseWriter, r *http.Request) error {
	rawName := r.PathValue("name")
	name, err := url.PathUnescape(rawName)
	if err != nil || strings.TrimSpace(name) == "" {
		name = rawName
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return apperr.NewBadRequest("artist name is required")
	}

	var photoPath, photoMime sql.NullString
	var photoUpdatedAt sql.NullTime
	err = h.db.QueryRowContext(r.Context(), `
		SELECT photo_path, photo_mime, photo_updated_at
		FROM artists
		WHERE LOWER(name) = LOWER(?)
		LIMIT 1`, name).Scan(&photoPath, &photoMime, &photoUpdatedAt)
	if errors.Is(err, sql.ErrNoRows) || !photoPath.Valid || photoPath.String == "" {
		return apperr.NewNotFound("artist photo not found")
	}
	if err != nil {
		return apperr.NewInternal("failed to query artist photo", err)
	}

	f, err := os.Open(photoPath.String)
	if err != nil {
		return apperr.NewNotFound("photo file not found on disk")
	}
	defer f.Close()

	stat, err := f.Stat()
	if err != nil {
		return apperr.NewInternal("failed to stat photo file", err)
	}

	w.Header().Set("Content-Type", photoMime.String)
	w.Header().Set("Cache-Control", "public, max-age=86400")
	http.ServeContent(w, r, filepath.Base(photoPath.String), stat.ModTime(), f)
	return nil
}
