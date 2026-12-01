package projects

import (
	"archive/zip"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"log/slog"
	"bungleware/vault/internal/apperr"
	"bungleware/vault/internal/db"
	sqlc "bungleware/vault/internal/db/sqlc"
	"bungleware/vault/internal/handlers"
	"bungleware/vault/internal/handlers/shared"
	"bungleware/vault/internal/httputil"
	"bungleware/vault/internal/ids"
	"bungleware/vault/internal/service"
	"bungleware/vault/internal/storage"
	"bungleware/vault/internal/transcoding"
)

type ProjectsHandler struct {
	service    service.ProjectService
	db         *db.DB
	dataDir    string
	storage    storage.Storage
	transcoder *transcoding.Transcoder
}

func NewProjectsHandler(svc service.ProjectService, database *db.DB, dataDir string, storage storage.Storage, transcoder *transcoding.Transcoder) *ProjectsHandler {
	return &ProjectsHandler{
		service:    svc,
		db:         database,
		dataDir:    dataDir,
		storage:    storage,
		transcoder: transcoder,
	}
}

const maxCoverUploadSize = 20 << 20

func (h *ProjectsHandler) CreateProject(w http.ResponseWriter, r *http.Request) error {
	userID, err := httputil.RequireUserID(r)
	if err != nil {
		return apperr.NewUnauthorized("user not found in context")
	}

	req, err := httputil.DecodeJSON[handlers.CreateProjectRequest](r)
	if err != nil {
		return apperr.NewBadRequest("invalid request body")
	}

	var qualityOverride *string
	if req.QualityOverride != nil {
		s := string(*req.QualityOverride)
		qualityOverride = &s
	}

	var publicID *string
	if req.PublicID != nil && *req.PublicID != "" {
		publicID = req.PublicID
	} else if req.ID != nil && *req.ID != "" {
		publicID = req.ID
	}

	project, err := h.service.CreateProject(r.Context(), service.CreateProjectInput{
		UserID:          int64(userID),
		PublicID:        publicID,
		Name:            req.Name,
		Description:     req.Description,
		QualityOverride: qualityOverride,
		AuthorOverride:  req.AuthorOverride,
		FolderID:        req.FolderID,
		StreamingLinks:  req.StreamingLinks,
		ReleaseDate:     req.ReleaseDate,
	})
	if err != nil {
		if err.Error() == "project name is required" || err.Error() == "invalid quality override value" || strings.HasPrefix(err.Error(), "invalid project ID format") {
			return apperr.NewBadRequest(err.Error())
		}
		if err.Error() == "project ID already in use" {
			return apperr.NewConflict(err.Error())
		}
		return apperr.NewInternal("failed to create project", err)
	}

	return httputil.CreatedResult(w, shared.ConvertProject(project))
}

