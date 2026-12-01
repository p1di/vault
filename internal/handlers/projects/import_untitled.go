package projects

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"bungleware/vault/internal/apperr"
	sqlc "bungleware/vault/internal/db/sqlc"
	"bungleware/vault/internal/httputil"
	"bungleware/vault/internal/ids"
	"bungleware/vault/internal/service"
	"bungleware/vault/internal/storage"
	"bungleware/vault/internal/transcoding"
)

type UntitledTrackInfo struct {
	Index       int     `json:"index"`
	Title       string  `json:"title"`
	Duration    float64 `json:"duration"`
	RawAudioURL string  `json:"raw_audio_url"`
	Ext         string  `json:"ext"`
}

type UntitledProjectInfo struct {
	ID          string              `json:"id"`
	Title       string              `json:"title"`
	Artist      string              `json:"artist"`
	Description string              `json:"description"`
	ArtworkURL  string              `json:"artwork_url"`
	Tracks      []UntitledTrackInfo `json:"tracks"`
}

type UntitledFolderPreview struct {
	Type            string                `json:"type"` // "folder" or "project"
	Title           string                `json:"title"`
	Slug            string                `json:"slug"`
	Username        string                `json:"username"`
	NumItems        int                   `json:"num_items"`
	Authenticated   bool                  `json:"authenticated"`
	NeedsCookie     bool                  `json:"needs_cookie"`
	Message         string                `json:"message"`
	PreviewArtworks []string              `json:"preview_artworks"`
	Projects        []UntitledProjectInfo `json:"projects"`
	// Single project fields when Type == "project"
	ID          string              `json:"id,omitempty"`
	Artist      string              `json:"artist,omitempty"`
	Description string              `json:"description,omitempty"`
	ArtworkURL  string              `json:"artwork_url,omitempty"`
	Tracks      []UntitledTrackInfo `json:"tracks,omitempty"`
}

type UntitledPreviewRequest struct {
	URL    string  `json:"url"`
	Cookie *string `json:"cookie,omitempty"`
}

type UntitledImportRequest struct {
	URL      string  `json:"url"`
	Cookie   *string `json:"cookie,omitempty"`
	Name     *string `json:"name,omitempty"`
	PublicID *string `json:"public_id,omitempty"`
	FolderID *int64  `json:"folder_id,omitempty"`
}

type UntitledImportResponse struct {
	Type         string   `json:"type"` // "project" or "folder"
	FolderID     *int64   `json:"folder_id,omitempty"`
	Projects     []string `json:"projects"`
	PublicID     string   `json:"public_id"`
	Count        int      `json:"count"`
	SkippedCount int      `json:"skipped_count,omitempty"`
	TotalCount   int      `json:"total_count,omitempty"`
}

func findScriptPath() (string, error) {
	candidates := []string{
		"scripts/untitled_importer.py",
		"../scripts/untitled_importer.py",
	}
	if appDir := os.Getenv("APP_DIR"); appDir != "" {
		candidates = append(candidates, filepath.Join(appDir, "scripts", "untitled_importer.py"))
	}
	if exe, err := os.Executable(); err == nil {
		candidates = append(candidates,
			filepath.Join(filepath.Dir(exe), "scripts", "untitled_importer.py"),
			filepath.Join(filepath.Dir(exe), "..", "scripts", "untitled_importer.py"),
		)
	}
	for _, c := range candidates {
		if fi, err := os.Stat(c); err == nil && !fi.IsDir() {
			return filepath.Abs(c)
		}
	}
	return "", errors.New("scripts/untitled_importer.py not found")
}

func findPythonRunner(scriptPath string, args ...string) *exec.Cmd {
	uvCandidates := []string{"uv"}
	if home, err := os.UserHomeDir(); err == nil {
		uvCandidates = append(uvCandidates, filepath.Join(home, ".local", "bin", "uv"))
	}
	uvCandidates = append(uvCandidates, "/root/.local/bin/uv", "C:\\Users\\pd\\.local\\bin\\uv.exe")

	for _, uvPath := range uvCandidates {
		if _, err := exec.LookPath(uvPath); err == nil {
			cmdArgs := append([]string{"run", "--with", "curl_cffi", "python3", scriptPath}, args...)
			return exec.Command(uvPath, cmdArgs...)
		}
		if _, err := os.Stat(uvPath); err == nil {
			cmdArgs := append([]string{"run", "--with", "curl_cffi", "python3", scriptPath}, args...)
			return exec.Command(uvPath, cmdArgs...)
		}
	}

	for _, py := range []string{"python3", "python"} {
		if path, err := exec.LookPath(py); err == nil {
			cmdArgs := append([]string{scriptPath}, args...)
			return exec.Command(path, cmdArgs...)
		}
	}

	cmdArgs := append([]string{scriptPath}, args...)
	return exec.Command("python3", cmdArgs...)
}

