import { initials, teamColor } from "@/lib/i18n";
import type { ApiTeam } from "@/lib/api";

export function TeamBadge({ team }: { team: ApiTeam }) {
  if (team.logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="lg" src={team.logoUrl} alt="" />;
  }
  return (
    <span className="lg" style={{ background: teamColor(team.name) }} aria-hidden="true">
      {team.abbr?.slice(0, 3) || initials(team.name)}
    </span>
  );
}
