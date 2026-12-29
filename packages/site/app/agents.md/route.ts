import { getAgentGuide } from "@/lib/agent-guide";

export const dynamic = "force-static";

export function GET() {
  return new Response(getAgentGuide(), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
