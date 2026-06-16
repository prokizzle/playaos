import { FileText, Video } from "lucide-react";

import { isVideoFile } from "./document-selectors";

export function DocumentIcon({ name, className }: { name: string; className?: string }) {
  return isVideoFile(name) ? <Video className={className} /> : <FileText className={className} />;
}
