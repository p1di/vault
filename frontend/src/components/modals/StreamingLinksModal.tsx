import { useState, useEffect } from "react";
import BaseModal from "@/components/modals/BaseModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/routes/__root";

interface StreamingLinksModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialLinks?: string | null;
  onSave: (linksJson: string) => Promise<void>;
}

export interface StreamingLinksMap {
  spotify?: string;
  apple_music?: string;
  youtube?: string;
  soundcloud?: string;
  tidal?: string;
  bandcamp?: string;
}

export default function StreamingLinksModal({
  isOpen,
  onClose,
  initialLinks,
  onSave,
}: StreamingLinksModalProps) {
  const [links, setLinks] = useState<StreamingLinksMap>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (initialLinks) {
        try {
          const parsed = JSON.parse(initialLinks);
          setLinks(parsed || {});
        } catch {
          setLinks({});
        }
      } else {
        setLinks({});
      }
      setIsSaving(false);
    }
  }, [isOpen, initialLinks]);

  const handleChange = (key: keyof StreamingLinksMap, val: string) => {
    setLinks((prev) => ({
      ...prev,
      [key]: val.trim(),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      // Filter out empty links
      const cleaned: StreamingLinksMap = {};
      for (const [k, v] of Object.entries(links)) {
        if (v && v.trim()) {
          cleaned[k as keyof StreamingLinksMap] = v.trim();
        }
      }
      const jsonStr = Object.keys(cleaned).length > 0 ? JSON.stringify(cleaned) : "";
      await onSave(jsonStr);
      toast.success("Streaming links updated");
      onClose();
    } catch (_err) {
      toast.error("Failed to save streaming links");
    } finally {
      setIsSaving(false);
    }
  };

  const services = [
    { key: "spotify" as const, label: "Spotify", placeholder: "https://open.spotify.com/album/..." },
    { key: "apple_music" as const, label: "Apple Music", placeholder: "https://music.apple.com/..." },
    { key: "youtube" as const, label: "YouTube / YouTube Music", placeholder: "https://youtube.com/..." },
    { key: "soundcloud" as const, label: "SoundCloud", placeholder: "https://soundcloud.com/..." },
    { key: "tidal" as const, label: "Tidal", placeholder: "https://tidal.com/browse/..." },
    { key: "bandcamp" as const, label: "Bandcamp", placeholder: "https://artist.bandcamp.com/album/..." },
  ];

  return (
    <BaseModal isOpen={isOpen} onClose={onClose} maxWidth="md">
      <div className="p-6 md:p-8">
        <h2 className="text-xl font-medium text-white mb-2">
          Streaming Services
        </h2>
        <p className="text-sm text-white/60 mb-5">
          Link to where your listeners can stream or purchase this release.
        </p>

        <form onSubmit={handleSave} className="space-y-4">
          {services.map((svc) => (
            <div key={svc.key} className="space-y-1">
              <Label
                htmlFor={`link-${svc.key}`}
                className="text-xs text-white uppercase tracking-wider font-semibold ml-0.5"
                style={{ fontFamily: '"IBM Plex Mono", monospace' }}
              >
                {svc.label}
              </Label>
              <Input
                id={`link-${svc.key}`}
                type="url"
                value={links[svc.key] || ""}
                onChange={(e) => handleChange(svc.key, e.target.value)}
                placeholder={svc.placeholder}
                disabled={isSaving}
                className="h-10 px-3.5 rounded-2xl text-white placeholder:text-white/30 border-[#353333]/60 focus-visible:border-white focus-visible:ring-1 focus-visible:ring-white text-sm"
              />
            </div>
          ))}

          <div className="flex justify-end gap-2.5 pt-4">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-2xl h-10 px-4 text-sm text-white/70 hover:text-white"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSaving}
              className="rounded-2xl h-10 px-5 text-sm font-semibold bg-white text-black hover:bg-white/90"
            >
              {isSaving ? "Saving..." : "Save Links"}
            </Button>
          </div>
        </form>
      </div>
    </BaseModal>
  );
}
