import { Link } from "wouter";
import { Network, Route as RouteIcon } from "lucide-react";
import { Window } from "@/components/shared";
import { ConnectionTree } from "@/components/connections/ConnectionTree";
import { LinkMap } from "@/components/connections/LinkMap";
import { StepsAway } from "@/components/connections/StepsAway";

type Props = {
  entityType: "person" | "organisation" | "appg";
  entityId: number;
  name: string;
  slug: string;
  title?: string;
};

/** Connections section on a profile: the explorer tree, plus links to the picture and the path finder. */
export function ProfileEgoGraph({ entityType, entityId, name, slug, title = "Connections" }: Props) {
  const key = `${entityType}:${entityId}`;
  return (
    <Window title={title} icon={<Network className="h-4 w-4" />} bodyClassName="p-4" id="profile-connections">
      <p className="text-sm text-[#3f474b] max-w-3xl">
        People, organisations and groups linked to {name} through published records. Open any name to see what it is linked
        to, as many steps as you like. Dashed borders mark inferred links (matched by name only). A link shows that a record
        exists; it does not suggest cause or wrongdoing.
      </p>
      <p className="mt-3 mb-4 flex flex-wrap gap-2">
        <Link href={`/connections?start=${encodeURIComponent(key)}`} className="btn-bevel !py-1 text-sm">
          <Network className="h-4 w-4" aria-hidden="true" /> Open as a picture
        </Link>
        <Link href={`/connections?mode=path&from=${encodeURIComponent(key)}`} className="btn-bevel !py-1 text-sm">
          <RouteIcon className="h-4 w-4" aria-hidden="true" /> How is {name} connected to…?
        </Link>
      </p>
      <LinkMap rootKey={key} name={name} />
      <div className="my-6">
        <StepsAway compact start={{ key, type: entityType, id: String(entityId), name, slug, subtitle: null }} />
      </div>
      <ConnectionTree rootKey={key} rootName={name} />
    </Window>
  );
}
