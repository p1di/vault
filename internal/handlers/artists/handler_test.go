package artists

import (
	"database/sql"
	"testing"
)

func TestArtistListContains(t *testing.T) {
	multi := sql.NullString{String: "Kanye West, Ty Dolla $ign, Pusha T", Valid: true}
	if !artistListContains(multi, "kanye west") {
		t.Fatal("expected match for first artist")
	}
	if !artistListContains(multi, "Ty Dolla $ign") {
		t.Fatal("expected match for middle artist")
	}
	if !artistListContains(multi, " pusha t ") {
		t.Fatal("expected match for trimmed trailing artist")
	}
	if artistListContains(multi, "Ye") {
		t.Fatal("expected no substring false-positive inside 'Kanye West'")
	}

	withComma := sql.NullString{String: "Tyler, The Creator", Valid: true}
	if !artistListContains(withComma, "tyler, the creator") {
		t.Fatal("expected exact full-string match for artist name containing comma")
	}
	if artistListContains(sql.NullString{}, "Kanye West") {
		t.Fatal("expected invalid NullString not to match")
	}
}
