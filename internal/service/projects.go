package service

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"log/slog"
	"bungleware/vault/internal/db"
	sqlc "bungleware/vault/internal/db/sqlc"
	"bungleware/vault/internal/ids"
	"bungleware/vault/internal/storage"
	"bungleware/vault/internal/transcoding"
)

var validProjectIDRegex = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)

type projectService struct {
	db      *db.DB
	storage storage.Storage
}

type ProjectService interface {
	CreateProject(ctx context.Context, input CreateProjectInput) (sqlc.Project, error)
	ListProjects(ctx context.Context, userID int64) ([]sqlc.ListProjectsByUserRow, error)
	ListRootProjects(ctx context.Context, userID int64) ([]sqlc.ListRootProjectsRow, error)
	ListProjectsByFolder(ctx context.Context, userID int64, folderID int64) ([]sqlc.ListProjectsInFolderRow, error)
	GetProject(ctx context.Context, publicID string, userID int64) (sqlc.Project, error)
	UpdateProject(ctx context.Context, input UpdateProjectInput) (sqlc.Project, error)
	MoveProject(ctx context.Context, publicID string, userID int64, folderID *int64) (sqlc.Project, error)
	MoveProjectsToFolder(ctx context.Context, publicIDs []string, userID int64, folderID int64) ([]sqlc.Project, error)
	MoveProjectsToFolderWithOrder(ctx context.Context, projects []ProjectWithOrder, userID int64, folderID int64) ([]sqlc.Project, error)
	DeleteProject(ctx context.Context, publicID string, userID int64) error
	UploadCover(ctx context.Context, input UploadCoverInput) (sqlc.Project, error)
	DeleteCover(ctx context.Context, publicID string, userID int64) (sqlc.Project, error)
	GetCoverStream(ctx context.Context, publicID string, userID int64, size string) (*CoverStream, error)
	MigrateCovers(ctx context.Context) error
}

type CreateProjectInput struct {
	UserID          int64
	PublicID        *string
	Name            string
	Description     *string
	QualityOverride *string
	AuthorOverride  *string
	FolderID        *int64
	StreamingLinks  *string
	ReleaseDate     *string
}

type UpdateProjectInput struct {
	UserID          int64
	PublicID        string
	NewPublicID     *string
	Name            *string
	Description     *string
	QualityOverride *string
	AuthorOverride  *string
	Notes           *string
	NotesAuthorName *string
	StreamingLinks  *string
	ReleaseDate     *string
}

type UploadCoverInput struct {
	UserID   int64
	PublicID string
	Filename string
	Reader   io.Reader
}

type ProjectWithOrder struct {
	ProjectID   string `json:"project_id"`
	CustomOrder int64  `json:"custom_order"`
}

type CoverStream struct {
	Reader       io.ReadCloser
	Size         int64
	MimeType     string
	UpdatedAt    time.Time
	HasUpdatedAt bool
}

func NewProjectService(database *db.DB, storageAdapter storage.Storage) ProjectService {
	return &projectService{
		db:      database,
		storage: storageAdapter,
	}
}

func ProjectRowToProject(row sqlc.GetProjectByPublicIDNoFilterRow) sqlc.Project {
	return sqlc.Project{
		ID:                      row.ID,
		UserID:                  row.UserID,
		PublicID:                row.PublicID,
		Name:                    row.Name,
		Description:             row.Description,
		CoverArtPath:            row.CoverArtPath,
		CoverArtMime:            row.CoverArtMime,
		CoverArtUpdatedAt:       row.CoverArtUpdatedAt,
		FolderID:                row.FolderID,
		FolderAddedAt:           row.FolderAddedAt,
		QualityOverride:         row.QualityOverride,
		AuthorOverride:          row.AuthorOverride,
		Notes:                   row.Notes,
		NotesAuthorName:         row.NotesAuthorName,
		NotesUpdatedAt:          row.NotesUpdatedAt,
		VisibilityStatus:        row.VisibilityStatus,
		AllowEditing:            row.AllowEditing,
		AllowDownloads:          row.AllowDownloads,
		PasswordHash:            row.PasswordHash,
		OriginInstanceUrl:       row.OriginInstanceUrl,
		SharedWithInstanceUsers: row.SharedWithInstanceUsers,
		CustomOrder:             row.CustomOrder,
		StreamingLinks:          row.StreamingLinks,
		ReleaseDate:             row.ReleaseDate,
		CreatedAt:               row.CreatedAt,
		UpdatedAt:               row.UpdatedAt,
	}
}

