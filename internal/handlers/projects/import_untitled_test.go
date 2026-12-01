package projects

import (
	"database/sql"
	"testing"

	sqlc "bungleware/vault/internal/db/sqlc"
)

func TestUntitledExistingMatcher(t *testing.T) {
	rows := []sqlc.ListProjectsInFolderRow{
		{
			Name:           "  Donda 2 ",
			AuthorOverride: sql.NullString{String: "Kanye West", Valid: true},
		},
		{
			Name:           "Yandhi",
			AuthorOverride: sql.NullString{Valid: false},
		},
		{
			Name:           "Shared Title",
			AuthorOverride: sql.NullString{String: "Artist A", Valid: true},
		},
	}

	m := newUntitledExistingMatcher(rows)

	if !m.consumeMatch("donda 2", "kanye west") {
		t.Fatal("expected exact normalized name+author match to skip existing project")
	}
	// Second call with the same name must not re-consume the single existing row.
	if m.consumeMatch("Donda 2", "Kanye West") {
		t.Fatal("expected consumed existing project not to skip a second distinct entry")
	}

	// Authorless DB row still matches incoming project carrying artist metadata.
	if !m.consumeMatch("YANDHI", "Kanye West") {
		t.Fatal("expected fallback match when existing row has no author override")
	}

	// Same title with a different artist should NOT match when both specify different artists.
	if m.consumeMatch("Shared Title", "Artist B") {
		t.Fatal("expected different artist not to match existing project")
	}
	if !m.consumeMatch("Shared Title", "Artist A") {
		t.Fatal("expected matching artist to match existing project")
	}
}