func (h *ProjectsHandler) ListProjects(w http.ResponseWriter, r *http.Request) error {
	userID, _ := httputil.RequireUserID(r)
	if userID == 0 {
		// Guests cannot see all projects. Library must be empty.
		return httputil.OKResult(w, []shared.ProjectResponse{})
	}
	effectiveUserID := int64(userID)

	folderIDStr := r.URL.Query().Get("folder_id")

	response := make([]shared.ProjectResponse, 0)

	switch folderIDStr {
	case "":
		projectRows, err := h.service.ListProjects(r.Context(), effectiveUserID)
		if err != nil {
			return apperr.NewInternal("failed to query projects", err)
		}

		for _, row := range projectRows {
			pr := shared.ConvertProjectRowWithShared(row, false)
			if userID == 0 {
				pr.AllowEditing = false
			}
			response = append(response, pr)
		}
	case "root":
		rootRows, err := h.service.ListRootProjects(r.Context(), effectiveUserID)
		if err != nil {
			return apperr.NewInternal("failed to query projects", err)
		}

		for _, row := range rootRows {
			pr := shared.ConvertProjectRowWithShared(row, false)
			if userID == 0 {
				pr.AllowEditing = false
			}
			response = append(response, pr)
		}
	default:
		folderID, parseErr := strconv.ParseInt(folderIDStr, 10, 64)
		if parseErr != nil {
			return apperr.NewBadRequest("invalid folder_id")
		}
		folderRows, err := h.service.ListProjectsByFolder(r.Context(), effectiveUserID, folderID)
		if err != nil {
			return apperr.NewInternal("failed to query projects", err)
		}

		for _, row := range folderRows {
			pr := shared.ConvertProjectRowWithShared(row, false)
			if userID == 0 {
				pr.AllowEditing = false
			}
			response = append(response, pr)
		}
	}

	var sharedProjects []sqlc.Project
	sharedOrgMap := make(map[int64]sqlc.UserSharedProjectOrganization)
	if (folderIDStr == "root" || folderIDStr == "") && userID > 0 {
		allSharedProjects, err := h.db.Queries.ListProjectsSharedWithUser(r.Context(), int64(userID))
		if err == nil {
			allOrgs, _ := h.db.ListUserSharedProjectOrganizations(r.Context(), int64(userID))
			for _, org := range allOrgs {
				sharedOrgMap[org.ProjectID] = org
			}

			for _, project := range allSharedProjects {
				org, hasOrg := sharedOrgMap[project.ID]
				if !hasOrg || !org.FolderID.Valid {
					sharedProjects = append(sharedProjects, project)
				}
			}
		}
	}

	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Content-Type", "application/json")

	for _, p := range sharedProjects {
		pr := shared.ConvertProjectWithIsShared(p, true) // Shared projects are always shared
		pr.FolderID = nil
		if org, hasOrg := sharedOrgMap[p.ID]; hasOrg {
			order := org.CustomOrder
			pr.CustomOrder = &order
		}
		share, err := h.db.Queries.GetUserProjectShare(r.Context(), sqlc.GetUserProjectShareParams{
			ProjectID: p.ID,
			SharedTo:  int64(userID),
		})
		if err == nil {
			sharedByUser, err := h.db.Queries.GetUserByID(r.Context(), share.SharedBy)
			if err == nil {
				pr.SharedByUsername = &sharedByUser.Username
			}
			pr.AllowEditing = share.CanEdit
			pr.AllowDownloads = share.CanDownload
		}
		response = append(response, pr)
	}

	sort.SliceStable(response, func(i, j int) bool {
		var oi, oj int64
		if response[i].CustomOrder != nil {
			oi = *response[i].CustomOrder
		}
		if response[j].CustomOrder != nil {
			oj = *response[j].CustomOrder
		}
		return oi < oj
	})

	shared.HydrateProjectReleaseDates(r.Context(), h.db.DB, response)

	return httputil.OKResult(w, response)
}

func (h *ProjectsHandler) GetProject(w http.ResponseWriter, r *http.Request) error {
	userID, _ := httputil.RequireUserID(r)

	publicID := r.PathValue("id")
	ctx := r.Context()

	projectByPublic, err := h.db.GetProjectByPublicIDNoFilter(ctx, publicID)
	if err != nil && errors.Is(err, sql.ErrNoRows) {
		effectiveUID := int64(userID)
		if effectiveUID == 0 {
			effectiveUID = h.db.GetDefaultUserID(ctx)
		}
		projectByPublic, err = h.getProjectByName(ctx, publicID, effectiveUID)
	}
	if err := httputil.HandleDBError(err, "project not found", "failed to query project"); err != nil {
		return err
	}

	hasAccess := false
	isOwner := userID > 0 && projectByPublic.UserID == int64(userID)

	if isOwner {
		hasAccess = true
	} else if projectByPublic.VisibilityStatus == "private" {
		// Private projects cannot be accessed by guests or unauthorized users
		if userID > 0 {
			projectShares, err := h.db.ListUsersProjectIsSharedWith(ctx, projectByPublic.ID)
			if err == nil {
				for _, share := range projectShares {
					if share.SharedTo == int64(userID) {
						hasAccess = true
						break
					}
				}
			}

			if !hasAccess {
				tracks, err := h.db.ListTracksByProjectID(ctx, projectByPublic.ID)
				if err == nil {
					for _, track := range tracks {
						trackShares, err := h.db.ListUsersTrackIsSharedWith(ctx, track.ID)
						if err == nil {
							for _, share := range trackShares {
								if share.SharedTo == int64(userID) {
									hasAccess = true
									break
								}
							}
						}
						if hasAccess {
							break
						}
					}
				}
			}
		}

		if !hasAccess {
			return apperr.NewForbidden("This project is private")
		}
	} else {
		// Non-private projects are accessible by link to anyone
		hasAccess = true
	}

	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Content-Type", "application/json")
	resp := shared.ConvertProjectWithIsShared(
		service.ProjectRowToProject(projectByPublic),
		projectByPublic.IsShared == 1,
	)
	if userID == 0 {
		resp.AllowEditing = false
	}
	return httputil.OKResult(w, resp)
}