var allowedCoverExtensions = map[string]bool{
	".jpg":  true,
	".jpeg": true,
	".png":  true,
	".webp": true,
}

func (s *projectService) CreateProject(ctx context.Context, input CreateProjectInput) (sqlc.Project, error) {
	if input.Name == "" {
		return sqlc.Project{}, errors.New("project name is required")
	}

	if input.QualityOverride != nil {
		qo := *input.QualityOverride
		if qo != "source" && qo != "lossless" && qo != "lossy" {
			return sqlc.Project{}, errors.New("invalid quality override value")
		}
	}

	var publicID string
	if input.PublicID != nil && strings.TrimSpace(*input.PublicID) != "" {
		trimmedID := strings.TrimSpace(*input.PublicID)
		if !validProjectIDRegex.MatchString(trimmedID) {
			return sqlc.Project{}, errors.New("invalid project ID format: use letters, numbers, hyphens, and underscores only")
		}
		existing, err := s.db.Queries.GetProjectByPublicIDNoFilter(ctx, trimmedID)
		if err == nil && existing.ID > 0 {
			return sqlc.Project{}, errors.New("project ID already in use")
		}
		publicID = trimmedID
	} else {
		genID, err := ids.NewPublicID()
		if err != nil {
			return sqlc.Project{}, fmt.Errorf("failed to generate project id: %w", err)
		}
		publicID = genID
	}

	var qualityOverride sql.NullString
	if input.QualityOverride != nil {
		qualityOverride = sql.NullString{String: *input.QualityOverride, Valid: true}
	}

	var description sql.NullString
	if input.Description != nil {
		description = sql.NullString{String: *input.Description, Valid: true}
	}

	var authorOverride sql.NullString
	if input.AuthorOverride != nil {
		trimmed := strings.TrimSpace(*input.AuthorOverride)
		if trimmed != "" {
			authorOverride = sql.NullString{String: trimmed, Valid: true}
		}
	}

	var folderID sql.NullInt64
	if input.FolderID != nil {
		folderID = sql.NullInt64{Int64: *input.FolderID, Valid: true}
	}

	created, err := s.db.CreateProject(ctx, sqlc.CreateProjectParams{
		UserID:          input.UserID,
		Name:            input.Name,
		Description:     description,
		QualityOverride: qualityOverride,
		PublicID:        publicID,
		AuthorOverride:  authorOverride,
		FolderID:        folderID,
	})
	if err != nil {
		return sqlc.Project{}, err
	}

	if input.StreamingLinks != nil {
		trimmed := strings.TrimSpace(*input.StreamingLinks)
		if trimmed != "" {
			_, _ = s.db.ExecContext(ctx, "UPDATE projects SET streaming_links = ? WHERE id = ?", trimmed, created.ID)
			created.StreamingLinks = sql.NullString{String: trimmed, Valid: true}
		}
	}

	if input.ReleaseDate != nil {
		trimmed := strings.TrimSpace(*input.ReleaseDate)
		if trimmed != "" {
			_, _ = s.db.ExecContext(ctx, "UPDATE projects SET release_date = ? WHERE id = ?", trimmed, created.ID)
			created.ReleaseDate = sql.NullString{String: trimmed, Valid: true}
		}
	}

	return created, nil
}

func (s *projectService) ListProjects(ctx context.Context, userID int64) ([]sqlc.ListProjectsByUserRow, error) {
	return s.db.ListProjectsByUser(ctx, userID)
}

func (s *projectService) ListRootProjects(ctx context.Context, userID int64) ([]sqlc.ListRootProjectsRow, error) {
	return s.db.ListRootProjects(ctx, userID)
}

