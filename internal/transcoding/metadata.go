package transcoding

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

type AudioMetadata struct {
	Duration   float64
	SampleRate int
	BitDepth   int
	Channels   int
	Bitrate    int
	Format     string
	Codec      string
	IsLossless bool
}

type ffprobeOutput struct {
	Format struct {
		Duration   string `json:"duration"`
		FormatName string `json:"format_name"`
		BitRate    string `json:"bit_rate"`
	} `json:"format"`
	Streams []struct {
		CodecType        string `json:"codec_type"`
		CodecName        string `json:"codec_name"`
		SampleRate       string `json:"sample_rate"`
		Channels         int    `json:"channels"`
		BitsPerSample    int    `json:"bits_per_sample"`
		BitsPerRawSample string `json:"bits_per_raw_sample"`
	} `json:"streams"`
}

func ExtractMetadata(filePath string) (*AudioMetadata, error) {
	cmd := exec.Command(
		"ffprobe",
		"-v", "quiet",
		"-print_format", "json",
		"-show_format",
		"-show_streams",
		filePath,
	)

	output, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("ffprobe failed: %w", err)
	}

	var probe ffprobeOutput
	if err := json.Unmarshal(output, &probe); err != nil {
		return nil, fmt.Errorf("failed to parse ffprobe output: %w", err)
	}

	metadata := &AudioMetadata{}

	if probe.Format.Duration != "" {
		duration, err := strconv.ParseFloat(probe.Format.Duration, 64)
		if err == nil {
			metadata.Duration = duration
		}
	}

	if probe.Format.FormatName != "" {
		formats := strings.Split(probe.Format.FormatName, ",")
		metadata.Format = formats[0]
	}

	if probe.Format.BitRate != "" {
		bitrate, err := strconv.Atoi(probe.Format.BitRate)
		if err == nil {
			metadata.Bitrate = bitrate
		}
	}

	for _, stream := range probe.Streams {
		if stream.CodecType == "audio" {
			metadata.Codec = stream.CodecName
			metadata.Channels = stream.Channels

			if stream.SampleRate != "" {
				sampleRate, err := strconv.Atoi(stream.SampleRate)
				if err == nil {
					metadata.SampleRate = sampleRate
				}
			}

			if stream.BitsPerSample > 0 {
				metadata.BitDepth = stream.BitsPerSample
			} else if stream.BitsPerRawSample != "" {
				bitDepth, err := strconv.Atoi(stream.BitsPerRawSample)
				if err == nil {
					metadata.BitDepth = bitDepth
				}
			}

			metadata.IsLossless = isLosslessCodec(stream.CodecName)

			break
		}
	}

	return metadata, nil
}

func isLosslessCodec(codec string) bool {
	losslessCodecs := map[string]bool{
		"flac":      true,
		"alac":      true,
		"ape":       true,
		"wavpack":   true,
		"tta":       true,
		"pcm_s16le": true,
		"pcm_s24le": true,
		"pcm_s32le": true,
		"pcm_s16be": true,
		"pcm_s24be": true,
		"pcm_s32be": true,
		"pcm_f32le": true,
		"pcm_f64le": true,
	}
	return losslessCodecs[codec]
}

func FormatSampleRate(hz int) string {
	if hz == 0 {
		return ""
	}
	khz := float64(hz) / 1000.0
	if khz == float64(int(khz)) {
		return fmt.Sprintf("%.0f kHz", khz)
	}
	return fmt.Sprintf("%.1f kHz", khz)
}

func FormatBitDepth(bits int) string {
	if bits == 0 {
		return ""
	}
	return fmt.Sprintf("%d-bit", bits)
}

func FormatFileSize(bytes int64) string {
	const unit = 1024
	if bytes < unit {
		return fmt.Sprintf("%d B", bytes)
	}
	div, exp := int64(unit), 0
	for n := bytes / unit; n >= unit; n /= unit {
		div *= unit
		exp++
	}
	return fmt.Sprintf("%.1f %cB", float64(bytes)/float64(div), "KMGTPE"[exp])
}

// UpdateAudioArtist updates the artist and album artist metadata in an audio file without re-encoding.
func UpdateAudioArtist(filePath, artist string) error {
	if filePath == "" {
		return nil
	}
	if _, err := os.Stat(filePath); err != nil {
		return err
	}

	cleanArtist := strings.TrimSpace(artist)
	dir := filepath.Dir(filePath)
	base := filepath.Base(filePath)
	tempFile := filepath.Join(dir, fmt.Sprintf(".tmp_tag_%d_%s", os.Getpid(), base))

	args := []string{"-y", "-i", filePath, "-c", "copy"}
	if cleanArtist != "" {
		args = append(args, "-metadata", fmt.Sprintf("artist=%s", cleanArtist), "-metadata", fmt.Sprintf("album_artist=%s", cleanArtist))
	} else {
		args = append(args, "-metadata", "artist=", "-metadata", "album_artist=")
	}
	args = append(args, tempFile)

	cmd := exec.Command("ffmpeg", args...)
	output, err := cmd.CombinedOutput()
	if err != nil {
		_ = os.Remove(tempFile)
		return fmt.Errorf("ffmpeg metadata update failed: %w, output: %s", err, string(output))
	}

	// Verify temp file exists and has size
	fi, err := os.Stat(tempFile)
	if err != nil || fi.Size() == 0 {
		_ = os.Remove(tempFile)
		return fmt.Errorf("tagged file is empty or missing")
	}

	// Atomically replace original file
	if err := os.Rename(tempFile, filePath); err != nil {
		_ = os.Remove(filePath)
		if err2 := os.Rename(tempFile, filePath); err2 != nil {
			_ = os.Remove(tempFile)
			return fmt.Errorf("failed to replace original file with tagged file: %w", err2)
		}
	}
	return nil
}
