package io.erdstudio.diagram.domain;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DiagramVersionRepository extends JpaRepository<DiagramVersion, UUID> {

    boolean existsByDiagramIdAndRevision(UUID diagramId, long revision);
}