func (s *projectService) ListProjectsByFolder(ctx context.Context, userID int64, folderID int64) ([]sqlc.ListProjectsInFolderRow, error) {
	return s.db.ListProjectsInFolder(ctx, sqlc.ListProjectsInFolderParams{
		FolderID: sql.NullInt64{Int64: folderID, Valid: true},
		UserID:   userID,
	})
}

func (s *projectService) GetProject(ctx context.Context, publicID string, userID int64) (sqlc.Project, error) {
	project, err := s.db.Queries.GetProjectByPublicIDNoFilter(ctx, publicID)
	if err != nil && errors.Is(err, sql.ErrNoRows) {
		const query = `
SELECT
    p.id, p.user_id, p.name, p.description, p.quality_override, p.created_at, p.updated_at, p.public_id, p.cover_art_path, p.cover_art_mime, p.cover_art_updated_at, p.author_override, p.folder_id, p.folder_added_at, p.notes, p.notes_author_name, p.notes_updated_at, p.visibility_status, p.allow_editing, p.allow_downloads, p.password_hash, p.origin_instance_url, p.shared_with_instance_users, p.custom_order, p.cover_processed,
    0 as is_shared,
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
		row := s.db.QueryRowContext(ctx, query, publicID, publicID, userID, userID, userID, userID, userID, publicID, userID, userID)
		var i sqlc.GetProjectByPublicIDNoFilterRow
		err = row.Scan(
			&i.ID, &i.UserID, &i.Name, &i.Description, &i.QualityOverride,
			&i.CreatedAt, &i.UpdatedAt, &i.PublicID, &i.CoverArtPath,
			&i.CoverArtMime, &i.CoverArtUpdatedAt, &i.AuthorOverride,
			&i.FolderID, &i.FolderAddedAt, &i.Notes, &i.NotesAuthorName,
			&i.NotesUpdatedAt, &i.VisibilityStatus, &i.AllowEditing,
			&i.AllowDownloads, &i.PasswordHash, &i.OriginInstanceUrl,
			&i.SharedWithInstanceUsers, &i.CustomOrder, &i.CoverProcessed,
			&i.IsShared, &i.StreamingLinks, &i.ReleaseDate,
		)
		if err == nil {
			project = i
		}
	}
	if err != nil {
		return sqlc.Project{}, err
	}

	canAccess := userID == 0 || project.UserID == userID
	if !canAccess {
		_, err := s.db.Queries.GetUserProjectShare(ctx, sqlc.GetUserProjectShareParams{
			ProjectID: project.ID,
			SharedTo:  userID,
		})
		if err != sql.ErrNoRows {
			canAccess = true
		}
	}

	if !canAccess {
		return sqlc.Project{}, sql.ErrNoRows
	}

	return ProjectRowToProject(project), nil
}

func (s *projectService) checkProjectEditPermission(ctx context.Context, publicID string, userID int64) (sqlc.Project, error) {
	project, err := s.db.Queries.GetProjectByPublicIDNoFilter(ctx, publicID)
	if err != nil {
		return sqlc.Project{}, err
	}

	isOwner := project.UserID == userID
	if !isOwner {
		share, err := s.db.Queries.GetUserProjectShare(ctx, sqlc.GetUserProjectShareParams{
			ProjectID: project.ID,
			SharedTo:  userID,
		})
		if errors.Is(err, sql.ErrNoRows) {
			return sqlc.Project{}, sql.ErrNoRows
		}
		if err != nil {
			return sqlc.Project{}, err
		}
		if !share.CanEdit {
			return sqlc.Project{}, errors.New("editing not allowed for this shared project")
		}
	}

	return ProjectRowToProject(project), nil
}

func (s *projectService) UpdateProject(ctx context.Context, input UpdateProjectInput) (sqlc.Project, error) {
	if input.QualityOverride != nil {
		qo := *input.QualityOverride
		if qo != "source" && qo != "lossless" && qo != "lossy" {
			return sqlc.Project{}, errors.New("invalid quality override value")
		}
	}

	currentProject, err := s.db.Queries.GetProjectByPublicIDNoFilter(ctx, input.PublicID)
	if err != nil {
		return sqlc.Project{}, err
	}

	isOwner := currentProject.UserID == input.UserID
	if !isOwner {
		share, err := s.db.Queries.GetUserProjectShare(ctx, sqlc.GetUserProjectShareParams{
			ProjectID: currentProject.ID,
			SharedTo:  input.UserID,
		})
		if errors.Is(err, sql.ErrNoRows) {
			return sqlc.Project{}, sql.ErrNoRows
		}
		if err != nil {
			return sqlc.Project{}, err
		}
		if !share.CanEdit {
			return sqlc.Project{}, errors.New("editing not allowed for this shared project")
		}
	}

	if input.NewPublicID != nil && strings.TrimSpace(*input.NewPublicID) != "" {
		newID := strings.TrimSpace(*input.NewPublicID)
		if newID != currentProject.PublicID {
			if !isOwner {
				return sqlc.Project{}, errors.New("only project owner can change project ID")
			}
			if !validProjectIDRegex.MatchString(newID) {
				return sqlc.Project{}, errors.New("invalid project ID format: use letters, numbers, hyphens, and underscores only")
			}
			existing, err := s.db.Queries.GetProjectByPublicIDNoFilter(ctx, newID)
			if err == nil && existing.ID != currentProject.ID {
				return sqlc.Project{}, errors.New("project ID already in use")
			}

			// Rename folder on disk using storage adapter
			if err := s.storage.RenameProject(ctx, currentProject.PublicID, newID); err != nil {
				return sqlc.Project{}, fmt.Errorf("failed to rename project storage directory: %w", err)
			}

			// Update public_id and file paths in database (supporting both forward and backward slashes for Windows/Linux)
			_, err = s.db.ExecContext(ctx, `
				UPDATE projects 
				SET public_id = ?,
				    cover_art_path = REPLACE(REPLACE(cover_art_path, '/' || ? || '/', '/' || ? || '/'), '\' || ? || '\', '\' || ? || '\')
				WHERE id = ?`,
				newID, currentProject.PublicID, newID, currentProject.PublicID, newID, currentProject.ID)
			if err != nil {
				return sqlc.Project{}, fmt.Errorf("failed to update project ID in database: %w", err)
			}

			_, _ = s.db.ExecContext(ctx, `
				UPDATE track_files 
				SET file_path = REPLACE(REPLACE(file_path, '/' || ? || '/', '/' || ? || '/'), '\' || ? || '\', '\' || ? || '\')
				WHERE version_id IN (
					SELECT tv.id FROM track_versions tv 
					JOIN tracks t ON tv.track_id = t.id 
					WHERE t.project_id = ?
				)`,
				currentProject.PublicID, newID, currentProject.PublicID, newID, currentProject.ID)

			currentProject.PublicID = newID
		}
	}

	name := currentProject.Name
	if input.Name != nil {
		name = *input.Name
	}

	description := currentProject.Description
	if input.Description != nil {
		description = sql.NullString{String: *input.Description, Valid: true}
	}

	qualityOverride := currentProject.QualityOverride
	if input.QualityOverride != nil {
		qualityOverride = sql.NullString{String: *input.QualityOverride, Valid: true}
	}

	authorOverride := currentProject.AuthorOverride
	if input.AuthorOverride != nil {
		prevAuthor := ""
		if currentProject.AuthorOverride.Valid {
			prevAuthor = strings.TrimSpace(currentProject.AuthorOverride.String)
		}
		trimmed := strings.TrimSpace(*input.AuthorOverride)

		// Preserve custom per-track artists; only update tracks that have no artist
		// or still inherit the project's previous author_override.
		var matchingTrackIDs []int64
		var rows *sql.Rows
		var qErr error
		if prevAuthor != "" {
			rows, qErr = s.db.QueryContext(ctx, `
				SELECT id FROM tracks
				WHERE project_id = ?
				  AND (artist IS NULL OR TRIM(artist) = '' OR LOWER(TRIM(artist)) = LOWER(?))
			`, currentProject.ID, prevAuthor)
		} else {
			rows, qErr = s.db.QueryContext(ctx, `
				SELECT id FROM tracks
				WHERE project_id = ? AND (artist IS NULL OR TRIM(artist) = '')
			`, currentProject.ID)
		}
		if qErr == nil {
			for rows.Next() {
				var tid int64
				if scanErr := rows.Scan(&tid); scanErr == nil {
					matchingTrackIDs = append(matchingTrackIDs, tid)
				}
			}
			rows.Close()
		}

		if trimmed == "" {
			authorOverride = sql.NullString{}
			if prevAuthor != "" {
				_, _ = s.db.ExecContext(ctx,
					"UPDATE tracks SET artist = NULL WHERE project_id = ? AND LOWER(TRIM(COALESCE(artist, ''))) = LOWER(?)",
					currentProject.ID, prevAuthor,
				)
			}
		} else {
			authorOverride = sql.NullString{String: trimmed, Valid: true}
			if prevAuthor != "" {
				_, _ = s.db.ExecContext(ctx, `
					UPDATE tracks SET artist = ?
					WHERE project_id = ?
					  AND (artist IS NULL OR TRIM(artist) = '' OR LOWER(TRIM(artist)) = LOWER(?))
				`, trimmed, currentProject.ID, prevAuthor)
			} else {
				_, _ = s.db.ExecContext(ctx,
					"UPDATE tracks SET artist = ? WHERE project_id = ? AND (artist IS NULL OR TRIM(artist) = '')",
					trimmed, currentProject.ID,
				)
			}
		}

		if len(matchingTrackIDs) > 0 {
			go func(trackIDs []int64, artistStr string) {
				for _, tid := range trackIDs {
					fRows, err := s.db.QueryContext(context.Background(), `
						SELECT DISTINCT tf.file_path
						FROM track_files tf
						JOIN track_versions tv ON tf.version_id = tv.id
						WHERE tv.track_id = ?
					`, tid)
					if err != nil {
						continue
					}
					for fRows.Next() {
						var fp string
						if err := fRows.Scan(&fp); err == nil && fp != "" {
							_ = transcoding.UpdateAudioArtist(fp, artistStr)
						}
					}
					fRows.Close()
				}
			}(matchingTrackIDs, trimmed)
		}
	}

	notes := currentProject.Notes
	notesAuthorName := currentProject.NotesAuthorName
	var notesUpdatedAtTrigger interface{}
	if input.Notes != nil {
		notes = sql.NullString{String: *input.Notes, Valid: true}
		notesUpdatedAtTrigger = true
		if input.NotesAuthorName != nil {
			notesAuthorName = sql.NullString{String: *input.NotesAuthorName, Valid: true}
		}
	}

	if input.StreamingLinks != nil {
		trimmed := strings.TrimSpace(*input.StreamingLinks)
		var val interface{}
		if trimmed != "" {
			val = trimmed
		}
		_, _ = s.db.ExecContext(ctx, "UPDATE projects SET streaming_links = ? WHERE id = ?", val, currentProject.ID)
	}

	if input.ReleaseDate != nil {
		trimmed := strings.TrimSpace(*input.ReleaseDate)
		var val interface{}
		if trimmed != "" {
			val = trimmed
		}
		_, _ = s.db.ExecContext(ctx, "UPDATE projects SET release_date = ? WHERE id = ?", val, currentProject.ID)
	}

	updated, err := s.db.UpdateProject(ctx, sqlc.UpdateProjectParams{
		Name:            name,
		Description:     description,
		QualityOverride: qualityOverride,
		AuthorOverride:  authorOverride,
		Notes:           notes,
		NotesAuthorName: notesAuthorName,
		Column7:         notesUpdatedAtTrigger,
		ID:              currentProject.ID,
		UserID:          currentProject.UserID,
	})
	if err != nil {
		return sqlc.Project{}, err
	}
	if input.StreamingLinks != nil {
		trimmed := strings.TrimSpace(*input.StreamingLinks)
		if trimmed != "" {
			updated.StreamingLinks = sql.NullString{String: trimmed, Valid: true}
		} else {
			updated.StreamingLinks = sql.NullString{}
		}
	} else {
		updated.StreamingLinks = currentProject.StreamingLinks
	}
	if input.ReleaseDate != nil {
		trimmed := strings.TrimSpace(*input.ReleaseDate)
		if trimmed != "" {
			updated.ReleaseDate = sql.NullString{String: trimmed, Valid: true}
		} else {
			updated.ReleaseDate = sql.NullString{}
		}
	} else {
		updated.ReleaseDate = currentProject.ReleaseDate
	}
	return updated, nil
}

func (s *projectService) MoveProject(ctx context.Context, publicID string, userID int64, folderID *int64) (sqlc.Project, error) {
	project, err := s.db.GetProjectByPublicID(ctx, sqlc.GetProjectByPublicIDParams{
		PublicID: publicID,
		UserID:   userID,
	})
	if err != nil {
		return sqlc.Project{}, err
	}

	var newFolderID sql.NullInt64
	var customOrder int64

	if folderID != nil {
		count, err := s.db.CheckFolderExists(ctx, sqlc.CheckFolderExistsParams{
			ID:     *folderID,
			UserID: userID,
		})
		if err != nil {
			return sqlc.Project{}, err
		}
		if count == 0 {
			return sqlc.Project{}, errors.New("folder not found")
		}
		newFolderID = sql.NullInt64{Int64: *folderID, Valid: true}
		slog.Debug("[MoveProject] calculating max order for owned project in folder", "project_id", project.ID, "folder_id", *folderID)
		maxOrderResult, err := s.db.GetMaxOrderInFolder(ctx, sqlc.GetMaxOrderInFolderParams{
			UserID:   userID,
			FolderID: sql.NullInt64{Int64: *folderID, Valid: true},
		})
		if err == nil {
			if maxOrder, ok := maxOrderResult.(int64); ok {
				customOrder = maxOrder + 1
				slog.Debug("[MoveProject] calculated custom order for owned project", "project_id", project.ID, "max_order", maxOrder, "custom_order", customOrder)
			} else {
				slog.Debug("[MoveProject] Failed to cast max_order result, using 0")
			}
		} else {
			slog.Debug("[MoveProject] error getting max order, using 0", "error", err)
		}
	} else {
		slog.Debug("[MoveProject] calculating max order for owned project at root", "project_id", project.ID)
		maxOrderResult, err := s.db.GetMaxOrderAtRoot(ctx, userID)
		if err == nil {
			if maxOrder, ok := maxOrderResult.(int64); ok {
				customOrder = maxOrder + 1
				slog.Debug("[MoveProject] calculated custom order for owned project at root", "project_id", project.ID, "max_order", maxOrder, "custom_order", customOrder)
			}
		}
	}

	updated, err := s.db.UpdateProjectFolder(ctx, sqlc.UpdateProjectFolderParams{
		FolderID: newFolderID,
		Column2:  newFolderID, // Same value for the CASE WHEN condition
		ID:       project.ID,
		UserID:   userID,
	})
	if err != nil {
		return sqlc.Project{}, err
	}
	updated, err = s.db.UpdateProjectCustomOrder(ctx, sqlc.UpdateProjectCustomOrderParams{
		CustomOrder: customOrder,
		ID:          project.ID,
		UserID:      userID,
	})
	if err != nil {
		return sqlc.Project{}, err
	}

	slog.Debug("[MoveProject] successfully moved owned project", "project_id", project.ID, "folder_id", newFolderID, "custom_order", customOrder)
	return updated, nil
}

func (s *projectService) MoveProjectsToFolderWithOrder(ctx context.Context, projects []ProjectWithOrder, userID int64, folderID int64) ([]sqlc.Project, error) {
	count, err := s.db.CheckFolderExists(ctx, sqlc.CheckFolderExistsParams{
		ID:     folderID,
		UserID: userID,
	})
	if err != nil {
		return nil, err
	}
	if count == 0 {
		return nil, errors.New("folder not found")
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	queries := sqlc.New(tx)
	newFolderID := sql.NullInt64{Int64: folderID, Valid: true}
	results := make([]sqlc.Project, 0, len(projects))
	baseTime := time.Now()

	for i, projectInfo := range projects {
		project, err := queries.GetProjectByPublicID(ctx, sqlc.GetProjectByPublicIDParams{
			PublicID: projectInfo.ProjectID,
			UserID:   userID,
		})
		if err != nil {
			return nil, fmt.Errorf("failed to get project %s: %w", projectInfo.ProjectID, err)
		}

		timestamp := baseTime.Add(time.Duration(i) * time.Millisecond)
		folderAddedAt := sql.NullTime{Time: timestamp, Valid: true}
		updated, err := queries.UpdateProjectFolderWithTimestamp(ctx, sqlc.UpdateProjectFolderWithTimestampParams{
			FolderID:      newFolderID,
			FolderAddedAt: folderAddedAt,
			ID:            project.ID,
			UserID:        userID,
		})
		if err != nil {
			return nil, fmt.Errorf("failed to move project %s: %w", projectInfo.ProjectID, err)
		}
		updated, err = queries.UpdateProjectCustomOrder(ctx, sqlc.UpdateProjectCustomOrderParams{
			CustomOrder: projectInfo.CustomOrder,
			ID:          project.ID,
			UserID:      userID,
		})
		if err != nil {
			return nil, fmt.Errorf("failed to set order for project %s: %w", projectInfo.ProjectID, err)
		}

		results = append(results, updated)
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return results, nil
}

func (s *projectService) MoveProjectsToFolder(ctx context.Context, publicIDs []string, userID int64, folderID int64) ([]sqlc.Project, error) {
	projects := make([]ProjectWithOrder, len(publicIDs))
	for i, id := range publicIDs {
		projects[i] = ProjectWithOrder{
			ProjectID:   id,
			CustomOrder: int64(i),
		}
	}
	return s.MoveProjectsToFolderWithOrder(ctx, projects, userID, folderID)
}

func (s *projectService) DeleteProject(ctx context.Context, publicID string, userID int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	queries := sqlc.New(tx)

	project, err := queries.GetProjectByPublicID(ctx, sqlc.GetProjectByPublicIDParams{
		PublicID: publicID,
		UserID:   userID,
	})
	if err != nil {
		return err
	}

	err = queries.DeleteProject(ctx, sqlc.DeleteProjectParams{
		ID:     project.ID,
		UserID: userID,
	})
	if err != nil {
		return err
	}

	if err := s.storage.DeleteProject(ctx, storage.DeleteProjectInput{
		ProjectPublicID: project.PublicID,
	}); err != nil {
		return err
	}

	return tx.Commit()
}

func (s *projectService) UploadCover(ctx context.Context, input UploadCoverInput) (sqlc.Project, error) {
	project, err := s.checkProjectEditPermission(ctx, input.PublicID, input.UserID)
	if err != nil {
		return sqlc.Project{}, err
	}

	ext := strings.ToLower(filepath.Ext(input.Filename))
	if !allowedCoverExtensions[ext] {
		return sqlc.Project{}, errors.New("unsupported cover format")
	}

	processed, err := ProcessCoverImage(input.Reader)
	if err != nil {
		return sqlc.Project{}, fmt.Errorf("failed to process cover image: %w", err)
	}

	saveResult, err := s.storage.SaveProcessedCover(ctx, storage.SaveProcessedCoverInput{
		ProjectPublicID: project.PublicID,
		SourceExt:       ext,
		Source:          processed.Source,
		Small:           processed.Small,
		Medium:          processed.Medium,
		Large:           processed.Large,
	})
	if err != nil {
		return sqlc.Project{}, err
	}

	return s.db.UpdateProjectCover(ctx, sqlc.UpdateProjectCoverParams{
		CoverArtPath: sql.NullString{String: saveResult.SourcePath, Valid: true},
		CoverArtMime: sql.NullString{String: saveResult.SourceMime, Valid: true},
		ID:           project.ID,
	})
}

func (s *projectService) DeleteCover(ctx context.Context, publicID string, userID int64) (sqlc.Project, error) {
	project, err := s.checkProjectEditPermission(ctx, publicID, userID)
	if err != nil {
		return sqlc.Project{}, err
	}

	if project.CoverArtPath.Valid {
		if err := s.storage.DeleteProjectCover(ctx, storage.DeleteProjectCoverInput{
			ProjectPublicID: project.PublicID,
		}); err != nil {
			return sqlc.Project{}, err
		}
	}

	return s.db.ClearProjectCover(ctx, project.ID)
}

func (s *projectService) GetCoverStream(ctx context.Context, publicID string, userID int64, size string) (*CoverStream, error) {
	project, err := s.GetProject(ctx, publicID, userID)
	if err != nil {
		return nil, err
	}

	if !project.CoverArtPath.Valid {
		return nil, sql.ErrNoRows
	}

	stream, err := s.storage.OpenProjectCover(ctx, storage.OpenProjectCoverInput{
		ProjectPublicID: project.PublicID,
		Path:            project.CoverArtPath.String,
		Size:            size,
	})
	if err != nil {
		return nil, err
	}

	mime := "application/octet-stream"
	if size != "" && size != "source" {
		mime = "image/webp"
	} else if project.CoverArtMime.Valid {
		mime = project.CoverArtMime.String
	}

	result := &CoverStream{
		Reader:   stream.Reader,
		Size:     stream.Size,
		MimeType: mime,
	}

	if project.CoverArtUpdatedAt.Valid {
		result.UpdatedAt = project.CoverArtUpdatedAt.Time
		result.HasUpdatedAt = true
	}

	return result, nil
}

func (s *projectService) MigrateCovers(ctx context.Context) error {
	projects, err := s.db.ListUnprocessedCovers(ctx)
	if err != nil {
		return fmt.Errorf("failed to list unprocessed covers: %w", err)
	}

	if len(projects) == 0 {
		slog.Info("no covers to migrate")
		return nil
	}

	slog.Info("migrating covers to multi-size format", "total_projects", len(projects))

	successCount := 0
	failureCount := 0

	for i, project := range projects {
		if !project.CoverArtPath.Valid {
			continue
		}

		stream, err := s.storage.OpenProjectCover(ctx, storage.OpenProjectCoverInput{
			ProjectPublicID: project.PublicID,
			Path:            project.CoverArtPath.String,
			Size:            "source",
		})
		if err != nil {
			slog.Warn("failed to open cover for project", "project_public_id", project.PublicID, "error", err)
			failureCount++
			continue
		}

		data, err := io.ReadAll(stream.Reader)
		stream.Reader.Close()
		if err != nil {
			slog.Warn("failed to read cover for project", "project_public_id", project.PublicID, "error", err)
			failureCount++
			continue
		}

		processed, err := ProcessCoverImage(bytes.NewReader(data))
		if err != nil {
			slog.Warn("failed to process cover for project", "project_public_id", project.PublicID, "error", err)
			failureCount++
			continue
		}

		ext := filepath.Ext(project.CoverArtPath.String)
		if ext == "" {
			ext = ".jpg"
		}

		_, err = s.storage.SaveProcessedCover(ctx, storage.SaveProcessedCoverInput{
			ProjectPublicID: project.PublicID,
			SourceExt:       ext,
			Source:          processed.Source,
			Small:           processed.Small,
			Medium:          processed.Medium,
			Large:           processed.Large,
		})
		if err != nil {
			slog.Warn("failed to save processed cover for project", "project_public_id", project.PublicID, "error", err)
			failureCount++
			continue
		}

		if err := s.db.MarkCoverProcessed(ctx, project.ID); err != nil {
			slog.Warn("failed to mark cover as processed for project", "project_public_id", project.PublicID, "error", err)
			failureCount++
			continue
		}

		successCount++
		if (i+1)%10 == 0 {
			slog.Info("cover migration progress", "processed", i+1, "total", len(projects), "successful", successCount)
		}
	}

	slog.Info("cover migration complete", "total", len(projects), "successful", successCount, "failed", failureCount)
	return nil
}
