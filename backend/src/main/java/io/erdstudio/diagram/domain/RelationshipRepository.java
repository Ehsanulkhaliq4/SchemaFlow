package io.erdstudio.diagram.domain;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RelationshipRepository extends JpaRepository<Relationship, UUID> {

    List<Relationship> findAllByDiagramIdOrderByKindAscNameAsc(UUID diagramId);

    @Modifying(flushAutomatically = true)
    @Query("delete from Relationship r where r.diagramId = :diagramId")
    void deleteAllForDiagram(@Param("diagramId") UUID diagramId);
}
