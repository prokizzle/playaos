import { PageHeader } from "@/components/page-header";

import { assignTag, createTag, deleteTag, removeTag, updateTag } from "./actions";
import { getAdminMemberTagsPageData } from "./data";
import { MemberTagsManager } from "./member-tags-manager";
import { TAG_COLORS } from "./tag-colors";

export default async function AdminMemberTagsPage() {
  const { tags, members } = await getAdminMemberTagsPageData();

  return (
    <div className="space-y-6">
      <PageHeader title="Member Tags" subtitle="Create and assign labels to members" />

      <MemberTagsManager
        tags={tags}
        members={members}
        tagColors={TAG_COLORS}
        actions={{
          createTag,
          updateTag,
          deleteTag,
          assignTag,
          removeTag,
        }}
      />
    </div>
  );
}
