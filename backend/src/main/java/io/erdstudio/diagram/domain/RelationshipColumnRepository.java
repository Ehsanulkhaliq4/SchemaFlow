package io.erdstudio.diagram.domain;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RelationshipColumnRepository extends JpaRepository<RelationshipColumn, UUID> {

    List<RelationshipColumn> findAllByRelationshipIdIn(Collection<UUID> relationshipIds);

    @Modifying(flushAutomatically = true)
    @Query("delete from RelationshipColumn rc where rc.relationshipId in "
            + "(select r.id from Relationship r where r.diagramId = :diagramId)")
    void deleteAllForDiagram(@Param("diagramId") UUID diagramId);
}
