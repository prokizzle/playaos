"use client";

import { useState } from "react";

import { ExternalLink } from "lucide-react";

import { logChatAccess } from "./chat-actions";

interface ChatGroup {
  id: string;
  platform: string;
  name: string;
  description: string | null;
  invite_link: string;
  requires_build_crew: boolean | null;
}

interface ChatGroupCardProps {
  group: ChatGroup;
  userId: string;
}

const platformLabels: Record<string, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  discord: "Discord",
  signal: "Signal",
};

export function ChatGroupCard({ group, userId }: ChatGroupCardProps) {
  const [clicked, setClicked] = useState(false);

  async function handleJoin() {
    // Log access
    await logChatAccess(userId, group.id);
    setClicked(true);

    // Open link in new tab
    window.open(group.invite_link, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="card border bg-base-100">
      <div className="card-body">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2">
            <div>
              <h3 className="font-semibold">{group.name}</h3>
              <span className="text-base-content/60 text-xs">{platformLabels[group.platform] || group.platform}</span>
            </div>
          </div>
          {group.requires_build_crew && <span className="badge badge-warning badge-sm">Build Crew</span>}
        </div>

        {group.description && <p className="text-base-content/60 text-sm">{group.description}</p>}

        <div className="card-actions mt-4">
          <button
            type="button"
            onClick={handleJoin}
            className={`btn w-full ${clicked ? "btn-outline" : "btn-primary"}`}
          >
            <ExternalLink className="mr-2 h-4 w-4" />
            {clicked ? "Joined" : "Join Group"}
          </button>
        </div>
      </div>
    </div>
  );
}
