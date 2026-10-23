import { GET as getInterviewFeed } from "../[interviewerId]/route";

export async function GET(request: Request) {
  return getInterviewFeed(request, { params: Promise.resolve({ interviewerId: "all" }) });
}