func (h *ProjectsHandler) UpdateProject(w http.ResponseWriter, r *http.Request) error {
	userID, err := httputil.RequireUserID(r)
	if err != nil {
		return apperr.NewUnauthorized("user not found in context")
	}

	publicID := r.PathValue("id")

	req, err := httputil.DecodeJSON[handlers.UpdateProjectRequest](r)
	if err != nil {
		return apperr.NewBadRequest("invalid request body")
	}

	var qualityOverride *string
	if req.QualityOverride != nil {
		s := string(*req.QualityOverride)
		qualityOverride = &s
	}

	project, err := h.service.UpdateProject(r.Context(), service.UpdateProjectInput{
		UserID:          int64(userID),
		PublicID:        publicID,
		NewPublicID:     req.PublicID,
		Name:            req.Name,
		Description:     req.Description,
		QualityOverride: qualityOverride,
		AuthorOverride:  req.AuthorOverride,
		Notes:           req.Notes,
		NotesAuthorName: req.NotesAuthorName,
		StreamingLinks:  req.StreamingLinks,
		ReleaseDate:     req.ReleaseDate,
	})
	if errors.Is(err, sql.ErrNoRows) {
		return apperr.NewNotFound("project not found")
	}
	if err != nil {
		if err.Error() == "invalid quality override value" || strings.HasPrefix(err.Error(), "invalid project ID format") {
			return apperr.NewBadRequest(err.Error())
		}
		if err.Error() == "project ID already in use" {
			return apperr.NewConflict(err.Error())
		}
		if err.Error() == "only project owner can change project ID" {
			return apperr.NewForbidden(err.Error())
		}
		return apperr.NewInternal("failed to update project", err)
	}

	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	return httputil.OKResult(w, shared.ConvertProject(project))
}

func (h *ProjectsHandler) DeleteProject(w http.ResponseWriter, r *http.Request) error {
	userID, err := httputil.RequireUserID(r)
	if err != nil {
		return apperr.NewUnauthorized("user not found in context")
	}

	publicID := r.PathValue("id")

	err = h.service.DeleteProject(r.Context(), publicID, int64(userID))
	if err := httputil.HandleDBError(err, "project not found", "failed to delete project"); err != nil {
		return err
	}

	return httputil.NoContentResult(w)
}