func (h *ProjectsHandler) PreviewUntitled(w http.ResponseWriter, r *http.Request) error {
	req, err := httputil.DecodeJSON[UntitledPreviewRequest](r)
	if err != nil || strings.TrimSpace(req.URL) == "" {
		return apperr.NewBadRequest("url is required")
	}

	scriptPath, err := findScriptPath()
	if err != nil {
		return apperr.NewInternal("untitled importer script not found", err)
	}

	cookieArg := ""
	if req.Cookie != nil {
		cookieArg = strings.TrimSpace(*req.Cookie)
	}

	var cmd *exec.Cmd
	if cookieArg != "" {
		cmd = findPythonRunner(scriptPath, "info", strings.TrimSpace(req.URL), cookieArg)
	} else {
		cmd = findPythonRunner(scriptPath, "info", strings.TrimSpace(req.URL))
	}

	out, err := cmd.CombinedOutput()
	if err != nil {
		slog.Error("failed to get untitled info", "error", err, "output", string(out))
		return apperr.NewBadRequest(fmt.Sprintf("failed to fetch untitled content: %s", strings.TrimSpace(string(out))))
	}

	var preview UntitledFolderPreview
	if err := json.Unmarshal(out, &preview); err != nil {
		return apperr.NewInternal("failed to parse untitled info", err)
	}

	return httputil.OKResult(w, preview)
}

func (h *ProjectsHandler) ImportUntitled(w http.ResponseWriter, r *http.Request) error {
	userID, err := httputil.RequireUserID(r)
	if err != nil {
		return apperr.NewUnauthorized("user not found in context")
	}

	req, err := httputil.DecodeJSON[UntitledImportRequest](r)
	if err != nil || strings.TrimSpace(req.URL) == "" {
		return apperr.NewBadRequest("url is required")
	}

	scriptPath, err := findScriptPath()
	if err != nil {
		return apperr.NewInternal("untitled importer script not found", err)
	}

	cookieArg := ""
	if req.Cookie != nil {
		cookieArg = strings.TrimSpace(*req.Cookie)
	}

	var cmd *exec.Cmd
	if cookieArg != "" {
		cmd = findPythonRunner(scriptPath, "info", strings.TrimSpace(req.URL), cookieArg)
	} else {
		cmd = findPythonRunner(scriptPath, "info", strings.TrimSpace(req.URL))
	}

	out, err := cmd.CombinedOutput()
	if err != nil {
		slog.Error("failed to get untitled info for import", "error", err, "output", string(out))
		return apperr.NewBadRequest(fmt.Sprintf("failed to fetch untitled content: %s", strings.TrimSpace(string(out))))
	}

	var preview UntitledFolderPreview
	if err := json.Unmarshal(out, &preview); err != nil {
		return apperr.NewInternal("failed to parse untitled info", err)
	}

	// Detach request cancellation so large folder imports are not aborted mid-way by proxy/client timeouts.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 2*time.Hour)
	defer cancel()

	// Case 1: Folder Import
	if preview.Type == "folder" {
		if !preview.Authenticated || len(preview.Projects) == 0 {
			msg := preview.Message
			if msg == "" {
				msg = "An Untitled account session cookie is required to import this shared folder."
			}
			return apperr.NewBadRequest(msg)
		}

		folderName := strings.TrimSpace(preview.Title)
		if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
			folderName = strings.TrimSpace(*req.Name)
		}
		if folderName == "" {
			folderName = "Untitled Folder"
		}

		targetFolderID, err := h.resolveUntitledTargetFolder(ctx, int64(userID), req.FolderID, folderName)
		if err != nil {
			return err
		}

		existingProjects, err := h.db.Queries.ListProjectsInFolder(ctx, sqlc.ListProjectsInFolderParams{
			FolderID: sql.NullInt64{Int64: *targetFolderID, Valid: true},
			UserID:   int64(userID),
		})
		if err != nil {
			slog.Warn("failed to list existing projects in target folder; continuing without dedupe", "folder_id", *targetFolderID, "error", err)
		}
		matcher := newUntitledExistingMatcher(existingProjects)

		createdProjectIDs := []string{}
		skippedCount := 0
		for _, projInfo := range preview.Projects {
			projectName := strings.TrimSpace(projInfo.Title)
			if projectName == "" {
				projectName = "Untitled Project"
			}
			if matcher.consumeMatch(projectName, projInfo.Artist) {
				skippedCount++
				slog.Info("skipping already-imported untitled project", "folder_id", *targetFolderID, "project", projectName)
				continue
			}

			proj, err := h.importSingleProjectWithCustomSlug(ctx, scriptPath, int64(userID), targetFolderID, projInfo, nil, cookieArg)
			if err != nil {
				slog.Error("failed importing project inside folder", "project", projInfo.Title, "error", err)
				continue
			}
			createdProjectIDs = append(createdProjectIDs, proj.PublicID)
		}

		firstID := ""
		if len(createdProjectIDs) > 0 {
			firstID = createdProjectIDs[0]
		}

		return httputil.CreatedResult(w, UntitledImportResponse{
			Type:         "folder",
			FolderID:     targetFolderID,
			Projects:     createdProjectIDs,
			PublicID:     firstID,
			Count:        len(createdProjectIDs),
			SkippedCount: skippedCount,
			TotalCount:   len(preview.Projects),
		})
	}

	// Case 2: Single Project Import
	singleProjInfo := UntitledProjectInfo{
		ID:          preview.ID,
		Title:       preview.Title,
		Artist:      preview.Artist,
		Description: preview.Description,
		ArtworkURL:  preview.ArtworkURL,
		Tracks:      preview.Tracks,
	}
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		singleProjInfo.Title = strings.TrimSpace(*req.Name)
	}

	proj, err := h.importSingleProjectWithCustomSlug(ctx, scriptPath, int64(userID), req.FolderID, singleProjInfo, req.PublicID, cookieArg)
	if err != nil {
		return err
	}

	return httputil.CreatedResult(w, UntitledImportResponse{
		Type:     "project",
		FolderID: req.FolderID,
		Projects: []string{proj.PublicID},
		PublicID: proj.PublicID,
		Count:    1,
	})
}

