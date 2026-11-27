package io.erdstudio.diagram.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/** One column pair participating in a relationship. */
@Entity
@Table(name = "relationship_column")
public class RelationshipColumn {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "relationship_id", nullable = false, updatable = false)
    private UUID relationshipId;

    @Column(name = "ordinal", nullable = false)
    private int ordinal;

    @Column(name = "source_column_id", nullable = false, updatable = false)
    private UUID sourceColumnId;

    @Column(name = "target_column_id", nullable = false, updatable = false)
    private UUID targetColumnId;

    @Column(name = "operator", nullable = false, length = 10)
    private String operator;

    protected RelationshipColumn() {
        // JPA
    }

    public RelationshipColumn(UUID id, UUID relationshipId, int ordinal, UUID sourceColumnId,
                              UUID targetColumnId, String operator) {
        this.id = id;
        this.relationshipId = relationshipId;
        this.ordinal = ordinal;
        this.sourceColumnId = sourceColumnId;
        this.targetColumnId = targetColumnId;
        this.operator = operator;
    }

    public UUID getId() {
        return id;
    }

    public UUID getRelationshipId() {
        return relationshipId;
    }

    public int getOrdinal() {
        return ordinal;
    }

    public UUID getSourceColumnId() {
        return sourceColumnId;
    }

    public UUID getTargetColumnId() {
        return targetColumnId;
    }

    public String getOperator() {
        return operator;
    }
}