func (h *ProjectsHandler) DuplicateProject(w http.ResponseWriter, r *http.Request) error {
	userID, err := httputil.RequireUserID(r)
	if err != nil {
		return apperr.NewUnauthorized("user not found in context")
	}

	publicID := r.PathValue("id")
	ctx := r.Context()

	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return apperr.NewInternal("failed to start transaction", err)
	}
	defer tx.Rollback()

	queries := sqlc.New(tx)

	originalProject, err := queries.GetProjectByPublicID(ctx, sqlc.GetProjectByPublicIDParams{
		PublicID: publicID,
		UserID:   int64(userID),
	})
	if err := httputil.HandleDBError(err, "project not found", "failed to fetch project"); err != nil {
		return err
	}

	newPublicID, err := ids.NewPublicID()
	if err != nil {
		return apperr.NewInternal("failed to generate project id", err)
	}

	newName := originalProject.Name + " (Copy)"
	duplicateProject, err := queries.CreateProject(ctx, sqlc.CreateProjectParams{
		UserID:          int64(userID),
		Name:            newName,
		Description:     originalProject.Description,
		QualityOverride: originalProject.QualityOverride,
		PublicID:        newPublicID,
		AuthorOverride:  originalProject.AuthorOverride,
	})
	if err != nil {
		return apperr.NewInternal("failed to create duplicate project", err)
	}

	if err := os.MkdirAll(filepath.Join(h.dataDir, "projects", newPublicID), 0o755); err != nil {
		return apperr.NewInternal("failed to create duplicate project dir", err)
	}

	var origReleaseDate sql.NullString
	if err := tx.QueryRowContext(ctx, "SELECT release_date FROM projects WHERE id = ?", originalProject.ID).Scan(&origReleaseDate); err == nil && origReleaseDate.Valid && origReleaseDate.String != "" {
		_, _ = tx.ExecContext(ctx, "UPDATE projects SET release_date = ? WHERE id = ?", origReleaseDate.String, duplicateProject.ID)
		duplicateProject.ReleaseDate = origReleaseDate
	}

	if originalProject.FolderID.Valid {
		duplicateProject, err = queries.UpdateProjectFolderWithTimestamp(ctx, sqlc.UpdateProjectFolderWithTimestampParams{
			FolderID:      originalProject.FolderID,
			FolderAddedAt: originalProject.FolderAddedAt,
			ID:            duplicateProject.ID,
			UserID:        int64(userID),
		})
		if err != nil {
			return apperr.NewInternal("failed to set project folder", err)
		}
	}

	if originalProject.CoverArtPath.Valid {
		oldCoverPath := originalProject.CoverArtPath.String
		oldCoverDir := filepath.Dir(oldCoverPath)
		newCoverDir := strings.Replace(oldCoverDir, originalProject.PublicID, duplicateProject.PublicID, 1)
		if err := os.MkdirAll(newCoverDir, 0o755); err != nil {
			return apperr.NewInternal("failed to create project directory", err)
		}
		newCoverPath := filepath.Join(newCoverDir, filepath.Base(oldCoverPath))
		if err := copyFileForProject(oldCoverPath, newCoverPath); err == nil {
			_, err = queries.UpdateProjectCover(ctx, sqlc.UpdateProjectCoverParams{
				CoverArtPath: sql.NullString{String: newCoverPath, Valid: true},
				CoverArtMime: originalProject.CoverArtMime,
				ID:           duplicateProject.ID,
			})
			if err != nil {
				slog.Debug("failed to update cover path for duplicate project", "error", err)
			}
		}
	}

	tracks, err := queries.ListPlainTracksByProject(ctx, sqlc.ListPlainTracksByProjectParams{
		UserID:    int64(userID),
		ProjectID: originalProject.ID,
	})
	if err != nil {
		return apperr.NewInternal("failed to list tracks", err)
	}

	for _, track := range tracks {
		trackPublicID, err := ids.NewPublicID()
		if err != nil {
			return apperr.NewInternal("failed to generate track id", err)
		}

		duplicateTrack, err := queries.CreateTrack(ctx, sqlc.CreateTrackParams{
			UserID:    int64(userID),
			ProjectID: duplicateProject.ID,
			Title:     track.Title,
			Artist:    track.Artist,
			Album:     track.Album,
			PublicID:  trackPublicID,
		})
		if err != nil {
			return apperr.NewInternal("failed to create duplicate track", err)
		}

		versions, err := queries.ListTrackVersions(ctx, track.ID)
		if err != nil {
			return apperr.NewInternal("failed to list versions", err)
		}

		var newActiveVersionID int64

		for _, version := range versions {
			newVersion, err := queries.CreateTrackVersion(ctx, sqlc.CreateTrackVersionParams{
				TrackID:         duplicateTrack.ID,
				VersionName:     version.VersionName,
				Notes:           version.Notes,
				DurationSeconds: version.DurationSeconds,
				VersionOrder:    version.VersionOrder,
			})
			if err != nil {
				return apperr.NewInternal("failed to create duplicate version", err)
			}

			if track.ActiveVersionID.Valid && track.ActiveVersionID.Int64 == version.ID {
				newActiveVersionID = newVersion.ID
			}

			files, err := queries.ListTrackFilesByVersion(ctx, version.ID)
			if err != nil {
				return apperr.NewInternal("failed to list track files", err)
			}

			for _, file := range files {
				oldPath := file.FilePath
				oldDir := filepath.Dir(oldPath)
				fileName := filepath.Base(oldPath)
				newDir := strings.Replace(oldDir,
					fmt.Sprintf("tracks/%d/versions/%d", track.ID, version.ID),
					fmt.Sprintf("tracks/%d/versions/%d", duplicateTrack.ID, newVersion.ID), 1)
				newPath := filepath.Join(newDir, fileName)

				if err := os.MkdirAll(newDir, 0o755); err != nil {
					return apperr.NewInternal("failed to create version directory", err)
				}

				if err := copyFileForProject(oldPath, newPath); err != nil {
					return apperr.NewInternal("failed to copy file", err)
				}

				newFile, err := queries.CreateTrackFile(ctx, sqlc.CreateTrackFileParams{
					VersionID:         newVersion.ID,
					Quality:           file.Quality,
					FilePath:          newPath,
					FileSize:          file.FileSize,
					Format:            file.Format,
					Bitrate:           file.Bitrate,
					ContentHash:       file.ContentHash,
					TranscodingStatus: file.TranscodingStatus,
					OriginalFilename:  file.OriginalFilename,
				})
				if err != nil {
					return apperr.NewInternal("failed to create file record", err)
				}

				if file.Waveform.Valid {
					err = queries.UpdateWaveform(ctx, sqlc.UpdateWaveformParams{
						Waveform: file.Waveform,
						ID:       newFile.ID,
					})
					if err != nil {
						return apperr.NewInternal("failed to copy waveform", err)
					}
				}
			}
		}

		if newActiveVersionID != 0 {
			err = queries.SetActiveVersion(ctx, sqlc.SetActiveVersionParams{
				ActiveVersionID: sql.NullInt64{Int64: newActiveVersionID, Valid: true},
				ID:              duplicateTrack.ID,
			})
			if err != nil {
				return apperr.NewInternal("failed to set active version", err)
			}
		}

		_, err = queries.UpdateTrack(ctx, sqlc.UpdateTrackParams{
			Title:     track.Title,
			Artist:    track.Artist,
			Album:     track.Album,
			ProjectID: duplicateProject.ID,
			Key:       track.Key,
			Bpm:       track.Bpm,
			ID:        duplicateTrack.ID,
			UserID:    int64(userID),
		})
		if err != nil {
			return apperr.NewInternal("failed to update track metadata", err)
		}

		err = queries.UpdateTrackOrder(ctx, sqlc.UpdateTrackOrderParams{
			TrackOrder: track.TrackOrder,
			ID:         duplicateTrack.ID,
		})
		if err != nil {
			slog.Debug("failed to update track order", "error", err)
		}
	}

	if err := tx.Commit(); err != nil {
		return apperr.NewInternal("failed to finalize duplication", err)
	}

	finalProject, err := h.service.GetProject(ctx, duplicateProject.PublicID, int64(userID))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		return httputil.CreatedResult(w, shared.ConvertProject(duplicateProject))
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	return httputil.CreatedResult(w, shared.ConvertProject(finalProject))
}

