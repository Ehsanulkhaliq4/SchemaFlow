package io.erdstudio.diagram.domain;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DiagramColumnRepository extends JpaRepository<DiagramColumn, UUID> {

    List<DiagramColumn> findAllByTableIdIn(Collection<UUID> tableIds);

    @Modifying(flushAutomatically = true)
    @Query("delete from DiagramColumn c where c.tableId in "
            + "(select t.id from DiagramTable t where t.diagramId = :diagramId)")
    void deleteAllForDiagram(@Param("diagramId") UUID diagramId);
}