func (h *ProjectsHandler) importSingleProjectWithCustomSlug(
	ctx context.Context,
	scriptPath string,
	userID int64,
	folderID *int64,
	info UntitledProjectInfo,
	customSlug *string,
	cookie string,
) (*sqlc.Project, error) {
	projectName := info.Title
	if projectName == "" {
		projectName = "Untitled Project"
	}

	var authorOverride *string
	if info.Artist != "" {
		authorOverride = &info.Artist
	}

	var description *string
	if info.Description != "" {
		description = &info.Description
	}

	var publicID *string
	if customSlug != nil && strings.TrimSpace(*customSlug) != "" {
		pid := strings.TrimSpace(*customSlug)
		publicID = &pid
	}

	project, err := h.service.CreateProject(ctx, service.CreateProjectInput{
		UserID:         int64(userID),
		PublicID:       publicID,
		Name:           projectName,
		Description:    description,
		AuthorOverride: authorOverride,
		FolderID:       folderID,
	})
	if err != nil {
		return nil, apperr.NewInternal("failed to create project", err)
	}

	// Download & Upload Cover Art if present
	if info.ArtworkURL != "" {
		tempCoverPath := filepath.Join(os.TempDir(), fmt.Sprintf("vault_cover_%s.jpg", project.PublicID))
		dlCoverCmd := findPythonRunner(scriptPath, "download-cover", info.ArtworkURL, tempCoverPath)
		if coverOut, err := dlCoverCmd.CombinedOutput(); err == nil {
			if coverFile, err := os.Open(tempCoverPath); err == nil {
				_, _ = h.service.UploadCover(ctx, service.UploadCoverInput{
					UserID:   int64(userID),
					PublicID: project.PublicID,
					Filename: "cover.jpg",
					Reader:   coverFile,
				})
				coverFile.Close()
			}
			_ = os.Remove(tempCoverPath)
		} else {
			slog.Warn("failed to download untitled cover art", "error", err, "output", string(coverOut))
		}
	}

	// Download & Create each track
	for _, trackInfo := range info.Tracks {
		if trackInfo.RawAudioURL == "" {
			continue
		}

		trackPublicID, err := ids.NewPublicID()
		if err != nil {
			slog.Error("failed to generate track public ID", "error", err)
			continue
		}

		ext := trackInfo.Ext
		if ext == "" {
			ext = "mp3"
		}

		tempTrackPath := filepath.Join(os.TempDir(), fmt.Sprintf("vault_track_%s.%s", trackPublicID, ext))
		var dlTrackCmd *exec.Cmd
		if cookie != "" {
			dlTrackCmd = findPythonRunner(scriptPath, "download-track", trackInfo.RawAudioURL, tempTrackPath, cookie)
		} else {
			dlTrackCmd = findPythonRunner(scriptPath, "download-track", trackInfo.RawAudioURL, tempTrackPath)
		}

		if trackOut, err := dlTrackCmd.CombinedOutput(); err != nil {
			slog.Error("failed to download track from untitled", "track", trackInfo.Title, "error", err, "output", string(trackOut))
			_ = os.Remove(tempTrackPath)
			continue
		}

		f, err := os.Open(tempTrackPath)
		if err != nil {
			_ = os.Remove(tempTrackPath)
			continue
		}

		maxOrderResult, err := h.db.Queries.GetMaxTrackOrderByProject(ctx, project.ID)
		maxOrder := int64(-1)
		if err == nil {
			if mo, ok := maxOrderResult.(int64); ok {
				maxOrder = mo
			}
		}

		trackTitle := trackInfo.Title
		if trackTitle == "" {
			trackTitle = fmt.Sprintf("Track %d", trackInfo.Index+1)
		}

		trackRecord, err := h.db.CreateTrack(ctx, sqlc.CreateTrackParams{
			UserID:    int64(userID),
			ProjectID: project.ID,
			Title:     trackTitle,
			Artist:    sql.NullString{String: info.Artist, Valid: info.Artist != ""},
			Album:     sql.NullString{String: projectName, Valid: true},
			PublicID:  trackPublicID,
		})
		if err != nil {
			f.Close()
			_ = os.Remove(tempTrackPath)
			slog.Error("failed to create track record", "error", err)
			continue
		}

		_ = h.db.Queries.UpdateTrackOrder(ctx, sqlc.UpdateTrackOrderParams{
			TrackOrder: maxOrder + 1,
			ID:         trackRecord.ID,
		})

		version, err := h.db.CreateTrackVersion(ctx, sqlc.CreateTrackVersionParams{
			TrackID:         trackRecord.ID,
			VersionName:     trackTitle,
			Notes:           sql.NullString{},
			DurationSeconds: sql.NullFloat64{Float64: trackInfo.Duration, Valid: trackInfo.Duration > 0},
			VersionOrder:    1,
		})
		if err != nil {
			f.Close()
			_ = os.Remove(tempTrackPath)
			slog.Error("failed to create track version", "error", err)
			continue
		}

		_ = h.db.SetActiveVersion(ctx, sqlc.SetActiveVersionParams{
			ActiveVersionID: sql.NullInt64{Int64: version.ID, Valid: true},
			ID:              trackRecord.ID,
		})

		saveResult, err := h.storage.SaveTrackSource(ctx, storage.SaveTrackSourceInput{
			ProjectPublicID: project.PublicID,
			TrackID:         trackRecord.ID,
			VersionID:       version.ID,
			OriginalName:    fmt.Sprintf("%s.%s", trackTitle, ext),
			Reader:          f,
		})
		f.Close()
		_ = os.Remove(tempTrackPath)

		if err != nil {
			slog.Error("failed to save track source", "error", err)
			continue
		}

		metadata, err := transcoding.ExtractMetadata(saveResult.Path)
		if err == nil && metadata.Duration > 0 {
			_ = h.db.UpdateTrackVersionDuration(ctx, sqlc.UpdateTrackVersionDurationParams{
				DurationSeconds: sql.NullFloat64{Float64: metadata.Duration, Valid: true},
				ID:              version.ID,
			})
		}

		var bitrate sql.NullInt64
		if metadata != nil && metadata.Bitrate > 0 {
			bitrate = sql.NullInt64{Int64: int64(metadata.Bitrate), Valid: true}
		}

		_, err = h.db.CreateTrackFile(ctx, sqlc.CreateTrackFileParams{
			VersionID:         version.ID,
			Quality:           "source",
			FilePath:          saveResult.Path,
			FileSize:          saveResult.Size,
			Format:            saveResult.Format,
			Bitrate:           bitrate,
			ContentHash:       sql.NullString{},
			TranscodingStatus: sql.NullString{String: "completed", Valid: true},
			OriginalFilename:  sql.NullString{String: fmt.Sprintf("%s.%s", trackTitle, ext), Valid: true},
		})
		if err != nil {
			slog.Error("failed to create track file", "error", err)
		}

		if h.transcoder != nil {
			_ = h.transcoder.TranscodeVersion(ctx, transcoding.TranscodeVersionInput{
				VersionID:      version.ID,
				SourceFilePath: saveResult.Path,
				TrackPublicID:  trackRecord.PublicID,
				UserID:         int64(userID),
			})
		}
	}

	updatedProj, err := h.service.GetProject(ctx, project.PublicID, userID)
	if err == nil {
		return &updatedProj, nil
	}

	return &project, nil
}

