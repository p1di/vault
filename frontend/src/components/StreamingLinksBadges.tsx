import { ExternalLink } from "lucide-react";
import { useLightweightMode } from "@/contexts/VaultSettingsContext";

interface StreamingLinksBadgesProps {
  linksJson?: string | null;
  className?: string;
  onEdit?: () => void;
  canEdit?: boolean;
}

export default function StreamingLinksBadges({
  linksJson,
  className = "",
  onEdit,
  canEdit = false,
}: StreamingLinksBadgesProps) {
  const lightweightMode = useLightweightMode();
  let parsed: Record<string, string> = {};
  if (linksJson) {
    try {
      parsed = JSON.parse(linksJson);
    } catch {
      parsed = {};
    }
  }

  const platforms = [
    {
      key: "spotify",
      name: "Spotify",
      color: "hover:border-[#1DB954] hover:text-[#1DB954]",
      icon: (
        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
          <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
        </svg>
      ),
    },
    {
      key: "apple_music",
      name: "Apple Music",
      color: "hover:border-[#FC3C44] hover:text-[#FC3C44]",
      icon: (
        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
          <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.61-.75 1.04-1.8 0.92-2.85-.9.04-2 .6-2.65 1.35-.56.64-1.06 1.7-0.93 2.73 1.02.08 2.05-.48 2.66-1.23z" />
        </svg>
      ),
    },
    {
      key: "youtube",
      name: "YouTube",
      color: "hover:border-[#FF0000] hover:text-[#FF0000]",
      icon: (
        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
        </svg>
      ),
    },
    {
      key: "soundcloud",
      name: "SoundCloud",
      color: "hover:border-[#FF5500] hover:text-[#FF5500]",
      icon: (
        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
          <path d="M1.175 12.225c-.051 0-.094.045-.101.101l-.315 2.348c-.015.08-.015.158 0 .238l.315 2.308c.007.056.05.101.101.101.057 0 .1-.045.107-.101l.343-2.308c.01-.08.01-.158 0-.238l-.343-2.348c-.007-.056-.05-.101-.107-.101zm1.196-.653c-.063 0-.113.05-.12.115l-.337 3.001c-.012.09-.012.18 0 .27l.337 2.946c.007.065.057.115.12.115.064 0 .114-.05.121-.115l.366-2.946c.011-.09.011-.18 0-.27l-.366-3.001c-.007-.065-.057-.115-.121-.115zm1.197-.487c-.074 0-.132.057-.139.13l-.328 3.488c-.011.101-.011.203 0 .305l.328 3.43c.007.073.065.13.139.13.073 0 .132-.057.139-.13l.365-3.43c.01-.102.01-.204 0-.305l-.365-3.488c-.007-.073-.066-.13-.139-.13zm17.925 1.701c-.267 0-.528.037-.777.104-.374-2.124-2.222-3.743-4.457-3.743-.728 0-1.411.174-2.019.48-.306.155-.584.348-.827.575-.157.147-.282.32-.403.497v6.623h8.483c1.554 0 2.815-1.261 2.815-2.815 0-1.553-1.261-2.721-2.815-2.721z" />
        </svg>
      ),
    },
    {
      key: "tidal",
      name: "Tidal",
      color: "hover:border-cyan-400 hover:text-cyan-400",
      icon: (
        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
          <path d="M12.012 3.842l-3.997 4.008 4.009 4.008 3.996-4.008-4.008-4.008zm-8.015 8.015l3.997 3.996 4.009-3.996-4.009-4.008-3.997 4.008zm8.015 0l4.008 3.996 3.996-3.996-3.996-4.008-4.008 4.008zm8.003-8.015l-3.996 4.008 3.996 4.008 4.009-4.008-4.009-4.008zm-16.018 0l-4.009 4.008 4.009 4.008 3.996-4.008-3.996-4.008zm8.015 16.03l-3.997-3.997 3.997-4.008 4.008 4.008-4.008 3.997z" />
        </svg>
      ),
    },
    {
      key: "bandcamp",
      name: "Bandcamp",
      color: "hover:border-[#629AA9] hover:text-[#629AA9]",
      icon: (
        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
          <path d="M0 18.75l7.437-13.5H24l-7.438 13.5H0z" />
        </svg>
      ),
    },
  ];

  const activePlatforms = platforms.filter((p) => parsed[p.key] && parsed[p.key].trim());

  if (activePlatforms.length === 0 && !canEdit) {
    return null;
  }

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {activePlatforms.map((p) => {
        const url = parsed[p.key];
        return (
          <a
            key={p.key}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-white/5 border border-white/10 text-white/80 transition-colors ${lightweightMode ? "" : "backdrop-blur-sm"} ${p.color}`}
          >
            {p.icon}
            <span>{p.name}</span>
            <ExternalLink className="w-2.5 h-2.5 opacity-40 ml-0.5" />
          </a>
        );
      })}

      {canEdit && onEdit && (
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-transparent border border-dashed border-white/20 text-white/50 hover:text-white hover:border-white/50 transition-colors"
        >
          <span>{activePlatforms.length > 0 ? "Edit Links" : "+ Add Streaming Links"}</span>
        </button>
      )}
    </div>
  );
}