func (h *ProjectsHandler) ExportProject(w http.ResponseWriter, r *http.Request) error {
	userID, err := httputil.RequireUserID(r)
	if err != nil {
		return apperr.NewUnauthorized("user not found in context")
	}

	publicID := r.PathValue("id")
	ctx := r.Context()

	project, err := h.service.GetProject(ctx, publicID, int64(userID))
	if err := httputil.HandleDBError(err, "project not found", "failed to fetch project"); err != nil {
		return err
	}

	queries := h.db.Queries

	if project.UserID != int64(userID) {
		projectShare, err := queries.GetUserProjectShare(ctx, sqlc.GetUserProjectShareParams{
			ProjectID: project.ID,
			SharedTo:  int64(userID),
		})
		if errors.Is(err, sql.ErrNoRows) {
			return apperr.NewForbidden("access denied")
		}
		if err != nil {
			return apperr.NewInternal("failed to check permissions", err)
		}
		if !projectShare.CanDownload {
			return apperr.NewForbidden("downloads not allowed for this project")
		}
	}

	tracks, err := queries.ListPlainTracksByProject(ctx, sqlc.ListPlainTracksByProjectParams{
		UserID:    int64(userID),
		ProjectID: project.ID,
	})
	if err != nil {
		return apperr.NewInternal("failed to list tracks", err)
	}

	usedNames := make(map[string]int)

	type exportTrackEntry struct {
		track      sqlc.Track
		sourceFile sqlc.TrackFile
		zipName    string
	}

	var totalEstimatedBytes int64
	coverZipName := ""
	coverPath := ""
	if project.CoverArtPath.Valid {
		coverPath = project.CoverArtPath.String
		if info, statErr := os.Stat(coverPath); statErr == nil && !info.IsDir() {
			coverZipName = "cover" + filepath.Ext(coverPath)
			totalEstimatedBytes += info.Size()
		}
	}

	exportEntries := make([]exportTrackEntry, 0, len(tracks))
	for _, track := range tracks {
		if !track.ActiveVersionID.Valid {
			continue
		}

		sourceFile, err := queries.GetTrackFile(ctx, sqlc.GetTrackFileParams{
			VersionID: track.ActiveVersionID.Int64,
			Quality:   "source",
		})
		if err != nil {
			continue
		}

		info, err := os.Stat(sourceFile.FilePath)
		if err != nil || info.IsDir() {
			continue
		}

		baseName := sanitizeFilename(track.Title)
		ext := filepath.Ext(sourceFile.FilePath)
		if ext == "" {
			ext = "." + sourceFile.Format
		}
		zipName := baseName + ext

		if count, exists := usedNames[zipName]; exists {
			usedNames[zipName] = count + 1
			zipName = fmt.Sprintf("%s (%d)%s", baseName, count+1, ext)
		} else {
			usedNames[zipName] = 1
		}

		totalEstimatedBytes += info.Size()
		exportEntries = append(exportEntries, exportTrackEntry{
			track:      track,
			sourceFile: sourceFile,
			zipName:    zipName,
		})
	}

	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.zip"`, sanitizeFilename(project.Name)))
	if totalEstimatedBytes > 0 {
		w.Header().Set("X-Export-Total-Bytes", strconv.FormatInt(totalEstimatedBytes, 10))
	}
	w.Header().Set("X-Export-Track-Count", strconv.Itoa(len(exportEntries)))
	w.Header().Set("Access-Control-Expose-Headers", "Content-Disposition, X-Export-Total-Bytes, X-Export-Track-Count")

	// Create zip writer
	zipWriter := zip.NewWriter(w)
	defer zipWriter.Close()

	if coverZipName != "" {
		if err := addFileToZip(zipWriter, coverPath, coverZipName); err != nil {
			slog.Debug("failed to add cover to zip", "error", err)
		}
	}

	for _, entry := range exportEntries {
		filePath := entry.sourceFile.FilePath
		if entry.track.Artist.Valid && entry.track.Artist.String != "" {
			_ = transcoding.UpdateAudioArtist(filePath, entry.track.Artist.String)
		} else if project.AuthorOverride.Valid && project.AuthorOverride.String != "" {
			_ = transcoding.UpdateAudioArtist(filePath, project.AuthorOverride.String)
		}

		if err := addFileToZip(zipWriter, filePath, entry.zipName); err != nil {
			slog.Debug("failed to add track to zip", "track_title", entry.track.Title, "error", err)
			continue
		}
	}
	return nil
}