// resolveUntitledTargetFolder reuses an existing root folder with the same name
// (preferring the one that already holds imported projects) so re-importing an
// interrupted folder URL resumes into the same folder cleanly.
func (h *ProjectsHandler) resolveUntitledTargetFolder(
	ctx context.Context,
	userID int64,
	requestedFolderID *int64,
	folderName string,
) (*int64, error) {
	if requestedFolderID != nil {
		return requestedFolderID, nil
	}

	folders, _ := h.db.Queries.ListFoldersByUser(ctx, userID)
	var matchedID *int64
	bestProjectCount := -1
	for _, f := range folders {
		if f.ParentID.Valid {
			continue
		}
		if !strings.EqualFold(strings.TrimSpace(f.Name), folderName) {
			continue
		}
		projs, err := h.db.Queries.ListProjectsInFolder(ctx, sqlc.ListProjectsInFolderParams{
			FolderID: sql.NullInt64{Int64: f.ID, Valid: true},
			UserID:   userID,
		})
		count := 0
		if err == nil {
			count = len(projs)
		}
		if matchedID == nil || count > bestProjectCount {
			id := f.ID
			matchedID = &id
			bestProjectCount = count
		}
	}
	if matchedID != nil {
		return matchedID, nil
	}

	folderOrder := int64(len(folders))
	newFolder, err := h.db.Queries.CreateFolder(ctx, sqlc.CreateFolderParams{
		UserID:      userID,
		ParentID:    sql.NullInt64{Valid: false},
		Name:        folderName,
		FolderOrder: folderOrder,
	})
	if err != nil {
		return nil, apperr.NewInternal("failed to create folder for import", err)
	}
	return &newFolder.ID, nil
}

