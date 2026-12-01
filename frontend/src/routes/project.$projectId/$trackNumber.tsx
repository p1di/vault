import { createFileRoute } from "@tanstack/react-router";
import { ProjectPageContent } from "./index";

export const Route = createFileRoute("/project/$projectId/$trackNumber")({
  component: ProjectTrackRouteComponent,
});

function ProjectTrackRouteComponent() {
  const { projectId, trackNumber } = Route.useParams();
  return (
    <ProjectPageContent
      key={`${projectId}-${trackNumber}`}
      projectId={projectId}
      trackNumber={trackNumber}
    />
  );
}