func (h *ProjectsHandler) getProjectByName(ctx context.Context, name string, userID int64) (sqlc.GetProjectByPublicIDNoFilterRow, error) {
	const query = `
SELECT
    p.id, p.user_id, p.name, p.description, p.quality_override, p.created_at, p.updated_at, p.public_id, p.cover_art_path, p.cover_art_mime, p.cover_art_updated_at, p.author_override, p.folder_id, p.folder_added_at, p.notes, p.notes_author_name, p.notes_updated_at, p.visibility_status, p.allow_editing, p.allow_downloads, p.password_hash, p.origin_instance_url, p.shared_with_instance_users, p.custom_order, p.cover_processed,
    CASE WHEN EXISTS (
        SELECT 1 FROM user_project_shares ups
        WHERE ups.project_id = p.id
    ) THEN 1 ELSE 0 END as is_shared,
    p.streaming_links,
    p.release_date
FROM projects p
WHERE (p.name = ? OR LOWER(p.name) = LOWER(?))
  AND (? = 0 OR p.user_id = ? OR EXISTS (
      SELECT 1 FROM user_project_shares ups
      WHERE ups.project_id = p.id AND ups.shared_to = ?
  ))
ORDER BY CASE WHEN ? > 0 AND p.user_id = ? AND p.name = ? THEN 0
              WHEN ? > 0 AND p.user_id = ? THEN 1
              ELSE 2 END,
         p.updated_at DESC
LIMIT 1
`
	row := h.db.QueryRowContext(ctx, query, name, name, userID, userID, userID, userID, userID, name, userID, userID)
	var i sqlc.GetProjectByPublicIDNoFilterRow
	err := row.Scan(
		&i.ID,
		&i.UserID,
		&i.Name,
		&i.Description,
		&i.QualityOverride,
		&i.CreatedAt,
		&i.UpdatedAt,
		&i.PublicID,
		&i.CoverArtPath,
		&i.CoverArtMime,
		&i.CoverArtUpdatedAt,
		&i.AuthorOverride,
		&i.FolderID,
		&i.FolderAddedAt,
		&i.Notes,
		&i.NotesAuthorName,
		&i.NotesUpdatedAt,
		&i.VisibilityStatus,
		&i.AllowEditing,
		&i.AllowDownloads,
		&i.PasswordHash,
		&i.OriginInstanceUrl,
		&i.SharedWithInstanceUsers,
		&i.CustomOrder,
		&i.CoverProcessed,
		&i.IsShared,
		&i.StreamingLinks,
		&i.ReleaseDate,
	)
	return i, err
}