type untitledExistingProject struct {
	name   string
	author string
	used   bool
}

type untitledExistingMatcher struct {
	entries []untitledExistingProject
}

func newUntitledExistingMatcher(rows []sqlc.ListProjectsInFolderRow) *untitledExistingMatcher {
	entries := make([]untitledExistingProject, 0, len(rows))
	for _, row := range rows {
		author := ""
		if row.AuthorOverride.Valid {
			author = normalizeUntitledMatchText(row.AuthorOverride.String)
		}
		entries = append(entries, untitledExistingProject{
			name:   normalizeUntitledMatchText(row.Name),
			author: author,
		})
	}
	return &untitledExistingMatcher{entries: entries}
}

// consumeMatch returns true and marks one existing project consumed when an
// incoming folder entry matches an already-imported project in the target folder.
func (m *untitledExistingMatcher) consumeMatch(name, artist string) bool {
	normName := normalizeUntitledMatchText(name)
	if normName == "" {
		return false
	}
	normArtist := normalizeUntitledMatchText(artist)

	// Prefer exact (name, author) match first when both specify an artist.
	if normArtist != "" {
		for i := range m.entries {
			if !m.entries[i].used && m.entries[i].name == normName && m.entries[i].author == normArtist {
				m.entries[i].used = true
				return true
			}
		}
	}

	// Fall back to name match when either side has no artist metadata.
	for i := range m.entries {
		if m.entries[i].used || m.entries[i].name != normName {
			continue
		}
		if normArtist == "" || m.entries[i].author == "" || m.entries[i].author == normArtist {
			m.entries[i].used = true
			return true
		}
	}
	return false
}

func normalizeUntitledMatchText(s string) string {
	return strings.ToLower(strings.TrimSpace(s))
}
